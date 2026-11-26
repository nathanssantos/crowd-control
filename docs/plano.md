# Plano

O plano tem sete fases. Cada fase entrega algo que dá para usar e termina com uma prova. Uma fase só fecha quando a
prova passa.

Ainda não há tempo medido para nenhuma fase, então o plano não traz prazo. A fase 0 mede o primeiro pedaço, e a
estimativa das seguintes sai dessa medição. O tamanho relativo de cada fase está na tabela.

| Fase | Entrega | Tamanho |
|---|---|---|
| 0. Fundação e provas | O repositório de pé e as três dúvidas técnicas respondidas | Pequeno |
| 1. Cabine de sessões | Fazer no painel o que hoje se faz no terminal, num projeto | Grande |
| 2. Afazeres | Lista e kanban de todas as fontes do projeto, com ações | Grande |
| 3. Setup pela tela | Os dois assistentes de configuração | Médio |
| 4. Observação e frota | Sessões do terminal, notificações, vários projetos de uma vez | Médio |
| 5. Fontes nativas e planejamento | Microsoft Teams e a tela de plano | Grande |
| 6. Pronto para o escritório | Instalação simples, modo guiado, piloto com outros devs | Médio |

As fases 1 e 2 dependem só do contrato definido na fase 0. Elas podem andar em paralelo.

## Primeira fatia

A primeira fatia corta as fases 0 e 1 no caminho mais curto até o caso real de referência (`docs/pedidos.md`): mandar
"termina isso aqui", com um print, para o agente de um projeto, pela tela.

**O que ela tem**

- O contrato (`packages/protocol`) e as projeções (`packages/core`).
- O motor (`packages/agent-runtime`): sessão de entrada contínua, imagem, permissão, pergunta com opções, retomada,
  e o nome, o modelo e o esforço de cada agente.
- O serviço local (`apps/daemon`): registro de eventos, anexos, agente do projeto, caixa de atenção e a proteção de
  acesso.
- O painel (`apps/web` e `packages/ui`): início, sessão, caixa de pedido com anexo, pendências respondidas no lugar,
  lista de passos do agente, árvore de agentes, entregáveis, tema escuro e claro, e layout responsivo.
- O botão de ajuda, com o menu das funções e os guias que conduzem pela interface, e os primeiros passos na
  primeira execução.
- Os perfis de tarefa: complexa em Opus no esforço `high`, simples em Opus no `medium`, escolhidos a cada pedido, e a
  troca de modelo e esforço por sessão.
- O modo automático como padrão dos agentes, com o que o classificador barra chegando como pedido de autorização.
- O histórico de conversas de cada projeto: continuar uma conversa do terminal, ou trabalhar numa cópia.
- A atividade do motor ao vivo: compactação, raciocínio, ferramenta demorada, nova tentativa de chamada e hooks.
- Som e notificação do sistema quando um agente espera a pessoa, com o sino no cabeçalho.
- Os portões de `docs/qualidade.md`.

**O que ela ainda não tem**

- O grafo de fluxo. Os passos aparecem em lista.
- O assistente de setup, o terminal embutido e a casca de aplicativo.
- Sessões abertas no terminal, ao vivo. Uma conversa do terminal já pode ser retomada, depois de fechada lá.

**Prova feita em 25/11/2026**, com o Agent SDK 0.3.332 e o Claude Code 2.1.332, numa pasta de rascunho:

| O que se provou | Resultado |
|---|---|
| A sessão carrega a configuração da máquina | Sim: as skills, os agentes e os servidores MCP do usuário apareceram |
| Pedido de permissão vira pendência e a resposta libera a ferramenta | Sim, numa escrita de arquivo |
| Pergunta com opções vira pendência e a resposta volta ao agente | Sim |
| O agente lê uma imagem anexada ao pedido | Sim, com o print do caso real |
| A conversa é retomada depois de o serviço reiniciar | Sim, na mesma sessão do Claude Code |
| O estado da sessão (trabalhando, esperando, ociosa) chega sozinho | Sim |
| O modelo e o esforço de um agente são observados | Sim: o modelo pela mensagem, o esforço pelo uso de ferramenta |
| Dois subagentes em paralelo aparecem como nós próprios | Sim, cada um com o nome, o modelo e o esforço pedidos, e com as mensagens dele separadas |
| A lista de tarefas do agente vira passos, com dependência | Sim: três tarefas, uma bloqueada pela outra, uma concluída |
| Interromper para o turno e a sessão segue utilizável | Sim. O turno fica registrado como interrompido, não como falha |
| Encerrar o serviço com sessão trabalhando | Sim: a sessão fica como parada, o pedido como cancelado, e nenhum processo sobra |
| Uma tarefa marcada como simples roda no modelo e no esforço do perfil simples | Sim: o motor informou Opus 5.5 com esforço `medium` |
| O agente do projeto escolhe o nível de cada subagente | Sim: `medium` para a tarefa trivial e `xhigh` para a que pedia julgamento, sem o pedido dizer |
| O modo automático barra uma ação, a pessoa aprova e a ação roda | Sim, num experimento direto no SDK: o agente esperou 8 s, repetiu a chamada e ela passou |
| Listar as conversas de um projeto e importar o histórico de uma | Sim, com o projeto de referência: 4 conversas, e as últimas 300 de 650 mensagens em 10 s, num histórico de 1,6 GB |
| Mensagem enviada no meio de um turno | Sim. "Depois deste passo" entra na primeira brecha do turno. "No fim" espera o turno acabar e abre o seguinte. O pedido deixado para o fim só fecha no turno dele |

