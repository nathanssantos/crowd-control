# API do serviço local

O contrato tipado está em `packages/protocol`. Este documento lista os endereços. Toda rota fica em `/api`, exige o
token da instalação (no cookie ou no cabeçalho `Authorization: Bearer <token>`) e devolve JSON. Erro devolve `{ error, message }` com o código HTTP correspondente.

O serviço não dirige o Claude Code ([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)). Ele guarda os projetos, as
contas e os ajustes, observa as sessões do terminal, lê os loops e as fontes e chama a pessoa.

## Consultas

| Rota | Devolve |
|---|---|
| `GET /api/info` | `ServerInfo`: a versão do contrato (`protocolVersion`, hoje 2), o último evento e `webBuildId`, a marca da versão das telas que o serviço serve. A tela aberta compara essa marca e pede para recarregar quando ela muda |
| `GET /api/workspace` | `WorkspaceState` (`packages/core`): `lastEventId`, `settings`, `projects`, `accounts`, `accountOrder`, `pendings`, `dismissed`, `limits` e `terminals` |
| `GET /api/directories?path=<pasta>` | `DirectoryListing`: as subpastas, para escolher um projeto. Sem `path`, a pasta dos projetos escolhida, ou a pasta do usuário |
| `GET /api/projects/:projectId/loops` | `LoopsResponse`: os loops do projeto, do mais recente para o mais antigo, com a contagem de itens. `available: false` quando o projeto não tem a skill do loop |
| `GET /api/projects/:projectId/loops/:scope` | `LoopResponse`: o registro de um loop. `loopFlow`, de `packages/core`, transforma em fluxo |
| `GET /api/projects/:projectId/adapter` | `AdapterResponse`: o `.claude/projeto.json` do projeto, a versão dele e o esquema que as skills trazem |
| `GET /api/projects/:projectId/setup` | `SetupDetailsResponse`: as chaves que o projeto pede (nome, de onde obter, se está gravada, se tem padrão), a identidade e as notas em conflito. Diz se o git ignora cada arquivo. Nunca traz um valor |
| `GET /api/projects/:projectId/connections` | `ConnectionsResponse`: a última prova das fontes, ou `checkedAt: null` antes da primeira |
| `GET /api/observation` | `ObservationStatus`: se os hooks do terminal estão gravados, o arquivo, o texto exato que entra (`adds`), quantos hooks da pessoa ficam, onde fica o segredo e a cópia, a versão do Claude Code e o último aviso. Nunca o resto do arquivo |
| `GET /api/terminals` | `{ openings }`: a auditoria dos terminais, da abertura mais nova para a mais antiga |
| `GET /api/terminals/:terminalId` | `OpenedTerminal`: o id, o comando e a pasta de uma abertura. Vale uma vez, nos 30 segundos depois de `POST /api/terminals`. Depois, 404 |
| `GET /api/assistant` | `AssistantSnapshot`: o modo (`scripted` ou `native`), os ajustes do assistente, as frases de chamada já com o nome e a vista (`status`, as últimas 30 legendas e a persona lida) |
| `GET /api/assistant/persona` | `PersonaView`: o caminho do arquivo da personalidade, os números do último cabeçalho válido e o problema do arquivo atual (`line`, `problem`, `setting`), ou `null`. Cria o arquivo da persona padrão quando ele não existe |

## Comandos

