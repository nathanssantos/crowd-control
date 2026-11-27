# Fluxos

Um loop aparece na tela como um fluxo: caixas e setas que mostram o que já foi feito, o que roda agora, o que pode
começar e o que espera outro item. O modelo é genérico ([ADR-0009](decisions/adr-0009-fluxo-generico-de-varias-fontes.md)).
Hoje a única fonte de fluxo é o registro do loop.

O fluxo é uma visão de leitura. Ele não orquestra nada. Quem conduz o loop é a skill do loop, no terminal.

## O que a pessoa vê

- **O que roda agora** e **o que pode começar**, destacados.
- **As raias** (docs, back, front), lado a lado.
- **As dependências**, como setas. Uma dependência de um item que não existe aparece no item bloqueado, com o motivo.
- **As perguntas abertas**, acima do grafo. A que bloqueia vem marcada.
- **O modo e o limite de agentes**, no topo.

Clicar num item abre o detalhe: o estado, a raia, do que depende e, quando o loop está parado, os botões de marcar
como concluído, descartar ou reabrir.

O mesmo fluxo tem duas apresentações, feitas do mesmo dado:

| Apresentação | Para quê |
|---|---|
| **Grafo** | Caixas e setas, com raias. Mostra paralelismo e dependência de relance |
| **Lista** | A mesma informação em lista. Serve a leitor de tela, tela estreita e a quem prefere ler |

Em tela estreita, só a lista aparece.

## O modelo

O contrato está em `packages/protocol`. Um fluxo é um grafo de nós e setas:

| Conceito | Como sai do modelo |
|---|---|
| Nó | Um item do loop, com rótulo, estado, raia e o número do item |
| Estado | `pending`, `ready`, `running`, `waiting`, `queued`, `done`, `failed`, `blocked` ou `skipped` |
| Seta | `needs`, quando um item espera outro; `then`, quando um vem depois do outro |
| O que vem depois | Os nós em `ready`: pendentes, com todas as dependências feitas |
| Certeza | `confirmed`, quando o registro diz; `assumed`, quando foi deduzido. O suposto aparece com traço pontilhado |

`loopFlow`, de `packages/core`, monta o fluxo a partir do registro. `layoutFlow` calcula a posição das caixas.

## De onde vem o fluxo de um loop

O registro do loop mora no projeto, em `.claude/loops/<escopo>.md`. O serviço o lê pela ponte da skill, com o código
da própria skill ([ADR-0017](decisions/adr-0017-loop-lido-pela-ponte.md)). As rotas estão em [`api.md`](api.md).

**Quem decide o que vem depois é a skill, não a tela.** A escolha do próximo item depende do modo e do limite por raia.
Essa regra já está no script do loop. A tela só mostra o que o script responde.

Pausar com uma pergunta, retomar, trocar o modo e concluir chamam o mesmo script
([ADR-0021](decisions/adr-0021-pausar-retomar-e-trocar-o-modo-pela-tela.md)). Retomar não inicia agente: quem toca o
loop continua sendo uma sessão no terminal.

Um loop pausado com pergunta e um loop que terminou viram pendências do projeto. Elas aparecem na lista "Precisa de
você", da extensão.

## O que muda no repositório das skills

1. `ledger.py <escopo> flow --json`: itens, raias, dependências, estados, perguntas e o que pode começar agora. Hoje a
   ponte monta isso a partir do estado do loop.

Essa mudança não altera o que a skill faz no terminal.