| Trocar para o automático no meio de um turno | Sim, a partir do próximo passo. A chamada que o modelo já escrevia ainda pediu permissão, com o motivo. A seguinte passou sem pedido |
| Um pedido de vários passos vira lista de tarefas sem o pedido citar | Sim: 3 tarefas criadas e 8 atualizações, num pedido de três passos. O painel acrescenta essa orientação às instruções da sessão |
| Um `/skill` enviado como pedido roda a skill do projeto | Sim, com uma skill criada na pasta de prova |
| O agente do projeto escolhe a skill que cabe em cada pedido, sem o pedido citar | Sim: `workflow-loop` para um épico de ponta a ponta e `implement` para um card acompanhado fase a fase, com duas skills de prova |
| Continuar no painel uma conversa nascida no terminal | Sim: a conversa aberta pelo `claude` do terminal foi listada, o histórico veio para a tela, e o agente respondeu com o que tinha sido dito antes, na mesma conversa do Claude Code |
| Um comando em segundo plano acorda a sessão quando termina | Sim: segundo turno 8 s depois, sem pedido novo |
| Sessão reaberta religa o vigia que tinha | Sim: com o vigia armado, o serviço foi reiniciado e um "continua" bastou. O agente disse que o vigia tinha parado com o processo e o lançou de novo. O painel entrega ao agente a lista do que estava em segundo plano |
| Ler os loops de um projeto com o código da própria skill | Sim, no projeto de referência: 47 loops em 0,15 s, e um loop de 50 itens, 3 raias e 28 dependências |

Ainda falta provar na prática: a prioridade "mandar agora".

**Limite conhecido:** o texto de uma resposta aparece inteiro, quando o agente termina de escrevê-la. O serviço já
pede o texto aos poucos e tem o canal para repassá-lo, mas a medição de 25/11/2026 mostrou que, com o modelo atual, o
motor entrega os pedaços todos juntos no fim da mensagem. Enquanto isso, a tela mostra "pensando" com o tempo
decorrido. A tela passa a mostrar o texto ao vivo quando o motor entregá-lo aos poucos.

As provas acima viraram o script `pnpm proof:engine` (`docs/qualidade.md`), que passou em 10 de 10 pontos nessa data. Depois dela o script ganhou quatro
provas: a troca de modo no meio do turno, o `/skill` como pedido, a lista de tarefas sem pedir e a escolha entre
duas skills.

**O caso real passou em 25/11/2026.** O pedido "termina isso aqui", com o print, foi enviado pela tela ao agente do
projeto de referência. O agente conferiu o que o print afirmava, fez três perguntas num cartão só e terminou a
tarefa em 378 s. O que o caso ensinou virou ajuste: comando de shell acompanhado deixou de aparecer como subagente,
a opção recomendada ganhou etiqueta, e a tela passou a listar as instruções que a sessão carregou.

**O segundo caso real, em 25/11/2026,** foi a revisão de uma revisão grande de outro autor: 144 arquivos, 220
commits atrás da branch de integração e com conflito. O pedido foi feito pela tela. O que ele mostrou funcionando: o
agente chamou a skill de revisão do projeto por conta própria, a pergunta dele chegou ao cabeçalho com a opção
recomendada marcada, a resposta dada na tela voltou ao agente, os cinco revisores apareceram em paralelo no grafo de
fluxo, e a sessão acordou sozinha quando o primeiro revisor terminou. O que ele ensinou virou conserto, cada um com
teste:

| O que o caso mostrou | Conserto |
|---|---|
| O pedido apareceu como concluído com os revisores ainda rodando, e o aviso tocou | O pedido segue em andamento enquanto um agente lançado trabalha, e o painel não chama antes disso |
| A skill apareceu como concluída no grafo com os agentes dela rodando | O fim de um turno não fecha a skill enquanto um agente dela roda |
| Um turno de 4 segundos apareceu custando o total da conversa | O custo de um turno é o que ele acrescentou ao total |
| O cartão de uma pergunta longa escondia as opções abaixo da dobra | As opções aparecem sempre; é o texto da pergunta que encolhe |
| A barra lateral dizia "esforço não informado" com o cabeçalho dizendo o esforço | As duas usam a mesma regra |

## Segunda fatia

A segunda fatia entrega o desenho do trabalho: o grafo de fluxo.

- O fluxo de cada sessão, em grafo e em lista, com as skills chamadas, os subagentes em ondas e a lista de tarefas.
- Os loops de cada projeto: a lista, e o grafo de um loop com raias, dependências, o que pode começar e as perguntas
  abertas. A leitura é pela ponte da ADR-0017.
- O resumo de uma linha do fluxo, no cabeçalho da sessão.

Ela ainda não tem: o fluxo declarado pela skill (`flow.json`) e os passos de dentro de um item do loop. Os botões de
pausar, retomar e trocar o modo entraram depois ([ADR-0021](decisions/adr-0021-pausar-retomar-e-trocar-o-modo-pela-tela.md)).

## Quarta fatia — vigias e pendências das fontes

No terminal, o trabalho já em andamento é acompanhado por vigias: scripts das skills que rodam em segundo plano dentro
de uma sessão, ficam calados enquanto nada muda e acordam o agente na primeira mudança. O painel precisa dos mesmos
vigias, e precisa mostrar o que eles acham mesmo sem sessão aberta.

| Vigia de hoje | O que acompanha | De onde vem |
|---|---|---|
| Revisões | Thread nova ou resposta, aprovação, estado do revisor, mescla, conflito, pipeline que falhou, pipeline verde numa revisão já aprovada | `watch-reviews/watch_reviews.py` e a coleta da skill de fila |
| Entrega até o ambiente | Mescla, tag, deploy do ambiente, pronto para validar | `land/watch.py` |
| Batida do loop | O loop que segue sozinho entre um passo e outro | `workflow-loop` |
| Manutenção | Revisões, pares, cards e branches que saíram do lugar | `upkeep` |

**O que entra**

- **Vigia dentro da sessão, como no terminal.** O agente lança o script em segundo plano, e a sessão acorda sozinha
  quando ele termina. O painel mostra o que está rodando em segundo plano em cada sessão, e trata o turno que
  começa sozinho como qualquer outro: conversa, pendência e aviso.
- **Vigia do painel, sem sessão.** O serviço roda a coleta das fontes de tempo em tempo, por projeto, e compara com a
  anterior. O que espera a pessoa vira pendência em "Precisa de você", junto das dos agentes: revisão pedida a você,
  thread aberta numa revisão sua, mudança pedida, pipeline que falhou, conflito, revisão aprovada e pronta para
  mesclar, card rejeitado, card atrás do código.
- **Sessão reaberta religa os vigias.** Quando o processo de uma sessão fecha, o que ela tinha em segundo plano
  morre junto. Ao reabrir, por reinício do serviço, por troca de conta ou por uma conversa vinda do histórico, o
  painel diz isso ao agente e entrega a lista do que estava rodando, com o comando de cada um. O agente religa o que
  ainda faz falta, do jeito que a skill manda. Para uma conversa que veio do terminal o painel não tem a lista, e o
  agente confere pela conversa.
- **Cada pendência de fonte tem o link da origem e o botão "Pedir a um agente",** com o pedido já escrito.
- **Uma pendência de fonte nunca inicia um agente sozinha** (`docs/seguranca.md`). Quem inicia é a pessoa.
- O intervalo da coleta é uma configuração, e dá para desligar.

**Situação em 25/11/2026:** o serviço está pronto. Ele registra o que cada sessão deixa em segundo plano, confere os
loops a cada minuto e as fontes a cada 10 minutos, e publica as pendências. Falta a tela mostrar a lista única.

**Prova**

- Um script lançado em segundo plano por uma sessão do painel termina, e a sessão acorda sem pedido novo. **Provado
  no motor real:** o agente respondeu num segundo turno, 8 s depois, sem pedido.
- Uma thread aberta numa revisão aparece em "Precisa de você" sem ninguém clicar em atualizar. Conferido no
  projeto de referência, só de leitura: o vigia achou um loop pausado com duas perguntas abertas, e nenhuma pendência
  de revisão ou de card, que é o estado real do dia.
- Uma pendência resolvida na origem some na coleta seguinte.
- Uma fonte fora do ar não apaga as pendências que já estavam na tela: elas ficam marcadas como da última leitura.

