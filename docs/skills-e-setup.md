# Skills e configuração

O Crowd Control trabalha com a estrutura de skills que os projetos já têm. Ele não copia a lógica de nenhuma skill e
não cria um segundo lugar de configuração ([ADR-0005](decisions/adr-0005-skill-nunca-se-reimplementa.md)). Este
documento diz o que ele lê e como o setup vira tela.

## O que os projetos já têm

| Peça | Onde mora | O que é |
|---|---|---|
| Skills | `<repo>/skills`, ligada em `<repo>/.claude/skills`; cópia pessoal em `~/.claude/skills` | O ciclo de trabalho: levantar, construir, revisar, entregar, publicar |
| Adaptador do time | `<repo>/.claude/projeto.json` (versionado) | Hospedagem de código, board, horas, portões, revisores, deploy. Sem segredo dentro |
| Configuração da máquina | `<repo>/.claude/projeto.local.json` (não versionado) | Identidade, caminhos da máquina, sobrescritas |
| Chaves | Arquivo de ambiente do projeto (`.env.local`, por padrão) | Tokens das fontes e contas de teste |
| Registro do loop | `<repo>/.claude/loops/<escopo>.md` | Itens, modo, estado e perguntas de cada loop |

Quando existem as duas cópias de uma skill, o Claude Code carrega a pessoal.

Os scripts que respondem em JSON são a porta de dados do Crowd Control:

| Script | O que devolve |
|---|---|
| `setup-project/doctor.py --json` | O que falta na máquina: ferramentas, chaves, o conserto de cada item |
| `setup-project/conflicts.py --json` | Linhas das notas pessoais que contradizem o processo do time |
| `queue/collect.py [fonte...]` | Revisões, cards e comentários de desenho, por fonte |
| `workflow-loop/ledger.py <escopo> state` | O estado de um loop: itens com raia e dependências, modo, veredito, perguntas |

## O que está ligado

| O que aparece | De onde vem | Rota |
|---|---|---|
| As pendências das fontes | `queue/collect.py tasks code`, pela ponte (`docs/conectores.md`) | `POST …/pendings/check` |
| Os loops e o grafo de cada um | O `ledger.py` do loop, pela ponte da ADR-0017 | `GET …/loops` |
| Pausar, retomar, trocar o modo e concluir um loop | `pause`, `resume`, `set_mode` e o estado do `ledger.py`, pela mesma ponte (ADR-0021) | `POST …/loops/:scope/…` |
| O diagnóstico de configuração | `setup-project/doctor.py --json` | `POST …/setup-check` |
| As chaves, a identidade e as fontes do projeto | O `doctor.py` e o `config.py` da skill, pela ponte `apps/daemon/bridge/setup_project.py` | `GET …/setup` |
| As notas pessoais que contradizem o time | `setup-project/conflicts.py --json` | `GET …/setup` |
| As conexões, uma leitura real por fonte | `queue/collect.py`, com as fontes que o projeto declara | `POST …/connections/check` |
| O adaptador do time | O `.claude/projeto.json` e o esquema que as skills trazem | `GET …/adapter` |

As rotas completas estão em [`api.md`](api.md).

A regra que segura isso: **o Crowd Control nunca reimplementa o que um script de skill faz.** Se a tela precisa de um
dado que o script não devolve em JSON, o conserto é no script, no repositório das skills.

## Setup pela tela

São duas telas de passos. As duas podem ser reabertas a qualquer hora, e cada passo pode rodar de novo sem estrago.

O que exige digitar num terminal (entrar numa conta, rodar o conserto de uma ferramenta) não roda na tela. A tela pede
a abertura ao serviço e recebe o id. Dentro do VS Code, ela manda o id à extensão, que abre o terminal com o comando
que o serviço guardou. Num navegador, a tela mostra a pasta e o comando, com o botão de copiar. Nos dois casos, o botão
"Conferir" lê o estado de novo. A tela nunca manda um comando
([ADR-0024](decisions/adr-0024-terminal-embutido.md), regra mantida pela ADR-0029).

