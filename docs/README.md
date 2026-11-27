# Documentação

Leia nesta ordem na primeira vez:

1. [`visao.md`](visao.md): o problema, o que o Crowd Control faz e os princípios.
2. [`arquitetura.md`](arquitetura.md): as três peças e como se falam.
3. [`extensao.md`](extensao.md): a extensão do VS Code, a prova num VS Code de verdade e o simulador de sessões.
4. [`skills-e-setup.md`](skills-e-setup.md): o que o Crowd Control lê das skills e o setup pela tela.
5. [`fluxos.md`](fluxos.md): o grafo de um loop.
6. [`conectores.md`](conectores.md): as fontes das pendências e o contrato de conector.
7. [`seguranca.md`](seguranca.md): ameaças e controles.
8. [`plano.md`](plano.md): as fases e o que falta decidir.

Para consultar:

- [`acessibilidade.md`](acessibilidade.md): a auditoria das telas, o que foi consertado e o que ficou aceito.
- [`desenho.md`](desenho.md): as escolhas de desenho das telas.
- [`qualidade.md`](qualidade.md): os portões do repositório.
- [`api.md`](api.md): as rotas do serviço local.
- [`pesquisa.md`](pesquisa.md): o levantamento, com as fontes e a data de conferência.
- [`decisions/`](decisions/): as decisões registradas. A
  [ADR-0029](decisions/adr-0029-extensao-do-vscode.md) diz o que fica e quais decisões antigas deixam de valer aqui.
  Cada uma dessas traz a marca "Não vale neste repositório desde a ADR-0029". As sessões do terminal estão na
  [ADR-0022](decisions/adr-0022-observacao-por-hooks-de-comando.md).

## Como escrever aqui

- Português, com frase curta e voz ativa.
- Fato sobre ferramenta de fora leva link e data. O que não foi conferido leva a marca **não confirmado**.
- Decisão nova, ou exceção a uma decisão, vira um arquivo em `decisions/`, com o próximo número.
- Um documento descreve o estado atual. O que mudou e por quê fica na decisão registrada.
- Nenhum nome de pessoa.
