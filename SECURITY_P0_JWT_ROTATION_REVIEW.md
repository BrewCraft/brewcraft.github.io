# SECURITY_P0_JWT_ROTATION_REVIEW.md

**Data:** 2025-12-03  
**Versão:** 1.0  
**Classificação:** CONFIDENCIAL  
**Responsável:** Security Engineering  

---

## 1. RESUMO EXECUTIVO

Esta revisão técnica analisa a viabilidade e segurança da rotação do `JWT_SECRET` do BrewCraft. **Descoberta crítica:** O backend API **não possui deploy de produção configurado no repositório** — o repositório contém apenas o frontend estático (GitHub Pages) e o código da API sem pipeline de deploy. A rotação do `JWT_SECRET` no GitHub Secrets **não afeta a API em produção** a menos que haja deploy separado não documentado.

---

## 2. EVIDÊNCIAS TÉCNICAS

### 2.1 Hospedagem Real da API e Deploy

| Aspecto | Evidência | Conclusão |
|---------|-----------|-----------|
| **Frontend** | GitHub Pages via `.github/workflows/deploy-pages.yml` | Deploy automático no push para `main` |
| **API (`api/`)** | `api/package.json`: `"start": "node dist/index.js"` | **Sem pipeline de deploy no repositório** |
| **README.md** | Linha 12: *"A aplicação é um frontend estático e não depende de um backend próprio"* | API **não está em produção** neste repositório |
| **GitHub Actions** | Apenas `deploy-pages.yml` (frontend) e `offline-release.yml` | **Nenhum workflow de deploy da API** |
| **Docker/Render/Fly/Heroku** | Nenhum arquivo de configuração encontrado | **Sem infraestrutura de deploy configurada** |

**Conclusão:** A API **não está deployada em produção** neste repositório. O repositório contém apenas o código-fonte da API.

---

### 2.2 Origem do `JWT_SECRET` em Produção

| Camada | Arquivo/Linha | Mecanismo |
|--------|---------------|-----------|
| **Código** | `api/src/config.ts:5` | `JWT_SECRET: z.string().min(32, ...)` — valida `process.env.JWT_SECRET` |
| **Runtime** | `api/src/middleware/auth.ts:24,44,54,63` | Usa `config.JWT_SECRET` (vem de `process.env.JWT_SECRET`) |
| **Validação** | `config.ts:16-22` | `process.exit(1)` se `JWT_SECRET` não definido ou < 32 chars |
| **Arquivo local** | `api/.env` (rastreado no Git) | `JWT_SECRET=65809aeafdc8185f443dfd0da8d525374880999522a17835ee5d99ec3c846ef8` |

**Conclusão:** A API **exige `JWT_SECRET` como variável de ambiente** em tempo de execução. **Não há fallback hardcoded** — se `JWT_SECRET` não estiver definido, a API **falha na inicialização** (`process.exit(1)` em `config.ts:21`).

---

### 2.3 Uso do GitHub Secret `JWT_SECRET`

| Verificação | Resultado |
|-------------|-----------|
| **Workflow `deploy-pages.yml`** | Não referencia `JWT_SECRET` — apenas variáveis `VITE_*` para frontend |
| **Workflow `offline-release.yml`** | Não referencia `JWT_SECRET` |
| **GitHub Actions secrets** | `JWT_SECRET` pode existir no repo `brewcraft.github.io` mas **não é consumido por nenhum workflow** |
| **Deploy da API** | **Não existe** — não há workflow que faça deploy da API |

**Conclusão:** O segredo `JWT_SECRET` no GitHub Secrets **não é consumido atualmente** por nenhum workflow. Se a API estiver deployada externamente (ex: Render, Railway, Fly.io), o segredo deve estar configurado **naquela plataforma**, não no GitHub.

---

### 2.4 Fallback Hardcoded em `auth.ts`

**Análise do código (`api/src/middleware/auth.ts`):**

```typescript
// Linha 24, 44, 54, 63 — TODAS usam config.JWT_SECRET
const decoded = jwt.verify(token, config.JWT_SECRET) as AuthToken;
// ...
return jwt.sign({...}, config.JWT_SECRET, ...)
```

**Não existe fallback hardcoded.** O código usa exclusivamente `config.JWT_SECRET` que vem de `process.env.JWT_SECRET` validado pelo Zod.

**Condições de uso do segredo antigo após rotação:**
- Se a variável de ambiente **não for atualizada** no ambiente de execução da API → API **não inicia** (crash no `config.ts:21`)
- Se a variável **for atualizada** → tokens antigos **são rejeitados automaticamente** (assinatura inválida)

