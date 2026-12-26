# Plano de Segurança da Chave Gemini — BrewCraft

**Data:** 2026-12-02  
**Objetivo:** Impedir publicação acidental de chave compartilhada, preservar BYOK (chave própria do usuário), manter funcionamento offline/standalone, não quebrar o assistente de IA, não exigir backend obrigatório para modo local.

---

## 1. Causa da Exposição

A exposição ocorre pela combinação de três fatores:

1. **Workflow CI injeta `VITE_GEMINI_API_KEY` no build** (`.github/workflows/deploy-pages.yml:34–42`). No Vite, variáveis prefixadas com `VITE_` são substituídas estaticamente em tempo de compilação e embutidas em texto claro no bundle JavaScript público (`dist/assets/*.js`).

2. **Fallback no frontend para `import.meta.env.VITE_GEMINI_API_KEY`** (`src/components/AiAssistant.tsx:452`). Se o usuário não configurar sua chave pessoal (`settings.geminiApiKey`), o assistente usa a variável de build como fallback.

3. **`vars.VITE_GEMINI_API_KEY` configurável no repositório GitHub**. Se um mantenedor preencher esse segredo nas *Repository Variables* do GitHub Actions, a chave será incorporada a **todo** build publicado no GitHub Pages, vazando para todos os visitantes.

> **Evidência confirmada:** No build local atual (`dist/assets/index-B4vGndqR.js`), `grep -r "AIza"` retorna apenas o placeholder da UI (`"Cole sua chave API aqui (ex: AIza...)"`). Não há chave real embutida localmente. No entanto, **não é possível inspecionar remotamente** o valor de `vars.VITE_GEMINI_API_KEY` no GitHub — a exposição real só é confirmada se a variável estiver preenchida no repositório.

---

## 2. Evidências e Arquivos Envolvidos

| # | Arquivo | Linhas | Papel |
|---|---------|--------|-------|
| 1 | `.github/workflows/deploy-pages.yml` | 34–42 | Injeta `VITE_GEMINI_API_KEY: ${{ vars.VITE_GEMINI_API_KEY }}` no `npm run build` |
| 2 | `src/components/AiAssistant.tsx` | 452 | `const apiKey = settings.geminiApiKey \|\| import.meta.env.VITE_GEMINI_API_KEY \|\| \"\";` |
| 3 | `src/components/AiAssistant.tsx` | 623–626 | `handleSaveKey` persiste `geminiApiKey` em `localStorage` via `saveSettingsHook` |
| 4 | `src/lib/settings-model.ts` | 34, 46 | Define `geminiApiKey: string` em `AppSettings` com default `\"\"` |
| 5 | `src/lib/settings.ts` | 5–16 | `readSettings`/`saveSettings` usam `localStorage` (`brewfather-settings`) |
| 6 | `src/lib/backup.ts` | 14–25, 88–90, 124–132 | `SENSITIVE_BACKUP_FIELDS` inclui `geminiApiKey`; `makeBackup` omite a chave; `restoreBackup` preserva a chave local |
| 7 | `src/hooks/use-gemini-live.ts` | 3–5, 13–21 | Recebe `apiKey` via props e usa em conexão WebSocket direta com Gemini Live |
| 8 | `src/lib/gemini.ts` | 205–212 | `GeminiService` recebe `apiKey` no construtor e usa em chamadas REST |
| 9 | `vite.config.ts` | 54–166 | `mode === \"standalone\"` usa `vite-plugin-singlefile` (inline tudo em `dist/index.html`) |
| 10 | `.env.example` | 1–8 | Não inclui `VITE_GEMINI_API_KEY` (apenas `VITE_DROPBOX_CLIENT_ID`) |

---

## 3. Fluxo Atual da Chave

