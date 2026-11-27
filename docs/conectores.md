# Fontes e conectores

Uma fonte é um sistema de onde vêm pendências: um board, uma hospedagem de código. Um conector é o plugin que fala com
uma fonte. Este documento diz como o serviço lê as fontes hoje e define o contrato de conector.

Os fatos sobre as APIs foram conferidos em 25/11/2026. Os links estão em `docs/pesquisa.md`.

## O que as fontes dão aqui

O Crowd Control não mostra afazeres. Das fontes, ele tira só o que pede ação da pessoa: revisão pedida, thread
aberta, mudança pedida, pipeline que falhou, conflito, revisão pronta para mesclar, card rejeitado, card atrás do
código e fonte fora do ar. Os loops somam o loop pausado com pergunta e o loop que terminou. Cada pendência entra em
"Precisa de você", na extensão.

O serviço confere as fontes de cada projeto a cada `sourceWatchMinutes` (10 por padrão; 0 desliga), e os loops a cada
minuto. A tela de configurações muda o intervalo.

## Nenhuma fonte exige endereço público

O Crowd Control roda na máquina de cada pessoa, sem endereço na internet. Webhook pede endereço público em todas as
fontes pesquisadas. Por isso **toda fonte é lida por consulta periódica**.

A pendência que não pode esperar, a sessão do terminal que espera você, não passa por conector. Ela chega na hora,
pelos hooks do terminal.

## O contrato

O contrato mora em `packages/connector-kit` ([ADR-0004](decisions/adr-0004-conector-com-contrato-e-ponte-para-as-skills.md)).
Hoje o serviço lê as fontes só pela ponte para as skills, abaixo. O contrato fica pronto para o primeiro conector
nativo. Todo conector entrega quatro coisas:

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
- **As capacidades** dizem o que o conector sabe fazer. `read` é obrigatória. As telas daqui só leem.
- **O conector não guarda credencial.** Quem guarda é o serviço local, ou a skill que o conector chama.
- Quem chama um conector usa o `runSync` do kit. Exceção e resposta fora do contrato viram erro de cada fonte do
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
| `boardKey` | A chave do card no board do projeto |

O serviço acrescenta o projeto, o conector e a chave estável `projeto/conector/item`.

## A ponte para as skills

Os projetos já têm scripts que leem board, revisões e comentários de desenho, com provedores para ClickUp, Jira,
Linear, GitHub, GitLab e Figma. Eles leem a configuração do time e já resolvem as regras de status de cada projeto.

A ponte (`packages/connector-skills-bridge`) chama a coleta da skill de fila (`queue/collect.py tasks code`) e
converte a saída para o formato comum. O serviço tira dali as pendências.

- **Configuração zero.** Registrou o projeto, as fontes dele são lidas.
- **Uma regra só.** O que a pendência diz é o que a skill de fila diz.
- **Skill nunca se reimplementa** ([ADR-0005](decisions/adr-0005-skill-nunca-se-reimplementa.md)). Falta um dado: o
  conserto é no script da skill.

Limite: a ponte só enxerga o que pertence a um projeto com adaptador.

## Por que não usar os servidores MCP como conector

Jira, ClickUp, GitHub e GitLab têm servidor MCP oficial. Eles continuam sendo o caminho **do agente**, dentro de uma
sessão. Para ler pendências eles não servem bem:

- foram feitos para um modelo chamar, não para ler com cursor;
- alguns só aceitam OAuth, o que complica um serviço sem tela própria de login;
- o serviço dependeria de uma segunda camada para ler dado que a API já entrega.

## Escrever um conector novo

1. Criar o pacote em `packages/connector-<nome>`, com o manifesto. Ele depende só do kit, do contrato e do Zod: a
   fronteira de pacotes confere.
2. Implementar `appliesTo`, `latest` e `sync`. O que fala com a rede ou roda script chega por injeção.
3. Passar `checkConformance` no teste do pacote, com respostas gravadas.
4. Declarar as capacidades que o conector tem.
5. Ligar o conector no serviço local. Hoje o serviço só chama a ponte: o primeiro conector nativo traz o registro de
   conectores junto.

**Ainda falta:** o passo do conector na tela de conexões, a partir de um esquema de configuração, e o recuo quando a
fonte avisa de excesso de requisições. Nenhum conector nativo existe ainda.
