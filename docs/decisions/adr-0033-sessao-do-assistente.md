# ADR-0033 — A sessão do assistente: a exceção à ADR-0029, item 1

- **Estado:** aceita. A medição com a conta real ainda falta
- **Data:** 28/11/2026

## Contexto

O assistente de voz (`docs/plano-assistente.md`) é uma sessão do Claude Code dirigida pelo serviço. Ele ouve, fala e
age. A [ADR-0029](adr-0029-extensao-do-vscode.md), item 1, diz que nada aqui dirige o Claude Code e que o Agent SDK fica
só para ler a conta e o consumo. O assistente precisa de uma exceção a essa regra.

O motor do painel antigo (`crowd-control-classic/packages/agent-runtime`) já dirigia sessões pelo SDK, na versão
0.3.332. Ele serve de base. Só entra aqui o que o assistente usa.

## Decisão

1. **A exceção vale só para o assistente.** As sessões dos projetos continuam no terminal, como hoje. O pacote
   `packages/assistant-brain` passa a importar o Agent SDK, ao lado do `packages/account-probe`. Nenhum outro pacote
   importa. O lint e o dependency-cruiser conferem.
2. **Uma sessão longa, em entrada contínua.** O serviço abre uma `query` com uma fila de mensagens e manda cada turno
   por ela. A sessão:
   - repassa o texto conforme chega (`includePartialMessages`), e a mensagem inteira quando ela termina;
   - para quando a pessoa diz "cancela" (`interrupt`);
   - troca de modelo sem reiniciar (`setModel`);
   - aplica uma persona nova no turno seguinte: fecha e reabre a mesma conversa (`resume`), com o prompt novo.
3. **A conta em uso.** A sessão roda com a pasta de configuração da conta em uso (`CLAUDE_CONFIG_DIR`, pela
   [ADR-0018](adr-0018-varias-contas-e-troca-automatica.md)), sem as variáveis da sessão que subiu o serviço. A pasta
   de trabalho é a pasta de dados do assistente.
4. **Uma lista fechada de ferramentas.**
   - Nenhuma ferramenta embutida: `tools: []`, e todas as embutidas do SDK em `disallowedTools`. Sem shell, sem
     leitura nem escrita de arquivo, sem subagente, sem busca na web.
   - Nada do disco: `settingSources: []`, `skills: []` e `strictMcpConfig: true`. Só entram os servidores MCP que o
     serviço passa.
   - A memória e os ajustes são ferramentas próprias, que escrevem só na pasta de dados.
   - Trabalho de projeto vai para o agente do projeto.
   - Toda chamada passa pelo portão da [ADR-0034](adr-0034-portao-de-autorizacao.md).
5. **O prompt de sistema** é, nesta ordem: as regras fixas, escritas no código; a marca de fronteira do SDK
   (`SYSTEM_PROMPT_DYNAMIC_BOUNDARY`); o texto da persona, com o nome; os ajustes numéricos da persona. Nenhuma regra de
   segurança mora no prompt.
6. **A situação dos projetos entra no turno**, junto com a fala da pessoa, e nunca no prompt de sistema. Assim o começo
   da conversa não muda. O turno sempre começa por um título, nunca por `/`: uma fala transcrita como "/clear" não vira
   comando.
7. **O juiz e a conferência de repasse** do portão são chamadas de um turno só, sem ferramenta, sem servidor MCP e sem
   gravar a conversa. Cada uma vê só o que precisa: os itens e as palavras da pessoa, ou a fala e o pedido.

## Consequências

- As skills pessoais e o `CLAUDE.md` da pessoa não entram na sessão. O plano previa as skills pessoais. Elas ficam de
  fora porque o assistente não tem a ferramenta de skill, e uma skill pode rodar shell ao carregar.
- A busca de ferramentas sob demanda (plano, seção 6) não está ligada. Ela entra quando a lista crescer, declarada no
  portão como as outras.
- Se os conectores do claude.ai e o Claude in Chrome aparecem com essa configuração é o que a medição diz.
- Uma sessão aberta o dia todo gasta limite da conta. A fase T2 mede quanto.

## O que foi provado e o que falta

| Ponto | Situação |
|---|---|
| A configuração da sessão, o prompt, o turno, o texto, o cancelamento e a troca de persona | Testes contra um transporte falso |
| Toda chamada de ferramenta chega ao portão pelo hook, e é negada quando ele não libera | Testes, com o portão de verdade |
| O tempo até o primeiro texto, se ele chega aos poucos, os servidores e os tokens de um turno | **Falta.** `pnpm proof:assistant-brain` mede, com o sim da pessoa |

## Alternativas descartadas

- **O prompt e as ferramentas do Claude Code (`preset: claude_code`).** Trazem shell, escrita de arquivo e um prompt
  longo de programação. Com um shell, qualquer regra do portão seria contornada por um comando.
- **Chamar a API de mensagens com uma chave.** Seria uma credencial fora do login oficial, contra a ADR-0007 e a
  ADR-0018.
- **Uma sessão nova a cada fala.** Perde o contexto e o cache, e cada fala pagaria o começo da conversa de novo.
