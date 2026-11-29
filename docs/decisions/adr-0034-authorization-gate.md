# ADR-0034 — The assistant's authorization gate

- **Status:** accepted
- **Date:** 28/11/2026

## Context

The assistant plan (`docs/assistant-plan.md`, section 9) says what it does on its own, what it asks for and what it
never does. These rules hold for any name and any personality, and the personality is free text. So they cannot live
in the prompt: they live in code, between the brain ([ADR-0033](adr-0033-assistant-session.md)) and every tool.

## Decision

1. **A pure package.** `packages/assistant-gate` depends only on the contract and on Zod. It does not read files, does
   not open the network, does not know the SDK. dependency-cruiser checks this. The wire format is in
   `packages/protocol/src/assistant-gate.ts`.
2. **Four classes**, each tool with its own declaration:

   | Class | Tools |
   |---|---|
   | Free | Read situation, session, loop, pending items, setup, memory, Slack and Teams. Open app, list and bring window, bring terminal, notice, "preciso de você" ("I need you"). Pause and resume loop. Open and read page. Mute, stop speaking, enter and leave quiet mode, turn off the voice wake word |
   | With approval | Send on Slack and Teams, publish, merge, log hours, write memory, change and undo a setting, change a loop's mode, click, type and submit in the browser, delete with undo |
   | Screen only | Publish to an environment, delete without undo, agent permission request |
   | Never | Type into a password, code or payment field, or a card number into any field. With Teams sending off: type, click or submit on a Teams address |

   - A tool with no declaration is refused.
   - The class comes from the name and the parameters, and from the facts the tool layer gives (the page address, the
     field type). Never from what the brain says.
   - A request to an agent, or an answer to one of its questions, is free only when the relay check says "yes" and the
     utterance is from the current turn. The assistant's own voice and a click do not count as an utterance.
   - With Teams sending off, the send tool does not exist: it disappears from the list and is refused.
   - Leaving quiet mode is free: speaking again exposes nothing. What asks for approval is listening more (turning on
     the voice wake word) and what leaves the machine.
   - **Claude in Chrome is a data table** (`CLAUDE_IN_CHROME_TOOLS`): reading and navigating are free; clicking,
     typing, uploading a file, running a script on the page and anything that submits ask for approval; a typed
     password, code or card is "never", from the browser layer's facts. The `computer` tool decides by the `action`
     field, and an action outside the list asks for approval. A server tool that is not in the table is refused. The
     table has the 20 tools the server listed on 28/11/2026, and a test warns when a name changes.
   - **Connector tools come from the marks the server itself declares**, read by the brain when the session opens
     (`setConnectorTools`):
     - only an allowed connector has tools; the others have none;
     - `readOnly` is free; everything else asks for approval;
     - `destructive` asks for approval and the reading starts with "Ação destrutiva." ("Destructive action.");
     - a tool with no name or no marks is refused;
     - a per-connector table (`CONNECTOR_OVERRIDES`) beats the marks and can change a tool's class, for example to
       "screen only". Today it is empty;
     - a mark that comes inside the call is never read;
     - the new list replaces the old one, as in an account switch.
   - **The person's own MCP servers follow the same rule of marks,** with a per-server table that beats the marks.
     - **Playwright:**
       - free: navigate and go back, snapshot, screenshot, console, network, find, wait, tabs, resize, hover, emulate
         media and close;
       - ask for approval: click, select option, upload file, press key, answer dialog, drag and drop, evaluate
         script, run code and install browser;
       - typing (`browser_type`) and filling (`browser_fill_form`) ask for approval. A typed password, code or card is
         "never", by the same rule as Chrome: the field type, which comes in the facts, and the card check on the text.
     - **figma:** reading the file is free; downloading images, which writes files, asks for approval.
     - A tool the table does not name and that came with no marks is refused.
