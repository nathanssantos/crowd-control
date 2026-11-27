# ADR-0012 — Guias: passos declarados, que conduzem a pessoa pela própria interface

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

O painel é para quem hoje usa o terminal e, mais tarde, para quem não programa. Uma tela com muitas áreas precisa
ensinar a si mesma: onde pedir, onde responder, onde acompanhar. Um texto de ajuda separado não resolve, porque a
pessoa tem que voltar à tela e achar o controle.

## Decisão

1. **Um botão "?" no cabeçalho** abre um menu com o que o painel faz. Cada entrada inicia um guia.
2. **Um guia conduz pela interface real,** passo a passo, até a pessoa disparar a função que escolheu. Cada passo
   aponta um controle de verdade e escurece o resto.
3. **O passo avança quando a pessoa faz a coisa.** A tela emite um sinal no caminho real do código (o diálogo abriu, o
   anexo entrou, o pedido foi enviado), e o guia escuta. O guia nunca age pela pessoa nem envia nada sozinho.
4. **Guia é dado.** Um guia é uma lista de passos declarada num arquivo. Guia novo não pede código de tela.
5. **Na primeira execução,** o guia "Primeiros passos" se oferece sozinho, uma vez.
6. **O motor do guia é próprio,** sobre os componentes de `packages/ui`. Não entra biblioteca de tour.

## Consequências

- A ajuda e a função são a mesma tela. Quem termina o guia já fez o que queria.
- Os guias quebram se um controle some. O alvo de cada passo é um atributo próprio no elemento, e um teste percorre os
  guias principais.
- O motor é mais um pedaço de código para manter, pequeno: uma função pura de passos e um componente de destaque.
- Os guias funcionam no modo de demonstração, que é onde são testados.

## Alternativas descartadas

- **Biblioteca de tour pronta.** Traz folha de estilo própria, fora dos tokens do painel, e o controle de foco e de
  leitor de tela fica por conta dela. Algumas das mais conhecidas têm licença que não serve.
- **Página de ajuda com texto e imagens.** Envelhece a cada mudança de tela e não conduz ninguém.
- **Tour que só mostra balões, com "próximo" em todo passo.** A pessoa chega ao fim sem ter feito nada.
- **Assistente que executa a ação pela pessoa.** Esconde o controle que ela precisa aprender, e mandar um pedido em
  nome dela não é papel de um guia.