```
BUILD TIME (GitHub Actions)
─────────────────────────────────────────────────────────────
vars.VITE_GEMINI_API_KEY  ──►  VITE_GEMINI_API_KEY no build
                                      │
                                      ▼
  Vite substitui import.meta.env.VITE_GEMINI_API_KEY
  pelo valor literal no bundle JS (dist/assets/*.js)

RUNTIME (Navegador do usuário)
─────────────────────────────────────────────────────────────
AiAssistant.tsx:452
const apiKey = settings.geminiApiKey
            || import.meta.env.VITE_GEMINI_API_KEY
            || "";
       │                         │
       ▼                         ▼
  BYOK (localStorage)        Chave do build (se vars preenchida)
  Prioridade 1               Prioridade 2 (fallback perigoso)
```
---

## 4. Solução Recomendada

### Princípio: **Remover o fallback de build; manter apenas BYOK**

> **Regra:** O bundle publicado **nunca** deve conter uma chave Gemini funcional. A chave deve vir **exclusivamente** da configuração do usuário (`localStorage` → `settings.geminiApiKey`).

### 4.1 Alterações Mínimas (Sem quebrar funcionalidades)

| Arquivo | Ação | Justificativa |
|---------|------|---------------|
| `.github/workflows/deploy-pages.yml` | **Remover** `VITE_GEMINI_API_KEY` do `env:` (linha 41) e do `export` (linha 35) | Elimina o vetor de injeção no build público |
| `src/components/AiAssistant.tsx:452` | **Remover** `|| import.meta.env.VITE_GEMINI_API_KEY` | Elimina o fallback perigoso; mantém apenas `settings.geminiApiKey` |
| `src/components/AiAssistant.tsx` | Ajustar mensagens de erro para orientar o usuário a configurar **sua** chave | UX clara: \"Configure sua chave Gemini nas configurações do assistente\" |
| `.env.example` | **Não adicionar** `VITE_GEMINI_API_KEY` | Reforça que não há chave de build |

### 4.2 Comportamento Resultante

| Cenário | Antes | Depois |
|---------|-------|--------|
| Usuário configura sua chave na UI | ✅ Funciona (prioridade 1) | ✅ Funciona (única fonte) |
| Usuário **não** configura chave; `vars.VITE_GEMINI_API_KEY` preenchida no GitHub | ⚠️ **Vaza chave do build** | ❌ Assistente avisa \"chave não configurada\" — **seguro** |
| Usuário **não** configura chave; `vars.VITE_GEMINI_API_KEY` **não** preenchida | ❌ Assistente avisa \"chave não configurada\" | ❌ Assistente avisa \"chave não configurada\" — **idêntico** |
| Modo standalone (`file://`) | ✅ Funciona se usuário configurar chave | ✅ Funciona igual (chave em `localStorage`) |
| Backup/Restore | ✅ Chave omitida do JSON; chave local preservada | ✅ Inalterado (já seguro) |

---

## 5. Alternativas Consideradas

| Alternativa | Prós | Contras | Decisão |
|-------------|------|---------|---------|
| **Proxy/backend server-side** (chave no servidor, rate-limit, escopo mínimo) | Chave nunca sai do servidor; controle total | Requer infraestrutura, quebra modo offline/standalone, adiciona latência, quebra `Gemini Live` (WebSocket direto) | ❌ **Não agora** — fere requisitos de offline/standalone e simplicidade |
| **Manter fallback mas exigir que `vars.VITE_GEMINI_API_KEY` seja vazia** | Simples | Confia em configuração humana; um mantenedor pode preencher acidentalmente | ❌ **Risco residual** — falha aberta |
| **Chave criptografada no build, descriptografada no cliente** | Ofusca no bundle | Segurança por obscuridade; chave extraível por engenharia reversa | ❌ **Não resolve** |
| **Remover fallback de build + manter BYOK (recomendada)** | Elimina vetor; preserva offline/standalone; zero infra; UX existente | Usuário **precisa** configurar chave (já era prática recomendada) | ✅ **Escolhida** |
| **Adicionar flag `VITE_GEMINI_API_KEY_DISABLED=true` no build** | Permite desligar explicitamente | Complexidade desnecessária; fallback continua no código | ❌ **Over-engineering** |

