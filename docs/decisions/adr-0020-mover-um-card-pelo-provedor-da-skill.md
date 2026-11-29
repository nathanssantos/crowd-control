# ADR-0020 — Moving a card goes through the skill's provider, with confirmation

- **Status:** accepted. On a ClickUp board, the skill still cannot move to any column
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

The board shows the board's real columns, and the person expects to drag a card. Moving a card writes to an outside
system that other people see. The project already has rules for this: states that only the delivery closes, fields
that must be filled in, the path each card type follows, the last state that belongs to the team. These rules live in
`projeto.json` and in the queue skill's providers.

What exists in each provider, read on 25/11/2026:

| Provider | Move to a column (`move_to`) | Claim a card (`claim`) | Read a card (`card`) |
|---|---|---|---|
| Jira | Yes, with a dry run (`dry_run`) | Yes | Yes |
| ClickUp | **No** | Yes, through the path in `tasks.claim.path` | Yes |
| Linear | No | No | No |

The skill's `move_card.py` derives the destination from the code (review open, merged, published). It does not serve
a destination the person chooses, and it covers only the recorded delivery.

## Decision

1. **The panel moves through the skill's provider,** by a Python bridge (`apps/daemon/bridge/board_card.py`). The
   bridge loads the configuration and the provider of the installed skill and calls its functions. The panel does not
   talk to the board's API.
2. **Two ways to move, in this order:** `move_to`, when the provider has it. Otherwise `claim`, and then the only
   destination offered is the end of `tasks.claim.path`, and only from one of its steps. With neither, the board only
   shows, and says why.
3. **A column the rule closes is not offered:** those in `tasks.final_statuses`, and those that come after
   `tasks.terminal_status_for_us`. The bridge checks again at move time: the screen is not the only lock.
4. **What only the card knows, the script answers.** An empty required field, a transition that does not exist, a
   card that does not go back: before the confirmation, the panel runs the provider's dry run, and shows the reason in
   the provider's words.
5. **Every change asks for confirmation.** The dialog names the card, where it leaves from and where it goes, and that
   the change is written right away. Dragging only opens the dialog. When the way is `claim`, it also says the card
   goes under the person's name.
6. **What the person confirmed does not change under them.** A collection that ends with the dialog open does not
   change the origin. At move time, the bridge rereads the card: if it is no longer where the person saw it, the panel
   refuses and shows where it is.
7. **After moving, what the board says is what counts.** The bridge rereads the card, and that state is what shows. A
   multi-step path that stops halfway shows as stopped, with the steps taken.
8. **Every change is recorded** in the `board.card_moved` event: the card, from where, to where, where it ended up.
9. **The secret does not leave the bridge.** It reads the key through the skill and erases the value from every
   response, including error messages.

## Consequences

- A project with Jira moves to any open column today.
- A project with ClickUp only claims cards, until the skill gets `move_to` and `status_of` in the provider, with the
  same contract as Jira. When it does, the panel starts offering the other columns without a code change.
- The bridge depends on provider names: `move_to`, `claim`, `card`, `status_of` and `resolve_status`. A name that
  disappears removes the function from the screen, with the reason. It never turns into a wrong write.
- In a project without the columns in the collection, those in `tasks.statuses` apply, and then the states the cards
  are in.

## Rejected alternatives

- **Calling the board's API directly.** It duplicates each provider's rule, which ADR-0005 forbids.
- **Asking an agent to move.** It spends tokens and takes time, for an action the provider already does in a second.
- **Moving on drop, and offering undo.** Undo writes again to a system that other people already saw change.
