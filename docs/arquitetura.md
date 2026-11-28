# Arquitetura

## Visão geral

O Crowd Control roda inteiro na máquina de quem usa. São três peças
([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)):

- **O serviço local** (`apps/daemon`), um por máquina. É o dono dos dados.
- **As telas** (`apps/web`), servidas pelo serviço. Cada uma abre sozinha, num navegador ou num painel do VS Code.
- **A extensão do VS Code** (`apps/extension`), cliente do serviço.

```mermaid
flowchart LR
  subgraph maquina["Máquina da pessoa"]
    extensao["Extensão do VS Code"]
    telas["Telas<br/>React, Tailwind, Radix"]
    servico["Serviço local<br/>Node, Fastify"]
    banco[("SQLite<br/>registro de eventos")]
    terminal["Claude Code<br/>nos terminais"]
    scripts["Scripts das skills<br/>do projeto"]
  end
  fontes["Board e hospedagem<br/>de código"]

  extensao <-->|"HTTP e WebSocket"| servico
  telas <-->|"HTTP e WebSocket"| servico
  extensao -->|"abre"| terminal
  servico --> banco
  terminal -->|"hooks"| servico
  servico -->|"executa e lê JSON"| scripts
  scripts <--> fontes
```

Por que um serviço à parte: o VS Code roda a extensão de novo em cada janela. Com o serviço, duas janelas usam o mesmo
estado, o aviso toca uma vez e o consumo de uma conta é lido uma vez.

Nada aqui dirige o Claude Code. O serviço só lê: as sessões do terminal chegam pelos hooks
([ADR-0022](decisions/adr-0022-observacao-por-hooks-de-comando.md)), e o Agent SDK serve só para ler quem está logado
numa conta e quanto ela consumiu (`packages/account-probe`). A exceção é o assistente de voz: uma sessão dirigida pelo
serviço (`packages/assistant-brain`, [ADR-0033](decisions/adr-0033-sessao-do-assistente.md)), atrás do portão de
autorização ([ADR-0034](decisions/adr-0034-portao-de-autorizacao.md)).

## O serviço local

É um processo Node de longa vida. As rotas estão em [`api.md`](api.md).

| Parte | O que faz |
|---|---|
| Espaço de trabalho | Guarda os projetos, as contas, a ordem delas e os ajustes, como eventos |
| Observação | Recebe os avisos dos hooks do terminal e mantém o estado de cada sessão |
| Contas | Lê a identidade e o consumo de cada conta, ao subir, a cada 5 minutos e quando pedem |
| Pendências | Confere as fontes e os loops de cada projeto e guarda o que pede ação da pessoa |
| Loops | Lê e muda o registro de um loop pela ponte da skill ([ADR-0017](decisions/adr-0017-loop-lido-pela-ponte.md)) |
| Setup | Roda o diagnóstico da skill de setup, grava chaves, identidade e notas, e confere as conexões |
| Adaptador | Lê o esquema que as skills trazem e grava o `.claude/projeto.json` |
| Terminais | Guarda o comando de cada abertura de terminal. A extensão busca o comando pelo id |
| Avisos | Toca o som e a notificação do sistema, uma vez por máquina ([ADR-0015](decisions/adr-0015-avisos-que-chamam-a-pessoa.md)) |

Enquanto roda, o serviço deixa `service.json` na pasta de dados, com o processo e a porta. A extensão confere esse
arquivo e o token antes de usar um serviço que já está no ar.

## O registro de eventos

Todo fato vira um evento, gravado em ordem e nunca alterado
([ADR-0003](decisions/adr-0003-registro-de-eventos-e-canal.md)). O estado é uma projeção desse registro, feita por
`applyToWorkspace`, de `packages/core`. O serviço, as telas e a extensão aplicam a mesma função.

O estado tem exatamente: `lastEventId`, `settings`, `projects`, `accounts`, `accountOrder`, `pendings`, `dismissed`,
`limits` e `terminals`. Os eventos estão listados em [`api.md`](api.md).

O que esse desenho dá:

- **Recarregar não perde estado.** O cliente lê o retrato e segue os eventos depois do último que viu.
- **Várias janelas veem a mesma coisa.**
- **Um banco antigo abre do mesmo jeito.** Evento de um tipo que esta versão não conhece é pulado.

## O protocolo

As peças falam por um contrato único, em `packages/protocol`, com esquemas Zod:

- **Consultas**, por HTTP: o retrato do espaço de trabalho, os loops, o setup, o adaptador, a observação.
- **Comandos**, por HTTP: ajustes, contas, loops, setup, aberturas de terminal.
- **Eventos**, do serviço para os clientes, por WebSocket.

O contrato tem número de versão. Os clientes conferem a versão ao conectar.

## As telas

Cada tela é uma rota da mesma aplicação de página única. Ela não guarda regra de negócio: lê o retrato por HTTP e
segue os eventos pelo WebSocket. A moldura é só o título e o conteúdo, mais as faixas de conexão. As rotas:

| Rota | Tela |
|---|---|
| `/` | A lista das telas, por projeto |
| `/setup` | A configuração da máquina |
| `/accounts` | As contas do Claude |
| `/settings` | As configurações |
| `/observation` | Os hooks de observação do terminal |
| `/projects/:projectId/loops` e `/projects/:projectId/loops/:scope` | Os loops e um loop |
| `/projects/:projectId/setup` | A configuração do projeto |
| `/projects/:projectId/adapter` | O adaptador do time |

`?theme=dark` ou `?theme=light`, em qualquer rota, força o tema. O VS Code passa o dele.

**O terminal por mensagem.** Uma tela que precisa de um terminal (entrar numa conta, consertar o setup) pede a
abertura em `POST /api/terminals` e recebe o id. Dentro do VS Code, ela manda à janela de fora a mensagem
`{ type: 'crowd-control:open-terminal', terminalId }`. A extensão busca o comando pelo id e abre o terminal. Num
navegador, a tela mostra a pasta e o comando, com o botão de copiar. Nos dois casos, a tela oferece "Conferir".

## A extensão

Os detalhes estão em [`extensao.md`](extensao.md). Em resumo: ela acha ou sobe o serviço, segue os eventos, e mostra a
barra de status, a lista "Precisa de você" e a lista "Sessões". Só `src/vscode` importa a API do VS Code; as regras com
decisão são TypeScript puro.

## Vários projetos ao mesmo tempo

O projeto é uma entidade desde o início: toda pendência e toda sessão do terminal sabe a que projeto pertence. Hoje um
projeto entra pela configuração da máquina. Pela ADR-0029, as pastas abertas no VS Code vão virar projetos sozinhas.
Os loops, as fontes e o setup são lidos por projeto. As contas valem para
todos, com a lista de projetos de cada uma ([ADR-0008](decisions/adr-0008-varios-projetos-numa-maquina.md),
[ADR-0018](decisions/adr-0018-varias-contas-e-troca-automatica.md)).

## Fontes

As pendências das fontes vêm dos scripts das skills do projeto, pela ponte `packages/connector-skills-bridge`. O
contrato de conector fica em `packages/connector-kit`. Os detalhes estão em [`conectores.md`](conectores.md).

## Estrutura do repositório

```
apps/
  daemon/                   o serviço local
  web/                      as telas
  extension/                a extensão do VS Code
packages/
  protocol/                 o contrato: eventos, rotas e esquemas (Zod)
  core/                     o estado e as projeções, sem dependência de fora
  account-probe/            a leitura de conta e consumo, pelo Agent SDK
  assistant-gate/           o portão de autorização do assistente, sem dependência de fora (ADR-0034)
  assistant-brain/          a sessão do assistente, pelo Agent SDK (ADR-0033)
  connector-kit/            o contrato de conector e as regras que todo conector passa
  connector-skills-bridge/  lê as fontes pelos scripts das skills
  ui/                       os componentes das telas, sobre Radix e Tailwind
e2e/                        as telas num navegador, contra o serviço simulado
e2e-vscode/                 a extensão num VS Code de verdade, e o simulador de sessões
docs/
```

## Escolhas de tecnologia

| Camada | Escolha | Por quê |
|---|---|---|
| Linguagem | TypeScript em todas as peças | Um contrato só para todos os lados |
| Serviço | Node, com Fastify | Processo de longa vida, validação por esquema, WebSocket |
| Banco | SQLite (`better-sqlite3`) | Zero instalação |
| Tempo real | WebSocket para eventos, HTTP para comandos | Um canal por cliente, retomado do último evento |
| Telas | React, Vite, Tailwind v4, Radix Primitives | O Radix segue mantido |
| Componentes | Pacote próprio (`packages/ui`) em cima do Radix | As telas não importam o Radix direto |
| Grafo do loop | React Flow (`@xyflow/react`), dentro de `packages/ui` | Licença MIT e teclado por padrão |
| Dados nas telas | TanStack Query, mais um armazenamento alimentado pelo WebSocket | Retrato por consulta, atualização por evento |
| Extensão | API do VS Code, com `ws` para os eventos | Cliente do mesmo contrato |
| Repositório | pnpm e Turborepo | Vários pacotes, um comando |
| Testes | Vitest e Playwright | O Playwright abre o navegador e o VS Code de verdade |

As fontes de cada escolha estão em [`pesquisa.md`](pesquisa.md). As decisões estão em [`decisions/`](decisions/).

## Qualidade

Os portões estão em [`qualidade.md`](qualidade.md). Em resumo: TypeScript estrito, lint sem comentário, fronteiras
entre pacotes conferidas por ferramenta, testes com cobertura, as telas num navegador e a extensão num VS Code de
verdade. Nenhum teste automático gasta token.

## Plataformas

O serviço e as telas precisam rodar em macOS e em Windows, porque as skills rodam nos dois. A prova em Windows ainda
não foi feita.
