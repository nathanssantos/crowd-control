# Crowd Control

Uma extensão do VS Code que acompanha o Claude Code do terminal. A conversa fica no terminal, com o próprio Claude
Code. O Crowd Control mostra o que fica fora dele: quem espera você, as sessões abertas, as contas e os loops.

O que ele faz quando as cinco fases fecharem:

- **Avisos de agente esperando.** Uma sessão que pergunta ou pede permissão chama você, com som e notificação.
- **As sessões do terminal, de todos os projetos.** Cada uma com o estado, o título e a última atividade.
- **Contas do Claude.** Ordem de uso, projetos de cada conta, consumo e troca automática perto do limite.
- **O consumo à vista**, na barra de status.
- **"Precisa de você".** A sessão que espera, a pendência das fontes e o loop pausado, numa lista só.
- **Loops em tela.** A lista, o grafo dos itens, pausar, retomar e trocar o modo.
- **Setup pela tela.** A máquina, o projeto, as conexões e o adaptador do time.

A decisão está na [ADR-0029](docs/decisions/adr-0029-extensao-do-vscode.md).

## Situação

As cinco fases estão feitas. A extensão mostra a barra de status com o consumo, as listas "Precisa de você",
"Sessões" e "Loops", os avisos na janela, a conta em uso nos terminais novos e a troca de conta que reabre a conversa.
As telas de loops, setup, contas, ajustes e observação abrem em painéis do VS Code, e também num navegador. Ela se
instala por um pacote `.vsix`. O pedido pode sair falado, pelo ditado do VS Code, com o microfone em cada sessão. Faltam as provas com o Claude Code de verdade: os hooks num terminal do VS Code e a troca
com duas contas. A lista está em [`docs/extensao.md`](docs/extensao.md) e o resto em [`docs/plano.md`](docs/plano.md).

## As três peças

| Peça | Onde | O que faz |
|---|---|---|
| Serviço local | `apps/daemon` | Um por máquina. Guarda os projetos, as contas e os ajustes, observa as sessões do terminal, lê os loops e as fontes e toca os avisos |
| Telas | `apps/web` | Loops, setup, adaptador, observação, contas e ajustes. O serviço serve as telas, e cada uma abre sozinha |
| Extensão | `apps/extension` | Cliente do serviço. A barra de status, as listas da barra lateral, os avisos na janela, a conta nos terminais e as telas embutidas em painéis |

## Instalar do zero

Os passos são do macOS, num terminal.

1. **As ferramentas da Apple.** Trazem o `git` e o Python que as skills usam.

   ```
   xcode-select --install
   ```

2. **O Node**, na versão de `.nvmrc`. O jeito mais simples é o nvm. Feche e abra o terminal depois de instalar o nvm.

   ```
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
   nvm install 24.18.0
   ```

3. **O pnpm**, no Node que você acabou de instalar:

   ```
   npm install --global pnpm
   ```

4. **O Claude Code, com login.** O Crowd Control lê o login que o Claude Code guarda na máquina. Ele nunca pede senha.

   ```
   npm install --global @anthropic-ai/claude-code
   claude
   ```

   Faça o login quando ele pedir, e feche com `/exit`.

5. **O VS Code**, na versão 1.146 ou mais nova.

6. **Este repositório.** Clone e instale as dependências:

   ```
   pnpm install
   ```

## Instalar

O pacote leva só a extensão. O serviço sobe deste repositório, no Node de `.nvmrc`
([ADR-0031](docs/decisions/adr-0031-pacote-aponta-para-a-checkout.md)).

```
pnpm --filter crowd-control package
code --install-extension apps/extension/dist/crowd-control.vsix
```

Abra uma pasta de projeto no VS Code. A extensão sobe o serviço, se ele não estiver no ar, e a pasta vira projeto.
Sem o Node certo, a barra de status diz qual falta. Duas janelas usam o mesmo serviço, e fechar o VS Code não o para.

Mudou o repositório de lugar? Ajuste `crowdControl.repository`, ou gere o pacote de novo. As provas com o Claude Code
de verdade estão em [`docs/extensao.md`](docs/extensao.md).

