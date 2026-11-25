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

As funções de hook dentro do processo têm prazo, de duração não documentada, e estourar o prazo num `PreToolUse`
bloqueia a chamada. Por isso o painel nunca segura nada num hook. Quem segura é `canUseTool`.

### Se o serviço local cair

Os processos das sessões são filhos do serviço. Se ele cai, as sessões param. Na volta, o serviço lê o registro de
eventos, marca as sessões como `parada` e oferece retomar cada uma pelo id. O histórico não se perde, porque
está no disco.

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

1. **Hooks no nível do usuário.** O assistente de configuração grava hooks do tipo `http` em `~/.claude/settings.json`.
   Eles avisam o serviço local nos eventos que importam: início e fim de sessão, início e fim de subagente,
   notificação de espera, fim de turno. Todo evento traz o id da sessão, o caminho do histórico e o diretório.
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
| `model`, `effort`, `maxTurns`, `maxBudgetUsd` | Padrões por projeto, ajustáveis por sessão |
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

## Ainda não confirmado

- Campos de entrada dos hooks `SubagentStart`, `SubagentStop`, `Stop`, `Notification` e `SessionEnd`.
- Quais eventos de hook existem como função dentro do processo, e quais só na configuração.
- Como o login OAuth de um servidor MCP (o `/mcp` do terminal) aparece para o programa hospedeiro.
- O protocolo de `--input-format stream-json`, caso o CLI direto vire alternativa ao SDK.
- Se um hook `PreToolUse` consegue mandar um comando já liberado de volta para `canUseTool`. A fila de trabalho
  pesado entre projetos depende disso (`docs/arquitetura.md`).
- Se a decisão `defer` funciona na sessão de entrada contínua do SDK.
- Se uma mensagem enviada no meio de um turno entra na hora ou só quando o turno acaba.
- Se uma ferramenta do servidor dentro do processo chega também aos subagentes.
- Garantia de retomar no CLI uma sessão criada pelo SDK, e o contrário. A documentação descreve um só armazenamento,
  mas não promete os dois sentidos.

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