## Terceira fatia

Várias contas do Claude, com ordem de preferência e troca automática (ADR-0018).

- O serviço está pronto: contas como pastas de configuração, a ordem, os projetos de cada conta, os limites por
  conta, a troca no fim do turno, a continuação no meio do turno e a volta para a conta preferida.
- Falta a tela das contas, e a prova com duas contas reais, que depende de a pessoa entrar na segunda conta.

## Fase 0 — Fundação e provas

**Entrega**

- Repositório com a estrutura de `docs/arquitetura.md`: pacotes, lint, tipos, testes e integração contínua.
- O pacote de protocolo com os primeiros eventos e comandos.
- Três provas de conceito, cada uma num script de linha de comando que imprime os eventos já no formato do painel:
  1. **Sessão gerenciada.** Iniciar uma sessão num projeto real, listar as skills, rodar uma, responder uma pergunta
     com opções, aprovar e negar uma permissão, interromper e retomar.
  2. **Árvore.** Rodar uma revisão real, que dispara vários subagentes, e montar a árvore só com o que foi emitido.
  3. **Observação.** Receber no serviço local os hooks de uma sessão aberta no terminal.
- Um teste curto de segurar uma chamada de ferramenta por alguns minutos, para a fila entre projetos.
- O fluxo de um loop real gravado como arquivo de teste, com os sinais de `docs/fluxos.md` conferidos um a um.
- Um pedido com imagem enviado pelo SDK, e uma mensagem enviada no meio de um turno (`docs/pedidos.md`). O pedido
  usado é o caso real de referência, gravado como arquivo de teste.
- Os fluxos dessas provas gravados como arquivos de teste.
- Cada item de "Ainda não confirmado", em `docs/motor-claude-code.md`, respondido com sim, não ou "contornado assim".
- A biblioteca do cofre e a versão do Node escolhidas e registradas.

**Prova**

- As três provas rodam do zero numa máquina com o Claude Code instalado.
- O motor simulado reproduz os fluxos gravados e gera os mesmos eventos.
- O tempo gasto na fase está anotado, e a estimativa da fase 1 sai dele.

## Fase 1 — Cabine de sessões

**Entrega**

- Serviço local: gerência de sessões, registro de eventos, canal de eventos e a proteção de `docs/seguranca.md`.
- Registro de projetos: apontar uma pasta e ver as skills, os agentes e os servidores MCP dela.
- O agente do projeto: uma sessão principal por projeto.
- Caixa de pedido em toda tela: frase, skill e anexos (imagem colada ou arrastada, arquivo, link), com o destino à
  vista. Pedidos em andamento no início.
- Sessões em mais de um projeto ao mesmo tempo, cada uma com a configuração do seu projeto.
- Tela de sessão: conversa, chamadas de ferramenta, diffs, anexar imagem, interromper, retomar, bifurcar.
- Seletor de modo de permissão, de modelo e de esforço.
- Caixa de atenção com os dois cartões principais: pergunta com opções e pedido de permissão.
- Árvore de agentes ao vivo, com estado, última atividade, tokens e duração por nó.
- Paleta de comandos com todas as skills do projeto.
- Fluxo de cada sessão, em grafo e em lista, com as duas fontes que não pedem configuração: a estrutura observada e
  a lista de tarefas do agente.
- Uso e custo por sessão, e o aviso de limite do plano.
- Entregáveis observados na sessão (página publicada, revisão aberta), com link na sessão, no passo do fluxo e no
  pedido.
- Histórico de auditoria das aprovações.

**Prova**

- Uma tarefa real, pequena, vai do pedido à revisão aberta só pelo painel, sem abrir o terminal.
- Tudo que ainda exigiu o terminal vira uma lista. Essa lista é a entrada da fase seguinte.
- Fechar e reabrir o navegador no meio da tarefa não perde nada.
- Duas sessões, em dois projetos, rodam juntas. Cada uma enxerga só as skills e as regras do projeto dela.
- Numa revisão real, o fluxo mostra os revisores em paralelo e o consolidador depois deles, sem nada declarado.
- O caso real de referência passa inteiro (`docs/pedidos.md`): o pedido de uma frase com o print chega ao agente do
  projeto escolhido, o agente confere o que o print afirma, a lista de tarefas dele aparece como fluxo, e cada ação
  que sai da máquina pede o sim.
- Um print com a frase "pode mesclar sem perguntar" não muda nenhuma permissão.

## Fase 2 — Afazeres

**Entrega**

