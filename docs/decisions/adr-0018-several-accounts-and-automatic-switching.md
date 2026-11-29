# ADR-0018 — Several Claude accounts, with an order of preference and automatic switching

- **Status:** accepted. The proof with two real accounts is still missing
- **Date:** 25/11/2026

## Context

The person has more than one Claude account: the company's and a personal one, for example. They want to use one first
and move to the next on their own, without being asked, when the account in use gets close to the session limit or
reaches the weekly limit.

What the official sources say, read on 25/11/2026:

| Point | What is written | Where |
|---|---|---|
| More than one account on the same machine | Each account gets its own configuration folder (`CLAUDE_CONFIG_DIR`). Each folder has its own settings, its own history and its own login. On macOS, the Keychain entry is tied to the folder | Claude Code authentication page |
| Who may handle credentials | A tool cannot collect, store or broker credentials or session tokens. Login completes in Anthropic's own flow | Claude Code legal page |
| Limits | 5-hour session and weekly limit on the plans. The engine reports the state, the type of limit, the usage and the time it resets | Help center and SDK reference |
| Continuing after the limit | Two named paths: usage credits, turned on in the account, and a Console account with API credits | Help center |
| Switching accounts when a limit is reached | **Not addressed.** The closest clauses talk about evading bans, detection or protections, and about "burlar sistemas ou medidas de proteção" ("circumventing systems or protective measures") | Consumer terms and usage policy |
| Data | On the consumer plans (Pro, Max, Ultra), content may be used for training, unless the person turns it off. On the commercial plans (Team, Enterprise, API), it is not | Consumer terms and commercial terms |

## Decision

1. **An account is a Claude Code configuration folder.** The panel keeps the folder's path, never a credential. This
   keeps rule 1 of ADR-0007.
2. **Login belongs to the person, in the official flow.** When adding an account, the panel creates the folder and
   shows a command. The person runs the command in the terminal and logs into the account there. The panel then asks
   Claude Code itself who is logged in and shows the plan, the organization and the masked e-mail.
3. **The account's folder sees what belongs to the person, not the login.** The skills, the agents, the commands, the
   rules, the settings, the plugins and the conversations are links to the main folder. The login and `.claude.json`
   are each account's own.
4. **The order is the preference.** The first account on the list works while it has room. This machine's account,
   which is the login Claude Code already had, comes first until the person changes it.
5. **The switch is automatic and happens like this:**

   | Situation | What the panel does |
   |---|---|
   | 5-hour session close to the end: 90% usage, or the engine's warning | Finishes the turn. The next request goes to the next account |
   | Limit reached in the middle of a turn | Reopens the same conversation on the next account and tells it to continue |
   | Weekly limit | Only switches when it is reached, not when it is close |
   | The account started spending usage credits | Counts as a limit reached: the turn ends and the session leaves it |
   | The preferred account's window renewed | The next request goes back to it |
   | All accounts at the limit | The turn fails as the engine said, and the conversation shows the time the first one comes back |

6. **The conversation is the same.** The conversations live in a single folder, so the session is resumed on the other
   account with the whole history. The switch appears in the conversation, with the reason.
7. **Each account says which projects it may work on.** An account outside a project's list never runs that project,
   not even with the others at the limit.
8. **Automatic switching can be turned off,** and the 90% mark is configurable.
9. **A limit without a reset time holds the account for one hour,** not forever.
10. **The panel reads each account's usage,** from the same data Claude Code's `/usage` shows: the 5-hour session, the
    week and the per-model windows, each with the percentage used and the time it resets. The reading happens at
    startup, every 5 minutes and when the person checks an account. It does not spend a plan request. The sidebar
    footer shows the account in use and these levels.

## Consequences

- The panel still does not handle credentials. Removing an account deletes its folder and the login that was there.
- **The terms do not address switching accounts at the limit.** Using two accounts at the same time is documented.
  Switching between them to keep working is neither allowed nor forbidden in those words. The decision to turn this on
  belongs to whoever uses it. When in doubt, Anthropic's written answer applies, as in ADR-0007.
- **A project's code now also goes through the other account.** On a personal account the consumer terms apply: it is
  worth checking the account's training option and the company's rule. The list of projects per account is the
  control for this.
- When switching, the new account rereads the whole conversation. This spends more of its limit than an ordinary turn.
- The user-scope MCP servers live in `.claude.json`, which belongs to each account. They need to be added on the new
  account. The project's ones still apply.
- A Console account comes in the same way: the person logs in with it in the account's folder.

## What was proven and what is missing

| Point | Status |
|---|---|
| Asking Claude Code who is logged in, without spending a request | Proven on this machine's account: 0.15 s |
| A new account's folder sees the skills and does not inherit the login | Proven: Claude Code answered that nobody had logged in |
| Choosing the account, switching and switching back | Tests with the fake engine and with the simulated engine |
| Reading an account's usage | Proven on this machine's account: the windows came with percentage and reset time. The SDK call is marked as experimental, so the panel keeps working without it: switching is still guided by the engine's limit warnings |
| Resuming the conversation in another account folder, with two real accounts | **Missing.** The documentation does not address it. It is proven when the second account is connected: just put the other account first and send a request |
| The exact format of the end of a turn that hits the limit | **Missing.** It cannot be provoked on purpose. The panel is guided by the limit reading, and the continuation message serves both possible formats |

## Rejected alternatives

- **Keeping a token for each account in the panel.** Claude Code has a one-year token for scripts. Keeping it would
  make the panel a credential broker, which is what the legal page forbids.
- **Logging out of one account and into the other.** Only one account at a time, with an interactive step. It cannot be
  automated.
- **Only warning and letting the person switch.** It is what the terminal does today, and it is what the request wants
  to avoid.
- **Asking before each switch.** The person already answered when configuring the order and the projects of each
  account.
