# Relatório Final de Auditoria de Segurança — BrewCraft

**Data da auditoria:** 2026-12-02  
**Escopo:** código e configuração versionados neste checkout, incluindo frontend, API, bridges, dependências e workflows.  
**Conclusão geral:** **risco alto** até que o segredo JWT exposto seja rotacionado e os endpoints administrativos/OTA das bridges sejam protegidos. A auditoria é estática e não comprova comprometimento de uma implantação específica.

## Resumo executivo

Foram confirmados quatro problemas de controle/acesso ou exposição no código e no histórico Git:

1. `api/.env` está rastreado e um valor não-placeholder de `JWT_SECRET` aparece em commit acessível publicamente no histórico de `clanbalakent-png/brewfather-web-kitchen`.
2. Endpoints administrativos e OTA de RAPT e Tilt são registrados com middleware que apenas continua a requisição; o servidor de firmware Tilt também expõe operações de upload/acionamento sem autenticação.
3. Na configuração Compose de iSpindel, o token é opcional e não é definido; quando ausente, o middleware não exige autenticação.
4. As rotas de alteração/exclusão de medições validam o lote informado, mas a camada de armazenamento localiza a medição apenas pelo ID global, possibilitando IDOR entre lotes/usuários caso o ID seja conhecido.

Há ainda duas vulnerabilidades prováveis que exigem validação de implantação: instalação OTA sem verificação criptográfica de assinatura e SSRF por redirecionamento em webhook. Foram encontrados advisories de dependências em árvores não-dev; a presença de versão afetada é evidência de risco de pacote, mas a alcançabilidade e o impacto runtime no BrewCraft não foram demonstrados.

**Não foi confirmada** falha geral de isolamento entre organizações, XSS explorável, SQL/command injection ou ação persistente da IA sem confirmação. As rotas examinadas aplicam verificações de propriedade/membership em vários recursos, mas a falha específica de medições permanece.

## Escopo e metodologia

- Revisão estática dos componentes React/TypeScript, armazenamento no navegador, sinks HTML, URLs e integrações externas.
- Revisão de `api/`: autenticação, autorização, rotas de receitas/lotes/inventário/organizações/compartilhamento/webhooks, armazenamento e validação SSRF.
- Revisão de `bridges/ispindel-bridge/`, `bridges/rapt-bridge/`, `bridges/tilt-bridge/` e `bridges/shared/`, com foco em HTTP, rede local, autenticação e OTA/firmware.
- Inspeção dos manifests e lockfiles: raiz, API, bridges, shared e worker OAuth.
- Execução de `npm audit --omit=dev --json` em cada árvore com lockfile, sem atualização automática.
- Verificação de `git ls-files`, histórico Git local e API pública do GitHub para `api/.env`. O conteúdo de credenciais foi processado sem ser impresso ou incluído neste relatório.
- Inspeção dos workflows de publicação e do Compose.
- Não foram enviados payloads de exploração, testados dispositivos, acessados serviços de produção ou executadas alterações/correções.

## Tabela consolidada de achados

### Vulnerabilidades comprovadas

| ID | Gravidade | Arquivo e linhas | Status | Síntese |
|---|---|---|---|---|
| C-01 | ALTA | `api/.env:1`; `api/src/config.ts:3-6`; `api/src/middleware/auth.ts:17-27` | Comprovada | Segredo JWT não-placeholder está rastreado e foi publicado em histórico Git público. |
| C-02 | ALTA | `bridges/rapt-bridge/src/http-server.ts:61-67`; `bridges/tilt-bridge/src/http-server.ts:96`; `bridges/shared/src/ota.ts:1126-1221`; `bridges/tilt-bridge/src/firmware.ts:680-729` | Comprovada | Rotas administrativas/OTA e operações de firmware não exigem autenticação. |
| C-03 | ALTA | `bridges/ispindel-bridge/src/config.ts:6`; `bridges/ispindel-bridge/src/http-server.ts:127-136`; `bridges/docker-compose.yml:30-40` | Comprovada na configuração fornecida | Token opcional não configurado no Compose permite chamadas sem autenticação. |
| C-04 | MÉDIA | `api/src/routes/batches.ts:198-227`; `api/src/storage/inMemory.ts:199-227` | Comprovada no código | Update/delete validam o lote, mas buscam a medição por ID sem limitar pelo lote ou usuário. |