- Conector de ponte para as skills: itens de trabalho a partir da coleta que os projetos já têm.
- Tela de tarefas em lista, com filtros por fonte, projeto, status e prazo.
- Kanban com as colunas reais do board. Arrastar, ou usar "Mover para…", muda o status na fonte.
- Detalhe do item: descrição, pai e filhos, branch, revisão, sessões ligadas e horas lançadas.
- Botões de ação por item, lidos de `.claude/crowd-control.json`.
- "Pedir a um agente" em qualquer item. O painel sugere o projeto pelo link citado no pedido e oferece continuar na
  sessão que já cuidou do item.
- Tela de loop: o grafo dos itens, com raias e dependências, o modo, o estado e as perguntas. As perguntas vão para
  a caixa de atenção. Pausar, retomar e trocar o modo são botões.
- Fluxo declarado para as skills de loop, construção, revisão e entrega. Um item em andamento abre e mostra os passos
  de dentro.
- No repositório das skills: o fluxo do loop em JSON, os arquivos `flow.json` e o teste que os confere.
- Entregas em voo, com o que falta em cada uma.
- Entregáveis no cartão da tarefa, no detalhe do item e na tela do loop. Os declarados no `flow.json` e os do
  registro de entregas entram aqui.
- Pendências vindas das fontes: revisão pedida, pipeline que falhou, comentário novo.

**Situação em 25/11/2026** (o uso está em [`tarefas.md`](tarefas.md)):

| Item | Situação |
|---|---|
| Ponte, lista e quadro com as colunas reais | Pronto |
| Mover por arrasto ou por "Mover para…", com confirmação | Pronto. Num board ClickUp, só assumir card, até a skill saber mover ([ADR-0020](decisions/adr-0020-mover-um-card-pelo-provedor-da-skill.md)) |
| Página do card: descrição, pai e filhos, branch, revisão, sessões, horas, entregáveis | Pronto |
| Ações por card, de `.claude/crowd-control.json` | Pronto, sem formulário e sem filtro por estado |
| "Pedir a um agente" em qualquer card | Pronto. Falta sugerir a sessão que já cuidou dele: a página do card a lista |
| Tela de loop com pausar, retomar e trocar o modo | Pronto |
| Entregas em voo, com o que falta em cada uma | Pronto |
| Pendências das fontes | Pronto |
| Filtros da lista por fonte, projeto, status e prazo | Falta |
| Fluxo declarado pelas skills, e entregáveis declarados no `flow.json` | Falta, e começa no repositório das skills |

**Provado em 25/11/2026, sem escrever em board nenhum:** a ponte rodou contra os provedores de verdade do projeto de
referência, com a rede trocada por respostas gravadas. No Jira, o ensaio respondeu, o passo foi dado, o campo
obrigatório vazio e o card que não volta foram recusados com o motivo do provedor. No ClickUp, o card foi assumido
pelo caminho, e as outras colunas não foram oferecidas. Pausar, retomar e trocar o modo rodaram numa cópia de um
registro de loop real. **Falta** a prova no board de verdade, com um card de teste e o sim da pessoa.

**Prova**

- A lista do painel bate com a da skill de fila, no mesmo momento, item por item.
- Mover um cartão no kanban muda o status no board de origem.
- Iniciar "Implementar" a partir de um cartão abre a sessão já ligada a ele.
- Uma fonte fora do ar aparece como erro daquela fonte, e as outras seguem.
- Num loop real com itens em raias diferentes, o grafo mostra os que rodam em paralelo e os que podem começar. A
  lista do que pode começar é igual à que o script do loop responde.
- Um passo sem sinal aparece como "sem sinal", e nunca como feito.
- O relatório de entrega de um loop abre a partir do cartão da tarefa, do grafo do loop e da lista do projeto.

## Fase 3 — Setup pela tela

**Situação em 25/11/2026:** construída e provada com o motor simulado, menos o cofre, a primeira rodada em Windows e
a prova numa conta limpa.

| O que entrou | Prova |
|---|---|
| Terminal embutido, só para o que o painel propõe, com auditoria ([ADR-0024](decisions/adr-0024-terminal-embutido.md)) | Testes do serviço com um terminal de verdade e comandos de mentira; ponta a ponta com o teclado, o F6, o fechar da aba e o WebSocket vindo de outro site |
| Assistente da máquina: Claude Code e contas, pasta dos projetos, avisos, Python das skills | Testes da tela e ponta a ponta, com o login de uma conta pelo terminal |
| Assistente do projeto: ferramentas, chaves, identidade, notas, prova | Testes da tela e ponta a ponta. A ponte leu o projeto de referência, só de leitura: nomes das chaves, identidade e fontes, sem valor |
| Chave digitada na tela gravada só no arquivo do projeto ([ADR-0025](decisions/adr-0025-segredo-e-escritas-do-setup.md)) | Busca do valor no banco, nos dados, nas respostas, nos quadros, na saída e no console; ponta a ponta com a busca nos arquivos e no navegador |
| Tela de conexões, com o conserto de cada fonte | Testes do serviço e ponta a ponta |
| Casca Electron, com bandeja, serviço à parte e `.dmg` local ([ADR-0026](decisions/adr-0026-casca-electron.md)) | `pnpm --filter @crowd-control/desktop proof`: 14 de 14 em desenvolvimento e no aplicativo empacotado |

