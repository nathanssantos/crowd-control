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

É um processo Node que fica rodando. Ele tem seis responsabilidades, cada uma num módulo:

| Módulo | O que faz |
|---|---|
| Sessões | Cria e conduz as sessões do Claude Code. Guarda cada pedido pendente até a pessoa responder |
| Observação | Recebe os hooks das sessões abertas no terminal e lista as sessões da máquina |
| Fontes | Agenda e roda a sincronização de cada conector. Escreve de volta na fonte |
| Atenção | Junta tudo que espera a pessoa numa caixa só, com ordem de prioridade |
| Projetos e setup | Registra os repositórios, lê a configuração deles e roda os assistentes |
| Terminal | Mantém o terminal embutido, para o que exige digitar num prompt |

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
| Sessão | `session.started`, `session.state_changed`, `session.ended`, `usage.reported` |
| Conversa | `message.user`, `message.assistant`, `tool.started`, `tool.finished` |
| Agentes | `agent.spawned`, `agent.progress`, `agent.finished` |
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

- **Comandos**, do painel para o serviço, por HTTP: iniciar sessão, enviar mensagem, interromper, resolver pendência,
  mover item, rodar ação, sincronizar fonte.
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
| Sessão | Uma conversa do Claude Code | O Claude Code |
| Nó de agente | O agente principal, um subagente ou uma tarefa em segundo plano | O Claude Code |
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
