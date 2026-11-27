# ADR-0001 — O motor é o Claude Code, dirigido pelo Agent SDK

- **Estado:** aceita
- **Não vale neste repositório desde a ADR-0029**
- **Data:** 25/11/2026

## Contexto

O painel precisa do mesmo poder que o terminal dá hoje: as skills do projeto, os agentes revisores, os hooks, os
servidores MCP, os subagentes e as perguntas com opções. Reimplementar isso seria refazer o Claude Code, e ficaria
sempre atrás dele.

## Decisão

Todo agente do Crowd Control é uma sessão do Claude Code. O serviço local cria e conduz as sessões pelo Claude Agent
SDK para TypeScript, que embute o próprio Claude Code e lê a mesma configuração que o CLI.

Só um pacote importa o SDK (`packages/agent-runtime`). Ele converte as mensagens do SDK em eventos do Crowd Control.
O resto do sistema não conhece o SDK.

## Consequências

- Skills, agentes, regras e hooks de um projeto funcionam sem adaptação.
- Pergunta e permissão chegam como chamada de função, com dados estruturados. A tela não interpreta texto de terminal.
- O painel herda as mudanças do Claude Code a cada versão, para o bem e para o mal. A versão do SDK fica fixada, e
  subir de versão roda os testes de contrato.
- A forma de autenticação do Claude segue em aberto ([ADR-0007](adr-0007-autenticacao-do-claude.md)).

## Alternativas descartadas

- **Embrulhar o terminal** (ler e escrever num pseudo-terminal). Dá paridade total, mas a tela teria que interpretar
  texto colorido para achar pergunta, permissão e subagente. Quebra a cada mudança visual do CLI. Fica só como saída
  de emergência, no terminal embutido.
- **CLI sem interface, com entrada e saída em JSON** (`claude -p`). Outras ferramentas fazem assim. A aprovação passa
  por um protocolo que a documentação cita sem especificar, e o resto (interromper, trocar modo, listar sessões) teria
  que ser refeito. A documentação aponta o SDK para controle programático completo.
- **Motor próprio sobre a API de mensagens.** Seria outro produto, sem as skills e sem os agentes que já existem.
- **Só observar o CLI por hooks.** Mostra, mas não conduz. Vira o modo de observação, que complementa o motor.
