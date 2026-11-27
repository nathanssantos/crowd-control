# ADR-0030 — Qual janela do VS Code avisa e qual age sobre uma sessão

- **Estado:** aceita
- **Data:** 27/11/2026

## Contexto

Várias janelas do VS Code usam o mesmo serviço ([ADR-0029](adr-0029-extensao-do-vscode.md), item 11). Cada janela
roda a extensão de novo e recebe os mesmos eventos. Sem uma regra, duas janelas mostrariam o mesmo aviso, e duas
poderiam fechar o mesmo `claude` para trocar de conta (item 8).

Três coisas pedem uma janela só:

- o aviso de que uma sessão espera (item 6);
- a troca de conta de uma sessão, que fecha e reabre o `claude` num terminal;
- o aviso de que todas as contas estão no limite.

O terminal de uma sessão vive numa janela só. Só essa janela consegue escrever nele.

## Decisão

1. **Cada janela se anuncia na pasta de dados.** Ela grava `<pasta de dados>/extension-windows/<id>.json`: o processo
   da extensão, as pastas abertas, se tem o foco, quando teve o foco e o processo do shell de cada terminal dela. Ela
   regrava a cada 30 s, a cada troca de foco, de pasta e de terminal, e apaga o arquivo ao fechar. Um registro de mais
   de 90 s, ou de processo morto, não conta.
2. **Todas as janelas fazem a mesma conta**, com os mesmos registros:
   - **Aviso de espera:** a janela cuja pasta contém a pasta da sessão, a mais funda. Senão, a janela com o foco.
     Senão, a que teve o foco por último. No empate, o menor id.
   - **Troca de conta:** a janela dona do terminal, isto é, a que tem um shell na cadeia de processos do `claude` da
     sessão. Só ela age. Sem dona, ou com a sessão em outro programa de terminal, ninguém age: a janela escolhida pela
     regra do aviso mostra o comando para reabrir.
   - **Todas as contas no limite:** a janela com o foco, ou a que teve o foco por último.
3. **Uma reivindicação exclusiva garante uma vez só.** Antes de avisar ou de agir, a janela escolhida cria um arquivo
   em `<pasta de dados>/extension-alerts/`, com o nome tirado do que vai fazer (a sessão e a hora da espera; a sessão,
   as contas e a última troca; a hora em que a primeira conta volta). A criação é exclusiva (`O_EXCL`). Se o arquivo já
   existe, ela não faz nada. Arquivo com mais de um dia é apagado.
4. **A pasta da sessão nunca basta para agir.** Fechar um processo só acontece pelo casamento do shell na cadeia de
   processos. A pasta serve para escolher quem avisa e para "Ir para o terminal", nunca para fechar um `claude`.

## O que esta decisão não cobre

- **Relógios e pastas diferentes.** A regra vale para janelas da mesma máquina, com a mesma pasta de dados.
- **Registro atrasado.** Uma janela que acabou de abrir um terminal se anuncia de novo antes de decidir uma troca.
  Outra janela pode ler o registro dela com até 30 s de atraso. No pior caso, ninguém age naquele evento, e a decisão
  se refaz no evento seguinte.
- **Janela travada.** Uma janela que trava com o registro em dia pode ganhar a eleição e não avisar. O registro dela
  some em 90 s.
- **Quem desliga a troca.** A troca automática obedece `accountSwitching.automatic`, pela regra da
  [ADR-0018](adr-0018-varias-contas-e-troca-automatica.md).

## Alternativas descartadas

- **Um campo no serviço dizendo qual janela avisa.** Pediria ao serviço conhecer as janelas e seus terminais, e
  traria de volta a coordenação que a pasta de dados já resolve, sem rota nova. Fica como caminho se a conta das
  janelas divergir na prática.
- **Toda janela avisa.** Duas janelas abertas mostrariam o mesmo aviso duas vezes, e duas poderiam fechar o mesmo
  `claude`.
- **A primeira janela que abriu manda.** Ela pode não ter a pasta nem o terminal da sessão.
- **Casar o terminal pela pasta para agir.** Duas sessões na mesma pasta fariam a extensão fechar o `claude` errado.
