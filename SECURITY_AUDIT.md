# Relatório de Auditoria de Segurança — BrewCraft

**Data da Auditoria:** 2026-12-02  
**Escopo:** Frontend (`src/`, `index.html`), Backend REST (`api/`), Bridges (`bridges/`), Workflows CI/CD (`.github/workflows/`) e Dependências (`package.json`, `api/package.json`).  
**Regra de Confidencialidade:** Nenhum segredo, token, senha ou chave de API encontrado durante a auditoria é reproduzido neste documento.

---

## 1. Resumo Executivo

A auditoria identificou **2 achados CRÍTICOS**, **3 achados ALTOS**, **5 achados MÉDIOS**, **1 achado BAIXO** e **1 achado INFORMATIVO**.

Os riscos mais urgentes concentram-se em:
1. **Arquivo `api/.env` rastreado no histórico do Git** (`SEC-001`).
2. **Endpoints administrativos e de atualização OTA sem autenticação nas bridges locais** (`SEC-002`) e sem validação de assinatura criptográfica por padrão.
3. **IDOR em medições de lote na API REST** (`SEC-003`), permitindo que um usuário autenticado altere ou exclua medições de lotes de outros usuários.
4. **SSRF em Webhooks por redirecionamento HTTP (`redirect: "follow"`) e lacunas na validação de IPs/DNS** (`SEC-004`).
5. **Injeção potencial de `VITE_GEMINI_API_KEY` no bundle público estático via GitHub Actions** (`SEC-005`).

Por outro lado, pontos positivos foram observados:
- O parser de Markdown (`src/lib/markdown.ts`) não usa `dangerouslySetInnerHTML`, renderiza nós React puros e bloqueia URLs fora de `http(s)://`, `/` e `#`.
- `src/lib/backup.ts` sanitiza campos sensíveis (`geminiApiKey`, `token`, `secret`, etc.) antes de exportar backups JSON.
- `api/src/middleware/errorHandler.ts` trata erros sem vazar stack traces em respostas HTTP.

---

## 2. Escopo e Metodologia

- **Análise estática e revisão manual:** inspeção de fluxos de autenticação, autorização, isolamento multi-tenant, validação Zod, proteção SSRF, CORS, rate limiting, OTA, armazenamento no navegador e pipelines GitHub Actions.
- **Ferramentas executadas:**
  - `npm audit --omit=dev` (raiz) e `npm audit --prefix api --omit=dev`
  - `npm run lint -- --quiet` (ESLint)
  - `git ls-files` e `git log` para verificação de arquivos sensíveis versionados
  - Busca estática por sinks perigosos (`dangerouslySetInnerHTML`, `eval`, `child_process`, etc.)
- **Ferramentas não executadas:** Semgrep (não instalado no ambiente) e testes dinâmicos/destrutivos em alvos externos.

---

## 3. Classificação de Riscos e Vulnerabilidades Encontradas

### SEC-001 — Arquivo `api/.env` rastreado no repositório Git
- **Gravidade:** CRÍTICA
- **Arquivo e localização:** `api/.env` (rastreado via `git ls-files` e histórico em `git log`)
- **Descrição técnica:** Embora `.gitignore` liste `.env` e `**/.env`, o arquivo `api/.env` foi commitado anteriormente e permanece rastreado pelo Git. Qualquer segredo gravado nele (`JWT_SECRET`, `DATABASE_URL`, credenciais) fica acessível no repositório e no histórico de commits.
- **Cenário de exploração plausível:** Acesso ao repositório (ou clone/fork) permite extrair imediatamente o `JWT_SECRET` e forjar tokens JWT válidos para qualquer `userId` na API.
- **Impacto:** Comprometimento total da autenticação da API REST e exposição de credenciais de ambiente.
- **Evidências encontradas:** `git ls-files` retornou `api/.env` e `git log` confirmou commits alterando `api/.env`.
- **Probabilidade de exploração:** Alta (caso o repositório seja público ou acessível a terceiros).
- **Correção recomendada:** Remover `api/.env` do índice (`git rm --cached api/.env`), rotacionar todos os segredos que já estiveram nele e limpar o histórico se necessário. Manter apenas `api/.env.example` sem valores reais.
- **Possíveis efeitos colaterais:** Desenvolvedores precisarão recriar localmente o arquivo `api/.env` a partir de `api/.env.example`.

---

