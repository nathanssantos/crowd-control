# Crowd Control

Um painel local que junta os afazeres de várias fontes e dirige o Claude Code pela tela.

- **Afazeres num lugar só.** Tarefas, revisões e menções do board, da hospedagem de código e do chat, em lista ou em
  kanban, com o plano dos próximos dias.
- **O Claude Code, com o mesmo poder do terminal.** As mesmas skills, os mesmos agentes e as mesmas ferramentas, com a
  árvore de agentes e subagentes ao vivo.
- **Pedir como no terminal.** Uma frase e um print colado, para o agente do projeto que você escolher.
- **O fluxo de cada trabalho.** Caixas e setas mostram o passo que roda, o que vem depois e o que roda em paralelo,
  para qualquer skill de vários passos.
- **Vários projetos ao mesmo tempo.** Cada sessão com as skills do projeto dela, e a máquina dividida entre eles sem
  colisão.
- **O que espera você, no topo.** Pergunta de agente, pedido de permissão, revisão pedida e loop pausado caem numa
  caixa só.
- **Setup por assistente.** O que hoje se configura no terminal se configura em passos, na tela.

## Situação

O projeto está na fase de plano. Ainda não há código. O próximo passo é a fase 0 de [`docs/plano.md`](docs/plano.md).

## Por onde ler

| Documento | Responde |
|---|---|
| [`docs/visao.md`](docs/visao.md) | O que é, para quem e os princípios que decidem as dúvidas |
| [`docs/arquitetura.md`](docs/arquitetura.md) | As peças, o modelo de dados, a estrutura do repositório e a base técnica |
| [`docs/motor-claude-code.md`](docs/motor-claude-code.md) | Como o painel dirige o Claude Code e mantém a paridade com o terminal |
| [`docs/skills-e-setup.md`](docs/skills-e-setup.md) | Como as skills viram botões e como o setup vira assistente |
| [`docs/pedidos.md`](docs/pedidos.md) | Como pedir algo ao agente de um projeto, com uma frase e um anexo |
| [`docs/fluxos.md`](docs/fluxos.md) | Como o painel mostra em que passo cada trabalho está, o que vem depois e o que é paralelo |
| [`docs/conectores.md`](docs/conectores.md) | O contrato de conector e o que se sabe de cada fonte |
| [`docs/seguranca.md`](docs/seguranca.md) | As ameaças e os controles |
| [`docs/plano.md`](docs/plano.md) | As fases, a prova de cada uma, as decisões em aberto e os riscos |
| [`docs/pesquisa.md`](docs/pesquisa.md) | O que já existe, o que as fontes dizem e os links |
| [`docs/decisions/`](docs/decisions/) | As decisões registradas, uma por arquivo |

## A ideia em uma figura

```mermaid
flowchart LR
  fontes["Board, código, chat"] --> painel
  subgraph maquina["Sua máquina"]
    painel["Crowd Control"]
    agentes["Sessões do Claude Code<br/>com as skills do projeto"]
    painel <--> agentes
  end
  painel --> voce["O que espera você"]
```

## Decisões já tomadas

| # | Decisão |
|---|---|
| [0001](docs/decisions/adr-0001-motor-claude-code-pelo-agent-sdk.md) | O motor é o Claude Code, dirigido pelo Agent SDK |
| [0002](docs/decisions/adr-0002-servico-local-e-painel-web.md) | Serviço local separado do painel web |
| [0003](docs/decisions/adr-0003-registro-de-eventos-e-canal.md) | Registro de eventos como fonte do estado da tela |
| [0004](docs/decisions/adr-0004-conector-com-contrato-e-ponte-para-as-skills.md) | Fonte de tarefa é conector, e o primeiro é a ponte para as skills |
| [0005](docs/decisions/adr-0005-skill-nunca-se-reimplementa.md) | Skill nunca se reimplementa |
| [0006](docs/decisions/adr-0006-base-tecnica.md) | Base técnica |
| [0007](docs/decisions/adr-0007-autenticacao-do-claude.md) | Autenticação do Claude (em aberto para o escritório) |
| [0008](docs/decisions/adr-0008-varios-projetos-numa-maquina.md) | Vários projetos numa máquina: isolamento por projeto, arbitragem pela máquina |
| [0009](docs/decisions/adr-0009-fluxo-generico-de-varias-fontes.md) | Fluxo genérico: um modelo, várias fontes |
| [0010](docs/decisions/adr-0010-pedido-agente-do-projeto-e-anexo.md) | Pedido: o agente do projeto recebe, a frase instrui, o anexo descreve |
