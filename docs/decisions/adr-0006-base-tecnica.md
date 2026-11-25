# ADR-0006 — Base técnica

- **Estado:** aceita, com dois itens a confirmar na fase 0
- **Data:** 25/11/2026

## Contexto

O painel precisa de uma base que um escritório consiga manter: uma linguagem só, bibliotecas mantidas e acessibilidade
sem trabalho extra. O front com Tailwind e Radix foi pedido do projeto.

## Decisão

| Camada | Escolha |
|---|---|
| Linguagem | TypeScript estrito, no painel e no serviço |
| Repositório | pnpm e Turborepo |
| Serviço | Node com Fastify |
| Banco | SQLite com `better-sqlite3` e Drizzle, atrás de uma porta |
| Painel | React, Vite, Tailwind v4 |
| Componentes | Radix Primitives, embrulhado em `packages/ui` |
| Kanban | dnd-kit, mais o menu "Mover para…" |
| Árvore | React Aria Tree, isolada em `packages/ui` (a confirmar) |
| Grafo de fluxo | React Flow (`@xyflow/react`) com elkjs |
| Fontes | Geist e Geist Mono, embutidas no painel (`docs/desenho.md`) |
| Ícones | Phosphor, uma família só, por `packages/ui` |
| Lint e formatação | ESLint tipado e estrito, e Prettier (`docs/qualidade.md`) |
| Formulários | React Hook Form e Zod |
| Terminal | xterm.js e node-pty |
| Segredos | `@napi-rs/keyring` (a confirmar) |
| Testes | Vitest, Playwright e testes de contrato |

As telas importam só de `packages/ui`. Nenhuma importa Radix, dnd-kit, React Aria, React Flow ou a biblioteca de
ícones direto.

## Consequências

- Trocar a biblioteca de componentes, se um dia for preciso, fica dentro de um pacote.
- Trocar o banco é escrever outra implementação da porta. O esquema do Drizzle para Postgres é um segundo arquivo.
- Duas bibliotecas de componentes sem estilo convivem (Radix e React Aria). O pacote `ui` esconde isso.
- Peças nativas (terminal, cofre, banco) pedem binário por sistema. A prova em Windows está na fase 3.

## A confirmar na fase 0

- A manutenção do `@napi-rs/keyring`.
- Se a árvore do React Aria atende o volume e o desenho, com um protótipo.

## Alternativas descartadas

- **shadcn/ui pronto.** O padrão dele passou a ser Base UI. O projeto pediu Radix, que segue mantido. Os componentes
  ficam nossos, num pacote.
- **Biblioteca de arrastar da Atlassian.** Deixa teclado e leitor de tela por conta de quem usa.
- **`node:sqlite`.** Ainda é candidato a estável.
- **O agregador react-icons.** Traz dezenas de famílias no mesmo pacote e convida a misturá-las. Uma família
  instalada direto é mais leve e dá acesso aos pesos dela.
- **dagre para posicionar o grafo.** A documentação do React Flow registra um defeito aberto com grupos ligados a nós
  de fora. O loop tem exatamente esse desenho.
- **Banco Postgres embutido desde o início.** Só compensa se o servidor de time for certo, e ele não é.
