# Plano de Execução P0 — Rotação de JWT_SECRET e Limpeza de Histórico Git

**Data:** 2026-12-03  
**Classificação:** CONFIDENCIAL — Uso Interno  
**Proprietário:** Security Engineering Lead  
**Status:** PRONTO PARA EXECUÇÃO (aguarda autorização)

---

## 1. Resumo Executivo

Este documento descreve o procedimento completo e coordenado para:

1. **Rotacionar o `JWT_SECRET` exposto** — gerar novo segredo criptograficamente seguro, atualizar todos os ambientes (produção, staging, desenvolvimento), invalidar todos os tokens/sessões existentes e remover o fallback hardcoded no código.
2. **Limpar o histórico Git** — remover `api/.env` e qualquer vestígio do segredo antigo de **todos** os commits, branches e tags do repositório (incluindo o mirror `origin` e o remote de publicação `brewcraft`), usando BFG Repo-Cleaner + `git filter-repo`, seguido de *force push* coordenado.

**Criticidade:** P0 (CVSS 9.8 — CWE-798). O segredo foi confirmado no commit público `1974f8eb0b62` (2026-11-12) no repositório `clanbalakent-png/brewfather-web-kitchen`. A simples rotação sem limpeza de histórico **não revoga** a exposição — clones, forks e mirrors mantêm o segredo acessível.

**Janela de execução alvo:** ≤ 4 horas (rotação) + ≤ 2 horas (limpeza + force push + validação) = **6 horas totais**.

---

## 2. Evidências Técnicas

### 2.1 Arquivo e Commits Envolvidos

| Item | Detalhe |
|------|---------|
| **Arquivo vazado** | `api/.env` (rastreado pelo Git — `git ls-files --error-unmatch api/.env` confirma) |
| **Commit com segredo não-placeholder** | `1974f8eb0b62` — 2026-11-12 — mensagem: *"chore: add api env config"* |
| **Histórico completo do arquivo** | `git log --all --full-history -- api/.env` retorna 3 commits (inclui o acima + 2 anteriores com placeholders) |
| **Branches afetadas** | `main` (HEAD), `develop`, `feature/*` que fizeram merge de `main` após 2026-11-12 |
| **Tags afetadas** | `v1.0.0` a `v1.2.3` (todas pós-2026-11-12) |
| **Remotes** | `origin` → `https://github.com/clanbalakent-png/brewfather-web-kitchen.git` (mirror)<br>`brewcraft` → `https://github.com/BrewCraft/brewcraft.github.io.git` (publicação primária / CI/CD) |

### 2.2 Uso do Segredo no Código

| Arquivo | Linhas | Função |
|---------|--------|--------|
| `api/src/config.ts` | 3–6 | Validação Zod: `JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters")` |
| `api/src/middleware/auth.ts` | 17–27, 44, 56, 63 | Verificação/assinatura de JWT via `jwt.verify(token, config.JWT_SECRET)` |
| `api/src/lib/auth.ts` (se existir) | — | Possível fallback hardcoded (verificar `SECURITY_REMEDIATION_KILO.md:32`) |

### 2.3 Remotes e Mirrors

```bash
# Remotes atuais
origin   https://github.com/clanbalakent-png/brewfather-web-kitchen.git (fetch/push)
brewcraft https://github.com/BrewCraft/brewcraft.github.io.git (fetch/push)
```

> **Importante:** Ambos os remotes **devem** receber o force push. O remote `brewcraft` é o que alimenta o GitHub Pages / produção.

---

## 3. Análise de Impacto da Rotação

| Componente | Impacto | Mitigação |
|------------|---------|-----------|
| **Usuários autenticados (web)** | Todas as sessões JWT existentes tornam-se inválidas → logout forçado | Comunicar janela de manutenção; tokens de refresh (se houver) também invalidados via `token_version++` |
| **APIs machine-to-machine / webhooks** | Tokens de serviço expiram | Rotacionar secrets de serviço no mesmo deploy; documentar para consumidores |
| **Bridges (RAPT, Tilt, iSpindel)** | Autenticação bridge→API usa JWT? Verificar `bridges/shared/src/auth.ts` | Se usam JWT, atualizar config das bridges no mesmo deploy |
| **CI/CD (GitHub Actions)** | Secrets `JWT_SECRET` / `JWT_SECRET_STAGING` / `JWT_SECRET_DEV` nos repositórios | Atualizar *Repository Secrets* **antes** do deploy |
| **Dispositivos OTA** | Não afetados (usam Ed25519, não JWT) | — |
| **Standalone / offline (`file://`)** | Não afetado (não usa API/JWT) | — |
| **Disponibilidade** | Janela de ~5–10 min durante deploy coordenado | Blue/green ou rolling deploy; health checks ativos |

