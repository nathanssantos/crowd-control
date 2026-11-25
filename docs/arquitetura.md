# Arquitetura

## Visão geral

O Crowd Control roda inteiro na máquina de quem usa. São duas peças: um **serviço local**, que é dono dos agentes e
dos dados, e um **painel web**, que desenha o estado e envia comandos.

```mermaid
flowchart LR
  subgraph maquina["Máquina da pessoa"]
    painel["Painel web<br/>React, Tailwind, Radix"]
    servico["Serviço local<br/>Node, TypeScript"]
    banco[("SQLite<br/>eventos, itens, plano")]
    cofre[("Cofre do sistema<br/>tokens")]
    gerenciada["Claude Code<br/>sessão gerenciada"]
    terminal["Claude Code<br/>aberto no terminal"]
    scripts["Scripts das skills<br/>do projeto"]
  end
  fontes["ClickUp, Jira, GitHub,<br/>GitLab, Microsoft Teams"]

  painel <-->|"comandos por HTTP,<br/>eventos por WebSocket"| servico
  servico --> banco
  servico --> cofre
  servico <-->|"Agent SDK"| gerenciada
  terminal -->|"hooks http"| servico
  servico -->|"executa e lê JSON"| scripts
  scripts <--> fontes
  servico <-->|"conectores"| fontes
```

Por que duas peças, e não um aplicativo só: os agentes precisam continuar rodando quando a janela fecha. O serviço
local é quem os mantém vivos. O painel pode abrir, fechar e recarregar sem derrubar nada.

## O serviço local

É um processo Node que fica rodando. Ele tem oito responsabilidades, cada uma num módulo:

| Módulo | O que faz |
|---|---|
| Sessões | Cria e conduz as sessões do Claude Code, inclusive a sessão principal de cada projeto. Recebe os pedidos, resolve o destino e guarda cada pendência até a pessoa responder |
| Observação | Recebe os hooks das sessões abertas no terminal e lista as sessões da máquina |
| Fontes | Agenda e roda a sincronização de cada conector. Escreve de volta na fonte |
| Atenção | Junta tudo que espera a pessoa numa caixa só, com ordem de prioridade |
| Projetos e setup | Registra os repositórios, lê a configuração deles e roda os assistentes |
| Terminal | Mantém o terminal embutido, para o que exige digitar num prompt |
| Agenda da máquina | Aplica o orçamento de sessões e a fila de trabalho pesado entre os projetos |
| Fluxos | Monta o fluxo de cada sessão e de cada loop: o que roda, o que vem depois, o que é paralelo |

## O painel

É uma aplicação de página única. Ela não guarda regra de negócio. Tudo que ela mostra vem do serviço local, em dois
movimentos:

1. Ao abrir uma tela, ela pede o retrato atual por HTTP.
2. Depois, ela recebe os eventos novos pelo WebSocket, a partir do último que já viu.

Se a conexão cai, o painel reconecta e pede "tudo depois do evento tal". Nada se perde.

## O registro de eventos

Todo fato que o painel precisa saber vira um evento, gravado em ordem e nunca alterado:

```
{ id, at, stream, type, payload, schema_version }
```

`stream` diz a quem o evento pertence: uma sessão, uma fonte, um projeto. As telas são projeções desse registro: a
lista de sessões, a árvore de agentes, a caixa de atenção, o quadro de tarefas.

| Família | Eventos |
|---|---|
| Pedido | `request.created`, `request.delivered`, `request.state_changed` |
| Sessão | `session.started`, `session.state_changed`, `session.ended`, `usage.reported` |
| Conversa | `message.user`, `message.assistant`, `tool.started`, `tool.finished` |
| Agentes | `agent.spawned`, `agent.progress`, `agent.finished` |
| Fluxos | `flow.defined`, `flow.structure_changed`, `flow.node_changed`, `deliverable.recorded` |
| Atenção | `attention.raised`, `attention.resolved` |
| Fontes | `source.sync_started`, `source.synced`, `source.failed` |
| Trabalho | `workitem.upserted`, `workitem.removed`, `plan.changed` |
| Auditoria | `audit.recorded` |

