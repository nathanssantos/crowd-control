# Qualidade

Os portões deste repositório seguem o mesmo molde dos projetos que o painel vai dirigir: formatação, lint tipado e
estrito, fronteiras entre pacotes, testes com cobertura, e uma análise estática à parte. Nenhum deles depende de alguém
lembrar: cada regra tem um comando que falha.

## O portão inteiro

```
pnpm gate
```

O nome não é `ci` de propósito. `pnpm ci` é um comando do próprio pnpm: ele apaga e reinstala as dependências, sai
com sucesso e não confere nada.

Roda, nesta ordem, e para no primeiro vermelho:

| Passo | Comando | O que trava |
|---|---|---|
| Formatação | `pnpm format:check` | Arquivo fora do padrão do Prettier |
| Lint | `pnpm lint` | As regras abaixo |
| Tipos | `pnpm typecheck` | TypeScript estrito, com acesso a índice conferido |
| Fronteiras | `pnpm depcruise` | Import que cruza uma fronteira de pacote |
| Testes | `pnpm test:coverage` | Qualquer teste vermelho, em todos os pacotes |
| Build | `pnpm build` | O painel que não compila |

O portão roda uma vez, no estado final, antes de abrir uma revisão. Durante o trabalho roda só o teste do que mudou.

## O que o lint cobra

- **typescript-eslint estrito, com tipos** (`strictTypeChecked` e `stylisticTypeChecked`): sem `any`, sem promessa
  solta, sem condição que o tipo já decide, sem conversão que esconde erro.
- **Nenhum comentário.** Uma regra própria (`tools/eslint/no-comments.js`) recusa todo comentário. Passam só: a
  supressão de lint com justificativa, `@ts-expect-error` com motivo, `MOCK:`, `TODO(TICKET-1)` e o resultado numérico
  de uma conta (`60 * 15 // 15 min`).
- **Nenhum teste pulado ou focado.**
- **Hooks do React** e exportação compatível com a recarga rápida.
- **Expressões regulares** sem grupo morto e sem retrocesso explosivo.
- **Imports proibidos:** o Agent SDK fora de `packages/agent-runtime`, e as bibliotecas de componente fora de
  `packages/ui`.

## Fronteiras entre pacotes

`pnpm depcruise` confere, pelo grafo real de imports:

| Regra | Por quê |
|---|---|
| Só `agent-runtime` importa o Agent SDK | ADR-0001 |
| `protocol` depende só do Zod | O contrato não carrega o ambiente de nenhum dos lados |
| `core` depende só de `protocol` | O domínio é puro, e roda igual no painel e no serviço |
| Pacote nunca importa aplicativo | Aplicativo monta pacote, não o contrário |
| O painel e o serviço não se importam | Eles só se encontram no contrato |
| O painel nunca alcança o motor | A tela fala com o serviço, não com o Claude Code |
| Biblioteca de componente só em `ui` | ADR-0006 |
| Nenhum ciclo | Ciclo esconde quem é o dono da regra |

## Testes

- **Núcleo e contrato:** toda projeção e toda regra de prioridade têm teste. O nome do teste diz a regra.
- **Motor:** a conversão das mensagens do Claude Code em eventos é função pura, testada com mensagens no formato real.
- **Serviço:** o gerente de sessões roda contra um motor simulado. As rotas rodam com requisições de verdade,
  inclusive as de acesso negado.
- **Painel:** comportamento, não classe de CSS. A tela se desenvolve contra o modo de demonstração, que reproduz uma
  sessão gravada. Nenhum teste automático gasta token.
- **Teste instável não fica.** Conserta a causa. Nada de repetir, esperar mais ou pular.

## Análise estática

```
pnpm static
```

Roda `knip` (código e dependência sem uso), `jscpd` (duplicação) e a auditoria de dependências. Ela responde uma
pergunta: o que vai sair trouxe problema novo, ou dependência com falha conhecida?

## Prova contra o Claude Code de verdade

Os testes automáticos não iniciam o Claude Code. A prova real é um script à parte:

```
pnpm proof:engine
```

Ele sobe o serviço numa pasta temporária, dirige sessões reais e confere dez pontos: a sessão inicia, a permissão
libera a ferramenta, a pergunta volta respondida, o modelo e o esforço são observados, a tarefa simples roda no perfil
simples, o agente principal escolhe o nível de cada subagente, dois subagentes aparecem com nome, a lista de tarefas chega com dependência, interromper para o turno, e a conversa é retomada depois de
reiniciar.

Ele gasta do limite do plano e leva de 3 a 4 minutos. Por isso não entra no portão. Roda a cada subida de versão do
SDK, e o resultado fica em `docs/plano.md`, com a versão.

## Prova num VS Code de verdade

```
pnpm e2e:vscode
```

Abre o VS Code instalado pelo Playwright, com a extensão, o serviço simulado e sessões simuladas por hooks. Precisa de
uma área de trabalho, por isso fica fora do `pnpm gate`. Roda antes de abrir uma revisão que mexe em `apps/extension`
ou em `e2e-vscode`. Leva cerca de 11 s. Como funciona: `docs/extensao.md`.

## Integração contínua

`.github/workflows/ci.yml` roda o portão e a análise estática em toda revisão aberta contra a `main`, e por disparo
manual. O que vale no dia a dia é o portão na máquina de quem entrega.