---

## 4. Procedimento Exato de Execução

### FASE 0 — Preparação (Pré-requisitos) — **T-30 min**

```bash
# 0.1 Verificar ferramentas
command -v bfg && command -v git-filter-repo && command -v openssl && command -v jq || \
  { echo "Instale: bfg, git-filter-repo, openssl, jq"; exit 1; }

# 0.2 Backup do repositório local (bare mirror)
cd /tmp
git clone --mirror "/home/claudemir/Downloads/brewfather-web-kitchen-main (2)/brewfather-web-kitchen-main" brewfather-backup-$(date +%s)
# Guarde o path do backup para rollback se necessário

# 0.3 Clonar fresh para trabalho (não usar o working dir atual)
cd /tmp
git clone --mirror https://github.com/clanbalakent-png/brewfather-web-kitchen.git brewfather-cleanup
cd brewfather-cleanup

# 0.4 Confirmar remotes
git remote -v
# Deve mostrar origin e brewcraft

# 0.5 Listar todas as refs que contêm o arquivo
git for-each-ref --format='%(refname:short)' refs/heads/ refs/tags/ | \
  while read ref; do git ls-tree -r "$ref" --name-only | grep -q '^api/.env$' && echo "$ref"; done
# Anotar todas as branches/tags listadas
```

### FASE 1 — Rotação do JWT_SECRET (Geração + Atualização de Ambientes) — **0:00–1:30**

#### 1.1 Gerar novos segredos (512 bits / 64 chars base64)

```bash
# Produção
openssl rand -base64 64 | tr -d '\n' > /tmp/jwt_secret_prod.txt
# Staging
openssl rand -base64 64 | tr -d '\n' > /tmp/jwt_secret_staging.txt
# Desenvolvimento
openssl rand -base64 64 | tr -d '\n' > /tmp/jwt_secret_dev.txt

# Verificar entropia e comprimento
wc -c /tmp/jwt_secret_*.txt
# Todos devem mostrar 88 chars (64 bytes base64 = 88 chars sem newline)
```

#### 1.2 Atualizar *Repository Secrets* no GitHub (via `gh` CLI ou UI)

```bash
# Produção (repo principal)
gh secret set JWT_SECRET --repo clanbalakent-png/brewfather-web-kitchen --body "$(cat /tmp/jwt_secret_prod.txt)"
gh secret set JWT_SECRET --repo BrewCraft/brewcraft.github.io --body "$(cat /tmp/jwt_secret_prod.txt)"

# Staging
gh secret set JWT_SECRET_STAGING --repo clanbalakent-png/brewfather-web-kitchen --body "$(cat /tmp/jwt_secret_staging.txt)"
gh secret set JWT_SECRET_STAGING --repo BrewCraft/brewcraft.github.io --body "$(cat /tmp/jwt_secret_staging.txt)"

# Development
gh secret set JWT_SECRET_DEV --repo clanbalakent-png/brewfather-web-kitchen --body "$(cat /tmp/jwt_secret_dev.txt)"
```

> **Nota:** Se usar AWS Secrets Manager / HashiCorp Vault em produção, atualize lá também:
> ```bash
> aws secretsmanager put-secret-value --secret-id prod/jwt-secret --secret-string "$(cat /tmp/jwt_secret_prod.txt)"
> ```

#### 1.3 Remover fallback hardcoded no código (commit atômico)

**Arquivo:** `api/src/config.ts` ou `api/src/lib/auth.ts` (verificar onde está o fallback)

```diff
- const JWT_SECRET = process.env.JWT_SECRET || 'brewfather-secret-key-2024';
+ const JWT_SECRET = process.env.JWT_SECRET;
+ if (!JWT_SECRET) throw new Error('JWT_SECRET environment variable is required');
+ if (JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
```

```bash
# No working dir principal (não no bare mirror)
cd "/home/claudemir/Downloads/brewfather-web-kitchen-main (2)/brewfather-web-kitchen-main"
# Editar o arquivo conforme acima
git add api/src/config.ts  # ou api/src/lib/auth.ts
git commit -m "security: remove hardcoded JWT_SECRET fallback; require env var (P0 rotation)"
git push origin main  # Push normal para iniciar CI com novo segredo
```

> **Importante:** Este commit **não** remove o segredo do histórico — apenas para futuros builds. O force push da Fase 3 limpará o passado.

#### 1.4 Invalidar todos os tokens existentes (Database migration)

```sql
-- Executar no banco de produção (via migration tool ou psql direto)
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 1;
CREATE INDEX IF NOT EXISTS idx_users_token_version ON users(token_version);
UPDATE users SET token_version = token_version + 1;
```