O que esse desenho dá:

- **Recarregar não perde estado.** O painel refaz a tela a partir do registro.
- **Várias abas veem a mesma coisa.**
- **Teste sem gastar token.** Um fluxo gravado de uma sessão real vira teste: o motor simulado o reproduz, e a tela é
  conferida contra ele.
- **Auditoria de graça.** Quem aprovou o quê, e quando, já está no registro.

A conversa completa de uma sessão já fica guardada pelo próprio Claude Code. O Crowd Control lê esse histórico pela
API do SDK em vez de copiar tudo. O registro de eventos guarda o que é do painel: estado, árvore, pendências,
auditoria e uso.

## O protocolo

O painel e o serviço local falam por um contrato único, definido em `packages/protocol` com esquemas Zod:

- **Comandos**, do painel para o serviço, por HTTP: enviar pedido, iniciar sessão, enviar mensagem, interromper,
  resolver pendência, mover item, rodar ação, sincronizar fonte.
- **Eventos**, do serviço para o painel, por WebSocket.
- **Consultas**, por HTTP: o retrato atual de cada projeção.

O contrato tem número de versão. O painel e o serviço conferem a versão ao conectar.

## Modelo de domínio

```mermaid
erDiagram
  PROJECT ||--o{ SESSION : "tem"
  PROJECT ||--o{ WORK_ITEM : "agrupa"
  SOURCE ||--o{ WORK_ITEM : "origina"
  SESSION ||--o{ AGENT_NODE : "contém"
  SESSION ||--o{ ATTENTION_ITEM : "levanta"
  WORK_ITEM ||--o{ ATTENTION_ITEM : "levanta"
  WORK_ITEM ||--o| PLAN_ENTRY : "é planejado em"
  WORK_ITEM }o--o{ SESSION : "ligado a"
```

| Entidade | O que é | Quem é o dono do dado |
|---|---|---|
| Projeto | Um repositório registrado, com a configuração dele | O repositório |
| Fonte | Uma conexão com um sistema de fora | O painel (a conexão), o sistema (o conteúdo) |
| Item de trabalho | Tarefa, épico, revisão, menção ou pipeline, num formato comum | A fonte |
| Entrada de plano | Ordem, dia, estimativa e nota de um item | O painel |
| Pedido | Uma instrução da pessoa, com anexos, destino e estado (`docs/pedidos.md`) | O painel |
| Sessão | Uma conversa do Claude Code. Cada projeto tem uma principal, o agente do projeto | O Claude Code |
| Nó de agente | O agente principal, um subagente ou uma tarefa em segundo plano | O Claude Code |
| Fluxo | Os passos de um trabalho, com estado, ordem e paralelismo (`docs/fluxos.md`) | A skill e o Claude Code |
| Entregável | O que uma skill produz para uma pessoa abrir: relatório, revisão, documento. O painel guarda o endereço | Quem publicou |
| Pendência de atenção | Algo que espera a pessoa | O painel |
| Registro de auditoria | Uma decisão tomada na tela | O painel |

Um item de trabalho guarda duas formas do status: o nome real da coluna na fonte, e uma categoria comum (`a fazer`,
`em andamento`, `em revisão`, `feito`). A categoria serve para filtrar e juntar fontes. O nome real é o que aparece no
kanban e o que volta para a fonte.

## A caixa de atenção

Uma caixa, vários produtores:

| Produtor | O que levanta |
|---|---|
| Sessões | Pergunta com opções, pedido de permissão, sessão que falhou |
| Observação | Sessão do terminal esperando resposta |
| Loops | Pergunta aberta no registro de um loop |
| Fontes | Revisão pedida, menção, pipeline que falhou, comentário novo numa revisão sua |
| Setup | Chave que falta, ferramenta que parou de responder |

A ordem é fixa: primeiro o que trava um agente, depois o que trava outra pessoa, depois o resto. Cada pendência se
resolve no lugar, sem trocar de tela, quando a resposta cabe num clique.

