# ADR-0020 — Mover um card passa pelo provedor da skill, com confirmação

- **Estado:** aceita. Num board ClickUp, falta a skill saber mover para qualquer coluna
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

O quadro mostra as colunas reais do board, e a pessoa espera arrastar um card. Mover um card escreve num sistema de
fora, que outras pessoas veem. O projeto já tem regras para isso: estados que só a entrega fecha, campos que precisam
estar preenchidos, o caminho que cada tipo de card segue, o último estado que é do time. Essas regras moram no
`projeto.json` e nos provedores da skill de fila.

O que existe em cada provedor, lido em 25/11/2026:

| Provedor | Mover para uma coluna (`move_to`) | Assumir um card (`claim`) | Ler um card (`card`) |
|---|---|---|---|
| Jira | Sim, com ensaio (`dry_run`) | Sim | Sim |
| ClickUp | **Não** | Sim, pelo caminho de `tasks.claim.path` | Sim |
| Linear | Não | Não | Não |

O `move_card.py` da skill deriva o destino do código (revisão aberta, mesclada, publicada). Ele não serve para um
destino escolhido pela pessoa, e cobre só a entrega registrada.

## Decisão

1. **O painel move pelo provedor da skill,** por uma ponte em Python (`apps/daemon/bridge/board_card.py`). A ponte
   carrega a configuração e o provedor da skill instalada e chama as funções dele. O painel não fala com a API do
   board.
2. **Duas formas de mover, nesta ordem:** `move_to`, quando o provedor tem. Senão `claim`, e aí o único destino
   oferecido é o fim de `tasks.claim.path`, só a partir de um passo dele. Sem nenhuma das duas, o quadro só mostra, e
   diz por quê.
3. **Coluna que a regra fecha não é oferecida:** as de `tasks.final_statuses`, e as que vêm depois de
   `tasks.terminal_status_for_us`. A ponte confere de novo na hora de mover: a tela não é a única trava.
4. **O que só o card sabe é o script que responde.** Campo obrigatório vazio, transição que não existe, card que não
   volta: antes da confirmação, o painel roda o ensaio do provedor, e mostra o motivo com as palavras dele.
5. **Toda mudança pede confirmação.** A janela diz o card, de onde sai e para onde vai, e que a mudança é escrita na
   hora. Arrastar só abre a janela. Quando a forma é `claim`, ela diz também que o card fica no nome da pessoa.
6. **O que a pessoa confirmou não muda embaixo dela.** Uma coleta que termina com a janela aberta não troca a origem.
   Na hora de mover, a ponte relê o card: se ele não está mais onde a pessoa viu, o painel recusa e mostra onde está.
7. **Depois de mover, vale o que o board diz.** A ponte relê o card, e é esse estado que aparece. Um caminho de vários
   passos que para no meio aparece como parado, com os passos dados.
8. **Cada mudança fica registrada** no evento `board.card_moved`: o card, de onde, para onde, onde ficou.
9. **O segredo não sai da ponte.** Ela lê a chave pela skill e apaga o valor de toda resposta, inclusive de mensagem
   de erro.

## Consequências

- Um projeto com Jira move para qualquer coluna aberta hoje.
- Um projeto com ClickUp só assume card, até a skill ganhar `move_to` e `status_of` no provedor, com o mesmo contrato
  do Jira. Quando ganhar, o painel passa a oferecer as outras colunas sem mudar de código.
- A ponte depende de nomes do provedor: `move_to`, `claim`, `card`, `status_of` e `resolve_status`. Um nome que some
  tira a função da tela, com o motivo. Ele nunca vira escrita errada.
- Num projeto sem as colunas na coleta, valem as de `tasks.statuses`, e depois os estados em que os cards estão.

## Alternativas descartadas

- **Chamar a API do board direto.** Duplica a regra de cada provedor, o que a ADR-0005 proíbe.
- **Pedir a um agente para mover.** Gasta token e demora, para uma ação que o provedor já faz em um segundo.
- **Mover ao soltar, e oferecer desfazer.** Desfazer escreve de novo num sistema que outras pessoas já viram mudar.
