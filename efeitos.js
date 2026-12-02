/* Share Nexus · efeitos de som e movimento
   Tudo é criado no próprio navegador: som sintetizado com Web Audio e
   animações em DOM/CSS. Nenhum arquivo externo, nenhuma requisição de rede.
   Respeita prefers-reduced-motion e guarda a preferência de som no navegador. */
(() => {
  'use strict';

  const CHAVE_SOM = 'sharenexus-sfx';
  const CORES = ['#9a7cff', '#6f4bff', '#4b8bff', '#3ddc97', '#ffd166', '#ff6b9d', '#ffffff'];

  const REDUZIR = (() => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
  })();

  let ctxAudio = null;
  let botaoSom = null;
  let ligado = true;
  let interagiu = false;
  try { ligado = localStorage.getItem(CHAVE_SOM) !== '0'; } catch {}

  /* -------------------------------- áudio -------------------------------- */

  function contexto() {
    if (!ligado) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctxAudio) {
      try { ctxAudio = new AC(); } catch { return null; }
    }
    if (ctxAudio.state === 'suspended') {
      try { ctxAudio.resume().catch(() => {}); } catch {}
    }
    return ctxAudio;
  }

  function nota(freq, inicio, duracao, opcoes = {}) {
    const c = contexto();
    if (!c) return;
    const tipo = opcoes.tipo || 'sine';
    const volume = opcoes.volume == null ? 0.05 : opcoes.volume;
    const final = opcoes.final || null;
    const t = c.currentTime + inicio;
    const osc = c.createOscillator();
    const ganho = c.createGain();
    osc.type = tipo;
    osc.frequency.setValueAtTime(freq, t);
    if (final) osc.frequency.exponentialRampToValueAtTime(Math.max(20, final), t + duracao);
    ganho.gain.setValueAtTime(0.0001, t);
    ganho.gain.exponentialRampToValueAtTime(volume, t + Math.min(0.02, duracao / 3));
    ganho.gain.exponentialRampToValueAtTime(0.0001, t + duracao);
    osc.connect(ganho);
    ganho.connect(c.destination);
    osc.start(t);
    osc.stop(t + duracao + 0.04);
  }

  const SONS = {
    clique() {
      nota(720, 0, 0.06, { tipo: 'triangle', volume: 0.022 });
    },
    copiar() {
      nota(880, 0, 0.08, { tipo: 'triangle', volume: 0.035 });
      nota(1318.5, 0.07, 0.12, { tipo: 'sine', volume: 0.03 });
    },
    baixar() {
      nota(587.3, 0, 0.09, { tipo: 'triangle', volume: 0.035 });
      nota(880, 0.08, 0.16, { tipo: 'sine', volume: 0.035 });
    },
    entrar() {
      nota(659.25, 0, 0.16, { tipo: 'triangle', volume: 0.05 });
      nota(830.6, 0.09, 0.18, { tipo: 'triangle', volume: 0.045 });
      nota(987.77, 0.18, 0.26, { tipo: 'sine', volume: 0.05 });
      nota(1975.5, 0.24, 0.22, { tipo: 'sine', volume: 0.012 });
    },
    sair() {
      nota(659.25, 0, 0.14, { tipo: 'sine', volume: 0.03 });
      nota(523.25, 0.1, 0.16, { tipo: 'sine', volume: 0.028 });
      nota(392, 0.2, 0.22, { tipo: 'sine', volume: 0.024, final: 300 });
    },
    conectar() {
      nota(523.25, 0, 0.12, { tipo: 'triangle', volume: 0.04 });
      nota(659.25, 0.08, 0.14, { tipo: 'triangle', volume: 0.04 });
      nota(783.99, 0.16, 0.22, { tipo: 'sine', volume: 0.045 });
    },
    erro() {
      nota(246.9, 0, 0.16, { tipo: 'sawtooth', volume: 0.022, final: 174.6 });
      nota(174.6, 0.14, 0.24, { tipo: 'sine', volume: 0.024 });
    }
  };

  function tocar(nome) {
    if (!ligado) return;
    const som = SONS[nome];
    if (som) som();
  }

  /* --------------------------- avisos e confete --------------------------- */

  function container(id, classe) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.className = classe;
      document.body.appendChild(el);
    }
    return el;
  }

  function toast(titulo, opcoes = {}) {
    if (!document.body) return null;
    const pilha = container('snx-toasts', 'snx-toasts');
    pilha.setAttribute('role', 'status');
    pilha.setAttribute('aria-live', 'polite');

    while (pilha.children.length >= 3) pilha.firstElementChild.remove();

    const caixa = document.createElement('div');
    caixa.className = 'snx-toast';
    caixa.dataset.tipo = opcoes.tipo || 'info';

    const ponto = document.createElement('span');
    ponto.className = 'snx-toast-dot';
    ponto.setAttribute('aria-hidden', 'true');

    const corpo = document.createElement('div');
    corpo.className = 'snx-toast-texto';
    const linha = document.createElement('b');
    linha.textContent = String(titulo || '');
    corpo.appendChild(linha);
    if (opcoes.detalhe) {
      const detalhe = document.createElement('small');
      detalhe.textContent = String(opcoes.detalhe);
      corpo.appendChild(detalhe);
    }

    caixa.appendChild(ponto);
    caixa.appendChild(corpo);
    pilha.appendChild(caixa);

    const duracao = Number(opcoes.duracao) || 4200;
    setTimeout(() => {
      caixa.classList.add('saindo');
      setTimeout(() => caixa.remove(), 320);
    }, duracao);

    return caixa;
  }

  function festa(origem) {
    if (REDUZIR || !document.body) return;
    const alvo = typeof origem === 'string' ? document.querySelector(origem) : origem;
    let x = window.innerWidth / 2;
    let y = Math.min(190, Math.round(window.innerHeight * 0.22));

    if (alvo && alvo.getBoundingClientRect) {
      const r = alvo.getBoundingClientRect();
      if (r.width || r.height) {
        x = r.left + r.width / 2;
        y = r.top + Math.min(r.height / 2, 44);
      }
    }

    const campo = container('snx-festa', 'snx-festa');
    for (let i = 0; i < 20; i++) {
      const peca = document.createElement('i');
      peca.style.left = `${x}px`;
      peca.style.top = `${y}px`;
      peca.style.background = CORES[i % CORES.length];
      peca.style.width = `${(4 + Math.random() * 5).toFixed(1)}px`;
      peca.style.height = `${(7 + Math.random() * 7).toFixed(1)}px`;
      peca.style.setProperty('--snx-x', `${Math.round(Math.random() * 300 - 150)}px`);
      peca.style.setProperty('--snx-y', `${Math.round(60 + Math.random() * 170)}px`);
      peca.style.setProperty('--snx-r', `${Math.round(Math.random() * 720 - 360)}deg`);
      peca.style.setProperty('--snx-dur', `${(0.65 + Math.random() * 0.6).toFixed(2)}s`);
      campo.appendChild(peca);
    }
    setTimeout(() => { campo.replaceChildren(); }, 1500);
  }

  function pulsar(origem) {
    if (REDUZIR) return;
    const el = typeof origem === 'string' ? document.querySelector(origem) : origem;
    if (!el) return;
    el.classList.remove('snx-pulso');
    void el.offsetWidth;
    el.classList.add('snx-pulso');
    setTimeout(() => el.classList.remove('snx-pulso'), 1000);
  }

  function brilhar(origem) {
    if (REDUZIR) return;
    const el = typeof origem === 'string' ? document.querySelector(origem) : origem;
    if (!el) return;
    el.classList.remove('snx-flash');
    void el.offsetWidth;
    el.classList.add('snx-flash');
    setTimeout(() => el.classList.remove('snx-flash'), 1300);
  }

  function vibrar(ms) {
    if (REDUZIR || !interagiu) return;
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch {}
  }

  /* ----------------------------- ações prontas ----------------------------- */

  function visitanteEntrou(nome) {
    const quem = String(nome || '').trim().slice(0, 32) || 'Alguém';
    tocar('entrar');
    toast(`${quem} entrou na sala`, {
      tipo: 'entrar',
      detalhe: 'Agora essa pessoa está vendo sua tela.',
      duracao: 4600
    });
    const selo = document.getElementById('tx-espectadores');
    festa(selo || '#tx-sala');
    pulsar(selo);
    brilhar(document.getElementById('tx-sala'));
    vibrar(70);
  }

  function visitanteSaiu(nome) {
    const quem = String(nome || '').trim().slice(0, 32) || 'Alguém';
    tocar('sair');
    toast(`${quem} saiu da sala`, {
      tipo: 'info',
      detalhe: 'A transmissão continua para quem ficou.',
      duracao: 3200
    });
  }

  function conectado() {
    tocar('conectar');
    toast('Conectado à transmissão', {
      tipo: 'entrar',
      detalhe: 'O vídeo está ao vivo. Bom proveito!',
      duracao: 3800
    });
    festa(document.getElementById('tx-stage-remoto') || '#tx-assistir');
    pulsar(document.getElementById('tx-assistir-qualidade'));
  }

  function salaPronta() {
    tocar('conectar');
    toast('Sala pronta', {
      tipo: 'info',
      detalhe: 'Copie o link e mande para quem vai assistir.',
      duracao: 4200
    });
  }

  function falhou() {
    tocar('erro');
  }

  /* ----------------------------- som do site ----------------------------- */

  function icone(nome) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    const formas = nome === 'mudo'
      ? [['path', { d: 'M4 9v6h4l5 4V5L8 9H4Z' }], ['path', { d: 'm17 9 4 6M21 9l-4 6' }]]
      : [['path', { d: 'M4 9v6h4l5 4V5L8 9H4Z' }], ['path', { d: 'M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12' }]];

    for (const [tag, atributos] of formas) {
      const forma = document.createElementNS(NS, tag);
      for (const chave of Object.keys(atributos)) forma.setAttribute(chave, atributos[chave]);
      svg.appendChild(forma);
    }
    return svg;
  }

  function atualizarBotao() {
    if (!botaoSom) return;
    const rotulo = ligado ? 'Desativar sons e efeitos' : 'Ativar sons e efeitos';
    botaoSom.setAttribute('aria-label', rotulo);
    botaoSom.setAttribute('title', rotulo);
    botaoSom.setAttribute('aria-pressed', String(ligado));
    botaoSom.dataset.ligado = ligado ? '1' : '0';
    botaoSom.replaceChildren(icone(ligado ? 'som' : 'mudo'));
  }

  function alternarSom() {
    ligado = !ligado;
    try { localStorage.setItem(CHAVE_SOM, ligado ? '1' : '0'); } catch {}
    atualizarBotao();
    if (ligado) {
      tocar('clique');
      toast('Sons ativados', {
        tipo: 'info',
        detalhe: 'Cliques, entrada de visitantes e avisos.',
        duracao: 2600
      });
    } else {
      toast('Sons desativados', {
        tipo: 'info',
        detalhe: 'Os efeitos visuais continuam.',
        duracao: 2600
      });
    }
  }

  function montarBotao() {
    if (botaoSom || !document.body) return;
    botaoSom = document.createElement('button');
    botaoSom.type = 'button';
    botaoSom.id = 'snx-som';
    botaoSom.className = 'snx-som';
    botaoSom.addEventListener('click', alternarSom);
    document.body.appendChild(botaoSom);
    atualizarBotao();
  }

  function onda(el, evento) {
    const r = el.getBoundingClientRect();
    const tamanho = Math.max(r.width, r.height) * 2.2;
    const temPonto = evento && typeof evento.clientX === 'number' && (evento.clientX || evento.clientY);
    const x = (temPonto ? evento.clientX : r.left + r.width / 2) - r.left;
    const y = (temPonto ? evento.clientY : r.top + r.height / 2) - r.top;
    const circulo = document.createElement('span');
    circulo.className = 'snx-ripple';
    circulo.style.width = `${tamanho}px`;
    circulo.style.height = `${tamanho}px`;
    circulo.style.left = `${x - tamanho / 2}px`;
    circulo.style.top = `${y - tamanho / 2}px`;
    el.appendChild(circulo);
    setTimeout(() => circulo.remove(), 700);
  }

  function ligarEventos() {
    document.addEventListener('pointerdown', () => {
      interagiu = true;
      if (!ligado) return;
      const c = contexto();
      if (c && c.state === 'suspended') c.resume().catch(() => {});
    }, { passive: true });

    document.addEventListener('pointerdown', (evento) => {
      if (REDUZIR) return;
      const alvo = evento.target instanceof Element ? evento.target.closest('.btn') : null;
      if (!alvo || alvo.id === 'snx-som') return;
      onda(alvo, evento);
    }, { passive: true });

    document.addEventListener('click', (evento) => {
      const alvo = evento.target instanceof Element ? evento.target.closest('a, button') : null;
      if (!alvo || alvo.id === 'snx-som') return;
      if (alvo.matches('[data-download]')) { tocar('baixar'); return; }
      if (alvo.classList.contains('btn') || alvo.closest('.nav') || alvo.closest('.tx-tabs')) {
        tocar('clique');
      }
    }, true);
  }

  function iniciar() {
    montarBotao();
    ligarEventos();
  }

  window.SNX_EFEITOS = {
    tocar,
    toast,
    festa,
    pulsar,
    brilhar,
    visitanteEntrou,
    visitanteSaiu,
    conectado,
    salaPronta,
    falhou,
    estaLigado: () => ligado,
    alternar: alternarSom
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar, { once: true });
  else iniciar();
})();