## Vários projetos ao mesmo tempo

O painel orquestra vários projetos de uma vez. Isso está no modelo desde a primeira fase: o projeto é uma entidade, e
toda sessão, item e pendência sabe a que projeto pertence.

**O que é de cada projeto**

- As sessões. Cada uma nasce no diretório do projeto e carrega só a configuração dele: skills, agentes, regras, hooks.
- A política de permissão e os padrões de modelo e esforço.
- As fontes de tarefa, lidas do adaptador do time.
- Os botões de ação, os loops, as entregas e as worktrees.

**O que é um só, para todos**

- A caixa de atenção. Cada pendência diz de que projeto vem.
- A árvore de agentes, agrupada por projeto.
- A lista de tarefas e o plano. O plano de um dia mistura projetos.
- As conexões que não são de projeto, como o Microsoft Teams.

**O que a máquina arbitra**

Os projetos disputam a mesma máquina e o mesmo plano do Claude. Sem arbitragem, dois projetos travam um ao outro.

| Recurso disputado | O que dá errado | Como o painel trata |
|---|---|---|
| Limite do plano do Claude | Todas as sessões, de todos os projetos, gastam o mesmo limite | Um indicador único, e um teto de sessões e de agentes somando todos os projetos |
| Processador e memória | Dois portões inteiros ao mesmo tempo deixam a máquina lenta e os dois demoram mais | Fila de trabalho pesado: um por vez, por padrão |
| Portas e contêineres | O teste de ponta a ponta de dois projetos usa as mesmas portas | Cada projeto declara os recursos exclusivos. Dois trabalhos que colidem não rodam juntos |

Como funciona:

- **Orçamento da máquina.** A pessoa define quantas sessões e quantos agentes rodam ao mesmo tempo, no total. O modo
  de cada loop continua valendo dentro do loop. O orçamento vale por cima, somando tudo.
- **Fila de trabalho pesado.** Os comandos pesados de um projeto já estão no adaptador do time: os portões, o teste de
  ponta a ponta, a análise estática. O serviço local reconhece esses comandos nas sessões que ele gerencia e segura a
  chamada até o recurso ficar livre. Na árvore, o nó aparece como "na fila da máquina".
- **Sessão aberta no terminal não entra na fila.** O painel não controla essa sessão. Ele só avisa da colisão.

A chamada fica presa na função de permissão, que não tem prazo documentado. Falta confirmar, na fase 0, o desvio do
comando pesado para essa função (`docs/motor-claude-code.md`). A fila entra na fase 4. A decisão está em
[ADR-0008](decisions/adr-0008-varios-projetos-numa-maquina.md).

## Fluxos

Todo trabalho com mais de um passo aparece como um fluxo: caixas e setas que mostram o que roda, o que vem depois e o
que é paralelo. O modelo é um só para qualquer skill, e o fluxo é mais uma projeção do registro de eventos. A árvore
de agentes responde "quem está rodando". O fluxo responde "em que ponto do trabalho estamos". O detalhe está em
`docs/fluxos.md`.

## Fontes e conectores

Os detalhes estão em `docs/conectores.md`. Em resumo:

- Todo conector entrega itens no mesmo formato e declara o que sabe fazer.
- As fontes de um projeto vêm da configuração que o projeto já tem. Registrar o projeto basta.
- As fontes que não são de projeto, como o Microsoft Teams, se ligam na tela de conexões.

## Como isso cresce

| Estágio | Como funciona | O que muda na base |
|---|---|---|
| 1. Uma pessoa | Tudo na máquina dela | — |
| 2. O escritório | Cada dev instala o seu. A configuração comum viaja pelo repositório de cada projeto | Nada. Não há servidor central |
| 3. Visão de time (opcional) | Um servidor recebe o resumo que cada painel aceita compartilhar | Troca do armazenamento e uma camada de identidade |

O que deixa o estágio 3 possível sem reescrever:

- O núcleo fala com **portas**, não com bibliotecas: armazenamento de eventos, cofre, relógio, motor de agente,
  conector. Trocar SQLite por Postgres é escrever outra implementação da porta.
