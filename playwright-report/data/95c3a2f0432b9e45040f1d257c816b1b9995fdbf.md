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
          - listitem [ref=e29]:
            - link "Lotes" [ref=e30] [cursor=pointer]:
              - /url: /batches
          - listitem [ref=e36]:
            - link "Inventário" [ref=e37] [cursor=pointer]:
              - /url: /inventory
          - listitem [ref=e44]:
            - link "Assistente IA" [ref=e45] [cursor=pointer]:
              - /url: /ai-assistant
      - generic [ref=e53]:
        - generic [ref=e54]: Ferramentas
        - list [ref=e56]:
          - listitem [ref=e57]:
            - link "Calculadoras" [ref=e58] [cursor=pointer]:
              - /url: /calculators
          - listitem [ref=e71]:
            - link "Brew Day" [ref=e72] [cursor=pointer]:
              - /url: /brew-day
          - listitem [ref=e77]:
            - link "Temporizadores" [ref=e78] [cursor=pointer]:
              - /url: /timers
          - listitem [ref=e84]:
            - link "Dispositivos" [ref=e85] [cursor=pointer]:
              - /url: /devices
          - listitem [ref=e93]:
            - link "Webhooks" [ref=e94] [cursor=pointer]:
              - /url: /webhooks
          - listitem [ref=e100]:
            - link "Estilos" [ref=e101] [cursor=pointer]:
              - /url: /styles
          - listitem [ref=e106]:
            - link "Relatórios" [ref=e107] [cursor=pointer]:
              - /url: /reports
          - listitem [ref=e114]:
            - link "Perfis" [ref=e115] [cursor=pointer]:
              - /url: /profiles/equipamento
      - list [ref=e123]:
        - listitem [ref=e124]:
          - link "Configurações" [ref=e125] [cursor=pointer]:
            - /url: /settings
        - listitem [ref=e130]:
          - link "Nuvem e sincronização" [ref=e131] [cursor=pointer]:
            - /url: /cloud-sync
        - listitem [ref=e135]:
          - button "Versão Offline Indisponível" [disabled]:
            - generic:
              - generic: Versão Offline
              - generic: Indisponível
    - main [ref=e136]:
      - generic [ref=e138]:
        - button "Toggle Sidebar" [ref=e139] [cursor=pointer]
        - generic [ref=e141]:
          - img "BrewCraft" [ref=e142]
          - generic [ref=e143]: BrewCraft
      - generic [ref=e145]:
        - generic [ref=e146]:
          - heading "Nuvem e sincronização" [level=1] [ref=e147]
          - paragraph [ref=e148]: Sincronização automática em tempo real entre seus dispositivos (computador e celular) via Dropbox, Google Drive ou OneDrive.
        - generic [ref=e149]:
          - generic [ref=e150]:
            - heading "Status da sincronização automática" [level=3] [ref=e151]
            - paragraph [ref=e154]: O BrewCraft verifica automaticamente a nuvem ao abrir, recarregar ou focar a aba, e envia suas alterações automaticamente após 1.8s de inatividade.
          - generic [ref=e155]:
            - generic [ref=e156]:
              - generic [ref=e161]:
                - generic [ref=e162]:
                  - generic [ref=e163]: Pronto para sincronizar
                  - generic [ref=e164]: Dropbox
                - paragraph [ref=e165]: Nunca sincronizado
              - button "Sincronizar agora" [ref=e166] [cursor=pointer]
            - alert [ref=e167]:
              - generic [ref=e172]: "A sincronização é bidirecional e baseada em timestamps UTC/ISO e assinatura de conteúdo: ao abrir o app em outro dispositivo, a versão mais recente é baixada automaticamente sem disparar loops de upload, e edições locais sobrescrevem versões mais antigas da nuvem."
        - generic [ref=e173]:
          - generic [ref=e174]:
            - heading "Provedores de nuvem" [level=3] [ref=e175]
            - paragraph [ref=e178]: Conecte diretamente ao Dropbox, Google Drive ou OneDrive sem servidor próprio.
          - generic [ref=e179]:
            - generic [ref=e180]:
              - generic [ref=e181] [cursor=pointer]:
                - generic [ref=e182]:
                  - generic [ref=e183]: Dropbox
                  - generic [ref=e184]: Desconectado
                - paragraph [ref=e185]: "Conta: Não conectada"
                - paragraph [ref=e186]: "Última sincronização: Nunca"
                - paragraph [ref=e187]: "Resultado: Nunca sincronizado"
                - generic [ref=e188]:
                  - button "Conectar" [ref=e189]
                  - button "Sincronizar" [ref=e190]
              - generic [ref=e191] [cursor=pointer]:
                - generic [ref=e192]:
                  - generic [ref=e193]: Google Drive
                  - generic [ref=e194]: Desconectado
                - paragraph [ref=e195]: "Conta: Não conectada"
                - paragraph [ref=e196]: "Última sincronização: Nunca"
                - paragraph [ref=e197]: "Resultado: Nunca sincronizado"
                - generic [ref=e198]:
                  - button "Conectar" [ref=e199]
                  - button "Sincronizar" [ref=e200]
              - generic [ref=e201] [cursor=pointer]:
                - generic [ref=e202]:
                  - generic [ref=e203]: OneDrive
                  - generic [ref=e204]: Desconectado
                - paragraph [ref=e205]: "Conta: Não conectada"
                - paragraph [ref=e206]: "Última sincronização: Nunca"
                - paragraph [ref=e207]: "Resultado: Nunca sincronizado"
                - generic [ref=e208]:
                  - button "Conectar" [ref=e209]
                  - button "Sincronizar" [ref=e210]
            - generic [ref=e211]:
              - generic [ref=e212]:
                - text: Provedor ativo
                - generic [ref=e213]: Dropbox
              - generic [ref=e214]:
                - text: Estado
                - generic [ref=e215]: Sincronização desativada
            - generic [ref=e216]:
              - generic [ref=e217]:
                - text: Pasta
                - textbox "Pasta" [ref=e218]: BrewCraft
              - generic [ref=e219]:
                - text: Arquivo de sincronização
                - textbox "Arquivo de sincronização" [ref=e220]: brewcraft-sync.json
            - generic [ref=e221]:
              - button "Ativar sincronização" [ref=e222] [cursor=pointer]
              - button "Desativar" [ref=e223] [cursor=pointer]
              - button "Salvar" [ref=e224] [cursor=pointer]
            - generic [ref=e225]: Ative a sincronização e conecte um provedor para sincronizar os dados automaticamente.
            - status [ref=e226]:
              - generic [ref=e231]: Falta VITE_DROPBOX_CLIENT_ID no ambiente do frontend.
```