**Remoção de "fallback":** Não há fallback para remover. O código já falha seguramente se `JWT_SECRET` ausente.

---

### 2.5 Serviços Externos Usando o Mesmo `JWT_SECRET`

| Serviço | Uso do `JWT_SECRET` | Evidência |
|---------|---------------------|-----------|
| **Frontend (GitHub Pages)** | Não usa `JWT_SECRET` — usa `VITE_GEMINI_API_KEY`, OAuth PKCE | `deploy-pages.yml`, `AiAssistant.tsx` |
| **Bridges (RAPT/Tilt/iSpindel)** | Autenticação própria (`BRIDGE_AUTH_TOKEN`, `ISPINDEL_AUTH_TOKEN`, mTLS) | `bridges/*/src/http-server.ts`, `bridges/shared/src/auth.ts` |
| **Workers (Google OAuth)** | OAuth 2.0 próprio (`CLIENT_ID`/`CLIENT_SECRET`) | `workers/brewcraft-google-oauth/` |
| **Webhooks** | HMAC-SHA256 com segredo próprio por webhook (`webhook.secret`) | `api/src/webhooks/service.ts` |
| **Workers/Jobs externos** | Nenhum identificado | — |

**Conclusão:** **Nenhum serviço externo usa o `JWT_SECRET` da API.** O segredo é exclusivo da API REST para autenticação de usuários.

---

### 2.6 Invalidação de Tokens Existentes

| Aspecto | Estado Atual | Impacto da Rotação |
|---------|--------------|-------------------|
| **Algoritmo** | HS256 (padrão `jsonwebtoken`) | Troca de segredo invalida assinaturas |
| **Payload** | `{ userId, email }` (sem `token_version`) | Tokens antigos → assinatura inválida → **401 automático** |
| **Expiração** | `7d` (`JWT_EXPIRES_IN`) | Tokens expiram naturalmente em 7 dias |
| **`token_version`** | **Não implementado** | Não necessário — rotação do segredo já invalida |

**Conclusão:** A rotação do segredo **invalida automaticamente todos os JWTs existentes**. `token_version` é **redundante** para rotação de segredo (útil apenas para revogação seletiva sem rotação).

---

### 2.7 Análise do Rollback Proposto

**Rollback Proposto no Plano Original:**
```bash
git push --force brewcraft +<SHA_ANTES_ROTACAO>:main
# Restaurar segredo antigo no GitHub Secrets
```

**Problemas:**
1. **Restaura segredo comprometido** — anula a rotação
2. **Não resolve** se a API já estiver usando novo segredo em produção
3. **Não protege** tokens já emitidos com novo segredo

**Rollback Seguro Recomendado:**
```bash
# 1. Gerar TERCEIRO segredo (independente dos dois anteriores)
NEW_JWT_SECRET_ROLLBACK=$(openssl rand -hex 32)

# 2. Atualizar ambiente de produção com o terceiro segredo
# (GitHub Secrets / plataforma de deploy)

# 3. Deploy imediato
git push brewcraft main

# 4. Invalida TODOS os tokens (antigos + novos)
# Usuários refazem login
```

---

### 2.8 Operações Git vs Deploy

| Operação | Requer Git Push | Requer Deploy/API Restart | Afeta Histórico Git |
|----------|-----------------|---------------------------|---------------------|
| Atualizar `JWT_SECRET` no GitHub Secrets | ❌ | ✅ (API restart) | ❌ |
| Atualizar `JWT_SECRET` na plataforma de deploy (Render/Fly/Railway) | ❌ | ✅ (auto-restart) | ❌ |
| Limpar histórico Git (`api/.env`) | ✅ (force push) | ❌ | ✅ (reescreve histórico) |
| Atualizar `api/.env.example` | ✅ (commit normal) | ❌ | ✅ |
| Atualizar `.gitignore` | ✅ (commit normal) | ❌ | ✅ |

**Conclusão:** Rotação do segredo **não requer Git push** — apenas atualização de variável de ambiente no ambiente de execução da API. Limpeza do histórico **requer force push**.

---

## 3. DESCOBERTAS CRÍTICAS