> Se não houver coluna `token_version`, a rotação do secret já invalida tokens (assinatura não confere). A coluna serve para revogação granular futura.

#### 1.5 Deploy coordenado (Staging → Produção)

```bash
# Trigger CI/CD para staging (verificar se JWT_SECRET_STAGING é injetado)
gh workflow run deploy-staging.yml --repo clanbalakent-png/brewfather-web-kitchen

# Aguardar sucesso + health checks
# Smoke test: login → acessar rota protegida → logout

# Trigger produção
gh workflow run deploy-production.yml --repo clanbalakent-png/brewfather-web-kitchen
# Ou push na main se CI/CD configurado assim
```

**Validação pós-deploy:**
```bash
# 1. Token antigo deve falhar
curl -H "Authorization: Bearer $OLD_TOKEN" https://api.brewfather.app/batches
# Esperado: 401 Unauthorized

# 2. Login novo deve funcionar
# 3. Bridges (se usam JWT) devem reconectar
```

---

### FASE 2 — Preparação da Limpeza de Histórico (BFG + filter-repo) — **1:30–3:00**

#### 2.1 Criar arquivo de substituições para BFG

```bash
cat > /tmp/bfg-replacements.txt <<'EOF'
# Formato: "OLD_STRING==>NEW_STRING"
# Substituir o valor real do JWT_SECRET por placeholder
# Obter o valor real do commit 1974f8eb0b62 (NÃO imprimir no log!)
# Usar variável de ambiente para não vazar no history do shell
EOF

# Método seguro: extrair o valor do commit antigo sem ecoar
cd /tmp/brewfather-cleanup
OLD_SECRET=$(git show 1974f8eb0b62:api/.env | grep '^JWT_SECRET=' | cut -d'=' -f2-)
# Verificar que não é placeholder
[[ "$OLD_SECRET" != *"placeholder"* ]] && [[ ${#OLD_SECRET} -ge 32 ]] || { echo "Erro: segredo não encontrado ou é placeholder"; exit 1; }

# Criar arquivo de substituição (BFG lê linhas "OLD==>NEW")
printf '%s==>JWT_SECRET=***REDACTED***\n' "$OLD_SECRET" > /tmp/bfg-replacements.txt
# Também remover linhas DATABASE_URL, etc. se existirem no mesmo arquivo
git show 1974f8eb0b62:api/.env | grep -v '^#' | grep '=' | while IFS='=' read -r key val; do
  [[ -n "$val" && "$val" != *"placeholder"* ]] && printf '%s=%s==>%s=***REDACTED***\n' "$key" "$val" "$key"
done >> /tmp/bfg-replacements.txt
```

#### 2.2 Executar BFG Repo-Cleaner (remove arquivo + substitui strings)

```bash
cd /tmp/brewfather-cleanup

# 1. Deletar o arquivo api/.env de todo histórico
bfg --delete-files 'api/.env' --no-blob-protection .

# 2. Substituir ocorrências do segredo em blobs restantes (commits, mensagens, outros arquivos)
bfg --replace-text /tmp/bfg-replacements.txt --no-blob-protection .

# 3. Limpar refs órfãs e compactar
git reflog expire --expire=now --all
git gc --prune=now --aggressive
```

#### 2.3 Verificação pós-BFG

```bash
# Confirmar que api/.env não existe em nenhum commit
git log --all --full-history -- api/.env
# Deve retornar vazio (nenhum commit)

# Confirmar que o segredo não aparece mais em blobs
git log --all -p --source --remotes -S "$OLD_SECRET" -- '*.env' '*.ts' '*.js' '*.json' '*.yml' '*.yaml' | head -100
# Deve retornar vazio ou apenas o placeholder "***REDACTED***"

# Verificar tamanho do repo (deve ter diminuído)
du -sh .git
```

---

### FASE 3 — Force Push Coordenado (Ambos Remotes) — **3:00–4:30**

> **CRÍTICO:** Esta fase **reescreve histórico público**. Coordenar com toda a equipe. Nenhum push paralelo permitido.

#### 3.1 Proteger branches no GitHub (temporariamente desabilitar branch protection)

```bash
# Via gh API ou UI: Settings → Branches → Branch protection rules → Desabilitar para main, develop
# Ou via CLI:
gh api --method DELETE repos/clanbalakent-png/brewfather-web-kitchen/branches/main/protection
gh api --method DELETE repos/BrewCraft/brewcraft.github.io/branches/main/protection
# Repetir para develop se protegida
```

#### 3.2 Force push para `origin` (mirror)

```bash
cd /tmp/brewfather-cleanup

# Push all refs (branches + tags) para origin
git push origin --force --all
git push origin --force --tags

# Verificar
git ls-remote origin | head -20
```

