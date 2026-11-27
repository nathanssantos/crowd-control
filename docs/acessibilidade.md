# Acessibilidade

A meta é a WCAG 2.2, nível AA, em todas as telas. A primeira auditoria foi em 25/11/2026, sobre o painel antigo. Em
27/11/2026, com as telas que ficaram ([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)), a varredura e as provas
de teclado foram refeitas, e passam sem defeito.

A barra de status e as listas da extensão são componentes do próprio VS Code. Cada item das listas tem um nome
acessível completo ([`extensao.md`](extensao.md)).

## Como a auditoria é feita

- **Varredura automática:** o axe-core 4.14, pelo `@axe-core/playwright`, com as regras da WCAG 2.0, 2.1 e 2.2, níveis
  A e AA. Cada tela é varrida nos temas claro e escuro, pelo parâmetro `?theme=`, a 1280 e a 390 px de largura,
  depois do fim das animações.
- **Teclado:** um menu e um diálogo são abertos pelo teclado. O foco entra, o Tab não sai, o Escape fecha e o foco
  volta para o botão que abriu.
- **Reflow:** a 320 px de largura, que é a tela de 1280 px com zoom de 400%, nenhuma tela rola para o lado.

## Telas cobertas

| Tela | Varredura | Teclado e reflow |
|---|---|---|
| Lista das telas | Sem defeito | Sem defeito |
| Contas e configurações | Sem defeito | Sem defeito |
| Configuração da máquina, com o passo do Claude Code aberto | Sem defeito | Sem defeito |
| Sessões do terminal (os hooks de observação) | Sem defeito | Sem defeito |
| Loops e a página do loop, com o menu do modo e o diálogo de concluir | Sem defeito | Sem defeito |
| Configuração do projeto, com os passos do terminal abertos e a aba Conexões | Sem defeito | Sem defeito |
| Adaptador e a revisão do arquivo | Sem defeito | Sem defeito |

## Defeitos consertados

Estes vêm da auditoria de 25/11/2026 e continuam consertados nas telas que ficaram:

| Defeito | Critério | Conserto |
|---|---|---|
| O crédito do React Flow, no canto do grafo, tinha contraste de 4,3:1 | 1.4.3 | A cor e o fundo vêm dos tokens `ink-muted` e `surface` |
| O link do relatório, em cada loop da lista, tinha 16 px de altura | 2.5.8 | O link tem no mínimo 24 px |
| Um passo do fluxo só dizia o título e o estado. O detalhe, quantos passos tem dentro e o "suposto" não chegavam ao leitor de tela | 1.3.1 | Esses três viram a descrição do botão |
| A 320 px de largura, o título de um loop na lista quebrava no meio da palavra, espremido pelo estado ao lado | 1.4.10 | O estado desce para a linha de baixo quando o título não cabe |

## O que ficou aceito, e por quê

- **Cartão que é um botão, nomeado pelo título.** O axe pede que todo o texto visível de um botão esteja no nome dele
  (`label-content-name-mismatch`). O passo do grafo do loop é um botão grande, com várias linhas. O critério 2.5.3 pede
  que o nome contenha o rótulo visível, e o rótulo é o título. O nome começa pelo título, e o resto das linhas vai na
  descrição. Um teste confere que esses botões têm descrição.

## O que não foi conferido

- Leitor de tela de verdade (VoiceOver, NVDA). A auditoria confere a árvore de acessibilidade, não a fala.
- Firefox e Safari. A varredura e o teclado rodaram no Chromium.
- As telas dentro de um painel do VS Code. Elas chegam lá na fase 4.
- Toque com leitor de tela no celular.
- Modo de alto contraste do Windows (cores forçadas).

## Como manter

A varredura e as provas de teclado estão em `e2e/accessibility.spec.ts` e rodam com o resto do ponta a ponta. Uma
tela nova entra nesse arquivo, nos dois temas. Uma aceitação nova entra na lista do arquivo, com a regra e o elemento
exatos, nunca a regra inteira, e com o motivo nesta página.
