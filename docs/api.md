# API do serviço local

O contrato tipado está em `packages/protocol`. Este documento lista os endereços. Toda rota fica em `/api`, exige o
cookie da instalação e devolve JSON. Erro devolve `{ error, message }` com o código HTTP correspondente.

## Consultas

| Rota | Devolve |
|---|---|
| `GET /api/info` | `ServerInfo`: versão do protocolo, versão do Claude Code, o último evento e `webBuildId`, a marca da versão da tela que o serviço serve. A tela aberta compara essa marca e pede para recarregar quando ela muda |
| `GET /api/workspace` | `WorkspaceState` (`packages/core`): projetos, sessões, pedidos e pendências abertas |
| `GET /api/sessions/:sessionId/events?after=<id>` | `{ events: EventEnvelope[] }`: os eventos daquela sessão, em ordem |
| `GET /api/directories?path=<pasta>` | `DirectoryListing`: as subpastas, para escolher um projeto. Sem `path`, a pasta do usuário |
| `GET /api/attachments/:attachmentId` | O arquivo do anexo, com o tipo dele |
| `GET /api/projects/:projectId/conversations` | `ConversationList`: as conversas do Claude Code na pasta do projeto, da mais recente para a mais antiga |
| `GET /api/projects/:projectId/loops` | `LoopsResponse`: os loops do projeto, do mais recente para o mais antigo, com a contagem de itens. `available: false` quando o projeto não tem a skill do loop |
| `GET /api/projects/:projectId/skills` | `SkillsResponse`: as skills do projeto e as pessoais, com nome e descrição. A cópia pessoal vence a do projeto |
| `GET /api/projects/:projectId/work` | `WorkResponse`: a última coleta de afazeres do projeto, ou `snapshot: null` antes da primeira |
| `GET /api/projects/:projectId/work/board` | `BoardRulesResponse`: as colunas do board, as que estão fechadas e por quê, e como a skill move um card neste projeto |
| `GET /api/projects/:projectId/permission-policy` | `PermissionPolicy`: o modo inicial e as regras de negação de `.claude/crowd-control.json`, e o que nele não valeu |
| `GET /api/projects/:projectId/adapter` | `AdapterResponse`: o `.claude/projeto.json` do projeto, a versão dele e o esquema que as skills trazem |
| `GET /api/projects/:projectId/work/actions` | `WorkActionsResponse`: as ações de `.claude/crowd-control.json`, e o que nele não foi entendido |
| `GET /api/projects/:projectId/work/items/:key` | `WorkItemResponse`: o card lido no board agora, com as revisões, o registro de entregas e os entregáveis das sessões que o citam. `fromTheBoard: false` quando o board não respondeu e vale a última coleta |
| `GET /api/projects/:projectId/work/items/:key/hours` | `WorkItemHours`: as horas já lançadas no card, com o id de cada lançamento, e `canDelete`: se a skill de horas do projeto sabe apagar |
| `GET /api/projects/:projectId/deliveries` | `DeliveriesResponse`: a última medição das entregas em voo. Não mede nada |
| `GET /api/projects/:projectId/loops/:scope` | `LoopResponse`: o registro de um loop. `loopFlow`, de `packages/core`, transforma em fluxo |
| `GET /api/observation` | `ObservationStatus`: se os hooks do terminal estão gravados, o arquivo, o texto exato que entra (`adds`), quantos hooks da pessoa ficam, onde fica o segredo e a cópia, a versão do Claude Code e o último aviso. Nunca o resto do arquivo |
| `GET /api/terminal-sessions/:terminalId/events` | `{ events }`: a conversa de uma sessão do terminal que o painel acompanha, lida pela API do SDK. 404 para outra |
| `GET /api/projects/:projectId/heavy-work` | `HeavyWorkResponse`: os comandos pesados que o projeto declara, e o problema do arquivo, se houver |
| `GET /api/projects/:projectId/worktrees` | `WorktreesResponse`: as worktrees, com branch, estado, arquivos sem commit, último commit, criação e as sessões do painel em cada uma |
| `GET /api/projects/:projectId/setup` | `SetupDetailsResponse`: as chaves que o projeto pede (nome, de onde obter, se está gravada, se tem padrão), a identidade e as notas em conflito. Diz se o git ignora cada arquivo. Nunca traz um valor |
| `GET /api/projects/:projectId/connections` | `ConnectionsResponse`: a última prova das fontes, ou `checkedAt: null` antes da primeira |
| `GET /api/terminals` | `{ openings }`: a auditoria do terminal, da abertura mais nova para a mais antiga |
| `GET /api/projects/:projectId/sources` | `ProjectSources`: os conectores que valem para o projeto, o estado de cada fonte e os itens da última leitura, no formato comum. Não lê a fonte |
| `GET /api/plan` | `PlanResponse`: o plano (dias e estimativas), os itens de todas as fontes de todos os projetos, com o tempo trabalhado em cada um, e o tempo típico de um card por projeto. `planLayout`, de `packages/core`, monta os dias |
| `GET /api/summary?since=<momento>` | `MeetingSummary`: o que andou desde `since` (no máximo um mês), o que espera e quem, o que trava e o que roda agora |
| `GET /api/projects/:projectId/work/items/:key/hours/cards` | `HoursCardsResponse`: o card de horas sugerido, os que a skill acha pela chave e o tempo medido desde o último lançamento |

