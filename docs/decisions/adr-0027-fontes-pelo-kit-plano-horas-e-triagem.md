# ADR-0027 — Fontes pelo kit de conectores, plano do painel, horas pelo script da skill e triagem só de leitura

- **Estado:** aceita. Substitui, em `docs/seguranca.md`, a frase que deixava lançar horas só como pedido a um agente
- **Não vale neste repositório desde a ADR-0029**, menos o `connector-kit`
- **Data:** 25/11/2026

## Contexto

A fase 5 pede quatro coisas que mexem no desenho do produto: um contrato de conector que deixe uma fonte nova
entrar sem mudar tela, uma tela de planejamento, o lançamento de horas por formulário e a triagem de um pedido sem
projeto. O Microsoft Teams fica de fora, porque o aplicativo não está registrado no diretório da organização.

Até aqui, a ponte das skills lia a coleta da skill de fila direto no serviço, num formato só dela. Lançar horas era
um pedido a um agente, que gastava token para rodar um script que faz isso em segundos. E todo pedido nascia com um
projeto escolhido à mão.

## Decisão

1. **Toda fonte entra pelo `connector-kit`.** O contrato tem o manifesto (fontes, capacidades, intervalo de
   leitura de 60 s ou mais), `appliesTo`, `latest` (a última leitura, sem perguntar à fonte) e `sync` com cursor, que
   devolve itens no formato comum e o estado de cada fonte. O `runSync` do kit transforma exceção e resposta fora do
   contrato em erro daquela fonte. Ele nunca devolve lista vazia como se a fonte tivesse respondido.
2. **Doze regras de conformidade, numa função.** `checkConformance` roda o conector em quatro cenários (saudável,
   em falha, falha parcial e título com marcação) e diz qual regra falhou e por quê. Todo conector passa por ela no
   próprio teste.
3. **A ponte das skills é o primeiro conector** (`packages/connector-skills-bridge`). Ela é dona da leitura da saída
   do `collect.py`. O leitor de tarefas do serviço usa o mesmo código, e a coleta continua uma só: o conector pede ao
   leitor, que junta duas chamadas ao mesmo tempo numa.
4. **Uma fonte que falha guarda os itens da leitura anterior.** O estado de erro fica na fonte, com o motivo. As
   outras fontes seguem.
5. **O plano é do painel.** Ele fica no registro de eventos (`plan.day_ordered` e `plan.estimated`), pela chave
   estável `projeto/conector/item`. Mudar o status de um item na fonte não tira o item do plano. Nada vai ao board.
6. **A estimativa junta o número da pessoa e o tempo medido.** O número da pessoa vence. Sem ele, um card ganha a
   mediana do tempo trabalhado nos cards medidos do mesmo projeto. Tempo trabalhado é a soma dos turnos das sessões
   cujos pedidos citam o item. O restante do dia desconta o que já foi trabalhado.
7. **O resumo para a reunião sai do registro e das pendências.** O que andou vem dos eventos desde o último dia útil.
   O que espera, e quem, vem das pendências e das perguntas dos agentes. O que trava vem das pendências de falha e das
   sessões que falharam. O texto é montado na tela, em português, e o botão de copiar escreve dentro do clique.
8. **Lançar horas pelo formulário passa pelo `log_time.py` da skill**, por uma ponte (`apps/daemon/bridge/time_entry.py`).
   Conferir roda o script com `--dry-run`, que mostra o que já está lançado no card. O serviço só lança com o id dessa
   conferência, com os mesmos dados, uma vez e em até 15 minutos. A janela de confirmação diz o card e o valor, e
   avisa que a entrada sai no nome da pessoa. Cada lançamento fica no evento `hours.logged`.
9. **Descobrir o destino é uma sessão do Claude Code só de leitura.** Ela tem só `Read`, `Glob` e `Grep`, sem shell,
   sem servidores MCP, sem hooks e sem a configuração do usuário. Roda numa pasta própria e lê só dentro dos projetos
   registrados. O pedido entra como material, nunca como instrução. A resposta é um JSON. Um projeto que o painel não
   conhece nunca é sugerido. A pessoa confirma, e nada é enviado sozinho. Cada triagem fica no evento
   `triage.finished`, com o custo.

## Consequências

- Um conector novo entra registrado no serviço e aparece na tela de planejamento, com os itens e o estado das fontes,
  sem mudar nenhuma tela. O teste do serviço prova isso com um conector de exemplo.
- A tela de tarefas continua lendo o formato próprio da ponte: colunas do board, mover e entregas são capacidades dela.
- Lançar horas deixa de gastar token. O caminho pelo agente continua existindo, pelas ações de `.claude/crowd-control.json`.
- A ponte de horas apaga o valor da chave de toda resposta, inclusive de erro, e não grava cache de Python na pasta da
  skill.
- A triagem gasta do plano do Claude: cerca de US$ 0,05 por pedido, na prova com o motor real.
- O tempo medido conta a sessão inteira para cada card que ela cita. Uma sessão que cita dois cards pesa nos dois.

## Alternativas descartadas

- **Lançar horas sempre por um agente.** Gasta token e tempo para uma ação que o script já faz.
- **Lançar direto, sem conferir.** O mesmo período lançado duas vezes é o erro comum, e só a conferência mostra o que
  já está lá.
- **Triagem por regra fixa, como o nome do projeto no texto.** Não lê um print e não entende o assunto do pedido.
- **Plano escrito no board.** O board é de outras pessoas, e nem todo provedor tem campo de data e ordem.
- **Conector como pacote em `packages/connectors/<nome>`.** Pediria mudar o mapa de pacotes do repositório. Os
  conectores ficam em `packages/connector-<nome>`, cobertos pelo que já existe.
