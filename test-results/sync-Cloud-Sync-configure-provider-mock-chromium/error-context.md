# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: sync.spec.ts >> Cloud Sync >> configure provider mock
- Location: e2e/sync.spec.ts:14:3

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: page.selectOption: Test timeout of 30000ms exceeded.
Call log:
  - waiting for locator('select[aria-label*="provedor" i], select[name="provider"]')

```

# Page snapshot

```yaml
- generic [ref=e2]:
  - region "Notifications (F8)":
    - list
  - region "Notifications alt+T"
  - generic [ref=e4]:
    - generic [ref=e9]:
      - generic [ref=e10]:
        - generic [ref=e11]: Principal
        - list [ref=e13]:
          - listitem [ref=e14]:
            - link "Dashboard" [ref=e15] [cursor=pointer]:
              - /url: /
          - listitem [ref=e20]:
            - link "Receitas" [ref=e21] [cursor=pointer]:
              - /url: /recipes
          - listitem [ref=e26]:
            - link "Lotes" [ref=e27] [cursor=pointer]:
              - /url: /batches
          - listitem [ref=e31]:
            - link "Inventário" [ref=e32] [cursor=pointer]:
              - /url: /inventory
          - listitem [ref=e38]:
            - link "Assistente IA" [ref=e39] [cursor=pointer]:
              - /url: /ai-assistant
      - generic [ref=e43]:
        - generic [ref=e44]: Ferramentas
        - list [ref=e46]:
          - listitem [ref=e47]:
            - link "Calculadoras" [ref=e48] [cursor=pointer]:
              - /url: /calculators
          - listitem [ref=e52]:
            - link "Brew Day" [ref=e53] [cursor=pointer]:
              - /url: /brew-day
          - listitem [ref=e58]:
            - link "Temporizadores" [ref=e59] [cursor=pointer]:
              - /url: /timers
          - listitem [ref=e64]:
            - link "Dispositivos" [ref=e65] [cursor=pointer]:
              - /url: /devices
          - listitem [ref=e73]:
            - link "Webhooks" [ref=e74] [cursor=pointer]:
              - /url: /webhooks
          - listitem [ref=e79]:
            - link "Estilos" [ref=e80] [cursor=pointer]:
              - /url: /styles
          - listitem [ref=e84]:
            - link "Relatórios" [ref=e85] [cursor=pointer]:
              - /url: /reports
          - listitem [ref=e89]:
            - link "Perfis" [ref=e90] [cursor=pointer]:
              - /url: /profiles/equipamento
      - list [ref=e98]:
        - listitem [ref=e99]:
          - link "Configurações" [ref=e100] [cursor=pointer]:
            - /url: /settings
        - listitem [ref=e105]:
          - link "Nuvem e sincronização" [ref=e106] [cursor=pointer]:
            - /url: /cloud-sync
        - listitem [ref=e110]:
          - button "Versão Offline Indisponível" [disabled]:
            - generic:
              - generic: Versão Offline
              - generic: Indisponível
    - main [ref=e111]:
      - generic [ref=e113]:
        - button "Toggle Sidebar" [ref=e114] [cursor=pointer]
        - generic [ref=e116]:
          - img "BrewCraft" [ref=e117]
          - generic [ref=e118]: BrewCraft
      - generic [ref=e120]:
        - generic [ref=e121]:
          - heading "Nuvem e sincronização" [level=1] [ref=e122]
          - paragraph [ref=e123]: Sincronização automática em tempo real entre seus dispositivos (computador e celular) via Dropbox, Google Drive ou OneDrive.
        - generic [ref=e124]:
          - generic [ref=e125]:
            - heading "Status da sincronização automática" [level=3] [ref=e126]
            - paragraph [ref=e129]: O BrewCraft verifica automaticamente a nuvem ao abrir, recarregar ou focar a aba, e envia suas alterações automaticamente após 1.8s de inatividade.
          - generic [ref=e130]:
            - generic [ref=e131]:
              - generic [ref=e136]:
                - generic [ref=e137]:
                  - generic [ref=e138]: Pronto para sincronizar
                  - generic [ref=e139]: Dropbox
                - paragraph [ref=e140]: Nunca sincronizado
              - button "Sincronizar agora" [ref=e141] [cursor=pointer]
            - alert [ref=e142]:
              - generic [ref=e145]: "A sincronização é bidirecional e baseada em timestamps UTC/ISO e assinatura de conteúdo: ao abrir o app em outro dispositivo, a versão mais recente é baixada automaticamente sem disparar loops de upload, e edições locais sobrescrevem versões mais antigas da nuvem."
        - generic [ref=e146]:
          - generic [ref=e147]:
            - heading "Provedores de nuvem" [level=3] [ref=e148]
            - paragraph [ref=e151]: Conecte diretamente ao Dropbox, Google Drive ou OneDrive sem servidor próprio.
          - generic [ref=e152]:
            - generic [ref=e153]:
              - generic [ref=e154] [cursor=pointer]:
                - generic [ref=e155]:
                  - generic [ref=e156]: Dropbox
                  - generic [ref=e157]: Desconectado
                - paragraph [ref=e158]: "Conta: Não conectada"
                - paragraph [ref=e159]: "Última sincronização: Nunca"
                - paragraph [ref=e160]: "Resultado: Nunca sincronizado"
                - generic [ref=e161]:
                  - button "Conectar" [active] [ref=e162]
                  - button "Sincronizar" [ref=e163]
              - generic [ref=e164] [cursor=pointer]:
                - generic [ref=e165]:
                  - generic [ref=e166]: Google Drive
                  - generic [ref=e167]: Desconectado
                - paragraph [ref=e168]: "Conta: Não conectada"
                - paragraph [ref=e169]: "Última sincronização: Nunca"
                - paragraph [ref=e170]: "Resultado: Nunca sincronizado"
                - generic [ref=e171]:
                  - button "Conectar" [ref=e172]
                  - button "Sincronizar" [ref=e173]
              - generic [ref=e174] [cursor=pointer]:
                - generic [ref=e175]:
                  - generic [ref=e176]: OneDrive
                  - generic [ref=e177]: Desconectado
                - paragraph [ref=e178]: "Conta: Não conectada"
                - paragraph [ref=e179]: "Última sincronização: Nunca"
                - paragraph [ref=e180]: "Resultado: Nunca sincronizado"
                - generic [ref=e181]:
                  - button "Conectar" [ref=e182]
                  - button "Sincronizar" [ref=e183]
            - generic [ref=e184]:
              - generic [ref=e185]:
                - text: Provedor ativo
                - generic [ref=e186]: Dropbox
              - generic [ref=e187]:
                - text: Estado
                - generic [ref=e188]: Sincronização desativada
            - generic [ref=e189]:
              - generic [ref=e190]:
                - text: Pasta
                - textbox "Pasta" [ref=e191]: BrewCraft
              - generic [ref=e192]:
                - text: Arquivo de sincronização
                - textbox "Arquivo de sincronização" [ref=e193]: brewcraft-sync.json
            - generic [ref=e194]:
              - button "Ativar sincronização" [ref=e195] [cursor=pointer]
              - button "Desativar" [ref=e196] [cursor=pointer]
              - button "Salvar" [ref=e197] [cursor=pointer]
            - generic [ref=e198]: Ative a sincronização e conecte um provedor para sincronizar os dados automaticamente.
            - status [ref=e199]:
              - generic [ref=e202]: Falta VITE_DROPBOX_CLIENT_ID no ambiente do frontend.
```