## Comandos

| Rota | Corpo | Devolve |
|---|---|---|
| `POST /api/projects` | `RegisterProjectBody` | `{ project }` |
| `DELETE /api/projects/:projectId` | — | 204 |
| `POST /api/requests` | `CreateRequestBody` | `CreateRequestResponse` |
| `POST /api/sessions/:sessionId/interrupt` | — | 204 |
| `POST /api/sessions/:sessionId/permission-mode` | `SetPermissionModeBody` | 204 |
| `POST /api/sessions/:sessionId/engine` | `SetEngineBody`: o nome de um perfil, ou um modelo e um esforço | 204 |
| `POST /api/attention/:attentionId/resolve` | `ResolveAttentionBody` | 204 |
| `POST /api/projects/:projectId/conversations/adopt` | `AdoptConversationBody` | `AdoptConversationResponse` |
| `POST /api/projects/:projectId/work/refresh` | — | `WorkResponse`: roda a coleta da skill de fila e devolve cards, colunas do board e revisões abertas. Cada fonte diz se respondeu, se não está configurada ou se falhou |
| `POST /api/projects/:projectId/loops/:scope/items/:itemNumber` | `MarkLoopItemBody`: `done`, `open` ou `dropped` | `LoopResponse`, com o registro depois da mudança. 400 quando o loop está rodando ou a skill recusa |
| `POST /api/projects/:projectId/loops/:scope/status` | `SetLoopStatusBody`: `done` ou `paused` | `LoopResponse`. Dá o loop como concluído, ou o reabre como pausado |
| `POST /api/projects/:projectId/loops/:scope/pause` | `PauseLoopBody`: a pergunta que o loop espera, numa linha | `LoopResponse` |
| `POST /api/projects/:projectId/loops/:scope/resume` | — | `LoopResponse`. Volta o registro a rodando. Não inicia agente |
| `POST /api/projects/:projectId/loops/:scope/mode` | `SetLoopModeBody`: um dos `modes` do registro | `LoopResponse`. As três recusam com 400 quando o loop está rodando ou a skill recusa |
| `POST /api/projects/:projectId/work/items/:key/move/check` | `MoveCardBody`: de onde e para onde | `MoveCheck`: se o passo existe, pelo ensaio da skill. Não escreve nada |
| `POST /api/projects/:projectId/work/items/:key/move` | `MoveCardBody` | `MoveOutcome`: `moved`, `stopped` (parou no meio do caminho) ou `refused`, com o código e o motivo da skill. O estado devolvido é o relido no board. Escreve no board: a tela só chama depois do sim da pessoa |
| `POST /api/projects/:projectId/sources/sync` | — | `ProjectSources`: lê de novo cada fonte do projeto. Uma fonte que falha guarda os itens da leitura anterior, com o erro |
| `POST /api/plan/sync` | — | `PlanResponse`: lê de novo as fontes de todos os projetos |
| `POST /api/plan/day` | `OrderPlanDayBody`: o dia (ou `null`, para tirar do plano) e a ordem das chaves | `PlanResponse`. As chaves que entram num dia saem de qualquer outro. Grava `plan.day_ordered` |
| `POST /api/plan/estimate` | `EstimatePlanItemBody`: a chave e os minutos, ou `null` | `PlanResponse`. Grava `plan.estimated` |
| `POST /api/projects/:projectId/work/items/:key/hours/preview` | `HoursEntryBody`: o card de horas, as horas, a descrição e o início | `HoursPreview`: o que a skill enviaria, pelo `--dry-run`, e o que já está lançado, com o id da conferência e `canDelete`. Não escreve nada |
| `POST /api/projects/:projectId/work/items/:key/hours/log` | `LogHoursBody`: o mesmo corpo e o id da conferência | `HoursLogged`: se a skill achou o lançamento ao reler. Escreve no controle de horas: recusa sem conferência, com dados diferentes, ou pela segunda vez. Grava `hours.logged` |
| `POST /api/projects/:projectId/work/items/:key/hours/entries/:entryId/delete-preview` | `HoursDeletionBody`: o card de horas | `HoursDeletionPreview`: o lançamento como a skill o lê, pelo `delete --dry-run`, com o id da conferência. Não apaga nada. 400 com as palavras da skill quando o lançamento não está entre os seus lançamentos do card, ou quando a skill ainda não sabe apagar |
| `POST /api/projects/:projectId/work/items/:key/hours/entries/:entryId/delete` | `DeleteHoursBody`: o id da conferência | `HoursDeleted`: se a skill deixou de achar o lançamento ao reler o card. Apaga no controle de horas: recusa sem conferência, com a conferência de outro lançamento, de outro card ou de outro projeto, pela segunda vez, ou depois de 15 minutos. Grava `hours.deleted` |
| `POST /api/triage` | `TriageBody`: o texto e os anexos de um pedido | `TriageSuggestion`: o projeto sugerido (ou `null`), o motivo e o custo. Roda uma sessão do Claude Code só de leitura. Grava `triage.finished` |
| `POST /api/projects/:projectId/deliveries/measure` | — | `DeliveriesResponse`: roda a medição da skill, que lê a hospedagem, roda `git fetch` e grava o registro local |
| `GET /api/projects/:projectId/timings` | — | `{ timings }`: quanto cada tipo de agente e cada comando longo levou neste projeto, com o tempo típico, o menor, o maior e quantas rodadas |
| `POST /api/waiting/dismiss` | `{ key }` | 204: a pendência sai da lista até mudar. `key` é `<projeto>:<id>` para pendência de fonte (`pendingKey`), ou o id do item do painel |
| `POST /api/waiting/restore` | `{ key }` | 204: a pendência volta para a lista |
| `GET /api/deliverables/:toolUseId` | — | O arquivo que um agente entregou naquela chamada. Só serve entrega registrada; página e desenho abrem sem poder rodar script (ADR-0019) |
| `POST /api/projects/:projectId/pendings/check` | — | `{ pendings }`: confere agora as fontes e os loops do projeto e devolve o que pede ação da pessoa |
| `POST /api/projects/:projectId/setup-check` | — | `SetupResponse`: roda o diagnóstico da skill de setup. Devolve o que falta, o conserto de cada item e o nome das chaves, nunca o valor |
| `POST /api/projects/:projectId/adapter/preview` | `AdapterDraftBody`: `{ values }` | `AdapterPreview`: o texto exato que seria gravado, as chaves que ficam como estão e o que não segue o esquema. Não escreve nada |
| `POST /api/projects/:projectId/adapter` | `WriteAdapterBody`: `{ values, version }` | `AdapterWritten`: o texto gravado e a versão nova. 409 se o arquivo mudou desde a versão lida, 400 se não segue o esquema ou se não há esquema. A tela só chama depois da confirmação |
| `POST /api/accounts` | `AddAccountBody`: o nome da conta | `AccountResponse`: a conta e o comando que a pessoa roda para entrar nela |
| `POST /api/accounts/:accountId` | `UpdateAccountBody`: nome, ligada ou não, e os projetos em que pode trabalhar | `{ account }` |
| `POST /api/accounts/order` | `OrderAccountsBody`: os ids na ordem de preferência | `{ accountIds }` |
| `POST /api/accounts/:accountId/check` | — | `AccountResponse`: quem está logado naquela conta, ou `identity: null`. Também lê o consumo da conta e grava `account.usage_read` |
| `DELETE /api/accounts/:accountId` | — | 204. A conta desta máquina não se remove |
| `POST /api/settings` | `SettingsBody`, com só os campos que mudam | `{ settings }` |
| `POST /api/alerts/test` | — | 204 |
| `POST /api/observation/install` | `{ fingerprint }`, a impressão do arquivo mostrado | `ObservationStatus`. 400 se o arquivo mudou, se não está no formato esperado ou se o Claude Code é velho demais |
| `POST /api/observation/uninstall` | `{ fingerprint }` | `ObservationStatus`. Devolve o arquivo original quando ninguém mexeu nele; senão, tira só os hooks do painel |
| `POST /api/sessions/:sessionId/resume` | — | `CreateRequestResponse`. Só para sessão parada ou que falhou. Sem conversa ainda, manda de novo o último pedido |
| `POST /api/requests/:requestId/leave-line` | — | 204. Tira da fila um pedido que espera vaga |
| `POST /api/projects/:projectId/worktrees/prune-plan` | — | `PruneResponse`: o que o `prune_worktrees.py` da skill tiraria, sem tirar nada |
| `POST /api/projects/:projectId/worktrees/prune` | `{ paths }`, o que a pessoa confirmou | `PruneResponse`. 400 se a lista do que sai mudou desde a confirmação |
| `POST /api/projects/:projectId/sessions` | `{ worktree }`, o caminho de uma worktree do projeto | `{ sessionId }`: uma sessão nova, parada, nessa pasta. Nenhum agente começa |
| `POST /api/projects/:projectId/setup/keys/:name` | `{ value }` ou `{ useDefault: true }` | 204. Grava a chave no arquivo de ambiente do projeto, com 0600. 400 quando o git não ignora o arquivo ou o valor não é uma linha; 404 para chave que o projeto não pede. A recusa nunca repete o valor |
| `POST /api/projects/:projectId/setup/identity` | `{ login, emails }` | 204. Mescla em `.claude/projeto.local.json` |
| `POST /api/projects/:projectId/setup/notes` | `{ line, text, decision }`: `remove` ou `move` | 204. Recusa se a linha mudou desde a leitura |
| `POST /api/projects/:projectId/connections/check` | — | `ConnectionsResponse`: roda a coleta da skill de fila com as fontes do projeto. Cada fonte vem com o estado e, quando falhou, o conserto: a chave que falta, a chave recusada ou o certificado |
| `POST /api/machine-check` | — | `MachineCheck`: o Claude Code, os Pythons achados, a pasta dos projetos e as subpastas com adaptador |
| `POST /api/machine/python` | `{ path }` | `{ settings }`. Só aceita um Python que a conferência achou e que serve às skills |
| `POST /api/machine/projects-folder` | `{ path }` | `{ settings }`. A pasta em que o navegador de pastas começa |
| `POST /api/terminals` | `{ purpose }`: `account_login` com `accountId`, ou `setup_fix` com `projectId` e `item` | `OpenedTerminal`: o id, o comando e a pasta. O comando nasce no serviço; a tela nunca manda um |

