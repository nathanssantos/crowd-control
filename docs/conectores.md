# Fontes e conectores

Uma fonte é um sistema de onde vêm afazeres: um board, uma hospedagem de código, um chat. Um conector é o plugin que
fala com uma fonte. Este documento define o contrato de conector, a ordem em que as fontes entram e o que se sabe de
cada API.

Os fatos sobre as APIs foram conferidos em 25/11/2026. Os links estão em `docs/pesquisa.md`.

## Nenhuma fonte exige endereço público

O Crowd Control roda na máquina de cada pessoa, sem endereço na internet. Webhook pede endereço público em todas as
fontes pesquisadas. Por isso **todo conector funciona por consulta periódica**, a cada 60 a 120 segundos, pedindo só o
que mudou desde a última vez.

Isso basta para o uso: um afazer novo aparece em até dois minutos. A pendência que não pode esperar, a pergunta de um
agente, não passa por conector. Ela chega na hora, direto do motor.

## O contrato

O contrato mora em `packages/connector-kit`. Todo conector entrega quatro coisas:

```ts
interface Connector {
  manifest: ConnectorManifest;
  appliesTo(context: ConnectorContext): boolean;
  latest(context: ConnectorContext): SyncResult | null;
  sync(context: ConnectorContext, cursor: SyncCursor | null): Promise<SyncResult>;
}

interface ConnectorManifest {
  id: string;
  name: string;
  sources: { id: string; name: string }[];
  capabilities: ('read' | 'move' | 'log_time')[];
  pollIntervalSeconds: number;
}

interface SyncResult {
  states: Record<string, WorkSourceState>;
  items: SourceItem[];
  removedIds: string[];
  nextCursor: SyncCursor;
  readAt: string;
}
```

- **O manifesto** descreve o conector e as fontes dele. Uma ponte pode ter mais de uma fonte: a das skills tem o board
  e as revisões.
- **`appliesTo`** diz se o conector vale para aquele projeto. A ponte das skills vale onde existe a skill de fila e o
  adaptador do time.
- **`latest`** devolve a última leitura sem perguntar à fonte, para a tela abrir na hora.
- **`sync`** devolve itens no formato comum, o estado de cada fonte e um cursor. Na chamada seguinte, o cursor diz de
  onde continuar.
- **As capacidades** dizem o que a tela oferece: `read` sempre, `move` para mover um card, `log_time` para lançar
  horas.
- **O conector não guarda credencial.** Quem guarda é o serviço local, ou a skill que o conector chama.
- O serviço chama todo conector pelo `runSync` do kit. Exceção e resposta fora do contrato viram erro de cada fonte do
  conector, com o motivo.

O conjunto de testes do kit é uma função, `checkConformance`, que roda o conector em quatro cenários (saudável, em
falha, falha parcial e título com marcação) e diz qual regra falhou:

| Regra | O que cobra |
|---|---|
| `manifest_is_complete` | Identificador, nome, fontes sem repetição, `read` entre as capacidades e leitura a cada 60 s ou mais |
| `result_follows_the_contract` | A leitura saudável traz itens, e as fontes respondem |
| `every_declared_source_has_a_state` | Toda fonte do manifesto tem estado |
| `ids_are_unique` | Nenhum identificador se repete |
| `ids_name_their_source` | Todo identificador começa pela fonte, e a fonte é do manifesto |
| `ids_are_stable` | Duas leituras dos mesmos dados dão os mesmos identificadores |
| `status_and_link_are_kept` | Todo item tem o nome real do status e o link de origem |
| `failure_is_a_state_not_an_empty_list` | A falha vira erro das fontes, nunca lista vazia |
| `failure_stays_in_its_source` | A falha de uma fonte não derruba as outras |
| `text_stays_text` | Um título com marcação sai igual, sem HTML interpretado |
| `cursor_moves_on` | Uma leitura que continua do cursor funciona |
| `latest_needs_no_source` | A última leitura existe sem perguntar à fonte |

Uma fonte que falha guarda os itens da leitura anterior. O erro fica na fonte, com o motivo.

## O formato comum

| Campo | O que traz |
|---|---|
| `id` | A fonte mais o identificador de lá, como `tasks:SHOP-3` |
| `source` | A fonte do manifesto que trouxe o item |
| `kind` | `task`, `epic`, `review`, `mention`, `pipeline` |
| `reference` | Como a pessoa chama o item: a chave do card, o número da revisão |
| `title`, `url` | O título e o link de origem |
| `status.raw`, `status.category` | O nome real da coluna, e a categoria comum: `todo`, `in_progress`, `in_review`, `done` |
| `parentId` | O item pai, para épico, história e subtarefa |
| `updatedAt`, `due` | Última mudança e prazo |
| `boardKey` | A chave do card no board do projeto, quando a página do card no painel sabe abri-lo |

