# Publicar o Share Nexus · 3 passos, R$ 0,00

Este site é **100% estático**: só HTML, CSS e JS. Não tem backend, banco de dados,
`/admin`, `/login` ou API. Por isso não existe SQL Injection, painel para invadir ou
servidor para derrubar por sobrecarga.

Os `.exe` têm ~105 MB cada e **não cabem** no plano gratuito do Cloudflare Pages
(limite de 25 MB por arquivo). O caminho recomendado é:

- **site** → Cloudflare Pages (grátis, SSL, anti-DDoS e WAF)
- **downloads** → anexos de uma release do GitHub (grátis, sem limite prático)

## Estado atual (já publicado no GitHub)

- Site: <https://ornokamizz.github.io/share-nexus/>
- Repositório: <https://github.com/OrnokamizZ/share-nexus>
- Release com os `.exe`: <https://github.com/OrnokamizZ/share-nexus/releases/latest>

O GitHub Pages já está ligado na branch `main` (raiz). Ele **não aplica** o
arquivo `_headers`; o site continua funcionando e as páginas levam CSP via
`<meta>`, mas HSTS/X-Frame-Options/Permissions-Policy completos só valem em
Cloudflare Pages. Para migrar depois, arraste a pasta `website/` no Cloudflare
Pages e mantenha os downloads no GitHub.

---

## Passo 1 · Suba os arquivos no GitHub Releases

1. Crie uma conta em <https://github.com> (se ainda não tiver).
2. Crie um repositório **público** chamado `share-nexus`.
3. Vá em **Releases → Draft a new release**.
4. Tag: `v1.0.0` · Título: `Share Nexus 1.0.0`.
5. Anexe os arquivos da pasta `release/`:
   - `ShareNexus-1.0.0-portable.exe`
   - `ShareNexus-1.0.0-x64.exe`
   - `SHA256SUMS.txt`
6. Publique a release (**Publish release**).

> Os links do site usam `/releases/latest/download/…`, então a release mais
> recente é sempre a que o botão baixa. Para uma versão nova, publique outra
> release e atualize `versao`/nomes em `config.js`.

### Atenção ao hash (importante)

O site está configurado para publicar o portátil recompilado deste projeto,
com hash **168bce…**. O relatório 0/62 no VirusTotal é do build anterior
(**d5b9af…**), por isso o card diz isso com todas as letras.

**O hash exibido no site precisa ser o do arquivo que você anexar na release.**
O `config.js` já aponta para `168bce…`, igual ao portátil em `release/`.
Se você trocar o arquivo, recalcule:

```powershell
Get-FileHash .\ShareNexus-1.0.0-portable.exe -Algorithm SHA256
```

Atualize `hashPortatil` com o resultado. Se quiser o card 0/62 do arquivo
atual, envie esse `.exe` ao VirusTotal e troque `virustotal`/`deteccoes`.
Nunca misture builds: o visitante vai conferir o hash e, com razão, não vai
executar se não bater.

---

## Passo 2 · Confira `website/config.js` (1 minuto)

O repositório já está configurado para `OrnokamizZ/share-nexus`:

```js
repo:         'https://github.com/OrnokamizZ/share-nexus',
releases:     'https://github.com/OrnokamizZ/share-nexus/releases/latest',
downloadBase: 'https://github.com/OrnokamizZ/share-nexus/releases/latest/download/',
```

Se mudar de conta ou de nome do repositório, troque nos três lugares.
Confira também:

- `versao` — precisa ser igual à tag e ao nome dos arquivos.
- `hashPortatil` — hash do **mesmo** portátil que está na release.
- `virustotal` — link do relatório **desse** arquivo.
- `deteccoes` — resultado mostrado no card (ex.: `0/62`).

Não há chave de API, token ou segredo neste arquivo. Só URLs públicas e um hash.

---

## Passo 3 · Publique no Cloudflare Pages

1. Entre em <https://dash.cloudflare.com> → **Workers & Pages** → **Create** →
   **Pages** → **Upload assets**.