O terminal abre em `GET /api/terminals/:terminalId/socket?columns=<n>&rows=<n>`, um WebSocket. O id vale uma vez e
por 30 segundos. A tela manda `{ type: 'input', data }` e `{ type: 'resize', size }`; o serviço manda
`{ type: 'output', data }` e, no fim, `{ type: 'exit', exitCode }`. Fechar o WebSocket encerra o comando.

## Avisos dos hooks do terminal

`POST /hooks/observation` fica fora de `/api`. Ele não pede o cookie: pede o segredo dos hooks no cabeçalho
`x-crowd-control-hook`, recusa pedido com `Origin` e responde sempre 204, sem corpo. O cabeçalho `x-crowd-control-pid`
traz o processo do `claude`. O que chega ali só muda o estado das sessões do terminal (ADR-0022).

As rotas de skills, afazeres, loops e diagnóstico respondem `available: false` quando o projeto não tem a skill
correspondente. Se a skill falha ou responde em outro formato, a rota devolve 502 e a tela mostra o erro. Ela nunca
mostra dado velho como se fosse novo.

Um pedido leva os anexos em base64, no próprio corpo. Mandar uma mensagem numa sessão que já existe é um pedido com
`target: { kind: 'session', sessionId }`.

## Eventos

`GET /api/events?after=<id>` abre um WebSocket. Cada mensagem é um `EventEnvelope` em JSON, de qualquer sessão. O
serviço envia primeiro os eventos gravados depois de `after`, e segue com os novos.