### Configuração da máquina

Fica em `/setup`.

| Passo | O que faz |
|---|---|
| 1. Claude Code | Diz se o `claude` está instalado e a versão. Lista as contas e quem entrou em cada uma. "Entrar no terminal" abre o login de uma conta |
| 2. Projetos | Mostra a pasta dos projetos, que pode ser trocada. Lista as subpastas com `.claude/projeto.json` e adiciona cada uma com um clique |
| 3. Python das skills | Mostra o Python que roda as skills e os outros achados na máquina. A pessoa escolhe um da lista, e ele passa a valer sem reiniciar |

As contas têm tela própria, em `/accounts`. Os avisos ficam em `/settings`.

### Configuração do projeto

Fica em `/projects/<id>/setup`. Faz na tela o que a skill de setup faz no terminal, passo por passo. O estado de cada
passo é uma regra do núcleo (`packages/core/src/setup.ts`), e o primeiro que falta abre sozinho.

| Passo da skill | Na tela | Quem executa |
|---|---|---|
| Ferramentas | Cada item que falta, obrigatório e opcional, com o conserto que a skill deu. Quando o conserto é um comando, ele aparece com o botão "Abrir no terminal" | O serviço roda `doctor.py --json` e guarda o comando |
| Chaves | Um campo mascarado por chave, com o texto de onde obter e o "Usar o padrão do ambiente local" quando o projeto tem um | O serviço grava no arquivo de ambiente, com 0600 ([ADR-0025](decisions/adr-0025-segredo-e-escritas-do-setup.md)) |
| Quem é você | O usuário no host de código e os e-mails, já preenchidos com o que a máquina sabe | O serviço mescla em `projeto.local.json` |
| Notas pessoais | Cada linha em conflito, a regra do time ao lado. Remover ou mover para `.claude/notas/pessoal.md`; manter é não fazer nada | O serviço aplica só o que foi escolhido, no arquivo do projeto. O arquivo global é só mostrado |
| Prova | Uma leitura real por fonte, com o resultado de cada uma | O serviço roda `collect.py` |

A aba **Conexões** mostra a última prova e roda outra. Cada fonte diz se respondeu, falhou ou não está configurada.
Uma chave que falta, ou que a fonte recusou, leva ao campo dela. Um certificado que o Python recusou leva à escolha
do Python, na configuração da máquina.

Duas regras da skill valem igual na tela:

- **Segredo nunca aparece.** Depois de gravar, a tela mostra só o nome da chave e "gravada".
- **Antes de gravar uma chave, conferir que o arquivo de ambiente está fora do git.** Se não estiver, a tela para, e
  diz por quê antes de a pessoa digitar.

O `doctor.py` sai com código 1 quando falta algo. O serviço lê a resposta assim mesmo: é a máquina que precisa da tela.

### O adaptador do time

Fica em `/projects/<id>/adapter`. Um repositório sem `projeto.json` ainda não usa as skills. A tela escreve o
adaptador em passos, gerados do esquema que as skills trazem: um bloco novo no esquema vira um campo novo, sem
código. Antes de gravar, a tela mostra o arquivo inteiro.

## Melhorias pedidas no repositório das skills

São pequenas e não quebram quem usa as skills no terminal.

1. Um campo `schema_version` em toda saída JSON, para o Crowd Control saber o que está lendo.
2. No `doctor.py --json`, a tabela inteira, linha por linha, e não só o que falta. Hoje a tela mostra só o que falta,
   e a ponte do setup lê as chaves pelo `env_keys` do script.
3. Saída JSON nos scripts que hoje só escrevem texto para pessoas.
4. O fluxo do loop em JSON (`ledger.py <escopo> flow --json`): itens, raias, dependências, perguntas e o que pode
   começar agora.