2. Dê um nome ao projeto (ex.: `share-nexus`).
3. **Arraste a pasta `website/`** (ou o `.zip` dela) para a área de upload.
4. Clique em **Deploy site**.

Pronto. O Cloudflare entrega:

- HTTPS automático e HTTP/2/3
- proteção anti-DDoS ilimitada
- WAF gerenciado no plano gratuito
- cache global
- os cabeçalhos do arquivo `_headers` (CSP, HSTS, `X-Frame-Options`, etc.)

Domínio grátis: `https://share-nexus.pages.dev`. Um domínio próprio é opcional
(e o `.dev` é pago; use o subdomínio grátis se quiser zero custo).

### Alternativa · GitHub Pages

1. Crie um repositório e envie **o conteúdo de `website/`** para a raiz
   (ou para `docs/`).
2. **Settings → Pages → Source: Deploy from a branch** → `main` / `/ (root)`.
3. Acesse `https://OrnokamizZ.github.io/share-nexus/`.

O GitHub Pages **ignora `_headers`**. Nesse caso ficam valendo as metas CSP
dentro de cada HTML (index, 404 e transmissão), mas HSTS, `X-Frame-Options`,
`X-Content-Type-Options` e `Permissions-Policy` não são aplicados. Para a
blindagem completa, prefira o Cloudflare Pages.

---

## Checklist depois de publicar

- [ ] Abrir o site e conferir que o botão de download baixa o `.exe`.
- [ ] Clicar em **Copiar hash** e comparar com o `Get-FileHash` do arquivo.
- [ ] Baixar o `SHA256SUMS.txt` e conferir o hash do portátil.
- [ ] Abrir o link do VirusTotal e confirmar o resultado.
- [ ] Testar `/qualquer-coisa` e ver a página 404 personalizada.
- [ ] Testar no celular (layout, menu e botões).
- [ ] Rodar o teste local: `node scripts/test-site.js` (ou `npm run test:site`).
- [ ] Opcional: testar a transmissão em `transmitir.html` em duas abas.

## Como os cabeçalhos são aplicados

| Cabeçalho | Para quê |
| --- | --- |
| `Content-Security-Policy` | bloqueia script/estilo/conexão não autorizados e XSS |
| `X-Frame-Options: DENY` | impede clickjacking (iframe do site em outro site) |
| `X-Content-Type-Options: nosniff` | impede MIME sniffing |
| `Referrer-Policy: no-referrer` | não vaza a URL de origem |
| `Permissions-Policy` | desliga câmera, microfone, geolocalização e pagamento |
| `Strict-Transport-Security` | força HTTPS por 1 ano |
| `Cross-Origin-Opener-Policy` | isola a janela de outros sites |
| `Cross-Origin-Resource-Policy` | impede que outros sites embutam os arquivos |

A landing usa `connect-src 'none'` (o navegador não faz **nenhuma** requisição
de dados). A página `transmitir.html` tem uma CSP própria que libera apenas o
servidor de sinalização PeerJS (`https://0.peerjs.com` e `wss://0.peerjs.com`),
necessário para a transmissão ao vivo no navegador.

## Se algo der errado

- **O download abre uma página 404 do GitHub** → `OrnokamizZ` não foi trocado,
  a release não existe ou o nome do arquivo está diferente.
- **O hash não bate** → você publicou um arquivo diferente do que está no
  `config.js`. Reenvie o arquivo certo ou atualize o hash; nunca peça para o
  visitante ignorar a diferença.
- **A transmissão não conecta** → confira se a CSP do `_headers` foi aplicada e
  se `vendor/peerjs.min.js` subiu junto. Redes corporativas podem bloquear
  WebRTC; o relay TURN aberto cobre boa parte dos casos.
- **O Cloudflare recusou o upload** → algum arquivo passa de 25 MB. Mantenha os
  `.exe` fora do Pages, só na release do GitHub.

---

Feito para comunidades. Sem conta, sem rastreio, sem servidor nosso.