Com `&live=1`, o mesmo WebSocket envia também quadros ao vivo (`LiveFrame`), que não têm `id` e não são gravados: o
texto de uma mensagem enquanto ela é escrita, e o que o motor está fazendo naquele instante (compactando, pensando,
rodando uma ferramenta, tentando de novo uma chamada).

As contas, a ordem delas e a última leitura de cada limite, por conta, vêm em `GET /api/workspace` (`accounts`,
`accountOrder` e `limits`). `session.account_changed` registra cada troca de conta de uma sessão, com o motivo. Um
turno que parou no limite e continuou em outra conta termina com `outcome: 'usage_limit'`. O aviso
`accounts_exhausted` aparece quando todas as contas estão no limite, com a hora em que a primeira volta.

`account.usage_read` traz as janelas de consumo de uma conta, como o `/usage` do Claude Code as mostra, e atualiza
`limits`: `five_hour` é a sessão de 5 horas, `seven_day` a semana, e `model:<nome>` a janela de um modelo. O serviço
lê a cada 5 minutos e em `POST /api/accounts/:accountId/check`.

`plan.day_ordered` guarda a ordem de um dia do plano, e `plan.estimated` o número da pessoa para um item. O plano é a
dobra desses eventos, por `applyToPlan`, de `packages/core`.

