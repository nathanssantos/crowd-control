# Qualidade

Os portões deste repositório seguem o mesmo molde dos projetos que o Crowd Control acompanha: formatação, lint tipado
e estrito, fronteiras entre pacotes, testes com cobertura, e uma análise estática à parte. Nenhum deles depende de alguém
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
| Tipos das provas | `pnpm typecheck:e2e` | Os tipos de `e2e`, `e2e-vscode` e da configuração do Playwright |
| Fronteiras | `pnpm depcruise` | Import que cruza uma fronteira de pacote |
| Testes | `pnpm test:coverage` | Qualquer teste vermelho, em todos os pacotes |
| Build | `pnpm build` | As telas ou a extensão que não compilam |

O portão roda uma vez, no estado final, antes de abrir uma revisão. Durante o trabalho roda só o teste do que mudou.

## O que o lint cobra

- **typescript-eslint estrito, com tipos** (`strictTypeChecked` e `stylisticTypeChecked`): sem `any`, sem promessa
  solta, sem condição que o tipo já decide, sem conversão que esconde erro.
- **Nenhum comentário.** Uma regra própria (`tools/eslint/no-comments.js`) recusa todo comentário. Passam só: a
  supressão de lint com justificativa, `@ts-expect-error` com motivo, `MOCK:`, `TODO(TICKET-1)` e o resultado numérico
  de uma conta (`60 * 15 // 15 min`).
- **Nenhum teste pulado ou focado.**
- **O nome padrão do assistente só nos padrões.** Um teste de `packages/assistant-runtime` falha se o nome aparecer
  no código, num nome de arquivo, no manifesto da extensão ou nas provas, fora dos ajustes padrão e da persona padrão.
- **Hooks do React** e exportação compatível com a recarga rápida.
- **Expressões regulares** sem grupo morto e sem retrocesso explosivo.
- **Imports proibidos:** o Agent SDK fora de `packages/account-probe` e `packages/assistant-brain`, e as bibliotecas
  de componente fora de `packages/ui`.

## Fronteiras entre pacotes

`pnpm depcruise` confere, pelo grafo real de imports:

| Regra | Por quê |
|---|---|
| Só `account-probe` e `assistant-brain` importam o Agent SDK | ADR-0029 e ADR-0033 |
| `assistant-gate` depende só de `protocol` e do Zod | As regras de autorização são puras (ADR-0034) |
| `assistant-runtime` depende só de `protocol` | A conversa é pura: a voz e o cérebro entram pelas portas |
| `protocol` depende só do Zod | O contrato não carrega o ambiente de nenhum dos lados |
| `core` depende só de `protocol` | O domínio é puro, e roda igual nas telas, na extensão e no serviço |
| Pacote nunca importa aplicativo | Aplicativo monta pacote, não o contrário |
| Um aplicativo nunca importa outro | As telas, a extensão e o serviço só se encontram no contrato |
| As telas nunca alcançam o `account-probe` | A tela fala com o serviço, não com o Claude Code |
| Biblioteca de componente só em `ui` | ADR-0006 |
| Nenhum ciclo | Ciclo esconde quem é o dono da regra |

## Testes

- **Núcleo e contrato:** toda projeção e toda regra de prioridade têm teste. O nome do teste diz a regra.
- **Leitura da conta:** a conversão do que o Agent SDK responde é função pura, testada com respostas no formato real.
- **Serviço:** o gerente do espaço de trabalho roda contra uma leitura de conta simulada. As rotas rodam com
  requisições de verdade, inclusive as de acesso negado.
- **Telas:** comportamento, não classe de CSS. O teste de unidade usa um cliente simulado. Nenhum teste automático
  gasta token.
- **Extensão:** as regras com decisão são TypeScript puro, testadas sem o VS Code.

## As telas de ponta a ponta

```
pnpm e2e
```

Constrói as telas e sobe o serviço simulado (`CROWD_CONTROL_ENGINE=scripted`) numa pasta de dados própria, em
`.local/`. O Playwright abre cada tela no Chromium, nas larguras de desktop e de telefone, com a varredura de
acessibilidade. Fica fora do `pnpm gate`. Duas rodadas ao mesmo tempo, em worktrees diferentes, pedem nome e porta
próprios: `CROWD_CONTROL_E2E_NAME` e `CROWD_CONTROL_E2E_PORT`.
- **Teste instável não fica.** Conserta a causa. Nada de repetir, esperar mais ou pular.

## Análise estática

```
pnpm static
```

Roda `knip` (código e dependência sem uso), `jscpd` (duplicação) e a auditoria de dependências. Ela responde uma
pergunta: o que vai sair trouxe problema novo, ou dependência com falha conhecida?

## A voz do assistente

```
pnpm voice:setup
pnpm voice:test
```

A pasta `voice/` é um projeto Python, com o `uv`. O `voice:setup` cria o ambiente e baixa os modelos para `.local/`,
com o tamanho de cada um antes de baixar. O `voice:test` roda o `pytest`: as funções puras e os componentes sobre
arquivos pequenos, com os modelos de verdade. Ele também prova o processo de voz de ponta a ponta, com o ajudante em modo
de teste; sem o binário do ajudante, ele o compila (`swift build`). Os dois ficam fora do `pnpm gate`, porque pedem
cerca de 3 GB de modelos. Outra checkout aponta para os mesmos modelos com `ASSISTANT_VOICE_MODELS` e
`ASSISTANT_VOICE_UV_CACHE`. Rode o `voice:test` antes de abrir uma revisão que mexe em `voice/`. As medições estão em
`docs/assistente/medicoes-voz.md`.

