# Pesquisa

Levantamento feito em 25/11/2026. Cada fato tem a fonte. O que não foi confirmado numa fonte primária está marcado
como **não confirmado** e precisa de conferência antes de virar decisão.

O levantamento é do tempo do painel que dirigia o Claude Code pela tela. Desde a
[ADR-0029](decisions/adr-0029-extensao-do-vscode.md), nada aqui dirige o Claude Code. As seções 1 e 2 ficam como o
registro do que levou à decisão anterior. Valem ainda: a autenticação e o plano, as APIs das fontes e a base técnica.

## 1. O que já existe para dirigir o Claude Code por uma tela

| Ferramenta | Licença e base | Como fala com o Claude Code | Worktree por tarefa | Quadro de tarefas | Fontes de fora | Situação |
|---|---|---|---|---|---|---|
| vibe-kanban | Apache-2.0; servidor em Rust e tela web | Inicia o CLI com entrada e saída em JSON e um protocolo próprio para aprovações | Sim | Sim | Só revisões do GitHub | A empresa encerrou em 10/04/2026 e o quadro hospedado saiu do ar. Segue mantido pela comunidade |
| opcode | AGPL-3.0; Tauri 2, React, Tailwind v4, SQLite | Inicia o CLI em modo sem permissão e lê os arquivos de histórico | Não | Não | Nenhuma | Ativo |
| Conductor | Licença não informada (**não confirmado**); só macOS | Traz o próprio Claude Code embutido. Não diz se usa SDK ou CLI | Sim | Não citado | Começa de uma issue do Linear ou do GitHub. Slack por MCP | Ativo |
| Nimbalyst (sucessor do Crystal) | MIT; Electron, React, SQLite, node-pty | Agent SDK | Sim | Quadro de sessões. Tarefas como arquivos no repositório | Nenhuma de fora | Ativo |
| claude-squad | AGPL-3.0; interface de terminal sobre tmux | Roda o `claude` dentro de uma sessão tmux | Sim | Não | Só `gh` | Ativo |
| Happy | MIT; celular, web e desktop, com retransmissão cifrada | Agent SDK | Não | Não | Nenhuma | Ativo |
| claudecodeui | AGPL-3.0; React, Vite, Express, WebSocket, node-pty, SQLite | Agent SDK. Compartilha a configuração e as sessões de `~/.claude` | Não citado | Só por plugin | Issues do GitHub | Ativo |
| CUI | — | SDK | — | — | — | Arquivado em 20/03/2026 |
| Sculptor | MIT; Python e Electron | Um contêiner Docker por agente | Contêiner no lugar | Não | Revisões do GitHub | Prévia de pesquisa |

### O que a Anthropic já oferece

- **Aplicativo de desktop.** Sessões em paralelo, revisão de diff e um painel de tarefas em segundo plano que lista os
  subagentes. Conectores citados: GitHub, Slack e Linear. Não tem quadro de tarefas.
- **Visão de agentes** (`claude agents`), em prévia de pesquisa. Um processo supervisor mantém as sessões vivas sem
  terminal aberto. Os estados são: trabalhando, precisa de resposta, ociosa, concluída, falhou, parada. Dá para
  responder perguntas por ali, mas pedido de permissão exige entrar na sessão. Subagentes não aparecem como linhas.
  `claude agents --json` é o jeito suportado de ler o estado por fora.
- **Agent SDK.** "Uma biblioteca que roda o binário do Claude Code". Entrega a função de permissão e de pergunta, a
  marca que liga cada mensagem ao subagente dela, e a retomada de sessão.

### O que falta em todas

- Nenhuma junta vários boards e um chat numa lista pessoal. Nenhuma lê Teams, Jira ou ClickUp.
- Nenhuma planeja as próximas tarefas entre fontes.
- Nenhuma mostra a árvore de subagentes de várias sessões ao vivo. A visão oficial deixa os subagentes de fora.
- Nenhuma tem assistente de configuração para quem não programa.

Esse conjunto é o que justifica o Crowd Control existir.

### O que vale aproveitar

| Ideia | De onde |
|---|---|
| Os estados de sessão e o grupo "precisa de resposta" | Visão de agentes |
| Um serviço que sobrevive à tela | Visão de agentes, claudecodeui |
| Compartilhar `~/.claude`, para a sessão continuar usável no terminal | claudecodeui |
| Worktree por tarefa, com limpeza | vibe-kanban, Conductor, Nimbalyst |
| Começar um trabalho a partir de uma issue | Conductor |
| Não depender de serviço hospedado | A lição do vibe-kanban: o quadro morreu com a empresa |

### Por que não partir de uma delas

- As que mais se parecem com o pedido têm licença AGPL. Dá para ler como referência, mas código delas não entra aqui.
- A de licença permissiva mais próxima é um editor completo, com outro foco.
- O que falta em todas é justamente o centro deste projeto: afazeres de várias fontes e setup pela tela.