### Vulnerabilidades prováveis / dependentes de validação adicional

| ID | Gravidade | Arquivo e linhas | Status | Síntese |
|---|---|---|---|---|
| P-01 | ALTA | `bridges/shared/src/ota.ts:134-139,162-212,269,1126-1221`; `bridges/rapt-bridge/src/http-server.ts:61-67`; `bridges/tilt-bridge/src/http-server.ts:96` | Configuração insegura comprovada; instalação em dispositivo não testada | Assinatura de firmware desativada; os endpoints OTA não autenticados aceitam manifesto/binário e oferecem rota de aplicação. |
| P-02 | ALTA | `api/src/webhooks/service.ts:29-33,70-74,184-195`; `api/src/utils/ssrf.ts:61-78` | Fluxo vulnerável comprovado; alcance interno depende da rede | O destino inicial é validado, mas `fetch` segue redirects sem revalidar o destino final. |
| D-01 | CRÍTICA* | `package-lock.json`; `bridges/tilt-bridge/package-lock.json` | Advisory de pacote confirmado; exploração no app não confirmada | `npm audit --omit=dev` detectou `cross-spawn` em range vulnerável e advisory crítico nas árvores avaliadas. |
| D-02 | CRÍTICA* | `bridges/tilt-bridge/package-lock.json:3501`; `package-lock.json:11681` | Advisory de pacote confirmado; exploração no app não confirmada | `tar` está em versões/ranges reportados como vulneráveis; criticidade varia por árvore. |
| D-03 | ALTA* | `package-lock.json:10008,10418,13167`; `api/package-lock.json:2336`; `bridges/shared/package-lock.json:2143`; `bridges/tilt-bridge/package-lock.json:851,3989` | Advisory de pacote confirmado; exploração no app não confirmada | Advisories para `postcss`, `react-router-dom`, `zod` e `adm-zip` em árvores não-dev. |
| D-04 | MODERADA/ALTA* | `api/package-lock.json:2272`; demais lockfiles listados na seção de dependências | Advisory de pacote confirmado; impacto no app não confirmado | Outros pacotes transitivos também aparecem no resultado de auditoria; alcance depende de código/ciclo de execução. |

*\*Gravidade indicada pelo advisory npm do pacote, não uma afirmação de que o BrewCraft é explorável com essa gravidade. A alcançabilidade, o uso runtime e o impacto efetivo precisam ser validados.*

## Evidências e avaliação por achado

### C-01 — Segredo JWT em histórico público

- **Gravidade:** ALTA.
- **Evidência:** `git ls-files --error-unmatch api/.env` confirma que o arquivo é rastreado. O arquivo em `HEAD` contém um `JWT_SECRET` não-placeholder. `git log --all --full-history -- api/.env` encontra commits com esse caminho. A consulta somente leitura ao histórico público do repositório confirmou que o commit `1974f8eb0b62` (2026-11-12) inclui `api/.env`, e a versão pública desse arquivo contém um valor não-placeholder. O valor não é reproduzido aqui.
- **Código que usa o segredo:** `api/src/config.ts:3-6` exige o segredo; `api/src/middleware/auth.ts:17-27` o utiliza para verificar JWTs.
- **Cenário plausível:** atacante que obtém o valor publicado cria tokens aceitos pela API, caso a implantação use esse mesmo segredo.
- **Impacto:** possível falsificação de identidade e acesso às rotas protegidas. Não foi verificado se produção usa esse valor.
- **Correção recomendada:** rotacionar o segredo, invalidar sessões/tokens emitidos com ele, retirar o arquivo do versionamento, remover a exposição do histórico mediante processo coordenado e usar secret store do deploy. Verificar todas as branches/tags e mirrors; o fato de apagar o arquivo no HEAD não revoga o segredo publicado.
- **Teste necessário:** validar que tokens assinados com o segredo antigo são rejeitados; validar login e operações legítimas com o novo segredo; executar secret scanning no histórico e confirmar que o arquivo não está mais rastreado. Não registrar o valor no teste/relatório.
- **Efeito colateral esperado:** usuários terão de autenticar novamente; reescrita do histórico afeta clones e integrações existentes.

### C-02 — Endpoints administrativos/OTA de RAPT e Tilt sem autenticação

