/* Transmissão de tela pelo navegador: WebRTC ponto a ponto com sinalização
   no serviço público PeerJS (sem conta) e STUN/TURN abertos.
   O vídeo vai do navegador de quem transmite direto para quem assiste; o
   servidor de sinalização só troca os endereços, nunca vê a tela. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const sfx = window.SNX_EFEITOS || null;
  const PREFIXO = 'sharenexus-';
  const TAMANHO_CODIGO = 6;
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
    papel: null,
    codigo: '',
    peer: null,
    stream: null,
    nome: '',
    qualidade: 'auto',
    espectadores: new Map(),
    conexoes: new Set(),
    conn: null,
    call: null,
    timer: null,
    teste: false,
    encerrando: false
  };

  /* ------------------------------ utilidades ------------------------------ */

  function mensagem(texto, tipo = 'info') {
    const el = $('tx-msg');
    if (!el) return;
    el.textContent = texto;
    el.classList.toggle('erro', tipo === 'erro');
    el.hidden = !texto;
  }

  function definirStatus(texto) {
    const el = $('tx-status-assistir');
    if (el) el.textContent = texto;
  }

  function gerarCodigo() {
    // 6 números, sem começar com zero para ninguém perder o primeiro dígito.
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

    // Formato novo: 6 números, com ou sem espaço.
    const digitos = valor.replace(/\D/g, '');
    if (digitos.length === TAMANHO_CODIGO) return digitos;

    // Formato antigo SNX-XXXX-XXXX continua aceito para não quebrar links.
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
      mensagem(`${rotulo} copiado. Agora é só colar para a pessoa.`);
      if (sfx) sfx.tocar('copiar');
    } catch {
      mensagem(`Não deu para copiar automaticamente. ${rotulo}: ${texto}`, 'erro');
      if (sfx) sfx.falhou();
    }
  }

  /* Assistir não precisa de getDisplayMedia: no Chrome do celular esse
     recurso não existe, mas o WebRTC funciona normalmente para receber vídeo. */
  const temWebRTC = Boolean(
    typeof window.RTCPeerConnection === 'function' &&
    typeof window.Peer === 'function'
  );
  const podeTransmitir = Boolean(
    temWebRTC &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
  const podeAssistir = temWebRTC;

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
    $('tx-assistir').hidden = true;
  }

  function mostrarSala(codigo) {
    $('tx-painel').hidden = true;
    $('tx-assistir').hidden = true;
    $('tx-sala').hidden = false;
    $('tx-codigo-grande').textContent = codigoVisivel(codigo);
    $('tx-sala-qualidade').textContent = PRESETS[estado.qualidade].rotulo;
    atualizarEspectadores();
    if (sfx) sfx.salaPronta();
  }

  function mostrarAssistir(codigo) {
    $('tx-painel').hidden = true;
    $('tx-sala').hidden = true;
    $('tx-assistir').hidden = false;
    $('tx-sala-nome').textContent = `Sala ${codigoVisivel(codigo)}`;
    $('tx-assistir-qualidade').textContent = 'aguardando vídeo';
    const espera = $('tx-espera');
    espera.hidden = false;
    espera.classList.remove('toque');
    const spinner = espera.querySelector('.tx-spinner');
    if (spinner) spinner.hidden = false;
    const titulo = espera.querySelector('b');
    if (titulo) titulo.textContent = 'Conectando à transmissão…';
    const dica = espera.querySelector('small');
    if (dica) dica.textContent = 'Isso costuma levar só alguns segundos.';
  }

  function atualizarEspectadores() {
    const n = estado.espectadores.size;
    $('tx-espectadores').textContent = n === 0
      ? 'ninguém assistindo ainda'
      : `${n} ${n === 1 ? 'pessoa assistindo' : 'pessoas assistindo'}`;
  }

  function pararMidia() {
    if (estado.stream) {
      for (const trilha of estado.stream.getTracks()) {
        try { trilha.stop(); } catch {}
      }
      estado.stream = null;
    }
    for (const { call } of estado.espectadores.values()) {
      try { call.close(); } catch {}
    }
    estado.espectadores.clear();
    for (const conn of estado.conexoes) {
      try { conn.close(); } catch {}
    }
    estado.conexoes.clear();
    if (estado.conn) {
      try { estado.conn.close(); } catch {}
      estado.conn = null;
    }
    if (estado.call) {
      try { estado.call.close(); } catch {}
      estado.call = null;
    }
    if (estado.timer) {
      clearTimeout(estado.timer);
      estado.timer = null;
    }
    if (estado.peer) {
      try { estado.peer.destroy(); } catch {}
      estado.peer = null;
    }
  }

  function limparUrl() {
    if (location.hash) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch {}
    }
  }

  /* ------------------------------ anfitrião ------------------------------ */

  function streamDeTeste() {
    const tela = document.createElement('canvas');
    tela.width = 1280;
    tela.height = 720;
    const ctx = tela.getContext('2d');
    let quadro = 0;
    const pintar = () => {
      ctx.fillStyle = '#0c0c16';
      ctx.fillRect(0, 0, tela.width, tela.height);
      ctx.fillStyle = '#7c5cff';
      ctx.fillRect(60 + (quadro * 8) % 800, 130, 380, 260);
      ctx.fillStyle = '#3ddc97';
      ctx.beginPath();
      ctx.arc(1050, 360, 120, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f0eff8';
      ctx.font = 'bold 46px sans-serif';
      ctx.fillText('Share Nexus · teste', 60, 600);
      ctx.font = '30px monospace';
      ctx.fillText(`quadro ${quadro}`, 60, 655);
      quadro++;
    };
    pintar();
    setInterval(pintar, 100);
    const stream = tela.captureStream(10);
    const trilha = stream.getVideoTracks()[0];
    if (trilha && 'contentHint' in trilha) trilha.contentHint = 'detail';
    return stream;
  }

  async function iniciarHost(forcarCodigo) {
    if (estado.papel) return;
    mensagem('');
    if (!podeTransmitir) {
      mensagem('Este navegador não deixa compartilhar a tela. Use Chrome, Edge ou Firefox no computador — ou baixe o app.', 'erro');
      return;
    }

    const botao = $('btn-iniciar');
    const chaveQualidade = PRESETS[$('tx-qualidade').value] ? $('tx-qualidade').value : 'auto';
    const preset = PRESETS[chaveQualidade];
    const nome = String($('tx-nome').value || '').trim().slice(0, 32) || 'Anfitrião';

    botao.disabled = true;
    botao.textContent = 'Abrindo o seletor…';

    let stream;
    try {
      stream = estado.teste
        ? streamDeTeste()
        : await navigator.mediaDevices.getDisplayMedia({
            video: {
              frameRate: { ideal: preset.fps, max: preset.fps },
              width: { ideal: preset.largura },
              height: { ideal: preset.altura },
              cursor: 'motion'
            },
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false
            }
          });
    } catch (erro) {
      botao.disabled = false;
      botao.textContent = 'Escolher tela e transmitir';
      const cancelou = erro && /NotAllowed|Permission|Abort/i.test(`${erro.name} ${erro.message}`);
      mensagem(cancelou
        ? 'Tudo bem, nada foi transmitido. Clique de novo quando quiser compartilhar.'
        : 'Não conseguimos capturar a tela. Verifique a permissão do navegador e tente de novo.', 'erro');
      return;
    }

    try {
      const trilha = stream.getVideoTracks()[0];
      if (trilha && 'contentHint' in trilha) trilha.contentHint = 'detail';
    } catch {}

    estado.stream = stream;
    estado.papel = 'host';
    estado.nome = nome;
    estado.qualidade = chaveQualidade;
    estado.codigo = normalizarCodigo(forcarCodigo) || gerarCodigo();
    estado.encerrando = false;

    const preview = $('tx-preview');
    preview.srcObject = stream;
    preview.play().catch(() => {});
    mostrarSala(estado.codigo);
    mensagem('');

    botao.disabled = false;
    botao.textContent = 'Escolher tela e transmitir';

    const trilhaVideo = stream.getVideoTracks()[0];
    if (trilhaVideo) {
      trilhaVideo.addEventListener('ended', () => {
        if (estado.papel === 'host') encerrarHost('A transmissão foi encerrada.');
      });
    }

    abrirPeerHost();
  }

  function abrirPeerHost(tentativa = 0) {
    const peer = new Peer(idDoCodigo(estado.codigo), { debug: 1, config: ICE });
    estado.peer = peer;

    peer.on('open', () => {
      $('tx-sala-qualidade').textContent = `${PRESETS[estado.qualidade].rotulo} · sala pronta`;
    });

    peer.on('connection', (conn) => {
      estado.conexoes.add(conn);
      conn.on('data', (dado) => {
        if (!dado || typeof dado !== 'object') return;
        if (dado.tipo === 'entrar') atender(conn, String(dado.nome || '').slice(0, 32));
      });
      conn.on('close', () => {
        estado.conexoes.delete(conn);
        removerEspectador(conn.peer);
      });
      conn.on('error', () => {
        estado.conexoes.delete(conn);
        removerEspectador(conn.peer);
      });
    });

    peer.on('disconnected', () => {
      if (estado.papel === 'host' && !estado.encerrando) {
        try { peer.reconnect(); } catch {}
      }
    });

    peer.on('error', (erro) => {
      const tipo = erro && erro.type;
      if (tipo === 'unavailable-id' && tentativa < 2) {
        estado.codigo = gerarCodigo();
        $('tx-codigo-grande').textContent = codigoVisivel(estado.codigo);
        try { peer.destroy(); } catch {}
        abrirPeerHost(tentativa + 1);
        return;
      }
      if (estado.papel !== 'host') return;
      if (tipo === 'network' || tipo === 'server-error' || tipo === 'socket-error' || tipo === 'unavailable-id') {
        $('tx-sala-qualidade').textContent = 'sem conexão com o serviço de salas';
        mensagem('Não foi possível manter a sala agora. Confira sua internet e recarregue a página — ou use o app para uma conexão mais estável.', 'erro');
      }
    });
  }

  function atender(conn, nomeVisitante) {
    if (!estado.stream || !estado.peer) return;
    let call;
    try {
      call = estado.peer.call(conn.peer, estado.stream, { metadata: { nome: estado.nome } });
    } catch {
      return;
    }
    estado.espectadores.set(conn.peer, { call, conn, nome: nomeVisitante });
    conn.on('close', () => removerEspectador(conn.peer));
    call.on('close', () => removerEspectador(conn.peer));
    call.on('error', () => removerEspectador(conn.peer));
    limitarBitrate(call);
    atualizarEspectadores();
    if (sfx) sfx.visitanteEntrou(nomeVisitante);
  }

  function limitarBitrate(call) {
    const preset = PRESETS[estado.qualidade] || PRESETS.auto;
    let tentativas = 0;
    const aplicar = () => {
      tentativas++;
      const pc = call.peerConnection;
      if (!pc) {
        if (tentativas < 12) setTimeout(aplicar, 500);
        return;
      }
      for (const sender of pc.getSenders()) {
        if (!sender.track || sender.track.kind !== 'video') continue;
        try {
          const parametros = sender.getParameters();
          if (!parametros.encodings || !parametros.encodings.length) parametros.encodings = [{}];
          parametros.encodings[0].maxBitrate = preset.bitrate;
          parametros.encodings[0].maxFramerate = preset.fps;
          sender.setParameters(parametros).catch(() => {});
        } catch {}
      }
    };
    setTimeout(aplicar, 800);
  }

  function removerEspectador(peerId) {
    const registro = estado.espectadores.get(peerId);
    if (!registro) return;
    try { registro.call.close(); } catch {}
    estado.espectadores.delete(peerId);
    atualizarEspectadores();
    if (sfx && estado.papel === 'host' && !estado.encerrando) sfx.visitanteSaiu(registro.nome);
  }

  function encerrarHost(texto) {
    if (estado.papel !== 'host') return;
    estado.encerrando = true;
    pararMidia();
    estado.papel = null;
    estado.codigo = '';
    estado.stream = null;
    const preview = $('tx-preview');
    if (preview) preview.srcObject = null;
    limparUrl();
    mostrarPainel();
    trocarAba('host');
    mensagem(texto || 'Transmissão encerrada.');
  }

  /* -------------------------------- visitante ------------------------------ */

  function entrarSala(codigoBruto, nomeVisitante) {
    if (estado.papel) return;
    const codigo = normalizarCodigo(codigoBruto);
    if (!codigo) {
      mensagem('Código inválido. Ele tem 6 números, como 482913 — ou cole o link completo da sala.', 'erro');
      $('tx-codigo').focus();
      if (sfx) sfx.falhou();
      return;
    }
    if (!podeAssistir) {
      mensagem('Seu navegador não consegue assistir por aqui. Tente Chrome, Edge, Firefox ou Safari atualizado.', 'erro');
      if (sfx) sfx.falhou();
      return;
    }

    mensagem('');
    estado.papel = 'viewer';
    estado.codigo = codigo;
    estado.nome = String(nomeVisitante || '').trim().slice(0, 32) || 'Visitante';
    mostrarAssistir(codigo);
    definirStatus('conectando…');

    const peer = new Peer(undefined, { debug: 1, config: ICE });
    estado.peer = peer;
    estado.timer = setTimeout(() => {
      if (!estado.call) {
        definirStatus('sem resposta');
        falharVisitante('A sala não respondeu. Confira se o código está certo e se quem transmite ainda está com a página aberta.');
      }
    }, 16000);

    peer.on('open', () => {
      const conn = peer.connect(idDoCodigo(codigo), { reliable: true });
      estado.conn = conn;
      conn.on('open', () => {
        try { conn.send({ tipo: 'entrar', nome: estado.nome }); } catch {}
        definirStatus('conectado · aguardando o vídeo');
      });
      conn.on('error', () => {});
      conn.on('close', () => {
        if (!estado.call) {
          definirStatus('sala indisponível');
          falharVisitante('Não encontramos essa sala. Confira o código com quem está transmitindo.');
        }
      });
    });

    peer.on('call', (call) => {
      if (estado.timer) { clearTimeout(estado.timer); estado.timer = null; }
      estado.call = call;
      call.answer();
      call.on('stream', (stream) => mostrarRemoto(stream, call));
      call.on('close', () => transmissaoEncerrada());
      call.on('error', () => transmissaoEncerrada());
    });

    peer.on('error', (erro) => {
      const tipo = erro && erro.type;
      if (tipo === 'peer-unavailable') {
        falharVisitante('Sala não encontrada. O código pode ter expirado — confirme com quem está transmitindo.');
      } else if (tipo === 'network' || tipo === 'server-error' || tipo === 'socket-error') {
        falharVisitante('Sem conexão com o serviço de salas. Confira sua internet e tente de novo.');
      }
    });
  }

  function falharVisitante(texto) {
    if (estado.timer) { clearTimeout(estado.timer); estado.timer = null; }
    if (estado.papel === 'viewer') {
      pararMidia();
      estado.papel = null;
      estado.codigo = '';
      mostrarPainel();
      trocarAba('viewer');
      limparUrl();
      mensagem(texto, 'erro');
      if (sfx) sfx.falhou();
    }
  }

  function mostrarRemoto(stream, call) {
    const video = $('tx-remoto');
    const espera = $('tx-espera');
    video.srcObject = stream;
    video.muted = true;

    const pedirToque = () => {
      espera.hidden = false;
      espera.classList.add('toque');
      const spinner = espera.querySelector('.tx-spinner');
      if (spinner) spinner.hidden = true;
      const titulo = espera.querySelector('b');
      if (titulo) titulo.textContent = 'Toque para assistir';
      const dica = espera.querySelector('small');
      if (dica) dica.textContent = 'Seu navegador precisa de um toque para liberar o vídeo.';
    };
    const tocar = () => {
      const tentativa = video.play();
      if (tentativa && typeof tentativa.then === 'function') {
        tentativa.then(() => { espera.hidden = true; }).catch(pedirToque);
      }
    };
    video.addEventListener('click', tocar);
    espera.addEventListener('click', tocar);
    tocar();
    setTimeout(() => {
      if (video.paused) pedirToque();
    }, 1200);

    definirStatus('recebendo vídeo ao vivo');
    if (sfx) sfx.conectado();

    const trilha = stream.getVideoTracks()[0];
    const atualizarQualidade = () => {
      const ajustes = trilha && trilha.getSettings ? trilha.getSettings() : {};
      const largura = ajustes.width || video.videoWidth;
      const altura = ajustes.height || video.videoHeight;
      const fps = ajustes.frameRate ? Math.round(ajustes.frameRate) : null;
      if (largura && altura) {
        $('tx-assistir-qualidade').textContent = `${largura}×${altura}${fps ? ` · ${fps} fps` : ''}`;
      }
    };
    atualizarQualidade();
    video.addEventListener('loadedmetadata', atualizarQualidade);
    if ('requestVideoFrameCallback' in video) {
      let jaAjustou = false;
      const aoQuadro = () => {
        if (jaAjustou) return;
        if (video.videoWidth) { jaAjustou = true; atualizarQualidade(); }
        else video.requestVideoFrameCallback(aoQuadro);
      };
      video.requestVideoFrameCallback(aoQuadro);
    }

    const temAudio = stream.getAudioTracks().length > 0;
    const botaoSom = $('btn-som');
    botaoSom.hidden = !temAudio;
    botaoSom.dataset.ativo = 'nao';
    rotuloSom(false);

    if (call && call.peerConnection) {
      call.peerConnection.addEventListener('connectionstatechange', () => {
        const estadoPc = call.peerConnection.connectionState;
        if (estadoPc === 'failed') {
          falharVisitante('A conexão caiu. Tente entrar de novo — se persistir, use o app para uma conexão mais estável.');
        }
      });
    }
  }

  function transmissaoEncerrada() {    if (estado.papel !== 'viewer') return;
    definirStatus('transmissão encerrada');
    $('tx-espera').hidden = false;
    $('tx-espera').querySelector('b').textContent = 'A transmissão terminou.';
    $('tx-espera').querySelector('small').textContent = 'Peça um novo código para quem estava transmitindo.';
    const video = $('tx-remoto');
    video.srcObject = null;
  }

  function sairSala() {
    if (estado.papel !== 'viewer') return;
    pararMidia();
    estado.papel = null;
    estado.codigo = '';
    const video = $('tx-remoto');
    if (video) video.srcObject = null;
    $('tx-espera').hidden = false;
    $('tx-espera').querySelector('b').textContent = 'Conectando à transmissão…';
    $('tx-espera').querySelector('small').textContent = 'Isso costuma levar só alguns segundos.';
    limparUrl();
    mostrarPainel();
    trocarAba('viewer');
  }

  /* --------------------------------- ações -------------------------------- */

  function rotuloSom(ligado) {
    const botao = $('btn-som');
    if (!botao) return;
    botao.setAttribute('aria-pressed', String(Boolean(ligado)));
    const rotulo = $('btn-som-texto');
    if (rotulo) rotulo.textContent = ligado ? 'Desligar som' : 'Ativar som';
  }

  function ligarEventos() {
    const abas = [...document.querySelectorAll('.tx-tabs [data-modo]')];
    abas.forEach((botao, indice) => {
      botao.addEventListener('click', () => trocarAba(botao.dataset.modo));
      botao.addEventListener('keydown', (evento) => {
        if (evento.key !== 'ArrowLeft' && evento.key !== 'ArrowRight') return;
        evento.preventDefault();
        const passo = evento.key === 'ArrowRight' ? 1 : abas.length - 1;
        const proxima = abas[(indice + passo) % abas.length];
        proxima.click();
        proxima.focus();
      });
    });

    $('btn-iniciar').addEventListener('click', () => iniciarHost());
    $('btn-assistir').addEventListener('click', () => entrarSala($('tx-codigo').value, $('tx-nome-viewer').value));
    $('tx-codigo').addEventListener('keydown', (evento) => {
      if (evento.key === 'Enter') entrarSala($('tx-codigo').value, $('tx-nome-viewer').value);
    });

    $('btn-copiar-codigo').addEventListener('click', () => copiar(estado.codigo, 'Código'));
    $('btn-copiar-link').addEventListener('click', () => copiar(linkDaSala(estado.codigo), 'Link'));
    $('btn-parar').addEventListener('click', () => encerrarHost('Transmissão encerrada.'));

    $('btn-sair').addEventListener('click', sairSala);
    $('btn-tela-cheia').addEventListener('click', () => {
      const video = $('tx-remoto');
      if (video.requestFullscreen) video.requestFullscreen().catch(() => {});
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    });
    $('btn-som').addEventListener('click', () => {
      const video = $('tx-remoto');
      video.muted = !video.muted;
      rotuloSom(!video.muted);
    });

    window.addEventListener('pagehide', () => {
      pararMidia();
    });
  }

  function medirQualidadeInicial() {
    const salvo = (() => {
      try { return localStorage.getItem('sharenexus-qualidade'); } catch { return null; }
    })();
    if (salvo && PRESETS[salvo]) {
      estado.qualidade = salvo;
      $('tx-qualidade').value = salvo;
    }
    const salvar = () => {
      estado.qualidade = $('tx-qualidade').value;
      try { localStorage.setItem('sharenexus-qualidade', estado.qualidade); } catch {}
    };
    $('tx-qualidade').addEventListener('change', salvar);
    const nome = (() => {
      try { return localStorage.getItem('sharenexus-nome') || ''; } catch { return ''; }
    })();
    if (nome) {
      $('tx-nome').value = nome;
      $('tx-nome-viewer').value = nome;
    }
    $('tx-nome').addEventListener('change', () => {
      try { localStorage.setItem('sharenexus-nome', $('tx-nome').value.trim().slice(0, 32)); } catch {}
    });
  }

  function iniciar() {
    ligarEventos();
    medirQualidadeInicial();

    estado.teste = new URLSearchParams(location.search).get('teste') === '1';

    const codigo = codigoDaUrl();
    const forcarHost = papelDaUrl();

    if (forcarHost === 'host' && estado.teste) {
      iniciarHost(codigo || undefined);
      return;
    }

    if (codigo) {
      $('tx-codigo').value = codigo;
      trocarAba('viewer');
      setTimeout(() => entrarSala(codigo, $('tx-nome-viewer').value), 350);
      return;
    }

    const sugestao = $('tx-nome');
    if (!sugestao.value) setTimeout(() => sugestao.focus(), 120);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