### SEC-002 — Endpoints OTA e administrativos sem autenticação nas Bridges
- **Gravidade:** CRÍTICA
- **Arquivos e localização:**
  - `bridges/rapt-bridge/src/http-server.ts` (linhas 56, 61–67)
  - `bridges/tilt-bridge/src/http-server.ts` (linhas 87, 96)
  - `bridges/ispindel-bridge/src/http-server.ts` (linhas 54, 58, 127–136)
  - `bridges/shared/src/ota.ts` (linhas 139, 1133–1270)
- **Descrição técnica:** As rotas `/ota/start`, `/ota/upload`, `/ota/apply`, `/ota/cancel/:sessionId`, `/ota/rollback/:sessionId` e `/ota/sessions` são registradas com middleware no-op (`next()`) em `rapt-bridge` e `tilt-bridge`, e com autenticação opcional em `ispindel-bridge` (se `ISPINDEL_AUTH_TOKEN` não estiver definido, permite acesso irrestrito). Além disso, `validateSignature` é `false` por padrão e `POST /ota/start` aceita `manifest.downloadUrl` realizando download HTTP arbitrário (`downloadBinary`).
- **Cenário de exploração plausível:** Qualquer dispositivo na mesma rede local (ou página maliciosa via DNS Rebinding / CSRF contra `localhost:3090`, `3091`, `3093`) pode enviar firmware adulterado para `/ota/start` ou forçar o download de URL interna (SSRF) e acionar `/ota/apply`.
- **Impacto:** Comprometimento de firmware de dispositivos físicos (Tilt/iSpindel/RAPT), bricking de hardware e SSRF na rede local.
- **Evidências encontradas:** `authMiddleware` em `rapt-bridge` contém `// For RAPT bridge, we don't have built-in auth - allow all for now`; `tilt-bridge` passa `(req, res, next) => next()`.
- **Probabilidade de exploração:** Alta em redes locais compartilhadas ou via navegador em páginas externas.
- **Correção recomendada:** Exigir token de autenticação obrigatório (ou mTLS/token gerado na inicialização) para todas as rotas administrativas/OTA, restringir bind padrão para `127.0.0.1` quando não precisar de acesso LAN, validar `downloadUrl` contra SSRF e habilitar verificação de assinatura criptográfica de firmware em produção.
- **Possíveis efeitos colaterais:** Clientes locais (frontend/MQTT) precisarão enviar o token configurado para operar OTA e endpoints administrativos.

---

### SEC-003 — IDOR em atualização e exclusão de medições de fermentação
- **Gravidade:** ALTA
- **Arquivos e localização:**
  - `api/src/routes/batches.ts` (linhas 198–226)
  - `api/src/storage/inMemory.ts` (linhas 193–231)
- **Descrição técnica:** As rotas `PUT /api/batches/:id/measurements/:measurementId` e `DELETE /api/batches/:id/measurements/:measurementId` verificam se o lote `:id` pertence a `req.user!.userId`, mas chamam `storage.batchMeasurements.update(req.params.measurementId, ...)` e `storage.batchMeasurements.delete(req.params.measurementId)` sem verificar se a medição pertence ao `:id` do lote. Em `inMemory.ts`, `findById`, `update` e `delete` iteram todas as chaves e casam `key.endsWith(':' + id)` independentemente do prefixo `batchId`.
- **Cenário de exploração plausível:** Usuário autenticado B cria um lote próprio (`batchB`) e envia `DELETE /api/batches/<batchB>/measurements/<measurementId_do_Usuario_A>` para apagar ou adulterar medições do Usuário A.
- **Impacto:** Violação de integridade e perda de dados de fermentação de outros usuários (Broken Object Level Authorization — OWASP API1:2023).
- **Evidências encontradas:** `key.endsWith(\`:${id}\`)` em `api/src/storage/inMemory.ts` linhas 201, 215 e 225.
- **Probabilidade de exploração:** Alta (basta conhecer ou enumerar UUIDs/IDs de medições, ou testar IDs vazados).
- **Correção recomendada:** Buscar e alterar/excluir pela chave composta `${batchId}:${measurementId}` ou validar explicitamente `measurement.batchId === req.params.id` antes de atualizar/excluir.
- **Possíveis efeitos colaterais:** Nenhum impacto negativo para chamadas legítimas; chamadas com `batchId` incompatível passarão a retornar `404`.

---

