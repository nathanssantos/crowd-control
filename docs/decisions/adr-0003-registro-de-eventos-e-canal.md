# ADR-0003 — Registro de eventos como fonte do estado da tela

- **Estado:** aceita
- **Data:** 25/11/2026

## Contexto

O estado do painel muda o tempo todo e vem de vários lados: sessões, subagentes, fontes de tarefa. O painel abre e
fecha, e pode haver várias abas. A tela não pode depender de ter estado aberta quando algo aconteceu.

## Decisão

Todo fato vira um evento, gravado em ordem e nunca alterado. As telas são projeções desse registro.

- O painel pede o retrato atual por HTTP e depois recebe os eventos novos por **WebSocket**, a partir do último que
  viu.
- Os comandos vão por **HTTP**.
- A conversa completa de uma sessão não é copiada. Ela é lida do armazenamento do próprio Claude Code, pela API do
  SDK. O registro guarda o que é do painel: estado, árvore, pendências, auditoria e uso.

## Consequências

- Recarregar, reconectar e abrir outra aba dão sempre a mesma tela.
- Um fluxo gravado serve de teste, sem gastar token.
- A auditoria já está no registro.
- O registro cresce. Ele precisa de prazo de retenção e de compactação.
- Ler a conversa pela API do SDK depende de ela devolver também as mensagens dos subagentes. Isso se confere na fase
  0. Se não devolver, o registro passa a guardar uma cópia compacta.

## Alternativas descartadas

- **Estado só em memória, empurrado para a tela.** Perde tudo ao recarregar e não tem auditoria.
- **Eventos por SSE.** Mais simples, e já traz retomada. Mas, sobre HTTP/1.1, o navegador limita a 6 conexões por
  domínio. Com um fluxo aberto por aba, seis abas travariam os comandos. O terminal embutido também já pede WebSocket.
- **Banco de tabelas mutáveis, sem registro.** Resolve a tela, mas perde a história, a auditoria e o teste por fluxo
  gravado.
