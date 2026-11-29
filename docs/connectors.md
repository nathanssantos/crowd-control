# Sources and connectors

A source is a system pending items come from: a board, a code host. A connector is the plugin that talks to a source.
This document says how the service reads the sources today and defines the connector contract.

The facts about the APIs were checked on 25/11/2026. The links are in `docs/research.md`.

## What the sources give here

Crowd Control does not show to-dos. From the sources, it takes only what asks the person to act: a requested review,
an open thread, a requested change, a failed pipeline, a conflict, a review ready to merge, a rejected card, a card
behind the code and a source that is down. The loops add the loop paused with a question and the loop that finished.
Each pending item goes into "Precisa de você" ("Needs you"), in the extension.

The service checks each project's sources every `sourceWatchMinutes` (10 by default; 0 turns it off), and the loops
every minute. The settings screen changes the interval.

## No source requires a public address

Crowd Control runs on each person's machine, with no address on the internet. A webhook needs a public address in every
source researched. That is why **every source is read by periodic polling**.

The pending item that cannot wait, the terminal session that waits for you, does not go through a connector. It arrives
right away, through the terminal hooks.

## The contract

The contract lives in `packages/connector-kit` ([ADR-0004](decisions/adr-0004-connector-with-a-contract-and-a-bridge-to-the-skills.md)).
Today the service reads the sources only through the bridge to the skills, below. The contract stays ready for the first
native connector. Every connector delivers four things:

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

- **The manifest** describes the connector and its sources. A bridge can have more than one source: the skills bridge
  has the board and the reviews.
- **`appliesTo`** says whether the connector applies to that project. The skills bridge applies where the queue skill
  and the team adapter exist.
- **`latest`** returns the last reading without asking the source, so the screen opens right away.
- **`sync`** returns items in the common format, the state of each source and a cursor. On the next call, the cursor
  says where to continue from.
- **The capabilities** say what the connector can do. `read` is required. The screens here only read.
- **The connector does not keep credentials.** The local service keeps them, or the skill the connector calls.
- Whoever calls a connector uses the kit's `runSync`. An exception and a response outside the contract become an error
  for each of the connector's sources, with the reason.

The kit's test suite is a function, `checkConformance`, that runs the connector in four scenarios (healthy, failing,
partial failure and title with markup) and says which rule failed:

| Rule | What it requires |
|---|---|
| `manifest_is_complete` | Identifier, name, sources without repetition, `read` among the capabilities and reading every 60 s or more |
| `result_follows_the_contract` | The healthy reading brings items, and the sources answer |
| `every_declared_source_has_a_state` | Every source in the manifest has a state |
| `ids_are_unique` | No identifier repeats |
| `ids_name_their_source` | Every identifier starts with the source, and the source is in the manifest |
| `ids_are_stable` | Two readings of the same data give the same identifiers |
| `status_and_link_are_kept` | Every item has the real status name and the origin link |
| `failure_is_a_state_not_an_empty_list` | The failure becomes an error of the sources, never an empty list |
| `failure_stays_in_its_source` | One source's failure does not bring down the others |
| `text_stays_text` | A title with markup comes out the same, with no HTML interpreted |
| `cursor_moves_on` | A reading that continues from the cursor works |
| `latest_needs_no_source` | The last reading exists without asking the source |

A source that fails keeps the items from the previous reading. The error stays on the source, with the reason.

## The common format

| Field | What it carries |
|---|---|
| `id` | The source plus the identifier there, like `tasks:SHOP-3` |
| `source` | The manifest source that brought the item |
| `kind` | `task`, `epic`, `review`, `mention`, `pipeline` |
| `reference` | How the person calls the item: the card key, the review number |
| `title`, `url` | The title and the origin link |
| `status.raw`, `status.category` | The real column name, and the common category: `todo`, `in_progress`, `in_review`, `done` |
| `parentId` | The parent item, for epic, story and subtask |
| `updatedAt`, `due` | Last change and due date |
| `boardKey` | The card key on the project's board |

The service adds the project, the connector and the stable key `projeto/conector/item`.

## The bridge to the skills

The projects already have scripts that read the board, reviews and design comments, with providers for ClickUp, Jira,
Linear, GitHub, GitLab and Figma. They read the team configuration and already resolve each project's status rules.

The bridge (`packages/connector-skills-bridge`) calls the queue skill's collection (`queue/collect.py tasks code`) and
converts the output to the common format. The service takes the pending items from there.

- **Zero configuration.** Once the project is registered, its sources are read.
- **A single rule.** What the pending item says is what the queue skill says.
- **A skill is never reimplemented** ([ADR-0005](decisions/adr-0005-a-skill-is-never-reimplemented.md)). A piece of data
  is missing: the fix is in the skill's script.

Limit: the bridge only sees what belongs to a project with an adapter.

## Why not use the MCP servers as connectors

Jira, ClickUp, GitHub and GitLab have an official MCP server. They remain the path **of the agent**, inside a
session. For reading pending items they do not serve well:

- they were made for a model to call, not to read with a cursor;
- some only accept OAuth, which complicates a service with no login screen of its own;
- the service would depend on a second layer to read data the API already delivers.

## Writing a new connector

1. Create the package in `packages/connector-<nome>`, with the manifest. It depends only on the kit, the contract and
   Zod: the package boundary checks it.
2. Implement `appliesTo`, `latest` and `sync`. Whatever talks to the network or runs a script arrives by injection.
3. Pass `checkConformance` in the package test, with recorded responses.
4. Declare the capabilities the connector has.
5. Wire the connector into the local service. Today the service only calls the bridge: the first native connector
   brings the connector registry with it.

**Still missing:** the connector step on the connections screen, from a configuration schema, and the backoff when the
source warns of too many requests. No native connector exists yet.
