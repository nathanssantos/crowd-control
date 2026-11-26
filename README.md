# Crowd Control

Um painel local que junta os afazeres de várias fontes e dirige o Claude Code pela tela.

- **Afazeres num lugar só.** Tarefas, revisões e menções do board, da hospedagem de código e do chat, em lista ou em
  kanban, com o plano dos próximos dias.
- **O Claude Code, com o mesmo poder do terminal.** As mesmas skills, os mesmos agentes e as mesmas ferramentas, com a
  árvore de agentes e subagentes ao vivo.
- **Pedir como no terminal.** Uma frase e um print colado, para o agente do projeto que você escolher.
- **O fluxo de cada trabalho.** Caixas e setas mostram o passo que roda, o que vem depois e o que roda em paralelo,
  para qualquer skill de vários passos.
- **Vários projetos ao mesmo tempo.** Cada sessão com as skills do projeto dela, e a máquina dividida entre eles sem
  colisão.
- **O que espera você, no topo.** Pergunta de agente, pedido de permissão, revisão pedida e loop pausado caem numa
  caixa só.
- **Setup por assistente.** O que hoje se configura no terminal se configura em passos, na tela.

## Situação

A primeira fatia está construída e foi usada numa tarefa real: pedir algo ao agente de um projeto, com um print, e
acompanhar e responder pela tela. A segunda fatia, com o grafo de fluxo, os loops e as tarefas das fontes, está em
construção. O que ela tem e o que falta está em [`docs/plano.md`](docs/plano.md).

## Instalar do zero

Para quem chega com uma máquina nova. Os passos são do macOS, num terminal.

1. **As ferramentas da Apple.** Trazem o `git` e o Python que as skills usam.

   ```
   xcode-select --install
   ```

2. **O Node.** O painel usa a versão de `.nvmrc`. O jeito mais simples é o nvm:

   ```
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
   ```

   Feche e abra o terminal, e instale a versão do painel:

   ```
   nvm install 24.18.0
   ```

3. **O pnpm**, no Node que você acabou de instalar:

   ```
   npm install --global pnpm
   ```

4. **O Claude Code, com login.** O painel usa o login que o Claude Code guarda na máquina, e nunca pede senha.

   ```
   npm install --global @anthropic-ai/claude-code
   claude
   ```

   Faça o login quando ele pedir, e feche com `/exit`.

5. **O painel.** Clone este repositório, entre na pasta e suba:

   ```
   pnpm install
   ./bin/crowd-control
   ```

   Abra o link que ele imprime. O resto acontece na tela.

6. **O projeto do time.** Clone o repositório do projeto. No painel, "Adicionar projeto" e escolha a pasta. Depois
   abra o menu de ajuda (o ponto de interrogação, no topo) e siga o **Guia de entrada**: ele passa pelo que falta na
   sua máquina, pelas regras do projeto e pelo primeiro pedido.

As skills do projeto vêm com o repositório dele, em `.claude/skills`. As suas, se tiver, ficam em `~/.claude/skills`
e valem para todo projeto.

### Como aplicativo, com ícone na bandeja

O aplicativo não tem assinatura da Apple. Isso muda só a primeira abertura de uma imagem que veio de outro lugar.

- **Gerado na sua máquina:** `pnpm --filter @crowd-control/desktop dist:mac` cria o `.dmg` em `apps/desktop/release`.
  Ele abre direto.
- **Recebido de outra pessoa, ou baixado:** arraste o aplicativo do `.dmg` para Aplicativos e abra. O macOS recusa da
  primeira vez. Abra Ajustes do Sistema, Privacidade e Segurança, e clique em "Abrir mesmo assim" (em inglês: System
  Settings, Privacy & Security, "Open Anyway"). Confirme. Das próximas vezes ele abre direto.
- **Para atualizar,** instale a imagem nova por cima da antiga: arraste para Aplicativos e escolha substituir. Os dados
  ficam em `~/.crowd-control`, fora do aplicativo, e continuam lá. Uma imagem recebida pede a liberação de novo.

## Como rodar

Precisa do Node da versão em `.nvmrc`, do pnpm e do Claude Code instalado e com login feito. Numa máquina nova, siga
"Instalar do zero" acima.

```
pnpm install
./bin/crowd-control
```

O comando escolhe o Node certo, constrói o painel e sobe o serviço em `127.0.0.1:4317`. Ele imprime um link com o
token da instalação. Abra esse link uma vez: ele grava o acesso no navegador. Depois, adicione a pasta de um projeto
e faça o primeiro pedido, ou continue uma conversa que já existia no terminal, pelo histórico de conversas.

Para continuar no painel uma conversa do terminal, feche-a no terminal antes. Uma conversa não pode ficar aberta nos
dois lugares.

O que é próprio da máquina fica em `~/.crowd-control/env`, uma variável por linha (`docs/api.md` lista todas). O
caso mais comum: numa rede que troca o certificado das conexões, o Python novo recusa o certificado e a coleta de
tarefas falha. Aponte o Python do sistema:

```
CROWD_CONTROL_PYTHON=/usr/bin/python3
```

Para usar como aplicativo, com ícone na bandeja: `pnpm --filter @crowd-control/desktop dev` abre a casca em modo de
desenvolvimento. `pnpm --filter @crowd-control/desktop dist:mac` gera um `.dmg` sem assinatura, em
`apps/desktop/release` ([ADR-0026](docs/decisions/adr-0026-casca-electron.md)).

