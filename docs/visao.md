# Visão

## O problema

Hoje o trabalho acontece em vários lugares ao mesmo tempo:

- As tarefas estão no board (ClickUp, Jira), nas revisões de código (GitHub, GitLab) e nas conversas (Microsoft Teams).
- O trabalho em si acontece no terminal, conversando com o Claude Code e rodando as skills do projeto.
- Os agentes rodam em segundo plano. Quando um deles para com uma dúvida, só vê quem está olhando aquele terminal.
- O planejamento do que vem depois fica na cabeça, ou num arquivo solto.

O terminal é poderoso, mas esconde o estado. Não dá para ver de relance o que está rodando, o que está parado e o que
espera uma resposta. E ele afasta quem não é programador.

## O que é o Crowd Control

O Crowd Control é um painel único para o trabalho do dia. Ele faz três coisas:

1. **Junta os afazeres.** Tarefas, revisões, menções e pendências de todas as fontes aparecem numa lista só, ou num
   kanban.
2. **Dirige o Claude Code pela tela.** Tudo que hoje se faz no terminal se faz na interface, com o mesmo motor e o
   mesmo poder: as mesmas skills, os mesmos agentes, as mesmas ferramentas.
3. **Mostra o que precisa de você.** Pergunta de agente, pedido de permissão, revisão esperando, loop pausado: tudo
   isso vai para um lugar só, no topo da tela.

## Para quem

| Perfil | O que ganha |
|---|---|
| Dev que já usa o Claude Code no terminal | Vê todos os agentes de uma vez, responde dúvidas sem caçar a aba certa, planeja o dia num lugar |
| Dev novo no escritório | Configura a máquina por um assistente de passos, em vez de ler um manual |
| Pessoa que não programa (futuro) | Pede e acompanha um trabalho por botões e formulários, sem saber o que é um terminal |

## Princípios

Estes princípios decidem os casos de dúvida. Uma proposta que quebra um deles precisa de uma decisão registrada
(`docs/decisions/`).

1. **O motor é o Claude Code.** O Crowd Control não reimplementa agente, ferramenta nem permissão. Ele hospeda sessões do
   Claude Code e desenha na tela o que ele emite.
2. **Paridade com o terminal.** Se dá para fazer no CLI, dá para fazer no Crowd Control. Quando a tela ainda não tem um
   controle próprio, a conversa livre com o agente cobre o caso.
3. **A fonte continua sendo a fonte.** O board manda no status da tarefa. O repositório manda nas skills e na
   configuração. O Crowd Control lê, mostra e escreve de volta na fonte. Ele nunca vira uma segunda verdade.
4. **O que pede você vem primeiro.** Nenhuma dúvida de agente fica escondida. A caixa de atenção é a primeira coisa
   da tela, e é o que dispara notificação.
5. **Local primeiro, time depois.** Os agentes rodam na máquina de cada pessoa, com os repositórios e as credenciais
   dela. O que é do time (visão compartilhada, políticas) entra depois, sem reescrever a base.
6. **Fonte de tarefa é plugin.** Entrar com uma fonte nova não mexe no núcleo.
7. **Segredo não passa pelo modelo.** Token e senha vão da tela direto para o cofre local. O agente recebe só o nome
   da chave.
8. **A tela não inventa permissão.** Ação destrutiva ou que sai da máquina pede o seu sim, como no terminal.
9. **Vários projetos, uma tela.** O painel orquestra vários projetos ao mesmo tempo. Cada sessão carrega as skills e
   as regras do projeto dela. A caixa de atenção, a árvore de agentes e o plano são um só para todos.

## O que o Crowd Control faz

### Afazeres e planejamento

- Lista única de itens de trabalho, com filtro por fonte, projeto, status e prazo.
- Kanban com as colunas reais do board de origem. Arrastar um cartão muda o status na fonte.
- Plano dos próximos dias: ordem, estimativa e o que entra em cada dia. Esses campos são só do Crowd Control.
- Cada item mostra o que está ligado a ele: branch, revisão, sessões de agente, horas lançadas e os entregáveis, como
  o relatório de entrega.

### Agentes

- Pedir com uma frase e um anexo, de qualquer tela: "termina isso aqui", mais um print. O pedido vai para o agente
  do projeto escolhido.
- Iniciar, retomar, interromper e encerrar sessões do Claude Code, em vários projetos ao mesmo tempo.
- Árvore ao vivo: sessão, agente principal, subagentes, tarefas em segundo plano. Cada nó mostra estado, o que está
  fazendo, tempo e custo.