O serviço acrescenta o projeto, o conector e a chave estável `projeto/conector/item`. É por ela que o plano guarda um
item.

## Ordem de entrada das fontes

### 1. Ponte para as skills (primeira)

Os projetos já têm scripts que leem board, revisões, horas e comentários de desenho, com provedores para ClickUp, Jira,
Linear, GitHub, GitLab e Figma. Eles leem a configuração do time e já resolvem as regras de status de cada projeto.

O primeiro conector é uma ponte (`packages/connector-skills-bridge`): ele chama esses scripts e converte a saída para
o formato comum. O leitor de tarefas do serviço usa o mesmo código, e a coleta continua uma só.

- **Configuração zero.** Registrou o projeto, as fontes dele aparecem.
- **Uma regra só.** O que o painel mostra é o que a skill de fila mostra.
- **Escrita pelo mesmo caminho.** Mover um cartão chama o script que a skill usa para mover.

Limite: a ponte só enxerga o que pertence a um projeto com adaptador.

### 2. Microsoft Teams (primeiro conector nativo)

É a fonte que as skills não cobrem, e a mais difícil:

- **Leitura de conversas:** permissão delegada `Chat.Read`, sem precisar de consentimento do administrador. Só conta
  de trabalho ou escola.
- **Menções:** não existe um endereço "minhas menções". Cada mensagem traz a lista de mencionados, e o conector filtra
  do lado dele.
- **Canais:** ler mensagens de canal pede `ChannelMessage.Read.All`, que exige consentimento do administrador. Canal
  entra como opcional.
- **Aviso em tempo real:** exige endereço público ou serviço do Azure. Fica de fora.
- **Enviar mensagem:** existe a permissão `ChatMessage.Send`. O painel só envia com o sim da pessoa, a cada mensagem.
- **Servidor MCP oficial:** existe em prévia, com dúvida sobre a licença exigida. Não é base para o conector.

Como funciona: a cada 60 a 120 segundos, o conector lista as conversas, busca as mensagens só das que mudaram e separa
as que mencionam a pessoa.

Dependência de fora: o conector precisa de um aplicativo registrado no diretório da organização, e a organização pode
restringir quem consente. Isso se resolve com o administrador antes de a fase começar.

O que o painel guarda de uma mensagem é o mínimo: quem, quando, um trecho e o link. Mensagem de chat nunca vai para um
agente sem a pessoa mandar.

### 3. Conectores nativos de board e código (só onde a ponte não alcança)

Entram quando houver afazer fora de projeto com adaptador: um board pessoal, um repositório sem as skills.

| Fonte | Como consultar | Limite que pesa |
|---|---|---|
| Jira Cloud | Busca por JQL com token de API, a cada 1 a 2 minutos | O token de API escapa da cota horária por pontos, que vale para aplicativos OAuth. Webhook criado por API vence em 30 dias |
| ClickUp | Tarefas alteradas desde a última consulta, de 100 em 100 | 100 requisições por minuto por token, na maioria dos planos |
| GitHub | Consulta condicional com ETag | Resposta "não mudou" não conta na cota. A busca permite 30 requisições por minuto |
| GitLab | Consulta a cada 60 segundos | O limite muda por plano, e a documentação traz dois números. Conferir na implementação |

## Por que não usar os servidores MCP como conector

Jira, ClickUp, GitHub e GitLab têm servidor MCP oficial. Eles continuam sendo o caminho **do agente**, dentro de uma
sessão. Para sincronizar afazeres eles não servem bem:

- foram feitos para um modelo chamar, não para sincronizar com cursor;
- alguns só aceitam OAuth, o que complica um serviço sem tela própria de login;
- o painel dependeria de uma segunda camada para ler dado que a API já entrega.

## Escrever um conector novo

1. Criar o pacote em `packages/connector-<nome>`, com o manifesto. Ele depende só do kit, do contrato e do Zod: a
   fronteira de pacotes confere.
2. Implementar `appliesTo`, `latest` e `sync`. O que fala com a rede ou roda script chega por injeção.
3. Passar `checkConformance` no teste do pacote, com respostas gravadas.
4. Declarar as capacidades que o conector tem.
5. Registrar o conector em `daemonConnectors`, no serviço local.

Nenhuma tela muda: os itens e o estado das fontes aparecem na tela de planejamento, e os controles de cada item
nascem das capacidades. O teste do serviço prova isso com um conector de exemplo.

**Ainda falta:** o passo do conector no assistente de conexões, a partir de um esquema de configuração, e o recuo
quando a fonte avisa de excesso de requisições. Nenhum conector nativo existe ainda.