- **Gravidade:** ALTA.
- **Evidência:** RAPT registra `registerOTAEndpoints` com middleware que chama `next()` sem autenticar (`rapt-bridge/src/http-server.ts:61-67`). Tilt faz o mesmo (`tilt-bridge/src/http-server.ts:96`). As rotas compartilhadas incluem `/ota/start`, `/ota/upload`, `/ota/apply`, cancelamento e rollback (`shared/src/ota.ts:1126-1221`). O servidor de firmware Tilt inclui `/firmware/upload` e `/firmware/trigger/:color` sem middleware de autenticação (`tilt-bridge/src/firmware.ts:680-729`) e define `Access-Control-Allow-Origin: *`. O Compose publica as portas das bridges (`bridges/docker-compose.yml:18-25,30-40`).
- **Cenário plausível:** dispositivo na LAN, ou cliente remoto se a porta for encaminhada/exposta, chama as rotas para iniciar ou aplicar atualização, acionar DFU ou alterar estado da bridge.
- **Impacto:** abuso de controle administrativo e risco à integridade dos dispositivos conectados.
- **Correção recomendada:** autenticação e autorização explícitas por endpoint, incluindo upload, apply, cancel e rollback; bind restrito e firewall; CORS allowlist. Não confiar apenas em estar na rede local.
- **Teste necessário:** testes de integração sem credencial devem receber 401/403 em todas as rotas administrativas; credencial válida deve permitir operação autorizada; cobrir todas as rotas OTA e de firmware.
- **Efeito colateral esperado:** scripts e clientes locais precisarão enviar credenciais; configuração de rede pode exigir ajuste.

### C-03 — Autenticação iSpindel desativada na configuração Compose

- **Gravidade:** ALTA.
- **Evidência:** `ISPINDEL_AUTH_TOKEN` é opcional (`config.ts:6`) e o middleware só verifica token quando a configuração está preenchida (`http-server.ts:127-136`). O Compose publica HTTP/UDP e não define o token (`bridges/docker-compose.yml:30-40`).
- **Cenário plausível:** chamadas HTTP sem credencial ou telemetria UDP forjada por qualquer origem que alcance as portas abertas.
- **Impacto:** dados de fermentação falsos, alteração de configuração e abuso de funções de controle/firmware cobertas pelo bridge.
- **Correção recomendada:** exigir token em ambientes de rede, falhar ao iniciar sem configuração, proteger endpoints administrativos e restringir bindings/portas; avaliar autenticação/proteção de origem para UDP.
- **Teste necessário:** iniciar a configuração Compose sem token deve falhar ou manter operações administrativas bloqueadas; chamadas sem token devem falhar e chamadas com token válido funcionar.
- **Efeito colateral esperado:** dispositivos e integrações existentes precisam ser configurados com o token.

### C-04 — IDOR em atualização/exclusão de medições de fermentação

- **Gravidade:** MÉDIA.
- **Evidência:** `batches.ts:198-227` confere que o batch do path pertence ao usuário autenticado. Depois chama `batchMeasurements.update(measurementId, ...)` ou `findById/delete(measurementId)` sem validar que a medição está naquele batch. `inMemory.ts:199-227` percorre medições de todos os batches e encontra a chave pelo sufixo `:${id}`.
- **Cenário plausível:** usuário A escolhe um batch próprio no path e envia o ID conhecido de uma medição do usuário B. O armazenamento encontra a medição de B e a altera/remove; o evento associado pode carregar o batch de A.
- **Impacto:** adulteração ou perda de dados de fermentação de outro lote/usuário. O cenário exige conhecer o ID, mas IDs não substituem autorização.
- **Correção recomendada:** fazer lookup e mutação com a chave composta batch+measurement; validar conjuntamente proprietário e vínculo; retornar 404 para combinações fora do escopo.
- **Teste necessário:** criar dois usuários e dois batches; tentar update/delete usando batch de A e measurement de B; validar 404 e estado de B inalterado; testar também operação legítima dentro do batch próprio.
- **Efeito colateral esperado:** requisições com IDs de batch/medição inconsistentes passam a falhar.

### P-01 — Firmware OTA sem verificação criptográfica de assinatura

