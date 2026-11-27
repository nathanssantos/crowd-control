# Plano

O Crowd Control é uma extensão do VS Code ([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)). O plano tem cinco
fases. Cada fase termina com uma prova, e só fecha quando a prova passa.

| Fase | Entrega | Situação |
|---|---|---|
| 1. Enxugar e pôr a casca de pé | O que saiu do escopo sai do código; a extensão abre num VS Code de verdade, com os meios de teste | Feita |
| 2. O que é nativo | Barra de status, Precisa de você, Sessões e os avisos | Feita |
| 3. Contas no terminal | A conta em uso nos terminais novos e a troca que reabre a conversa | Feita, menos a prova com duas contas reais |
| 4. Loops e setup | As telas embutidas, as pendências das fontes e os avisos dos loops | Feita |
| 5. Instalar | O pacote da extensão, o serviço que sobe com ela e as provas com o Claude Code de verdade | A fazer |

## Fase 1 — Enxugar e pôr a casca de pé

Três frentes, em paralelo.

| Frente | Entrega |
|---|---|
| Serviço | `packages/protocol`, `packages/core` e `apps/daemon` só com o que fica. O gerente de sessões vira um gerente do espaço de trabalho, sem motor. `apps/desktop` e os dois pacotes de motor saem; fica um pacote pequeno que lê a conta e o consumo |
| Telas | `apps/web` e `packages/ui` só com loops, setup, adaptador, observação, contas e ajustes. Cada tela abre sozinha, sem a moldura do painel |
| Extensão e meios de teste | `apps/extension`, que sobe ou acha o serviço e mostra as sessões; e o `pnpm e2e:vscode`, que abre o VS Code pelo Playwright |

**Prova**

- `pnpm gate` passa, sem nenhum arquivo do que saiu.
- `pnpm e2e` passa com as telas que ficaram.
- `pnpm e2e:vscode` abre o VS Code com a extensão, e uma sessão simulada aparece na lista de sessões. A captura da
  janela é conferida olhando.

## Fase 2 — O que é nativo

- Barra de status: a conta em uso, o nível da sessão de 5 horas e da semana, e quantas coisas esperam.
- "Precisa de você": a sessão que espera, a pendência de fonte e a de loop, com dispensar e restaurar.
- "Sessões": todas as sessões abertas, por projeto, com o estado e os subagentes.
- Aviso na janela que tem o terminal da sessão, com "Ir para o terminal". O sino liga e desliga.

**Prova**

- Uma pergunta simulada aparece em "Precisa de você", o aviso aparece, e "Ir para o terminal" foca o terminal certo.
- Duas janelas abertas tocam um aviso só.
- Com os avisos desligados, nada toca e nada aparece.

## Fase 3 — Contas no terminal

- A pasta da conta em uso entra no ambiente dos terminais do VS Code.
- A troca: no fim do turno, encerrar o `claude` e reabrir a mesma conversa na próxima conta.
- Sessão em terminal de fora: só o aviso, com o comando.
- A lista de contas: ordem, projetos de cada uma, conferir, ligar e desligar a troca.

**Prova**

- Com o `claude` de mentira: o terminal novo nasce na pasta da conta em uso; ao passar de 90%, a sessão fecha no fim
  do turno e reabre com `--resume` na outra pasta; com agente em segundo plano, ela espera.
- Com duas contas reais: a conversa continua na segunda conta com o histórico inteiro. Depende de a pessoa entrar na
  segunda conta.

## Fase 4 — Loops e setup

- "Loops": a lista por projeto, com o estado. O grafo abre num painel, com pausar, retomar e trocar o modo.
- Setup da máquina e do projeto, conexões, adaptador e hooks de observação, em painéis.
- Login de conta e conserto de setup num terminal do VS Code, com o comando vindo do serviço.
- Pendências das fontes e avisos dos loops em "Precisa de você".

**Prova**

- O grafo de um loop real abre embutido, e pausar muda o registro. Provado pelo `pnpm e2e:vscode`, que também troca o
  modo e retoma pela tela embutida.
- Uma chave digitada no setup não aparece em banco, log nem resposta. Provado pelos testes do serviço
  (`apps/daemon/src/setup-routes.test.ts`).
- Um loop pausado com pergunta aparece em "Precisa de você" e toca uma vez. A lista é provada pelo `pnpm e2e:vscode`;
  o toque único, pelos testes do serviço (`apps/daemon/src/pending-watcher.test.ts`).

## Fase 5 — Instalar

- O pacote `.vsix` (`pnpm --filter crowd-control package`), que aponta para a checkout
  ([ADR-0031](decisions/adr-0031-pacote-aponta-para-a-checkout.md)).
- O serviço sobe com a extensão, no Node de `.nvmrc`. Sem o Node, a barra de status diz o que falta.
- Duas janelas sobem um serviço só, por uma trava na pasta de dados.
- As provas com o Claude Code de verdade ficam com a pessoa, pela lista de `docs/extensao.md`.

**Prova**

- Num VS Code limpo, instalar o pacote e abrir uma pasta basta para ver as sessões. Provado pelo `pnpm e2e:vscode`,
  que instala o pacote numa pasta de extensões só da prova.
- Fechar e abrir o VS Code não perde nada. Provado pelo mesmo caso: o serviço fica no ar e a sessão volta.
- Duas janelas abertas no mesmo instante terminam com um serviço. Provado pelo mesmo caso. Sem a trava, a segunda
  subida quebra com o banco ocupado, e a prova falha.

**Falta:** as provas com o Claude Code de verdade (os hooks num terminal do VS Code e a troca com duas contas).

## Decisões em aberto

| # | Decisão | Trava |
|---|---|---|
| 2 | Publicar a extensão num marketplace, ou seguir só com o pacote local | Nada, por enquanto |

**Fechada:** o serviço nunca para sozinho. Ele fica no ar depois que a última janela fecha (ADR-0029, item 11, e
ADR-0031).

## Riscos

| Risco | O que fazer |
|---|---|
| Fechar o `claude` no momento errado perde trabalho | A troca só age com a sessão parada, e a prova cobre o agente em segundo plano |
| Retomar a conversa em outra conta não funciona como esperado | Prova com duas contas reais antes de ligar a troca por padrão |
| O VS Code muda a estrutura da janela e a prova quebra | A prova lê por papel e por nome acessível, e a versão do VS Code usada fica anotada |
| Uma versão do Claude Code muda os hooks | A instalação já recusa versão mais velha que a provada (ADR-0022) |