- A conversa completa de cada sessão: mensagens, chamadas de ferramenta, diffs, resultados.
- O fluxo de cada trabalho, em caixas e setas: o passo que roda agora, o que vem depois e o que roda em paralelo.
  Vale para qualquer skill com mais de um passo, e principalmente para o loop.
- Ações prontas que rodam as skills do projeto: "Implementar", "Revisar", "Entregar", "Lançar horas".
- Sessões abertas no terminal também aparecem, em modo de observação.
- O histórico de conversas de cada projeto. Uma conversa antiga do terminal continua no painel, com todo o contexto,
  ou vira uma cópia.
- Cada pedido diz se a tarefa é complexa ou simples, e isso define o modelo e o esforço: por padrão, Opus no esforço
  `xhigh` para a complexa e Opus no `medium` para a simples. Os dois perfis são editáveis.
- O agente do projeto escolhe, entre esses dois níveis, o de cada subagente que lança, como a thread principal faz no
  terminal.
- Os agentes podem ficar sempre no modo automático. O que o classificador barrar chega como pedido de autorização, e
  o agente espera.
- O que o motor está fazendo aparece na hora: compactando o contexto, pensando, rodando uma ferramenta demorada,
  tentando de novo uma chamada.

### Atenção

- Uma caixa única com tudo que espera você: pergunta de agente (com as opções para clicar), pedido de permissão,
  loop pausado, revisão pedida, menção, pipeline que falhou.
- Som e notificação do sistema quando um agente passa a esperar você, mesmo com o painel fechado. Um sino no
  cabeçalho liga e desliga.
- Contador sempre visível, inclusive no título da aba.

### Ajuda e primeiros passos

- Um botão "?" no cabeçalho abre o menu do que o painel faz.
- Cada entrada inicia um guia, que conduz a pessoa pela interface até ela disparar a função escolhida.
- Na primeira vez, o guia de primeiros passos se oferece sozinho: adicionar um projeto e fazer o primeiro pedido.

### Configuração

- Assistente de primeira execução: confere o Claude Code, conecta as fontes, registra os projetos.
- Assistente por projeto: faz na tela o que a skill de setup faz no terminal (ferramentas, chaves, identidade, notas).
- Tela de conexões: estado de cada fonte, último sincronismo, erro quando houver.

## Fora do escopo, por enquanto

- Rodar agentes em servidor compartilhado. Os agentes rodam na máquina de quem pediu.
- Substituir o board. O Crowd Control não cria fluxo de status próprio.
- Outro motor de agente que não o Claude Code.
- Aplicativo de celular.

## Mapa de telas

| Tela | Para quê |
|---|---|
| Início | A caixa de atenção, os pedidos em andamento, o que está rodando agora e o plano de hoje |
| Tarefas | Lista e kanban de todas as fontes |
| Planejamento | Os próximos dias e a ordem do que vem |
| Agentes | A árvore de sessões e subagentes de todos os projetos |
| Sessão | A conversa com um agente, com as perguntas e permissões dele, e o fluxo do trabalho |
| Loop | O grafo dos itens de um loop, com raias, dependências e o que pode começar agora |
| Projetos | Os repositórios registrados, as skills e a saúde da configuração de cada um |
| Conexões | As fontes ligadas e o estado de cada uma |
| Configuração | Os assistentes de setup, as políticas de permissão e as notificações |

## Vocabulário

| Termo | Significado |
|---|---|
| Item de trabalho | Uma tarefa, revisão ou pendência vinda de uma fonte |
| Fonte | Um sistema de onde vêm itens: board, hospedagem de código, chat |
| Conector | O plugin que fala com uma fonte |
| Sessão | Uma conversa do Claude Code, com o histórico dela |
| Sessão gerenciada | Sessão iniciada pelo Crowd Control. Ele controla tudo |
| Sessão observada | Sessão iniciada no terminal. O Crowd Control só mostra |
| Pendência de atenção | Qualquer coisa que espera uma resposta sua |
| Pedido | Uma instrução da pessoa a um agente: uma frase, com ou sem anexo |
| Agente do projeto | A sessão principal de um projeto. Recebe os pedidos e dispara os outros agentes |
| Ação | Um botão que roda uma skill com os argumentos certos |
| Fluxo | Os passos de um trabalho, com o estado de cada um e a ordem entre eles |
| Entregável | O que uma skill produz para uma pessoa abrir: um relatório, uma revisão, um documento |
| Guia | Uma sequência de passos que conduz a pessoa pela interface até ela usar uma função |
