# Fluxos

Todo trabalho com mais de um passo aparece no painel como um fluxo: um desenho de caixas e setas que mostra o que já
foi feito, o que roda agora, o que vem depois e o que roda em paralelo.

O fluxo é uma visão só de leitura. Ele não orquestra nada. Quem conduz o trabalho continua sendo a skill, dentro da
sessão do Claude Code.

## O que a pessoa vê

- **O que roda agora**, com o agente que está em cada passo.
- **O que vem depois:** os passos que já podem começar.
- **O que roda em paralelo**, em raias lado a lado.
- **O que espera você**, marcado no próprio passo e ligado à caixa de atenção.
- **O que falhou ou está bloqueado**, e por quê.

Clicar num passo abre o detalhe: o trecho da conversa, o subagente, o comando que rodou ou a pergunta pendente.

O mesmo fluxo tem duas apresentações, feitas do mesmo dado:

| Apresentação | Para quê |
|---|---|
| **Grafo** | Caixas e setas, com raias e grupos que abrem e fecham. Mostra paralelismo e dependência de relance |
| **Passos** | A mesma informação em lista hierárquica. Serve a leitor de tela, tela pequena e a quem prefere ler |

Uma versão resumida, de uma linha, aparece no cabeçalho da sessão e no cartão da tarefa. Exemplo: "Revisão · 3 de 5
revisores".

## O modelo

Um fluxo é um grafo com níveis. Serve para qualquer skill, porque não sabe nada de skill nenhuma.

```ts
interface Flow {
  id: string;
  title: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

interface FlowNode {
  id: string;
  label: string;
  kind: 'step' | 'item' | 'agent' | 'check' | 'decision' | 'group';
  state: FlowNodeState;
  certainty: 'confirmed' | 'assumed';
  parentId?: string;
  lane?: string;
  startedAt?: string;
  endedAt?: string;
  refs: FlowNodeRefs;
}

type FlowNodeState =
  | 'pending' | 'ready' | 'running' | 'waiting-for-you' | 'queued'
  | 'done' | 'failed' | 'blocked' | 'skipped';

interface FlowEdge {
  from: string;
  to: string;
  kind: 'then' | 'needs';
}
```

| Conceito | Como sai do modelo |
|---|---|
| O que roda agora | Os nós em `running` |
| O que vem depois | Os nós em `ready`: pendentes, com todas as dependências feitas |
| Em paralelo | Nós em raias diferentes, ou rodando ao mesmo tempo |
| Um passo dentro de outro | `parentId`. Um nó abre e mostra o fluxo de dentro |
| A que o nó se refere | `refs`: sessão, subagente, chamada de ferramenta, item de trabalho, pendência |

`queued` é o passo que espera a máquina (`docs/arquitetura.md`, "Vários projetos ao mesmo tempo").

### Confirmado ou suposto

Todo nó diz como o painel sabe o estado dele:

- **confirmado:** um sinal real disse isso. Um comando rodou, um subagente terminou, a skill gravou o estado.
- **suposto:** o painel deduziu pela ordem. O passo 4 começou, então o 3 deve ter terminado.

O grafo desenha o suposto com traço pontilhado. Um passo que nunca deu sinal aparece como "sem sinal", e nunca como
feito. A tela não afirma o que não mediu.

## De onde vem um fluxo

São quatro fontes. Elas se somam: quanto mais a skill declara, mais completo fica o desenho. Sem declaração nenhuma,
as duas primeiras já funcionam para qualquer sessão.

| # | Fonte | Precisa de quê | O que dá |
|---|---|---|---|
| 1 | **Estrutura observada** | Nada | O que aconteceu e o que roda agora |
| 2 | **Lista de tarefas do agente** | Nada | O que ainda falta, quando o agente planeja em lista |
| 3 | **Fluxo declarado pela skill** | Um arquivo ao lado da skill | O mapa inteiro desde o início, com os passos que ainda nem começaram |
| 4 | **Estado gravado pela skill** | Um script que responde em JSON | O estado exato, mantido pela própria skill |

### 1. Estrutura observada

Sai do que o Claude Code já emite, sem configurar nada:

- cada skill chamada vira um nó. O sinal é a chamada da ferramenta `Skill`, ou o hook de expansão quando a pessoa
  digita o comando;
- cada subagente vira um nó, filho do passo que o disparou;
- subagentes que rodam ao mesmo tempo aparecem em paralelo;
- tarefas em segundo plano viram nós com estado próprio;
- o resto vira blocos de atividade: ler, editar, testar, abrir a tela, perguntar.

Funciona também para sessão aberta no terminal, porque os hooks de observação trazem os mesmos fatos.

Essa fonte mostra bem o passado e o presente. Ela não sabe o futuro.

O Claude Code não avisa quando uma skill termina. O painel fecha o nó quando outra skill começa ou quando o turno
acaba, e marca esse fim como suposto. A exceção é a skill que roda em contexto separado: ela tem resultado próprio, e
o fim é confirmado.

### 2. Lista de tarefas do agente