3. **The control point in SDK 0.3.332 is the `PreToolUse` hook**, registered by the service, with `onFailure: 'block'`.
   - It fires on every tool call, built-in or MCP, including connectors, in the conversation and in subagents, before
     the permission rules. A denial from it beats any rule that allows.
   - `canUseTool` does not work as the single point: it is only called when the decision is "ask". An allow rule, the
     mode or `allowedTools` decide first and skip it. It stays as a second line, and denies everything.
   - The `PreSkillShellCommand` hook denies a skill's shell command.
4. **What escapes the hook:**
   - the text the model writes and speaks, which is not a tool call;
   - the shell command a skill runs when it loads, which does not go through `PreToolUse`. Covered by: `skills: []` and
     the `PreSkillShellCommand` hook;
   - the command hooks in the person's settings and the MCP servers that start with the session. Covered by:
     `settingSources: []` and `strictMcpConfig`;
   - what an allowed tool does inside: the gate sees the parameters, not the effect. That is why clicking in the
     browser asks for approval;
   - an MCP server's request for data (elicitation), which is not a tool call;
   - a hook that runs past its deadline (120 s) does not allow: the call is refused.
5. **The proposal.** Each call that asks for approval becomes an item, with the exact content frozen and a summary in
   Portuguese for the reading.
   - The item carries the SHA-256 of the name plus the canonical JSON of the content. Only a call with the same SHA-256
     runs.
   - Single use.
   - States: proposed, shown, read, decided (approved, denied, altered), executed, expired.
   - **Two presentation moments:** shown on screen (`markShown`) and read aloud (`markReadOut`).
   - **The lifetime counts from the end of the presentation:** two minutes after the moment the answer depends on. The
     click depends on "shown"; the voice, on the end of the reading. A ten-minute ceiling, counted from the proposal,
     always applies. That way a long reading of several items does not eat the two minutes. An item nobody presented
     expires at the ceiling. Both durations are code constants.
   - Only the gate marks an item as approved. No tool and no brain call does it.
6. **The person's answer** is a `UserUtterance`: id, text, capture time, source (`microphone` or `click`) and the mark
   for speech that overlaps the assistant's voice. The voice only counts after the end of the reading, without the
   mark, within the item's lifetime. The click names the item by id and counts as soon as the item was shown, without waiting for the reading. A "screen only" item accepts only a click. For an agent's permission request,
   the gate keeps no item: it offers an action, bringing the terminal to the front.
7. **The judge** is a port: it decides item by item, from the utterance. The gate checks the answer in code:
   - altered content is classified again. The stricter of the item's class and the new one applies. If the new one is
     "never", the answer counts as "não entendi" ("I did not understand"). That way a "delete with undo" does not
     become a "delete without undo" by voice;
   - reducing passes at once, through the lists each tool declares (recipients, memory entries), only when the class
     did not change;
   - any other change becomes a new item, which is read again;
   - "não entendi" executes nothing and asks again, and an item with no answer counts as "não entendi";
   - an answer for an item the judge did not receive is ignored;
   - an approved item only runs for a call that has, now, the same class as the item.
8. **Our own settings** are a fixed list of keys, in the contract. The change is a proposal with the value before and
   the value after. Listening less is free. Undoing creates a new proposal, with the previous value, also with
   approval. The gate's rules are not settings: a key outside the list is refused, and the table and the item's
   lifetime are constants.
9. **The record.** Proposal, reading, decision, execution, refusal, hand-off to the screen and expiry become
   `assistant.gate.*` events.
10. **In the service, the path is this:**
    - the held item becomes the `assistant.gate.proposed` event;
    - at the end of the turn, the brain appends to the speech the gate's own spoken sentence ("Espera sua autorização:
      …", "Waiting for your approval: …"), and not the model's paraphrase. The reading ends when the assistant's state
      leaves "speaking";
    - the face marks the item as shown (`POST /api/assistant/items/:id/shown`) and sends the click
      (`POST /api/assistant/items/:id/answer`);
    - the next microphone utterance, with an item read, goes to the judge. The turn takes the decision to the brain,
      and it calls again with the exact content. With the click, the service opens a turn just for that;
    - a call that arrives over HTTP, from a terminal, goes through the gate in the tool server itself.