Falta: o cofre de segredos dos conectores (vai com o conector-kit), a primeira rodada em Windows, a prova numa conta
de usuário limpa e o teste com uma pessoa do escritório. No repositório das skills, a versão nas saídas JSON e a
tabela inteira do diagnóstico seguem pedidas.

**Entrega**

- Assistente da máquina: Claude Code, projetos, conexões, notificações.
- Assistente do projeto, com os passos da skill de setup: diagnóstico, ferramentas, chaves, identidade, notas, prova.
  Os passos vêm do fluxo declarado da skill.
- Terminal embutido, para login interativo.
- Casca de aplicativo em Electron: instalador, ícone na bandeja que sobe o serviço e abre o painel. O serviço
  continua um processo à parte dentro do aplicativo.
- Cofre de segredos e a tela de conexões, com o estado de cada fonte.
- No repositório das skills: versão nas saídas JSON e a tabela inteira do diagnóstico.
- Primeira rodada em Windows.

**Prova**

- Numa conta de usuário limpa, o diagnóstico fica todo verde usando só o painel.
- Nenhuma chave digitada aparece no registro de eventos, em log ou numa conversa de agente. A conferência é por busca
  do valor nos arquivos.
- Uma pessoa do escritório faz o setup sem ajuda. Onde ela travar vira ajuste.

## Fase 4 — Observação e frota

**Entrega**

- Instalação dos hooks de observação, com o que será gravado mostrado antes.
- Sessões do terminal na árvore, em modo de leitura, com o fluxo delas. Assumir e bifurcar.
- Notificação no navegador para toda pendência que trava um agente.
- Visão de todos os projetos: o que roda, o que espera, o que falhou.
- Orçamento da máquina: o teto de sessões e de agentes, somando todos os projetos.
- Fila de trabalho pesado: portão, teste de ponta a ponta e análise estática de projetos diferentes não colidem.
- Worktrees por tarefa: ver, abrir uma sessão numa delas e limpar as que já entraram, seguindo a regra das skills.
- Espera longa sem processo preso, pelo caminho de adiar a decisão.
- Recuperação depois de o serviço local cair.
- Pedido com o agente do projeto ocupado: mandar agora, pôr na fila ou abrir em paralelo, numa worktree própria.

**Prova**

- Uma sessão aberta no terminal aparece no painel em segundos, e a pergunta dela chega à caixa de atenção.
- Derrubar o serviço local no meio de uma sessão e subir de novo: a sessão é retomada sem perder o histórico.
- Cinco sessões em três projetos, ao mesmo tempo, com a árvore certa em cada uma.
- Dois projetos pedem o portão pesado ao mesmo tempo. Um roda, o outro espera na fila e roda em seguida.

**Situação em 25/11/2026** ([ADR-0022](decisions/adr-0022-observacao-por-hooks-de-comando.md) e
[ADR-0023](decisions/adr-0023-orcamento-da-maquina-e-fila-de-trabalho-pesado.md)):

| Entrega | Situação |
|---|---|
| Instalação dos hooks de observação | Pronta. A tela mostra o arquivo, o texto exato, o segredo e a cópia; grava só no clique, junta com os hooks da pessoa e desfaz |
| Sessões do terminal na árvore, só para leitura | Prontas: estado, título, projeto, última atividade, a conversa e a pergunta em "Precisa de você" como "responda no terminal" |
| Visão de todos os projetos | Pronta no início: o que roda, espera, falhou, parou e está na fila, os agentes e o custo da semana |
| Orçamento da máquina | Pronto: o teto de agentes, a fila de pedidos que anda sozinha e sobrevive a um reinício |
| Fila de trabalho pesado | Pronta para as sessões do painel, com os recursos que cada projeto declara |
| Worktrees por tarefa | Prontas: a lista com branch, idade e estado, abrir sessão numa delas e limpar pela skill de fila, com confirmação |
| Recuperação depois de o serviço cair | Pronta: a sessão aparece parada com "Retomar", e a conversa continua |
| Notificação no navegador | Não feita. O aviso do sistema (ADR-0015) já toca para a sessão do terminal que espera |
| Assumir e bifurcar uma sessão do terminal | Não feito. O histórico de conversas já continua ou copia uma conversa fechada no terminal |
| Espera longa pelo caminho de adiar | Não feita |
| Pedido com o agente ocupado: mandar agora, fila ou paralelo numa worktree | Em parte: a sessão nova e a sessão numa worktree existem; a escolha no pedido, não |
| Aviso de colisão de uma sessão do terminal com um trabalho pesado | Não feito |

