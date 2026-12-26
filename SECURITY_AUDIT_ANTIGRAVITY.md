# Verificação Direcionada de Segurança — BrewCraft (Antigravity)

**Data:** 2026-12-02  
**Escopo:** Verificação exclusiva dos 7 itens solicitados, sem alteração de código-fonte, sem instalação de dependências, sem commits/push e sem exposição de segredos.

---

## Resumo dos Resultados

| # | Item Verificado | Achado Confirmado? | Não Confirmado | Gravidade |
|---|---|---|---|---|
| 1 | `VITE_GEMINI_API_KEY` no bundle público | **Sim** (mecanismo no código/CI) | Exposição ativa no `dist/` local atual | **ALTA** (condicional a `vars.VITE_GEMINI_API_KEY` no GitHub) |
| 2 | Bypass do Rate Limiter via `User-Agent` | **Sim** | — | **MÉDIA** |
| 3 | CORS sem `Origin` ou com `Origin: null` | **Parcial** (`file://` + `credentials: true`; `http://localhost*` em `tilt-bridge`) | Aceitação de `Origin: null` (rejeitado pela API e pelas bridges) | **MÉDIA** (`tilt-bridge`) / **BAIXA** (`api` `!origin`) |
| 4 | BrewPi / BrewBlox para hosts e portas arbitrários | **Sim** | — | **ALTA** (`rapt-bridge` e `tilt-bridge`) / **MÉDIA** (`ispindel-bridge`) |
| 5 | Compartilhamento (query string, tamanho mínimo, força bruta) | **Sim** | — | **MÉDIA** |
| 6 | Armazenamento de tokens OAuth e chave Gemini em `localStorage` | **Sim** (risco condicional a XSS) | Vetor ativo de XSS no código estático atual | **BAIXA** |
| 7 | Ausência de Content Security Policy (CSP) | **Sim** (ausência de CSP com risco residual de defesa em profundidade) | XSS explorável no código atual que dependa da ausência de CSP | **BAIXA** |

---

## Detalhamento Técnico por Item

### 1. `VITE_GEMINI_API_KEY` — Incorporação ao bundle público do GitHub Pages
- **Achados confirmados:** O workflow de deploy injeta `VITE_GEMINI_API_KEY` no ambiente de build e o frontend faz fallback para `import.meta.env.VITE_GEMINI_API_KEY`.
- **Achados que não se confirmaram:** No build local atual (`dist/assets/index-B4vGndqR.js`), nenhuma chave real (`AIza...`) foi encontrada embutida (apenas o texto de exemplo da UI `"Cole sua chave API aqui (ex: AIza...)"`). Não é possível inspecionar remotamente o valor de `vars.VITE_GEMINI_API_KEY` no repositório GitHub.
- **Arquivo e linhas relevantes:**
  - `.github/workflows/deploy-pages.yml` (linhas 34–42)
  - `src/components/AiAssistant.tsx` (linha 452)
- **Gravidade e justificativa técnica:** **ALTA** (condicional à definição de `vars.VITE_GEMINI_API_KEY` no GitHub Actions). No Vite, qualquer variável `VITE_*` presente no momento do build é substituída estaticamente em texto claro no bundle JavaScript público servido no GitHub Pages, permitindo extração imediata por qualquer visitante.
- **Correção recomendada:** Remover `VITE_GEMINI_API_KEY` de `.github/workflows/deploy-pages.yml` (linhas 35 e 41) e remover o fallback `import.meta.env.VITE_GEMINI_API_KEY` em `src/components/AiAssistant.tsx` (linha 452), mantendo exclusivamente a chave informada pelo usuário ou um proxy autenticado no backend.

---

### 2. Rate Limiter — Contorno alterando o `User-Agent`
- **Achados confirmados:** O rate limiter utiliza o cabeçalho `User-Agent` na chave de contagem, permitindo bypass trivial por rotação do header.
- **Achados que não se confirmaram:** Nenhum.
- **Arquivo e linhas relevantes:**
  - `api/src/middleware/rateLimiter.ts` (linhas 13, 25–29, 31–39)
  - `api/src/routes/auth.ts` (linhas 25, 54)
  - `api/src/routes/sharing.ts` (linhas 64, 118, 152, 172, 226, 260, 280, 299, 335, 379)
  - `api/src/index.ts` (linha 60; ausência de `app.set("trust proxy", ...)`)
- **Gravidade e justificativa técnica:** **MÉDIA**. `defaultKeyGenerator` retorna `` `${ip}:${userAgent}` `` e alimenta `apiRateLimiter`, `authRateLimiter` (10 req/15 min) e `webhookRateLimiter` (20 req/15 min). Como `User-Agent` é arbitrário e controlado pelo cliente, cada requisição com um `User-Agent` diferente recebe um balde de cota novo, anulando a proteção contra força bruta em `/api/auth/login`, `/api/auth/register` e rotas de compartilhamento.
- **Correção recomendada:** Remover `userAgent` de `defaultKeyGenerator` em `api/src/middleware/rateLimiter.ts` (linhas 27–28), utilizando apenas `req.ip` (com `app.set("trust proxy", ...)` devidamente configurado caso haja proxy reverso) ou `req.user?.userId` em rotas autenticadas.