11. **The voice never reads raw data.** Each declaration has two sentences: the summary, for the screen, and the spoken
    sentence (`spoken`, in the item). The spoken sentence has no JSON, coordinate, id or tab number. A sequence of four
    or more digits becomes "um número" ("a number"). Typed text is spoken, cut near 80 characters. The screen keeps the
    whole summary and content. A test checks every declaration with a content full of braces, brackets and numbers.
12. **Two modes, as in Claude Code (decided on 28/11/2026).** The `autonomy` setting is `manual` (default) or `auto`.
    The gate reads the setting on every call: the switch applies on the next call, without restarting. A value that is
    not `auto` counts as `manual`. The window's button writes the setting directly, because the click is the person's.
    The brain's `setting_change` to `auto` asks for the person's confirmation; to `manual` it is free. The mode shows in
    the assistant's status.
    - **Manual** is the previous behavior: every click in the browser and every checked action ask for the yes.
    - **Automatic** creates the fifth class, **checked**:

    | Tool | Manual | Automatic |
    |---|---|---|
    | Read, navigate, open app, bring window, pause loop, scroll, screenshot | Free | Free |
    | Chrome `computer`: click (left, right, double, triple), drag, hover | Approval | Free |
    | Click by ref on a known button (or submit) named send, buy, pay, delete or confirm | Approval | Checked |
    | Chrome `computer` `key` and Playwright `browser_press_key` with only navigation or control keys, or a shortcut with Ctrl, Cmd, Alt or Option | Approval | Free |
    | Chrome `tabs_close_mcp`; Playwright click, select option, drag, drop; the assistant's `browser_click` | Approval | Free |
    | Typing: Chrome `type`, `form_input` and `key` with a character; Playwright `browser_type`, `browser_fill_form`; the assistant's `browser_type` and `browser_submit` | Approval | Checked |
    | Upload file; script on the page (`javascript_tool`, `browser_evaluate`, `browser_run_code`, `browser_run_code_unsafe`); dialog; screen recording; install browser | Approval | Checked |
    | `slack_send`, `teams_send`, `publish`, `merge`, `log_hours`, `loop_set_mode` | Approval | Checked |
    | `memory_write`, `memory_correct` with the quote the person said | Approval | Checked |
    | `agent_request`, `agent_answer`, `open_session` | Free with a faithful relay; otherwise approval | Checked |
    | Read a file outside the projects | Approval | Checked |
    | Connector or person's-server tool marked only as write, without `destructive` | Approval | Checked |
    | Setting that makes it listen or reach more, change the model or the effort, undo a setting, `memory_remove`, `memory_undo`, delete with undo, tool marked `destructive`, `download_figma_images` | Approval | Approval |
    | **Sensitive typing:** password, code or payment field, card number in any field, known secret value, project secret through `{{secret:PROJETO:CHAVE}}` | Approval | Approval |
    | Publish to an environment, delete without undo, agent permission | Screen only | Screen only |
    | Typing with no known target; typing with Teams sending off on a tab with an unknown address | Refused with instruction | Refused with instruction |
    | A quote the person did not say; secret file; on Teams with sending off, typing, submitting or clicking a send button | Never | Never |

    - **Wake diagnostics are free (decided on 29/11/2026).** `wake_diagnose` (on or off) and `read_wake_heard` are free
      in both modes. They are not a setting that makes it listen more: they open no microphone and keep nothing on
      disk. For 5 minutes, they only show the text that wake listening already transcribes. The service route
      `/api/assistant/wake-diagnostics` follows the same rule, behind the token and the panel origin.
    - **Chrome's `browser_batch`** (`{actions:[{name,input}]}`) classifies each member by the rule it would have on its
      own. The strictest applies: never, screen only, approval, checked, free. A member with an unknown name, an empty
      batch or a batch inside another refuses the batch. The checker receives the whole batch.
    - **The checker** is a port of the gate, next to the judge and the relay (`Checker`). It receives the call (the
      tool, the exact content, the gate's summary and the call's facts) and what the person said in this conversation.
      It answers `allow` or `ask`. `allow` runs the call; `ask` holds it as today, in an item with approval. A failure,
      a missed deadline or an unreadable answer is `ask`. A checked item that is already approved runs without asking
      again.
    - **What the person said** is kept by the service: the microphone utterances that do not overlap the assistant's
      voice, and what they typed in the window. The checker receives only those from the last 10 minutes, with the time
      of each and the current time: an old request does not allow a new action. The gate does not see the runtime's
      conversation state, so the window is one of time. A service notice, a tool result and the brain's own text never
      count.
    - **What was already done goes along.** The checker receives the actions already allowed in the same 10 minutes
      (the tool, the gate's summary without the brain's text, and the time), checked or approved by the person. Its
      rule says: do not allow the repetition of an action already done for the same request, unless the person asked
      again.
    - **The `action_summary` is brain text.** It is removed from the content the checker sees, at any depth, and from
      the summary given to it. The item's digest stays over the whole content.
    - **The facts arrive through the same field.** The checker receives the page host and the target's role and name,
      when known, without the address path.
    - **The relay stayed separate.** In manual it works as before. In automatic, requests to an agent go to the
      checker, which sees the whole conversation and not only the turn. Merging the two would change the relay's rule
      ("nada acrescentado", "nothing added") and its contract.
    - **The decision is recorded** in the `assistant.gate.checked` event (decision and held item). The execution event
      goes out with the `checked` class. The face can show "feito porque você pediu" ("done because you asked").