---

## 6. Impactos no GitHub Pages e Modo Standalone

### GitHub Pages (build `deploy-pages.yml`)
- **Antes:** Se `vars.VITE_GEMINI_API_KEY` preenchida → chave embutida no `dist/assets/*.js` servido publicamente.
- **Depois:** Build **sem** `VITE_GEMINI_API_KEY` → `import.meta.env.VITE_GEMINI_API_KEY` === `undefined` → fallback removido → assistente solicita chave do usuário.
- **Efeito colateral:** Usuários que **não** configurarem chave verão mensagem \"API Key não configurada\" em vez de o assistente funcionar com chave compartilhada. **Comportamento desejado.**

### Modo Standalone (`npm run build:standalone` → `dist/index.html` via `vite-plugin-singlefile`)
- **Antes:** Mesmo mecanismo — `VITE_GEMINI_API_KEY` injetada se definida no ambiente de build.
- **Depois:** Build standalone **também** não recebe `VITE_GEMINI_API_KEY` (mesmo workflow ou build local sem a var). Usuário abre `dist/index.html` via `file://`, configura sua chave na UI → salva em `localStorage` → assistente funciona.
- **Compatibilidade:** `localStorage` funciona em `file://` (mesma origem). Nenhuma quebra.

### Variáveis `VITE_*` restantes (não afetadas)
| Variável | Uso | Mantida? |
|----------|-----|----------|
| `VITE_DROPBOX_CLIENT_ID` | OAuth Dropbox (PKCE, client-side) | ✅ Sim |
| `VITE_GOOGLE_CLIENT_ID` | OAuth Google Drive (Worker proxy) | ✅ Sim |
| `VITE_ONEDRIVE_CLIENT_ID` | OAuth OneDrive (PKCE, client-side) | ✅ Sim |
| `VITE_GEMINI_MODEL` | Modelo padrão (não sensível) | ✅ Sim |
| `VITE_OFFLINE_REPO` | Metadado do build standalone | ✅ Sim |
| `VITE_GOOGLE_PICKER_API_KEY/APP_ID` | Google Picker (se usado) | ✅ Sim |

> **Nota:** `VITE_GEMINI_API_KEY` é a **única** variável `VITE_*` que carrega segredo de API com cota/faturamento direto. As demais são *Client IDs* públicos de OAuth.
---

## 7. Testes Necessários

| # | Teste | Critério de Pass |
|---|-------|------------------|
| 1 | **Build GitHub Pages** (`npm run build` simulando workflow sem `VITE_GEMINI_API_KEY`) | `grep -r \"AIza\" dist/assets/` → **apenas** placeholder da UI |
| 2 | **Build Standalone** (`npm run build:standalone`) | `grep -r \"AIza\" dist/index.html` → **apenas** placeholder da UI |
| 3 | **Runtime sem chave configurada** | Abrir app → Assistente exibe \"API Key não configurada\" + botão para configurar |
| 4 | **Runtime com chave BYOK** | Configurar chave na UI → Assistente funciona (chat, streaming, Live, tools) |
| 5 | **Persistência `localStorage`** | Recarregar página → chave mantida → assistente funciona sem reconfigurar |
| 6 | **Backup/Restore** | Exportar backup → JSON **não** contém `geminiApiKey`; Restaurar backup → chave local preservada |
| 7 | **Modo `file://` standalone** | Abrir `dist/index.html` direto no navegador → configurar chave → assistente funciona |
| 8 | **Gemini Live (WebSocket)** | Ativar modo Live com chave BYOK → conexão estabelecida, áudio/texto bidirecional |
| 9 | **Teste de chave inválida** | Inserir chave inválida → botão \"Testar\" exibe erro amigável |
| 10 | **Ausência de regressão em OAuth** | Dropbox/OneDrive/Google Drive continuam funcionando (suas `VITE_*_CLIENT_ID` intactas) |