---

### 3. CORS — Requisições sem `Origin` ou com `Origin: null`
- **Achados confirmados:**
  1. `api/src/index.ts` aceita requisições sem cabeçalho `Origin` (`if (!origin) return callback(null, true)`) e qualquer origem iniciando com `file://` com `credentials: true`.
  2. `bridges/ispindel-bridge/src/http-server.ts`, `bridges/rapt-bridge/src/http-server.ts` e `bridges/tilt-bridge/src/http-server.ts` aceitam `file://` (e `ispindel-bridge`/`rapt-bridge` incluem `Access-Control-Allow-Credentials: true`).
  3. Em `bridges/tilt-bridge/src/http-server.ts` (linha 126), a verificação `origin.startsWith("http://localhost")` não delimita porta nem faz parse de URL, aceitando origens externas como `http://localhost.atacante.com`.
- **Achados que não se confirmaram:**
  - **Aceitação de `Origin: null`:** **Não confirmado.** Em HTTP/Express, `Origin: null` chega como a string não vazia `"null"` (truthy), portanto não entra em `!origin` nem corresponde a `file://` ou `localhost`. Tanto `api/src/index.ts` quanto as três bridges rejeitam `Origin: null`.
  - **Risco crítico por `!origin` na API:** **Não confirmado como crítico**, pois clientes não-browser já não aplicam Same-Origin Policy, navegadores enviam `Origin` em chamadas cross-origin CORS e a API autentica via `Authorization: Bearer` (sem cookies), reduzindo o risco de CSRF baseado em cookie.
- **Arquivo e linhas relevantes:**
  - `api/src/index.ts` (linhas 40–58)
  - `bridges/ispindel-bridge/src/http-server.ts` (linhas 113–125)
  - `bridges/rapt-bridge/src/http-server.ts` (linhas 88–98)
  - `bridges/tilt-bridge/src/http-server.ts` (linhas 122–133)
- **Gravidade e justificativa técnica:** **MÉDIA** em `bridges/tilt-bridge/src/http-server.ts` (linha 126, pois um domínio externo prefixado por `http://localhost.*` pode ler e acionar endpoints locais sem autenticação) e **BAIXA** para `!origin` e `file://` em `api/src/index.ts` (sem cookies de sessão).
- **Correção recomendada:** Fazer parse explícito com `new URL(origin)` comparando `hostname` exato (`localhost` / `127.0.0.1`) e portas permitidas (removendo `startsWith("http://localhost")` em `tilt-bridge`), remover `credentials: true` onde não há uso de cookies e restringir origens via variável de ambiente (`ALLOWED_ORIGINS`), exigindo token nas bridges.

---

### 4. BrewPi / BrewBlox — Acesso indevido a hosts e portas arbitrários
- **Achados confirmados:** Os endpoints de configuração e registro BrewPi/BrewBlox aceitam `host`/`port` e `sparkIp`/`apiPort` arbitrários sem validação de destino nem proteção SSRF, disparando requisições `fetch` imediatas e polling periódico a cada 30s (além de suporte a `WebSocket` no adapter).
- **Achados que não se confirmaram:** Nenhum.
- **Arquivo e linhas relevantes:**
  - `bridges/rapt-bridge/src/http-server.ts` (linhas 61–64, 218–237, 325–344 — sem autenticação)
  - `bridges/tilt-bridge/src/http-server.ts` (linhas 180–199, 287–306 — sem autenticação)
  - `bridges/ispindel-bridge/src/http-server.ts` (linhas 127–136, 177–196, 284–303)
  - `bridges/ispindel-bridge/src/config.ts` (linha 6 — `ISPINDEL_AUTH_TOKEN` opcional)
  - `bridges/shared/src/brewpi-adapter.ts` (linhas 98–108, 110–123, 152–219, 236–241, 312–373, 390–395)
- **Gravidade e justificativa técnica:** **ALTA** em `rapt-bridge` e `tilt-bridge` (rotas `/brewpi/configure` e `/brewblox/configure` totalmente abertas sem middleware de autenticação) e **MÉDIA** em `ispindel-bridge` (`authMiddleware` libera todas as requisições se `ISPINDEL_AUTH_TOKEN` não estiver definido). `host`/`sparkIp` e `port`/`apiPort` são concatenados diretamente em `buildUrl` e `buildBrewBloxUrl`, permitindo SSRF contra serviços internos, endpoints de metadata (`169.254.169.254`) e portas arbitrárias a partir da máquina que executa a bridge.
- **Correção recomendada:** Exigir autenticação obrigatória (fail-closed) nessas rotas nas três bridges e validar `host`/`sparkIp` (formato válido de IP/hostname, bloqueio de loopback/metadata/destinos não autorizados conforme política da rede local) e `port`/`apiPort` (`1–65535`).

---