| Rota | Corpo | Devolve |
|---|---|---|
| `POST /api/projects` | `RegisterProjectBody` | `{ project }`. A mesma pasta registrada de novo, escrita de outro jeito (barra no fim, link), devolve o projeto que já existe, sem erro |
| `DELETE /api/projects/:projectId` | — | 204 |
| `POST /api/settings` | `SettingsBody`, com só os campos que mudam | `{ settings }`. Campo que não é dos ajustes é ignorado |
| `POST /api/alerts/test` | — | 204 |
| `POST /api/accounts` | `AddAccountBody`: o nome da conta | `AccountResponse`: a conta e o comando que a pessoa roda para entrar nela |
| `POST /api/accounts/:accountId` | `UpdateAccountBody`: nome, ligada ou não, e os projetos em que pode trabalhar | `{ account }` |
| `POST /api/accounts/order` | `OrderAccountsBody`: os ids na ordem de preferência | `{ accountIds }` |
| `POST /api/accounts/:accountId/check` | — | `AccountResponse`: quem está logado naquela conta, ou `identity: null`. Também lê o consumo da conta e grava `account.usage_read` |
| `DELETE /api/accounts/:accountId` | — | 204. A conta desta máquina não se remove |
| `POST /api/waiting/dismiss` | `{ key }` | 204: o item sai da lista até mudar. `key` é `<projeto>:<id>` para pendência (`pendingKey`), ou `account_signed_out:<conta>` para conta sem login |
| `POST /api/waiting/restore` | `{ key }` | 204: o item volta para a lista |
| `POST /api/projects/:projectId/pendings/check` | — | `{ pendings }`: confere agora as fontes e os loops do projeto e devolve o que pede ação da pessoa |
| `POST /api/projects/:projectId/loops/:scope/items/:itemNumber` | `MarkLoopItemBody`: `done`, `open` ou `dropped` | `LoopResponse`, com o registro depois da mudança. 400 quando o loop está rodando ou a skill recusa |
| `POST /api/projects/:projectId/loops/:scope/status` | `SetLoopStatusBody`: `done` ou `paused` | `LoopResponse`. Dá o loop como concluído, ou o reabre como pausado |
| `POST /api/projects/:projectId/loops/:scope/pause` | `PauseLoopBody`: a pergunta que o loop espera, numa linha | `LoopResponse` |
| `POST /api/projects/:projectId/loops/:scope/resume` | — | `LoopResponse`. Volta o registro a rodando. Não inicia agente |
| `POST /api/projects/:projectId/loops/:scope/mode` | `SetLoopModeBody`: um dos `modes` do registro | `LoopResponse`. As três recusam com 400 quando o loop está rodando ou a skill recusa |
| `POST /api/projects/:projectId/setup-check` | — | `SetupResponse`: roda o diagnóstico da skill de setup. Devolve o que falta, o conserto de cada item e o nome das chaves, nunca o valor |
| `POST /api/projects/:projectId/setup/keys/:name` | `{ value }` ou `{ useDefault: true }` | 204. Grava a chave no arquivo de ambiente do projeto, com 0600. 400 quando o git não ignora o arquivo ou o valor não é uma linha; 404 para chave que o projeto não pede. A recusa nunca repete o valor |
| `POST /api/projects/:projectId/setup/identity` | `{ login, emails }` | 204. Mescla em `.claude/projeto.local.json` |
| `POST /api/projects/:projectId/setup/notes` | `{ line, text, decision }`: `remove` ou `move` | 204. Recusa se a linha mudou desde a leitura |
| `POST /api/projects/:projectId/connections/check` | — | `ConnectionsResponse`: roda a coleta da skill de fila com as fontes do projeto. Cada fonte vem com o estado e, quando falhou, o conserto: a chave que falta, a chave recusada ou o certificado |
| `POST /api/projects/:projectId/adapter/preview` | `AdapterDraftBody`: `{ values }` | `AdapterPreview`: o texto exato que seria gravado, as chaves que ficam como estão e o que não segue o esquema. Não escreve nada |
| `POST /api/projects/:projectId/adapter` | `WriteAdapterBody`: `{ values, version }` | `AdapterWritten`: o texto gravado e a versão nova. 409 se o arquivo mudou desde a versão lida, 400 se não segue o esquema ou se não há esquema. A tela só chama depois da confirmação |
| `POST /api/machine-check` | — | `MachineCheck`: o Claude Code, os Pythons achados, a pasta dos projetos e as subpastas com adaptador |
| `POST /api/machine/python` | `{ path }` | `{ settings }`. Só aceita um Python que a conferência achou e que serve às skills |
| `POST /api/machine/projects-folder` | `{ path }` | `{ settings }`. A pasta em que o navegador de pastas começa |
| `POST /api/observation/install` | `{ fingerprint }`, a impressão do arquivo mostrado | `ObservationStatus`. 400 se o arquivo mudou, se não está no formato esperado ou se o Claude Code é velho demais |
| `POST /api/observation/uninstall` | `{ fingerprint }` | `ObservationStatus`. Devolve o arquivo original quando ninguém mexeu nele; senão, tira só os hooks do painel |
| `POST /api/terminals` | `{ purpose }`: `account_login` com `accountId`, ou `setup_fix` com `projectId` e `item` | `OpenedTerminal`: `{ terminalId, command, directory }`. Grava `terminal.opened`. O comando nasce no serviço; a tela nunca manda um. No máximo quatro esperam ser buscados ao mesmo tempo |
| `POST /api/terminal-sessions/:terminalId/account-changed` | `AccountChangedBody`: `{ fromAccountId, toAccountId, reason }` | 204. A extensão diz que reabriu a sessão em outra conta. Grava `terminal.account_changed`, que aparece na sessão e nunca toca aviso. 404 para conta de destino que não existe |
| `POST /api/events/ticket` | — | `EventsTicket`: `{ ticket, expiresAt }`. Um bilhete para abrir o canal de eventos uma vez, em até 30 segundos |
| `POST /api/terminals/:terminalId/closed` | `CloseTerminalBody`: `{ end: 'exited', exitCode }` ou `{ end: 'panel_closed' }` | 204. Grava `terminal.closed`. 404 para terminal que não foi aberto, 400 para o que já terminou |
| `POST /api/assistant/talk` | `TalkBody`: `{ action }`, `press`, `release` ou `tap` | 204. 409 com `error: 'muted'` no mudo e `error: 'unavailable'` sem a voz ou o cérebro. Um `release` menos de 350 ms depois do `press` vira toque |
| `POST /api/assistant/mute` | `MuteBody`: `{ muted }` | `{ status }`. O mudo solta o microfone, cala a voz e bloqueia o botão de falar |
| `POST /api/assistant/stop` | — | 204. Cala a voz. O resto da resposta vai para a legenda |
| `POST /api/assistant/persona/restore` | — | `RestoredPersona`: `{ path, backup }`. Grava a persona padrão e guarda o texto anterior em `assistant-<hora>.md`, ao lado. `backup` é `null` quando não havia arquivo |
| `POST /api/assistant/simulate` | `SimulateBody`: `wake`, `say` (`text`, `durationMs`), `noise`, `microphone_taken` (`by`), `microphone_released`, `key` (`pressed`), `propose` (`summary`, `gateClass`, `setting`), `hand_over` (`terminalId` ou `null`), `helper` (`installed`) ou `command` (`command`) | `{ heard }`. Só existe no modo simulado. Faz o microfone de mentira ouvir, põe um item na fila, abre ou fecha a conversa no terminal, finge o ajudante do Mac ou manda um comando às janelas. Com o microfone fechado, `heard` é `false` e nada acontece |
| `POST /api/assistant/dictate` | `DictateBody`: `{ sessionId, action }` | 204. O ditado de uma sessão: a próxima frase vai para o terminal dela, sem Enter, e grava `assistant.dictation_heard`. 409 com `error: 'muted'`, `'unavailable'` ou `'handed_over'` |
| `GET /api/assistants` | — | `{ assistants }`: o assistente da pasta dos projetos e um por projeto que tem `.claude/assistant.md` ou `.claude/assistant.local.md`, com `id`, `name` e `folder` |
| `POST /api/assistant/identity` | `IdentityPatch`: `name`, `wakePhrases`, `voice`, `color`, `model` | `{ persona }`. Grava no cabeçalho do arquivo do assistente e deixa o resto do arquivo como estava |
| `POST /api/assistant/window-assistant` | `{ folders, windowId }`: as pastas da janela | `{ assistant }`: o assistente daquela janela. Se ele mudou, grava `assistant.window_assistant_changed`, nunca no meio de uma fala |
| `POST /api/assistant/announce` | `{ text }` | 204. Fala o texto pela voz do assistente, e a cara mostra "Falando". 409 com `voice_off`, `muted` ou `unavailable` |
| `POST /api/assistant/window` | `WindowBody`: `{ visible }` | `{ status }`. Mostra ou esconde a janela nativa da cara. 409 com `error: 'unavailable'` sem o ajudante do Mac |
| `GET /api/assistant/items` | — | `{ items }`: os itens do portão, com estado, resumo, conteúdo e prazos. Só no modo `native` |
| `POST /api/assistant/items/:itemId/shown` | — | 204. A cara mostrou o item. O clique passa a valer. 404 para item que não existe. No modo simulado, uma versão de roteiro grava `assistant.gate.shown` |
| `POST /api/assistant/items/:itemId/answer` | `ItemAnswerBody`: `{ decision }`, `approve` ou `deny` | `{ refusal, approved, denied }`. O clique decide o item pelo portão. Aprovado, o serviço avisa o cérebro, que chama de novo. No modo simulado, a versão de roteiro grava `assistant.gate.decided` |
| `GET /api/assistant/open-in-claude-code` | — | `{ handOver }`: `{ terminalId, sessionId }` com a conversa aberta no terminal, ou `null` |
| `POST /api/assistant/open-in-claude-code` | — | `HandOver`: `{ terminalId, sessionId }`. Solta a conversa e abre um terminal (`purpose: assistant_conversation`) com `claude --resume` na casa do assistente. 400 sem conversa ou com ela já aberta |
| `POST /api/assistant/take-back` | — | `{ takenBack }`. O serviço retoma a conversa que estava no terminal |
| `POST /api/assistant/commands/:commandId/claim` | `{ windowId }` | 204 para a primeira janela. 409 se outra já pegou ou o comando terminou |
| `POST /api/assistant/commands/:commandId/result` | `{ windowId, ok, message }` | 204. 409 se a janela não é a que pegou o comando. No modo simulado, as duas rotas do canal têm uma versão de roteiro, com 404 para comando ou janela que não conhece |
| `POST /mcp/assistant` | JSON-RPC do MCP: `initialize`, `ping`, `tools/list`, `tools/call` | O servidor das ferramentas do assistente, para um Claude Code num terminal. Fora de `/api`: pede `authorization: Bearer <segredo de assistant-tools.secret>` e recusa pedido com `Origin`. Cada chamada passa pelo portão |