- O contrato entre painel e serviço é versionado.
- A tela não tem regra de negócio.

## Estrutura do repositório

```
apps/
  web/                 o painel
  daemon/              o serviço local
  desktop/             a casca Electron: bandeja, janela e o serviço num processo à parte
packages/
  protocol/            contrato: comandos, eventos, consultas (Zod)
  core/                domínio e projeções, sem dependência de biblioteca de fora
  agent-runtime/       o único pacote que importa o Agent SDK
  agent-runtime-fake/  motor simulado, que reproduz fluxos gravados
  connector-kit/       o contrato de conector e os testes que todo conector passa
  connectors/
    skills-bridge/     lê as fontes pelos scripts das skills
    teams/             Microsoft Teams
  ui/                  os componentes do painel, sobre Radix e Tailwind
docs/
```

## Escolhas de tecnologia

| Camada | Escolha | Por quê |
|---|---|---|
| Linguagem | TypeScript, no painel e no serviço | O Agent SDK é TypeScript. Um contrato só para os dois lados |
| Serviço | Node, com Fastify | Processo de longa vida, validação por esquema, WebSocket |
| Banco | SQLite (`better-sqlite3`) com Drizzle, atrás de uma porta | Zero instalação. A porta guarda a troca futura |
| Tempo real | WebSocket para eventos, HTTP para comandos | O HTTP/1.1 limita a 6 conexões por domínio, e um fluxo aberto por aba esgotaria esse limite |
| Painel | React, Vite, Tailwind v4, Radix Primitives | Pedido do projeto. O Radix segue mantido |
| Componentes | Pacote próprio (`packages/ui`) em cima do Radix | As telas não importam o Radix direto. Trocar a base depois fica contido |
| Kanban | dnd-kit, mais um menu "Mover para…" | Teclado e leitor de tela já vêm. O menu é o caminho sem arrastar |
| Árvore | React Aria Tree, isolada em `packages/ui` | Acessível e virtualizada. A escolha se confirma com protótipo na fase 1 |
| Grafo de fluxo | React Flow (`@xyflow/react`) com elkjs | Licença MIT, teclado por padrão, grupos dentro de grupos. O elkjs posiciona as caixas |
| Formulários | React Hook Form e Zod | Um esquema por passo do assistente, juntado no fim |
| Dados no painel | TanStack Query, mais um armazenamento alimentado pelo WebSocket | Retrato por consulta, atualização por evento |
| Terminal | xterm.js e node-pty | Um terminal de verdade no navegador. As ferramentas parecidas usam node-pty |
| Segredos | `@napi-rs/keyring` | Cofre do sistema. O keytar está arquivado |
| Repositório | pnpm e Turborepo | Vários pacotes, um comando |
| Testes | Vitest, Playwright, testes de contrato | Ver abaixo |

As fontes de cada escolha estão em `docs/pesquisa.md`. As decisões estão em `docs/decisions/`.

## Qualidade

- **TypeScript estrito** em todos os pacotes.
- **Teste de unidade** no núcleo: toda projeção e toda regra de prioridade.
- **Teste de contrato do motor:** fluxos gravados de sessões reais, reproduzidos a cada mudança de versão do SDK.
- **Teste de contrato de conector:** um conjunto único que todo conector passa (formato dos itens, erro que não
  derruba os outros, cursor que avança).
- **Teste de ponta a ponta** do painel contra o motor simulado. Nenhum teste automático gasta token.
- **Acessibilidade** conferida por tela: teclado, foco e leitor de tela.
- **Fronteiras entre pacotes** conferidas por ferramenta: só `agent-runtime` importa o SDK, e o núcleo não importa
  nada de fora.
- **Integração contínua** roda lint, tipos, testes e as fronteiras a cada revisão.

## Plataformas

O serviço e o painel precisam rodar em macOS e em Windows, porque as skills já rodam nos dois. As peças nativas
(terminal e cofre) têm versão para os dois sistemas. A prova em Windows entra na fase de setup, que é onde as
diferenças aparecem.