## Prova num VS Code de verdade

```
pnpm e2e:vscode
```

Abre o VS Code instalado pelo Playwright, com a extensão, o serviço simulado e sessões simuladas por hooks. Precisa de
uma área de trabalho, por isso fica fora do `pnpm gate`. Roda antes de abrir uma revisão que mexe em `apps/extension`
ou em `e2e-vscode`. Leva cerca de 30 s nesta máquina, com as vinte e duas provas. Como funciona: `docs/extensao.md`.

## O ajudante nativo

```
pnpm helper:build
pnpm helper:test
pnpm helper:client:test
```

O ajudante do assistente é Swift, em `native/helper/`, e fica fora do `pnpm gate`: o portão é de Node, e o Swift só
existe no macOS. O `helper:test` usa o Swift Testing (as ferramentas de linha de comando não trazem o XCTest). Ele roda
os testes de unidade e todos os comandos pelos sockets de verdade, com um WAV no lugar do microfone e a saída
renderizada fora do dispositivo. Nenhum teste grava o microfone, toca nos alto-falantes ou abre um diálogo de
permissão. Leva cerca de 20 s nesta máquina.

O cliente TypeScript, `packages/assistant-helper-client`, tem duas partes:

- **No portão:** os testes de unidade do enquadramento das linhas, do cabeçalho de reprodução e dos esquemas, com a
  cobertura mínima dos outros pacotes.
- **Fora do portão, no `helper:client:test`:** o cliente contra o ajudante de verdade, em modo de teste, e uma subida
  do app pelo LaunchServices. Esse comando constrói o app antes, porque precisa do Swift. Leva cerca de 1 min com o
  build, ou 10 s com o app já construído.

**A voz de ponta a ponta.** `packages/assistant-voice-pipeline` liga o ajudante e o processo de voz à porta do
assistente. Os testes de unidade, com o ajudante e o processo de voz simulados, ficam no portão, com a mesma cobertura
mínima. O resto roda à parte:

```
ASSISTANT_VOICE_MODELS=<pasta dos modelos> pnpm assistant:pipeline:test
```

- Sobe o ajudante em modo de teste e o processo de voz de verdade, com os modelos da pasta indicada.
- A fala da pessoa é um WAV feito com a voz do macOS (`say`). Nada usa o microfone ou os alto-falantes.
- Precisa do ambiente do processo de voz em `.local/voice-venv` (`voice/scripts/uv.sh sync`).
- Leva cerca de 3 min nesta máquina, com as medições do caminho inteiro (`PIPELINE_MEASURE_RUNS`, 5 por padrão).

**A sessão ao vivo.** `pnpm assistant:live` não é teste nem portão: é uma sessão assistida com o produto de verdade,
menos o modelo. Ela sobe o serviço no modo `native`, numa porta e numa pasta próprias (nunca a 4317, nunca
`~/.crowd-control`), com o pipeline de voz, a cara do serviço na janela nativa e um cérebro que só repete o que
entendeu. Com `--brain real`, o serviço usa o Claude Code da conta em uso, com a casa do assistente dentro da pasta da
sessão. Ela não pede nada digitado, para no fim sozinha e grava um log em `.local/assistant-live/`. O que ela fala sai pelo
`POST /api/assistant/announce`, na voz do assistente. O Ctrl+C para o serviço e tudo abaixo dele. As opções estão em
`pnpm assistant:live --help`; as partes puras dela (opções, log, ambiente do serviço, eventos do serviço, permissão,
cérebro de eco) têm testes de unidade no portão.

**Os dispositivos de verdade.** `pnpm helper:devices:test` liga o ajudante como processo filho e usa o microfone e os
alto-falantes de verdade, com sons de teste baixos e curtos, sem gravar áudio. Ele não pede permissão: só roda se o
processo já tiver o microfone liberado (herdado do app que abriu o terminal). Cada prova mede o nível do que chegou e
falha abaixo de -90 dBFS. Prova a captura começando durante uma fala e a fala começando durante a captura, com e sem o
modo de voz, quanto a própria fala sobe no microfone, o modo de voz trocado durante as duas, a soltura do
microfone conferida por um segundo processo, e 20 ciclos de ligar e desligar. Fica fora do portão e leva cerca de 1 min
30 s. O modo de teste do ajudante não tem motor de áudio de verdade, e foi por isso que a falha da rodada 5 passou pelos
outros testes.

**Um formato, dois lados.** `native/helper/protocol/messages.json` tem um exemplo de cada mensagem. Os dois lados se
conferem contra ele:

- os testes do Swift comparam o que o ajudante de verdade manda com a forma do exemplo, campo a campo, nos dois
  sentidos;
- os testes do TypeScript leem cada exemplo com os esquemas, que recusam campo a mais.

Um campo novo de um lado só faz um dos dois falhar. Rode os dois antes de abrir uma revisão que mexe em `native/helper`
ou no cliente.

## Integração contínua

`.github/workflows/ci.yml` roda o portão e a análise estática em toda revisão aberta contra a `main`, e por disparo
manual. O que vale no dia a dia é o portão na máquina de quem entrega.
