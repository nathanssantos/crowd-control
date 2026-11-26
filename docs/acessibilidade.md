# Acessibilidade

A auditoria de 25/11/2026 passou por todas as telas do painel com uma varredura automática e com o teclado. A meta é
a WCAG 2.2, nível AA. Os defeitos achados estão consertados. O que ficou aceito tem o motivo escrito aqui, e um teste
que prova o motivo.

## Como a auditoria foi feita

- **Varredura automática:** o axe-core 4.14, pelo `@axe-core/playwright`, com as regras da WCAG 2.0, 2.1 e 2.2, níveis
  A e AA. Cada tela foi varrida nos temas claro e escuro, a 1280 e a 390 px de largura, depois do fim das animações.
- **Teclado:** cada página foi percorrida com Tab do começo ao fim. Em cada parada, a auditoria confere se o foco
  aparece, se ele cai num elemento visível e se ele nunca entra num trecho escondido. Cada diálogo e cada menu foi
  aberto pelo teclado: o foco entra, o Tab não sai, o Escape fecha e o foco volta para o botão que abriu.
- **Reflow:** a 320 px de largura, que é a tela de 1280 px com zoom de 400%, nenhuma página rola para o lado.

## Telas cobertas

| Tela | Varredura | Teclado |
|---|---|---|
| Início, com a lista do que espera você | Sem defeito | Sem defeito |
| Novo pedido, inclusive no modo guiado | Sem defeito | Sem defeito |
| Configurações e Contas | Sem defeito | Sem defeito |
| Adicionar projeto e Conversas anteriores | Sem defeito | Sem defeito |
| Sessão, com pergunta e permissão, e as abas Fluxo, Agentes, Entregáveis e Detalhes | Um defeito, consertado | Sem defeito |
| Tarefas, em lista e em quadro, e a página do card | Sem defeito | Sem defeito |
| Loops e a página do loop | Dois defeitos, consertados, e um de reflow | Sem defeito |
| Configuração do projeto, com as abas Passos, Conexões e Terminal, e o assistente do adaptador | Sem defeito | Sem defeito |
| Configuração desta máquina e Sessões do terminal | Sem defeito | Sem defeito |
| Worktrees | Um defeito, consertado | Sem defeito |
| Planejamento, o resumo para a reunião e o lançamento de horas | Sem defeito | Sem defeito |
| Menu de ajuda e os guias | Aceito, ver abaixo | Sem defeito |
| Gaveta do menu, no celular | Sem defeito | Sem defeito |

## Defeitos consertados

| Defeito | Critério | Conserto |
|---|---|---|
| O crédito do React Flow, no canto do grafo, tinha contraste de 4,3:1 | 1.4.3 | A cor e o fundo vêm dos tokens `ink-muted` e `surface` |
| O link do relatório, em cada loop da lista, tinha 16 px de altura | 2.5.8 | O link tem no mínimo 24 px |
| A conta em uso, no rodapé da barra lateral, só dizia o nome da conta. O e-mail e o consumo não chegavam ao leitor de tela | 1.3.1 | O nome traz o título que aparece, com o plano. O e-mail e cada janela de consumo viram a descrição do botão |
| Um passo do fluxo só dizia o título e o estado. O detalhe, quantos passos tem dentro e o "suposto" (que só aparecia na borda tracejada) não chegavam ao leitor de tela | 1.3.1 | Esses três viram a descrição do botão |
| A 320 px de largura, o cabeçalho passava 28 px da tela e a página rolava para o lado | 1.4.10 | Quando o cabeçalho tem menos de 320 px de conteúdo, o botão de avisos sai dele. A mesma chave está em Configurações, em "Avisos" |
| A 320 px de largura, o título de um loop na lista quebrava no meio da palavra, espremido pelo estado ao lado | 1.4.10 | O estado desce para a linha de baixo quando o título não cabe |
| O botão de cada worktree mostrava "Abrir sessão nesta worktree" e se chamava "Abrir sessão na worktree main". Quem usa comando de voz fala o que vê, e o nome não batia | 2.5.3 | O nome começa pelo texto do botão: "Abrir sessão nesta worktree, main" |

## O que ficou aceito, e por quê

- **Cartão que é um botão, nomeado pelo título.** O axe pede que todo o texto visível de um botão esteja no nome dele
  (`label-content-name-mismatch`). O passo do fluxo e a conta em uso são botões grandes, com várias linhas. O critério
  2.5.3 pede que o nome contenha o rótulo visível, e o rótulo é o título. O nome começa pelo título, e o resto das
  linhas vai na descrição. Assim, quem usa comando de voz fala o título, e o leitor de tela lê o nome curto e depois o
  resto. Um teste confere que esses botões têm descrição.
- **Menu aberto esconde o resto da página.** Um menu aberto marca o resto da página como escondido, e o axe acusa
  elementos focáveis dentro do trecho escondido (`aria-hidden-focus`). Enquanto o menu está aberto, o Tab não sai
  dele, e o Escape devolve o foco ao botão. Um teste confere isso com o teclado.

## O que não foi conferido

- Leitor de tela de verdade (VoiceOver, NVDA). A auditoria confere a árvore de acessibilidade, não a fala.
- Firefox e Safari. A varredura e o teclado rodaram no Chromium.
- Toque com leitor de tela no celular.
- Modo de alto contraste do Windows (cores forçadas).

## Como manter

A varredura e as provas de teclado estão em `e2e/accessibility.spec.ts` e rodam com o resto do ponta a ponta. Uma
tela nova entra nesse arquivo, nos dois temas. Uma aceitação nova entra na lista do arquivo, com a regra e o elemento
exatos, nunca a regra inteira, e com o motivo nesta página.
