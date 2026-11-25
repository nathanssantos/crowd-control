# ADR-0005 — Skill nunca se reimplementa

- **Estado:** aceita
- **Data:** 25/11/2026

## Contexto

Os projetos já têm um ciclo de trabalho escrito em skills, com scripts que falam com o board, a hospedagem de código e
o controle de horas. Um painel que refizesse essa lógica criaria duas versões de cada regra, e elas divergiriam na
primeira mudança.

## Decisão

O Crowd Control usa uma skill de três formas, e de nenhuma outra:

1. **Ação:** inicia uma sessão do Claude Code com a skill.
2. **Dado:** chama o script da skill e lê a saída em JSON.
3. **Catálogo:** lista as skills pelo cabeçalho delas e pelo que a sessão informa.

Os botões do painel são declarados num arquivo opcional do projeto, `.claude/crowd-control.json`. Ele descreve onde o
botão aparece e que argumentos passa. Ele não descreve comportamento.

Quando falta um dado em JSON, o conserto entra no script da skill, no repositório das skills.

## Consequências

- Mudou a skill, mudou o painel, sem mexer no código dele.
- Quem usa só o terminal não perde nada.
- O painel depende do formato das saídas JSON. Por isso elas ganham um campo de versão.
- Tela que precisa de dado novo espera uma mudança em outro repositório.

## Alternativas descartadas

- **Conectores próprios desde o primeiro dia, ignorando os scripts.** Duplica a regra de status, de card e de horas
  que o adaptador do time já resolve.
- **Mover a lógica das skills para dentro do painel.** Quebra quem usa o terminal e prende o time ao painel.
