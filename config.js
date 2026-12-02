/* Share Nexus · configuração do site público
   ------------------------------------------------------------------
   Este é o único arquivo que você precisa editar antes de publicar.

   1. Repositório configurado: OrnokamizZ/share-nexus.
   2. Anexe os .exe em uma release com a tag v1.0.0 (os links usam
      /releases/latest/download/, então a release mais recente vale).
   3. Confira o hash SHA-256 do arquivo que vai distribuir e cole em
      hashPortatil. O botão "Conferir meu arquivo" usa esse valor.
   4. O link do VirusTotal abaixo é do build anterior; para exibir a
      análise do arquivo atual, envie-o ao VirusTotal e troque o link.

   Nada aqui é segredo: são só URLs públicas e o hash que qualquer
   pessoa pode calcular. Não coloque token, senha ou chave de API.
   ------------------------------------------------------------------ */
window.NEXUS_SITE = {
  versao: '1.0.0',

  /* Repositório e releases */
  repo: 'https://github.com/OrnokamizZ/share-nexus',
  releases: 'https://github.com/OrnokamizZ/share-nexus/releases/latest',
  downloadBase: 'https://github.com/OrnokamizZ/share-nexus/releases/latest/download/',

  /* Nomes dos arquivos publicados na release */
  portatil: 'ShareNexus-1.0.0-portable.exe',
  instalador: 'ShareNexus-1.0.0-x64.exe',
  hashes: 'SHA256SUMS.txt',

  /* Tamanhos exibidos nos botões */
  tamanhoPortatil: '105,5 MB',
  tamanhoInstalador: '105,7 MB',

  /* SHA-256 oficial do portátil publicado nesta release */
  hashPortatil: '168bce186c3e8c8f843a53e419e79571d31318452e78a8343bd688959621d842',

  /* Relatório público do build anterior (0/62). O build atual é conferido
     pelo hash acima; se quiser, envie este .exe ao VirusTotal e troque o link. */
  virustotal: 'https://www.virustotal.com/gui/file/d5b9af2f0ed48c31c9d36d3bc2244d28bd3391a915e6141a747699c6a6df69f0',
  deteccoes: '0/62',

  ano: 2026
};