### SEC-004 — SSRF na entrega de Webhooks via redirecionamento e lacunas de IP/DNS
- **Gravidade:** ALTA
- **Arquivos e localização:**
  - `api/src/webhooks/service.ts` (linhas 184–198)
  - `api/src/utils/ssrf.ts` (linhas 3–78)
- **Descrição técnica:**
  1. `WebhookService.deliver()` executa `fetch(webhook.url, { ..., redirect: "follow" })` sem revalidar a URL no momento da entrega e seguindo redirecionamentos HTTP automaticamente.
  2. `ssrf.ts` valida apenas IPv4 via `dns.resolve4` (ignorando `AAAA` / IPv6), não bloqueia `0.0.0.0`, `100.64.0.0/10` (CGNAT) nem IPv4-mapped IPv6 (`::ffff:127.0.0.1`, `::ffff:169.254.169.254`), e sofre de TOCTOU (DNS Rebinding entre o cadastro e a entrega).
- **Cenário de exploração plausível:** Atacante cadastra webhook em domínio público sob seu controle que responde `302 Found` para `http://169.254.169.254/latest/meta-data/` ou `http://[::ffff:127.0.0.1]:3000/health`, ou alterna o registro DNS após o cadastro.
- **Impacto:** Acesso a serviços internos da rede/cloud metadata a partir do servidor da API.
- **Evidências encontradas:** `redirect: "follow"` em `api/src/webhooks/service.ts#L197`; `dns.resolve4` isolado em `api/src/utils/ssrf.ts#L67`.
- **Probabilidade de exploração:** Alta para usuários autenticados que possam cadastrar webhooks.
- **Correção recomendada:** Usar `redirect: "error"` (ou `"manual"` validando cada `Location`), revalidar DNS (IPv4 + IPv6) imediatamente antes do `fetch` (ou fixar o IP validado no agente HTTP), e expandir `isPrivateIp` para cobrir `0.0.0.0/8`, `100.64.0.0/10` e IPv4-mapped IPv6.
- **Possíveis efeitos colaterais:** Webhooks apontando para URLs que dependem de redirecionamento 301/302 deixarão de seguir o redirect.

---

### SEC-005 — Injeção de `VITE_GEMINI_API_KEY` no bundle frontend de produção
- **Gravidade:** ALTA
- **Arquivos e localização:**
  - `.github/workflows/deploy-pages.yml` (linhas 34–42)
  - `src/components/AiAssistant.tsx` (linha 452)
- **Descrição técnica:** O workflow `deploy-pages.yml` passa `VITE_GEMINI_API_KEY` durante o `npm run build`, e `AiAssistant.tsx` lê `import.meta.env.VITE_GEMINI_API_KEY`. No Vite, qualquer variável `VITE_*` é embutida em texto claro no código JavaScript público enviado ao navegador.
- **Cenário de exploração plausível:** Qualquer visitante do site publicado no GitHub Pages pode abrir o DevTools ou inspecionar o bundle JS em `dist/assets/*.js` e extrair a chave da API Gemini para uso abusivo às custas do proprietário.
- **Impacto:** Vazamento de chave de API e consumo não autorizado de cota/faturamento no Google AI Studio.
- **Evidências encontradas:** `VITE_GEMINI_API_KEY: ${{ vars.VITE_GEMINI_API_KEY }}` em `.github/workflows/deploy-pages.yml#L41`.
- **Probabilidade de exploração:** Alta caso `vars.VITE_GEMINI_API_KEY` esteja preenchida no repositório.
- **Correção recomendada:** Remover `VITE_GEMINI_API_KEY` do workflow de build e do fallback no frontend; manter apenas a chave informada localmente pelo próprio usuário (BYOK) ou proxy autenticado no backend.
- **Possíveis efeitos colaterais:** Usuários da versão hospedada precisarão inserir sua própria chave Gemini nas configurações/assistente (o fluxo já suporta isso).

---

### SEC-006 — Senha de compartilhamento trafegando em query string e sem proteção contra força bruta por token
- **Gravidade:** MÉDIA
- **Arquivos e localização:**
  - `api/src/routes/sharing.ts` (linhas 36, 134–140, 149, 242–248, 257, 355–361, 395–401)
