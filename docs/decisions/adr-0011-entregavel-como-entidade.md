# ADR-0011 — Entregável é uma entidade, com link em todo lugar que fizer sentido

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

Várias skills terminam em algo feito para uma pessoa abrir: o relatório de entrega do loop, a revisão aberta, o
documento de levantamento, a nota de release, o resumo para reunião. Hoje o link disso aparece uma vez, no meio da
conversa do terminal, e some com a rolagem.

## Decisão

1. **Entregável é uma entidade do painel:** tipo, título, endereço (link ou arquivo), e as ligações com o projeto, a
   sessão, o passo do fluxo, o pedido e os itens de trabalho.
2. **Ele nasce de três jeitos,** os mesmos do fluxo: observado na sessão (uma página publicada, uma revisão aberta),
   declarado pela skill no `flow.json` (`produces`), ou lido do estado que a skill grava.
3. **Ele aparece onde a pessoa procuraria:** no passo do fluxo que o produziu, no cartão e no detalhe do item de
   trabalho, no pedido, no resumo da sessão, na tela do loop e numa lista de entregáveis por projeto.
4. **O painel guarda o endereço, não o conteúdo.** O relatório continua onde a skill o publicou.

## Consequências

- O relatório de um loop fica a um clique do cartão da tarefa e do grafo do loop.
- Skill nova com entregável novo não muda tela: o tipo vem da declaração, e o desenho é o mesmo.
- Um link pode deixar de existir na origem. O painel mostra o entregável como indisponível, sem apagar o registro.
- Entregável que é arquivo local do projeto abre numa prévia dentro do painel. Link de fora abre fora.

## Alternativas descartadas

- **Deixar o link só na conversa.** É o problema de hoje.
- **Copiar o conteúdo para dentro do painel.** Cria uma segunda versão do relatório, que envelhece.
- **Tratar entregável como um anexo do item de trabalho, na fonte.** Escreveria no board sem a pessoa pedir. Quem
  decide o que vai para o cartão na fonte continua sendo a skill.