`hours.logged` registra cada lançamento de horas feito pelo formulário: o projeto, o card, o card de horas, as horas, a
descrição e se a skill achou o lançamento ao reler. `hours.deleted` registra cada lançamento apagado pelo painel: os
mesmos campos, o id e a hora do lançamento, e se a skill deixou de achá-lo ao reler. `triage.finished` registra cada triagem: o projeto sugerido, o
custo e a duração. O texto do pedido não vai para o evento.

`board.card_moved` registra cada card movido pelo painel: o projeto, o card, de onde, para onde, onde ficou e se
chegou. Um card que a skill recusou mover não gera evento.

`session.estimated` é o que o agente disse que falta para o pedido acabar. `sessions[id].estimate` traz os minutos, a
nota e a hora prevista. Ela some quando a sessão fica ociosa, parada ou com erro.

`waiting.dismissed` guarda a assinatura do item no momento em que a pessoa o deu como resolvido. Se o item mudar
(outra thread, outro texto), ele volta sozinho. Se sumir da fonte e voltar, também.

`terminal.opened` e `terminal.closed` são a auditoria do terminal: para que era, o comando, a pasta e como terminou
(`exited`, `panel_closed` ou `service_stopped`). Ficam no fluxo `terminals`. `setup.saved` diz que o assistente
gravou uma chave, a identidade ou uma nota: o nome e o arquivo, nunca o valor.

`loop.finished` registra, na sessão que encerrou um loop, o título, a contagem de itens, as datas e o link do
relatório. A conversa ganha um cartão de conclusão.

`agent.observed` traz o que o motor confirmou de um agente: o modelo, o esforço e, quando o agente foi lançado sem
tipo, o tipo que o motor resolveu (`agentType`). A regra de qual valor aparece está em `docs/motor-claude-code.md`.

`turn.finished.costUsd` é o que aquele turno acrescentou, não o total da conversa. O total é a soma, e vem em
`sessions[id].costUsd`. Um turno que termina com um agente lançado ainda rodando não fecha o pedido: o pedido segue
`running`, a sessão segue `working`, e o painel não chama a pessoa. O pedido fecha no fim do turno que vem depois.

