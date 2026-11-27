# ADR-0013 — Modo automático como padrão, e o que o classificador barra vira pedido de autorização

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

O Claude Code tem um modo automático: um classificador aprova ou nega cada ação, sem perguntar. Quem deixa vários
agentes rodando quer esse modo ligado sempre. O problema é o que acontece quando o classificador nega: no terminal, a
ação é barrada, o agente é avisado e segue por outro caminho, ou para. A pessoa só descobre depois.

O SDK, no modo automático, tem três desfechos para uma ação:

1. o classificador aprova, e a ação roda;
2. o classificador não consegue decidir, e o SDK pergunta ao programa hospedeiro, pela função de permissão;
3. o classificador nega. O SDK avisa por um hook (`PermissionDenied`), que pode devolver "pode tentar de novo".

Experimento de 25/11/2026, com o Claude Code 2.1.332: o hook de negação pode ficar esperando, e, se devolver "tentar
de novo", o agente repete a mesma chamada. Um hook `PreToolUse` que aprova essa chamada faz ela passar.

## Decisão

1. **O modo padrão dos agentes é uma configuração do painel.** Quem escolhe "Automático" tem toda sessão nova, e as
   que já existem, nesse modo. O padrão de fábrica continua "Perguntar antes de agir".
2. **O que o classificador não decide** chega como pendência comum. Isso já é do SDK.
3. **O que o classificador nega também vira pendência,** e o agente fica esperando. A pendência mostra a ação exata e
   o motivo do classificador.
4. **Aprovar libera aquela ação, uma vez.** A aprovação vale para a mesma ferramenta com a mesma entrada, serve a uma
   única tentativa e some no fim do turno. Não vira regra.
5. **Negar mantém o bloqueio.** O foco inicial do cartão fica em negar, e ele não oferece "permitir sempre".
6. **Regra de negação do projeto não tem aprovação.** Só o que veio do classificador vira pendência. O que uma regra
   barrou continua barrado, e o painel não pergunta.
7. **O mesmo pedido não é feito duas vezes.** Se a mesma ação for barrada de novo, o bloqueio fica.

## Consequências

- Dá para deixar os agentes no automático sem perder o controle: nada que o classificador barrou roda sem o sim da
  pessoa, e nada fica barrado em silêncio.
- A aprovação da pessoa passa por cima do classificador naquela chamada, inclusive de um bloqueio rígido. Isso equivale
  a aprovar a mesma ação no modo manual: a pessoa viu o comando exato e disse sim.
- O agente fica parado enquanto a pessoa não responde. O hook espera até 12 horas. Depois disso o bloqueio fica.
- A aprovação depende de o agente repetir a chamada idêntica. Se ele mudar o comando, o classificador julga de novo.

## Troca de modo no meio de um turno

Medido em 25/11/2026, no motor real: a pessoa trocou a sessão para o automático enquanto o agente trabalhava.

- O motor confirmou o modo novo na hora.
- A chamada de ferramenta que o modelo já estava escrevendo ainda seguiu o modo antigo, e pediu permissão.
- A chamada seguinte já passou pelo automático, sem pedido.

Por isso a tela avisa, ao trocar o modo com o agente trabalhando: "Vale a partir do próximo passo do agente." O
pedido que ainda chegar traz o motivo que o motor deu, e a pessoa responde como qualquer outro.

O serviço grava o modo que o motor diz estar em vigor, não o modo pedido. Se os dois diferem, a sessão ganha um
aviso.

## Alternativas descartadas

- **Só registrar a negação.** É o comportamento do terminal, e é o que a pessoa não quer: descobrir depois.
- **Mudar a sessão para o modo manual a cada negação.** Tira o agente do automático por causa de uma ação.
- **Criar uma regra de permissão ao aprovar.** A aprovação é para uma ação vista pela pessoa, não para uma classe de
  ações.
- **Afrouxar o classificador pela configuração.** Mexe no critério de segurança de todas as ações.