## O terminal

O serviço não roda nenhum processo. A tela pede a abertura em `POST /api/terminals` e recebe o id. Quem abre o
terminal, a extensão do VS Code, busca o comando por esse id em `GET /api/terminals/:terminalId`, roda-o na pasta
indicada e, no fim, diz como terminou em `POST /api/terminals/:terminalId/closed`. O comando de login já traz a pasta
da conta (`CLAUDE_CONFIG_DIR='<pasta>' claude`); a conta desta máquina entra com `claude`.

Uma abertura que ninguém busca em 30 segundos termina como `never_fetched`. Ao parar, o serviço encerra do mesmo jeito
as que ainda esperavam. Uma abertura já buscada segue sem fim até a extensão avisar, mesmo depois de o serviço
reiniciar.

## O assistente

O serviço hospeda a conversa do assistente (`packages/assistant-runtime`). A voz e o cérebro entram por duas portas:
`VoicePipeline` e `Brain`. No modo simulado, as duas são de roteiro e se dirigem por `POST /api/assistant/simulate` ou
por `pnpm sim:assistant`. No modo `native`, o serviço liga a voz de verdade (`packages/assistant-voice-pipeline`) ao
subir. Enquanto ela liga, o assistente fica `unavailable` com o motivo `voice_starting`. Se ela não ligar, o motivo diz o
que falta: `helper_missing` (rode `pnpm helper:build`), `voice_environment_missing` ou `models_missing` (rode
`pnpm voice:setup`) e `voice_start_failed` (veja o log do serviço). Um microfone que não manda som deixa o
assistente `unavailable` com `microphone_silent`, nunca ouvindo: a voz avisa pelo evento `microphone_health` da porta.
Sem o cérebro, o motivo é `no_brain`.