A decisão é construir a base própria e aproveitar as ideias.

## 2. Como dirigir o Claude Code por fora

O detalhe ficou no repositório `crowd-control-classic`, em `docs/motor-claude-code.md`. Os pontos que decidiram a
arquitetura do painel antigo:

- O pacote é `@anthropic-ai/claude-agent-sdk`, versão 0.3.332 em 25/11/2026.
- Sem opção extra, a sessão pelo SDK lê a mesma configuração do CLI: projeto, usuário e local.
- `canUseTool` recebe tanto pedido de permissão quanto pergunta com opções, e pode ficar pendente sem prazo.
- As mensagens de subagente trazem a marca do pai. Dá para montar a árvore inteira.
- `listSessions()` e `getSessionMessages()` leem as sessões da máquina.
- A configuração aceita hooks do tipo `http`, que avisam um servidor local.
- A API experimental de sessão (`createSession`) foi removida na versão 0.3.142.
- Times de agentes são recurso do CLI, não configurável pelo SDK.

### Autenticação e plano

- A documentação diz que quem constrói produto sobre o SDK deve usar chave de API, e que terceiros não podem oferecer
  login do claude.ai nos seus produtos.
- A mesma página diz que isso não impede uma pessoa de entrar no Claude Code, sem modificação, com a própria
  assinatura.
- Um artigo de suporte diz que a separação do uso do SDK, prevista para junho de 2026, está pausada: o SDK e o
  `claude -p`, com login de plano, seguem consumindo os limites da assinatura. Desde 07/10/2026, os planos Max, Ultra e
  Team incluem créditos mensais de API, usados com chave.

Leitura para este projeto: usar o Claude Code na própria máquina, com o próprio login, funciona hoje e consome o limite
do plano da pessoa. O Crowd Control só lê a conta e o consumo. A regra já esteve para mudar, então a decisão para o
escritório fica registrada à parte (`docs/decisions/adr-0007-autenticacao-do-claude.md`).

### Sinais de progresso

O que o Claude Code emite e servia, no painel antigo, para desenhar o fluxo de uma sessão:

| Sinal | O que a documentação diz |
|---|---|
| Lista de tarefas do agente | As ferramentas são `TaskCreate`, `TaskGet`, `TaskList` e `TaskUpdate`. As tarefas têm três estados e podem depender umas das outras. Os nomes dos campos **não estão documentados**. Elas vêm ligadas por padrão só em alguns modelos |
| Chamada de skill | O agente chama a ferramenta `Skill`. Quando a pessoa digita o comando, o texto da skill entra como uma mensagem, e o hook `UserPromptExpansion` dispara com o nome do comando |
| Fim de uma skill | Não há sinal para a skill que roda na conversa principal. A skill em contexto separado tem resultado próprio |
| Subagentes | Marca do pai em cada mensagem e mensagens de tarefa em segundo plano |
| Fluxos determinísticos do Claude Code | Documentados, com fases declaradas no script. A exposição do progresso a um programa hospedeiro **não está documentada** |
| Metadado próprio no cabeçalho da skill | Chaves desconhecidas são ignoradas, e não há indicação de que cheguem ao programa hospedeiro. Por isso o fluxo fica num arquivo à parte |
| Segurar uma chamada | `canUseTool` pode ficar pendente sem prazo. As funções de hook têm prazo, de duração não informada |

## 3. APIs das fontes

O detalhe e as consequências estão em `docs/conectores.md`.

| Fonte | Fato | Fonte do fato |
|---|---|---|
| Teams | Ler conversas pede `Chat.Read` delegada, sem consentimento do administrador | Referência de permissões do Graph |
| Teams | Ler mensagens de canal com permissão delegada exige consentimento do administrador | Referência de permissões do Graph |
| Teams | Aviso de mudança exige endereço HTTPS público | Documentação de notificações do Graph |
| Teams | Não há endereço de "minhas menções". A mensagem traz a lista de mencionados | Documentação de mensagens do Graph |
| Teams | Limites numéricos específicos do Teams | **não confirmado** |
| Jira | A busca é `/rest/api/3/search/jql`. A antiga foi removida | Base de conhecimento da Atlassian |
| Jira | A cota por pontos (desde 02/03/2026) vale para aplicativos OAuth. Token de API não é afetado | Documentação de limites do Jira |
| Jira | Webhook criado por API vence em 30 dias | Documentação de webhooks do Jira |
| ClickUp | 100 requisições por minuto por token na maioria dos planos | Documentação de limites do ClickUp |
| ClickUp | Servidor MCP oficial em beta, só com OAuth | Documentação do ClickUp |
| GitHub | Resposta 304 a uma consulta condicional não conta na cota | Boas práticas da API do GitHub |
| GitHub | A busca permite 30 requisições por minuto | Documentação da busca do GitHub |
| GitLab | Limite por plano, com dois números diferentes na documentação | **não confirmado** |

