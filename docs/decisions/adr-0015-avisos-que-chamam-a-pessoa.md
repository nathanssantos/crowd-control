# ADR-0015 — Avisos que chamam a pessoa

- **Estado:** aceita
- **Data:** 25/11/2026

## Contexto

Um agente parado esperando resposta é tempo perdido, e a pessoa quase nunca está olhando o painel nessa hora. A caixa
de atenção resolve para quem está na tela. Falta chamar quem está em outra janela.

## Decisão

1. **Quem avisa é o serviço local,** não a aba do navegador. Assim o aviso sai mesmo com o painel fechado.
2. **No macOS, o aviso é um som e uma notificação do sistema.**
3. **O aviso dispara quando um agente passa a esperar a pessoa:** pedido de permissão, pergunta, ação barrada pelo
   modo automático, fim de um turno longo (15 segundos ou mais) e falha da sessão. Turno interrompido pela própria
   pessoa não avisa.
4. **Um sino no cabeçalho liga e desliga os avisos,** com um clique. Vêm ligados.
5. **O texto do aviso é curto e não traz conteúdo:** o nome do projeto e o que o agente precisa. O comando e a pergunta
   ficam no painel, porque a notificação aparece até na tela bloqueada.
6. **A aba mostra a contagem no título** enquanto houver pendência.

## O que toca

A regra, desde 25/11/2026: **tudo que entra em "Precisa de você" toca,** se os avisos estão ligados. Cada linha tem um
teste.

| O que aconteceu | Toca |
|---|---|
| Pergunta, pedido de permissão, ação barrada pelo modo automático | Sim |
| O agente terminou um turno de 15 s ou mais | Sim |
| O agente terminou um turno curto | Não: a pessoa está olhando |
| Um turno falhou, curto ou longo | Sim |
| A sessão parou com erro | Sim |
| Todas as contas no limite | Sim, uma vez, dizendo o motivo |
| Pendência nova de revisão, de card ou de loop | Sim, uma vez por pendência nova |
| A mesma lista de pendências lida de novo | Não |
| A sessão trocou de conta e seguiu trabalhando | Não: ninguém precisa agir |
| Um turno que a pessoa interrompeu | Não |
| Conta recém-adicionada, ainda sem login | Não: a pessoa acabou de criar |

## Consequências

- O aviso depende de o macOS permitir notificação do processo que o envia. O som não depende, e por isso os dois saem
  juntos. A tela tem um botão "Testar aviso".
- Clicar na notificação não abre o painel na sessão certa. Isso vem com a casca de aplicativo.
- Fora do macOS o serviço ainda não avisa.
- O texto do aviso vai ao sistema como argumento separado, nunca dentro do script. Um nome de projeto não consegue
  virar comando.

## Alternativas descartadas

- **Notificação do navegador.** Só funciona com a aba aberta e com a permissão do site concedida.
- **Janela de alerta que toma o foco.** Chama mais, mas interrompe o que a pessoa está digitando.
- **Avisar todo fim de turno.** Uma resposta de dois segundos não precisa de som.
