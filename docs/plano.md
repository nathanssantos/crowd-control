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

## Fase 0 — Fundação e provas

**Entrega**

- Repositório com a estrutura de `docs/arquitetura.md`: pacotes, lint, tipos, testes e integração contínua.
- O pacote de protocolo com os primeiros eventos e comandos.
- Três provas de conceito, cada uma num script de linha de comando que imprime os eventos já no formato do painel:
  1. **Sessão gerenciada.** Iniciar uma sessão num projeto real, listar as skills, rodar uma, responder uma pergunta
     com opções, aprovar e negar uma permissão, interromper e retomar.
  2. **Árvore.** Rodar uma revisão real, que dispara vários subagentes, e montar a árvore só com o que foi emitido.
  3. **Observação.** Receber no serviço local os hooks de uma sessão aberta no terminal.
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
- Tela de sessão: conversa, chamadas de ferramenta, diffs, anexar imagem, interromper, retomar, bifurcar.
- Seletor de modo de permissão, de modelo e de esforço.
- Caixa de atenção com os dois cartões principais: pergunta com opções e pedido de permissão.
- Árvore de agentes ao vivo, com estado, última atividade, tokens e duração por nó.
- Paleta de comandos com todas as skills do projeto.
- Uso e custo por sessão, e o aviso de limite do plano.
- Histórico de auditoria das aprovações.

**Prova**

- Uma tarefa real, pequena, vai do pedido à revisão aberta só pelo painel, sem abrir o terminal.
- Tudo que ainda exigiu o terminal vira uma lista. Essa lista é a entrada da fase seguinte.
- Fechar e reabrir o navegador no meio da tarefa não perde nada.

## Fase 2 — Afazeres

**Entrega**

- Conector de ponte para as skills: itens de trabalho a partir da coleta que os projetos já têm.
- Tela de tarefas em lista, com filtros por fonte, projeto, status e prazo.
- Kanban com as colunas reais do board. Arrastar, ou usar "Mover para…", muda o status na fonte.
- Detalhe do item: descrição, pai e filhos, branch, revisão, sessões ligadas e horas lançadas.
- Botões de ação por item, lidos de `.claude/crowd-control.json`.
- Tela de loop: itens, modo, estado e perguntas. As perguntas vão para a caixa de atenção.
- Entregas em voo, com o que falta em cada uma.
- Pendências vindas das fontes: revisão pedida, pipeline que falhou, comentário novo.

**Prova**

- A lista do painel bate com a da skill de fila, no mesmo momento, item por item.
- Mover um cartão no kanban muda o status no board de origem.
- Iniciar "Implementar" a partir de um cartão abre a sessão já ligada a ele.
- Uma fonte fora do ar aparece como erro daquela fonte, e as outras seguem.

## Fase 3 — Setup pela tela

**Entrega**

- Assistente da máquina: Claude Code, projetos, conexões, notificações.
- Assistente do projeto, com os passos da skill de setup: diagnóstico, ferramentas, chaves, identidade, notas, prova.
- Terminal embutido, para login interativo.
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
- Sessões do terminal na árvore, em modo de leitura. Assumir e bifurcar.
- Notificação no navegador para toda pendência que trava um agente.
- Visão de todos os projetos: o que roda, o que espera, o que falhou.
- Worktrees por tarefa: ver, abrir uma sessão numa delas e limpar as que já entraram, seguindo a regra das skills.
- Espera longa sem processo preso, pelo caminho de adiar a decisão.
- Recuperação depois de o serviço local cair.

**Prova**

- Uma sessão aberta no terminal aparece no painel em segundos, e a pergunta dela chega à caixa de atenção.
- Derrubar o serviço local no meio de uma sessão e subir de novo: a sessão é retomada sem perder o histórico.
- Cinco sessões em três projetos, ao mesmo tempo, com a árvore certa em cada uma.

## Fase 5 — Fontes nativas e planejamento

**Entrega**

- O `connector-kit`, com o conjunto de testes que todo conector passa.
- Conector do Microsoft Teams: conversas e menções.
- Conectores nativos de board ou de código, só para o que a ponte não alcança.
- Tela de planejamento: os próximos dias, a ordem e a estimativa de cada item.
- Resumo para reunião, a partir do plano e do que andou.
- Lançamento de horas por formulário.

**Prova**

- Uma menção no Teams aparece na caixa de atenção em até dois minutos.
- O plano da semana sobrevive a uma sincronização que muda o status dos itens.
- Um conector novo entra sem mudar nenhuma tela.

**Antes de começar:** o aplicativo no diretório da organização precisa estar registrado e liberado
(`docs/conectores.md`).

## Fase 6 — Pronto para o escritório

**Entrega**

- Instalação por um comando, e um ícone na bandeja que sobe e abre o painel.
- Atualização do painel sem perder dados.
- Modo guiado, para quem não programa: fluxos com formulário no lugar da conversa, e resumo em linguagem comum do que
  o agente fez.
- Assistente de projeto novo, gerado do esquema do adaptador.
- Política de permissão por projeto, versionada no repositório.
- Guia de entrada para um dev novo.
- Auditoria de acessibilidade das telas.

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

## Riscos

| Risco | O que fazer |
|---|---|
| O Agent SDK muda e quebra o painel | Versão fixada, um pacote só importa o SDK, testes de contrato com fluxos gravados |
| A regra de uso do plano com o SDK muda | A autenticação é configuração. Trocar para chave de API não muda código |
| O Teams não é liberado pela organização | O conector é uma fase à parte. O resto do painel não depende dele |
| A visão de agentes oficial passa a cobrir o que o painel faz | O centro do painel é juntar afazeres e o setup, que ela não cobre. A parte de sessões segue o vocabulário dela, para conviver |
| O painel vira uma segunda verdade das tarefas | Status só se escreve na fonte. O painel guarda só plano e ligações |
| O serviço local é explorado por uma página web | Os controles de `docs/seguranca.md` entram na fase 1, com teste |
| Muitos agentes ao mesmo tempo esgotam o limite do plano | O painel mostra o aviso de limite e respeita o modo do loop, que já limita quantos agentes rodam |
