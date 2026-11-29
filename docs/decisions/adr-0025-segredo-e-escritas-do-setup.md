# ADR-0025 — A secret typed on the screen and the setup's writes

- **Status:** accepted
- **Date:** 25/11/2026

## Context

The setup skill asks for keys (source tokens, passwords of the local personas) and writes each one to the project's
environment file. In the terminal, the person pastes the value into an agent's question, and the value goes through
the conversation. On the screen, it can go straight to the file, without going through any model. The wizard also
writes the person's identity and changes the personal notes that contradict the team.

## Decision

1. **The field is masked and goes straight to the service.** The value leaves the screen in a single request. The
   field is cleared on send, before the response. Nothing stays in the page state, in browser storage or in the
   address.
2. **The service writes only to the file the skill names**, and only a key the project asks for
   (`local_env.required`). Name and file come from the skill's bridge (`apps/daemon/bridge/setup_project.py`), which
   uses `doctor.py`'s `env_keys`.
3. **Before writing, git must ignore the file.** The service checks the path and its real target with
   `git check-ignore`. A file outside the project folder, a link pointing outside it, a file already versioned or a
   folder without git: the service refuses and the screen says why, before the person types.
4. **The file gets permission 0600,** including when it already existed open to everyone. The key's line is replaced;
   the rest of the file stays as it was.
5. **The value is one line.** A line break or control character is refused, so nobody injects another key.
6. **The project's default does not go through the screen.** "Usar o padrão do ambiente local" ("Use the local
   environment default") sends only the name. The service asks the bridge for the value and writes it.
7. **The value never goes to the event record, log, response or error message.** The `setup.saved` event carries the
   key's name and the file. The refusal does not repeat the request body.
8. **The identity goes to `projeto.local.json`**, merged with what was already there, and with the same git check. The
   personal notes only change in the project's file, one line per click, and only if the line is still the same one
   that was read. The person's global file is only shown.
9. **A diagnosis that finds something missing is not an error.** `doctor.py` exits with code 1 when something is
   missing. The service reads the response anyway, as long as it exists.

## How it is proven

- A service test writes a key and looks for the value in the database (with the WAL), in every file of the data
  folder, in every API response, in the WebSocket frames, in the process output and in the console. It only shows up
  in the project's file. Putting the value in the event makes the test fail.
- The end-to-end test types the key on the screen and looks for the value in the project's files, in the service's
  data, in the service's log, in the HTML and in browser storage.

## Rejected alternatives

- **The system keychain for the project's keys.** The skills read the environment file. A second place would make the
  skill and the panel disagree. The keychain is kept for the panel's own connector tokens.
- **Sending the value to the setup skill's agent.** It is the terminal path, and the reason for this decision is to
  avoid it.
