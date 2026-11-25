# Skills e configuração

O Crowd Control trabalha com a estrutura de skills que os projetos já têm. Ele não copia a lógica de nenhuma skill e
não cria um segundo lugar de configuração. Este documento diz o que ele lê, como transforma skill em botão e como o
setup vira um assistente de passos.

## O que os projetos já têm

| Peça | Onde mora | O que é |
|---|---|---|
| Skills | `<repo>/skills`, ligada em `<repo>/.claude/skills`; cópia pessoal em `~/.claude/skills` | O ciclo de trabalho: levantar, construir, revisar, entregar, lançar horas, publicar |
| Agentes | `<repo>/.claude/agents` | Os papéis de revisão e de construção |
| Adaptador do time | `<repo>/.claude/projeto.json` (versionado) | Hospedagem de código, board, horas, portões, revisores, deploy. Sem segredo dentro |
| Configuração da máquina | `<repo>/.claude/projeto.local.json` (não versionado) | Identidade, caminhos da máquina, tempos medidos, sobrescritas |
| Chaves | Arquivo de ambiente do projeto (`.env.local`, por padrão) | Tokens das fontes e contas de teste |
| Registro do loop | `<repo>/.claude/loops/<escopo>.md` | Itens, modo, estado e perguntas de cada loop |
| Registro de entregas | `<repo>/.claude/deliveries.json` | Cada revisão aberta, com card, horas e estágio |

Quando existem as duas cópias de uma skill, o Claude Code carrega a pessoal. O Crowd Control mostra esse aviso na tela
do projeto, como o diagnóstico já faz.

Várias skills têm scripts que respondem em JSON. Eles são a porta de dados do Crowd Control:

| Script | O que devolve |
|---|---|
| `setup-project/doctor.py --json` | O que falta na máquina: ferramentas, chaves, o conserto de cada item |
| `setup-project/conflicts.py --json` | Linhas das notas pessoais que contradizem o processo do time |
| `queue/collect.py [fonte...]` | Revisões, cards, horas, comentários de desenho e estado do git, por fonte |
| `queue/providers/*` | Um provedor por serviço: ClickUp, Jira, Linear, GitHub, GitLab, Figma |
| `workflow-loop/ledger.py <escopo> state` | O estado de um loop: itens com raia e dependências, modo, veredito, perguntas |
| `queue/deliveries.py measure` | As entregas em voo e o que falta em cada uma |
| `log-time/log_time.py entries` | As horas já lançadas num card |
| `queue/prune_worktrees.py [--apply]` | As worktrees que já podem sair, e por quê; com `--apply`, remove |

## O que já está ligado (25/11/2026)

| O que a tela mostra | De onde vem | Rota |
|---|---|---|
| As skills do projeto, no menu que abre com `/` | O cabeçalho de cada `SKILL.md`, do projeto e pessoal | `GET …/skills` |
| As tarefas, o quadro e as revisões abertas | `queue/collect.py tasks code` | `POST …/work/refresh` |
| Os loops e o grafo de cada um | O `ledger.py` do loop, pela ponte da ADR-0017 | `GET …/loops` |
| O diagnóstico de configuração | `setup-project/doctor.py --json` | `POST …/setup-check` |
| As chaves, a identidade e as fontes do projeto | O `doctor.py` e o `config.py` da skill, pela ponte `apps/daemon/bridge/setup_project.py` | `GET …/setup` |
| As notas pessoais que contradizem o time | `setup-project/conflicts.py --json` | `GET …/setup` |
| As conexões, uma leitura real por fonte | `queue/collect.py`, com as fontes que o projeto declara | `POST …/connections/check` |
| Pausar, retomar e trocar o modo de um loop | `pause`, `resume` e `set_mode` do `ledger.py`, pela mesma ponte (ADR-0021) | `POST …/loops/:scope/pause` |
| Um card inteiro, e para onde ele pode ir | O provedor da skill de fila, pela ponte da ADR-0020 | `GET …/work/items/:key` |
| Mover um card | `move_to` ou `claim` do provedor, com confirmação (ADR-0020) | `POST …/work/items/:key/move` |
| As horas de um card | `log-time/log_time.py entries` | `GET …/work/items/:key/hours` |
| As entregas em voo | `queue/deliveries.py measure` | `POST …/deliveries/measure` |