- **Descrição técnica:** Endpoints `GET /share/recipe/:token`, `GET /share/batch/:token`, `POST /share/recipe/:token/comments` e `GET /share/recipe/:token/comments` recebem a senha em `req.query.password`. Além disso, a senha mínima aceita é de 4 caracteres e não há rate limit específico por token contra tentativas repetidas. Os endpoints também retornam o objeto `recipe`/`batch` contendo `userId`.
- **Cenário de exploração plausível:** A senha fica registrada em logs HTTP de proxies/servidores e histórico do navegador; atacantes podem testar senhas curtas com rotação de `User-Agent` (ver `SEC-007`).
- **Impacto:** Exposição da senha de links compartilhados e enumeração de `userId` interno.
- **Evidências encontradas:** `const providedPassword = req.query.password as string | undefined;` em quatro rotas de `sharing.ts`.
- **Probabilidade de exploração:** Média.
- **Correção recomendada:** Receber a senha via cabeçalho (`X-Share-Password`) ou corpo `POST`, aumentar o mínimo para 8 caracteres, aplicar rate limit estrito por IP+token e omitir `userId` na resposta pública.
- **Possíveis efeitos colaterais:** Clientes que enviavam `?password=` precisarão enviar via cabeçalho ou endpoint de desbloqueio.

---

### SEC-007 — Bypass de Rate Limiting via alteração do cabeçalho `User-Agent`
- **Gravidade:** MÉDIA
- **Arquivo e localização:** `api/src/middleware/rateLimiter.ts` (linhas 25–29)
- **Descrição técnica:** `defaultKeyGenerator` compõe a chave como `${ip}:${userAgent}`. Como `User-Agent` é totalmente controlado pelo cliente, qualquer script automatizado pode rotacionar o `User-Agent` a cada requisição e contornar `authRateLimiter` (10 req/15 min), `apiRateLimiter` e `webhookRateLimiter`.
- **Cenário de exploração plausível:** Ataque de força bruta contra `POST /api/auth/login` ou links compartilhados alterando `User-Agent` a cada tentativa.
- **Impacto:** Eficácia nula do rate limiting contra força bruta e abuso de API.
- **Evidências encontradas:** `return \`${ip}:${userAgent}\`;` em `api/src/middleware/rateLimiter.ts#L28`.
- **Probabilidade de exploração:** Alta.
- **Correção recomendada:** Usar apenas `req.ip` (com `trust proxy` configurado corretamente quando atrás de proxy reverso) ou `userId` autenticado + `req.ip`, removendo `User-Agent` da chave.
- **Possíveis efeitos colaterais:** Usuários atrás do mesmo NAT corporativo compartilharão o limite por IP em rotas não autenticadas.

---

### SEC-008 — Política de CORS permissiva para `Origin: null` e `file://` com `credentials: true`
- **Gravidade:** MÉDIA
- **Arquivos e localização:**
  - `api/src/index.ts` (linhas 47–58)
  - `bridges/ispindel-bridge/src/http-server.ts` (linhas 113–125)
  - `bridges/rapt-bridge/src/http-server.ts` (linhas 88–98)
  - `bridges/tilt-bridge/src/http-server.ts` (linhas 122–133)
- **Descrição técnica:** A API configura `credentials: true` aceitando `!origin` (incluindo `Origin: null` enviado por iframes sandboxed ou arquivos locais) e `origin.startsWith("file://")`. As bridges também habilitam `Access-Control-Allow-Credentials: true` para qualquer porta `localhost` e `file://`.
- **Cenário de exploração plausível:** Em conjunto com páginas em `iframe sandbox` (que geram `Origin: null`), requisições cross-origin podem ler respostas se houver cookies/sessão acoplada ou explorar bridges locais sem autenticação.
- **Impacto:** Leitura cross-origin indevida em cenários com credenciais ou acesso a bridges locais.
- **Evidências encontradas:** `if (!origin) return callback(null, true);` e `origin.startsWith("file://")` com `credentials: true` em `api/src/index.ts#L50-L56`.
- **Probabilidade de exploração:** Média (mitigada parcialmente na API pelo uso de `Authorization: Bearer`, mas crítica nas bridges sem autenticação).
- **Correção recomendada:** Não habilitar `credentials: true` para `file://` ou origens genéricas; exigir tokens explícitos em cabeçalho nas bridges e restringir `CORS` via variável de ambiente `ALLOWED_ORIGINS`.
- **Possíveis efeitos colaterais:** Uso do modo `file://` exigirá envio explícito de token Bearer sem cookies cross-origin.

---

