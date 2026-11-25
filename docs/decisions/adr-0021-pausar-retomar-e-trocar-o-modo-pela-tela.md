# ADR-0021 — O painel pausa, retoma e troca o modo de um loop parado

- **Estado:** aceita. Substitui o fim do item 4 da ADR-0017
- **Data:** 25/11/2026

## Contexto

A ADR-0017 deixou pausar, retomar e trocar o modo como comandos da skill, numa sessão. Na prática, são três mudanças
pequenas num arquivo local. Abrir uma sessão só para isso gasta token e tempo.

## Decisão

1. **Os três viram botões na tela do loop.** A ponte `loop_ledger.py` chama as funções da própria skill: `pause`,
   `resume` e `set_mode`. O painel não escreve o arquivo por conta própria.
2. **A trava é a mesma das outras mudanças.** Com o loop rodando, pela batida recente, os três são recusados. Há uma
   sessão conduzindo aquele registro.
3. **Pausar pede a pergunta que espera resposta.** É o que a skill grava, e o que a próxima pessoa precisa ler. A
   pergunta fica numa linha, sem barra vertical, porque o registro é uma tabela.
4. **Retomar não inicia agente.** O registro volta a rodando, com a batida de agora. A janela diz isso, e oferece
   seguir para o pedido já escrito, que a pessoa lê e envia.
5. **Os modos vêm da skill** (`MODE_LIMITS`), cada um com o que permite. Um modo que a skill não conhece é recusado
   com as palavras dela.

## Consequências

- Depois de retomar, o painel trata o loop como rodando até a batida envelhecer (6 minutos). Nesse tempo ele não deixa
  pausar de novo.
- Um loop com item em curso tem uma espera: a skill só deixa outra sessão assumir depois desse mesmo tempo sem batida.
  A janela de retomar avisa.

## Alternativas descartadas

- **Pausar um loop que está rodando.** O painel e a sessão escreveriam o mesmo arquivo ao mesmo tempo. Para esse caso,
  o caminho é pedir ao agente que o conduz.
- **Retomar já enviando o pedido.** Nada inicia um agente sem a pessoa ler e enviar.