O Claude Code tem ferramentas de lista de tarefas (`TaskCreate`, `TaskUpdate`, `TaskList`), com três estados
(pendente, em andamento, concluída) e dependência entre tarefas. Cada tarefa vira um nó, com o estado que o agente
marcou, e cada dependência vira uma seta. É a fonte genérica do "o que vem depois".

Essas ferramentas vêm ligadas por padrão só em alguns modelos. Nas sessões que o painel gerencia, ele as liga sempre.

A lista muda durante o trabalho, e o desenho acompanha: tarefa criada, renomeada, concluída ou apagada, e
dependência nova. Quando o agente consulta a própria lista (`TaskList`), a resposta do motor substitui a lista do
painel. Assim o desenho nunca fica preso à primeira versão do plano.

### 3. Fluxo declarado pela skill

A skill descreve os próprios passos num arquivo `flow.json`, ao lado do `SKILL.md`. O arquivo mora no repositório das
skills, porque descreve a skill e muda com ela.

```json
{
  "schema_version": 1,
  "title": "Entrega",
  "steps": [
    { "id": "sides", "label": "Que lados a mudança toca", "anchor": "## 2 · Which sides it touches" },
    {
      "id": "gates",
      "label": "Portões",
      "anchor": "## 3 · Running the gates",
      "kind": "check",
      "needs": ["sides"],
      "enter": [{ "command": "deliver/gates\\.py" }],
      "heavy": true
    },
    {
      "id": "reviewers",
      "label": "Revisores",
      "anchor": "## 5 · Mandatory reviewers",
      "needs": ["gates"],
      "uses": "review"
    },
    {
      "id": "open",
      "label": "Abrir a revisão",
      "anchor": "## 10 · Opening it",
      "needs": ["reviewers"],
      "enter": [{ "command": "gh pr create" }]
    }
  ]
}
```

- `needs` desenha as setas. Dois passos sem caminho entre eles podem rodar em paralelo.
- `uses` encaixa o fluxo de outra skill dentro do passo. O passo "Revisores" abre e mostra o fluxo da revisão.
- `when` marca o passo que só existe em certos casos, como "abrir a tela" quando a mudança toca algo que renderiza. Um
  passo que não se aplica aparece como pulado.
- `anchor` liga o passo a um título do `SKILL.md`. Um teste no repositório das skills falha se o título sumir. Assim o
  desenho não fica para trás da skill em silêncio.
- `heavy` marca o passo que entra na fila da máquina.

#### Como o painel sabe em que passo está

Cada passo declara os sinais de entrada (`enter`) e, se quiser, os de saída (`done`). Um sinal é um fato que o Claude
Code emite quando a skill age:

| Sinal | Casa com |
|---|---|
| `skill` | Uma skill foi chamada |
| `command` | Um comando de shell que casa com a expressão |
| `agent` | Um subagente de certo tipo começou ou terminou |
| `tool` | Uma ferramenta foi usada, como o navegador |
| `file` | Um arquivo que casa com o padrão foi escrito |
| `marker` | Um marcador explícito que a skill emite |

A preferência é pelo sinal natural: algo que a skill já faz naquele passo, como rodar o script dos portões. Assim a
skill não ganha instrução nova, e o desenho não depende de o agente lembrar de avisar. O marcador explícito fica para
o passo que não tem ação própria.

Os sinais valem para sessão gerenciada e para sessão do terminal.

### 4. Estado gravado pela skill

Algumas skills já guardam o próprio estado. O loop é o caso principal: o registro dele tem cada item com estado, raia
e dependências. Para essas, o `flow.json` aponta um comando que devolve o fluxo pronto:

```json
{
  "schema_version": 1,
  "title": "Loop",
  "state": {
    "command": "python3 .claude/skills/workflow-loop/ledger.py {scope} flow --json",
    "watch": [".claude/loops/{scope}.md"]
  },
  "item_flow": "implement"
}
```

- O painel roda o comando quando um arquivo de `watch` muda.
- O comando devolve nós e setas no formato do modelo, mais a lista do que pode começar agora.
- `item_flow` diz qual fluxo se encaixa dentro de cada item em andamento.

**Quem decide o que vem depois é a skill, não o painel.** A escolha do próximo item do loop depende do modo e do limite
por raia. Essa regra já está no script do loop. O painel só mostra o que o script responde.

## O loop, de ponta a ponta

É o caso que mais importa, e junta as quatro fontes:

```mermaid
flowchart LR
  subgraph docs["raia: docs"]
    i1["1 · Levantamento<br/>feito"]
    i4["4 · Documentos<br/>pendente"]
  end
  subgraph back["raia: back"]
    i2["2 · API<br/>rodando"]
  end
  subgraph front["raia: front"]
    i3["3 · Tela<br/>rodando"]
    i5["5 · Ajustes<br/>bloqueado por pergunta"]
  end
  i1 --> i2
  i1 --> i3
  i2 --> i4
  i3 --> i4
  i3 --> i5
```

- **Nível do loop:** os itens, as raias e as dependências vêm do registro do loop (fonte 4). Os itens 2 e 3 rodam em
  paralelo, em raias diferentes. O item 4 espera os dois.
