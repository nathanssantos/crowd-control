# ADR-0014 — Retomar uma conversa existente: continuar ou copiar

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

Quem já usa o Claude Code no terminal tem conversas longas por repositório, com dias de contexto. O painel precisa
continuar essas conversas, como o `/resume` do terminal, em vez de obrigar a começar do zero.

O SDK lista as conversas de uma pasta e retoma qualquer uma pelo identificador. Ele também sabe bifurcar: abrir uma
conversa nova que começa com a história da antiga.

Uma conversa é um arquivo de histórico. Dois processos escrevendo nele ao mesmo tempo, o terminal e o painel,
embaralham a história.

## Decisão

1. **Cada projeto tem um histórico de conversas no painel,** lido da pasta do projeto pela API do SDK.
2. **Uma conversa entra no painel de dois jeitos,** e a pessoa escolhe:
   - **continuar:** o painel segue a mesma conversa, com todo o contexto. Ela precisa estar fechada no terminal;
   - **copiar:** o painel abre uma bifurcação. A original fica intacta.
3. **A conversa retomada pode virar o agente do projeto.**
4. **O painel avisa quando a conversa parece aberta em outro lugar.** O sinal é o arquivo ter mudado nos últimos dois
   minutos. Nesse caso a opção sugerida é copiar.
5. **O painel importa só as mensagens recentes** (as últimas 300), para a tela, e diz quantas ficaram de fora. O
   agente continua com o contexto inteiro, que é do Claude Code.
6. **Continuar a mesma conversa duas vezes abre a mesma sessão do painel.**

## Consequências

- O primeiro uso do painel não joga fora o que a pessoa já construiu no terminal.
- A pessoa vai e volta: o que o painel fizer fica na mesma conversa, que o terminal retoma depois.
- O painel não consegue provar que uma conversa está fechada no terminal. O aviso é por indício, e a decisão é da
  pessoa.
- Importar o histórico de uma conversa muito grande leva alguns segundos (cerca de 10 s num arquivo de 1,6 GB,
  medido em 25/11/2026).

## Alternativas descartadas

- **Sempre copiar.** Evita o risco, mas a pessoa perde a continuidade com o terminal.
- **Sempre continuar, sem aviso.** Embaralha a conversa de quem esqueceu o terminal aberto.
- **Ler o arquivo de histórico direto.** O formato não é documentado. O painel usa só a API do SDK.
- **Importar a conversa inteira.** Pesa na tela e não muda o que o agente sabe.
