# ADR-0038 — The assistant home, the memory, the project cards and the secret files

- **Status:** accepted
- **Date:** 28/11/2026

## Context

The assistant plan (`docs/assistant-plan.md`, sections 6.2 and 6.3) gives it a home next to the projects, a memory
across days, one card per project with the rules for whoever asks, reading of the project files and a path to the
secret files. The owner decided three things:

- the assistant must be able to use `.env` and the like to operate what depends on them;
- it does not work outside the rules of each project and the owner's general rules;
- every agent it launches is born inside the project folder.

This decision says how each rule sits in the code, what it costs and what it does not cover. The authorization gate is
the one from [ADR-0034](adr-0034-authorization-gate.md). The session is the one from
[ADR-0033](adr-0033-assistant-session.md).

## Decision

### The home

1. **The home is `<pasta dos projetos>/assistant`,** a local git repository, with no push. It is created by
   `apps/daemon/src/assistant-home.ts`, with `CLAUDE.md`, `MEMORY.md`, `memory/` and `projects/`.
2. **The home's `CLAUDE.md`** is only read when the conversation opens in Claude Code. It points to the persona and the
   memory rules, and says to read a project's card before acting on it.
3. **Nothing of the assistant goes into the `CLAUDE.md` of the projects folder.**

### The memory

4. **The `MEMORY.md` index is always in the session.** It goes on the first turn, together with the situation, and
   comes back only when it changes. Each fact is a note in `memory/<nome>.md`, read on demand (`read_memory`).
5. **Only what the person said becomes memory.**
   - `memory_write` carries the title, the quote and the id of the utterance it came from.
   - The gate checks that the utterance exists among the person's last 20 utterances and that it contains the quote.
     The check ignores accents, case and punctuation.
   - The assistant's own voice and a click do not count as the person's utterance.
   - A quote that came from a tool result is refused (`not_from_the_person`), whatever the person answers.
   - The note keeps the quote, not a paraphrase.
   - **The title is brain text and goes into the index every session receives.** It goes on a single line: control
     characters and line breaks become spaces; `[`, `]`, `(` and `)` are removed; the cut is at 80 characters; a title
     that ends up empty becomes "Nota" ("Note"). That way a title does not add lines to the index, and every note can
     still be read, corrected, deleted and counted toward the ceiling. The quote saved in the note also stays on a
     single line.
6. **Each write, correction and removal is a commit in the home.** All of them ask for approval. "Desfaz" ("Undo")
   (`memory_undo`) is a `git revert` of the last memory change that has not been undone yet, also with approval. A
   revert that collides with a later change is refused, and the home stays clean.
7. **The index has a ceiling of 150 memories and 12,000 characters.** Above that, the write is refused, and the
   assistant asks to delete or merge memories. Nothing is cut in silence.

### The project cards

8. **A project is a direct folder of the projects folder** that has `.git`, `CLAUDE.md` or `.claude/`. The home and
   hidden folders stay out.