- **Gravidade:** ALTA, condicionada ao alcance do alvo e à rede.
- **Evidência:** o manager define `validateSignature: false` e `requireManualConfirm: true` por padrão (`shared/src/ota.ts:134-139`). `validateBinary` sempre compara hash e tamanho, mas só valida assinatura quando `validateSignature` e chave pública estão configurados (`:269`). `/ota/start` aceita manifesto e baixa `manifest.downloadUrl`; `/ota/apply` aplica a sessão (`:1126-1221`). Os servidores RAPT/Tilt passam middleware sem autenticação. A busca de referências a `requireManualConfirm` encontrou apenas configuração/defaults, não uma checagem que bloqueie a aplicação.
- **Cenário plausível:** cliente não autenticado na rede fornece manifesto e firmware próprios com checksum/tamanho correspondentes, inicia sessão e chama apply. Hash sem chave pública prova consistência do conteúdo, não sua origem confiável.
- **Impacto:** possível instalação de firmware não confiável e comprometimento do dispositivo. A instalação física/real não foi testada.
- **Correção recomendada:** exigir assinatura criptográfica por padrão, rejeitar manifests sem assinatura/chave confiável, restringir URLs/fontes de firmware e exigir autorização para todas as fases OTA. Tratar confirmação manual como controle de autorização efetivo, não apenas configuração.
- **Teste necessário:** testes com firmware sem assinatura, assinatura inválida e binário alterado devem falhar; firmware assinado pela chave confiável deve passar; verificar que não autenticado não inicia nem aplica sessão.
- **Efeito colateral esperado:** firmwares atuais sem assinatura e integrações OTA antigas deixarão de funcionar até receberem assinatura e configuração de confiança.

### P-02 — SSRF de webhook por redirect

- **Gravidade:** ALTA se a API tiver acesso a rede interna; a conectividade real não foi testada.
- **Evidência:** criação e atualização validam URL inicial (`service.ts:29-33,70-74`) usando `resolveAndValidateUrl`. Esse helper consulta apenas IPv4 e retorna IP validado (`ssrf.ts:61-78`). A entrega usa `fetch(webhook.url, redirect: "follow")` (`service.ts:184-195`) sem validar cada salto.
- **Cenário plausível:** usuário autenticado registra webhook para endpoint público; o endpoint responde com redirect para IP privado, loopback ou serviço de metadata. O `fetch` do servidor segue o redirect se a política de rede permitir.
- **Impacto:** requisição server-side a serviço interno, possível execução de ação interna via POST ou sondagem de rede. Não foi demonstrado acesso a nenhum alvo real.
- **Correção recomendada:** bloquear redirects ou implementar follow manual com validação DNS/IP a cada salto; bloquear IPv4/IPv6 privados, loopback, link-local e metadata; fixar o IP validado no socket ou impor política de egress.
- **Teste necessário:** mock de destino público redirecionando para loopback, IPv4 privado, IPv6 local e cadeia de redirects; confirmar que nenhum request ao destino interno ocorre. Testar DNS com múltiplos endereços.
- **Efeito colateral esperado:** serviços webhook legítimos que redirecionam precisarão usar URL final ou allowlist deliberada.

## Dependências vulneráveis

Os comandos foram executados com `--omit=dev`; assim, os resultados abaixo pertencem às árvores que npm considera não-dev nos lockfiles avaliados. Isso significa que os advisories **não são apenas dependências classificadas como dev**. Não prova, por si só, que cada pacote está incluído no bundle final, alcançável em runtime ou explorável no contexto do BrewCraft. Os totais são por lockfile/projeto e podem repetir o mesmo advisory; não são contagem de CVEs únicos.

