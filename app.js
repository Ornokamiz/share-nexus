/* Share Nexus · site público
   Só DOM. Sem injeção de HTML, sem eval, sem rede. O hash e a conferência do
   arquivo acontecem inteiramente no navegador. */
(() => {
  'use strict';

  const cfg = Object.assign({
    versao: '1.0.0',
    repo: 'https://github.com/OrnokamizZ/share-nexus',
    releases: 'https://github.com/OrnokamizZ/share-nexus/releases/latest',
    downloadBase: 'https://github.com/OrnokamizZ/share-nexus/releases/latest/download/',
    portatil: 'ShareNexus-1.0.0-portable.exe',
    instalador: 'ShareNexus-1.0.0-x64.exe',
    tamanhoPortatil: '105,5 MB',
    tamanhoInstalador: '105,7 MB',
    hashes: 'SHA256SUMS.txt',
    hashPortatil: '',
    virustotal: '',
    deteccoes: '0/62',
    ano: new Date().getFullYear()
  }, window.NEXUS_SITE || {});

  const $ = (sel) => document.querySelector(sel);
  const todos = (sel) => Array.from(document.querySelectorAll(sel));
  const texto = (sel, valor) => {
    if (!valor) return;
    todos(sel).forEach((el) => { el.textContent = valor; });
  };

  const base = cfg.downloadBase ? cfg.downloadBase.replace(/\/?$/, '/') : 'downloads/';
  const arquivo = (nome) => {
    if (!nome) return '';
    return /^https?:\/\//i.test(nome) ? nome : base + nome;
  };

  /* Versão, tamanhos e ano */
  texto('[data-versao]', cfg.versao);
  texto('#ano', String(cfg.ano));
  if (cfg.tamanhoPortatil) {
    texto('[data-tamanho-portatil]', cfg.tamanhoPortatil);
    texto('[data-tamanho-portatil-hero]', `portátil · ${cfg.tamanhoPortatil}`);
  }
  if (cfg.tamanhoInstalador) texto('[data-tamanho-instalador]', cfg.tamanhoInstalador);

  /* Links oficiais (URLs fixas vindas do config, sem parâmetros externos) */
  const apontar = (seletor, url) => {
    if (!url) return;
    todos(seletor).forEach((el) => el.setAttribute('href', url));
  };
  apontar('[data-download="portatil"]', arquivo(cfg.portatil));
  apontar('[data-download="instalador"]', arquivo(cfg.instalador));
  apontar('[data-download="hashes"]', arquivo(cfg.hashes));
  apontar('[data-repo]', cfg.repo);
  apontar('[data-releases]', cfg.releases);
  apontar('[data-virustotal]', cfg.virustotal);
  texto('[data-deteccoes]', cfg.deteccoes);

  /* Hash oficial: sempre via textContent */
  const hashEl = $('#sha256');
  const hashVisivel = cfg.hashPortatil || (hashEl ? hashEl.textContent.trim() : '');
  if (hashEl && cfg.hashPortatil) hashEl.textContent = cfg.hashPortatil;

  /* Botão copiar hash */
  const copiar = $('#copiar-hash');
  const copiarTexto = $('#copiar-hash-texto');
  const status = $('#hash-status');

  const avisar = (mensagem, erro) => {
    if (!status) return;
    status.textContent = mensagem;
    status.classList.toggle('erro', Boolean(erro));
  };

  const selecionarHash = () => {
    if (!hashEl) return false;
    try {
      const selecao = window.getSelection();
      const faixa = document.createRange();
      faixa.selectNodeContents(hashEl);
      selecao.removeAllRanges();
      selecao.addRange(faixa);
      return true;
    } catch {
      return false;
    }
  };

  if (copiar && hashEl) {
    copiar.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(hashVisivel);
        if (copiarTexto) copiarTexto.textContent = 'Copiado!';
        avisar('Hash copiado. Cole no PowerShell ou em um verificador.');
        if (window.SNX_EFEITOS) window.SNX_EFEITOS.tocar('copiar');
        setTimeout(() => { if (copiarTexto) copiarTexto.textContent = 'Copiar hash'; }, 2200);
      } catch {
        const ok = selecionarHash();
        avisar(ok
          ? 'Selecionamos o hash para você. Use Ctrl+C para copiar.'
          : 'Não foi possível copiar automaticamente. Selecione o hash e use Ctrl+C.', true);
      }
    });
  }

  /* Conferir o arquivo baixado, sem enviar nada para servidor */
  const inputArquivo = $('#arquivo-exe');
  const btnVerificar = $('#btn-verificar');
  const verifyStatus = $('#verify-status');

  const hex = (buffer) => Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const conferir = async (file) => {
    if (!verifyStatus) return;
    verifyStatus.classList.remove('erro');

    if (!cfg.hashPortatil) {
      verifyStatus.textContent = 'O hash oficial ainda não foi configurado neste site. Use o SHA256SUMS.txt da release.';
      verifyStatus.classList.add('erro');
      return;
    }
    if (!window.crypto || !window.crypto.subtle) {
      verifyStatus.textContent = 'Seu navegador não permite conferir arquivos aqui. Use o comando do PowerShell mostrado acima.';
      verifyStatus.classList.add('erro');
      return;
    }
    if (!file) return;

    verifyStatus.textContent = `Lendo ${file.name} (${(file.size / 1048576).toFixed(1)} MB)…`;
    try {
      const buffer = await file.arrayBuffer();
      verifyStatus.textContent = 'Calculando SHA-256…';
      const digest = await window.crypto.subtle.digest('SHA-256', buffer);
      const calculado = hex(digest);
      if (calculado === cfg.hashPortatil.toLowerCase()) {
        verifyStatus.textContent = 'Confere! Este arquivo é exatamente o build oficial do Share Nexus.';
        verifyStatus.classList.remove('erro');
        if (window.SNX_EFEITOS) window.SNX_EFEITOS.tocar('conectar');
      } else {
        verifyStatus.textContent = 'Não confere. Não execute este arquivo: baixe de novo pelo link oficial deste site.';
        verifyStatus.classList.add('erro');
        if (window.SNX_EFEITOS) window.SNX_EFEITOS.falhou();
      }
    } catch {
      verifyStatus.textContent = 'Não foi possível ler o arquivo. Tente de novo ou use o PowerShell.';
      verifyStatus.classList.add('erro');
      if (window.SNX_EFEITOS) window.SNX_EFEITOS.falhou();
    } finally {
      if (inputArquivo) inputArquivo.value = '';
    }
  };

  if (inputArquivo) {
    inputArquivo.addEventListener('change', () => conferir(inputArquivo.files && inputArquivo.files[0]));
  }
  if (btnVerificar && inputArquivo) {
    btnVerificar.addEventListener('click', () => inputArquivo.click());
  }

  /* Revela blocos ao rolar, respeitando prefers-reduced-motion */
  const semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const alvos = document.querySelectorAll('.section-head, .panel, .card, .mode, .step, .faq, .download-panel, .req-copy, .req-list');
  if (semMovimento || !('IntersectionObserver' in window)) {
    alvos.forEach((el) => el.classList.add('reveal', 'visible'));
  } else {
    alvos.forEach((el) => el.classList.add('reveal'));
    const observador = new IntersectionObserver((entradas) => {
      entradas.forEach((entrada) => {
        if (!entrada.isIntersecting) return;
        entrada.target.classList.add('visible');
        observador.unobserve(entrada.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    alvos.forEach((el) => observador.observe(el));
  }

  /* PWA: instala pelo navegador no Android/iPhone e abre offline depois. */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch {}
    });
  }
})();