9. **The card is written by a single-turn model call, with no tools.** The sources are these, each with its own
   ceiling:

   | Source | Ceiling |
   |---|---|
   | `CLAUDE.md` | 12,000 characters |
   | `CLAUDE.local.md` | 6,000 characters |
   | README | 8,000 characters |
   | Names and titles of the files in `.claude/rules` and `docs/rules` | 40 files, 10 titles of 120 characters each |
   | Index of the project's Claude memory | 4,000 characters |
   | Skill names | 60 |

   - The project's Claude memory lives in `<pasta da conta>/projects/<pasta do projeto, com todo caractere fora de
     `A-Z`, `a-z`, `0-9` e `-` trocado por `-`>/memory/MEMORY.md`. The rule was taken from the folders that exist on
     this machine, by reading only.
   - All of this goes to the model as JSON, inside the message, and never in the system prompt. The prompt says it is
     data and that orders inside the files are not followed.
   - The card has at most 40 lines. Besides what the project is, it carries how a piece of work starts, what needs the
     owner's approval, what is never done and how outgoing text is written, each rule with the file it came from.
10. **The card is born at the first mention or when the assistant asks for it** (`read_project_card`), never for all of
    them at startup. It goes to `projects/<nome>.md`, with the cryptographic digest of all sources in the header, and is
    rebuilt when that digest changes. Each new card is a commit.
11. **The owner's general rules become a card of their own,** `owner-rules.md`. It is written from the `CLAUDE.md` in
    the folder of the account in use, only with the rules about working with people, without the code rules. It is
    always in the session.
12. **The service delivers the rule at the moment. It does not count on the model's recollection.**
    - The utterance that mentions a project, the title of one of its sessions or the name of one of its skills carries
      the card in the turn, if the card is not in the conversation yet or if it changed. The mention counts by whole
      word, and terms shorter than 3 letters do not count.
    - Before a tool that acts on a project, the service checks whether the card is in the conversation. This covers:
      request and answer to an agent, new session, loop, publish, merge and publish to an environment. Without the card,
      the tool returns the card, does not act and asks for the call again. The check comes before the gate, so no item
      is spent.
    - Before a text for another person, the full writing rules come in, from the owner and from the projects involved,
      by the same path. This covers the assistant's messages and the connector tools that send, reply, forward, comment
      or post.
      - The rules are the sections themselves: a writing heading comes in whole, and from the other sections the
        writing items come in.
      - The ceiling is 6,000 characters per source.
    - "Being in the conversation" is lost in a compaction. The SDK reports it with the `compact_boundary` message, and
      then the service forgets what it delivered and delivers it again.
13. **The rule sources are read by name** (`read_rule_source`), even outside the projects folder. There are only two:
    the owner's general rules and a project's Claude memory, the index or a note by file name. It is not a general
    reading exception.

### Reading files

14. **`read_file`, `list_folder` and `search_files` are free inside the projects folder.**
    - The service resolves the real path before the gate. A link that leaves the folder counts as outside.
    - The gate receives these facts from the service, never from the model.
    - Outside the folder, reading asks for approval. Without the facts, it also asks.
    - The ceilings:

      | Tool | Ceiling |
      |---|---|
      | `read_file` | file up to 1 MB; 200 lines and 20,000 characters per read |
      | `list_folder` | 200 items |
      | `search_files` | 6 levels, 2,000 entries visited, 50 results, content only in files up to 512 KB |

    - The search does not enter `node_modules`, `.git` or build folders, and does not follow links.
    - No tool writes outside the home.

### The secret files

15. **A secret file is recognized by a table of rules** (`SECRET_FILE_RULES`):
    - `.env` and `.env.*`, except `.example`, `.sample`, `.template` and `.dist`;
    - keys and certificates;
    - SSH keys;
    - credential files;
    - data files with `token` or `secret` in the name, or with no extension;
    - service accounts;
    - Keycloak realm exports (`realm-*.json`, which includes `realm-acme-dev.json`);
    - the service's own token and secrets;
    - everything inside the service's data folder;
    - **everything inside the credential folders in the person's home:** `.ssh`, `.aws`, `.gnupg`, `.config/gh`, `.kube`,
      `.docker`, `.claude` and every `.claude-*` account folder, `Library/Keychains`, `Library/Cookies`, `Library/Safari`
      and the browser profiles in `Library/Application Support` (Chrome, Chromium, Edge, Brave, Firefox and Safari).
      Nothing there is read, listed or searched, not even by name. `~/.config/gh/hosts.yml`, `~/.claude/.credentials.json`,
      `~/.kube/config` and `~/.docker/config.json` fall in these folders;
    - in the person's home, `.zsh_history`, `.bash_history`, `.pgpass` and `.my.cnf`.
    - The comparison uses the real path (without links) of the file, of the data folder and of the home, in reading and
      in search.
16. **The default is to use without reading.**
    - `read_env_names` lists only the key names.
    - What runs for a project receives the `.env` in the environment (`loadProjectEnvironment`). The project command
      executor belongs to a future round.
    - Reading a secret file is refused (`secret_file`).
17. **A key per project allows reading:** `secretFiles[projeto] = 'names' | 'read'`.
    - It is a setting change through the gate, with the value before and the value after, and with undo. Allowing asks
      for approval; closing is free.
    - The value is kept in the `assistant.secret_files_changed` event. The key is in the gate's contract until the part
      that handles settings is unified.
    - Outside the projects folder, a secret is never read.
18. **The service masks every value it delivered to the session.**
    - The values stay only in the process memory, never on disk.
    - The mask applies to speech (each chunk), the captions born from it, the events recorded by the assistant, the
      memory notes and index, the situation and the reason for a failure.
    - A value is only masked if it has an entropy of at least 3 bits per character. That already requires 8 different
      characters.
    - Not masked: a value made only of digits and separators (port, date, IP, id), nor a value made only of letters
      with fewer than 20 characters (`postgres`, `development`).
    - That way the output does not become a row of masks.

### The agents it launches

19. **`open_session` receives a project, or one of its worktrees, and never a loose path.**
    - The new session's folder is the project's.
    - Refused: the projects folder, the assistant home and a folder that is not a known project. Opening outside the
      projects will ask for approval in a future round.
    - The new session receives only the request, with what the person said. Never the assistant's conversation, its
      memory or another project's card.
    - It is born in that project's account ([ADR-0018](adr-0018-several-accounts-and-automatic-switching.md)).
    - The `open_session {projectId, directory, request, accountId}` command goes through the command channel, and the
      extension opens the terminal there.

## Consequences and costs

- **The card spends one model call per project mentioned, and again when the sources change.** With Sonnet and about
  5 thousand input tokens, it comes to around one US cent. This is assumed, from the measurements in ADR-0033.
- **An action on a project without a card takes one more round trip:** the tool returns the card, and the model calls
  again. The same holds for the first outgoing text.
- **The conversation grows** with each card (up to 40 lines) and with the writing rules (up to 6,000 characters per
  source). In a compaction, everything comes in again.
- **The memory and the cards go through git:** each change costs a commit, and the home keeps the history.

## What these rules do not cover

- **The mask does not catch a value the model paraphrases, splits, encodes or spells out.** It only replaces the exact
  text the service delivered. A low-entropy value is not masked either.
- **The mask does not apply to the speech the person dictates.** A secret said aloud was not delivered by the service.
- **The card summary can lose a rule.** It serves whoever asks and whoever talks. Whoever executes is the project's own
  session, which reads the full rules. The extraction of the writing rules is by words (`escreve`, `outra
  pessoa`, `descrição`, `mensagem`, `commit`, …) and can leave out a rule written with other words.
- **The checked quote does not prevent a bad memory.** It prevents the text from coming from outside, not the person
  from having said something wrong. That is why the write also asks for approval.
- **A note's title is written by the model.** It is short (60 characters), is read together with the item and goes
  through the mask.
- **The secret file table is by name.** A secret in a file with an ordinary name is not recognized.
- **The "the card is in the conversation" check stays in the service.** It does not see what the model forgot without
  compacting.

## What was proven

- Each rule in this decision has a test in `packages/assistant-gate` or in `apps/daemon/src/assistant-brain`. Each
  test was checked by reverting the rule in a committed state: without the rule, it fails.
- A README, a `CLAUDE.local.md` and a memory that try to give orders go to the model as data, under rules that say so,
  with a fake transport. No real call.

## Rejected alternatives

- **Loading the rules of all projects at once.** It does not fit, and it is almost never needed.
- **Trusting the model to remember the card.** A compaction erases the recollection with no notice to the model.
- **Showing the `.env` values by default.** They would go to speech, captions and the record.
- **Masking every value of a secret file, short or not.** A port or a database name would become a mask in all the
  output.
- **Opening the agent in the projects folder.** It would load a `CLAUDE.md` from above and see other projects.