- **O botão Falar** abre o aperte-para-falar da voz pelo comando `talk` da porta. O atalho global do ajudante faz o
  mesmo, sem passar pelo serviço.
- **O volume** (`speechVolume`, de 0 a 1) vai para a voz pelo comando `volume`. Com a voz desligada (`voiceOn: false`)
  ou o volume em 0, o assistente não manda nada para sintetizar: a resposta fica só na legenda.
- **A janela nativa** abre a cara em `/assistant?surface=widget`, com o token no fragmento. Ela nasce recebendo
  cliques. O botão direito abre o menu: maximizar, tela cheia, tamanho compacto, sempre na frente, deixar os cliques
  passarem e esconder. O estado dela (`status.window`: disponível, visível, modo, tela cheia, tamanho e se os cliques
  passam) vem do ajudante.

- **Os ajustes** ficam em `settings.assistant` e mudam por `POST /api/settings` com `{ assistant: { … } }`, só com os
  campos que mudam. A lista está na seção 2 do `docs/plano-assistente.md`.
- **O arquivo do assistente** é `<pasta dos projetos>/.claude/assistant.md`, ou o `assistant.local.md` ao lado, que
  vale primeiro, ou o de `personaPath`. O cabeçalho traz `name`, `wake`, `voice`, `color`, `model`, `conversation`
  (`pinned`, `latest`, `new` ou o id de uma sessão), `runs` (`service` ou `terminal`) e os números da personalidade. O
  texto abaixo é a personalidade. O que o cabeçalho diz vence o ajuste guardado. A casa (`home`) guarda a memória e os
  cartões. O serviço lê de novo a cada
  fala e quando o arquivo muda. Um cabeçalho inválido mantém o último válido e grava o problema no evento.