13. **What is sensitive asks for the person's yes, in both modes (decided on 28/11/2026).** Typing into a password,
    code or payment field, a card number into any field, or a secret value the mask knows (`carriesSecretValue`,
    checked by the service) is approval, never the checker's.
    - The spoken sentence says what goes and into which field ("Digitar a senha no campo “Password”", "Type the
      password into the “Password” field"), never the value.
    - The item keeps the real content in memory, for the digest. What goes to the record, to the screen
      (`presentedItems`) and to the judge carries the value covered (`••••••`). The value enters the service mask before
      the record (`protect`, with at least 4 characters), and also disappears from speech and captions.
    - The approval notice to the brain does not repeat the content: it asks for the same call again.
    - An alteration spoken in the answer, for a sensitive item, counts as "não entendi".
14. **The browser facts come from the tools' own results.** A `PostToolUse` hook hands each result to a registry in the
    service (`createBrowserFacts`), per server and per tab. `factsOf` reads from there. Nothing comes from what the
    brain says. The SDK types `tool_response` as `unknown`; the registry reads the text from a string, a list of blocks
    or an object with `content`, and ignores the rest.
    - **Claude in Chrome:** `navigate` gives the address ("Navigated to …"); `tabs_context_mcp` gives each tab's
      address; `read_page` gives each ref with role, name and `type`; `find` gives role and name, without `type`;
      `browser_batch` arrives with each result after `[nome]`. `read_page` does not give the address.
    - **Playwright:** every result carries "- Page URL: …"; `browser_snapshot` gives each ref's role and name, never the
      field type; `browser_navigate` does not carry the refs (the snapshot goes to a file).
    - A navigation forgets the tab's refs. In Chrome, a click that is not on an editable field, an Enter key and an
      unknown action also forget the page, including the address: it may have changed. In Playwright, an address change
      in the result does this.
    - The target of `form_input` and of Playwright's typing is the ref. The target of `type` and of a key with a
      character in Chrome (and of `browser_press_key` in Playwright) is the field the last click by ref focused, with no
      click by coordinate, control key or navigation after it. In a batch, each member receives the facts the members
      before it leave.
    - **Sensitive field:** `type="password"`, or a name with one of these whole words, without accents and ignoring
      case: password, senha, code, codigo, otp, token, verification, verificacao, cvv, cvc, card, cartao. Left out were
      "pin" (short and ambiguous), "secret", CPF and bank account: the list is closed and each extra word locks common
      fields. "code" and "card" also catch "Código postal" and "Card title": the cost is asking for the yes for nothing.
    - **Exit button:** role `button` or `type="submit"`, with a name that has send, enviar, mandar, submit, buy,
      comprar, purchase, pay, pagar, checkout, delete, excluir, apagar, remove, remover, confirm, confirmar, publish,
      publicar, transfer or transferir.
    - **Typing with no known target is refused** (`blind_typing`), in both modes, with the instruction: read the page,
      click the field by ref, then type. Without this, a password typed after a click by coordinate would pass as
      ordinary typing. A search costs five calls (navigate, read, click by ref, type, Enter), instead of navigate,
      screenshot, click by coordinate, type and Enter.
    - With Teams sending off, typing on a tab with an unknown address is refused (`unknown_page`) with the instruction
      to call `tabs_context_mcp`. Clicking stays free in automatic.
    - **Limit:** a click by coordinate has no facts at all and stays free in automatic, even on a send button. A page
      that changes by itself, with no navigation, can leave old refs until the next read.
15. **Project secret without reading.** The brain writes `{{secret:PROJETO:CHAVE}}` in the text to type. The item says
    "Digitar o segredo CHAVE do projeto PROJETO no campo …" ("Type secret CHAVE of project PROJETO into field …") and
    asks for the person's yes. After the yes, in the `PreToolUse` hook (`updatedInput`, which SDK 0.3.332 accepts), the
    service swaps the marker for the value from the project's `.env`. The value goes to the tool, never to the brain or
    the record: the tool result goes back to the model with the value covered (`updatedToolOutput` in `PostToolUse`).
    An unknown project or key refuses the call. Whether the SDK writes the swapped input into the session transcript
    was not measured.

## Consequences

- A connector tool that arrives without the marks field stays refused until it enters the per-connector table. Gmail's
  create and update tools came with no mark at all: if the field comes absent, and not empty, they stay refused.
- The brain calls the real tool. When the item is approved, the service tells the brain, and it calls again with the
  same content. Only then does it run.
- Undoing an approved setting runs through the change-setting tool, with the value the gate shows.
- A setting alteration spoken in the answer does not change the value: it counts as "não entendi", and the brain
  proposes again.
- The gate does not recognize a code or a password from the text. It depends on the field's type or name, which the
  facts registry reads from the results.
- In automatic, a click by coordinate can submit a form that was already filled in. The checker only sees typing,
  declared submission and a click by ref on an exit button.

## What was proven

- One test per rule, all in `packages/assistant-gate`. Each test was checked by reverting the rule in a committed
  state: without the rule, it fails.
- The brain's hook denies what the gate does not allow, with the real gate (`packages/assistant-brain`).
- In the service: the microphone utterance reaches the judge, the assistant's own voice does not, the click approves
  only a shown item, and nothing that leaves the machine runs without the gate, neither through the session nor over
  HTTP (`apps/daemon`).

## Rejected alternatives

- **`canUseTool` as the single point.** The allow rules and the mode skip it.
- **The class stated by the brain.** Outside text can change what the brain says.
- **The judge deciding alone.** The judge is a model and can be wrong. The gate checks each answer in code.
- **The rules in the prompt.** The persona is free text, and any text can undo them.
- **The checker with the brain's explanation.** The `action_summary` is written by the same model that wants to act.
  Marking it as "untrusted" still lets the text reach the checker; removing it is simpler and loses nothing the person
  said.
