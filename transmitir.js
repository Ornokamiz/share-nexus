/* Sala de vídeo pelo navegador: WebRTC em malha com sinalização no PeerJS.
   Cada pessoa pode ligar tela, câmera e microfone; os vídeos aparecem em
   grade. O servidor de sinalização só troca endereços, nunca vê a mídia. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const sfx = window.SNX_EFEITOS || null;
  const PREFIXO = 'sharenexus-';
  const TAMANHO_CODIGO = 6;
  const LIMITE_PARTICIPANTES = 8;
  const PRESETS = {
    auto: { rotulo: '720p · 10 fps (leve)', largura: 1280, altura: 720, fps: 10, bitrate: 1200000 },
    hd1080: { rotulo: '1080p · 60 fps', largura: 1920, altura: 1080, fps: 60, bitrate: 6000000 },
    hd720: { rotulo: '720p · 30 fps', largura: 1280, altura: 720, fps: 30, bitrate: 2500000 },
    sd480: { rotulo: '480p · 24 fps', largura: 854, altura: 480, fps: 24, bitrate: 1200000 }
  };
  const ICE = {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
      { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
      { urls: 'turns:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' }
    ]
  };

  const estado = {
    papel: null, // 'host' | 'viewer'
    codigo: '',
    peer: null,
    selfId: '',
    hostPeerId: '',
    nome: '',
    qualidade: 'auto',
    timer: null,
    teste: false,
    encerrando: false,
    hostConn: null,
    conexoes: new Map(),
    participantes: new Map(),
    chamadas: new Map(),
    tiles: new Map(),
    midiasRemotas: new Map(),
    telaStream: null,
    cameraStream: null,
    micStream: null,
    telaTrack: null,
    cameraTrack: null,
    micTrack: null,
    placeholderVideo: null,
    placeholderAudio: null,
    audioCtx: null,
    audioOsc: null,
    telaAtiva: false,
    cameraAtiva: false,
    micAtiva: false,
    somMudo: true,
    conectado: false
  };

  /* ------------------------------ utilidades ------------------------------ */

  function mensagem(texto, tipo = 'info') {
    const el = $('tx-msg');
    if (!el) return;
    el.textContent = texto;
    el.classList.toggle('erro', tipo === 'erro');
    el.hidden = !texto;
  }

  function definirStatusSala(texto) {
    const el = $('tx-sala-qualidade');
    if (el) el.textContent = texto;
  }

  function gerarCodigo() {
    const bytes = crypto.getRandomValues(new Uint32Array(1));
    return String(100000 + (bytes[0] % 900000));
  }

  function codigoVisivel(codigo) {
    return /^\d{6}$/.test(codigo) ? `${codigo.slice(0, 3)} ${codigo.slice(3)}` : codigo;
  }

  function normalizarCodigo(bruto) {
    let valor = String(bruto || '').trim();
    if (!valor) return '';
    if (/^https?:/i.test(valor) || valor.includes('#sala=') || valor.includes('?sala=')) {
      try {
        const url = new URL(valor, location.href);
        const naHash = new URLSearchParams(url.hash.replace(/^#/, '')).get('sala');
        const naQuery = new URLSearchParams(url.search).get('sala');
        valor = naHash || naQuery || '';
      } catch {
        return '';
      }
    }
    const digitos = valor.replace(/\D/g, '');
    if (digitos.length === TAMANHO_CODIGO) return digitos;
    const letras = valor.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^SNX/, '');
    if (letras.length === 8) return `SNX-${letras.slice(0, 4)}-${letras.slice(4)}`;
    return '';
  }

  const idDoCodigo = (codigo) => PREFIXO + codigo.replace(/-/g, '').toLowerCase();

  function linkDaSala(codigo) {
    const base = location.href.split('#')[0].split('?')[0];
    return `${base}#sala=${codigo}`;
  }

  function codigoDaUrl() {
    const naHash = new URLSearchParams(location.hash.replace(/^#/, '')).get('sala');
    const naQuery = new URLSearchParams(location.search).get('sala');
    return normalizarCodigo(naHash || naQuery || '');
  }

  function papelDaUrl() {
    const naHash = new URLSearchParams(location.hash.replace(/^#/, '')).get('papel');
    return naHash === 'host' ? 'host' : '';
  }

  async function copiar(texto, rotulo) {
    try {
      await navigator.clipboard.writeText(texto);
      mensagem(`${rotulo} copiado. Agora é só colar para a galera.`);
      if (sfx && typeof sfx.tocar === 'function') { try { sfx.tocar('copiar'); } catch {} }
    } catch {
      mensagem(`Não deu para copiar automaticamente. ${rotulo}: ${texto}`, 'erro');
      if (sfx) sfx.falhou();
    }
  }

  function limparUrl() {
    if (location.hash) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch {}
    }
  }

  const temWebRTC = Boolean(
    typeof window.RTCPeerConnection === 'function' &&
    typeof window.Peer === 'function'
  );
  const podeTela = Boolean(
    temWebRTC &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
  const podeCamera = Boolean(
    temWebRTC &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
  const podeMic = podeCamera;

  function ehCelular() {
    try {
      return window.matchMedia('(pointer: coarse)').matches ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    } catch {
      return false;
    }
  }

  function ehAndroid() {
    try {
      return /Android/i.test(navigator.userAgent);
    } catch {
      return false;
    }
  }

  const avisoTelaAndroid = 'O Chrome do Android não tem compartilhamento de tela pelo navegador. ' +
    'Para aparecer no vídeo, use a Câmera. Para transmitir a tela do celular seria preciso um app nativo.';

  /* -------------------------------- telas -------------------------------- */

  function trocarAba(modo) {
    const host = modo !== 'viewer';
    $('tab-host').setAttribute('aria-selected', String(host));
    $('tab-viewer').setAttribute('aria-selected', String(!host));
    $('tab-host').tabIndex = host ? 0 : -1;
    $('tab-viewer').tabIndex = host ? -1 : 0;
    $('form-host').hidden = !host;
    $('form-viewer').hidden = host;
    if (!host) setTimeout(() => $('tx-codigo').focus(), 60);
  }

  function mostrarPainel() {
    $('tx-painel').hidden = false;
    $('tx-sala').hidden = true;
    $('tx-grid').replaceChildren();
    estado.tiles.clear();
    atualizarContagem();
  }

  function mostrarSala(codigo) {
    $('tx-painel').hidden = true;
    $('tx-sala').hidden = false;
    $('tx-codigo-grande').textContent = codigoVisivel(codigo);
    $('tx-sala-nome').textContent = `Sala ${codigoVisivel(codigo)}`;
    definirStatusSala('conectando…');
    $('tx-grid').replaceChildren();
    estado.tiles.clear();
    atualizarContagem();
    atualizarBotoes();
    if (sfx && typeof sfx.salaPronta === 'function') { try { sfx.salaPronta(); } catch {} }
  }

  function atualizarContagem() {
    const el = $('tx-espectadores');
    if (!el) return;
    const n = estado.participantes.size;
    if (n === 0) {
      el.textContent = 'entrando na sala…';
    } else {
      el.textContent = `${n} ${n === 1 ? 'pessoa na sala' : 'pessoas na sala'}`;
    }
  }

  /* --------------------------- mídia e miniaturas --------------------------- */

  function tocar(el) {
    if (!el) return;
    try {
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }

  function pararStream(stream) {
    if (!stream) return;
    try { stream.getTracks().forEach((track) => track.stop()); } catch {}
  }

  function limitarNome(bruto) {
    const nome = String(bruto || '').trim().replace(/\s+/g, ' ').slice(0, 32);
    return nome || 'Convidado';
  }

  function garantirPlaceholders() {
    if (!estado.placeholderVideo) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext('2d');
        if (ctx && canvas.captureStream) {
          ctx.fillStyle = '#0a0a13';
          ctx.fillRect(0, 0, 640, 360);
          ctx.fillStyle = 'rgba(124, 92, 255, .16)';
          ctx.beginPath();
          ctx.arc(320, 172, 128, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#7c5cff';
          ctx.beginPath();
          ctx.arc(320, 148, 32, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#d6d2e6';
          ctx.font = 'bold 20px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('sem vídeo', 320, 232);
          const stream = canvas.captureStream(2);
          estado.placeholderVideo = stream.getVideoTracks()[0] || null;
          estado.placeholderCanvas = canvas;
        }
      } catch {}
    }

    if (!estado.placeholderAudio) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          estado.audioCtx = estado.audioCtx || new AC();
          const destino = estado.audioCtx.createMediaStreamDestination();
          const osc = estado.audioCtx.createOscillator();
          const ganho = estado.audioCtx.createGain();
          ganho.gain.value = 0;
          osc.connect(ganho);
          ganho.connect(destino);
          try { osc.start(); } catch {}
          estado.audioOsc = osc;
          estado.placeholderAudio = destino.stream.getAudioTracks()[0] || null;
        }
      } catch {}
    }
  }

  function trackVideo(tipo) {
    if (tipo === 'tela' && estado.telaAtiva && estado.telaTrack) return estado.telaTrack;
    if (tipo === 'camera' && estado.cameraAtiva && estado.cameraTrack) return estado.cameraTrack;
    return estado.placeholderVideo || null;
  }

  function trackAudio() {
    if (estado.micAtiva && estado.micTrack) return estado.micTrack;
    return estado.placeholderAudio || null;
  }

  function streamLocal(tipo) {
    const tracks = [];
    const video = trackVideo(tipo);
    if (video) tracks.push(video);
    if (tipo === 'tela') {
      const audio = trackAudio();
      if (audio) tracks.push(audio);
    }
    try { return new MediaStream(tracks); } catch { return null; }
  }

  function criarTile(id) {
    const modelo = $('tx-tile-modelo');
    if (!modelo || !modelo.content) return null;
    const node = modelo.content.firstElementChild.cloneNode(true);
    const tile = {
      node,
      videoTela: node.querySelector('.tx-tile-tela'),
      videoCamera: node.querySelector('.tx-tile-camera'),
      audio: node.querySelector('.tx-tile-audio'),
      vazio: node.querySelector('.tx-tile-vazio'),
      avatar: node.querySelector('.tx-tile-avatar'),
      badgeTela: node.querySelector('.tx-badge-tela'),
      badgeCamera: node.querySelector('.tx-badge-camera'),
      badgeMic: node.querySelector('.tx-badge-mic'),
      nome: node.querySelector('.tx-tile-nome'),
      papel: node.querySelector('.tx-tile-papel'),
      botaoTelaCheia: node.querySelector('.tx-tile-full')
    };
    if (id === estado.selfId) node.classList.add('tx-tile-local');
    if (tile.videoTela) tile.videoTela.muted = true;
    if (tile.videoCamera) tile.videoCamera.muted = true;
    if (tile.botaoTelaCheia) {
      tile.botaoTelaCheia.addEventListener('click', () => {
        try {
          if (document.fullscreenElement === node) document.exitFullscreen();
          else if (node.requestFullscreen) node.requestFullscreen();
        } catch {}
      });
    }
    estado.tiles.set(id, tile);
    const grade = $('tx-grid');
    if (grade) grade.appendChild(node);
    return tile;
  }

  function garantirTile(id) {
    return estado.tiles.get(id) || criarTile(id);
  }

  function atualizarTile(id) {
    const pessoa = estado.participantes.get(id);
    const tile = estado.tiles.get(id);
    if (!pessoa || !tile) return;
    const eu = id === estado.selfId;
    const midias = estado.midiasRemotas.get(id) || {};

    const streamTela = eu ? (estado.telaAtiva ? estado.telaStream : null) : (midias.tela || null);
    const streamCamera = eu ? (estado.cameraAtiva ? estado.cameraStream : null) : (midias.camera || null);

    if (tile.videoTela && tile.videoTela.srcObject !== streamTela) tile.videoTela.srcObject = streamTela;
    if (tile.videoCamera && tile.videoCamera.srcObject !== streamCamera) tile.videoCamera.srcObject = streamCamera;
    if (!eu && tile.audio) {
      if (tile.audio.srcObject !== (midias.tela || null)) tile.audio.srcObject = midias.tela || null;
      tile.audio.muted = estado.somMudo;
    }

    const temTela = Boolean(pessoa.tela);
    const temCamera = Boolean(pessoa.camera);
    tile.node.classList.toggle('tem-tela', temTela);
    tile.node.classList.toggle('so-camera', !temTela && temCamera);
    if (tile.videoTela) tile.videoTela.hidden = !temTela;
    if (tile.videoCamera) tile.videoCamera.hidden = !temCamera;
    if (tile.vazio) tile.vazio.hidden = temTela || temCamera;
    if (tile.badgeTela) tile.badgeTela.hidden = !temTela;
    if (tile.badgeCamera) tile.badgeCamera.hidden = !temCamera;
    if (tile.badgeMic) {
      tile.badgeMic.textContent = pessoa.mic ? 'Mic ligado' : 'Mic mudo';
      tile.badgeMic.classList.toggle('off', !pessoa.mic);
    }
    if (tile.nome) tile.nome.textContent = pessoa.nome || 'Convidado';
    if (tile.papel) {
      let papel = pessoa.host ? 'criou a sala' : 'na sala';
      if (eu) papel += ' · você';
      tile.papel.textContent = papel;
    }
    if (tile.avatar) {
      const inicial = (pessoa.nome || '?').trim().charAt(0).toUpperCase();
      tile.avatar.textContent = inicial || '?';
    }

    if (temTela) tocar(tile.videoTela);
    else if (tile.videoTela) tile.videoTela.pause();
    if (temCamera) tocar(tile.videoCamera);
    else if (tile.videoCamera) tile.videoCamera.pause();
    if (!eu && !estado.somMudo && tile.audio) tocar(tile.audio);
  }

  function anexarMidiaRemota(peerId, tipo, stream) {
    const midias = estado.midiasRemotas.get(peerId) || {};
    midias[tipo] = stream;
    estado.midiasRemotas.set(peerId, midias);
    garantirTile(peerId);
    atualizarTile(peerId);
  }

  function aplicarSom() {
    for (const [id, tile] of estado.tiles) {
      if (id === estado.selfId || !tile.audio) continue;
      tile.audio.muted = estado.somMudo;
      if (!estado.somMudo) tocar(tile.audio);
    }
    atualizarBotoes();
  }

  /* -------------------------------- captura -------------------------------- */

  function qualidadeAtual() {
    return PRESETS[estado.qualidade] || PRESETS.auto;
  }

  function streamDeTeste(rotulo, cor) {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    let quadro = 0;
    const pintar = () => {
      if (!ctx || canvas.__parar) return;
      quadro++;
      ctx.fillStyle = '#0b0b14';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const x = 90 + (Math.sin(quadro / 20) + 1) * 260;
      ctx.fillStyle = cor || '#7c5cff';
      ctx.fillRect(x, 130, 340, 220);
      ctx.fillStyle = '#3ddc97';
      ctx.beginPath();
      ctx.arc(800, 245, 86, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f0eff8';
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(rotulo || 'teste', 60, 445);
      ctx.font = '24px monospace';
      ctx.fillText(`quadro ${quadro}`, 60, 488);
      requestAnimationFrame(pintar);
    };
    pintar();
    let stream;
    try { stream = canvas.captureStream(15); } catch { stream = new MediaStream(); }
    const video = stream.getVideoTracks()[0];
    if (video) video.addEventListener('ended', () => { canvas.__parar = true; });
    return stream;
  }

  function micDeTeste() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const destino = ctx.createMediaStreamDestination();
      const osc = ctx.createOscillator();
      const ganho = ctx.createGain();
      ganho.gain.value = 0.04;
      osc.frequency.value = 440;
      osc.connect(ganho);
      ganho.connect(destino);
      try { osc.start(); } catch {}
      const stream = destino.stream;
      stream.getAudioTracks().forEach((track) => {
        track.addEventListener('ended', () => {
          try { osc.stop(); ctx.close(); } catch {}
        });
      });
      return stream;
    } catch {
      return new MediaStream();
    }
  }

  function capturarTelaStream() {
    if (estado.teste) return Promise.resolve(streamDeTeste('TELA DE TESTE', '#7c5cff'));
    if (!podeTela) {
      return Promise.reject(Object.assign(new Error('sem-suporte'), { name: 'NotSupportedError' }));
    }
    const q = qualidadeAtual();
    return navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: q.fps, max: q.fps },
        width: { ideal: q.largura },
        height: { ideal: q.altura }
      },
      audio: false
    });
  }

  function capturarCameraStream() {
    if (estado.teste) return Promise.resolve(streamDeTeste('CÂMERA DE TESTE', '#3ddc97'));
    if (!podeCamera) {
      return Promise.reject(Object.assign(new Error('sem-suporte'), { name: 'NotSupportedError' }));
    }
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
  }

  function capturarMicStream() {
    if (estado.teste) return Promise.resolve(micDeTeste());
    if (!podeMic) {
      return Promise.reject(Object.assign(new Error('sem-suporte'), { name: 'NotSupportedError' }));
    }
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
  }

  function sincronizarTrack(tipo) {
    for (const [chave, call] of estado.chamadas) {
      if (!chave.endsWith('|' + tipo)) continue;
      const pc = call.peerConnection;
      if (!pc || typeof pc.getSenders !== 'function') continue;
      for (const sender of pc.getSenders()) {
        if (!sender || !sender.track || typeof sender.replaceTrack !== 'function') continue;
        const atual = sender.track;
        if (atual.kind === 'video') {
          const alvo = trackVideo(tipo);
          if (alvo && alvo !== atual) { try { sender.replaceTrack(alvo); } catch {} }
        } else if (tipo === 'tela' && atual.kind === 'audio') {
          const alvo = trackAudio();
          if (alvo && alvo !== atual) { try { sender.replaceTrack(alvo); } catch {} }
        }
      }
    }
  }

  function publicarEstado() {
    const eu = estado.participantes.get(estado.selfId);
    if (eu) {
      eu.tela = estado.telaAtiva;
      eu.camera = estado.cameraAtiva;
      eu.mic = estado.micAtiva;
      atualizarTile(estado.selfId);
    }
    if (estado.papel === 'host') {
      anunciarRoster();
    } else if (estado.hostConn) {
      try {
        estado.hostConn.send({
          tipo: 'estado',
          estado: { tela: estado.telaAtiva, camera: estado.cameraAtiva, mic: estado.micAtiva }
        });
      } catch {}
    }
  }

  async function alternarTela() {
    if (estado.telaAtiva) { desligarTela(); return; }
    if (!podeTela && ehAndroid()) {
      mensagem(avisoTelaAndroid, 'erro');
      return;
    }
    try {
      const stream = await capturarTelaStream();
      const track = stream.getVideoTracks()[0];
      if (!track) {
        pararStream(stream);
        throw Object.assign(new Error('sem-video'), { name: 'NotFoundError' });
      }
      estado.telaStream = stream;
      estado.telaTrack = track;
      estado.telaAtiva = true;
      track.addEventListener('ended', () => {
        if (estado.telaTrack === track) desligarTela();
      });
      sincronizarTrack('tela');
      atualizarTile(estado.selfId);
      atualizarBotoes();
      publicarEstado();
      mensagem('Tela compartilhada. Toque no mesmo botão para parar.');
    } catch (erro) {
      estado.telaAtiva = false;
      const nome = erro && erro.name;
      if (nome === 'NotAllowedError' || nome === 'AbortError') {
        mensagem('Você cancelou o compartilhamento de tela.');
      } else if (nome === 'NotSupportedError' || ehAndroid()) {
        mensagem(avisoTelaAndroid, 'erro');
      } else {
        mensagem('Não foi possível capturar a tela. Tente outra janela ou aba.', 'erro');
      }
      atualizarBotoes();
    }
  }

  function desligarTela() {
    estado.telaTrack = null;
    estado.telaAtiva = false;
    pararStream(estado.telaStream);
    estado.telaStream = null;
    const tile = estado.tiles.get(estado.selfId);
    if (tile && tile.videoTela) tile.videoTela.srcObject = null;
    sincronizarTrack('tela');
    atualizarTile(estado.selfId);
    atualizarBotoes();
    publicarEstado();
  }

  async function alternarCamera() {
    if (estado.cameraAtiva) { desligarCamera(); return; }
    try {
      const stream = await capturarCameraStream();
      const track = stream.getVideoTracks()[0];
      if (!track) {
        pararStream(stream);
        throw Object.assign(new Error('sem-video'), { name: 'NotFoundError' });
      }
      estado.cameraStream = stream;
      estado.cameraTrack = track;
      estado.cameraAtiva = true;
      track.addEventListener('ended', () => {
        if (estado.cameraTrack === track) desligarCamera();
      });
      sincronizarTrack('camera');
      atualizarTile(estado.selfId);
      atualizarBotoes();
      publicarEstado();
      mensagem('Câmera ligada. Toque no mesmo botão para desligar.');
    } catch (erro) {
      estado.cameraAtiva = false;
      const nome = erro && erro.name;
      if (nome === 'NotAllowedError') {
        mensagem('Permissão de câmera negada. Libere a câmera no navegador e tente de novo.', 'erro');
      } else if (nome === 'NotFoundError' || nome === 'DevicesNotFoundError') {
        mensagem('Nenhuma câmera foi encontrada neste aparelho.', 'erro');
      } else {
        mensagem('Não foi possível ligar a câmera agora.', 'erro');
      }
      atualizarBotoes();
    }
  }

  function desligarCamera() {
    estado.cameraTrack = null;
    estado.cameraAtiva = false;
    pararStream(estado.cameraStream);
    estado.cameraStream = null;
    const tile = estado.tiles.get(estado.selfId);
    if (tile && tile.videoCamera) tile.videoCamera.srcObject = null;
    sincronizarTrack('camera');
    atualizarTile(estado.selfId);
    atualizarBotoes();
    publicarEstado();
  }

  async function alternarMic() {
    if (estado.micAtiva) {
      estado.micTrack = null;
      estado.micAtiva = false;
      pararStream(estado.micStream);
      estado.micStream = null;
      sincronizarTrack('tela');
      atualizarBotoes();
      publicarEstado();
      mensagem('Microfone mutado.');
      return;
    }
    try {
      const stream = await capturarMicStream();
      const track = stream.getAudioTracks()[0];
      if (!track) {
        pararStream(stream);
        throw Object.assign(new Error('sem-audio'), { name: 'NotFoundError' });
      }
      estado.micStream = stream;
      estado.micTrack = track;
      estado.micAtiva = true;
      track.addEventListener('ended', () => {
        if (estado.micTrack === track) alternarMic();
      });
      sincronizarTrack('tela');
      atualizarBotoes();
      publicarEstado();
      mensagem('Microfone ligado. Toque no mesmo botão para mutar.');
    } catch (erro) {
      estado.micAtiva = false;
      const nome = erro && erro.name;
      if (nome === 'NotAllowedError') {
        mensagem('Permissão de microfone negada. Libere o microfone no navegador e tente de novo.', 'erro');
      } else if (nome === 'NotFoundError' || nome === 'DevicesNotFoundError') {
        mensagem('Nenhum microfone foi encontrado neste aparelho.', 'erro');
      } else {
        mensagem('Não foi possível ligar o microfone agora.', 'erro');
      }
      atualizarBotoes();
    }
  }

  function alternarSom() {
    estado.somMudo = !estado.somMudo;
    if (estado.audioCtx && estado.audioCtx.state === 'suspended') {
      try { estado.audioCtx.resume(); } catch {}
    }
    aplicarSom();
    mensagem(estado.somMudo ? 'Som dos outros participantes mutado.' : 'Som ativado.');
  }

  function atualizarBotoes() {
    const lista = [
      ['btn-tela', estado.telaAtiva, 'Parar tela', 'Compartilhar tela'],
      ['btn-camera', estado.cameraAtiva, 'Desligar câmera', 'Ligar câmera'],
      ['btn-mic', estado.micAtiva, 'Mutar microfone', 'Ativar microfone']
    ];
    for (const [id, ativo, textoAtivo, textoInativo] of lista) {
      const botao = $(id);
      if (botao) {
        botao.classList.toggle('ativo', ativo);
        botao.setAttribute('aria-pressed', String(ativo));
      }
      const texto = $(id + '-texto');
      if (texto) texto.textContent = ativo ? textoAtivo : textoInativo;
    }
    const som = $('btn-som');
    if (som) {
      som.classList.toggle('ativo', !estado.somMudo);
      som.setAttribute('aria-pressed', String(!estado.somMudo));
    }
    const somTexto = $('btn-som-texto');
    if (somTexto) somTexto.textContent = estado.somMudo ? 'Ativar som' : 'Mutar som';
  }

  /* ------------------------------ participantes ------------------------------ */

  function registrarParticipante(dados) {
    if (!dados || !dados.id) return null;
    const atual = estado.participantes.get(dados.id) || {};
    const pessoa = {
      id: dados.id,
      nome: limitarNome(dados.nome !== undefined ? dados.nome : atual.nome),
      host: dados.host !== undefined ? Boolean(dados.host) : Boolean(atual.host),
      tela: dados.tela !== undefined ? Boolean(dados.tela) : Boolean(atual.tela),
      camera: dados.camera !== undefined ? Boolean(dados.camera) : Boolean(atual.camera),
      mic: dados.mic !== undefined ? Boolean(dados.mic) : Boolean(atual.mic)
    };
    estado.participantes.set(pessoa.id, pessoa);
    garantirTile(pessoa.id);
    atualizarTile(pessoa.id);
    atualizarContagem();
    return pessoa;
  }

  function removerParticipante(id) {
    if (!id) return;
    estado.participantes.delete(id);
    for (const tipo of ['tela', 'camera']) {
      const chave = id + '|' + tipo;
      const call = estado.chamadas.get(chave);
      if (call) {
        try { call.close(); } catch {}
        estado.chamadas.delete(chave);
      }
    }
    estado.midiasRemotas.delete(id);
    const tile = estado.tiles.get(id);
    if (tile) {
      if (tile.videoTela) tile.videoTela.srcObject = null;
      if (tile.videoCamera) tile.videoCamera.srcObject = null;
      if (tile.audio) {
        try { tile.audio.pause(); } catch {}
        tile.audio.srcObject = null;
      }
      tile.node.remove();
      estado.tiles.delete(id);
    }
    atualizarContagem();
  }

  function montarRoster() {
    return Array.from(estado.participantes.values()).map((pessoa) => ({
      id: pessoa.id,
      nome: pessoa.nome,
      host: pessoa.host,
      tela: pessoa.tela,
      camera: pessoa.camera,
      mic: pessoa.mic
    }));
  }

  function enviarRosterPara(conn) {
    if (!conn) return;
    try { conn.send({ tipo: 'roster', membros: montarRoster() }); } catch {}
  }

  function anunciarRoster() {
    const mensagemRoster = { tipo: 'roster', membros: montarRoster() };
    for (const conn of estado.conexoes.values()) {
      try { conn.send(mensagemRoster); } catch {}
    }
    atualizarContagem();
    sincronizarChamadas();
  }

  function aplicarRoster(membros) {
    const vistos = new Set();
    for (const item of membros) {
      if (!item || !item.id) continue;
      vistos.add(item.id);
      const atual = estado.participantes.get(item.id) || {};
      const eu = item.id === estado.selfId;
      registrarParticipante({
        id: item.id,
        nome: item.nome !== undefined ? item.nome : atual.nome,
        host: Boolean(item.host),
        tela: eu ? atual.tela : Boolean(item.tela),
        camera: eu ? atual.camera : Boolean(item.camera),
        mic: eu ? atual.mic : Boolean(item.mic)
      });
    }
    for (const id of Array.from(estado.participantes.keys())) {
      if (!vistos.has(id) && id !== estado.selfId) removerParticipante(id);
    }
    sincronizarChamadas();
  }

  /* -------------------------------- chamadas -------------------------------- */

  function iniciarChamadas(peerId) {
    if (!estado.peer || !peerId) return;
    for (const tipo of ['tela', 'camera']) {
      const chave = peerId + '|' + tipo;
      if (estado.chamadas.has(chave)) continue;
      const stream = streamLocal(tipo);
      if (!stream) continue;
      let call = null;
      try { call = estado.peer.call(peerId, stream, { metadata: { tipo } }); } catch {}
      if (call) registrarChamada(peerId, tipo, call);
    }
  }

  function registrarChamada(peerId, tipo, call) {
    const chave = peerId + '|' + tipo;
    estado.chamadas.set(chave, call);
    call.on('stream', (remoto) => {
      if (remoto) anexarMidiaRemota(peerId, tipo, remoto);
    });
    call.on('close', () => {
      if (estado.chamadas.get(chave) === call) estado.chamadas.delete(chave);
      const midias = estado.midiasRemotas.get(peerId);
      if (midias && midias[tipo]) {
        delete midias[tipo];
        atualizarTile(peerId);
      }
    });
    call.on('error', () => {
      if (estado.chamadas.get(chave) === call) estado.chamadas.delete(chave);
    });
  }

  function responderChamada(call) {
    if (!call || !call.peer) return;
    const tipo = (call.metadata && call.metadata.tipo === 'camera') ? 'camera' : 'tela';
    const chave = call.peer + '|' + tipo;
    if (estado.chamadas.has(chave)) {
      try { call.close(); } catch {}
      return;
    }
    registrarChamada(call.peer, tipo, call);
    const stream = streamLocal(tipo);
    try {
      if (stream) call.answer(stream);
      else {
        estado.chamadas.delete(chave);
        call.close();
      }
    } catch {
      estado.chamadas.delete(chave);
      try { call.close(); } catch {}
    }
  }

  function sincronizarChamadas() {
    if (!estado.peer || !estado.selfId || estado.encerrando) return;
    for (const id of estado.participantes.keys()) {
      if (id === estado.selfId) continue;
      // O lado com o id "menor" inicia; o outro responde. Assim ninguém
      // abre duas chamadas para o mesmo par e não há briga de ofertas.
      if (estado.selfId >= id) continue;
      iniciarChamadas(id);
    }
  }

  /* ------------------------------- anfitrião ------------------------------- */

  function iniciarHost(nome, qualidade) {
    if (estado.peer || estado.papel) return;
    if (!temWebRTC) {
      mensagem('Seu navegador não tem o que é preciso para a sala de vídeo. Use Chrome, Edge, Firefox ou Safari atualizado.', 'erro');
      return;
    }
    estado.teste = estado.teste || new URLSearchParams(location.search).has('teste');
    estado.papel = 'host';
    estado.nome = limitarNome(nome || 'Anfitrião');
    estado.qualidade = PRESETS[qualidade] ? qualidade : 'auto';
    estado.encerrando = false;
    estado.codigo = gerarCodigo();
    garantirPlaceholders();
    mostrarSala(estado.codigo);
    abrirPeerHost(0);
  }

  function abrirPeerHost(tentativa) {
    const codigo = estado.codigo;
    let peer;
    try {
      peer = new Peer(idDoCodigo(codigo), { debug: 0, config: ICE });
    } catch {
      mensagem('Não foi possível abrir a sala agora. Recarregue a página e tente de novo.', 'erro');
      encerrarSala('');
      return;
    }
    estado.peer = peer;

    peer.on('open', (id) => {
      if (estado.encerrando) return;
      estado.selfId = id;
      estado.hostPeerId = id;
      definirStatusSala('sala aberta · mande o código');
      registrarParticipante({
        id,
        nome: estado.nome,
        host: true,
        tela: estado.telaAtiva,
        camera: estado.cameraAtiva,
        mic: estado.micAtiva
      });
      anunciarRoster();
    });

    peer.on('connection', (conn) => configurarConexaoHost(conn));
    peer.on('call', (call) => responderChamada(call));
    peer.on('disconnected', () => {
      if (estado.encerrando) return;
      try { peer.reconnect(); } catch {}
    });
    peer.on('error', (erro) => tratarErroHost(erro, tentativa));
  }

  function configurarConexaoHost(conn) {
    conn.on('open', () => {
      if (!estado.encerrando) estado.conexoes.set(conn.peer, conn);
    });
    conn.on('data', (dado) => tratarMensagemHost(conn, dado));
    conn.on('close', () => {
      if (estado.encerrando) return;
      estado.conexoes.delete(conn.peer);
      removerParticipante(conn.peer);
      anunciarRoster();
    });
    conn.on('error', () => {});
  }

  function tratarMensagemHost(conn, dado) {
    if (!dado || typeof dado !== 'object') return;
    if (dado.tipo === 'entrar') {
      if (!estado.participantes.has(conn.peer) && estado.participantes.size >= LIMITE_PARTICIPANTES) {
        try { conn.send({ tipo: 'recusado', motivo: 'cheia' }); } catch {}
        setTimeout(() => { try { conn.close(); } catch {} }, 500);
        return;
      }
      estado.conexoes.set(conn.peer, conn);
      registrarParticipante({ id: conn.peer, nome: dado.nome, host: false });
      enviarRosterPara(conn);
      anunciarRoster();
      if (sfx && typeof sfx.visitanteEntrou === 'function') { try { sfx.visitanteEntrou(); } catch {} }
      return;
    }
    if (dado.tipo === 'estado') {
      const pessoa = estado.participantes.get(conn.peer);
      if (!pessoa || !dado.estado) return;
      pessoa.tela = Boolean(dado.estado.tela);
      pessoa.camera = Boolean(dado.estado.camera);
      pessoa.mic = Boolean(dado.estado.mic);
      atualizarTile(conn.peer);
      anunciarRoster();
      return;
    }
    if (dado.tipo === 'sair') {
      estado.conexoes.delete(conn.peer);
      removerParticipante(conn.peer);
      anunciarRoster();
    }
  }

  function tratarErroHost(erro, tentativa) {
    const tipo = erro && erro.type;
    if (estado.encerrando) return;
    if (tipo === 'unavailable-id' && tentativa < 3) {
      estado.codigo = gerarCodigo();
      const grande = $('tx-codigo-grande');
      if (grande) grande.textContent = codigoVisivel(estado.codigo);
      const nomeSala = $('tx-sala-nome');
      if (nomeSala) nomeSala.textContent = `Sala ${codigoVisivel(estado.codigo)}`;
      for (const conn of estado.conexoes.values()) { try { conn.close(); } catch {} }
      estado.conexoes.clear();
      for (const call of estado.chamadas.values()) { try { call.close(); } catch {} }
      estado.chamadas.clear();
      for (const tile of estado.tiles.values()) tile.node.remove();
      estado.tiles.clear();
      estado.participantes.clear();
      estado.midiasRemotas.clear();
      try { if (estado.peer) estado.peer.destroy(); } catch {}
      estado.peer = null;
      abrirPeerHost(tentativa + 1);
      return;
    }
    if (tipo === 'network' || tipo === 'server-error' || tipo === 'socket-error') {
      definirStatusSala('conexão instável · tentando de novo');
      setTimeout(() => {
        if (!estado.encerrando && estado.peer) {
          try { estado.peer.reconnect(); } catch {}
        }
      }, 1600);
      return;
    }
    if (tipo === 'peer-unavailable') return;
    definirStatusSala('não foi possível ligar a sala');
    mensagem('A sala não abriu por um problema de conexão. Recarregue a página e tente de novo.', 'erro');
  }

  /* -------------------------------- visitante ------------------------------- */

  function entrarSala(codigo, nome) {
    if (estado.peer || estado.papel) return;
    if (!temWebRTC) {
      mensagem('Seu navegador não tem o que é preciso para entrar na sala. Use Chrome, Edge, Firefox ou Safari atualizado.', 'erro');
      return;
    }
    estado.teste = estado.teste || new URLSearchParams(location.search).has('teste');
    estado.papel = 'viewer';
    estado.codigo = codigo;
    estado.nome = limitarNome(nome);
    estado.hostPeerId = idDoCodigo(codigo);
    estado.encerrando = false;
    estado.conectado = false;
    garantirPlaceholders();
    mostrarSala(codigo);

    let peer;
    try {
      peer = new Peer(undefined, { debug: 0, config: ICE });
    } catch {
      mensagem('Não foi possível conectar agora. Recarregue a página e tente de novo.', 'erro');
      encerrarSala('');
      return;
    }
    estado.peer = peer;
    estado.timer = setTimeout(() => {
      if (!estado.conectado && !estado.encerrando) {
        mensagem('A sala não respondeu. Confira o código e se quem criou a sala ainda está com a página aberta.', 'erro');
        encerrarSala('');
      }
    }, 16000);

    peer.on('open', (id) => {
      if (estado.encerrando) return;
      estado.selfId = id;
      registrarParticipante({
        id,
        nome: estado.nome,
        host: false,
        tela: estado.telaAtiva,
        camera: estado.cameraAtiva,
        mic: estado.micAtiva
      });
      const conn = peer.connect(estado.hostPeerId, { reliable: true });
      if (!conn) return;
      estado.hostConn = conn;
      conn.on('open', () => {
        try { conn.send({ tipo: 'entrar', nome: estado.nome }); } catch {}
        // Se a pessoa já ligou tela/câmera/mic antes da conexão abrir, o host
        // precisa saber para mostrar os selos certos na grade.
        if (estado.telaAtiva || estado.cameraAtiva || estado.micAtiva) {
          try {
            conn.send({
              tipo: 'estado',
              estado: { tela: estado.telaAtiva, camera: estado.cameraAtiva, mic: estado.micAtiva }
            });
          } catch {}
        }
      });
      conn.on('data', (dado) => tratarMensagemViewer(dado));
      conn.on('close', () => {
        if (estado.encerrando) return;
        mensagem('A sala foi encerrada por quem criou.', 'erro');
        encerrarSala('');
      });
      conn.on('error', () => {});
    });

    peer.on('call', (call) => responderChamada(call));
    peer.on('disconnected', () => {
      if (estado.encerrando) return;
      try { peer.reconnect(); } catch {}
    });
    peer.on('error', (erro) => tratarErroViewer(erro));
  }

  function tratarMensagemViewer(dado) {
    if (!dado || typeof dado !== 'object') return;
    if (dado.tipo === 'roster') {
      estado.conectado = true;
      if (estado.timer) {
        clearTimeout(estado.timer);
        estado.timer = null;
      }
      definirStatusSala('conectado · ao vivo');
      aplicarRoster(Array.isArray(dado.membros) ? dado.membros : []);
      return;
    }
    if (dado.tipo === 'recusado') {
      mensagem(dado.motivo === 'cheia'
        ? 'A sala já está cheia (8 pessoas). Peça para alguém sair e tente de novo.'
        : 'Não foi possível entrar nessa sala.', 'erro');
      encerrarSala('');
      return;
    }
    if (dado.tipo === 'fechar') {
      mensagem('A sala foi encerrada por quem criou.', 'erro');
      encerrarSala('');
    }
  }

  function tratarErroViewer(erro) {
    const tipo = erro && erro.type;
    if (estado.encerrando) return;
    if (tipo === 'peer-unavailable') {
      mensagem('Essa sala não existe ou já foi fechada. Confira o código e tente de novo.', 'erro');
      encerrarSala('');
      return;
    }
    if (tipo === 'network' || tipo === 'server-error' || tipo === 'socket-error') {
      definirStatusSala('conexão instável · tentando de novo');
      setTimeout(() => {
        if (!estado.encerrando && estado.peer) {
          try { estado.peer.reconnect(); } catch {}
        }
      }, 1600);
    }
  }

  /* -------------------------------- encerrar -------------------------------- */

  function encerrarSala(texto) {
    estado.encerrando = true;
    if (estado.timer) {
      clearTimeout(estado.timer);
      estado.timer = null;
    }

    if (estado.papel === 'host') {
      for (const conn of estado.conexoes.values()) {
        try { conn.send({ tipo: 'fechar' }); } catch {}
      }
    }

    for (const call of estado.chamadas.values()) {
      try { call.close(); } catch {}
    }
    estado.chamadas.clear();

    for (const conn of estado.conexoes.values()) {
      try { conn.close(); } catch {}
    }
    estado.conexoes.clear();
    if (estado.hostConn) {
      try { estado.hostConn.close(); } catch {}
      estado.hostConn = null;
    }
    if (estado.peer) {
      try { estado.peer.destroy(); } catch {}
      estado.peer = null;
    }

    pararStream(estado.telaStream);
    pararStream(estado.cameraStream);
    pararStream(estado.micStream);
    estado.telaStream = null;
    estado.cameraStream = null;
    estado.micStream = null;
    estado.telaTrack = null;
    estado.cameraTrack = null;
    estado.micTrack = null;
    estado.telaAtiva = false;
    estado.cameraAtiva = false;
    estado.micAtiva = false;
    estado.somMudo = true;

    estado.participantes.clear();
    estado.midiasRemotas.clear();
    for (const tile of estado.tiles.values()) {
      if (tile.videoTela) tile.videoTela.srcObject = null;
      if (tile.videoCamera) tile.videoCamera.srcObject = null;
      if (tile.audio) tile.audio.srcObject = null;
      tile.node.remove();
    }
    estado.tiles.clear();

    estado.selfId = '';
    estado.hostPeerId = '';
    estado.codigo = '';
    estado.papel = null;
    estado.conectado = false;
    estado.encerrando = true;

    mostrarPainel();
    limparUrl();
    if (texto) mensagem(texto);
  }

  /* --------------------------------- eventos -------------------------------- */

  function ligarEventos() {
    const tabHost = $('tab-host');
    const tabViewer = $('tab-viewer');
    if (tabHost) tabHost.addEventListener('click', () => trocarAba('host'));
    if (tabViewer) tabViewer.addEventListener('click', () => trocarAba('viewer'));

    const iniciar = $('btn-iniciar');
    if (iniciar) {
      iniciar.addEventListener('click', () => {
        const nome = limitarNome($('tx-nome') ? $('tx-nome').value : '');
        const qualidade = $('tx-qualidade') ? $('tx-qualidade').value : 'auto';
        mensagem('');
        iniciarHost(nome, qualidade);
      });
    }

    const assistir = $('btn-assistir');
    if (assistir) {
      assistir.addEventListener('click', () => {
        const bruto = $('tx-codigo') ? $('tx-codigo').value : '';
        const codigo = normalizarCodigo(bruto) || normalizarCodigo(codigoDaUrl());
        if (!codigo) {
          mensagem('Digite o código de 6 números da sala ou cole o link completo.', 'erro');
          return;
        }
        const nome = limitarNome($('tx-nome-viewer') ? $('tx-nome-viewer').value : '');
        mensagem('');
        entrarSala(codigo, nome);
      });
    }

    const campoCodigo = $('tx-codigo');
    if (campoCodigo) {
      campoCodigo.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && assistir) assistir.click();
      });
      campoCodigo.addEventListener('blur', () => {
        const codigo = normalizarCodigo(campoCodigo.value);
        if (codigo) campoCodigo.value = codigoVisivel(codigo);
      });
    }

    const copiarCodigo = $('btn-copiar-codigo');
    if (copiarCodigo) {
      copiarCodigo.addEventListener('click', () => {
        if (estado.codigo) copiar(estado.codigo, 'Código');
      });
    }
    const copiarLink = $('btn-copiar-link');
    if (copiarLink) {
      copiarLink.addEventListener('click', () => {
        if (estado.codigo) copiar(linkDaSala(estado.codigo), 'Link');
      });
    }

    const acoes = [
      ['btn-tela', alternarTela],
      ['btn-camera', alternarCamera],
      ['btn-mic', alternarMic],
      ['btn-som', alternarSom]
    ];
    for (const [id, acao] of acoes) {
      const botao = $(id);
      if (botao) botao.addEventListener('click', acao);
    }

    const sair = $('btn-sair');
    if (sair) {
      sair.addEventListener('click', () => {
        if (estado.papel === 'host') encerrarSala('Você encerrou a sala.');
        else encerrarSala('Você saiu da sala.');
      });
    }

    window.addEventListener('beforeunload', () => {
      estado.encerrando = true;
      pararStream(estado.telaStream);
      pararStream(estado.cameraStream);
      pararStream(estado.micStream);
      try { if (estado.peer) estado.peer.destroy(); } catch {}
    });
  }

  function iniciar() {
    estado.teste = new URLSearchParams(location.search).has('teste');
    garantirPlaceholders();
    ligarEventos();
    atualizarBotoes();

    if (!temWebRTC) {
      mensagem('Seu navegador não consegue abrir a sala de vídeo. Use Chrome, Edge, Firefox ou Safari atualizado.', 'erro');
    }

    if (!podeTela) {
      const botaoTela = $('btn-tela');
      if (botaoTela) {
        botaoTela.title = ehAndroid()
          ? avisoTelaAndroid
          : 'Este navegador pode não permitir compartilhar a tela. No celular, tente a câmera.';
      }
    }

    const codigo = codigoDaUrl();
    const papel = papelDaUrl();

    if (estado.teste && !codigo) {
      iniciarHost('Teste', 'auto');
      return;
    }
    if (codigo && papel === 'host') {
      iniciarHost('Anfitrião', 'auto');
      return;
    }
    if (codigo) {
      trocarAba('viewer');
      const campo = $('tx-codigo');
      if (campo) campo.value = codigoVisivel(codigo);
      const campoNome = $('tx-nome-viewer');
      if (campoNome && !campoNome.value) campoNome.value = 'Convidado';
      entrarSala(codigo, 'Convidado');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