### SEC-009 — Endpoints `/brewpi/connect` e `/brewblox/connect` sem autenticação nem validação de host nas Bridges
- **Gravidade:** MÉDIA
- **Arquivos e localização:**
  - `bridges/ispindel-bridge/src/http-server.ts` (linhas 179–195)
  - `bridges/rapt-bridge/src/http-server.ts` (linhas 220–236)
  - `bridges/tilt-bridge/src/http-server.ts` (linhas 182–198)
- **Descrição técnica:** As rotas `POST /brewpi/connect` e `POST /brewblox/connect` aceitam `host` e `port` diretamente do corpo da requisição sem `authMiddleware` e iniciam polling HTTP/WebSocket contra o endereço informado.
- **Cenário de exploração plausível:** Requisição não autenticada aponta o bridge para serviços internos da rede do usuário (SSRF / varredura de portas locais).
- **Impacto:** SSRF e abuso de recursos de rede a partir da máquina que executa a bridge.
- **Evidências encontradas:** Rotas registradas sem `authMiddleware` nas três bridges.
- **Probabilidade de exploração:** Média.
- **Correção recomendada:** Aplicar autenticação obrigatória nas rotas de configuração BrewPi/BrewBlox e validar `host`/`port` contra destinos permitidos.
- **Possíveis efeitos colaterais:** Interface que configura BrewPi/BrewBlox precisará autenticar-se na bridge.

---

### SEC-010 — Dependências com vulnerabilidades conhecidas (`npm audit`)
- **Gravidade:** MÉDIA (composta: 1 crítica em dev/tooling `cross-spawn`, 14 altas e 2 moderadas na raiz; 1 alta e 1 moderada em `api/`)
- **Arquivos e localização:** `package.json`, `package-lock.json`, `api/package.json`, `api/package-lock.json`
- **Descrição técnica:**
  - **Frontend (`npm audit --omit=dev`):** 17 vulnerabilidades reportadas, destacando `@remix-run/router <=1.23.2` / `react-router-dom 6.30.1` (Open Redirect / XSS via URL `//`, `GHSA-2w69-qvjg-hvjx` e `GHSA-2j2x-hqr9-3h42`), `zod <4.6.6` (`GHSA-mrhx-c7xc-m3w5`), `ws 8.0.0–8.22.2` (`GHSA-37g9-w4hg-h9qr`), `postcss`, `lodash`, `tar`, `cross-spawn`.
  - **API (`npm audit --prefix api --omit=dev`):** `zod <4.6.6` (alta, exaustão de memória) e `uuid <11.1.1` (moderada, `GHSA-w5hq-g745-h8pq`).
- **Cenário de exploração plausível:** Open redirect em rotas construídas dinamicamente com `react-router-dom` ou DoS por consumo de memória em validação `zod` / `ws`.
- **Impacto:** Redirecionamento aberto em client-side e negação de serviço em parsing/validação.
- **Evidências encontradas:** Saída direta de `npm audit --omit=dev` e `npm audit --prefix api --omit=dev`.
- **Probabilidade de exploração:** Baixa a Média dependendo da exposição das rotas.
- **Correção recomendada:** Aplicar `npm audit fix` (e avaliar atualização planejada de `react-router-dom` e `zod` com regressão de testes).
- **Possíveis efeitos colaterais:** Atualizações major de `zod` ou `react-router` exigem ajustes de compatibilidade de API.

---

### SEC-011 — Armazenamento de tokens OAuth e chave Gemini em `localStorage` e ausência de CSP
- **Gravidade:** BAIXA
- **Arquivos e localização:** `src/lib/cloud-sync.ts`, `src/lib/settings.ts`, `index.html`
- **Descrição técnica:** Tokens OAuth de provedores de nuvem (`accessToken`, `refreshToken`) e `geminiApiKey` ficam salvos em `localStorage`. Além disso, `index.html` não define `<meta http-equiv="Content-Security-Policy">` (embora `vite-plugin-singlefile` inline scripts/estilos no modo standalone, a versão hospedada no GitHub Pages pode aplicar CSP restritiva).
- **Cenário de exploração plausível:** Caso surja uma falha de XSS no frontend, scripts injetados podem ler `localStorage` diretamente.
- **Impacto:** Exposição de tokens OAuth da sessão e da chave Gemini local do usuário.
- **Evidências encontradas:** Uso extensivo de `localStorage.getItem/setItem` em `src/lib/cloud-sync.ts` e `src/lib/settings.ts`; ausência de CSP em `index.html`.
- **Probabilidade de exploração:** Baixa (não foi encontrado XSS armazenado/refletido nos componentes auditados; `MarkdownContent.tsx` escapa HTML e valida URLs).
- **Correção recomendada:** Documentar e reforçar CSP para hospedagem estática, manter tokens sensíveis preferencialmente no Worker/Backend (como já ocorre parcialmente no `workers/brewcraft-google-oauth`) e nunca armazenar chaves globais no frontend.
- **Possíveis efeitos colaterais:** CSP muito restritiva precisa liberar os domínios da API Gemini e provedores OAuth (`connect-src`) e não quebrar o bundle inline do modo standalone.