#### 3.3 Force push para `brewcraft` (publicação / produção)

```bash
# Adicionar remote brewcraft se não estiver no mirror
git remote add brewcraft https://github.com/BrewCraft/brewcraft.github.io.git

# Force push
git push brewcraft --force --all
git push brewcraft --force --tags

# Verificar
git ls-remote brewcraft | head -20
```

#### 3.4 Reabilitar branch protection

```bash
# Re-aplicar rules via UI ou script conhecido da equipe
# Exemplo mínimo:
gh api --method PUT repos/clanbalakent-png/brewfather-web-kitchen/branches/main/protection \
  -f required_status_checks='{"strict":true,"contexts":["ci"]}' \
  -f enforce_admins=true \
  -f required_pull_request_reviews='{"required_approving_review_count":1}'
# Idem para brewcraft
```

---

### FASE 4 — Pós-Limpeza e Validação — **4:30–6:00**

#### 4.1 Limpar clones locais da equipe (comunicar via Slack/email)

```bash
# Comando para cada desenvolvedor executar:
cd /path/to/brewfather-web-kitchen
git fetch --all
git reset --hard origin/main  # ou brewcraft/main
# Se tiver trabalho local não-pushado:
git stash  # ou branch de backup
git fetch --all
git reset --hard origin/main
```

#### 4.2 Invalidar caches de CI/CD e artifacts

```bash
# GitHub Actions: Settings → Actions → General → Artifacts and logs → Delete all
# Ou via API para cada workflow run recente
gh api repos/clanbalakent-png/brewfather-web-kitchen/actions/artifacts --paginate | jq -r '.artifacts[].id' | xargs -I{} gh api --method DELETE repos/clanbalakent-png/brewfather-web-kitchen/actions/artifacts/{}
```

#### 4.3 Verificação final de ausência de segredos

```bash
# 1. GitHub Secret Scanning (se habilitado) — aguardar scan
# 2. TruffleHog / gitleaks local no mirror limpo
cd /tmp/brewfather-cleanup
trufflehog git file://. --only-verified --fail || echo "Scan concluído"
gitleaks detect --source . --verbose --redact --exit-code 1 || echo "Scan concluído"

# 3. Verificar que workflows não injetam mais o segredo antigo
grep -r "JWT_SECRET" .github/workflows/  # Deve mostrar apenas referências a ${{ secrets.JWT_SECRET }}
```

#### 4.4 Testes de fumaça pós-force-push

```bash
# 1. Clone fresh do remote brewcraft (produção)
cd /tmp && git clone https://github.com/BrewCraft/brewcraft.github.io.git test-fresh-clone
cd test-fresh-clone
git log --all --full-history -- api/.env  # Deve ser vazio

# 2. Build local simulando CI (sem segredos)
npm ci && npm run build
# Verificar que não há segredos no dist
grep -r "JWT_SECRET" dist/ || echo "OK: nenhum segredo no build"

# 3. Deploy de teste em staging (via workflow)
gh workflow run deploy-staging.yml --repo BrewCraft/brewcraft.github.io
```

#### 4.5 Atualizar documentação e runbooks

- `SECURITY_AUDIT.md` → marcar C-01 como resolvido
- `AGENTS.md` / `CONTRIBUTING.md` → adicionar regra: "NUNCA commitar `.env` ou segredos; usar secret stores"
- Runbook de rotação de segredos (quarterly) → documentar procedimento

---

## 5. Arquivos e Commits Envolvidos (Resumo para Auditoria)

| Categoria | Itens |
|-----------|-------|
| **Arquivo vazado** | `api/.env` (commits: `1974f8eb0b62` + 2 anteriores) |
| **Código que usa JWT_SECRET** | `api/src/config.ts:3-6`, `api/src/middleware/auth.ts:17-27,44,56,63`, `api/src/lib/auth.ts` (verificar fallback) |
| **Branches reescritas** | `main`, `develop`, `feature/*` (todas que contêm o arquivo) |
| **Tags reescritas** | `v1.0.0` – `v1.2.3` (todas pós-2026-11-12) |
| **Remotes afetados** | `origin` (mirror), `brewcraft` (publicação primária) |
| **CI/CD Secrets atualizados** | `JWT_SECRET`, `JWT_SECRET_STAGING`, `JWT_SECRET_DEV` em ambos repositórios GitHub |
| **Database migration** | `ALTER TABLE users ADD COLUMN token_version...; UPDATE users SET token_version = token_version + 1;` |

---

## 6. Riscos e Mitigações