| Árvore | Resultado npm audit (omit dev) | Exemplos de pacotes reportados e versões locais | Evidência no lockfile |
|---|---:|---|---|
| Frontend raiz | 17: 1 crítica, 14 altas, 2 moderadas | `cross-spawn@7.0.6`, `postcss@8.5.6`, `react-router-dom@6.30.1`, `zod@3.25.76`, além de `@remix-run/router`, `brace-expansion`, `glob`, `lodash`, `minimatch`, `nanoid`, `picomatch`, `postcss-selector-parser`, `react-router`, `source-map-js`, `tar`, `ws`, `yaml` | `package-lock.json:4304,5446,5937,6413,7819,8935,9491,9542,9925,10008,10132,10403,10418,11265,11681,13008,13087,13167` |
| API | 2: 1 alta, 1 moderada | `zod@3.25.76`, `uuid@9.0.1` | `api/package-lock.json:2272,2336` |
| Bridges shared | 1 alta | `zod@3.25.76` | `bridges/shared/package-lock.json:2143` |
| Tilt bridge | 12: 2 críticas, 6 altas, 4 moderadas | `cross-spawn@7.0.6`, `tar@6.2.1`, `adm-zip@0.5.18`, `zod@3.25.76`, `@abandonware/noble`, `@mapbox/node-pre-gyp`, `cacache`, `glob`, `make-fetch-happen`, `minimatch`, `node-gyp`, `@abandonware/bluetooth-hci-socket` | `bridges/tilt-bridge/package-lock.json:48,74,572,851,1113,1323,1917,2229,2322,2682,3051,3501,3989` |
| iSpindel bridge | 0 | Nenhuma advisory reportada | `bridges/ispindel-bridge/package-lock.json` |
| RAPT bridge | 0 | Nenhuma advisory reportada | `bridges/rapt-bridge/package-lock.json` |
| Worker Google OAuth | 0 | Nenhuma advisory reportada | `workers/brewcraft-google-oauth/package-lock.json` |

Ranges destacados pelo audit incluem `cross-spawn` até `7.0.6`, `tar` até `8.0.1`, `adm-zip` até `0.6.0`, `zod` abaixo de `4.6.6`, `uuid` abaixo de `11.1.1`, `postcss` até `8.5.22` e versões de `react-router-dom` até `6.30.2`. A lista de pacotes e versões acima é evidência do lockfile local; confirmar cada advisory/CVE, caminho afetado e correção compatível é etapa de remediação. Não houve `npm audit fix` nem atualização de dependências.

**Plano para dependências:** revisar advisory e `fixAvailable` por projeto; priorizar ranges críticos no Tilt/root, depois diretas `react-router-dom`, `postcss`, `zod` e `uuid`; avaliar major upgrades, atualizar apenas após testes de compatibilidade e repetir `npm audit --omit=dev` em cada lockfile. Pacotes potencialmente usados apenas durante instalação/build devem ser distinguidos de uso runtime antes de atribuir impacto.

## Isolamento, frontend e comparação com relatório anterior

- **Usuários:** receitas, inventário, batches, timers e perfis examinados filtram/verificam `userId`. A exceção comprovada é o lookup global de medição descrito em C-04.
- **Organizações:** `organizations.ts:46-60` resolve role pelo owner ou membership da organização; operações de leitura/mutação aplicam `requireOrgRole` e a aceitação de convite confere o `userId` autenticado (`:211-286`). Não foi confirmado bypass entre organizações. Como o armazenamento é em memória, não há teste de RLS/isolamento de banco ou comportamento distribuído.
- **Compartilhamento:** criação valida propriedade da receita/batch (`sharing.ts:72-89,180-196`) e revogação valida dono do link. Leitura via token é intencionalmente pública quando o link é válido; links protegidos por senha usam bcrypt. Rotas recebem rate limiter; não foi confirmado bypass de acesso no caminho revisto.
- **XSS:** a busca encontrou `dangerouslySetInnerHTML` em `src/components/ui/chart.tsx:70`, construindo CSS a partir de `ChartConfig`. O callsite localizado em `src/components/WaterProfilePage.tsx:982` usa configuração literal, sem entrada de usuário observada; não foi confirmado XSS. Evitar permitir que conteúdo remoto/usuário controle `ChartConfig` sem validação.
- **IA/Gemini:** nesta revisão não foi confirmado fluxo que execute ação persistente sem confirmação humana. A ausência de achado não substitui verificação de consentimento, minimização de contexto e política de retenção do provedor.
- **Comparação:** o relatório local anterior `SECURITY_AUDIT.md` e a revisão preliminar foram tratados como pistas, não como prova. C-01 a C-04 e P-01/P-02 foram conferidos novamente no código/histórico. O resultado atual do npm audit foi obtido por lockfile e pode divergir de contagens anteriores. Alegações antigas não sustentadas pela evidência atual, como XSS de resposta Gemini ou falta de rate limit em compartilhamento, não foram promovidas a achados.