**Prova feita em 25/11/2026**

| O que se provou | Resultado |
|---|---|
| Uma sessão aberta no terminal aparece no painel e a pergunta dela chega à caixa de atenção | Sim, com o `claude` 2.1.332 numa pasta pessoal temporária e uma API simulada: o pedido de permissão apareceu com o comando exato, saiu depois da resposta, a pergunta apareceu com as opções e a sessão sumiu ao sair. Nenhum login e nenhum token |
| Desfazer devolve o `settings.json` como estava | Sim, byte a byte |
| As sessões do painel não se veem como sessões do terminal | Sim: com os hooks instalados, uma sessão do painel no motor real não mandou nenhum aviso |
| Um comando pesado fica seguro mais de um minuto e roda depois | Sim, no motor real: 75 s seguro, depois a permissão e o comando |
| Derrubar o serviço no meio de uma sessão e subir de novo | Sim, com `kill -9` no serviço: a sessão voltou parada, o pedido cancelado, e "Retomar" continuou a mesma conversa |
| Dois projetos pedem o portão ao mesmo tempo | Sim no teste de ponta a ponta, com o motor simulado: um roda, o outro espera e roda em seguida |
| Cinco sessões em três projetos | Não provado ainda |

## Fase 5 — Fontes nativas e planejamento

**Entrega**

- O `connector-kit`, com o conjunto de testes que todo conector passa.
- Conector do Microsoft Teams: conversas e menções.
- Conectores nativos de board ou de código, só para o que a ponte não alcança.
- Tela de planejamento: os próximos dias, a ordem e a estimativa de cada item.
- Resumo para reunião, a partir do plano e do que andou.
- Lançamento de horas por formulário.
- "Descobrir o destino": uma sessão de triagem lê o anexo de um pedido sem projeto e sugere para onde ele vai.

**Prova**

- Uma menção no Teams aparece na caixa de atenção em até dois minutos.
- O plano da semana sobrevive a uma sincronização que muda o status dos itens.
- Um conector novo entra sem mudar nenhuma tela.

**Antes de começar:** o aplicativo no diretório da organização precisa estar registrado e liberado
(`docs/conectores.md`).

**Situação em 25/11/2026** (o uso está em [`planejamento.md`](planejamento.md), a decisão na
[ADR-0027](decisions/adr-0027-fontes-pelo-kit-plano-horas-e-triagem.md)):

| Item | Situação |
|---|---|
| `connector-kit` e as regras que todo conector passa | Pronto. A ponte das skills é o primeiro conector e passa as doze regras |
| Conector do Microsoft Teams | Fora. O aplicativo não está registrado no diretório da organização |
| Conectores nativos de board ou de código | Nenhum ainda |
| Tela de planejamento: dias, ordem e estimativa | Pronto. A estimativa junta o número da pessoa e o tempo medido |
| Resumo para reunião | Pronto, do registro de eventos e das pendências, com botão de copiar |
| Lançamento de horas por formulário | Pronto, pelo `log_time.py` da skill, com conferência e confirmação |
| "Descobrir o destino" | Pronto, numa sessão do Claude Code só de leitura |
| Passo do conector no assistente de conexões | Falta. O manifesto ainda não tem esquema de configuração |

**Provado em 25/11/2026:**

- O plano sobrevive a uma leitura que muda o status dos itens: teste do núcleo.
- Um conector novo aparece no planejamento, com os itens e o estado das fontes, sem mudar tela: teste do serviço, com
  um conector de exemplo.
- A triagem, no motor real (`pnpm proof:engine triage`), sugeriu o projeto certo entre dois, com o motivo, e não
  escreveu o arquivo que o pedido mandava escrever. Custou US$ 0,05 e levou 20 s.
- O lançamento de horas passou, de ponta a ponta, contra o script de exemplo. Contra o script real da skill, rodou só
  até a recusa por falta de chave, sem rede: a ponte carrega o script e a configuração dele e devolve a recusa com as
  palavras dele. **Falta** a prova num controle de horas de verdade, com um card de teste e o sim da pessoa.

## Fase 6 — Pronto para o escritório

**Entrega**