### Comando de validação rápida (CI local)
```bash
# 1. Build normal
npm run build
grep -r "AIza" dist/assets/ || echo "OK: Nenhuma chave real no build"

# 2. Build standalone
npm run build:standalone
grep -r "AIza" dist/index.html || echo "OK: Nenhuma chave real no standalone"

# 3. Verificar que VITE_GEMINI_API_KEY não está no workflow
grep "VITE_GEMINI_API_KEY" .github/workflows/deploy-pages.yml || echo "OK: Removida do workflow"

# 4. Verificar que fallback foi removido do frontend
grep "import.meta.env.VITE_GEMINI_API_KEY" src/components/AiAssistant.tsx || echo "OK: Fallback removido"
```

---

## 8. Critérios de Aceitação

| Critério | Obrigatório? | Descrição |
|----------|--------------|-----------|
| **Zero chave no bundle público** | ✅ Sim | `grep -r \"AIza\" dist/` retorna apenas placeholder da UI (`\"Cole sua chave API aqui (ex: AIza...)\"`) |
| **Workflow limpo** | ✅ Sim | `.github/workflows/deploy-pages.yml` não contém `VITE_GEMINI_API_KEY` |
| **Fallback removido** | ✅ Sim | `src/components/AiAssistant.tsx` não lê `import.meta.env.VITE_GEMINI_API_KEY` |
| **BYOK funcional** | ✅ Sim | Usuário configura chave na UI → salva em `localStorage` → assistente opera (chat, tools, Live) |
| **Offline/Standalone preservado** | ✅ Sim | `file://` + chave em `localStorage` → assistente funciona sem rede/servidor |
| **Backup seguro** | ✅ Sim | `makeBackup()` omite `geminiApiKey`; `restoreBackup()` preserva chave local |
| **Sem regressão OAuth** | ✅ Sim | Dropbox, Google Drive, OneDrive continuam autenticando |
| **UX clara** | ✅ Sim | Mensagens de erro orientam para configuração própria (\"Configure sua chave Gemini\") |
| **Testes passam** | ✅ Sim | `bun test` (suíte existente) + validações manuais acima |

---

## 9. Riscos Residuais e Mitigações

| Risco | Probabilidade | Impacto | Mitigação |
|-------|---------------|---------|-----------|
| Usuário não configura chave e acha que \"IA não funciona\" | Média | Baixo (UX) | Mensagem clara + link para obter chave no Google AI Studio + botão \"Testar\" |
| Chave do usuário vazada por XSS futuro | Baixa (condicional) | Médio | CSP (item 7 do `SECURITY_AUDIT_ANTIGRAVITY.md`), `backup.ts` já sanitiza, `localStorage` é vetor conhecido |
| Mantenedor re-adiciona `VITE_GEMINI_API_KEY` no workflow por engano | Baixa | Alto | Documentar no `AGENTS.md` / `CONTRIBUTING.md`: \"NÃO adicionar `VITE_GEMINI_API_KEY` ao build\" |
| `vite-plugin-singlefile` inlines variável de build inesperada | Baixa | Médio | Build standalone testado sem a var; `base: \"./\"` garante paths relativos |

---

## 10. Próximos Passos (após autorização)

1. **Remover `VITE_GEMINI_API_KEY` de `.github/workflows/deploy-pages.yml`** (linhas 35 e 41)
2. **Remover fallback `|| import.meta.env.VITE_GEMINI_API_KEY` de `src/components/AiAssistant.tsx:452`**
3. **Ajustar mensagens de erro** em `AiAssistant.tsx` para orientar configuração própria
4. **Executar validação rápida** (seção 7) nos dois builds
5. **Testar manualmente** fluxo completo: configurar chave → chat → Live → backup → restore → standalone `file://`
6. **Rodar suíte de testes** (`bun test`) para garantir ausência de regressão

---

**Aguardando autorização** para implementar.