## Riscos potenciais e melhorias preventivas

| ID | Gravidade | Evidência/limitação | Recomendação |
|---|---|---|---|
| R-01 | MÉDIA | `bridges/docker-compose.yml:4-9` publica MQTT em 1883/9001 e monta `mosquitto.conf`, arquivo que não foi encontrado no repositório. Autenticação/TLS efetivos dependem da implantação. | Exigir credenciais/TLS e limitar portas a interfaces/rede confiáveis; validar configuração real do broker. |
| R-02 | MÉDIA | `api/src/utils/ssrf.ts:61-78` usa `resolve4` e não fixa o endereço validado para a conexão; há risco adicional de IPv6/DNS rebinding. O caso de redirect está em P-02. | Resolver todas as famílias, validar/pinar IP no socket e impor egress filtering. |
| R-03 | MÉDIA | `.github/workflows/offline-release.yml:1-17,44-51` tem `contents: write`, executa em push para `main` e apaga/recria release. Não foram verificadas branch protection, approvers ou configuração remota. | Restringir permissões, proteger branch, revisar regras de aprovação e assinar/verificar artefatos. |
| R-04 | INFORMATIVA | `src/components/ui/chart.tsx:70` usa sink HTML para estilo; o uso localizado é configuração estática, sem fonte controlável por usuário encontrada. | Manter `ChartConfig` limitado a valores confiáveis; considerar construção de CSS sem HTML bruto. |
| R-05 | INFORMATIVA | Armazenamento de API é em memória (`api/src/storage/inMemory.ts`); não é evidência de falha atual, mas não demonstra segurança de persistência/replicação. | Ao adicionar banco, aplicar filtros por tenant no acesso a dados e testes de isolamento por usuário/organização. |

**Melhorias gerais preventivas:** adicionar secret scanning com varredura de histórico; CSP apropriada no frontend publicado; limites de payload nos endpoints de bridge; observabilidade de tentativas OTA; e testes automatizados para autorização por objeto, SSRF e validação de assinatura.

## Plano de correção priorizado

1. **Imediato:** rotacionar `JWT_SECRET` exposto, invalidar tokens antigos e coordenar remoção do histórico público; verificar outros mirrors e deploy secrets.
2. **Imediato:** exigir autenticação em todas as rotas administrativas e OTA de RAPT/Tilt/iSpindel; restringir bind e exposição de portas.
3. **Imediato:** exigir assinatura criptográfica OTA e bloquear aplicação de manifesto/binário sem cadeia de confiança.
4. **Alto:** corrigir lookup de medição para escopo composto por batch e proprietário; adicionar testes IDOR com dois usuários.
5. **Alto:** impedir redirect SSRF ou validar cada salto e aplicar política de egress; adicionar testes com destino privado simulado.
6. **Planejado:** atualizar dependências vulneráveis por lockfile com compatibilidade validada, sem atualizações automáticas em massa.
7. **Planejado:** revisar MQTT, permissões do workflow de release, CSP, limites dos parsers e controles de isolamento ao introduzir persistência.

## Limitações

- O valor do segredo JWT foi confirmado como publicado, mas não foi verificado se uma implantação de produção utiliza exatamente esse valor.
- A conectividade do servidor API a redes privadas/metadata, a exposição real das portas, firewalls, configuração Mosquitto e proteção de branches não foram testadas.
- Nenhum firmware foi instalado em dispositivo; o risco OTA decorre do fluxo de código/configuração e requer teste em ambiente isolado.
- O IDOR é comprovado no código de armazenamento/rota; a exploração prática exige conhecer um ID de medição válido.
- `npm audit` confirma advisories/ranges nas árvores não-dev; não comprova que todo pacote vulnerável é alcançável em runtime nem que o código explorável é acionado.
- Não foi executada suíte de testes, lint, build ou exploração controlada; nenhuma modificação de código/configuração, atualização de dependência, commit ou push foi realizada.

**Conclusão:** o BrewCraft não deve ser declarado seguro com base nesta auditoria. Há exposição pública de credencial, rotas de bridge sem autenticação e falha de autorização entre medições. Os riscos de OTA e SSRF são tecnicamente sustentados pelo código, mas a exploração em ambiente real depende de validação controlada da rede/dispositivos.