## Como rodar

**O serviço.** Ele sobe sozinho com a extensão. Para subir à mão:

```
./bin/crowd-control
```

O comando escolhe o Node certo, constrói as telas e sobe o serviço em `127.0.0.1:4317`. Ele imprime um link com o
token da instalação. Abra esse link uma vez no navegador: ele grava o acesso e abre a lista das telas.

**A extensão, em desenvolvimento.** Abra a pasta `apps/extension` no VS Code e aperte F5. Ou rode:

```
pnpm --filter crowd-control build
code --extensionDevelopmentPath="$PWD/apps/extension" <pasta de um projeto>
```

A extensão acha o serviço pela pasta de dados (`~/.crowd-control`). Sem serviço no ar, ela sobe um. Os detalhes estão
em [`docs/extensao.md`](docs/extensao.md).

**O projeto do time.** Abra a configuração da máquina, pela lista das telas. Ela acha os projetos com o adaptador do
time na pasta dos projetos e adiciona cada um com um clique. Depois, a configuração do projeto mostra o que falta.

As skills do projeto vêm com o repositório dele, em `.claude/skills`. As suas ficam em `~/.claude/skills`.

O que é próprio da máquina fica em `~/.crowd-control/env`, uma variável por linha. [`docs/api.md`](docs/api.md) lista
todas. O caso mais comum: numa rede que troca o certificado das conexões, o Python novo recusa o certificado, e a
leitura das fontes falha. Aponte o Python do sistema:

```
CROWD_CONTROL_PYTHON=/usr/bin/python3
```

Para desenvolver as telas, `pnpm dev` sobe o serviço e as telas com recarga.

## Como testar

| Comando | O que prova |
|---|---|
| `pnpm gate` | O portão inteiro: formatação, lint, tipos, fronteiras, testes com cobertura e build ([`docs/qualidade.md`](docs/qualidade.md)) |
| `pnpm e2e` | As telas num navegador, contra o serviço simulado |
| `pnpm e2e:vscode` | A extensão num VS Code de verdade, aberto pelo Playwright |
| `pnpm sim:session <cenário>` | Manda os avisos de uma sessão simulada para o serviço, sem `claude` e sem gastar token |
| `pnpm sim:assistant <cenário>` | Dirige o microfone de mentira do assistente: chamada, frase, ruído, outro processo no microfone |

Nenhum teste automático gasta token nem toca a sua configuração.

## Mapa do código

| Pasta | O que tem |
|---|---|
| `packages/protocol` | O contrato entre as peças: eventos, rotas e esquemas Zod |
| `packages/core` | O estado do espaço de trabalho, montado a partir dos eventos. Puro, sem biblioteca de fora |
| `packages/account-probe` | Lê quem está logado numa conta e quanto ela consumiu. O único pacote que importa o Agent SDK |
| `packages/connector-kit` | O contrato de conector de fonte e o teste que todo conector passa |
| `packages/connector-skills-bridge` | Lê as fontes pelos scripts das skills do projeto |
| `apps/daemon` | O serviço local |
| `packages/assistant-runtime` | A conversa do assistente: os estados, as regras de ouvir e calar, as portas da voz e do cérebro e os roteiros do modo simulado |
| `packages/ui` | Os componentes e os ícones das telas, sobre Radix e Tailwind |
| `apps/web` | As telas |
| `apps/extension` | A extensão do VS Code |
| `e2e` | Os testes de ponta a ponta das telas |
| `e2e-vscode` | A prova num VS Code de verdade e o simulador de sessões |
| `bin/crowd-control` | Sobe o serviço com o Node certo |
| `tools` | A regra de lint que recusa comentário |

## Por onde ler