- **O nível do som** sai por `GET /api/assistant/levels`, um WebSocket separado do canal de eventos. Cada mensagem é um
  `LevelsFrame` (`{ input, output, inputBands?, outputBands?, at }`, de 0 a 1), no máximo uma a cada 33 ms. As faixas
  são o espectro: 24 números (`LEVELS_BAND_COUNT`), do grave ao agudo, em mel de 80 Hz a 8 kHz. Ausentes ou vazias,
  a tela usa só `input` e `output`. Nada dele vai para o registro. Uma tela
  embutida abre com `?ticket=`, o mesmo bilhete de `POST /api/events/ticket`.

## Avisos dos hooks do terminal

`POST /hooks/observation` fica fora de `/api`. Ele não pede o cookie: pede o segredo dos hooks no cabeçalho
`x-crowd-control-hook`, recusa pedido com `Origin` e responde sempre 204, sem corpo. O que chega ali só muda o estado
das sessões do terminal (ADR-0022). Três cabeçalhos dizem de onde o hook vem:

| Cabeçalho | O que traz |
|---|---|
| `x-crowd-control-pid` | O processo do `claude` |
| `x-crowd-control-config-dir` | A pasta de configuração do `claude` (`CLAUDE_CONFIG_DIR`). Sem ele, a pasta desta máquina |
| `x-crowd-control-term-program` | O programa do terminal (`TERM_PROGRAM`), como `vscode` |

Um hook de uma pasta que não é projeto também vira sessão, sem projeto.

As rotas de loops e de diagnóstico respondem `available: false` quando o projeto não tem a skill correspondente. Se a
skill falha ou responde em outro formato, a rota devolve 502 e a tela mostra o erro. Ela nunca mostra dado velho como
se fosse novo.

## Eventos

