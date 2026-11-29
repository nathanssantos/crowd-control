# ADR-0028 — Ready for the office: the project's policy applies in the engine, and guided mode only changes the screen

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**, except the adapter wizard
- **Date:** 25/11/2026

## Context

A team wants to say, in a repository file, what an agent never does in that project and which mode it starts in. The
panel already asked for permissions through the screen, and the default mode was a setting of the person. What
belongs to the project was missing, and so was the guarantee that nothing on the screen overrides it.

## Decision

1. **The policy lives in `.claude/crowd-control.json`,** in the `permissions` block, next to the actions. It is
   versioned with the code, and whoever reviews the repository sees who changed what.
2. **The deny rules go to the engine.** The service passes them to Claude Code in `disallowedTools`, in the format of
   its rules. Claude Code applies the denial in every mode, before asking. The panel does not try to recognize the
   rules on its own.
3. **What a rule blocked has no approval.** ADR-0013 applies: only what the classifier denies becomes an
   authorization request.
4. **The project's initial mode beats the panel's default** in new sessions, and changing the default does not touch
   that project's sessions. The person still changes a session's mode through the header.
5. **The file is read at every start of the agent.** There is no kept copy that could fall behind the repository.
6. **What is wrong in the file does not apply, and the screen says so.** No silent "best effort" on a security rule.

7. **Guided mode is a panel setting, of whoever uses it.** It changes the screen: common words instead of the
   technical conversation, forms for the common requests, big buttons to answer. It does not change what the agent can
   do, nor the project's policy.
8. **The forms come from the project's actions.** Each gap in the request becomes a field. The built text shows
   before sending, and only the click sends. There is no form without a declared action: the project decides what is
   common.

9. **The adapter wizard reads the skills' schema,** in `setup-project/projeto.schema.json`. The panel does not keep a
   copy of the `projeto.json` format: the skills know the format, and the schema moves with them. Without a schema,
   the panel does not write the file. The product owner confirmed on 25/11/2026: the schema lives in the skills
   repository.
10. **The service builds the file and the screen shows it whole before writing.** The write carries the version read
    and is refused if the file changed. The keys the schema does not describe stay as they are. Nothing goes to git
    without the person.
11. **Accessibility is measured by an automatic sweep in the end-to-end test,** in both themes, plus keyboard proofs.
    An exception to the sweep names the rule and the element, never the whole rule, and has a test that proves the
    reason (`docs/acessibilidade.md`).

## How it is proven

- **The denial in the real engine, proven on 25/11/2026,** with Agent SDK 0.3.332 in a scratch folder. With
  `disallowedTools: ['Bash(echo:*)']`, Claude Code refused the `echo` command in the `default`, `auto` and
  `bypassPermissions` modes. In all three, the answer was "Permission to use Bash with command … has been denied.",
  and the panel's permission function was never called.
- The rest is proven by the service tests, the simulated engine and the end-to-end test
  (`e2e/permission-policy.spec.ts`).

## Consequences

- A rule written in the repository protects every machine that runs the panel, without configuring anything on the
  machine.
- A session that already has the agent running keeps the rules from its start. The screen says the change applies
  from the next start.
- The rule format is Claude Code's. If it changes, it changes for the terminal too.
- Until the skills publish the schema, the adapter wizard does not show up for any real project. The panel's sample
  schema serves as a proposal.
- In guided mode the person does not see the command before approving, unless they open the details. The sentence
  says the kind of action and the file. Whoever needs the command uses full mode.

## Rejected alternatives

- **Checking the rules in the panel, in the permission function.** It does not cover auto mode, in which the
  classifier approves without asking, and it would reimplement Claude Code's rule recognition.
- **Writing the rules to the project's `.claude/settings.json`.** It touches a file that belongs to Claude Code and
  the team, and the rule would also apply outside the panel, without the team having asked.
- **Writing the `projeto.json` format inside the panel.** It would fall behind the skills at their first change, and
  the panel would start inventing fields.
- **Running the `setup-project` skill to write.** It talks to the person in the terminal and has no command that
  receives the values ready. The panel only builds and writes the JSON the schema describes, without reimplementing
  the diagnosis.
- **Treating the initial mode as a ceiling.** Refused by the product owner on 25/11/2026: the initial mode is only the
  start, and the person changes a session's mode through the header. A `maxMode` key may come later, if the team asks
  for a ceiling.
