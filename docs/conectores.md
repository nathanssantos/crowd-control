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

Todo conector entrega cinco coisas:

```ts
interface Connector {
  manifest: ConnectorManifest;
  testConnection(context: ConnectorContext): Promise<ConnectionCheck>;
  sync(context: ConnectorContext, cursor: SyncCursor | null): Promise<SyncResult>;
  actions?: ConnectorActions;
}

interface ConnectorManifest {
  id: string;
  name: string;
  authKinds: AuthKind[];
  configSchema: JsonSchema;
  capabilities: Capability[];
  pollIntervalSeconds: number;
}

interface SyncResult {
  items: WorkItem[];
  removedIds: string[];
  nextCursor: SyncCursor;
}

interface ConnectorActions {
  transition?(itemId: string, toStatus: string): Promise<void>;
  comment?(itemId: string, text: string): Promise<void>;
  logTime?(itemId: string, entry: TimeEntry): Promise<void>;
}
```

- **O manifesto** descreve o conector. O `configSchema` desenha o passo dele no assistente de conexões, sem código de
  tela próprio.
- **`testConnection`** responde se a credencial funciona, com uma mensagem que a pessoa entende.
- **`sync`** devolve itens no formato comum e um cursor. Na chamada seguinte, o cursor diz de onde continuar.
- **As ações** são opcionais. A tela só mostra o controle que o conector declara em `capabilities`.
- **O conector não guarda credencial.** Quem guarda é o serviço local, no cofre do sistema, e entrega pelo contexto.

Regras que o conjunto de testes do `connector-kit` cobra de todo conector:

1. Erro numa fonte vira estado de erro daquela fonte. Ele não derruba as outras e não vira "lista vazia".
2. O formato comum não perde o que a fonte tem de próprio: o nome real do status e o link de origem vão sempre.
3. Um conector respeita o limite de requisições da fonte e recua quando recebe o aviso de excesso.
4. Texto de fora sai do conector como texto, sem HTML interpretado.

## O formato comum

| Campo | O que traz |
|---|---|
| `id` | Fonte mais o identificador de lá |
| `kind` | `task`, `epic`, `review`, `mention`, `pipeline` |
| `title`, `url` | O título e o link de origem |
| `status.raw`, `status.category` | O nome real da coluna, e a categoria comum |
| `mine` | Como o item é meu: responsável, revisor, mencionado, autor |
| `project` | O projeto registrado a que pertence, quando há |
| `parent` | O item pai, para épico, história e subtarefa |
| `due`, `updatedAt` | Prazo e última mudança |
| `links` | Branch, revisão, sessões e outros itens ligados |

## Ordem de entrada das fontes

### 1. Ponte para as skills (primeira)

Os projetos já têm scripts que leem board, revisões, horas e comentários de desenho, com provedores para ClickUp, Jira,
Linear, GitHub, GitLab e Figma. Eles leem a configuração do time e já resolvem as regras de status de cada projeto.

O primeiro conector é uma ponte: ele chama esses scripts e converte a saída para o formato comum.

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

1. Criar o pacote em `packages/connectors/<nome>`, com o manifesto.
2. Implementar `testConnection` e `sync`.
3. Passar o conjunto de testes do `connector-kit`, com respostas gravadas da API.
4. Declarar as ações que o conector suporta.
5. Registrar o conector no serviço local.

Nenhuma tela muda. O passo do assistente nasce do `configSchema`, e os controles de cada item nascem das
`capabilities`.