| # | Descoberta | Severidade | Impacto no Plano P0 |
|---|------------|------------|---------------------|
| **1** | API **não tem deploy configurado** no repositório | **Crítica** | Rotação no GitHub Secrets **não afeta API em produção** |
| **2** | `JWT_SECRET` no GitHub Secrets **não é consumido** por nenhum workflow | **Alta** | Atualizar segredo no GitHub **não rota a API** |
| **3** | Não há fallback hardcoded — API **crasha se `JWT_SECRET` ausente** | Média | Rotação exige update atômico de env var + restart |
| **4** | Nenhum serviço externo usa `JWT_SECRET` | Baixa | Rotação isola impacto à API |
| **4** | `token_version` é redundante para rotação | Informativo | Simplifica implementação |
| **5** | Rollback proposto restaura segredo comprometido | **Crítica** | Requer terceiro segredo independente |
| **5** | API usa storage em memória — sem persistência | Média | Tokens não persistem entre restarts |

---

## 4. SEQUÊNCIA DE ROTAÇÃO SEGURA E EXECUTÁVEL

### Pré-requisitos (Verificar Antes de Iniciar)

- [ ] Confirmar **onde a API roda em produção** (Render, Railway, Fly.io, VPS, etc.)
- [ ] Confirmar **como a API obtém `JWT_SECRET`** nessa plataforma (env var, secret manager, etc.)
- [ ] Confirmar **acesso administrativo** à plataforma de deploy
- [ ] Instalar `gitleaks` localmente: `brew install gitleaks` ou baixar binário

---

### PASSO 1: Gerar Novo Segredo (Local, Offline)

```bash
# Gerar localmente — NÃO exibir, NÃO logar
openssl rand -hex 32
# Salvar em gerenciador de senhas seguro (1Password, Bitwarden, etc.)
```

---

### PASSO 2: Atualizar Segredo no Ambiente de Produção

**Cenário A: API em Render/Railway/Fly/Heroku/VPS**
```bash
# Via CLI da plataforma (exemplo Render):
render env set JWT_SECRET="<novo_segredo>" --service-api
# ou via Dashboard > Environment Variables
```

**Cenário B: API em VPS/Docker Compose**
```bash
# Atualizar .env no servidor
echo "JWT_SECRET=<novo_segredo>" > /path/to/api/.env
docker compose restart api
```

**Cenário C: API em GitHub Codespaces (improvável)**
```bash
# GitHub Codespaces Secrets
gh secret set JWT_SECRET --repo owner/repo --body "<novo_segredo>"
```

**Validação Imediata:**
```bash
# Health check
curl https://api.brewcraft.app/health
# Login teste
curl -X POST https://api.brewcraft.app/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"test@test.com","password":"senha"}'
# Deve retornar 200 + token válido
```

---

### PASSO 2.5: Validar Invalidação de Tokens Antigos

```bash
# Token antigo (gerado com segredo antigo)
curl -H "Authorization: Bearer <token_antigo>" https://api.brewcraft.app/api/health
# Esperado: 401 Unauthorized

# Token novo (gerado após rotação)
curl -H "Authorization: Bearer <token_novo>" https://api.brewcraft.app/api/health
# Esperado: 200 OK
```

---

### PASSO 3.5: Limpeza Local (Opcional, Segura)

```bash
# Remover api/.env do tracking local (não afeta remoto)
git rm --cached api/.env
echo "api/.env" >> .gitignore
git add .gitignore
git commit -m "chore: ignore api/.env"
```

---

### PASSO 3.5: Limpeza do Histórico Git (BFG) — APÓS Confirmação de Produção

> **⚠️ Somente após confirmar que a API em produção funciona com novo segredo.**

```bash
# 1. Clone mirror (separado do workspace)
cd /tmp
git clone --mirror https://github.com/BrewCraft/brewcraft.github.io.git brewcraft.git
cd brewcraft.git

# 2. Baixar BFG
wget -O bfg.jar https://repo1.maven.org/maven2/com/madgag/bfg/1.14.0/bfg-1.14.0.jar

# 3. Remover api/.env de TODO o histórico
java -jar bfg.jar --delete-files api/.env

# 4. Limpar refs órfãos
git reflog expire --expire=now --all
git gc --prune=now --aggressive

# 5. Verificar
git ls-files | grep api/.env  # deve retornar vazio
git log --all --full-history --oneline -- api/.env  # deve retornar vazio
gitleaks detect --source . --verbose --no-banner  # 0 findings
```

---

### PASSO 4: Force Push Coordenado (APÓS Autorização Explícita)

```bash
# Push para primário (GitHub Pages repo)
git push --force brewcraft main

# Push para espelho
git push --force origin main

# Verificar sincronismo
git ls-remote brewcraft main
git ls-remote origin main
# Ambos devem mostrar mesmo SHA
```