Para desenvolver, `pnpm dev` sobe o serviço e o painel com recarga. O portão inteiro é `pnpm gate`
([`docs/qualidade.md`](docs/qualidade.md)).

## Por onde ler

| Documento | Responde |
|---|---|
| [`docs/visao.md`](docs/visao.md) | O que é, para quem e os princípios que decidem as dúvidas |
| [`docs/arquitetura.md`](docs/arquitetura.md) | As peças, o modelo de dados, a estrutura do repositório e a base técnica |
| [`docs/motor-claude-code.md`](docs/motor-claude-code.md) | Como o painel dirige o Claude Code e mantém a paridade com o terminal |
| [`docs/skills-e-setup.md`](docs/skills-e-setup.md) | Como as skills viram botões e como o setup vira assistente |
| [`docs/pedidos.md`](docs/pedidos.md) | Como pedir algo ao agente de um projeto, com uma frase e um anexo |
| [`docs/fluxos.md`](docs/fluxos.md) | Como o painel mostra em que passo cada trabalho está, o que vem depois e o que é paralelo |
| [`docs/conectores.md`](docs/conectores.md) | O contrato de conector e o que se sabe de cada fonte |
| [`docs/desenho.md`](docs/desenho.md) | A fonte, as cores de estado e o peso de cada coisa na tela |
| [`docs/seguranca.md`](docs/seguranca.md) | As ameaças e os controles |
| [`docs/qualidade.md`](docs/qualidade.md) | Os portões: formatação, lint, fronteiras, testes e análise estática |
| [`docs/api.md`](docs/api.md) | As rotas do serviço local |
| [`docs/plano.md`](docs/plano.md) | As fases, a prova de cada uma, as decisões em aberto e os riscos |
| [`docs/pesquisa.md`](docs/pesquisa.md) | O que já existe, o que as fontes dizem e os links |
| [`docs/decisions/`](docs/decisions/) | As decisões registradas, uma por arquivo |

## A ideia em uma figura

```mermaid
flowchart LR
  fontes["Board, código, chat"] --> painel
  subgraph maquina["Sua máquina"]
    painel["Crowd Control"]
    agentes["Sessões do Claude Code<br/>com as skills do projeto"]
    painel <--> agentes
  end
  painel --> voce["O que espera você"]
```

## Decisões já tomadas

| # | Decisão |
|---|---|
| [0001](docs/decisions/adr-0001-motor-claude-code-pelo-agent-sdk.md) | O motor é o Claude Code, dirigido pelo Agent SDK |
| [0002](docs/decisions/adr-0002-servico-local-e-painel-web.md) | Serviço local separado do painel web |
| [0003](docs/decisions/adr-0003-registro-de-eventos-e-canal.md) | Registro de eventos como fonte do estado da tela |
| [0004](docs/decisions/adr-0004-conector-com-contrato-e-ponte-para-as-skills.md) | Fonte de tarefa é conector, e o primeiro é a ponte para as skills |
| [0005](docs/decisions/adr-0005-skill-nunca-se-reimplementa.md) | Skill nunca se reimplementa |
| [0006](docs/decisions/adr-0006-base-tecnica.md) | Base técnica |
| [0007](docs/decisions/adr-0007-autenticacao-do-claude.md) | Autenticação do Claude (em aberto para o escritório) |
| [0008](docs/decisions/adr-0008-varios-projetos-numa-maquina.md) | Vários projetos numa máquina: isolamento por projeto, arbitragem pela máquina |
| [0009](docs/decisions/adr-0009-fluxo-generico-de-varias-fontes.md) | Fluxo genérico: um modelo, várias fontes |
| [0010](docs/decisions/adr-0010-pedido-agente-do-projeto-e-anexo.md) | Pedido: o agente do projeto recebe, a frase instrui, o anexo descreve |
| [0011](docs/decisions/adr-0011-entregavel-como-entidade.md) | Entregável é uma entidade, com link em todo lugar que fizer sentido |
| [0012](docs/decisions/adr-0012-guias-declarados-sobre-a-propria-interface.md) | Guias: passos declarados, que conduzem a pessoa pela própria interface |
| [0013](docs/decisions/adr-0013-modo-automatico-e-o-que-o-classificador-barra.md) | Modo automático como padrão, e o que o classificador barra vira pedido de autorização |
| [0014](docs/decisions/adr-0014-retomar-conversa-continuar-ou-copiar.md) | Retomar uma conversa existente: continuar ou copiar |
| [0015](docs/decisions/adr-0015-avisos-que-chamam-a-pessoa.md) | Avisos que chamam a pessoa |
| [0016](docs/decisions/adr-0016-perfis-de-modelo-e-esforco.md) | Perfis de tarefa: qual modelo e qual esforço |
| [0017](docs/decisions/adr-0017-loop-lido-pela-ponte.md) | O loop é lido por uma ponte, com o código da própria skill |
| [0018](docs/decisions/adr-0018-varias-contas-e-troca-automatica.md) | Várias contas do Claude, com ordem de preferência e troca automática |
| [0024](docs/decisions/adr-0024-terminal-embutido.md) | Terminal embutido só para o que o painel propõe |
| [0025](docs/decisions/adr-0025-segredo-e-escritas-do-setup.md) | Segredo digitado na tela e as escritas do setup |
| [0026](docs/decisions/adr-0026-casca-electron.md) | A casca Electron: bandeja, serviço à parte e janela trancada |