| Documento | Responde |
|---|---|
| [`docs/visao.md`](docs/visao.md) | O que é, para quem e os princípios que decidem as dúvidas |
| [`docs/arquitetura.md`](docs/arquitetura.md) | As peças, como se falam e a base técnica |
| [`docs/extensao.md`](docs/extensao.md) | A extensão, a prova num VS Code de verdade e o simulador de sessões |
| [`docs/skills-e-setup.md`](docs/skills-e-setup.md) | O que o Crowd Control lê das skills e como o setup vira tela |
| [`docs/fluxos.md`](docs/fluxos.md) | Como o grafo de um loop é montado |
| [`docs/conectores.md`](docs/conectores.md) | O contrato de conector e a ponte para as skills |
| [`docs/desenho.md`](docs/desenho.md) | A fonte, as cores de estado e o peso de cada coisa nas telas |
| [`docs/acessibilidade.md`](docs/acessibilidade.md) | A auditoria das telas |
| [`docs/seguranca.md`](docs/seguranca.md) | As ameaças e os controles |
| [`docs/qualidade.md`](docs/qualidade.md) | Os portões do repositório |
| [`docs/api.md`](docs/api.md) | As rotas do serviço local |
| [`docs/plano.md`](docs/plano.md) | As fases e a prova de cada uma |
| [`docs/pesquisa.md`](docs/pesquisa.md) | O levantamento, com as fontes |
| [`docs/decisions/`](docs/decisions/) | As decisões registradas, uma por arquivo |

## Decisões que valem aqui

| # | Decisão |
|---|---|
| [0002](docs/decisions/adr-0002-servico-local-e-painel-web.md) | Serviço local separado da tela |
| [0003](docs/decisions/adr-0003-registro-de-eventos-e-canal.md) | Registro de eventos como fonte do estado |
| [0004](docs/decisions/adr-0004-conector-com-contrato-e-ponte-para-as-skills.md) | Fonte é conector, e o primeiro é a ponte para as skills |
| [0005](docs/decisions/adr-0005-skill-nunca-se-reimplementa.md) | Skill nunca se reimplementa |
| [0006](docs/decisions/adr-0006-base-tecnica.md) | Base técnica |
| [0007](docs/decisions/adr-0007-autenticacao-do-claude.md) | Autenticação do Claude (em aberto para o escritório) |
| [0008](docs/decisions/adr-0008-varios-projetos-numa-maquina.md) | Vários projetos numa máquina |
| [0009](docs/decisions/adr-0009-fluxo-generico-de-varias-fontes.md) | Fluxo genérico: um modelo, várias fontes |
| [0015](docs/decisions/adr-0015-avisos-que-chamam-a-pessoa.md) | Avisos que chamam a pessoa |
| [0017](docs/decisions/adr-0017-loop-lido-pela-ponte.md) | O loop é lido por uma ponte, com o código da própria skill |
| [0018](docs/decisions/adr-0018-varias-contas-e-troca-automatica.md) | Várias contas do Claude, com ordem de preferência e troca automática |
| [0021](docs/decisions/adr-0021-pausar-retomar-e-trocar-o-modo-pela-tela.md) | A tela pausa, retoma e troca o modo de um loop parado |
| [0022](docs/decisions/adr-0022-observacao-por-hooks-de-comando.md) | Sessões do terminal observadas por hooks de comando |
| [0024](docs/decisions/adr-0024-terminal-embutido.md) | Só a regra de onde nasce o comando do terminal |
| [0025](docs/decisions/adr-0025-segredo-e-escritas-do-setup.md) | Segredo digitado na tela e as escritas do setup |
| [0027](docs/decisions/adr-0027-fontes-pelo-kit-plano-horas-e-triagem.md) | Só o kit de conectores |
| [0028](docs/decisions/adr-0028-pronto-para-o-escritorio.md) | Só o assistente do adaptador |
| [0029](docs/decisions/adr-0029-extensao-do-vscode.md) | O Crowd Control vira uma extensão do VS Code, sem chat |
| [0030](docs/decisions/adr-0030-qual-janela-avisa-e-age.md) | Qual janela do VS Code avisa e age |
| [0031](docs/decisions/adr-0031-pacote-aponta-para-a-checkout.md) | O pacote da extensão aponta para a checkout, sem levar o serviço |
| [0032](docs/decisions/adr-0032-falar-com-um-agente.md) | Falar com um agente pelo ditado do VS Code |

As outras decisões valem no repositório `crowd-control-classic`, onde o painel antigo ficou parado.