`GET /api/events?after=<id>` abre um WebSocket. Cada mensagem é um `EventEnvelope` em JSON. O serviço envia primeiro os
eventos gravados depois de `after`, e segue com os novos. Quem não tem o cookie, como uma tela embutida no VS Code,
abre com `&ticket=<bilhete>`, de `POST /api/events/ticket`. O bilhete vale uma vez e vence em 30 segundos.

| Evento | O que registra |
|---|---|
| `project.registered`, `project.removed` | Um projeto entrou ou saiu. Sair leva as pendências e as sessões do terminal dele |
| `workspace.settings_changed` | Os ajustes inteiros, depois da mudança |
| `account.saved`, `account.removed`, `accounts.ordered` | Uma conta, a saída dela e a ordem de preferência |
| `account.usage_read` | As janelas de consumo de uma conta, como o `/usage` do Claude Code as mostra |
| `pendings.changed` | A lista inteira do que pede ação da pessoa num projeto |
| `waiting.dismissed`, `waiting.restored` | Um item que a pessoa deu como resolvido, com a assinatura do momento, e a volta dele |
| `loop.finished` | Um loop que terminou, por projeto: o título, a contagem, as datas e o link do relatório |
| `loop.changed` | O registro de um loop mudou no disco: o projeto e o nome do loop. O serviço vigia a pasta `.claude/loops` de cada projeto, espera 300 ms as escritas assentarem e confere de novo as pendências dos loops do projeto |
| `terminal.opened`, `terminal.closed` | A auditoria dos terminais: para que era, o comando, a pasta e como terminou |
| `setup.saved` | O setup gravou uma chave, a identidade ou uma nota: o nome e o arquivo, nunca o valor |
| `terminal.session_seen`, `terminal.session_closed` | Uma sessão do terminal, inteira, e a saída dela |
| `terminal.account_changed` | A extensão reabriu uma sessão em outra conta: de qual, para qual e por quê |
| `assistant.status_changed` | O estado do assistente, inteiro: `state` (`idle`, `listening`, `thinking`, `speaking`, `waiting`, `muted`, `handed_over`, `unavailable`), o motivo, o mudo, se o microfone está aberto, quem mais o usa, se está fora do horário, se a voz está abaixada, o modo do botão de falar, a sessão do ditado (`dictatingFor`), o terminal da conversa aberta (`handedOverTo`) e a janela nativa (`window`) |
| `assistant.dictation_heard` | A frase ditada para uma sessão: `{ sessionId, utteranceId, text }`. A extensão cola o texto no terminal dela, sem Enter |
| `assistant.caption` | Uma linha da legenda, nova ou atualizada pelo id: quem falou, o texto, quantos caracteres saíram em voz, se a voz foi cortada e como terminou (`open`, `done`, `failed`, `canceled`) |
| `assistant.persona_loaded` | A persona lida: o caminho, os números válidos e o problema do arquivo atual |
| `assistant.gate.*` | O portão: `proposed` (o item inteiro), `shown`, `read_out`, `decided`, `unclear`, `executed`, `refused`, `handed_off` e `expired` |
| `assistant.conversation_started` | O id da conversa do assistente, gravada no Claude Code |
| `assistant.handed_over`, `assistant.taken_back` | A conversa foi aberta num terminal, e voltou ao serviço: `session_ended`, `terminal_closed` ou `asked` |
| `assistant.asked_you` | O assistente pede à pessoa uma coisa que só ela faz |
| `assistant.secret_files_changed` | Registro antigo de quais projetos deixam o assistente ler os arquivos de segredo. Hoje isso mora no ajuste `secretFiles`; o serviço leva o último evento para o ajuste uma vez (ADR-0038) |
| `assistant.command_requested`, `assistant.command_claimed`, `assistant.command_finished` | O canal de comandos: o comando (`type_into_session`, `focus_terminal` ou `open_session` com `projectId`, `directory`, `request` e `accountId`) com o prazo, a janela que pegou, e o fim (`done`, `failed` ou `expired`) |