O que pede ação da pessoa fora dos agentes vem em `pendings`, por projeto, em `GET /api/workspace`: revisão pedida,
thread aberta, mudança pedida, pipeline que falhou, conflito, revisão pronta para mesclar, card rejeitado, card atrás
do código, loop pausado e fonte fora do ar. O evento `pendings.changed` troca a lista inteira de um projeto. O vigia
do serviço confere os loops a cada minuto e as fontes a cada `sourceWatchMinutes` das configurações (10 por padrão, 0
desliga). `background.started` e `background.finished` dizem o que uma sessão deixou rodando em segundo plano.

Uma pendência (`AttentionItem`) traz em `reason` o motivo que o motor deu para pedir. O evento
`session.instructions_loaded` lista cada arquivo de instrução que a sessão carregou. O aviso `mode_not_applied`
aparece quando o motor não aplicou o modo de permissão pedido.

O painel aplica cada evento com as funções de `packages/core`: `applyToWorkspace` para o estado geral e
`applyToTranscript` para a sessão aberta. O serviço usa as mesmas funções para montar `GET /api/workspace`.

As sessões do terminal vêm em `terminals`, em `GET /api/workspace`. `terminal.session_seen` traz a sessão inteira:
estado (`working`, `waiting`, `idle`, `failed`, `unknown`), título, projeto, pasta, subagentes, a espera
(`waiting`, com o tipo, a ferramenta, o texto e as opções) e a última atividade. `terminal.session_closed` a tira.

O trabalho pesado vem em `heavyWork`. `heavy.queued` diz que um comando espera a vez, `heavy.started` que ele roda, e
`heavy.finished` que a vaga voltou. Cada um traz o comando, o nome que o projeto deu e os recursos. O custo de cada
hora fica em `costs`, por projeto, por cerca de duas semanas, para o custo da semana no início.

Um pedido que espera vaga nasce com `request.created.inLine` e fica no estado `queued`. `maxAgentsAtOnce`, nas
configurações, é o teto de agentes da máquina; `null` tira o teto. Uma sessão aberta numa worktree traz
`session.started.directory`.

## Configuração do serviço

| Variável | Para quê | Padrão |
|---|---|---|
| `CROWD_CONTROL_PORT` | A porta do serviço | 4317 |
| `CROWD_CONTROL_HOME` | A pasta dos dados: banco, anexos e token | `~/.crowd-control` |
| `CROWD_CONTROL_ENGINE` | `claude-code`, ou `scripted` para o motor simulado dos testes | `claude-code` |
| `CROWD_CONTROL_SYSTEM_ALERTS` | `off` cala o som e a notificação do sistema | ligado |
| `CROWD_CONTROL_BROWSE_ROOT` | A pasta em que o navegador de pastas começa | A pasta do usuário |
| `CROWD_CONTROL_DEV_ORIGINS` | Origens extras aceitas, para o painel em modo de desenvolvimento | nenhuma |
| `CROWD_CONTROL_PYTHON` | O Python que roda os scripts das skills e a ponte do loop (ADR-0017) | `python3` |
| `CROWD_CONTROL_SOURCE_WATCH` | `off` desliga o vigia das fontes | ligado |
| `CROWD_CONTROL_PERSONAL_SKILLS` | A pasta das skills pessoais | `~/.claude/skills` |
| `CLAUDE_CONFIG_DIR` | A pasta do Claude Code: o `settings.json` dos hooks e as conversas | `~/.claude` |
| `CROWD_CONTROL_TERMINAL_SHELL` | O shell que roda os comandos do terminal embutido | `SHELL` |

O Python escolhido na configuração da máquina vence `CROWD_CONTROL_PYTHON`. A pasta dos projetos escolhida lá vence
`CROWD_CONTROL_BROWSE_ROOT`.

Enquanto roda, o serviço deixa `service.json` na pasta de dados, com o pid e a porta. A casca de aplicativo usa esse
arquivo para saber se o serviço no ar é o dela.

## Entrada

`GET /auth?token=<token>` grava o cookie e redireciona para `/`. O token aparece no terminal quando o serviço sobe.