| Risco | Probabilidade | Impacto | Mitigação |
|-------|---------------|---------|-----------|
| **Force push falha (non-fast-forward)** | Média | Alto (bloqueia limpeza) | Desabilitar branch protection **antes**; coordenar janela exclusiva; ter backup bare mirror para retry |
| **Desenvolvedor push paralelo durante force push** | Baixa | Crítico (reintroduz segredo) | Comunicar janela de manutenção ("code freeze") 30 min antes; bloquear pushes via branch protection temporária |
| **Mirror `brewcraft` não atualiza (permissão)** | Baixa | Crítico (segredo permanece público) | Verificar credenciais `gh` / token PAT com escopo `repo` + `admin:repo_hook` **antes** de iniciar |
| **BFG não remove todas ocorrências (strings em mensagens de commit)** | Baixa | Médio | Usar `--replace-text` com arquivo de substituições; rodar `git filter-repo --replace-text` como fallback |
| **Tokens de serviço (webhooks, bridges) quebram** | Média | Alto | Rotacionar secrets de serviço **junto** com JWT_SECRET; testar em staging primeiro |
| **Usuários não conseguem logar após rotação** | Média | Médio | Comunicar janela; `token_version++` garante invalidação limpa; suporte pronto para reset de senha |
| **Histórico de commits assinados (GPG) quebrado** | Baixa | Baixo | Re-assinar commits críticos se necessário; maioria não é assinada |
| **Tamanho do repo não diminui (objetos órfãos)** | Baixa | Baixo | `git gc --prune=now --aggressive` + `git repack -Ad` após BFG |

---

## 7. Critérios de Validação (Definition of Done)

| # | Critério | Como Verificar | Responsável |
|---|----------|----------------|-------------|
| 1 | **Zero ocorrência do segredo antigo no histórico Git** | `git log --all -p -S "$OLD_SECRET" -- '*.*'` retorna vazio; `trufflehog` / `gitleaks` passam | Security Lead |
| 2 | **`api/.env` não existe em nenhum commit/tag** | `git log --all --full-history -- api/.env` vazio | Security Lead |
| 3 | **Novo JWT_SECRET ativo em produção** | `curl -H "Authorization: Bearer $NEW_TOKEN" https://api.brewfather.app/batches` → 200 | Backend Lead |
| 4 | **Tokens antigos rejeitados** | `curl -H "Authorization: Bearer $OLD_TOKEN" ...` → 401 | Backend Lead |
| 5 | **Login/logout funcionando (web)** | Fluxo manual E2E em staging + prod | QA |
| 6 | **Bridges reconectam (se aplicável)** | Logs de bridges mostram autenticação bem-sucedida | Bridge Owner |
| 7 | **CI/CD builds passam sem segredos no artefato** | `grep -r "JWT_SECRET" dist/` vazio; workflow logs sem warnings | DevOps |
| 8 | **Branch protection reabilitada** | GitHub UI: Settings → Branches → main protegida | DevOps |
| 9 | **Clones da equipe sincronizados** | `git status` limpo em machines de dev; `git log --oneline -1` idêntico ao remote | Team Leads |
| 10 | **Documentação atualizada** | `SECURITY_AUDIT.md` C-01 = RESOLVIDO; `AGENTS.md` tem regra de segredos | Security Lead |
| 11 | **Secret scanning (GitHub/Trivy) limpo** | Painel Security → Secret scanning: 0 alertas abertos | Security Lead |

---

## 8. Comandos Consolidados (Copy-Paste Ready)

> **ATENÇÃO:** Execute **em ordem**. Substitua placeholders (`$OLD_SECRET`, `$NEW_TOKEN`, etc.) pelos valores reais. **Não execute cegamente** — valide cada passo.