Um banco gravado por uma versão anterior abre do mesmo jeito. O evento de um tipo que esta versão não conhece é pulado
ao ler, e o campo que deixou de existir é ignorado.

O painel e o serviço aplicam cada evento com `applyToWorkspace`, de `packages/core`.

## O que vem em `GET /api/workspace`

- **`settings`:** `assistant` (os ajustes do assistente), `alertsEnabled` (os avisos tocam ou não), `sourceWatchMinutes` (de quanto em quanto tempo as fontes
  são lidas; 10 por padrão, 0 desliga), `accountSwitching` (`automatic` e `sessionThreshold`, a marca da sessão de 5
  horas), `skillsPython` (o Python das skills) e `projectsFolder` (onde o navegador de pastas começa). Os dois últimos
  só mudam pelas rotas da máquina.
- **`projects`:** os projetos registrados, por id.
- **`accounts` e `accountOrder`:** as contas e a ordem de preferência. A conta desta máquina vem primeiro até a pessoa
  mudar. `accountInUse`, de `packages/core`, diz qual conta vale agora: a primeira da ordem com folga.
- **`limits`:** a última leitura de cada janela de consumo, por conta. `five_hour` é a sessão de 5 horas, `seven_day`
  a semana, e `model:<nome>` a janela de um modelo. O serviço lê ao subir, a cada 5 minutos e em
  `POST /api/accounts/:accountId/check`.
- **`pendings`:** por projeto, o que pede ação da pessoa: revisão pedida, thread aberta, mudança pedida, pipeline que
  falhou, conflito, revisão pronta para mesclar, card rejeitado, card atrás do código, loop pausado com pergunta, loop
  que terminou e fonte fora do ar. O vigia confere os loops a cada minuto e as fontes a cada `sourceWatchMinutes`.
  Um loop que terminou há menos de 10 minutos é gravado em `loop.finished` e fica na lista enquanto continuar
  concluído.
- **`dismissed`:** os itens que a pessoa deu como resolvidos, com a assinatura. Se o item mudar, ele volta sozinho.
- **`assistant`:** a vista do assistente, montada pelos eventos `assistant.*`: o estado, as últimas 30 legendas, a
  persona e os itens que esperam autorização. Um banco de antes do assistente lê com a vista inicial.
- **`terminals`:** as sessões do terminal, por id. O id é o da sessão do Claude Code, o que `claude --resume` recebe.
  Cada uma traz o estado (`working`, `waiting`, `idle`, `failed`, `unknown`), o título, o projeto (`projectId`, `null`
  para pasta de fora dos projetos), a pasta em que o `claude` roda (`directory`), os subagentes, a espera (`waiting`,
  com o tipo, a ferramenta, o texto e as opções) e a última atividade. Também traz, quando o hook diz: `pid`, o
  processo do `claude`; `configDirectory`, a pasta de configuração (`null` para a desta máquina); `accountId`, a conta
  dessa pasta (`null` para uma pasta que não é de conta nenhuma); `termProgram`, o programa do terminal; e
  `accountChange`, a última troca de conta que a extensão fez, com o motivo e a hora. Tirar um projeto deixa as
  sessões dele sem projeto.

Cada pendência nova toca o aviso do sistema uma vez, e uma sessão do terminal que espera 10 segundos também
([ADR-0015](decisions/adr-0015-avisos-que-chamam-a-pessoa.md)). Quando nenhuma conta tem folga para um projeto com
sessão aberta, o aviso toca uma vez, e só volta a tocar depois que isso deixou de ser verdade. Com `alertsEnabled`
desligado, nada toca.

## A conta das sessões do terminal

As regras ficam em funções puras de `packages/core`, que a extensão e o serviço usam
([ADR-0018](decisions/adr-0018-varias-contas-e-troca-automatica.md), item 8 da ADR-0029):