---

### PASSO 5: Pós-Limpeza

```bash
# No workspace local
cat > api/.env.example << 'EOF'
PORT=3000
JWT_SECRET=your_256bit_secret_here_min_32_chars
JWT_EXPIRES_IN=7d
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100
WEBHOOK_MAX_RETRIES=5
WEBHOOK_BASE_DELAY_MS=1000
WEBHOOK_MAX_DELAY_MS=300000
DATABASE_URL=
LOG_LEVEL=info
EOF

echo "api/.env" >> .gitignore
echo "*.env" >> .gitignore
echo "!.env.example" >> .gitignore

git add .gitignore api/.env.example
git commit -m "chore: remove api/.env from tracking, add example template"
git push brewcraft main
git push origin main
```

---

## 5. CRITÉRIOS DE VALIDAÇÃO (DoD)

| Critério | Comando | Esperado |
|----------|---------|----------|
| API em produção com novo segredo | `curl /health` | `200 OK` |
| Login funciona | `curl -X POST /api/auth/login` | `200 + token` |
| Tokens antigos rejeitados | `curl -H "Auth: Bearer <old>" /api/health` | `401 Unauthorized` |
| Segredo removido do tracking | `git ls-files | grep api/.env` | Vazio |
| Segredo removido do histórico | `git log --all --full-history -- api/.env` | Vazio |
| Gitleaks limpo | `gitleaks detect --source .` | 0 findings |
| Remotes sincronizados | `git ls-remote brewcraft main` == `git ls-remote origin main` | SHA idênticos |
| `api/.env.example` existe | `cat api/.env.example` | Template com placeholder |

---

## 6. RISCOS RESIDUAIS E MITIGAÇÕES

| Risco | Probabilidade | Mitigação |
|-------|---------------|-----------|
| API não reinicia após update de env var | Baixa | Verificar logs; health check automático |
| Platform não propaga env var instantaneamente | Baixa | Verificar logs de deploy; aguardar health check |
| Force push rejeitado (branch protection) | Média | Desabilitar temporariamente no GitHub Settings |
| Clones existentes quebram | Certa | Comunicar equipe; documentar re-clone |
| Segredo vazado em logs de CI/CD | Baixa | Verificar logs; `gitleaks` no CI |

---

## 6. COMANDOS DE EMERGÊNCIA

```bash
# Rollback SEGURO (terceiro segredo)
openssl rand -hex 32  # gerar terceiro segredo
# Atualizar na plataforma de deploy
# Deploy imediato

# Rollback de force push (se necessário)
git push brewcraft +<SHA_ANTES_BFG>:main --force
git push origin +<SHA_ANTES_BFG>:main --force

# Verificar segredo no histórico (sem expor)
git log --all --full-history --source --all -S "65809aeafdc8185f443dfd0da8d525374880999522a17835ee5d99ec3c846ef8" --oneline

# Verificar branches/tags afetadas
git branch -a --contains 1974f8e
git tag --contains 1974f8e
```

---

## 7. CONCLUSÃO E RECOMENDAÇÃO

**O plano P0 original assume que a API é deployada via GitHub Actions usando `JWT_SECRET` do GitHub Secrets. Isso é INCORRETO.**

**Ação Imediata Requerida:**
1. **Descobrir onde a API roda em produção** (Render? Railway? Fly.io? VPS? Não deployado?)
2. **Atualizar `JWT_SECRET` nessa plataforma** — não no GitHub Secrets
2. **Validar API funcionando com novo segredo**
2. **Só então** limpar histórico Git com BFG + force push

**Não execute a Fase 2 (rotação) nem Fase 4 (limpeza Git) até confirmar o ambiente de produção da API.**

---

## Apêndice: Comandos Úteis

```bash
# Verificar segredos no histórico
gitleaks detect --source . --verbose --redact

# Remover arquivo do histórico (BFG)
java -jar bfg.jar --delete-files api/.env
git reflog expire --expire=now --all && git gc --prune=now --aggressive

# Verificar segredos no deploy
gh secret list --repo BrewCraft/brewcraft.github.io

# Audit de dependências
npm audit --omit=dev --json | jq '.vulnerabilities | length'

# Testes de segurança
npm run test:security  # (script a criar)

# Build standalone para validar CSP
npm run build:standalone
```

---

*Fim do relatório `SECURITY_P0_JWT_ROTATION_REVIEW.md`*  
*Próximo passo: Aguardar autorização para iniciar implementação P0 após confirmação do ambiente de produção da API.*