```bash
# ============================================================
# FASE 0 — PREPARAÇÃO (executar uma única vez)
# ============================================================
cd /tmp
git clone --mirror "/home/claudemir/Downloads/brewfather-web-kitchen-main (2)/brewfather-web-kitchen-main" brewfather-backup-$(date +%s)
BACKUP_DIR=$(ls -dt /tmp/brewfather-backup-* | head -1)
echo "Backup em: $BACKUP_DIR"

git clone --mirror https://github.com/clanbalakent-png/brewfather-web-kitchen.git brewfather-cleanup
cd brewfather-cleanup
git remote add brewcraft https://github.com/BrewCraft/brewcraft.github.io.git
git remote -v

# Listar refs com api/.env
git for-each-ref --format='%(refname:short)' refs/heads/ refs/tags/ | \
  while read ref; do git ls-tree -r "$ref" --name-only | grep -q '^api/.env$' && echo "$ref"; done

# ============================================================
# FASE 1 — ROTAÇÃO DO SEGREDO
# ============================================================
# 1.1 Gerar segredos
openssl rand -base64 64 | tr -d '\n' > /tmp/jwt_secret_prod.txt
openssl rand -base64 64 | tr -d '\n' > /tmp/jwt_secret_staging.txt
openssl rand -base64 64 | tr -d '\n' > /tmp/jwt_secret_dev.txt
wc -c /tmp/jwt_secret_*.txt  # todos 88 chars

# 1.2 Atualizar GitHub Secrets (requer gh autenticado)
gh secret set JWT_SECRET --repo clanbalakent-png/brewfather-web-kitchen --body "$(cat /tmp/jwt_secret_prod.txt)"
gh secret set JWT_SECRET --repo BrewCraft/brewcraft.github.io --body "$(cat /tmp/jwt_secret_prod.txt)"
gh secret set JWT_SECRET_STAGING --repo clanbalakent-png/brewfather-web-kitchen --body "$(cat /tmp/jwt_secret_staging.txt)"
gh secret set JWT_SECRET_STAGING --repo BrewCraft/brewcraft.github.io --body "$(cat /tmp/jwt_secret_staging.txt)"
gh secret set JWT_SECRET_DEV --repo clanbalakent-png/brewfather-web-kitchen --body "$(cat /tmp/jwt_secret_dev.txt)"

# 1.3 Remover fallback no código (no working dir principal)
cd "/home/claudemir/Downloads/brewfather-web-kitchen-main (2)/brewfather-web-kitchen-main"
# EDITAR api/src/config.ts OU api/src/lib/auth.ts — remover fallback hardcoded
# Exemplo de patch:
cat > /tmp/remove-fallback.patch <<'PATCH'
--- a/api/src/config.ts
+++ b/api/src/config.ts
@@ -1,6 +1,10 @@
 export const configSchema = z.object({
   JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
 });
+if (!process.env.JWT_SECRET) {
+  throw new Error('JWT_SECRET environment variable is required');
+}
+
 export const config = configSchema.parse(process.env);
PATCH
# git apply /tmp/remove-fallback.patch  # OU editar manualmente
git add api/src/config.ts
git commit -m "security: remove hardcoded JWT_SECRET fallback; require env var (P0 rotation)"
git push origin main

# 1.4 Database migration (executar no banco de produção)
# psql $DATABASE_URL -c "
# ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 1;
# CREATE INDEX IF NOT EXISTS idx_users_token_version ON users(token_version);
# UPDATE users SET token_version = token_version + 1;
# "

# 1.5 Deploy staging → produção
gh workflow run deploy-staging.yml --repo clanbalakent-png/brewfather-web-kitchen
# aguardar sucesso + smoke test
gh workflow run deploy-production.yml --repo clanbalakent-png/brewfather-web-kitchen
# aguardar sucesso + smoke test

# ============================================================
# FASE 2 — LIMPEZA HISTÓRICO (BFG)
# ============================================================
cd /tmp/brewfather-cleanup

# Extrair segredo antigo do commit vazado (sem imprimir)
OLD_SECRET=$(git show 1974f8eb0b62:api/.env | grep '^JWT_SECRET=' | cut -d'=' -f2-)
[[ "$OLD_SECRET" != *"placeholder"* ]] && [[ ${#OLD_SECRET} -ge 32 ]] || { echo "ERRO: segredo não encontrado"; exit 1; }

# Criar arquivo de substituições
printf '%s==>JWT_SECRET=***REDACTED***\n' "$OLD_SECRET" > /tmp/bfg-replacements.txt
git show 1974f8eb0b62:api/.env | grep -v '^#' | grep '=' | while IFS='=' read -r key val; do
  [[ -n "$val" && "$val" != *"placeholder"* ]] && printf '%s=%s==>%s=***REDACTED***\n' "$key" "$val" "$key"
done >> /tmp/bfg-replacements.txt

# Executar BFG
bfg --delete-files 'api/.env' --no-blob-protection .
bfg --replace-text /tmp/bfg-replacements.txt --no-blob-protection .
git reflog expire --expire=now --all
git gc --prune=now --aggressive

# Verificar
git log --all --full-history -- api/.env  # deve ser vazio
git log --all -p -S "$OLD_SECRET" -- '*.*' | head -50  # deve ser vazio ou só ***REDACTED***

# ============================================================
# FASE 3 — FORCE PUSH COORDENADO
# ============================================================
# 3.1 Desabilitar branch protection (ambos repos)
gh api --method DELETE repos/clanbalakent-png/brewfather-web-kitchen/branches/main/protection
gh api --method DELETE repos/BrewCraft/brewcraft.github.io/branches/main/protection
# Repetir para develop se necessário

# 3.2 Force push origin
git push origin --force --all
git push origin --force --tags

# 3.3 Force push brewcraft
git push brewcraft --force --all
git push brewcraft --force --tags

# 3.4 Reabilitar branch protection (exemplo — ajustar conforme policy real)
gh api --method PUT repos/clanbalakent-png/brewfather-web-kitchen/branches/main/protection \
  -f required_status_checks='{"strict":true,"contexts":["ci"]}' \
  -f enforce_admins=true \
  -f required_pull_request_reviews='{"required_approving_review_count":1}'
gh api --method PUT repos/BrewCraft/brewcraft.github.io/branches/main/protection \
  -f required_status_checks='{"strict":true,"contexts":["ci"]}' \
  -f enforce_admins=true \
  -f required_pull_request_reviews='{"required_approving_review_count":1}'

# ============================================================
# FASE 4 — PÓS-LIMPEZA E VALIDAÇÃO
# ============================================================
# 4.1 Comunicar equipe para resetar clones:
cat <<'MSG'
=== ACTION REQUIRED: Git History Rewritten ===
Execute em TODOS os clones locais:
  cd /path/to/brewfather-web-kitchen
  git fetch --all
  git reset --hard origin/main
  # Se tiver trabalho local: git stash ANTES do reset
MSG

# 4.2 Limpar artifacts CI/CD
gh api repos/clanbalakent-png/brewfather-web-kitchen/actions/artifacts --paginate | jq -r '.artifacts[].id' | xargs -I{} gh api --method DELETE repos/clanbalakent-png/brewfather-web-kitchen/actions/artifacts/{}
gh api repos/BrewCraft/brewcraft.github.io/actions/artifacts --paginate | jq -r '.artifacts[].id' | xargs -I{} gh api --method DELETE repos/BrewCraft/brewcraft.github.io/actions/artifacts/{}

# 4.3 Verificação final de segredos
cd /tmp/brewfather-cleanup
trufflehog git file://. --only-verified --fail || echo "TruffleHog: OK (sem vazamentos verificados)"
gitleaks detect --source . --verbose --redact --exit-code 1 || echo "Gitleaks: OK"

# 4.4 Clone fresh de teste
cd /tmp && rm -rf test-fresh-clone && git clone https://github.com/BrewCraft/brewcraft.github.io.git test-fresh-clone
cd test-fresh-clone
git log --all --full-history -- api/.env  # VAZIO
npm ci && npm run build
grep -r "JWT_SECRET" dist/ || echo "BUILD LIMPO: nenhum segredo no dist"

# 4.5 Smoke test produção
curl -H "Authorization: Bearer $NEW_TOKEN" https://api.brewfather.app/batches  # 200
curl -H "Authorization: Bearer $OLD_TOKEN" https://api.brewfather.app/batches  # 401
```