### 5. Compartilhamento — Query string, tamanho mínimo e força bruta
- **Achados confirmados:**
  1. As quatro rotas públicas recebem a senha via query string (`req.query.password`).
  2. Os schemas `createShareLinkSchema` e `updateShareLinkSchema` aceitam senhas de apenas 4 caracteres (`z.string().min(4).max(100)`).
  3. Não há rate limiter específico por `token` nem bloqueio progressivo; usa-se apenas `apiRateLimiter` (100 req/15 min, contornável via `User-Agent` — Item 2).
  4. `GET /share/recipe/:token` e `GET /share/batch/:token` retornam os objetos completos `recipe`, `batch` e `shareLink`, expondo `userId` interno do proprietário.
- **Achados que não se confirmaram:** Nenhum (o hash via `bcrypt` e a verificação de expiração funcionam conforme esperado).
- **Arquivo e linhas relevantes:**
  - `api/src/routes/sharing.ts` (linhas 36, 42, 134–140, 149, 242–248, 257, 355–361, 395–401)
- **Gravidade e justificativa técnica:** **MÉDIA**. Senhas em query string (`?password=...`) são gravadas em texto claro em logs HTTP de servidores/proxies, histórico do navegador e cabeçalhos `Referer`. Somado ao mínimo de 4 caracteres e ao contorno do `apiRateLimiter` por `User-Agent`, links compartilhados protegidos ficam vulneráveis a força bruta online, além de vazarem `userId`.
- **Correção recomendada:** Receber a senha de compartilhamento via cabeçalho (`X-Share-Password`) ou corpo `POST`, exigir mínimo de 8 caracteres, aplicar rate limit específico por `req.ip` + `token` (com bloqueio progressivo após falhas consecutivas) e omitir `userId` das respostas públicas.

---

### 6. `localStorage` — Armazenamento de tokens OAuth e chave Gemini
- **Achados confirmados:** `geminiApiKey` e sessões OAuth (`accessToken` e `refreshToken` em Dropbox/OneDrive; `accessToken` + `sessionId` no Google Drive Worker) são persistidos em `localStorage` no navegador.
- **Achados que não se confirmaram:** Não foi encontrado vetor ativo de XSS no frontend estático (`src/components/ui/chart.tsx:70` recebe apenas configuração literal em `src/components/WaterProfilePage.tsx:982-986`; não há uso de `eval`, `new Function` ou `innerHTML` sobre entrada do usuário), e `src/lib/backup.ts` já sanitiza `geminiApiKey` e tokens antes da exportação.
- **Arquivo e linhas relevantes:**
  - `src/lib/settings.ts` (linhas 5, 8, 12)
  - `src/lib/cloud-sync.ts` (linhas 165–182, 284–337)
  - `src/lib/backup.ts` (linhas 14–36, 86–98, 124–132)
  - `src/components/ui/chart.tsx` (linha 70) e `src/components/WaterProfilePage.tsx` (linhas 982–986)
- **Gravidade e justificativa técnica:** **BAIXA** na arquitetura atual. Qualquer código JavaScript executado na mesma origem (ex.: futuro XSS ou extensão maliciosa) pode ler `localStorage`. Contudo, no GitHub Pages estático e no modo offline `standalone` (`file://`), não há backend de sessão para manter `HttpOnly` cookies em integrações diretas no cliente.
- **Correção recomendada:** Estender o padrão já adotado no Google Drive Worker (mantendo `refresh_token` no servidor/worker) para Dropbox e OneDrive quando aplicável, evitar espelhamento redundante de `token` em `brewfather-cloud-sync-*`, e reforçar a defesa contra XSS com CSP na versão hospedada.

---

### 7. CSP — Ausência de Content Security Policy
- **Achados confirmados:** `index.html` não define `<meta http-equiv="Content-Security-Policy">`, e o deploy em GitHub Pages não envia cabeçalhos HTTP de segurança customizados.
- **Achados que não se confirmaram:** Não foi confirmada exploração ativa de XSS ou carregamento de script de terceiros arbitrário no código atual que torne o risco imediato alto.
- **Arquivo e linhas relevantes:**
  - `index.html` (linhas 1–30)
  - `vite.config.ts` (linhas 14–52, 54–166)
  - `.github/workflows/deploy-pages.yml` (linhas 45–59)
  - `src/components/ui/chart.tsx` (linha 70)
- **Gravidade e justificativa técnica:** **BAIXA**. Sem CSP, falta uma camada de defesa em profundidade para conter eventual XSS futuro e restringir exfiltração dos segredos armazenados em `localStorage` (Item 6). Como o GitHub Pages não suporta headers HTTP customizados e o modo `standalone` (`vite-plugin-singlefile`) embute scripts/estilos inline e `data:` URIs em um único HTML, a política precisa ser diferenciada ou compatibilizada entre o build web hospedado e o build `standalone`.
- **Correção recomendada:** Adicionar `<meta http-equiv="Content-Security-Policy">` no build web hospedado (mantendo compatibilidade com o modo `standalone` ou aplicando regras específicas por modo no `vite.config.ts`), restringindo `object-src 'none'`, `base-uri 'self'`, `script-src 'self'` e `connect-src` estritamente aos endpoints necessários (Gemini, Google Drive Worker/APIs, Dropbox, OneDrive e bridges locais).

---

**Aguardando autorização** para implementar quaisquer correções.
