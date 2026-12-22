# Static analysis

What the gate enforces beyond formatting, types, boundaries and tests, and how a finding is accepted. Every check is
free for a private repository, needs no account, key or token, and runs on the developer's machine. Where a tool sends
anything out, the table says what.

The bar comes from a larger team project: strict typed lint, an analyser whose accepted findings only shrink, any known-vulnerable
dependency blocks, an analysis that does not finish blocks, no flaky or skipped tests.

## Two levels

| Level | Command | When | Measured time on this machine |
| --- | --- | --- | --- |
| Fast checks, inside `pnpm gate` | `pnpm quality` (`quality:static`, `quality:swift`, `quality:python`) | Every change, with the gate | about 15 s with a warm Swift build |
| Heavy checks | `pnpm static-analysis` (`bash tools/static-analysis/run.sh gate`) | When a batch closes, by whoever integrates | about 2 min, of which 1 min is the first download of the advisory databases |

`pnpm static-analysis:baseline` runs the heavy checks and shrinks their baselines when nothing new was found.

## Fast checks

| Check | Tool and licence | What fails it | What leaves the machine |
| --- | --- | --- | --- |
| TypeScript lint | ESLint with typescript-eslint (`strictTypeChecked`, `stylisticTypeChecked`), eslint-plugin-regexp, react-hooks, react-refresh, the Vitest plugin and the repository's no-comments rule | A finding not in `eslint-suppressions.json` | Nothing |
| Bug patterns | eslint-plugin-sonarjs 4 (LGPL-3.0-only, a development tool used internally) | The same | Nothing |
| Size limits on code that is not a test | ESLint core: at most 2 parameters (three or more become an options object), nesting at most 3 deep, complexity at most 14, at most 50 lines per function. They mirror that project's detekt limits | The same | Nothing |
| Accessibility of what renders | eslint-plugin-jsx-a11y 6 (MIT), recommended rules, on `apps/web` and `packages/ui` | The same | Nothing |
| Unused files, exports and dependencies | knip (ISC) | A finding not in the `typescript-unused` baseline | Nothing |
| Duplicated code | jscpd (MIT): 10 lines and 100 tokens, tests included, data files left out | A clone not in the `typescript-duplication` baseline | Nothing |
| Shell scripts | ShellCheck 0.11 (GPL-3.0, run as a tool), every tracked `*.sh` and `bin/crowd-control` | Any finding | Nothing |
| Swift compiler | `swift build` of sources and tests with `-warnings-as-errors` | Any warning | Nothing |
| Swift format | `swift format lint --strict` (Apache-2.0, ships with the toolchain), `native/helper/.swift-format` | Any difference | Nothing |
| Swift lint | SwiftLint 0.65.1 (MIT), `native/helper/.swiftlint.yml` | A finding not in the `swift-lint` baseline | Nothing |
| Python (`voice/` and the daemon's `apps/daemon/bridge/`) | the no-comments checker (`voice/scripts/no_comments.py`), Ruff 0.17 format and lint (MIT), vulture 2.16 at 80% confidence (MIT), mypy 2.4 (MIT): strict on sources and scripts, checked bodies in tests. The daemon's bridge scripts (`apps/daemon/bridge`) get the comment check, Ruff with the voice config and strict mypy | Any comment, any format difference, any unused code vulture is sure of, a finding not in the `python-ruff` or `python-mypy` baseline | Nothing |

The pinned tools that are not npm packages (SwiftLint, ShellCheck, gitleaks, Periphery, osv-scanner) are downloaded
once from their GitHub releases into `.local/tools/`, checked against the SHA-256 in
`tools/static-analysis/pinned-tools.sh`.

## Heavy checks

| Check | Tool and licence | What fails it | What leaves the machine |
| --- | --- | --- | --- |
| npm dependencies | `pnpm audit`, all dependencies | Any known vulnerability, always | Package names and versions, to the npm advisory database |
| Lockfile vulnerabilities | osv-scanner 2.7 (Apache-2.0) on `pnpm-lock.yaml` and `voice/uv.lock`, in its offline mode | Any known vulnerability, always | Nothing: the advisory databases of npm and PyPI are downloaded first (about 250 MB into `.local/osv-databases`, coming in only), and the scan runs with `--offline` |
| Python dependencies | pip-audit 2.10 (Apache-2.0) on `voice/uv.lock` | Any known vulnerability, always | Package names and versions, to the PyPI advisory service |
| Licences | `pnpm licenses list --prod` against `packages/quality/policy/licences.json` | A licence off the list, or an exception that matches nothing | Nothing |
| Secrets in the history | gitleaks 8.30 (MIT), every commit. Its maintainer calls it feature complete and works on a successor; it stays pinned | A secret not in `tools/static-analysis/gitleaks-baseline.json` | Nothing |
| Unused Swift code | Periphery 3.8.0 (MIT), the last open-source release: the open-source line is archived and gets no updates | An unused declaration not in `tools/static-analysis/periphery-baseline.json` | Nothing |
| Swift data races | a full build with `-strict-concurrency=complete` | More warnings than the `swift-strict-concurrency-warnings` ratchet | Nothing |

## How a finding is accepted

The goal is zero findings. What was already there when a rule arrived is accepted in a list that **only shrinks**.

| Kind | File | Rule |
| --- | --- | --- |
| ESLint suppressions, counted per file and rule | `eslint-suppressions.json` | ESLint fails on a new finding, and on a suppression that no longer matches anything. `pnpm exec eslint . --prune-suppressions` shrinks it |
| Keyed baselines | `packages/quality/policy/baselines/*.json` | The key is rule, file and message, without the line, and with each standalone number replaced by `#`, so a long function that grows stays the same finding. A second copy in the same file is new. A fixed finding that is still listed fails until the list is shrunk (`node packages/quality/src/main.ts baseline-shrink …`). Every rule needs a written reason, and a reason left without findings fails |
| Count ratchets | `packages/quality/policy/ratchets.json` | The count fails when it grows and when it drops, until the lower count is recorded with `pnpm quality:record` |
| Native baselines | `tools/static-analysis/gitleaks-baseline.json`, `periphery-baseline.json` | The tool reports only what is not in its baseline; `pnpm static-analysis:baseline` shrinks them |

Accepting a new finding is a decision, not a shortcut: `baseline-accept` writes it, and the review description says why.
A rule judged wrong for this code is turned off in its tool's configuration with the reason, never silenced line by
line. A suppression in the code is allowed only with its reason on the same line.

### What is accepted today, and why

Every list was paid down to zero on 2026-11-29, except these, each with its reason:

- **ESLint: no suppressions left in `eslint-suppressions.json`.** Eleven lines carry a suppression with its reason
  beside it: six commands that run the person's own `git`, `claude`, `node` or `pnpm` from their `PATH`, two Fastify
  callbacks whose three arguments Fastify defines, one test that runs the panel's own script with fakes, one test of a
  source that rejects with something that is not an `Error`, and one end-to-end wait where holding longer than a tap
  is the behaviour under test.
- **Ruff: six lines** carry a `noqa` with its reason: the developer's own `git` and Swift toolchain from the `PATH`,
  two `urlopen` calls (a fixed https model source and the local whisper server on the loopback address), a seeded
  random generator in a benchmark, and the bridge's catch-all around the skill's ledger parser.
- **knip, jscpd, SwiftLint, Ruff, mypy: zero.**
- **Strict concurrency (100 warnings):** the helper still builds in the Swift 5 language mode; moving to Swift 6 needs
  the audio and window threading redesigned.
- **gitleaks (11):** deliberate fake secrets in the tests of secret masking.
- **Periphery (1):** `lockDescriptor`, held only to keep the helper's lock file open.

## Rules turned off, and why

| Tool | Rule | Reason |
| --- | --- | --- |
| sonarjs | `null-dereference`, `argument-type`, `function-return-type`, `different-types-comparison`, `no-alphabetical-sort` | JavaScript checks that ignore the TypeScript types; the strict typed rules decide them (`require-array-sort-compare` is the typed form of the sort rule). Every sample read was a false positive |
| sonarjs | `no-unused-vars` | `@typescript-eslint/no-unused-vars` owns unused names and keeps the underscore convention |
| sonarjs | `redundant-type-aliases` | An alias such as `SyncCursor = string` carries the meaning in its name |
| sonarjs | `prefer-read-only-props` | React never hands a component writable props |
| sonarjs, in tests | `publicly-writable-directories`, `no-clear-text-protocols`, `no-hardcoded-ip`, `no-os-command-from-path` | Tests use temporary folders, the loopback service over http, and `node` and `git` from the `PATH` |
| knip | `swift`, `say`, `afplay` as binaries; `jscpd` as a dependency | The binaries come with macOS and the Swift toolchain; jscpd runs from `tools/static-analysis/typescript.sh` |
| SwiftLint | `trailing_comma`, `opening_brace`, `closure_parameter_position`, `multiple_closures_with_trailing_closure` | swift-format owns the layout, and the two tools disagree |
| SwiftLint | short names `x`, `y`, `dx`, `dy`, `id`, `ok` | Well-known names |
| SwiftLint | long lines inside multi-line strings | They are text the helper prints or the page it shows |
| ShellCheck | `SC1091` | The scripts source files whose paths are computed at run time |
| Ruff | `S603` | Every subprocess call passes a list, never a shell |
| Ruff | `PLC0415` | The heavy model libraries are imported where they are first used, so the voice process starts fast |
| Ruff | `RUF001` | The speech and screen text use Portuguese typography |
| Ruff, in tests | `S101`, `S108`, `S607`, `PLR2004` | Assertions, temporary paths, tools from the `PATH` and literal values are what tests are made of |
| Ruff, in `process/` | `BLE001` | Each broad catch is the fault barrier of a thread or a protocol request, and turns the exception into an error event |
| Ruff, in `english_g2p.py` | `S105` | `token` there is a word of the text, not a credential |

## Coverage

Every TypeScript package has thresholds in its `vitest.config.ts`, held by `pnpm test:coverage`. They count every
source file except tests and test helpers. Packages at 95% lines and functions and 90% branches: protocol, core,
account-probe, connector-kit, connector-skills-bridge, harness-memory, quality, assistant-brain, assistant-gate,
assistant-runtime, assistant-helper-client, assistant-voice-pipeline, extension. The others hold the level measured on 2026-11-29 and only go
up: daemon (lines 94, branches 87, functions 90), web (90, 82, 90), ui (95, 83, 93).

Files left out of a package's coverage are named one by one, with the proof that runs them:

- `apps/extension/src/vscode/*.ts`, each file listed: they need the VS Code API. Proved by `pnpm e2e:vscode`.
- `packages/assistant-voice-pipeline/src/factory.ts` and `voiceProcess.ts`: they start the real helper and the real
  voice process. Proved by `pnpm assistant:pipeline:test` (21 tests).
- `packages/assistant-voice-pipeline/src/live/main.ts`, `live/service.ts` and `live/session.ts`: the attended live
  session, which starts the service, the helper and the voice process. Proved by `shutdown.integration.test.ts` in
  the same suite and by `pnpm assistant:live`.
- Test helpers (`src/testing/`, `testing-fakes.ts`, `integration-rig.ts`) are test code, not product.

`helper:test` holds the Swift helper at 80% of lines and functions. `voice:test` runs from `voice/` with branch
coverage, including the voice process the end-to-end test starts as a child, and holds 85%. The benchmark scripts
(`voice/src/assistant_voice/measurement/bench_*.py`) are left out: each one is run by hand against the real models, and
its result is recorded in `docs/assistant/voice-measurements.md`. With them counted, every new benchmark lowered the
total without any product code changing (the lone-phrase benchmark took it from 67% to 63%). `setup.py` stays counted,
at 53%.

## Tools evaluated and left out

| Tool | Result on this code (2026-11-29) | Why it is out |
| --- | --- | --- |
| Qodana Community for Python 2026.2 and 2026.3 (free, Docker, 3.6 GB) | 2026.2: 106 findings in 30 s: 41 on dataclasses, 41 valid annotations it cannot resolve, the rest repeats of Ruff or false positives; 1 real (a possibly unbound variable in a benchmark, now fixed) | It finds almost nothing Ruff and mypy miss, and it does not run without calling `qodana.cloud`: with `--network none`, both 2026.2 and 2026.3 stop after three calls to `/api/versions`, 2026.3 even with `airGapped: true` in `qodana.yaml` (its command line does not accept `--air-gapped`) |
| Qodana for JavaScript | Not run | Needs a paid licence and a Qodana Cloud token, even locally. No Qodana linter covers Swift |
| Semgrep CE 1.187 with the registry rules | 6 findings in 13 s: 4 repeat sonarjs and Ruff, 2 false positives | Adds nothing; the rules are fetched from semgrep.dev on every run under an internal-use licence |
| eslint-plugin-security 4.2 | 843 findings, almost all non-literal file paths and object keys | Noise for a local tool; its regex and timing rules repeat or misfire |
| eslint-plugin-promise 7.3 | 1076 findings, mostly against native promises | Style, and the rest overlaps `no-floating-promises` |

## Comparing with the team project, and the method

A configuration is compared by what it resolves to, not by the rules written in the file. That project's
dependency-cruiser configuration extends `dependency-cruiser/configs/recommended`, so it carries `no-circular`,
`no-orphans`, `no-deprecated-core`, `no-duplicate-dep-types`, `no-non-package-json`, `not-to-deprecated` and
`not-to-unresolvable`, though the file itself writes only architecture rules. Crowd Control now extends the same set
and raises every rule to an error. On this code they found nothing beyond what is accepted in the configuration with its
reason: configuration files are orphans by nature, a peer dependency that is also a development dependency is how
`packages/ui` tests against the React it asks for, and `vscode` resolves only inside VS Code.