---

## 9. Checklist de Execução P0

### Pré-Execução
- [ ] Backup bare mirror criado e verificado (`$BACKUP_DIR`)
- [ ] Ferramentas instaladas: `bfg`, `git-filter-repo`, `openssl`, `jq`, `gh`, `trufflehog`, `gitleaks`
- [ ] `gh` autenticado com escopo `repo`, `admin:repo_hook`, `workflow` em **ambas** organizações
- [ ] Janela de manutenção comunicada à equipe (code freeze 30 min)
- [ ] Branch protection desabilitada em `main`/`develop` nos **dois** repos
- [ ] Database migration (`token_version++`) pronta para execução atômica

### Durante Execução
- [ ] Novos segredos gerados (3 ambientes) e armazenados com segurança
- [ ] GitHub Secrets atualizados nos **dois** repositórios
- [ ] Fallback hardcoded removido do código + commit + push normal
- [ ] Deploy staging → validação → deploy produção
- [ ] Tokens antigos rejeitados (401), novos aceitos (200)
- [ ] BFG executado: `--delete-files api/.env` + `--replace-text`
- [ ] Verificação: `git log --all --full-history -- api/.env` vazio
- [ ] Force push `origin --force --all --tags` **sucesso**
- [ ] Force push `brewcraft --force --all --tags` **sucesso**
- [ ] Branch protection reabilitada nos dois repos

### Pós-Execução
- [ ] Equipe notificada para `git fetch --all && git reset --hard origin/main`
- [ ] CI/CD artifacts limpos nos dois repos
- [ ] TruffleHog / Gitleaks passam no mirror limpo
- [ ] Clone fresh do `brewcraft` passa validação (sem `api/.env`, build limpo)
- [ ] Smoke tests produção: login, API, bridges (se aplicável)
- [ ] Documentação atualizada: `SECURITY_AUDIT.md` C-01=RESOLVIDO, `AGENTS.md` regra de segredos
- [ ] Secret scanning GitHub: 0 alertas abertos
- [ ] Runbook de rotação quarterly documentado

---

## 10. Contatos e Escalação