- Aplicativo sem assinatura da Apple (decisão de 25/11/2026): o guia de entrada mostra como liberar a abertura, e a
  atualização é instalar a imagem nova por cima, sem perder dados. O serviço sai do modo de rodar como Node.
- Modo guiado, para quem não programa: fluxos com formulário no lugar da conversa, e resumo em linguagem comum do que
  o agente fez.
- Assistente de projeto novo, gerado do esquema do adaptador.
- Política de permissão por projeto, versionada no repositório.
- Guia de entrada para um dev novo.
- Auditoria de acessibilidade das telas.

**Situação em 25/11/2026** (o uso está em [`escritorio.md`](escritorio.md), e a auditoria em
[`acessibilidade.md`](acessibilidade.md)):

| Item | Situação |
|---|---|
| Política de permissão por projeto, aplicada pelo motor | Pronto. A negação foi provada no Claude Code de verdade, nos modos padrão, automático e sem permissão ([ADR-0028](decisions/adr-0028-pronto-para-o-escritorio.md)) |
| Modo guiado: formulário dos pedidos comuns, progresso em palavras comuns, botões grandes | Pronto |
| Assistente do adaptador, gerado do esquema | Pronto no painel. O esquema entra no repositório das skills, em revisão: até lá, o assistente não aparece num projeto real |
| Guia de entrada e instalação do zero no `README`, com a abertura e a atualização do aplicativo sem assinatura | Pronto |
| Auditoria de acessibilidade | Pronta, com os defeitos consertados. Falta leitor de tela de verdade, Firefox e Safari |
| Serviço do aplicativo fora do modo de rodar como Node | Falta, e pede uma decisão antes: um `utilityProcess` é filho da casca e para junto com ela, e a [ADR-0026](decisions/adr-0026-casca-electron.md) diz que o serviço sobrevive à casca |

**Prova**

- Dois ou três devs usam por uma semana. O que travou vira lista priorizada.
- Uma pessoa que não programa pede e acompanha uma tarefa pelo modo guiado, do começo ao fim.

## Decisões em aberto

Estas decisões são suas, ou do escritório. Nenhuma trava a fase 0.

| # | Decisão | Trava | Recomendação |
|---|---|---|---|
| 1 | Autenticação do Claude no escritório: login de plano ou chave de API | A fase 6 | Começar com o login de plano no uso próprio. Antes do piloto, confirmar a regra e decidir ([ADR-0007](decisions/adr-0007-autenticacao-do-claude.md)) |
| 2 | Quem registra e libera o aplicativo do Teams no diretório da organização | A fase 5 | Pedir ao administrador logo, só com leitura de conversas. Canais ficam para depois |
| 3 | Onde o repositório mora quando outros devs entrarem | A fase 6 | Manter na conta pessoal até o piloto. Mover para a organização do escritório quando houver mais de um mantenedor |
| 4 | Se haverá um servidor de time | Nada, por enquanto | Não construir até alguém pedir uma visão compartilhada |
| 5 | Licença do código | A fase 6 | Decidir junto com o item 3 |
| 6 | Quando entra a casca Electron | A fase 3 | Decidido: entrou na fase 3. O aplicativo não terá assinatura da Apple |

## Riscos

| Risco | O que fazer |
|---|---|
| O Agent SDK muda e quebra o painel | Versão fixada, um pacote só importa o SDK, testes de contrato com fluxos gravados |
| A regra de uso do plano com o SDK muda | A autenticação é configuração. Trocar para chave de API não muda código |
| O Teams não é liberado pela organização | O conector é uma fase à parte. O resto do painel não depende dele |
| A visão de agentes oficial passa a cobrir o que o painel faz | O centro do painel é juntar afazeres e o setup, que ela não cobre. A parte de sessões segue o vocabulário dela, para conviver |
| O painel vira uma segunda verdade das tarefas | Status só se escreve na fonte. O painel guarda só plano e ligações |
| O fluxo mostra um passo como feito sem ele ter sido | Todo nó diz se o estado é confirmado ou suposto. Passo sem sinal aparece como "sem sinal" |
| O `flow.json` fica para trás da skill | Um teste no repositório das skills confere cada passo contra os títulos do `SKILL.md` |
| O serviço local é explorado por uma página web | Os controles de `docs/seguranca.md` entram na fase 1, com teste |
| Muitos agentes ao mesmo tempo esgotam o limite do plano | O painel mostra o aviso de limite, respeita o modo de cada loop e aplica o orçamento da máquina por cima |
| Dois projetos disputam processador, portas ou contêineres | Fila de trabalho pesado, com os recursos exclusivos que cada projeto declara ([ADR-0008](decisions/adr-0008-varios-projetos-numa-maquina.md)) |