Os quatro primeiros foram conferidos contra o projeto de referência, só de leitura: 21 skills, 47 loops, o diagnóstico, e a
coleta de tarefas. A coleta mostrou o caso da fonte que falha: o Python novo recusou o certificado da rede, a fonte
de tarefas apareceu com esse erro e a de revisões respondeu normalmente. O conserto é da máquina
(`CROWD_CONTROL_PYTHON`, no `README.md`).

Um `/skill` enviado como pedido roda a skill, como no terminal. Isso foi provado no motor real.

## Três usos de uma skill

1. **Como ação.** O Crowd Control inicia uma sessão do Claude Code com a skill e os argumentos. É o caminho para
   trabalho que pede julgamento: construir, revisar, entregar.
2. **Como dado.** O Crowd Control chama o script da skill direto e lê o JSON. É o caminho para leitura: fila,
   diagnóstico, estado do loop. Não gasta token, responde rápido e usa o mesmo código que a skill usa.
3. **Como catálogo.** O Crowd Control lista as skills do projeto pelo que a sessão informa ao iniciar e pelo cabeçalho
   de cada `SKILL.md` (nome e descrição).

A regra que segura isso: **o Crowd Control nunca reimplementa o que um script de skill faz.** Se a tela precisa de um
dado que o script não devolve em JSON, o conserto é no script, no repositório das skills.

## De skill a botão

Sem configuração nenhuma, toda skill do projeto aparece na paleta de comandos, com um campo de texto livre. Isso já dá
paridade com digitar `/skill` no terminal.

Para virar botão num card, o projeto declara ações num arquivo versionado, `.claude/crowd-control.json`: o texto do
botão, o ícone, o pedido que ele escreve e para onde o pedido vai. Clicar abre "Novo pedido" já escrito, e nunca envia
sozinho. O formato e as regras estão em [`tarefas.md`](tarefas.md).

O arquivo é opcional e só descreve botões. A skill continua sendo a única dona do comportamento. Botão no projeto,
formulário antes do pedido e filtro por estado ainda não existem.

O mesmo arquivo declara os comandos pesados do projeto, para a fila da máquina (ADR-0023):

```json
{
  "heavyWork": [
    { "label": "Portão da tela", "command": "yarn ci" },
    { "label": "Smoke", "command": "yarn e2e", "resources": ["porta-8099", "porta-5433"] }
  ]
}
```

- `command` é o começo do comando. `*` aceita qualquer texto.
- `resources` são os nomes do que o comando usa sozinho. Sem a lista, ele usa a máquina inteira.

Mapa inicial, para o ciclo que existe hoje:

| Skill | Onde aparece |
|---|---|
| `queue` | Botão "Atualizar" da tela de tarefas |
| `standup` | "Resumo para reunião", no início |
| `survey` | Num épico |
| `implement` | Num item a fazer |
| `workflow-loop` | "Rodar de ponta a ponta", num item, com a escolha do modo |
| `self-review`, `review` | Num item com branch |
| `deliver` | Num item com branch pronta |
| `land`, `walkthrough` | Numa entrega que já entrou |
| `log-time` | Num item, com formulário |
| `deploy`, `hotfix` | No projeto, com confirmação |
| `upkeep`, `watch-reviews` | Rotinas em segundo plano |
| `delivery-report` | Numa entrega encerrada |
| `setup-project` | O assistente de configuração do projeto |

## Loops

Um loop já guarda o próprio estado num arquivo. O Crowd Control mostra esse arquivo como tela:

- os itens e o estado de cada um, desenhados como um grafo com raias e dependências (`docs/fluxos.md`);
- o modo (econômico, equilibrado ou performance) e quantos agentes ele permite;
- as perguntas abertas. Cada uma vira uma pendência na caixa de atenção, marcada como bloqueante ou não.

Responder a pergunta na tela manda a resposta para a sessão do loop. Se a sessão não está mais no ar, o Crowd Control
retoma o loop numa sessão nova.

## Setup pela tela

São dois assistentes. Os dois podem ser reabertos a qualquer hora, e cada passo pode rodar de novo sem estrago. Os
dois têm uma aba de terminal, para o que exige digitar num prompt ([ADR-0024](decisions/adr-0024-terminal-embutido.md)).

### Assistente da máquina

Fica em `/setup`, pelo botão "Configuração da máquina" das configurações.

| Passo | O que faz |
|---|---|
| 1. Claude Code | Diz se o `claude` está instalado e a versão. Lista as contas, quem entrou em cada uma, e abre o login de uma conta no terminal do painel |
| 2. Projetos | Mostra a pasta dos projetos, que pode ser trocada. Lista as subpastas com `.claude/projeto.json` e adiciona cada uma com um clique |
| 3. Avisos | Liga os avisos e manda um aviso de teste |
| 4. Python das skills | Mostra o Python que roda as skills e os outros achados na máquina. A pessoa escolhe um da lista, e ele passa a valer sem reiniciar |