---

### SEC-012 — Observações preventivas em `chart.tsx` e limite de upload OTA
- **Gravidade:** INFORMATIVA
- **Arquivos e localização:**
  - `src/components/ui/chart.tsx` (linhas 69–86)
  - `bridges/shared/src/ota.ts` (linhas 1158–1189)
- **Descrição técnica:**
  - `chart.tsx` utiliza `dangerouslySetInnerHTML` para injetar variáveis CSS de tema (`--color-${key}: ${color}`). Atualmente recebe apenas objetos estáticos de `ChartConfig`, sem entrada direta do usuário.
  - Em `ota.ts`, `/ota/upload` concatena `Buffer.concat([session.binary.subarray(0, offset), chunk])` usando `offset` do `req.body` (em `multipart/form-data`, campos textuais chegam como `string`, causando falha de comparação estrita `offset !== expectedOffset` e sem limite total acumulado da sessão além dos 50 MB por chunk).
- **Cenário de exploração plausível:** Injeção CSS apenas se um dia `ChartConfig` vier de entrada não sanitizada; consumo de memória em `/ota/upload` se rotas OTA estiverem sem autenticação (`SEC-002`).
- **Impacto:** Baixo / preventivo.
- **Evidências encontradas:** Leitura direta de `src/components/ui/chart.tsx#L70` e `bridges/shared/src/ota.ts#L1173-L1178`.
- **Probabilidade de exploração:** Baixa.
- **Correção recomendada:** Validar chaves/cores de `ChartConfig` com regex hexadecimal/CSS seguro ou usar `style` inline; em `ota.ts`, converter `Number(offset)` e impor `maxBinarySize` total por sessão.
- **Possíveis efeitos colaterais:** Mínimos.

---

## 4. Pontos que Não Puderam ser Verificados

1. **Testes dinâmicos de penetração / execução ao vivo:** os servidores `api/` e `bridges/` não foram iniciados contra instâncias reais nem contra dispositivos físicos Tilt/iSpindel/RAPT.
2. **Semgrep:** não instalado no ambiente de execução; substituído por inspeção manual e busca estática direcionada.
3. **Configurações remotas do GitHub Repository (`vars.*` e `secrets.*`):** não é possível verificar externamente se `vars.VITE_GEMINI_API_KEY` está preenchida nas configurações do GitHub Pages.
4. **Firmware C++ (`bridges/firmware/`):** inspecionado apenas estruturalmente; não compilado com PlatformIO nesta auditoria.

---

## 5. Plano de Correção Priorizado

| Prioridade | IDs | Ação |
|---|---|---|
| **P0 (Imediato)** | `SEC-001`, `SEC-005` | Remover `api/.env` do Git (`git rm --cached`), rotacionar segredos expostos e remover `VITE_GEMINI_API_KEY` do workflow `deploy-pages.yml` e do código frontend. |
| **P1 (Alta)** | `SEC-002`, `SEC-003`, `SEC-004` | Exigir autenticação obrigatória nas rotas administrativas/OTA das bridges, corrigir IDOR em `batchMeasurements` validando `batchId`, e bloquear redirects + DNS Rebinding/IPv6 em `ssrf.ts` e `webhooks/service.ts`. |
| **P2 (Média)** | `SEC-006`, `SEC-007`, `SEC-008`, `SEC-009`, `SEC-010` | Mover senha de compartilhamento da query string para header/body, remover `User-Agent` do rate limiter, restringir CORS com `credentials`, proteger `/brewpi/connect` e `/brewblox/connect`, e atualizar dependências vulneráveis. |
| **P3 (Baixa/Preventiva)** | `SEC-011`, `SEC-012` | Adicionar política CSP recomendada para deploy web, validar cores/chaves em `chart.tsx` e impor limite total de sessão + parse numérico de `offset` em `ota.ts`. |