| Função | Diz |
|---|---|
| `leaveReasonOf(limits, now, policy)` | Por que sair de uma conta: `session_near_limit` (sessão de 5 horas na marca), `weekly_limit` (semana atingida), `usage_credits` (gastando créditos de uso) ou `limit_reached` (outro limite atingido). `null` quando a conta tem folga. Um limite sem hora de volta prende a conta por uma hora |
| `accountForProject(state, projectId, now)` | A conta que vale para um projeto: a primeira da ordem que está ligada, pode trabalhar no projeto e tem folga. Para `projectId: null`, só conta que vale para qualquer projeto. `null` quando nenhuma tem folga |
| `accountMoveFor(state, session, now)` | Se a sessão sai da conta: `{ fromAccountId, toAccountId, reason, when }`. `when` é `turn_end` enquanto ela trabalha, espera a pessoa ou tem subagente rodando, e `now` quando está pronta, ou quando falhou com a conta no limite. `null` quando a conta ainda tem folga (a conta preferida que voltou serve só para terminal novo), com a troca desligada, sem outra conta com folga para o projeto, ou com a conta da sessão desconhecida |
| `everyAccountAtLimit(state, now)` | `{ projectIds, firstBackAt }` quando nenhuma conta tem folga para um projeto com sessão aberta, com a hora em que a primeira volta. `null` no resto |

Quando um turno termina, o serviço lê o consumo da conta daquela sessão, no máximo uma vez por minuto por conta. A
leitura de 5 em 5 minutos continua.

## Configuração do serviço

| Variável | Para quê | Padrão |
|---|---|---|
| `CROWD_CONTROL_PORT` | A porta do serviço | 4317 |
| `CROWD_CONTROL_HOME` | A pasta dos dados: banco, token e pastas das contas | `~/.crowd-control` |
| `CROWD_CONTROL_ENGINE` | `claude-code`, ou `scripted` para o modo simulado: nenhuma rede e nenhum Agent SDK. As contas respondem com dados de mentira | `claude-code` |
| `CROWD_CONTROL_SYSTEM_ALERTS` | `off` cala o som e a notificação do sistema | ligado |
| `CROWD_CONTROL_BROWSE_ROOT` | A pasta em que o navegador de pastas começa | A pasta do usuário |
| `CROWD_CONTROL_DEV_ORIGINS` | Origens extras aceitas, para as telas em modo de desenvolvimento | nenhuma |
| `CROWD_CONTROL_PYTHON` | O Python que roda os scripts das skills e a ponte do loop (ADR-0017) | `python3` |
| `CROWD_CONTROL_SOURCE_WATCH` | `off` desliga o vigia das fontes | ligado |
| `CROWD_CONTROL_ASSISTANT` | `scripted` para a voz e o cérebro de roteiro, `native` para os de verdade. Sem eles instalados, o assistente fica indisponível | Segue `CROWD_CONTROL_ENGINE`: `scripted` com o motor simulado, `native` no resto |
| `CROWD_CONTROL_PERSONAL_SKILLS` | A pasta das skills pessoais | `~/.claude/skills` |
| `CLAUDE_CONFIG_DIR` | A pasta do Claude Code: o `settings.json` dos hooks e as conversas | `~/.claude` |

O Python escolhido na configuração da máquina vence `CROWD_CONTROL_PYTHON`. A pasta dos projetos escolhida lá vence
`CROWD_CONTROL_BROWSE_ROOT`.

Enquanto roda, o serviço deixa `service.json` na pasta de dados, com o pid, a porta e a hora em que subiu. Quem quer
usar o serviço no ar confere esse arquivo para saber se ele é o desta instalação.

## Entrada

Uma tela embutida num painel do VS Code recebe o token no fragmento do endereço e o manda em
`Authorization: Bearer <token>`. As respostas trazem `Content-Security-Policy: frame-ancestors 'self' vscode-webview: vscode-file://vscode-app`:
as telas só abrem dentro de um painel do VS Code ou do próprio serviço.

`GET /auth?token=<token>` grava o cookie e redireciona para `/`. O token aparece no terminal quando o serviço sobe e
fica no arquivo `token` da pasta de dados, que só o dono abre.