- **Dentro de um item em andamento:** os passos de construir, revisar e entregar vêm do fluxo declarado de cada skill
  (fonte 3).
- **Dentro da revisão:** cada revisor é um subagente, em paralelo, e o consolidador vem depois (fonte 1).
- **Pergunta aberta no loop:** marca o item como "espera você" e aparece na caixa de atenção.

O modo do loop e o limite de agentes aparecem no topo do grafo. Pausar, retomar e trocar o modo são botões que chamam
o script do loop.

## Entregáveis

Várias skills terminam em algo feito para uma pessoa abrir: o relatório de entrega do loop, a revisão aberta, o
documento de levantamento, a nota de release. No painel isso é um **entregável**, e ele não fica perdido no meio da
conversa.

Um entregável tem tipo (página, revisão, documento ou arquivo), título e endereço. Ele nasce de quatro jeitos:

| Origem | Exemplo |
|---|---|
| **Observado na sessão** | O agente publicou uma página e recebeu o link. O agente abriu uma revisão e o comando devolveu o endereço |
| **Entregue pelo agente** | O agente fez um arquivo para a pessoa e o entregou pela ferramenta do painel (ADR-0019) |
| **Declarado pela skill** | Um passo do `flow.json` diz o que produz, com `produces` |
| **Lido do estado da skill** | O registro de entregas do projeto já lista cada revisão aberta, com o cartão dela |

```json
{
  "id": "report",
  "label": "Relatório de entrega",
  "anchor": "## The delivery report",
  "needs": ["deliver"],
  "uses": "delivery-report",
  "produces": [{ "kind": "report", "title": "Relatório de entrega", "from": { "tool": "Artifact" } }]
}
```

`from` usa os mesmos sinais dos passos: uma ferramenta, um comando com o endereço na saída, ou um arquivo escrito.

O link aparece em todo lugar onde a pessoa procuraria:

| Lugar | Como aparece |
|---|---|
| O passo do fluxo que o produziu | Um selo no nó, que abre o entregável |
| O cartão da tarefa, na lista e no kanban | Um ícone por tipo. O relatório de um loop fica a um clique do cartão |
| O detalhe do item de trabalho | A lista de tudo que já foi produzido para aquele item |
| O pedido | No resumo final, junto do que foi feito |
| A tela do loop | No topo do grafo, quando o loop fecha |
| A conversa | Um cartão no ponto em que a entrega aconteceu, com o link |
| A sessão | Na lateral, na ordem em que apareceram |
| O projeto | Uma lista de entregáveis, com filtro por tipo |

O painel guarda o endereço, não o conteúdo. Link de fora abre fora. Arquivo entregue abre pelo painel, do jeito
seguro descrito na ADR-0019.

## O setup também é um fluxo

O assistente de configuração é o fluxo declarado da skill de setup, desenhado como passos de formulário. Não há um
segundo mecanismo de passos no painel.

## Como entra na arquitetura

- **Módulo novo no serviço local, "Fluxos".** Ele lê as quatro fontes e mantém um fluxo por sessão e um por loop.
- **Eventos novos:** `flow.defined`, `flow.structure_changed`, `flow.node_changed`, `deliverable.recorded`. O fluxo é
  uma projeção do registro de eventos, como a árvore de agentes.
- **A árvore de agentes e o fluxo são a mesma informação vista de dois jeitos.** A árvore responde "quem está
  rodando". O fluxo responde "em que ponto do trabalho estamos".
- **Na tela:** React Flow (`@xyflow/react`) para o grafo, com o elkjs calculando a posição das caixas. O grafo não é
  editável. As duas bibliotecas ficam dentro de `packages/ui`.

## O que muda no repositório das skills

1. `ledger.py <escopo> flow --json`: itens, raias, dependências, estados, perguntas e o que pode começar agora.
2. Um `flow.json` para as skills de loop, construção, revisão, entrega e setup, com o `produces` de cada entregável.
3. Um teste que confere cada `anchor` contra os títulos do `SKILL.md`.
4. Um marcador explícito, pequeno, para o passo que não tem sinal natural.

Nenhuma dessas mudanças altera o que a skill faz no terminal.

## Ainda não confirmado

A documentação oficial foi conferida em 25/11/2026. Ela confirma que as ferramentas de tarefa, a chamada de skill e
os subagentes existem como descrito. Os tipos do SDK trazem os campos das ferramentas de tarefa (`subject`, `status`,
`addBlocks`, `addBlockedBy`), e o painel já os lê. Estes pontos seguem em aberto:

- Se um subagente comum divide a lista de tarefas com a sessão que o criou.
- Os campos de entrada da ferramenta `Skill` e dos hooks de tarefa e de expansão de comando.
- Se os fluxos determinísticos do próprio Claude Code, que declaram fases, expõem o progresso para o programa
  hospedeiro. O recurso é documentado, e a exposição não. Se expuserem, viram uma quinta fonte.
- O comportamento do elkjs com grupos dentro de grupos, no tamanho real de um loop.

Cada item entra como verificação na fase 0 (`docs/plano.md`).