## 4. Escolhas de base

| Assunto | O que as fontes dizem | Decisão |
|---|---|---|
| Empacotamento | O SDK roda o binário do Claude Code a partir de um processo Node. O Tauri rodaria o Node como binário auxiliar, e o guia oficial só cobre processo curto | Serviço Node à parte, painel no navegador. Uma casca de bandeja fica para depois |
| Banco | O Drizzle suporta `better-sqlite3`, `node:sqlite` e libsql. O `node:sqlite` ainda é candidato a estável. Trocar para Postgres pede um segundo esquema | `better-sqlite3` com Drizzle, atrás de uma porta |
| Tempo real | O SSE sobre HTTP/1.1 fica limitado a 6 conexões por domínio | WebSocket para eventos, HTTP para comandos |
| Componentes | O Radix Primitives segue com versões novas. O shadcn/ui passou a usar Base UI por padrão e afirma que o Radix não foi abandonado | Radix, isolado num pacote próprio |
| Estilo | Tailwind v4 é a versão atual | Tailwind v4 |
| Arrastar | O dnd-kit traz teclado e leitor de tela prontos. A biblioteca da Atlassian deixa a acessibilidade por conta de quem usa | dnd-kit, mais o menu "Mover para…" |
| Árvore | O React Aria Tree é acessível e virtualizado | React Aria Tree, a confirmar com protótipo |
| Grafo de fluxo | O React Flow (`@xyflow/react`, MIT) traz teclado e foco por padrão e aceita nós dentro de nós. A documentação dele aponta um defeito aberto do dagre com grupos ligados a nós de fora, e apresenta o elkjs como a opção mais capaz | React Flow com elkjs |
| Assistente de passos | O React Hook Form documenta formulário de vários passos com um esquema por passo | React Hook Form e Zod |
| Segredos | O keytar foi arquivado em 2022. O `@napi-rs/keyring` traz binários prontos (manutenção **não confirmada**) | `@napi-rs/keyring`, a confirmar na fase 0 |
| Contrato de plugin | Grafana pede `query` e `testDatasource`. Raycast desenha as preferências a partir do manifesto. n8n separa a credencial do nó | Manifesto com esquema de configuração, teste de conexão, sincronização com cursor |

## Fontes

### Ferramentas existentes

- https://raw.githubusercontent.com/BloopAI/vibe-kanban/HEAD/README.md
- https://www.vibekanban.com/blog/shutdown
- https://raw.githubusercontent.com/winfunc/opcode/main/README.md
- https://www.conductor.build/llms-full.txt
- https://github.com/Nimbalyst/nimbalyst
- https://raw.githubusercontent.com/smtg-ai/claude-squad/main/README.md
- https://raw.githubusercontent.com/slopus/happy/main/README.md
- https://github.com/siteboon/claudecodeui
- https://github.com/imbue-ai/sculptor

### Claude Code

- https://code.claude.com/docs/en/desktop
- https://code.claude.com/docs/en/agent-view
- https://code.claude.com/docs/en/agent-sdk/overview
- https://code.claude.com/docs/en/agent-sdk/user-input
- https://code.claude.com/docs/en/legal-and-compliance.md
- https://code.claude.com/docs/en/tools-reference.md
- https://code.claude.com/docs/en/skills.md
- https://code.claude.com/docs/en/workflows.md
- https://code.claude.com/docs/en/agent-teams.md
- https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan

### APIs

- https://learn.microsoft.com/en-us/graph/permissions-reference
- https://learn.microsoft.com/en-us/graph/api/chat-list-messages?view=graph-rest-1.0
- https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks
- https://learn.microsoft.com/en-us/graph/teams-changenotifications-chatmessage
- https://developer.atlassian.com/cloud/jira/platform/rate-limiting
- https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-webhooks
- https://developer.clickup.com/docs/rate-limits
- https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server
- https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api
- https://docs.gitlab.com/user/gitlab_com/rate_limits/

### Base técnica

- https://v2.tauri.app/learn/sidecar-nodejs/
- https://orm.drizzle.team/docs/connect-node-sqlite
- https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events
- https://www.radix-ui.com/primitives/docs/overview/releases
- https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default
- https://raw.githubusercontent.com/clauderic/dnd-kit/main/README.md
- https://atlassian.design/components/pragmatic-drag-and-drop/accessibility-guidelines/
- https://react-aria.adobe.com/Tree
- https://reactflow.dev/learn/advanced-use/accessibility
- https://reactflow.dev/learn/layouting/sub-flows
- https://reactflow.dev/learn/layouting/layouting
- https://www.npmjs.com/package/@xyflow/react
- https://react-hook-form.com/advanced-usage
- https://www.npmjs.com/package/keytar
