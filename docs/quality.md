# Quality

Every rule here has a command that fails. Nothing depends on someone remembering. The bar comes from a larger team project (strict
typed lint, module boundaries, a static analysis whose accepted findings only shrink, no flaky or skipped tests),
adapted to the three languages of this repository and to tools that are free, need no account and run on this machine.
The analysers, what each one finds, how a finding is accepted and the tools left out are in
[`static-analysis.md`](static-analysis.md).

## The whole gate

```
pnpm gate
```

The name is not `ci` on purpose. `pnpm ci` is a pnpm command: it deletes and reinstalls the dependencies, exits with
success and checks nothing.

It runs in this order and stops at the first red step. The fast structural checks come first.

| Step | Command | What fails it |
| --- | --- | --- |
| Formatting | `pnpm format:check` | A file outside the Prettier style |
| Assistant memory | `pnpm sim:check` | A watched harness file changed without a record (`docs/assistant/sim.md`) |
| Boundaries | `pnpm depcruise` | An import that crosses a package boundary, a cycle, an orphan or unresolvable module |
| Lint | `pnpm lint` | A lint finding not in `eslint-suppressions.json` |
| Types | `pnpm typecheck` | Strict TypeScript, with index access checked |
| Types of the proofs | `pnpm typecheck:e2e` | The types of `e2e`, `e2e-vscode` and the Playwright configuration |
| Static analysis | `pnpm quality` | knip, jscpd, ShellCheck; the licences of the production dependencies, read by `pnpm licenses` from the real install; the Swift compiler, swift-format and SwiftLint; the Python comment check, Ruff, vulture and mypy |
| Tests | `pnpm test:coverage` | A red test, or a package below its coverage threshold |
| Build | `pnpm build` | The screens or the extension do not compile |

The gate runs once, on the final state, before a review opens. During the work only the test of what changed runs.
`pnpm depcruise` takes two seconds: run it before reporting any change.

The heavy checks (dependency advisories, licences, secrets in the history, unused Swift code, Swift data races) run
apart, when a batch closes: `pnpm static-analysis`. The licence check runs in both, because it takes about a second.

The tests of `packages/quality` read a recorded `pnpm licenses list --prod --json`
(`packages/quality/fixtures/pnpm-licenses-prod.json`), never the real one. Spawning pnpm over the whole install inside
the parallel coverage run took more than the 5 s test limit on a loaded machine. `pnpm --filter @crowd-control/quality
record:licence-listing` records it again, without the install paths.

## What the lint enforces

- **Strict typed typescript-eslint** (`strictTypeChecked` and `stylisticTypeChecked`): no `any`, no floating promise,
  no condition the type already decides, no conversion that hides an error.
- **Bug patterns** (eslint-plugin-sonarjs) and **accessibility** of what renders (eslint-plugin-jsx-a11y, on the
  screens and `packages/ui`).
- **Size limits** on code that is not a test: at most 2 parameters (three or more become an options object), nesting
  at most 3 deep, complexity at most 14, at most 50 lines per function.
- **No comments.** A rule of this repository (`tools/eslint/no-comments.js`) refuses every comment. Only these pass:
  a lint suppression with its reason, `@ts-expect-error` with a reason, `MOCK:`, `TODO(TICKET-1)` and the numeric
  result of a calculation (`60 * 15 // 15 min`). The same rule holds in Swift (SwiftLint) and Python
  (`voice/scripts/no_comments.py`).
- **No skipped or focused test.**
- **The assistant's default name only in the defaults.** A test in `packages/assistant-runtime` fails if the name
  shows up in code, in a file name, in the extension manifest or in the proofs, outside the default settings and the
  default persona.
- **React hooks** and exports compatible with fast refresh.
- **Regular expressions** without dead groups and without explosive backtracking.
- **Forbidden imports:** the Agent SDK outside `packages/account-probe` and `packages/assistant-brain`, and the
  component libraries outside `packages/ui`.

## Boundaries between packages

`pnpm depcruise` checks, from the real import graph:

| Rule | Why |
|---|---|
| Only `account-probe` and `assistant-brain` import the Agent SDK | ADR-0029 and ADR-0033 |
| `assistant-gate` depends only on `protocol` and Zod | The authorization rules are pure (ADR-0034) |
| `assistant-runtime` depends only on `protocol` | The conversation is pure: the voice and the brain come in through the ports |
| `protocol` depends only on Zod | The contract does not carry the environment of either side |
| `core` depends only on `protocol` | The domain is pure, and runs the same in the screens, the extension and the service |
| A package never imports an application | An application assembles packages, not the other way around |
| An application never imports another | The screens, the extension and the service only meet in the contract |
| The screens never reach `account-probe` | The screen talks to the service, not to Claude Code |
| Component library only in `ui` | ADR-0006 |
| No cycle | A cycle hides who owns the rule |
| No orphan module, no import that resolves to nothing, no package listed twice, no deprecated package, no import outside `package.json` | dependency-cruiser's recommended set, as errors (the `vscode` module is the one import that resolves only inside VS Code) |

## Tests

- **Every package has a coverage threshold** in its `vitest.config.ts`, over every source file. The thresholds and the
  few files left out, each named with the proof that runs it, are in [`static-analysis.md`](static-analysis.md).
- **Core and contract:** every projection and every priority rule has a test. The test name states the rule.
- **Account reading:** the conversion of what the Agent SDK answers is a pure function, tested with answers in the real
  format.
- **Service:** the workspace manager runs against a simulated account reading. The routes run with real requests,
  including the ones with access denied.
- **Screens:** behavior, not CSS class. The unit test uses a simulated client. No automatic test spends tokens.
- **Extension:** the rules with a decision are pure TypeScript, tested without VS Code.
- **A flaky test does not stay.** Fix the cause. No retries, no longer timeouts, no skipping, no fixed wait instead of
  waiting for a state.

## The screens end to end

```
pnpm e2e
```

It builds the screens in the proof mode (`build:proofs`, into `.local/web-proofs`, the only build with the signs
gallery) and starts the simulated service (`CROWD_CONTROL_ENGINE=scripted`) on them, in a data folder of its own, in
`.local/`. Playwright opens each screen in Chromium, at desktop and phone widths, with the accessibility sweep. It
stays outside `pnpm gate`. Two runs at the same time, in different worktrees, need their own name and port:
`CROWD_CONTROL_E2E_NAME` and `CROWD_CONTROL_E2E_PORT`.

## The assistant's voice

```
pnpm voice:setup
pnpm voice:test
```

The `voice/` folder is a Python project, with `uv`. `voice:setup` creates the environment and downloads the models to
`.local/`, showing the size of each one before downloading. `voice:test` runs `pytest` from `voice/` with branch coverage, including the
voice process the end-to-end test starts as a child, and fails below 85%: the pure functions and the components over
small files, with the real models. It also proves the voice process end to end, with the helper in test
mode; without the helper binary, it compiles it (`swift build`). Both stay outside `pnpm gate`, because they need
about 3 GB of models. Another checkout points to the same models with `ASSISTANT_VOICE_MODELS` and
`ASSISTANT_VOICE_UV_CACHE`. Run `voice:test` before opening a review that touches `voice/`. The measurements are in
`docs/assistant/voice-measurements.md`.

## Proof in a real VS Code

```
pnpm e2e:vscode
```

It opens the VS Code installed by Playwright, with the extension, the simulated service and sessions simulated through
hooks. It needs a desktop, so it stays outside `pnpm gate`. It runs before opening a review that touches
`apps/extension` or `e2e-vscode`. It takes about 30 s on this machine, with the twenty-two proofs. How it works:
`docs/extension.md`.

## The native helper

```
pnpm helper:build
pnpm helper:test
pnpm helper:client:test
```

The assistant's helper is Swift, in `native/helper/`. Its static checks run in the gate (`pnpm quality:swift`); its
tests stay outside, because they start the helper. `helper:test` holds the helper at 80% of lines and functions.
It uses Swift Testing (the command line tools do not ship XCTest), and runs the unit tests
and every command through the real sockets, with a WAV in place of the microphone and the output rendered off the
device. No test records the microphone, plays on the speakers or opens a permission dialog. The suites run one at a
time (`--no-parallel`): the spectrum and level tests count the frames the helper emits per second of sound, and a
suite starting helpers beside them took frames away. It takes about 45 s on this machine.

The TypeScript client, `packages/assistant-helper-client`, has two parts:

- **In the gate:** the unit tests of the line framing, the playback header, the schemas, the client over a fake
  helper and the launcher, with the coverage threshold of the other packages over every file.