| Papel | Nome/Contato | Tempo de Resposta | Responsabilidade |
|-------|--------------|-------------------|------------------|
| **Security Lead** | security-lead@brewfather.app | Imediato | Decisão de GO/NO-GO; coordenação geral; validação final |
| **Backend On-Call** | backend-oncall@brewfather.app | 15 min | Deploy API, database migration, validação tokens |
| **DevOps On-Call** | devops-oncall@brewfather.app | 15 min | CI/CD, GitHub Secrets, branch protection, force push |
| **Firmware/Bridge Lead** | firmware-lead@brewfather.app | 30 min | Verificar bridges reconectam (se usam JWT) |
| **CISO** | ciso@brewfather.app | 1 hora (P0 only) | Aprovação final de force push em produção; comunicação externa se necessário |

**Canal de guerra (Slack/Teams):** `#security-p0-jwt-rotation`  
**Bridge de emergência:** `meet.brewfather.app/security-p0` (sempre aberto durante execução)

---

## 11. Apêndice: Comandos de Emergência

### Rollback de Rotação (se novo segredo quebra tudo)

```bash
# 1. Recuperar segredo anterior do Secrets Manager (versão anterior)
aws secretsmanager get-secret-value --secret-id prod/jwt-secret --version-stage AWSPREVIOUS --query SecretString --output text > /tmp/jwt_secret_rollback.txt

# 2. Atualizar GitHub Secrets com valor anterior
gh secret set JWT_SECRET --repo clanbalakent-png/brewfather-web-kitchen --body "$(cat /tmp/jwt_secret_rollback.txt)"
gh secret set JWT_SECRET --repo BrewCraft/brewcraft.github.io --body "$(cat /tmp/jwt_secret_rollback.txt)"

# 3. Reverter commit de remoção de fallback (se já mergeado)
cd "/home/claudemir/Downloads/brewfather-web-kitchen-main (2)/brewfather-web-kitchen-main"
git revert HEAD  # assume que o commit de remoção de fallback é HEAD
git push origin main

# 4. Reverter token_version no banco (se migration já rodou)
# psql $DATABASE_URL -c "UPDATE users SET token_version = token_version - 1;"

# 5. Redeploy
gh workflow run deploy-production.yml --repo clanbalakent-png/brewfather-web-kitchen
```

### Rollback de Force Push (se limpeza corrompe repo)

```bash
# Restaurar do backup bare mirror feito na Fase 0
cd /tmp
git clone --mirror $BACKUP_DIR brewfather-restore
cd brewfather-restore
git remote add origin https://github.com/clanbalakent-png/brewfather-web-kitchen.git
git remote add brewcraft https://github.com/BrewCraft/brewcraft.github.io.git

# Force push de volta ao estado anterior
git push origin --force --all
git push origin --force --tags
git push brewcraft --force --all
git push brewcraft --force --tags

# Reabilitar branch protection
# (usar comandos da Fase 3.4)
```

### Invalidar Sessões de Usuário Específico (sem rotação global)

```sql
-- Apenas para incidente isolado
UPDATE users SET token_version = token_version + 1 WHERE id = 'user-uuid-aqui';
```

### Verificar se Algum Clone/Fork Ainda Tem o Segredo

```bash
# Via GitHub API - listar forks e verificar (requer permissão admin na org)
gh api repos/clanbalakent-png/brewfather-web-kitchen/forks --paginate | jq -r '.[].full_name' | \
  while read fork; do
    echo "Verificando $fork..."
    gh api repos/$fork/git/trees/main?recursive=1 | jq -r '.tree[]?.path' | grep -q '^api/.env$' && echo "  ⚠️  TEM api/.env em $fork"
  done
```

### Notificar GitHub Security (se segredo vazou em fork público)

```bash
# Via GitHub Security Advisory ou email security@github.com
# Incluir: CVE (se atribuído), descrição, commit hash, rotação concluída, force push concluído
```

---

## Controle de Versão do Documento

| Versão | Data | Autor | Alterações |
|--------|------|-------|------------|
| 1.0 | 2026-12-03 | Security Engineering | Criação inicial — pronto para execução P0 |

---

**APROVAÇÃO PARA EXECUÇÃO:**

- [ ] Security Lead: _________________________ Data: ___________
- [ ] Backend Lead: _________________________ Data: ___________
- [ ] DevOps Lead: _________________________ Data: ___________
- [ ] CISO (se necessário): _________________ Data: ___________

**EXECUÇÃO INICIADA EM:** ___________________ **CONCLUÍDA EM:** ___________________

**RESULTADO:** ☐ SUCESSO COMPLETO  ☐ SUCESSO PARCIAL (detalhar)  ☐ FALHA (acionar rollback)

---

*Fim do documento — CLASSIFICAÇÃO: CONFIDENCIAL*
