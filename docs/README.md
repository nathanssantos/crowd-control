# Documentação

Leia nesta ordem na primeira vez:

1. [`visao.md`](visao.md): o problema, o que o painel faz e os princípios.
2. [`arquitetura.md`](arquitetura.md): as peças e como se falam.
3. [`motor-claude-code.md`](motor-claude-code.md): como o Claude Code é dirigido por fora.
4. [`skills-e-setup.md`](skills-e-setup.md): a ligação com as skills e o setup pela tela.
5. [`pedidos.md`](pedidos.md): como pedir algo ao agente de um projeto.
6. [`fluxos.md`](fluxos.md): como o painel mostra os passos de um trabalho.
7. [`tarefas.md`](tarefas.md): o quadro, a página de um card, as ações e as entregas em voo.
8. [`planejamento.md`](planejamento.md): o plano dos próximos dias, o resumo para a reunião, o lançamento de horas e
   a triagem de um pedido.
9. [`conectores.md`](conectores.md): as fontes de tarefa e o contrato de conector.
10. [`escritorio.md`](escritorio.md): a política de permissão do projeto, o modo guiado, o assistente do adaptador e
    o guia de entrada.
11. [`seguranca.md`](seguranca.md): ameaças e controles.
12. [`plano.md`](plano.md): as fases e o que falta decidir.

Para consultar:

- [`acessibilidade.md`](acessibilidade.md): a auditoria das telas, o que foi consertado e o que ficou aceito.
- [`desenho.md`](desenho.md): as escolhas de desenho da interface.
- [`qualidade.md`](qualidade.md): os portões do repositório.
- [`api.md`](api.md): as rotas do serviço local.
- [`extensao.md`](extensao.md): a extensão do VS Code, a prova num VS Code de verdade e o simulador de sessões.
- [`pesquisa.md`](pesquisa.md): o levantamento, com as fontes e a data de conferência.
- [`decisions/`](decisions/): as decisões registradas. As sessões do terminal estão na
  [ADR-0022](decisions/adr-0022-observacao-por-hooks-de-comando.md); o orçamento da máquina e a fila de trabalho
  pesado, na [ADR-0023](decisions/adr-0023-orcamento-da-maquina-e-fila-de-trabalho-pesado.md).

## Como escrever aqui

- Português, com frase curta e voz ativa.
- Fato sobre ferramenta de fora leva link e data. O que não foi conferido leva a marca **não confirmado**.
- Decisão nova, ou exceção a uma decisão, vira um arquivo em `decisions/`, com o próximo número.
- Um documento descreve o estado atual. O que mudou e por quê fica na decisão registrada.
- Nenhum nome de pessoa.