- **Outside the gate, in `helper:client:test`:** the client against the real helper, in test mode, and a start of the
  app through LaunchServices. This command builds the app first, because it needs Swift. It takes about 1 min with the
  build, or 10 s with the app already built.

**The voice end to end.** `packages/assistant-voice-pipeline` connects the helper and the voice process to the
assistant's port. The unit tests, with the helper and the voice process simulated, stay in the gate, with the same
coverage threshold; the files that start real processes are proved by the integration suite. The rest runs
separately:

```
ASSISTANT_VOICE_MODELS=<pasta dos modelos> pnpm assistant:pipeline:test
```

- It starts the helper in test mode and the real voice process, with the models from the given folder.
- The person's speech is a WAV made with the macOS voice (`say`). Nothing uses the microphone or the speakers.
- It needs the voice process environment in `.local/voice-venv` (`voice/scripts/uv.sh sync`).
- It takes about 3 min on this machine, with the measurements of the whole path (`PIPELINE_MEASURE_RUNS`, 5 by
  default).

**The live session.** `pnpm assistant:live` is neither a test nor a gate: it is an attended session with the real
product, minus the model. It starts the service in `native` mode, on a port and in a folder of its own (never 4317,
never `~/.crowd-control`), with the voice pipeline, the service's face in the native window and a brain that only
repeats what it understood. With `--brain real`, the service uses the Claude Code of the account in use, with the
assistant home inside the session folder. It asks for nothing typed, stops on its own at the end and writes a log to
`.local/assistant-live/`. What it says goes out through `POST /api/assistant/announce`, in the assistant's voice.
Ctrl+C stops the service and everything under it. The options are in `pnpm assistant:live --help`; its pure parts
(options, log, service environment, service events, permission, echo brain) have unit tests in the gate.

**The real devices.** `pnpm helper:devices:test` starts the helper as a child process and uses the real microphone and
speakers, with low, short test sounds, without recording audio. It does not ask for permission: it only runs if the
process already has the microphone allowed (inherited from the app that opened the terminal). Each proof measures the
level of what arrived and fails below -90 dBFS. It proves the capture starting during speech and speech starting during
the capture, with and without voice mode, how much the speech itself rises in the microphone, voice mode switched
during both, the release of the microphone checked by a second process, and 20 cycles of turning on and off. It stays
outside the gate and takes about 1 min 30 s. The helper's test mode has no real audio engine, and that is why the
round 5 failure got past the other tests.

**One format, two sides.** `native/helper/protocol/messages.json` has an example of each message. The two sides check
themselves against it:

- the Swift tests compare what the real helper sends with the shape of the example, field by field, in both
  directions;
- the TypeScript tests read each example with the schemas, which refuse an extra field.

A new field on only one side makes one of the two fail. Run both before opening a review that touches `native/helper`
or the client.

## Suites that need a build and a quiet machine

These suites start real processes and measure time, so they need what they start to be built, and they fail under the
load of other suites. Whoever integrates runs them one at a time, with nothing else heavy running:

| Suite | Needs first |
| --- | --- |
| `pnpm e2e` | the proof build of the screens (it builds it itself) |
| `pnpm e2e:vscode` | the screens and the extension built (it builds them itself) |
| `pnpm assistant:pipeline:test` | the screens built (`pnpm --filter @crowd-control/web build`), the helper (it builds it) and the voice environment (`voice/scripts/uv.sh sync`) |
| `pnpm helper:client:test` | the helper app (it builds it) |
| `pnpm voice:test` | the voice environment and the models (`pnpm voice:setup`) |
| `pnpm helper:test` | nothing; it builds the helper |

## Continuous integration

`.github/workflows/ci.yml` runs on every review opened against `main`, and by manual trigger, in two jobs:

- **typescript-and-python** (Linux): formatting, the SIM check, boundaries, lint, types, knip and jscpd, the Python
  checks, the tests with coverage, the build, `pnpm audit` and the licence check.
- **swift-helper** (macOS, the only place the Swift toolchain runs): ShellCheck, the Swift compiler with warnings as
  errors, swift-format, SwiftLint and `pnpm helper:test`.

The pinned tools of the heavy script are macOS binaries, so `pnpm static-analysis` runs on the integrator's machine,
not in CI. What counts day to day is the gate on the machine of whoever delivers.
