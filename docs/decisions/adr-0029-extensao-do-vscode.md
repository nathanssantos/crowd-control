# ADR-0029 — O Crowd Control vira uma extensão do VS Code, sem chat

- **Estado:** aceita. A prova com duas contas reais ainda falta
- **Data:** 27/11/2026

## Contexto

O painel dirigia o Claude Code pela tela: conversa, pedido, resposta a pergunta e a permissão. Na prática, a conversa
acontece no terminal, com o próprio Claude Code. O que faz falta fora do terminal é outra coisa: saber quando um agente
espera, ver as sessões abertas, cuidar das contas e acompanhar os loops.

O painel inteiro, como estava em `285480f`, segue no repositório `crowd-control-classic`, parado. Este repositório
nasceu como cópia daquele histórico.

## Decisão

1. **O chat sai.** Nada aqui dirige o Claude Code: não há motor, pedido, nem resposta pela tela. O Agent SDK fica só
   para duas leituras de uma conta: quem está logado e quanto ela já consumiu.
2. **Três peças.** O serviço local, um por máquina (`apps/daemon`). As telas, servidas pelo serviço (`apps/web`). A
   extensão do VS Code, que é cliente do serviço (`apps/extension`).
3. **O que é nativo do VS Code:** a barra de status, as listas da barra lateral (Precisa de você, Sessões, Loops e
   Contas), os avisos e os terminais.
4. **O que é tela embutida:** o grafo de um loop, o setup da máquina e do projeto, o adaptador, os hooks de observação,
   as contas e os ajustes. A extensão abre cada tela num painel, e a mesma tela abre num navegador.
5. **As sessões são as do terminal,** vistas pelos hooks da [ADR-0022](adr-0022-observacao-por-hooks-de-comando.md). A
   sessão de qualquer pasta aparece. As pastas abertas no VS Code viram projetos sozinhas, e é por projeto que o
   serviço lê os loops, as fontes e o setup.
6. **Quem toca o aviso é o serviço,** uma vez por máquina: som e notificação do sistema, pela regra da
   [ADR-0015](adr-0015-avisos-que-chamam-a-pessoa.md). A extensão mostra o aviso na janela que tem o terminal daquela
   sessão, com o botão "Ir para o terminal".
7. **A conta em uso vale para os terminais novos.** A extensão põe a pasta da conta (`CLAUDE_CONFIG_DIR`) no ambiente
   dos terminais do VS Code. Um `claude` digitado à mão já nasce na conta certa.
8. **A troca de conta reabre a conversa, sozinha.** A conta de um `claude` aberto é fixada quando o processo nasce.
   Por isso, quando a regra da [ADR-0018](adr-0018-varias-contas-e-troca-automatica.md) manda trocar, a extensão espera
   o fim do turno, encerra o `claude` e reabre a mesma conversa na próxima conta (`claude --resume`), sem perguntar.

   | Situação | O que acontece |
   |---|---|
   | Sessão num terminal do VS Code, parada no fim do turno | Reabre na próxima conta |
   | Sessão com agente ou comando em segundo plano | Espera acabar. O que ainda rodar para com o processo, e a reabertura diz isso ao agente |
   | Limite atingido no meio do turno | Reabre na próxima conta e manda continuar |
   | Sessão num terminal de fora do VS Code | Só avisa, com o comando para reabrir |
   | Todas as contas no limite | Avisa uma vez, com a hora em que a primeira volta |

9. **O terminal embutido sai.** O login de uma conta e o conserto de um item do setup rodam num terminal do VS Code. A
   tela nunca manda um comando: manda o id, e a extensão busca o comando no serviço, que é onde ele nasce
   ([ADR-0024](adr-0024-terminal-embutido.md), regra mantida).
10. **Acesso.** A extensão lê o token na pasta de dados, que só o dono abre. Uma tela embutida recebe o token no
    fragmento do endereço e o manda num cabeçalho. A conferência de origem e de host continua valendo para tudo.
11. **O serviço sobe com a extensão e fica no ar.** A extensão usa o serviço que já estiver rodando, se ele provar que
    é o dela (`service.json`, como na [ADR-0026](adr-0026-casca-electron.md)). Duas janelas usam o mesmo serviço.
12. **A extensão se prova num VS Code de verdade.** O Playwright abre o VS Code instalado, com pasta de usuário e de
    extensões próprias, o serviço em modo simulado, sessões simuladas por hooks gravados e um `claude` de mentira no
    terminal. Nenhuma prova gasta token nem toca a configuração da pessoa.

## O que fica e o que sai

| Fica | Sai |
|---|---|
| Avisos de agente esperando | Conversa, pedido, anexo e resposta pela tela |
| Sessões do terminal, de todos os projetos | Motor sobre o Agent SDK e motor simulado de conversa |
| Contas, ordem, projetos por conta, consumo e troca | Agente do projeto, perfis de tarefa, histórico de conversas |
| Consumo à vista, na barra de status | Política de permissão aplicada pelo motor, triagem, modo guiado |
| A lista "Precisa de você" | Teto de agentes, fila de pedidos, fila de trabalho pesado |
| Pendências das fontes e avisos dos loops | Entregáveis, custo por sessão, tempos medidos |
| Loops em tela: lista, grafo, pausar, retomar, modo | Fluxo da sessão em grafo, worktrees |
| Setup pela tela: máquina, projeto, conexões, adaptador | Afazeres, planejamento, resumo de reunião e horas |
| | Casca Electron, terminal embutido e guias do painel |

## Decisões que deixam de valer aqui

Valem no `crowd-control-classic` e não neste repositório: ADR-0001, 0010, 0011, 0012, 0013, 0014, 0016, 0019, 0020,
0023, 0026, 0027 (menos o `connector-kit`) e 0028 (menos o assistente do adaptador). A ADR-0024 fica só com a regra de
onde o comando nasce. A ADR-0018 fica inteira, com a troca pelo caminho do item 8.

## Consequências

- A troca fecha o processo do `claude`. Alarme, vigia e agente em segundo plano daquela sessão param. A reabertura
  pede ao agente para religar o que ainda faz falta.
- Um `claude` aberto fora do VS Code não troca de conta sozinho.
- A extensão depende do serviço no ar. Sem ele, ela diz isso na barra de status e tenta subir de novo.
- As telas embutidas seguem testadas num navegador comum, pelo `pnpm e2e`. A prova no VS Code cobre o que é nativo e
  a embutida.
- O token passa a existir também no fragmento de um endereço local. O fragmento não vai ao servidor nem ao histórico de
  um navegador de fora.

## O que foi provado e o que falta

| Ponto | Situação |
|---|---|
| Retomar a conversa na pasta de outra conta, com duas contas reais | **Falta.** Depende de a pessoa entrar na segunda conta |
| Encerrar e reabrir o `claude` num terminal do VS Code | **Falta.** Prova-se com o `claude` de mentira e, depois, com o de verdade |
| Tela do serviço embutida num painel do VS Code | **Falta** |

## Alternativas descartadas

- **Tudo dentro da extensão, sem serviço.** Cada janela do VS Code roda a extensão de novo: duas janelas tocariam o
  aviso duas vezes e leriam o consumo em dobro.
- **Reescrever as telas com a API do VS Code.** O grafo do loop e o assistente de setup já existem e têm teste.
- **Só avisar, e deixar a troca para a pessoa.** É o que o terminal faz hoje, e é o que o pedido quer evitar.
- **Trocar a conta só dos terminais novos.** A sessão em andamento bateria no limite.