Ficam para a fase 4: as conexões que não dependem de projeto e a instalação dos hooks de observação.

### Assistente do projeto

Fica em `/projects/<id>/setup`, pelo menu do projeto. Faz na tela o que a skill de setup faz no terminal, passo por
passo. Os passos seguem o `SKILL.md` da skill; quando ela declarar o próprio fluxo (`flow.json`), a tela passa a
lê-lo. O estado de cada passo é uma regra do núcleo (`packages/core/src/setup.ts`), e o primeiro que falta abre
sozinho.

| Passo da skill | Na tela | Quem executa |
|---|---|---|
| Ferramentas | Cada item que falta, obrigatório e opcional, com o conserto que a skill deu. Quando o conserto é um comando de setup, ele aparece com o botão "Abrir no terminal" | O serviço local roda `doctor.py --json` e monta o comando |
| Chaves | Um campo mascarado por chave, com o texto de onde obter e o "Usar o padrão do ambiente local" quando o projeto tem um | O serviço local grava no arquivo de ambiente, com 0600 ([ADR-0025](decisions/adr-0025-segredo-e-escritas-do-setup.md)) |
| Quem é você | O usuário no host de código e os e-mails, já preenchidos com o que a máquina sabe | O serviço local mescla em `projeto.local.json` |
| Notas pessoais | Cada linha em conflito, a regra do time ao lado. Remover ou mover para `.claude/notas/pessoal.md`; manter é não fazer nada | O serviço local aplica só o que foi escolhido, no arquivo do projeto. O arquivo global é só mostrado |
| Prova | Uma leitura real por fonte, com o resultado de cada uma | O serviço local roda `collect.py` |
| Próximo passo | Fazer um pedido, ver as tarefas ou resolver com o agente | — |

A aba **Conexões** mostra a última prova e roda outra. Cada fonte diz se respondeu, falhou ou não está configurada.
Uma chave que falta, ou que a fonte recusou, leva ao campo dela. Um certificado que o Python recusou leva à escolha
do Python, na configuração da máquina.

Duas regras da skill valem igual na tela:

- **Segredo nunca aparece.** Depois de gravar, a tela mostra só o nome da chave e "gravada".
- **Antes de gravar uma chave, conferir que o arquivo de ambiente está fora do git.** Se não estiver, o assistente
  para, e diz por quê antes de a pessoa digitar.

O `doctor.py` sai com código 1 quando falta algo. O serviço lê a resposta assim mesmo: é a máquina que precisa do
assistente.

Para o que não cabe em formulário, o assistente tem o botão "Resolver com o agente". Ele abre uma sessão com a skill
de setup, e as perguntas dela aparecem como cartões. Assim o assistente nunca fica atrás da skill.

### Projeto novo, sem adaptador

Um repositório sem `projeto.json` ainda não usa as skills. Para ele, o Crowd Control oferece um formulário que escreve
o adaptador. O formulário é gerado de um esquema (JSON Schema) do `projeto.json`, então um bloco novo no esquema vira
um campo novo na tela, sem código. Esse esquema ainda não existe e é uma das melhorias pedidas abaixo.

## Melhorias pedidas no repositório das skills

São pequenas e não quebram quem usa as skills no terminal. Cada uma entra como tarefa no plano.

1. Um campo `schema_version` em toda saída JSON, para o Crowd Control saber o que está lendo.
2. Um JSON Schema do `projeto.json`, versionado junto das skills.
3. No `doctor.py --json`, a tabela inteira, linha por linha, e não só o que falta. Hoje a tela mostra só o que falta,
   e a ponte do setup lê as chaves pelo `env_keys` do script.
4. Saída JSON nos scripts que hoje só escrevem texto para pessoas.
5. O fluxo do loop em JSON (`ledger.py <escopo> flow --json`): itens, raias, dependências, perguntas e o que pode
   começar agora.
6. No provedor do ClickUp, `move_to(block, email, token, key, destination, dry_run=False)` e `status_of`, com o mesmo
   contrato do Jira. Sem eles, num board ClickUp o painel só assume card (ADR-0020).
7. Um `flow.json` ao lado das skills de vários passos, e um teste que o confere contra os títulos do `SKILL.md`.
