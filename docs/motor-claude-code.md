# O motor: Claude Code

O Crowd Control não tem agente próprio. Todo agente que ele mostra é uma sessão do Claude Code. Este documento explica como a
Crowd Control dirige o Claude Code por fora e como isso preserva o poder do terminal.

Os fatos abaixo vêm da documentação oficial, conferida em 25/11/2026. Os links estão no fim. O que não foi confirmado
está na seção "Ainda não confirmado".

## Por que o mesmo poder do terminal

O Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`) embute o próprio Claude Code. O número de versão do pacote
acompanha o do CLI que vem dentro dele. Quando uma sessão nasce pelo SDK, sem opção extra, ela lê a mesma configuração
que o CLI lê:

- do projeto: `CLAUDE.md`, `.claude/rules`, `.claude/settings.json`, hooks, skills, comandos e agentes;
- do usuário: tudo em `~/.claude/`;
- locais: `CLAUDE.local.md` e `settings.local.json`;
- sempre: política gerenciada, `~/.claude.json`, memória automática e os conectores do claude.ai, quando há login.

Por isso as skills, os agentes revisores e os hooks de um projeto funcionam no Crowd Control sem adaptação. A sessão também
grava o histórico no mesmo lugar do CLI (`~/.claude/projects/`), e uma sessão pode ser retomada pelo id.

A diferença é a saída. No terminal, o Claude Code escreve texto. Pelo SDK, ele emite mensagens tipadas e chama funções
do programa hospedeiro quando precisa de uma pessoa. O Crowd Control é esse programa hospedeiro.

## Paridade com o terminal

| No terminal | No Crowd Control | Como |
|---|---|---|
| Conversar com o agente | Tela de sessão | `query()` em modo de entrada contínua: a sessão fica aberta e recebe mensagens |
| Colar imagem | Anexar imagem na conversa ou no pedido | A entrada contínua aceita imagem |
| A conversa longa de um repositório | O agente do projeto, que recebe os pedidos | Uma sessão principal por projeto (`docs/pedidos.md`) |
| `/skill` e comandos | Botões de ação e a paleta de comandos | `supportedCommands()` e a mensagem `system/init` listam skills, comandos e agentes |
| Subagentes | Árvore de agentes | `parent_tool_use_id`, `agent_id` e as mensagens `task_*` |
| Tarefas em segundo plano | Nós da árvore com estado próprio | `task_started`, `task_progress`, `task_notification`, `background_tasks_changed` |
| Lista de tarefas do agente | Passos no fluxo da sessão | As chamadas de `TaskCreate` e `TaskUpdate` |
| Acompanhar em que passo a skill está | Tela de fluxo, em grafo ou em lista | `docs/fluxos.md` |
| Pedido de permissão | Cartão na caixa de atenção | Função `canUseTool`, que fica pendente até a pessoa responder |
| Pergunta com opções | Cartão com as opções para clicar | `canUseTool` com `AskUserQuestion`; a resposta volta em `updatedInput.answers` |
| Esc para interromper | Botão "Interromper" | `query.interrupt()` |
| Modo de permissão (plano, aceitar edições, automático) | Seletor na sessão | `permissionMode` e `setPermissionMode()` |
| Trocar modelo e esforço | Seletor na sessão | `model`, `effort`, `setModel()` |
| `--resume`, `--continue` | "Retomar" numa sessão antiga | `resume`, `continue`, `listSessions()` |
| Bifurcar a conversa | "Bifurcar daqui" | `forkSession()` |
| Servidores MCP | Tela de conexões do projeto | `mcpServers`, `mcpServerStatus()` |
| Hooks do projeto | Rodam igual | Lidos da configuração do projeto |
| Custo e uso | Rodapé da sessão e nó da árvore | `total_cost_usd`, `usage`, `modelUsage`, `task_progress.usage` |
| Login interativo (`/login`, `gh auth login`, `az login`) | Terminal embutido | Um terminal de verdade dentro do Crowd Control, para o que exige digitar num prompt |
| Times de agentes | Ainda sem controle próprio | A documentação diz que é recurso do CLI, não configurável pelo SDK |

O terminal embutido é a saída de emergência da paridade. O que a tela ainda não cobre continua possível ali, sem sair
do Crowd Control.

## Ciclo de vida de uma sessão gerenciada

1. A pessoa escolhe um projeto e uma ação (ou escreve um pedido livre).
2. O serviço local cria a sessão com `query()`, com o diretório do projeto em `cwd`.
3. O serviço lê o fluxo de mensagens, converte cada uma num evento do Crowd Control e grava no registro de eventos.
4. A tela desenha a sessão a partir desse registro. Fechar o navegador não derruba a sessão.
5. Quando o agente precisa de alguém, `canUseTool` é chamada. O serviço cria uma pendência de atenção e espera.
6. A resposta da pessoa resolve a pendência, e o agente continua.
7. No fim do turno, a mensagem `result` traz custo, uso e duração. A sessão fica ociosa, pronta para outra mensagem.

Estados de uma sessão no Crowd Control: `trabalhando`, `esperando você`, `ociosa`, `concluída`, `falhou` e `parada`.
São os mesmos da visão de agentes oficial, para a pessoa não aprender dois vocabulários.

O estado `esperando você` vem de `canUseTool` e da mensagem de mudança de estado da sessão (`requires_action`), que
precisa da variável `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1`.

### Espera longa

A documentação diz que `canUseTool` pode ficar pendente sem prazo. Isso basta para o uso normal.

Para esperas de horas existe a decisão `defer`: um hook `PreToolUse` a devolve, o turno termina sem rodar a
ferramenta e a sessão volta depois, do ponto em que parou. Ela só vale no modo não interativo, com uma chamada de
ferramenta no turno. Se ela serve à sessão de entrada contínua do SDK ainda precisa de teste. Esse caminho entra numa
fase posterior (`docs/plano.md`).

As funções de hook dentro do processo têm prazo, e estourar o prazo num `PreToolUse` bloqueia a chamada. O prazo se
define por grupo de hooks. A fila de trabalho pesado segura a chamada num `PreToolUse` com prazo de 12 h; medido em
25/11/2026, uma chamada ficou segura 75 s e rodou depois (ADR-0023).

### Se o serviço local cair

Os processos das sessões são filhos do serviço. Se ele cai, as sessões param. Na volta, o serviço lê o registro de
eventos, marca as sessões como `parada` e oferece retomar cada uma pelo id. O histórico não se perde, porque
está no disco.

## O que o motor está fazendo, ao vivo

Além das mensagens, o Claude Code avisa o que está fazendo a cada instante. O painel mostra isso numa linha de estado
da sessão, sem gravar no registro de eventos:

| Aviso do SDK | Na tela |
|---|---|
| `status` com `compacting`, e depois o resultado | "Compactando o contexto", e se deu certo |
| `status` com `requesting` | "Chamando o modelo" |
| `thinking_tokens` | "Pensando", com a contagem |
| `tool_progress` | Há quanto tempo uma ferramenta está rodando |
| `api_retry` | Qual tentativa, de quantas, e a espera |
| `hook_started` e `hook_response` | Qual hook está rodando e como terminou |
| `notification` | O aviso que o terminal mostraria |

O que precisa ficar na história vira aviso gravado na conversa: troca de modelo depois de uma recusa, compactação que
falhou, memórias consultadas e mensagens do próprio motor.

## Modo automático

O modo de permissão padrão das sessões é configuração do painel. No modo automático, o que o classificador não decide
chega pela função de permissão, como qualquer pedido. O que ele nega chega pelo hook `PermissionDenied`: o painel
segura o hook, mostra o pedido e, se a pessoa aprovar, devolve "tentar de novo" e deixa passar aquela chamada, uma
vez. O detalhe e os limites estão no ADR-0013.

## Conversas que já existem

`listSessions()` lista as conversas da pasta do projeto, e `resume` continua qualquer uma. Com `forkSession`, a sessão
começa numa cópia. O painel importa as mensagens recentes por `getSessionMessages()` para desenhar a conversa. A regra
de continuar ou copiar está no ADR-0014.

## A árvore de agentes

A árvore é montada só com o que o Claude Code emite:

- A raiz é a sessão. O primeiro nó é o agente principal.
- Uma chamada da ferramenta `Agent` (ou `Task`, em versões antigas) cria um nó filho.
- Mensagens com `parent_tool_use_id` preenchido pertencem ao filho daquela chamada. `agent_id` identifica o subagente.
- `task_started` traz o tipo (agente, comando de shell, tarefa MCP, agente remoto), o pai e a profundidade.
- `task_progress` traz tokens, quantidade de chamadas, duração e a última ferramenta usada.
- `task_notification` fecha o nó: concluído, falhou ou parado.
- `background_tasks_changed` traz o conjunto vivo inteiro. O Crowd Control troca o que tinha em memória por ele.

Custo em dinheiro por subagente não é documentado. A árvore mostra tokens por nó e o custo no total da sessão.

Pergunta com opções não funciona dentro de subagente: só o agente principal pergunta. Isso combina com a forma de
trabalho atual, em que só o orquestrador fala com a pessoa.

## Sessões abertas no terminal

Quem preferir o terminal continua usando. O Crowd Control mostra essas sessões em modo de observação, por três caminhos:

1. **Hooks no nível do usuário.** A tela "Sessões do terminal" grava hooks de comando em `~/.claude/settings.json`,
   depois do clique da pessoa. Eles avisam o serviço local nos eventos que importam: início e fim de sessão, pedido
   da pessoa, pedido de permissão, fim de lote de ferramentas, notificação, fim de turno, início e fim de subagente.
   Todo evento traz o id da sessão, o caminho do histórico e o diretório. Por que comando e não `http` está em
   [ADR-0022](decisions/adr-0022-observacao-por-hooks-de-comando.md).
2. **Leitura do histórico.** `listSessions()` e `getSessionMessages()` leem as sessões da máquina pela API do SDK. A
   Crowd Control não interpreta o arquivo `.jsonl` direto, porque o formato dele não é documentado.
3. **`claude agents --json`.** Lista as sessões em segundo plano com estado e o que cada uma espera. É prévia de
   pesquisa, então o Crowd Control usa como complemento, nunca como base.

Uma sessão observada é só leitura. Para responder por ela no Crowd Control, a pessoa a assume: o Crowd Control retoma a sessão pelo id,
depois que o terminal a soltou. Duas escritas ao mesmo tempo na mesma sessão não são permitidas. Se o terminal ainda
estiver com ela, o Crowd Control oferece bifurcar.

## Configuração de cada sessão

| Opção | Uso no Crowd Control |
|---|---|
| `cwd`, `additionalDirectories` | O projeto, e a worktree quando a tarefa tem uma |
| `permissionMode` | Vem da política do projeto. Nunca nasce em modo sem permissão |
| `disallowedTools` | Regras de negação da política. Valem em todos os modos |
| `model`, `effort` | Vêm do perfil de tarefa do pedido, ou da escolha feita na sessão (ADR-0016). No meio da sessão, `setModel()` e `applyFlagSettings()` trocam os dois |
| `maxTurns`, `maxBudgetUsd` | Padrões por projeto, numa fase posterior |
| `mcpServers` | Os do projeto, mais o servidor do próprio Crowd Control (abaixo) |
| `env` | O ambiente do processo. O SDK substitui o ambiente inteiro, então o Crowd Control repassa o da máquina |
| `hooks` | Funções do serviço local para registrar eventos, sem mexer nos hooks do projeto |

`allowedTools` só aprova de antemão. Ele não restringe. Quem restringe é `disallowedTools` e o modo de permissão.

### Ferramentas do Crowd Control para o agente

O Crowd Control pode expor ferramentas próprias ao agente por um servidor MCP dentro do processo. Exemplos: ler os
itens de trabalho já sincronizados, ligar a sessão a um item, registrar uma pendência. Assim o agente consulta o
Crowd Control em vez de bater de novo em cada API.

O SDK tem duas funções para isso: `tool(nome, descrição, esquema, função)` define a ferramenta, com o esquema em Zod,
e `createSdkMcpServer({ name, version, tools })` monta o servidor. O agente enxerga cada ferramenta como
`mcp__<servidor>__<ferramenta>`.

## Autenticação

O Crowd Control não pede login, não guarda credencial do Claude e não repassa requisição. Ele inicia o Claude Code, que
usa a autenticação já configurada na máquina. O assistente de setup mostra qual está ativa.

O que as fontes oficiais dizem:

- Quem constrói produto ou serviço sobre o Agent SDK deve usar chave de API (Console, Bedrock, Vertex ou Foundry).
- A Anthropic não permite que terceiros ofereçam login do claude.ai nos seus produtos, nem que roteiem requisições
  pelas credenciais de plano em nome dos usuários.
- Isso não impede uma pessoa de entrar no Claude Code, sem modificação, com a própria assinatura.
- A separação do uso do SDK, prevista para junho de 2026, está pausada. O SDK com login de plano segue consumindo os
  limites da assinatura. Desde 07/10/2026, os planos Max, Ultra e Team incluem créditos mensais de API, usados com
  chave.

O que isso quer dizer aqui:

- **Uso próprio, na própria máquina, com o próprio login:** funciona hoje e consome o limite do plano da pessoa.
- **Vários agentes ao mesmo tempo gastam o limite mais rápido.** O painel mostra o aviso de limite que o Claude Code
  emite, com a hora em que ele zera.
- **Adoção pelo escritório:** a regra já esteve para mudar. Antes de o escritório depender do painel, a escolha entre
  login de plano e chave de API se decide e se registra ([ADR-0007](decisions/adr-0007-autenticacao-do-claude.md)).
- **Se um dia virar produto para terceiros:** só com chave de API.

A arquitetura não depende da escolha. A autenticação é configuração da máquina.

## Versão e estabilidade

O SDK muda rápido. Em 25/11/2026 a versão era a 0.3.332, e vários campos usados aqui têm versão mínima (por exemplo,
`agent_id` nas mensagens pede a 0.3.292). Uma API experimental de sessão já foi removida (na 0.3.142). Por isso:

- A versão do SDK fica fixada, e sobe por decisão, com teste.
- Só um pacote do Crowd Control importa o SDK (`packages/agent-runtime`). O resto fala com eventos do Crowd Control.
- Um conjunto de fluxos gravados serve de teste de contrato: subir a versão roda os mesmos fluxos e compara os eventos.

## Confirmado na prática

Em 25/11/2026, com o SDK 0.3.332 e o Claude Code 2.1.332, o serviço local dirigiu uma sessão real numa pasta de
rascunho. Ficou provado:

- a sessão carrega as skills, os agentes e os servidores MCP da máquina;
- pedido de permissão e pergunta com opções chegam por `canUseTool` e voltam com a resposta;
- uma imagem enviada pela entrada contínua é lida pelo agente;
- `resume` continua a mesma conversa depois de o serviço reiniciar;
- as mudanças de estado da sessão chegam sozinhas, com a variável de ambiente ligada;
- o modelo de cada agente vem nas mensagens dele, e o esforço vem na entrada do hook `PreToolUse`.

Dos tipos do SDK, sem exercitar ainda: a mensagem do usuário tem `priority` (`now`, `next`, `later`), e uma tarefa em
segundo plano traz `workflow_name` quando é um fluxo determinístico.

## O que a sessão informa além da conversa

- **As instruções que carregou.** O hook `InstructionsLoaded` diz cada arquivo lido (`CLAUDE.md`, o local, as regras
  e a memória), de onde vem e por quê. A aba de detalhes da sessão lista esses arquivos. É a prova, por sessão, de
  que o agente do painel lê o mesmo que o do terminal.
- **O motivo de um pedido de permissão.** `canUseTool` recebe `decisionReason`. O painel guarda e mostra no cartão.
- **O modo de permissão em vigor.** A troca de modo responde com o modo que ficou valendo, que pode não ser o pedido.
  O painel grava a resposta. Trocar o modo com o agente trabalhando vale a partir do próximo passo (ADR-0013).

## O que o motor faz ao reabrir uma conversa

- O que a conversa tinha em segundo plano não volta: morreu com o processo antigo.
- Antes do turno de verdade, o motor emite um resultado vazio: nenhum passo, nenhum token, poucos milissegundos. Ele
  não é o fim de um turno. O serviço ignora esse resultado, para não dar o pedido por concluído antes da hora. Isso
  foi medido em 25/11/2026 e virou teste.

## O fim de um turno não é o fim do trabalho

Medido em 25/11/2026, numa revisão real com cinco revisores em paralelo:

- **Um turno pode acabar com agentes ainda rodando.** O agente principal lança os subagentes em segundo plano,
  responde e encerra o turno. Quando um deles termina, a sessão acorda sozinha e abre outro turno, sem mensagem da
  pessoa. O pedido só está concluído quando termina um turno sem agente rodando.
- **O custo informado é o total corrido da conversa,** não o do turno. Cada resultado traz o total até ali, e uma
  conversa reaberta continua do total que o histórico guardou. O painel grava, por turno, só o que aquele turno
  acrescentou.
- **O motor tem uma lista das mensagens que significam "limite atingido".** O painel usa essa lista para reconhecer
  um turno que parou no limite, além da leitura de limite.

## As ferramentas que o painel acrescenta

O painel dá ao agente uma ferramenta própria, a de entregar (ADR-0019). Ela entra como um servidor de ferramentas
dentro do processo do serviço, e é liberada sem pedir permissão. Medido em 25/11/2026: com só as instruções do painel,
o agente escreveu um relatório e o entregou pela ferramenta, sem o pedido mencionar a ferramenta. As ferramentas e os
servidores do projeto continuam os mesmos.

A segunda ferramenta é a de dizer quanto falta: o agente chama quando o plano de um pedido longo fica claro, e de novo
quando o tempo muda muito. A tela mostra a hora prevista do pedido. Provado com o motor real em 25/11/2026: num pedido com uma espera de 7 minutos, o agente disse 7,5 minutos sem o pedido falar disso (`pnpm proof:engine estimate`).

## Modelo, esforço e tipo que valeram

O painel nunca mostra "não informado" quando o valor pode ser resolvido. A regra mora no núcleo, e toda tela lê dali.

| O quê | De onde vem, em ordem |
|---|---|
| Esforço do agente principal | O que o motor aplicou em cada chamada de ferramenta; senão o que o motor disse ao iniciar; senão o que a pessoa escolheu para a sessão, marcado como previsto |
| Modelo de um subagente | O que respondeu de fato; senão o que foi pedido ao lançar; senão o que o tipo do agente declara; senão o de quem o lançou |
| Esforço de um subagente | O que o motor aplicou; senão o que foi pedido ao lançar; senão o de quem o lançou |
| Tipo de um subagente | O que foi pedido; senão o que o motor resolveu |

Medido em 25/11/2026:

- O gancho de cada chamada de ferramenta traz o esforço aplicado naquele turno e, dentro de um subagente, o
  identificador e o tipo dele. É a fonte do valor final.
- **Uma conversa que acorda ou é reaberta avisa o início sem dizer o esforço.** O painel guarda o último esforço
  visto, em vez de apagá-lo.
- Um modelo sem nível de esforço não informa esforço nenhum. A tela diz "sem nível de esforço", que é a resposta
  certa, e não uma falta.

## Quanto as coisas levam nesta máquina

O painel mede, pelo próprio registro, quanto cada coisa longa levou neste projeto e nesta máquina:

- **Cada tipo de agente,** pelas rodadas que terminaram bem. Na revisão real de 25/11/2026: o revisor de correção levou
  de 20 a 37 minutos, o de lições de 14 a 21, o de isolamento de 11 a 15.
- **Cada comando longo do agente principal** (mais de um minuto), pelo comando que faz o trabalho, sem a pasta, as
  variáveis e o redirecionamento. Comando de subagente não entra: é ruído.

O tempo típico é o do meio das cinco últimas rodadas. Com ele a tela mostra, para o que está rodando, quanto costuma
levar e a hora prevista de término, e a sessão mostra a previsão da etapa em andamento. O agente recebe a mesma
tabela ao abrir a sessão, para dizer a duração e a hora prevista quando começa algo longo. Onde o projeto guarda o
próprio tempo medido, vale o do projeto. Sem tempo medido, a tela e o agente dizem que ainda não há.

## Ainda não confirmado

- Campos de entrada de `SubagentStart` e `SubagentStop` num subagente real do terminal. Os de `SessionStart`,
  `UserPromptSubmit`, `PermissionRequest`, `PostToolBatch`, `Notification`, `Stop` e `SessionEnd` foram vistos em
  25/11/2026 (ADR-0022).
- Quais eventos de hook existem como função dentro do processo, e quais só na configuração.
- Como o login OAuth de um servidor MCP (o `/mcp` do terminal) aparece para o programa hospedeiro.
- O protocolo de `--input-format stream-json`, caso o CLI direto vire alternativa ao SDK.
- Se a decisão `defer` funciona na sessão de entrada contínua do SDK.
- Se uma ferramenta do servidor dentro do processo chega também aos subagentes.
- Retomar no terminal uma conversa criada pelo painel. O sentido contrário, continuar no painel uma conversa do
  terminal, foi provado em 25/11/2026.

Cada item vira uma verificação na fase 0 do plano.

## Fontes

- https://code.claude.com/docs/en/agent-sdk/overview.md
- https://code.claude.com/docs/en/agent-sdk/typescript.md
- https://code.claude.com/docs/en/agent-sdk/sessions.md
- https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode.md
- https://code.claude.com/docs/en/agent-sdk/user-input.md
- https://code.claude.com/docs/en/agent-sdk/permissions.md
- https://code.claude.com/docs/en/agent-sdk/subagents.md
- https://code.claude.com/docs/en/agent-sdk/claude-code-features.md
- https://code.claude.com/docs/en/agent-sdk/custom-tools.md
- https://code.claude.com/docs/en/tools-reference.md
- https://code.claude.com/docs/en/skills.md
- https://code.claude.com/docs/en/workflows.md
- https://code.claude.com/docs/en/hooks.md
- https://code.claude.com/docs/en/headless.md
- https://code.claude.com/docs/en/monitoring-usage.md
- https://code.claude.com/docs/en/agent-view.md
- https://code.claude.com/docs/en/legal-and-compliance.md
- https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
