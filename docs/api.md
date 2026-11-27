# API do serviço local

O contrato tipado está em `packages/protocol`. Este documento lista os endereços. Toda rota fica em `/api`, exige o
cookie da instalação e devolve JSON. Erro devolve `{ error, message }` com o código HTTP correspondente.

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

## Comandos

| Rota | Corpo | Devolve |
|---|---|---|
| `POST /api/projects` | `RegisterProjectBody` | `{ project }`. A mesma pasta registrada de novo devolve o projeto que já existe |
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
| `POST /api/terminals/:terminalId/closed` | `CloseTerminalBody`: `{ end: 'exited', exitCode }` ou `{ end: 'panel_closed' }` | 204. Grava `terminal.closed`. 404 para terminal que não foi aberto, 400 para o que já terminou |

## O terminal

O serviço não roda nenhum processo. A tela pede a abertura em `POST /api/terminals` e recebe o id. Quem abre o
terminal, a extensão do VS Code, busca o comando por esse id em `GET /api/terminals/:terminalId`, roda-o na pasta
indicada e, no fim, diz como terminou em `POST /api/terminals/:terminalId/closed`. O comando de login já traz a pasta
da conta (`CLAUDE_CONFIG_DIR='<pasta>' claude`); a conta desta máquina entra com `claude`.

Uma abertura que ninguém busca em 30 segundos termina como `never_fetched`. Ao parar, o serviço encerra do mesmo jeito
as que ainda esperavam. Uma abertura já buscada segue sem fim até a extensão avisar, mesmo depois de o serviço
reiniciar.

## Avisos dos hooks do terminal

`POST /hooks/observation` fica fora de `/api`. Ele não pede o cookie: pede o segredo dos hooks no cabeçalho
`x-crowd-control-hook`, recusa pedido com `Origin` e responde sempre 204, sem corpo. O cabeçalho `x-crowd-control-pid`
traz o processo do `claude`. O que chega ali só muda o estado das sessões do terminal (ADR-0022).

As rotas de loops e de diagnóstico respondem `available: false` quando o projeto não tem a skill correspondente. Se a
skill falha ou responde em outro formato, a rota devolve 502 e a tela mostra o erro. Ela nunca mostra dado velho como
se fosse novo.

## Eventos

`GET /api/events?after=<id>` abre um WebSocket. Cada mensagem é um `EventEnvelope` em JSON. O serviço envia primeiro os
eventos gravados depois de `after`, e segue com os novos.

| Evento | O que registra |
|---|---|
| `project.registered`, `project.removed` | Um projeto entrou ou saiu. Sair leva as pendências e as sessões do terminal dele |
| `workspace.settings_changed` | Os ajustes inteiros, depois da mudança |
| `account.saved`, `account.removed`, `accounts.ordered` | Uma conta, a saída dela e a ordem de preferência |
| `account.usage_read` | As janelas de consumo de uma conta, como o `/usage` do Claude Code as mostra |
| `pendings.changed` | A lista inteira do que pede ação da pessoa num projeto |
| `waiting.dismissed`, `waiting.restored` | Um item que a pessoa deu como resolvido, com a assinatura do momento, e a volta dele |
| `loop.finished` | Um loop que terminou, por projeto: o título, a contagem, as datas e o link do relatório |
| `terminal.opened`, `terminal.closed` | A auditoria dos terminais: para que era, o comando, a pasta e como terminou |
| `setup.saved` | O setup gravou uma chave, a identidade ou uma nota: o nome e o arquivo, nunca o valor |
| `terminal.session_seen`, `terminal.session_closed` | Uma sessão do terminal, inteira, e a saída dela |

Um banco gravado por uma versão anterior abre do mesmo jeito. O evento de um tipo que esta versão não conhece é pulado
ao ler, e o campo que deixou de existir é ignorado.

O painel e o serviço aplicam cada evento com `applyToWorkspace`, de `packages/core`.

## O que vem em `GET /api/workspace`

- **`settings`:** `alertsEnabled` (os avisos tocam ou não), `sourceWatchMinutes` (de quanto em quanto tempo as fontes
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
- **`terminals`:** as sessões do terminal, por id: estado (`working`, `waiting`, `idle`, `failed`, `unknown`), título,
  projeto, pasta, subagentes, a espera (`waiting`, com o tipo, a ferramenta, o texto e as opções) e a última
  atividade.

Cada pendência nova toca o aviso do sistema uma vez, e uma sessão do terminal que espera 10 segundos também
([ADR-0015](decisions/adr-0015-avisos-que-chamam-a-pessoa.md)). Com `alertsEnabled` desligado, nada toca.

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
| `CROWD_CONTROL_PERSONAL_SKILLS` | A pasta das skills pessoais | `~/.claude/skills` |
| `CLAUDE_CONFIG_DIR` | A pasta do Claude Code: o `settings.json` dos hooks e as conversas | `~/.claude` |

O Python escolhido na configuração da máquina vence `CROWD_CONTROL_PYTHON`. A pasta dos projetos escolhida lá vence
`CROWD_CONTROL_BROWSE_ROOT`.

Enquanto roda, o serviço deixa `service.json` na pasta de dados, com o pid, a porta e a hora em que subiu. Quem quer
usar o serviço no ar confere esse arquivo para saber se ele é o desta instalação.

## Entrada

`GET /auth?token=<token>` grava o cookie e redireciona para `/`. O token aparece no terminal quando o serviço sobe e
fica no arquivo `token` da pasta de dados, que só o dono abre.
