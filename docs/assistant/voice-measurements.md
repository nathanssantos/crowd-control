# Voice measurements — phase T0

Measured on 28/11/2026, on an Apple M3 Pro with 18 GB of memory, macOS 27.2. Every number has its date and its machine:
these. To measure again, run `voice/scripts/measure.sh <nome> <frase> [frase…]` and read the results in
`.local/assistant-work/results/`.

## Before reading: the voices are synthetic

All the test audio came from files, never from the microphone or the speakers:

- the macOS Brazilian Portuguese voices, recorded to file with `say -o … --data-format=LEI16@16000` (Eddy, Flo,
  Luciana, Reed, Rocko, Sandy, Shelley, Grandma and Grandpa);
- Kokoro itself (`pm_alex`, `pm_santa` and `pf_dora`), resampled to 16 kHz.

**A synthetic voice gives optimistic numbers on some things and pessimistic ones on others.** It is clean, with no noise
and no echo, which helps recognition. But the Portuguese voices read English words badly ("Slack" comes out "os like",
"Teams" comes out "tems"), and many errors below come from the voice, not from whisper. **The real measurement needs
recordings of the owner:** each wake phrase, the everyday commands and real audio without the phrase, to count false
triggers (plan, section 12).

## Downloads

Everything in `.local/assistant-models/`, in the worktree. Sources, sizes and checksums checked by `pnpm voice:setup`, which
writes `manifest.json` with the URL, the size, the SHA-256 and the time of each file.

| File | Source | Bytes | SHA-256 | Published checksum checked | Time |
|---|---|---|---|---|---|
| `ggml-large-v3-turbo.bin` | huggingface.co/ggerganov/whisper.cpp, revision `5359861c` | 1,624,555,275 | `1fc70f77…e8e2bc69` | Hugging Face SHA-256 and SHA-1 `4af2b29d…` from the whisper.cpp README | 212.3 s |
| `ggml-small.bin` | same | 487,601,967 | `1be3a9b2…ffea987b` | Hugging Face SHA-256 and SHA-1 `55356645…` from the README | 45.9 s |
| `kokoro-v1_0.pth` | huggingface.co/hexgrad/Kokoro-82M, revision `f3ff3571` | 327,212,226 | `496dba11…f18ad1e4` | Hugging Face SHA-256 | 32.6 s |
| `config.json` (Kokoro) | same | 2,351 | `5abb01e2…9b43c17f` | SHA-1 of the git blob | 0.2 s |
| `voices/pm_alex.pt` | same | 523,425 | `cf0ba8c5…b188a526` | Hugging Face SHA-256 | 1.7 s |
| `voices/pm_santa.pt` | same | 523,430 | `d4210316…d7198c29` | Hugging Face SHA-256 | 1.5 s |
| `voices/pf_dora.pt` | same | 523,425 | `07e4ff98…f51f5eb7` | Hugging Face SHA-256 | 1.4 s |
| `melspectrogram.onnx` | github.com/dscripka/openWakeWord, release v0.5.1 | 1,087,958 | `ba2b0e0f…65eb176f` | none published | 0.4 s |
| `embedding_model.onnx` | same | 1,326,578 | `70d16429…d3075c1f` | none published | 0.4 s |
| `hey_jarvis_v0.1.onnx` | same | 1,271,370 | `94a13cfe…2ee0d2cb` | none published | 0.4 s |
| `silero_vad.onnx` | github.com/snakers4/silero-vad, tag v6.3 | 2,204,103 | `f6f4407b…48e09b31` | SHA-1 of the git blob | 0.5 s |
| whisper.cpp | github.com/ggml-org/whisper.cpp, tag v1.9.6, commit `96ec4d98` checked | 115 MB with the build | — | the tag's commit | clone 2.7 s, build 32.4 s |
| Python packages | PyPI, locked in `voice/uv.lock` | about 287 MB of wheels (cmake: 52 MB) | — | `uv.lock` hashes | 28.6 s |

- The full checksums are in `voice/src/assistant_voice/models.py`: setup refuses a file that does not match.
- openWakeWord publishes no checksum for its models. The SHA-256 written down is the one from the first download.
- whisper.cpp compiled with Metal (`MTL : EMBED_LIBRARY = 1`), without Xcode: the Metal library is embedded and compiles
  on the first run (under 0.1 s per library, measured in the log).
- cmake came from PyPI, through `uv`. Nothing from Homebrew.

**Disk size:** models 2.4 GB (whisper 2.0 GB, Kokoro 326 MB, the rest 6 MB); whisper.cpp with the build 115 MB;
Python environment 1.3 GB (PyTorch alone takes 569 MB); `uv` cache 1.2 GB, which can be deleted. The downloaded wheels
add up to about 0.3 GB, as predicted. Installed, they take 1.3 GB.

## Transcription (whisper.cpp with Metal, through `whisper-server`)

| | large-v3-turbo | small |
|---|---|---|
| Load, first time after the download (cold disk) | 6.6 s (one measurement) | not measured |
| Load, file already in the system cache | 0.67 to 0.82 s | 0.30 to 0.35 s |
| First transcription after the load | 0.78 s | 0.22 s |
| 2.9 s utterance (median of 3) | 0.78 s | 0.22 s |
| 7.5 s utterance | 0.86 to 0.93 s | 0.33 s |
| 22.0 s utterance | 1.08 s | 0.60 s |
| Process peak memory (`peak memory footprint`) | 2.0 GB | 0.87 GB |

- The large has a fixed cost of about 0.7 s per request: whisper always processes a 30 s window. A short utterance
  costs almost the same as an 8 s one.

### Errors in 24 everyday commands, 4 voices (96 utterances)

Word error rate, with accents, case and punctuation ignored.

| | No glossary | With glossary |
|---|---|---|
| large-v3-turbo | 14.1% (50 of 96 sentences with some error) | **7.1%** (30 of 96) |
| small | 24.2% (62 of 96) | 15.1% (46 of 96) |

Per voice, with glossary: large Eddy 8.4%, Flo 11.7%, `pm_alex` 2.2%, `pm_santa` 6.2%; small Eddy 16.2%, Flo 32.4%,
`pm_alex` 5.6%, `pm_santa` 6.2%.

The glossary used ("A developer's conversation with the assistant. Terms used: …"): "Conversa de um desenvolvedor com o
assistente. Termos usados: web-port, crowd control, loja, revisão do pull request da loja, testes do web-port, merge,
deploy, loop, pull request, branch, build, commit, pipeline, card, Slack, Teams, VS Code, TARS."

- The glossary cuts the error in half in both models. "Loop" stops turning into "lobby" and "Lope", "web-port" stops
  turning into "UbiPort", "crowd control" stops turning into "Cloud Control".
- What is left is mostly the synthetic voice reading English: "Slack" → "os like", "Teams" → "TEMS", "para de
  falar" → "Flajifalak".

### Dictating requests to an agent (8 requests of 2 to 3 sentences, 4 voices, utterances of 6.2 to 8.9 s)

VS Code dictation did not transcribe Portuguese here, according to the helper track's measurement. Session dictation
tends to go through this path. Requests such as "Tem um memory leak no WebSocket do painel. Confere se o listener sai no
cleanup do useEffect. Me mostra o diff antes do commit."

| | No glossary | Project glossary | Project glossary + code terms |
|---|---|---|---|
| large-v3-turbo | 20.4% | 18.4% | **13.0%** |
| small | 35.9% | 29.9% | 24.6% |
| Time per request (median) | large 0.85 to 0.90 s; small 0.33 to 0.44 s | | |

- The code terms in the glossary (hook, reducer, typecheck, payload, useEffect, AbortController…) are worth more than
  the project glossary.
- The macOS voices read English terms as Portuguese words ("memory leak" comes out "memorilha"), and no model fixes
  that. With Kokoro, the large stays at 8.6% to 9.1%.
- The count scores "5" against "cinco" and "package. Json" as errors. The real rate for someone reading the text is a
  little lower.

## Speech (Kokoro on the CPU)

| | `pm_alex` | `pm_santa` |
|---|---|---|
| Model load (both voices together) | 3.8 s | |
| First speech after the load | 0.39 s | 0.35 s |
| One sentence (3.1 s of audio): first audio = whole audio | 0.34 s | 0.36 s |
| Two sentences (6.9 s of audio): first audio | 0.45 s | 0.45 s |
| Two sentences: whole audio | 0.77 s | 0.77 s |
| Process peak memory | 1.74 GB | |

- Kokoro generates speech about 9 times faster than real time, on the CPU alone. Metal (MPS) was not measured: the CPU
  is already enough.
- The 1.74 GB peak is the whole Python process (PyTorch, the model and the phonemizer).

**The samples, to choose the voice** (24 kHz, Kokoro's output):

- `.local/assistant-samples/pm_alex-one-sentence.wav`
- `.local/assistant-samples/pm_alex-two-sentences.wav`
- `.local/assistant-samples/pm_alex-persona.wav`
- `.local/assistant-samples/pm_santa-one-sentence.wav`
- `.local/assistant-samples/pm_santa-two-sentences.wav`
- `.local/assistant-samples/pm_santa-persona.wav`

The sentences: "O loop da loja está parado esperando por você."; "O build do web-port passou e o pull request está pronto
para o merge. Quer que eu avise o time no canal do deploy?"; "Honestidade em noventa por cento. Os testes falharam, e
não fui eu." The same ones, resampled to 16 kHz, are in `.local/assistant-samples/16khz/`.

### Playing at 16 kHz costs little

The helper plays 16 kHz PCM. Kokoro generates at 24 kHz. Resampling to 16 kHz:

- takes 0.6 to 1.1 ms for 3 to 7 s of speech;
- cuts the 8 to 12 kHz band, which holds **0.6% to 0.9% of the energy** of the voice. That is where the hiss of "s" and
  "x" lives. The difference sounds like a slightly more muffled voice, not like an error;
- the helper already plays at 48 kHz internally. Accepting 24 kHz on `playback.sock` would keep that band at no cost.
  The suggestion: the helper accepts the speech's rate (16 or 24 kHz). Until then, 16 kHz works.

### A question sounds like a statement (2026-12-01)

**The question mark reaches Kokoro, and the Portuguese voices do not use it.** Nothing on the way drops it: the brain's
sentence cutter, the spoken answer, `split_sentences` and `speakable_segments` keep it with its sentence, and the
phonemizer (misaki over espeak, `preserve_punctuation=True`) passes it through as Kokoro's `?` token (id 6).
`Posso rodar agora?` becomes `pˌɔsʊ xodˈaɾ ˌaɡˈɔɾæ?`, and the statement differs only in the last token. The test
`test_a_question_reaches_the_engine_ending_in_its_question_mark` locks it, including an English term at the end.

**Measurement** (`python -m assistant_voice.measurement.bench_question_tone`, about 40 s): six sentences, each said
ending in `?` and in `.`, rendered to file, pitch tracked with YIN. "Final" is the pitch of the last 100 ms against
the 150 to 350 ms before; "peak" is the highest pitch of the last 400 ms against the sentence's median. Both in
semitones. A Brazilian yes/no question rises on the last stressed syllable; a statement falls there. The median, over
the six sentences, of the question minus the statement:

| Voice | Final | Peak |
|---|---|---|
| Kokoro `pm_alex` | +0.12 st | −0.07 st |
| Kokoro `pm_santa` | +0.39 st | +1.01 st |
| Kokoro `pf_dora` | +0.49 st | −0.07 st |
| macOS Luciana | +8.71 st | +5.71 st |
| macOS Eddy | +4.91 st | +2.89 st |
| macOS Flo | +1.59 st | +3.87 st |

- With Kokoro, the pitch of the last 200 ms of `?` and `.` matches point by point (e.g. `pm_alex`, "Quer que eu
  continue", every 25 ms: 145 138 113 110 104 98 93 91 Hz against 145 137 113 110 105 98 94 91 Hz). The tool catches
  the rise where it exists: Luciana's question ends higher than her statement on all six sentences.
- Kokoro-82M offers no prosody control (see "English voices" below: speed and voice blending only), so there is no
  setting to turn on. The intonation symbols in its vocabulary (`↗`, `↘`) are Mandarin tone marks from misaki, not a
  question cue. A pitch bend on the rendered audio would be a hack, and it was not made.
- An informal check of the British voices with English questions showed the same: no consistent rise.

## The wake word

The flow in section 4.1, without the trained model. A 589 s (9.8 min) file joins 185 utterances with pauses of 0.6 to
1.6 s and low noise: 96 commands, 32 sentences without the wake word, 24 wake words alone ("Ei, Tars.", "Ô, Tars."), 24
wake words followed by a request ("Ô, Tars, manda o agente do web-port rodar os testes.") and 9 "Hey Jarvis" in English.

### Baseline detector (openWakeWord, ready-made `hey_jarvis` model)

It validates the path and measures the cost. It does not hear "Ei, Tars".

| | |
|---|---|
| Load | 0.55 s |
| Processor, running straight over the 589 s | 16.95 s of CPU: **2.9% of one core** |
| Process memory | 182 MB |
| "Hey Jarvis" caught | 8 of 9 |
| False triggers in 9.8 min | 0 |
| Delay from end of sentence to detection | median 27 ms, max 59 ms |

### Listening by transcription (Silero VAD cuts, whisper small transcribes, the phrase is searched in the text)

| | With the name in the glossary | No glossary |
|---|---|---|
| Wake words caught | **36 of 48** | 32 of 48 |
| Wake word followed by a request | **23 of 24** | 23 of 24 |
| Wake word alone | 13 of 24 | 9 of 24 |
| False accepts in the 137 utterances without the wake word | **0** | 0 |
| Delay from end of sentence to decision | median 0.61 s, max 0.63 s | median 0.61 s |
| Processor (VAD + whisper, CPU only) | 5.9 s in 589 s: 1.0% of one core | 0.9% |
| Summed transcription time | 39 s in 589 s: whisper is busy 6.6% of the time | 38 s |
| Memory | VAD 139 MB + whisper small 0.87 GB | same |

- The delay is the pause the VAD waits for to close the utterance (400 ms) plus the transcription (0.2 s).
- The processor figure does not count the Metal work, which runs on the GPU. The summed transcription time says how much
  the GPU works.
- Per voice, with the name in the glossary: the three Kokoro voices, Luciana and Reed caught 4 of 4; Eddy and Shelley, 3
  of 4; Flo, Grandma, Grandpa, Rocko and Sandy, 2 of 4. The errors fall almost all on the wake word alone, a 0.85 s
  utterance that whisper hears as "Eita!", "O start", "Pull request" or nothing.

### Confirmation by transcription (after a detection, transcribes the window of 2 s before and 0.3 s after)

Without a trained model of the phrase, the detection is simulated 0.1 s after the end of each wake word alone. The
negative windows end at the end of each command and of each sentence without the wake word.

| | large-v3-turbo | small |
|---|---|---|
| Wake words accepted | 14 of 24 | 16 of 24 |
| False accepts in 128 windows without the wake word | 0 | 0 |
| Confirmation time (median, max) | 0.76 s, 1.83 s | 0.21 s, 2.32 s |

- The small accepts as much as the large and costs a quarter of the time. Confirmation can use the small.
- The missed wake words are the same as in listening: the short, isolated utterance.

### How whisper writes the default name

The text given to the voices was "Tars". Spellings that showed up, in both models:

- **the name:** Tars, TARS, Tarz, Tarst, Taras, Tarras, Tares, Taurus, Thals, Torres, "stars" (in "O stars"), SARS;
- **stuck to the interjection:** OTARS, Otares, Eitares, Eitaras, EITARAS;
- **the "ei" interjection:** Ei, E, E aí, Em, OK, Hey, or none;
- **the "ô" interjection:** O, Oh, Ou, Ao, Opa, or none;
- **lost:** "Eita!", "O start", "All starts", "Pull request", "Four stars", "TORTS", "HOTERS", or empty text.
- Kokoro reads "Ô" as "o circunflexo" and "Ei" as "A". To record the wake words, the text was written "Oh, Tars" and
  "Êi, Tars". It also says "Tars" as "Taras".

The tolerance came from these spellings (`voice/src/assistant_voice/phrases.py`). Each rule catches cases the others do
not catch. Count over the 48 wake word transcriptions:

| Rule | large, with glossary | small, with glossary |
|---|---|---|
| Equality only, after removing accents and case | 13 | 17 |
| All the rules | **41** | **43** |
| Without the interjection spellings | 24 | 40 |
| Without the name alone at the start | 32 | 29 |
| Without the interjection stuck to the name | 41 | 41 |
| Without the vowel inserted in the name | 40 | 42 |

The rules: accents, case and punctuation ignored; `th` becomes `t`, `z` becomes `s`, a repeated letter becomes one; up to
1 letter of difference in a name of 4 to 7 letters (0 up to 3, 2 from 8 on); a vowel inserted after the first vowel
("Taras", "Taurus"); the interjection stuck to the name ("Eitares"); the name alone at the start of the utterance; the
interjection spellings. None of the 137 sentences without the wake word was accepted, among them "e tá tudo certo com o
deploy", "o tal do loop parou de novo" and "ei, tá pronto o café?".

**Putting the name in the glossary helps.** Without it, whisper swaps the name for a known word: in the automated tests,
with another name, "Juno" became "joão" and "julho". The cost: in short, unclear speech, the glossary sometimes turns
into invented text ("Pull request" in place of "Ô, Tars").

## Everything loaded at the same time

Kokoro, detector and VAD in one Python process; whisper large and whisper small each in its own server. After
transcribing 5 utterances in both, generating a two-sentence utterance and running the detector and the VAD over 60 s:

| Process | Peak memory | Resident after the exercise |
|---|---|---|
| Python (Kokoro + detector + VAD) | 1.60 GB | 1.28 GB |
| whisper large | 1.96 GB | 1.88 GB |
| whisper small | 0.80 GB | 0.76 GB |
| **Total with the large** | **3.56 GB** | 3.16 GB |
| **Total with the large and the small** | **4.36 GB** | 3.92 GB |

Load of everything, with the files in the system cache: 10.9 s. The brain session (Claude Code) is not in the count.

## The voice process, end to end

Measured on 28/11/2026, on the same machine, with the real helper in test mode: a WAV in place of the microphone, the
output written to a file, nothing on the speaker. The client plays the role of the service. The protocol is in
`voice/PROTOCOL.md`; the measurement runs with
`voice/scripts/uv.sh run python -m assistant_voice.measurement.bench_voice_process --name <nome>`.
The times use the helper's clock (`uptimeNs`): the end of the utterance is the capture start plus the utterance's
position in the WAV. Three repetitions of each, voice Eddy, test name "Vega".

| From | To | Median (min. to max.) |
|---|---|---|
| End of the utterance "Ei, Vega, abre o loop da loja." | `wake` event | 0.66 s (0.64 to 0.73) |
| End of the same utterance, **large loaded** | `utterance` event | **1.44 s** (1.40 to 1.46) |
| End of the same utterance, **large unloaded** | `utterance` event | **2.75 s** (2.02 to 3.70) |
| `ptt.close`, large loaded | `utterance` event | 0.77 s (0.76 to 0.78) |
| `ptt.close`, large unloaded at `ptt.open` | `utterance` event | 0.78 s (0.77 to 0.84) |
| `speak` command (two sentences) | first audio on `playback.sock` | **0.31 s** (0.29 to 1.71) |
| `speak` command | the helper's `play.started` | 0.31 s (0.29 to 1.71) |
| Start of the person's speech over the assistant's voice | `speech.overAssistant` event | **46 ms** (46 to 47) |

- `wake` comes out after the pause that closes the utterance (400 ms) and the small's transcription. `utterance` also
  waits for the large's transcription.
- With the large unloaded, the utterance waits for it to come back: 0.7 to 2 s with the file in the system cache.
- Push-to-talk barely feels the unloaded large: `ptt.open` already starts loading it, and it is ready while the person
  speaks.
- The 1.71 s max of `speak` is the first speech after loading Kokoro. The others stayed between 0.29 and 0.32 s.
- The 46 ms of the speech-over-the-assistant signal include one VAD frame (32 ms) and the helper's delivery of the audio.

**Idle, with the large unloaded** (wake word listening on, 30 s of silence with low noise):

| Process | Processor | Memory (`footprint`) | Resident |
|---|---|---|---|
| Voice process (Python: VAD, Kokoro, control server) | 2.9% of one core | 986 MB | 1,163 MB |
| whisper small (`whisper-server`) | 0.5% of one core | 712 MB | 754 MB |
| **Total** | **3.3% of one core** | **1.7 GB** | 1.9 GB |

- The idle processor use is the VAD, which runs on every 32 ms frame. whisper small only works when someone speaks.
- The process is ready (small and Kokoro loaded) in 4.7 s.

### The whole cycle, from the person's speech to the first sound of the reply

On 28/11/2026, the pipeline track measured the cycle with this voice process, the helper in test mode and the assistant
runtime with a brain that answers right away, with no model (`docs/assistant/helper-measurements.md`, "Round 3").
Voice Eddy, test name "Vega", 10 times each path. Side by side with what this document measures on its own:

| Stretch | By name ("Ei, Vega, abre o loop da loja.") | By the push-to-talk button |
|---|---|---|
| Up to the transcribed request (this process, above) | 1.44 s with the large loaded | 0.77 s after releasing the key |
| Up to the transcribed request (pipeline) | median 1.53 s (1.41 to 2.94) | median 0.78 s (0.76 to 1.50) |
| From the transcribed request to the first sound of the reply (pipeline) | median 0.28 s (0.24 to 0.36) | median 0.25 s (0.19 to 0.34) |
| From `speak` to the first audio (this process, above) | 0.31 s | 0.31 s |
| **Whole cycle, from the end of speech to the first sound (pipeline)** | **median 1.83 s** (1.68 to 3.27) | **median 1.04 s** (0.95 to 1.74) |

- The max of each series is the first time, when the large loads on demand.
- With the real brain, add the time to its first word: 1.1 s with Sonnet (plan, section 13.1).

### When the process dies

Each `whisper-server` runs under a watchdog (`/bin/sh`) that reads a pipe opened by the voice process. If the process
dies, even by SIGKILL, the pipe closes and the watchdog takes the server down. Measured on 28/11/2026, with the small and
the large loaded: after SIGKILL on the voice process, the 4 child processes (2 watchdogs and 2 servers) are gone in 23
to 26 ms, in 3 of 3 runs. Without the watchdog, the two servers were left orphaned, the large holding about 1.6 GB; the
test `test_voice_process_children.py` failed that way and passes with it. `voice.hello` lists the children's pids.

## English mixed into Portuguese (plan section 4.3)

Measured on 28/11/2026, on the same machine. **The voices are synthetic, and the owner's voice decides.** The Portuguese
voices of macOS and Kokoro read English by Portuguese rules ("release" comes out "reliase", "Heliase"), each one in its
own way. This measures the path, not the real accuracy with the owner's speech.

**The set.** 42 sentences of the kind the owner says, with 81 English terms ("roda o workflow-loop na ABC-123", "faz o
deploy da release", "abre o pull request e pede review", "manda o standup"), and 40 sentences with no term at all. Four
voices (Eddy, Flo, `pm_alex`, `pm_santa`): 324 terms spoken. The vocabulary has 68 terms: 17 skills, 2 projects, 2
session titles and the 47 fixed terms of `voice/src/assistant_voice/data/development_terms.txt`. A term counts as right
when it comes out in the canonical form (`workflow-loop`, `pull request`), ignoring capitals. The code:
`measurement/bench_english.py`.

**The fixed terms.** The requested list (merge, deploy, pull request, branch, commit, rebase, review, release, loop,
staging, hotfix, standup, rollback, build, pipeline, worktree) plus the English words that appear in this repository's
documents and in the web-port `CLAUDE.md` (skill, token, script, hook, card, board, prompt, gate, lint, cache, main,
develop, tag, webhook, issue, fix, timeout, smoke, schema, payload, mock, changelog, reviewer, frontend, backend,
feature, bug, ticket, pull, push, log). Left out: the ones the owner says in Portuguese ("teste", "agente").

### When listening: correct terms out of 324

| Stage | whisper large | whisper small |
|---|---|---|
| No glossary | 97 (30%) | 69 (21%) |
| With the vocabulary in the prompt | 167 (52%) | 154 (48%) |
| Vocabulary + correction | **211 (65%)** | **197 (61%)** |
| Wrong corrections, in the sentences with a term | 0 | 2 |
| Corrections in the 40 sentences with no term (160 utterances) | **0** | **0** |

Per voice, large with vocabulary and correction: Eddy 51 of 81, Flo 35, `pm_alex` 65, `pm_santa` 60.

**Each correction rule, alone, on the large with vocabulary** (167 without correction):

| Rule | Correct terms | Wrong corrections | Kept? |
|---|---|---|---|
| Same term with a different separation ("work flow loop", "Workflow Loop", "web port", "front-end") | 184 (+17) | 0 | yes |
| Similar sound ("reliase", "standupi", "pool request"): up to 1 letter of difference per 4, after normalizing the sound | 193 (+26) | 0 | yes |
| Measured confusion with context ("lobby" or "lope" becomes `loop` only after "roda", "pausa", "retoma", "abre"…) | 168 (+1) | 0 | yes, for one term and no error |
| The three together | 211 (+44) | 0 | |

The similar-sound rule started out making mistakes, and each guard came from a measurement (always together with the
separation rule, without the alias):

| Similar-sound version | large | wrong | small | wrong |
|---|---|---|---|---|
| Same sound only | 190 | 4 ("comitê" became `commit`) | 186 | 5 |
| Up to 1 letter per 4, no guard | 214 | 9 | 199 | 17 |
| + never swaps one term for another ("review" became `reviewer`) | 219 | 4 | 205 | 11 |
| + never corrects a word with a Portuguese accent | 218 | 0 | 204 | 6 |
| + never absorbs an extra word ("Build a" became `build`, "Web-port de" became `web-port`) | **210** | **0** | **196** | **2** |
| The same, with 1 letter per 5 | 207 | 0 | 196 | 2 |
| The same, with 1 letter per 6 | 199 | 0 | 188 | 2 |

- The last guard costs 8 terms on the large and removes 4 wrong corrections from the small. It stayed, because the
  correction has to be conservative.
- Tighter limits (1 letter per 5 or 6) catch fewer terms and make no fewer mistakes: 1 per 4 stayed.
- I dropped the alias "lupe" for `loop`: no transcription showed it.
- The rules were tuned on this same set, with no separate set to check against. The number is optimistic for that
  reason too: the measurement with the owner's voice is the one that counts.

**The language.** With `pt` fixed, the large got 167 terms right; with automatic language, 170. But automatic switched
whole sentences to Arabic, Russian and Japanese, and the error in the sentences with no term rose from 5.5% to 6.9%.
**`pt` stays fixed.**

### The prompt size

Large, 42 sentences with a term and 20 without, voices Eddy and `pm_alex` (162 terms spoken). The prompt grows with
terms that are not in the sentences:

| Terms in the prompt | Characters | Correct terms | With correction | Error in sentences with no term |
|---|---|---|---|---|
| 0 | 0 | 54 | 93 | 2.6% |
| 20 | 315 | 85 | 108 | 2.2% |
| 40 | 496 | 89 | 112 | 2.6% |
| 66 | 687 | **93** | **118** | 2.6% |
| 100 | 978 | 77 | 109 | 2.9% |
| 150 | 1,503 | 60 | 103 | 2.9% |

- Up to about 700 characters, each extra term helps. Past that, it gets worse: whisper keeps only the end of a long
  prompt, and the start, where the terms of the project in focus are, falls out.
- **The prompt stops at 700 characters** (`VOCABULARY_PROMPT_BUDGET`), about 66 terms. The order: the words of the
  request (in push-to-talk), the assistant's name, the free glossary, the project in focus and the other projects, the
  skills in the order the service sends, the session titles and the fixed terms.

### When speaking: the English term with an English sound

Kokoro reads the sentence through the Portuguese phonemizer. For each vocabulary term, the speech uses the English
phonemes, from the American dictionary that comes with Kokoro itself (`misaki`, `us_gold` and `us_silver`), inside the
Portuguese sentence. The whole sentence goes through the phonemizer with one word in place of each term, so the
Portuguese does not lose its context (the "o" before a term turned into "ó"). A word missing from the dictionary becomes
a compound ("worktree" = "work" + "tree") or a plural; if even that fails, the term is read in Portuguese, as before. Of
the 66 spoken vocabulary terms, all have English phonemes.

The `pm_alex` speech transcribed back by the large (81 terms spoken):

| How the voice says the term | No glossary | With vocabulary | With vocabulary + correction |
|---|---|---|---|
| In Portuguese (before) | 30 | 47 | 65 |
| In English (after) | **58** | **67** | **75** |

The speakable text applies in both cases: `workflow-loop` becomes "workflow loop", `ABC-123` becomes "á bê cê cento e
vinte e três", `PR #480` becomes "pê erre quatrocentos e oitenta", `v1.0.0-rc.21` becomes "versão um ponto zero ponto
zero, erre cê vinte e um", `14:30` becomes "catorze e trinta". The caption keeps the original. "Ô" and "Ei" now come out
right ("Oh", "Êi").

**The samples, to listen to** (`pm_alex`, 24 kHz; "antes" (before) reads the term in Portuguese, "depois" (after) in
English; the sentences are in `frases.txt` in the same folder):

- `.local/assistant-samples/english-terms/1-antes.wav` and `1-depois.wav`: "Roda o
  workflow-loop na ABC-123."
- `.local/assistant-samples/english-terms/2-antes.wav` and `2-depois.wav`: "Faz o
  deploy da release v1.0.0-rc.21 hoje às 14:30."
- `.local/assistant-samples/english-terms/3-antes.wav` and `3-depois.wav`: "Abre o
  pull request e pede review."
- `.local/assistant-samples/english-terms/4-antes.wav` and `4-depois.wav`: "Manda o
  standup e depois faz o rollback do hotfix."

## The wake word alone does not become a request

In the first real conversation (28/11/2026, `sessao-2026-11-28T22-53-02-001Z.jsonl`), the owner said only the wake word
to ask for attention, and three times in two minutes what reached the brain as a request was "E aí?" or "E aí": whisper
wrote "E aí" for "Ei", and the name got lost or left out. The brain answered with the status of the projects.

**The rule.** The request is what comes after the wake word. The wake word is removed from the start of every
transcription, on any path (wake word, conversation follow-up, push-to-talk button), with the tolerated spellings and
after loose interjections ("hum", "ou"). If nothing is left, or only interjections, there is no request: the wake word
alone is a `wake` and nothing more. The spellings come from the record ("E aí") and from the round 1 measurements ("Ei",
"E", "E aí", "Em", "OK", "Hey", "Ô", "O", "Oh", "Ou", "Ao", "Opa", "Eita").

**The interjection without the name.** An utterance that is only an interjection ("E aí?", "Oi", "Hum", "Eita!") also
drops, even without the name. Words that can be an answer ("tá", "ok", "sim", "não", "isso", "pode", "vai", "manda",
"é") never drop. The numbers:

| Set | Utterances | Dropped | Changed |
|---|---|---|---|
| Reference sentences of the requests (commands, dictation, English mixed in, common sentences, answers) | 128 | **0** | 0 |
| Transcriptions of real requests, with errors, from earlier measurements | 371 | **0** | 0 |
| Wake word followed by a request, transcribed by both whispers | 48 | **0** | only the wake word is removed |
| The person's utterances in the record of the first conversation | 6 | **3** ("E aí?", "E aí", "E aí") | 0 |
| Wake word said alone, transcribed (synthetic voices) | 144 | 96 | |

- Of the 144 wake words alone, the old rule, inside a conversation, let 59 through as requests; the new one lets 48.
  The 48 that remain are whisper hearing something else ("O que é isso?", "Ei, Torres.", "Pull request."): there is no
  way to know they are not requests without risking the real ones.
- "E aí, tudo certo?" passes: it has words beyond the interjection.
- "E" alone stays, because "é" is an answer. Whisper wrote "E..." for the wake word 3 times.

**The refused configuration.** The service sent the phrases with the name written inside (`'ei TARS'`), `configure`
refused, and nothing warned. Now the refusal also comes out as an `error` event (`configure.refused`, with the field).
The contract: the phrases are templates with `{nome}`, and the name goes separately, in `name`.

## Keyboard and invented text

In the second real conversation (29/11/2026, `sessao-2026-11-29T00-38-06-877Z.jsonl`), at 00:43:47, with the
conversation open, `"Fortem, hvað er það?"` repeated 14 times (321 characters) reached the brain as the person's speech.
The person was not speaking: they were typing on the MacBook keyboard, with the built-in microphone next to the keys.

**What it was.** Whisper invented text over the sound of the keys. The evidence:
- in the record, between the end of the assistant's speech (00:43:16) and the delivery (00:43:47), the microphone
  averaged 0.0001 (peak of 0.002 to 0.009 on single taps), against an average of 0.0026 and a peak of 0.05 when the
  person speaks;
- the repeated sentence is the known signature of whisper inventing over noise, and it wrote it in Icelandic with the
  language fixed to Portuguese;
- the open conversation uses a `tap`, and until this round the `tap` sent whisper everything since it opened: about 30 s
  of typing. Measured here with a synthetic keyboard, whisper large writes something in **141 of 141** stretches of 20 s
  of noise: "E aí" (37), "ENDE"/"END" (51), "So," (12), "*music*" and similar (16), "Se inscreva no canal e ative o
  sininho para receber notificações" (1). The "E aí" of the first conversation may have been the same thing.

**The speech detector.** Silero did not open on short keyboard clicks at any level (up to 0.05). It opened on low
thumps (150 to 250 ms, 80 to 1,200 Hz) at low levels, like the desk or the space bar: 22 openings in 96 stretches of
20 s. Measured over 573 request utterances and 48 short answers ("sim", "não", "pode", "isso", "manda", "vai", "tá",
"ok", in 6 voices):

| Setting | Openings in the noise | Requests lost | Short answers lost |
|---|---|---|---|
| Before (threshold 0.5, minimum speech of 200 ms) | 22 | 0 | 0 |
| Threshold 0.7 | 16 | 0 | 0 |
| Minimum speech of 300 ms | 5 | 0 | 1 |
| Minimum speech of 400 ms | 0 | 0 | 7 |
| **At least 6 frames with voice and 4 in a row** | **0** | **0** | **0** |

In the noise, the openings had 1 to 5 frames with voice and at most 3 in a row. In speech, the shortest answer had 7 and
5. The cut sits one frame below the shortest speech. The `tap` now sends whisper only the speech, and a push-to-talk with
no voice drops before whisper (`littleVoice`).

**The second net, after whisper** (each rule tested alone on the record's case):

| Rule | Record's case | Real requests that drop (621 from this corpus, 371 from earlier rounds, 18 from the record) | Noise that drops |
|---|---|---|---|
| Loop: the same stretch 3 times in a row, with 6 words or more, or compression above 2.4 | drops (14 repetitions, compression 9.6) | 0 (max compression of 1.6) | |
| Language: 40% or more of the words with letters outside Portuguese and English | drops (50%) | 0 (max of 29%, in a badly transcribed request) | |
| Only an annotation or text measured over pure noise ("*music*", "ENDE", "So,") | | 0 | the 80 stretches that still became requests |

**What whisper reports** (the server's `verbose_json`): `avg_logprob` and `no_speech_prob` per segment, and the language
detection. None of them helps:
- `no_speech_prob` always comes back 0 on this server;
- `avg_logprob` overlaps: requests from -0.99 to -0.01; noise from -0.87 to 0;
- the detected language gets short speech wrong ("Sim." as Indonesian, "Isso." as Chinese: 30 of the 621 utterances
  outside Portuguese and English) and calls the noise English. With a probability of 0.9 or more, it drops no real
  speech, but no noise either. And asking for detection doubles the large's time (0.78 s to 1.54 s). It stayed out; the
  language rule uses the letters of the text.

## Stock phrases over noise (round 12)

On 29/11/2026 the service's event store shows the person's caption "Obrigado." at 21:09:13Z, 21:09:17Z and 21:22:29Z,
and very likely once around 20:16Z. Each one was typed into the attached session. The owner said nothing. The last one
came in the follow-up window, with the room silent and the assistant quiet for some time. It is the known whisper habit
of writing a stock phrase, such as a thank-you or a subtitle credit, over noise.

**What reaches whisper.** A stretch reaches whisper only after the detector gate: 6 frames at speech probability 0.5 or
more, with 4 in a row (192 ms). The follow-up window is a `tap` that the service opens 400 ms after the assistant's
playback ends, and it sends whisper only the stretch that cleared the gate. So the gate opened on whatever was in the
room at those moments. The measurement below did not reproduce it. Breath (0.4 to 1.2 s, 300 to 3,000 Hz), coughs and
low thumps, at peaks from 0.003 to 0.1, never opened it. Murmur (a buzz with syllable rhythm) and speech played
backwards did open it, with 7 to 92 voiced frames. The owner's mic level at those moments was not available here.

**Measurement** (`assistant_voice.measurement.bench_phantom`, the real voice engine with Silero and whisper large, the
request prompt, a `tap` like the conversation window):
- Spoken phrases: 8 phrases ("Obrigado.", "Obrigada.", "Muito obrigado.", "Obrigado por assistir.", "Até mais.",
  "Tchau.", "Valeu.", "Thank you."), 7 macOS voices at 150, 200 and 260 words per minute, 3 Kokoro voices at speeds
  0.8, 1.0 and 1.25, each at 3 levels: 684 scenes. The renders lived in memory or, for macOS `say`, in a temporary folder
  deleted file by file. No audio stayed on disk and nothing was played.
- Requests: the 182 clips of the corpus, through the same engine.
- Noise: 96 streams of 20 s (breath, murmur, cough, thumps, backwards speech), at 4 levels.

| Measure | Value |
|---|---|
| Voiced seconds per syllable, spoken phrases (slowest to fastest) | 0.092 ("Obrigado por assistir" at 260 wpm) and up; 0.112 for every other phrase |
| Voiced seconds per syllable, corpus requests | 0.133 and up |
| Fewest voiced frames in a spoken phrase | 8 ("Tchau.", "Valeu.") |
| Fewest voiced frames in a spoken "Obrigado." / "Obrigada." | 15 / 16 |
| Phantom phrases whisper wrote over noise | 3, all "Tchau." or "Tchau, tchau.", over backwards speech, with 15 to 19 voiced frames |

**The rule.** When the request is exactly a listed stock phrase, it needs at least 7 voiced frames and 0.08 s of voiced
frames for each syllable of the whole transcript (`phantomPhrase`). The voiced frames are counted only inside the audio
sent to whisper, so a held push-to-talk does not get credit for its silence. A first cut at 0.10 s per syllable dropped
2 of the 684 spoken phrases (both "Obrigado por assistir" at 260 wpm). At 0.08 s it drops **0 of 684 spoken phrases and
0 of 182 requests**. "Obrigado." now needs 10 voiced frames (0.32 s), and a stretch of 6 to 9 that whisper writes as
"Obrigado." is dropped. Credit lines need far more: "Legendas pela comunidade Amara.org" needs 35 frames.

**What it does not cover.** A one-syllable stock phrase ("Tchau.", "Bye.") over a stretch with as much voice as a real
one: the 3 over backwards speech still pass. A real "Tchau" had as few as 8 voiced frames, and the floor of 7 only drops
what barely cleared the gate. A thank-you over noise with 10 or more voiced frames also passes. What the owner's mic
heard at 21:09 and 21:22 decides whether this is enough: the level of the voiced frames against the room floor is the
next signal to measure, from the owner's level data.

**Echo tail or evidence.** A longer echo tail would not have helped the 21:22 case: the assistant had been quiet for
some time. The evidence check covers any stretch, at any moment. That is why the fix is the evidence check and not a
longer `ECHO_TAIL_MS`.

## Voice-like sounds over a fan (round 13)

From 30/11 to 01/12/2026 the owner got person captions he never said, with a fan near the microphone: four
"Obrigado.", "A", "Rrrr.", "Ehm.", "Um, shkaltem.", "Pegou coisa do pai." and, on the built-in microphone, "So, how do
you start with the problem?". All came through the call's `tap`. The four thank-yous came after round 12, so they had
enough voiced frames for the stock phrase rule.

**Measurement** (`assistant_voice.measurement.bench_fan`, the real engine, Silero, whisper large, the request prompt
with skills and terms, a `tap` like the call; a built-in and a headset profile; a synthetic fan at 3 to 4 levels):

| Measure | Value |
|---|---|
| Fan alone, fan pumping, breath, room silence (57 stretches of 20 s) | 0 openings of the detector |
| Whisper on 84 fan clips with no detector | only ".", "E aí", "*sad*" |
| Murmur and distant speech, played backwards or not | 125 texts delivered |
| Speech probability of their voiced frames | 0.7 to 0.97, like speech |
| `no_speech_prob` / `avg_logprob` | always 0 / the same range as speech |
| Voiced level over the room floor, normal speech | 7.6 dB and up on the built-in mic with the fan up to level 3; 18.1 dB and up on the headset |

**The rule** ([ADR-0050](../decisions/adr-0050-a-short-transcript-must-rise-above-the-room.md), `faintSpeech`): a
transcript of up to 6 syllables needs its voiced frames 7 dB over the floor of the 3 s before it; any transcript 4 dB.
Texts over noise went from 125 to 77 (murmur 44 to 16, "Obrigado." 3 to 0). Normal speech lost 0 of 347 scenes on
both microphones with the fan up to level 3. Speech within about 7 dB of the fan lost 64 of 589 delivered scenes, most
of them quiet speech next to the two strongest fans.

**What it does not cover.** A voice-like sound as loud as the owner's speech. The live cases had no audio kept, so the
service log now writes the evidence of every utterance (`voice heard` and `voice dropped`) to tune the line on the
owner's own levels.

## Sound from another program

Measured on 28/11/2026 with the MacBook's own speakers and microphone, the voice unit on and the output volume at 100.
Measurement made by the coordinator, with the real devices.

- The macOS `say` voice (another process) said "Ei, társ.", then "Que horas são agora?", then "Ei, társ, abre o
  navegador para mim, por favor.". No `wake` or request came out, and the state never left sleeping.
- The input reached peaks of 0.013 to 0.032 within two seconds, with an average of at most 0.003. A real voice, in the
  same sessions, averages 0.0026 with peaks of 0.05; silence averages 0.0002. With the volume at 38, the same sentences
  did not rise above silence.
- In the second real conversation, a YouTube live stream played loud through the same speakers for about a minute and a
  half with the conversation open (00:44:50 to 00:46:21 in `sessao-2026-11-29T00-38-06-877Z.jsonl`), and none of it
  arrived as the person's speech.

**What this answers.** The voice unit also removes the sound of another program on the Mac itself, enough that it does
not wake the assistant or open the speech detector. It does not cover sound from outside the Mac (a TV, a phone, another
person): that is left to the owner's voice verifier.

## The name said as a word

The owner heard "ei T.A.R.S", the name spelled out. Checked in the phonemes Kokoro produces, on 28/11/2026: the default
name already came out as a word ("tˈaɾəs", alone and in the sentence "Diga ei TARS e o seu pedido."). The one that
spelled it was the macOS `say` voice, reading the name in capitals. But a short name in capitals was spelled out by the
assistant itself: "EVA" became "é vê á", and "HAL" became "agá á ele" in the middle of the sentence.

**The rule now:** the configured name is always said as a word, in any sentence and with any case. A name made only of
capital letters is read as a word ("EVA" becomes "Eva", "ˈɛvæ"); a name with a hyphen or a number stays as it is
("Ana-Lu", "R2D2" said "érre dois dê dois"). The wake word read aloud comes out the way the person says it: "êi" and
"oh", with the name as a word. The samples, `pm_alex`:

- `.local/assistant-samples/name/sozinho.wav`: the name alone;
- `.local/assistant-samples/name/na-frase.wav`: "TARS está ouvindo. Diga ei
  TARS e o seu pedido."

## How much silence closes an utterance

In the third real conversation (29/11/2026, `sessao-2026-11-29T10-32-07-668Z.jsonl`), the owner said: "tem que dar um
pouco mais de tempo sem eu falar antes de começar a pensar; senão eu paro um pouco para pensar no meio da frase e ele
já vai" ("it has to give a bit more time without me talking before it starts thinking; otherwise I stop for a moment to
think in the middle of the sentence and it already goes"). The detector closed the utterance after 400 ms of silence.

**What the record shows** (it has only events, no audio, so its pauses cannot be measured in milliseconds): two of the
17 utterances arrived cut in the middle. "Pô, eu quero que tu abra o YouTube pra mim e procura aí" (the assistant
replied that the sentence stopped at "procura aí"), and "Tá, mas dado o histórico do Bitcoin aí e que ele já teve a sua
alta bem além disso," followed, 31 s later, by "O resto da pergunta é…".

**The pauses inside a request, in the corpus** (155 requests with a synthetic voice: commands, dictations of 2 to 3
sentences, utterances of 3 to 22 s). The longest pause inside a request: commands 128 ms; wake word with request 192 ms;
dictations 448 ms, between sentences. With 400 ms, 5 of the 32 dictations would split; with 600 ms or more, none. A
synthetic voice does not stop to think: these numbers are the floor.

**What the literature says** (checked on 29/11/2026):
- Heldner and Edlund, "Pauses, gaps and overlaps in conversations", *Journal of Phonetics* 38 (2010), in three
  conversation corpora: a 500 ms silence threshold, common in end-of-speech detectors, catches 56% to 60% of the pauses
  within one person's speech (which are not turn ends); with 1,000 ms, it still catches 28% to 31%. The most common turn
  change has a gap of about 200 ms. [PDF](https://staff.fnwi.uva.nl/r.fernandezrovira/teaching/cosp/cosp2016/docs/HeldnerEdlund2010.pdf)
- OpenAI Realtime: default `silence_duration_ms` of 500 ms in silence mode, and a content-based mode
  (`semantic_vad`). [Guide](https://developers.openai.com/api/docs/guides/realtime-vad)
- LiveKit Agents: minimum wait of 0.5 s and maximum of 3 s (6 s in older versions), with a model that decides by content
  between the two. [Turn tuning](https://docs.livekit.io/agents/logic/turns/tuning/)
- Pipecat: `stop_secs` of 0.2 s when there is a content-based turn detector, and 0.8 s in the examples without one.
  [Silero in Pipecat](https://docs.pipecat.ai/api-reference/server/utilities/audio/silero-vad-analyzer)

**The choice: 1,000 ms in conversation, adjustable from 400 to 3,000 ms.** The products sit at 0.5 s because they rely on
a model that reads the content; without one, 0.8 s is the example. The literature says 500 ms cuts more than half of the
pauses of someone thinking mid-sentence, and 1,000 ms cuts close to 30%: half the error, for the price of 0.6 s more.
Going past 1 s charges more latency on every reply and gains little. The rest is left to the other half, which the
assistant face track is building: when the person starts talking again while the assistant is still thinking, both parts
become a single request.

**The cost, measured with the helper in test mode** (voice Eddy, "Abre o loop da loja e me diz se o build passou.", 3
times each, whisper large loaded), from the end of the utterance to `utterance`:

| Silence that closes | Median | Range |
|---|---|---|
| 400 ms (before) | 1.43 s | 1.28 to 1.98 s |
| **1,000 ms (now)** | **1.91 s** | 1.89 to 1.92 s |
| 400 ms requested by the tap itself (reply to an authorization) | 1.27 s | 1.25 to 1.27 s |

**What stays fast:**
- **the wake word** ("ei, nome"): wake word listening closes at 400 ms;
- **telling it to stop and interrupting:** speech that starts over the assistant's voice closes at 400 ms, and the
  speech-over-the-assistant signal still comes out in about 46 ms, before any closing;
- **the reply to an authorization** ("pode", "não"): the tap accepts its own `endOfSpeechMs`. The proposal for the
  pipeline track: when the runtime waits for a yes or a no, open the follow-up tap with `endOfSpeechMs: 400`.

**The setting.** `endOfSpeechMs` joined the assistant settings (`packages/protocol`), free in the gate in both directions
(`packages/assistant-gate/src/settings.ts`), and reaches the voice process through `configure` (the pipeline passes it
on). "Espera mais antes de responder" ("Wait longer before answering") changes this number.

## A lone wake phrase that does not wake (round 11)

In the owner's first use of the installed product (29/11/2026), "Ei TARS" said alone did not wake the assistant. Wake
listening was on, and the small whisper transcribed three clips (1.0 s, 7.8 s and 0.9 s), but no `wake` came out. No
recording exists of what the small whisper wrote.

**Where it is lost.** It is lost in the small whisper's text, not in the speech detector or in the drop rules. The
measurement covered 684 scenes: 114 lone phrases ("Ei, Tars.", "Oi, Tars.", "Ô, Tars.", 0.55 to 1.12 s), each at 3
levels and with or without a breath before. The phrases came from the corpus, 7 macOS voices at 3 rates and 3 Kokoro
voices at 3 speeds. They ran through the voice engine with the settings the service sends (the service's glossary, the
name `TARS`, the three phrases). The detector passed every one. The drop rules (`littleVoice`, `notSpeech`,
`fillerOnly`, interjections) are not on the wake path. **379 of 684 woke (55%)**: loud 163/228, normal 131/228, quiet
85/228. Every miss was the matcher finding no phrase in what the small whisper wrote.

**What the small whisper writes.** The wake prompt is "Conversa de um desenvolvedor com o assistente. Termos usados:
<glossary>, TARS.". It pulls the short phrase toward the glossary and toward invented sentences: "E está." (21 times),
"O que é isso?" (13), "Pull request." (12), "O site.", "Eita!", "Opsar.", "Goitares.", "O Flash.", "A TARS.". Without
the glossary, 60% woke; with the large whisper and the same prompt, 64 of 114. With only the phrases as prompt ("Ei,
TARS. Oi, TARS. Ô, TARS."), 106 of 114 woke. But that prompt alone made the small whisper echo it over speech from a
video-like stream: 19 false wakes in 9 streams of 90 s.

**The rule.** The first hearing stays as it was. A second hearing happens only when all of these hold:
- the utterance has no wake phrase;
- it is 1.5 s or shorter;
- it starts and ends in quiet: the loudest of its first and last 3 frames is under 30% of its loudest frame (real
  phrases: 8.4% at most; the echoes in the video stream: 68% or more);
- what the first hearing wrote has 4 syllables or fewer, and is not only reply words (`ok`, `sim`, `tá`...).

The second hearing transcribes the same audio again with only the phrases as prompt. It wakes only when that text is
exactly one phrase, with nothing before or after it. "Eita" is now also accepted for "ei": the small whisper wrote
"Eita, TARS." for 6 of the 8 phrases the second hearing still missed.

| | Before | After |
|---|---|---|
| Lone phrases that wake | 379/684 (55%) | **634/684 (93%)** |
| loud / normal / quiet | 163 / 131 / 85 of 228 | 217 / 214 / 203 of 228 |
| Phrases of 0.7 s or less | 115/198 | 181/198 |
| False wakes: 163 requests and sentences | 0 | 0 |
| False wakes: 48 short answers | 1 ("Tá." written "TARS.") | 1 (the same) |
| False wakes: 141 stretches of keyboard, thumps, room and system sounds | 0 | 0 |
| False wakes: 9 video-like streams of 90 s (speech, quiet, with typing) | 0 | 0 |

The second hearing costs one more small transcription, about 0.2 s, only for short quiet-edged utterances with no
phrase. Without the syllable cap, one short sentence in the video stream ("Para listar os loops.") woke as "Oi, TARS.";
the cap removes it and costs 17 of the 684 phrases. The voices are synthetic: a real room, a real microphone and the
owner's own voice have not been measured. The tool is `python -m assistant_voice.measurement.bench_lone_wake`.

**Seeing a missed wake.** `wake.diagnose` turns on, for 5 minutes, a `wake.heard` event for every speech that wake
listening hears. It says what the small whisper wrote, what the second hearing wrote, and why it did not wake (`woke`,
`noWakePhrase`, `tooLittleVoice`). Nothing is written to disk.

The owner asks for it by voice. The assistant has two free tools: `wake_diagnose` turns the diagnostics on or off, and
`read_wake_heard` reads what was heard and why each try did or did not wake it. A project conversation, which lacks
those tools, uses the service route `/api/assistant/wake-diagnostics` instead: `POST {on}` and `GET`, with the token.
The voice pipeline sends the command and forwards the events. The service keeps the last 20 entries in memory only. It forgets them when the diagnostics
end (5 minutes, turned off, or a voice process that came back without them) and when it stops. Nothing goes to a log,
to disk or to the event store, and no audio is kept. The text does reach the assistant's own conversation, like every
other tool answer.

## What this tells the plan

- **The large fits on this machine,** with processor to spare: 0.8 to 1.1 s per utterance. With Kokoro, the detector
  and the small, the assistant needs about 4.4 GB. On an 18 GB Mac with 4.1 GB of swap already in use (section 4.2),
  that weighs when a gate runs at the same time. The way out the plan already predicted: unload the large when nobody
  speaks (it comes back in 0.7 s with the file in the cache) and use the small for listening and confirmation.
- **Kokoro's first audio works for conversation:** 0.35 to 0.45 s after the text arrives. The bottleneck is the brain,
  not the voice.
- **Listening by transcription already works for the wake word followed by a request** (23 of 24), with 0 false accepts
  in 137 utterances and 1% of one core. The short wake word alone is the weak point (13 of 24).
- **The trained phrase model is worth the effort** for the delay (27 ms against 0.61 s) and for the wake word alone. Its
  cost is small: 2.9% of one core and 182 MB.
- **The idle voice process weighs 1.7 GB and 3.3% of one core,** with the large unloaded. A request reaches the service
  1.4 s after the person stops speaking, with the large loaded, and 2.8 s with it unloaded. Push-to-talk arrives in
  0.8 s in both cases.
- **English mixed into Portuguese:** with the vocabulary in the prompt and the correction, the large gets 65% of the
  terms spoken by synthetic voices that read English in Portuguese, against 30% with nothing, and corrects no common
  word. When speaking, the term with an English sound survives transcription in 58 of 81 cases, against 30.
- **Session dictation** can use the large with a glossary of code terms: 13% error with a synthetic voice, 0.9 s per
  request.

## Research: training the phrase model and the verifier (not executed)

Sources checked on 28/11/2026. Nothing here was downloaded or run.

### What the official training needs

The official path is openWakeWord's `automatic_model_training.ipynb` notebook. It runs `train.py` in three steps:
it generates the utterances (`--generate_clips`), augments them with noise and echo (`--augment_clips`) and trains
(`--train_model`).

| Piece | Where it comes from | Size |
|---|---|---|
| Synthetic utterances of the phrase | `piper-sample-generator`, with the `en_US-libritts_r-medium.pt` model (English only) | 204 MB the model |
| Precomputed negatives (2,000 h of ACAV100M) | `davidscripka/openwakeword_features`, file `openwakeword_features_ACAV100M_2000_hrs_16bit.npy` | **17.3 GB** |
| False trigger validation (11 h) | the same dataset, `validation_set_features.npy` | 185 MB |
| Room echo (MIT) | `davidscripka/MIT_environmental_impulse_responses` | 32 MB |
| Background noise | a piece of AudioSet (`bal_train09.tar`) and 1 h of the Free Music Archive | not confirmed (AudioSet did not answer the size query) |
| Base models | `melspectrogram.onnx` and `embedding_model.onnx` from v0.5.1 | already downloaded in this phase |

- The notebook uses `n_samples = 1000`, `n_samples_val = 1000` and `steps = 10000`. The notebook's own text talks about
  5,000 examples: the text and the code disagree.
- Generating the utterances takes "~10 minutes" on a Colab T4, according to the notebook. The README promises a basic
  model "in under an hour" on Colab.
- The notebook says automatic training "is only supported on Linux", because of Piper. It does not mention CUDA for the
  training itself: the phrase model is a small network over the embeddings, and the bulk of the work is generating and
  augmenting the utterances.

### Does it run on this Mac?

- **There is no published measurement of the official training on Apple silicon.** What exists is third-party reports:
  - the `hey-claude` model says it trained an openWakeWord model on a MacBook Air M2, **CPU only, in about 8
    minutes**, with 2,000 positives, 7,600 negatives and 50,000 steps, and "about an hour end to end". The
    repository linked to it later moved to another technique, and the Mac walkthrough is no longer there;
  - `openwakeword-train` (25/09/2026) trains locally "in numpy", with utterances from edge-tts. edge-tts is a Microsoft
    network service, which breaks the rule of running everything on the machine.
- The reading: the training itself fits on this Mac (it is small). What blocks it is the notebook's stack, built for
  Linux (Piper with `piper-phonemize`, TensorFlow for the `.tflite`). Without the `.tflite`, the `.onnx` is enough,
  because here we run with `onnxruntime`.
- **(to prove)** The real time on this M3 Pro. The estimate, from the reports: 10 to 30 minutes to generate 2,000
  utterances with Kokoro (measured here: Kokoro generates speech 9 times faster than real time on the CPU), under 15
  minutes of training, and a few tuning rounds per phrase.

### Portuguese voices for the synthetic utterances

- **Kokoro:** already here, with three Portuguese voices (`pm_alex`, `pm_santa`, `pf_dora`). For more variety, Kokoro
  accepts mixing voices (the average of two voice packs) and changing the speed. Finding from this phase: Kokoro's
  phonemizer reads "Ô" as "o circunflexo" and "Ei" as "A". The phrase text has to be written for speech (`Oh`, `Êi`).
  It also says "Tars" as "Taras" (it inserts a vowel).
- **Piper:** has Brazilian Portuguese voices (`pt_BR-faber-medium`, `pt_BR-cadu-medium`, `pt_BR-jeff-medium`,
  `pt_BR-edresson-low`), about 63 MB each, in the `rhasspy/piper-voices` repository. `piper-sample-generator` accepts
  these `.onnx` voices. Only the special generator, which mixes speakers, is English-only.
- Few voices give little variety. The `hey-claude` model used about 1,030 speakers. With 3 Kokoro voices and 4 Piper
  voices, the variety comes from mixing voices, changing the speed and from the noise and echo augmentation.

### Your voice verifier

- It is a logistic regression over the same openWakeWord embeddings, trained by
  `openwakeword.train_custom_verifier(positive_reference_clips, negative_reference_clips, output_path, model_name)`.
- **Recordings:** at least 3 of the person saying the phrase, in the real environment, and at least about 10 seconds of
  the person's speech without the phrase. Optional: about 5 seconds of ambient noise and false triggers already
  collected, which the documentation calls one of the most effective ways to cut false triggers.
- **Limits stated by the documentation itself:** it is not real speaker verification; it holds for the environment
  where the recording was made; and it needs recordings of each person. Training takes seconds: it is a logistic
  regression.
- The verifier only runs when the phrase model goes above `custom_verifier_threshold`. In other words, it depends on a
  trained phrase model.

### Recommendation

1. **Start with listening by transcription**, which already exists and needs no training (see the numbers above). It
   works for any phrase, right away.
2. **Train the phrase model here, on the Mac, without the notebook:** generate the utterances with Kokoro (already here)
   and with the four Piper voices, augment with the MIT echo and with noise, and train with openWakeWord's training
   code (`openwakeword.train`) in PyTorch on the CPU, exporting `.onnx`. No TensorFlow.
3. **The verifier comes after the phrase model,** with the owner's recordings: 3 to 10 phrases and 10 to 30 seconds of
   speech without the phrase.
4. **The real measurement uses the owner's recordings,** as section 12 of the plan says.

### What would have to be downloaded

| Item | Source | Size |
|---|---|---|
| Precomputed negatives (ACAV100M, 2,000 h) | `huggingface.co/datasets/davidscripka/openwakeword_features` | 17.28 GB |
| False trigger validation | the same dataset, `validation_set_features.npy` | 184.8 MB |
| MIT room echo | `huggingface.co/datasets/davidscripka/MIT_environmental_impulse_responses` | 31.9 MB |
| Background noise (FMA, 1 h) | `huggingface.co/datasets/rudraml/fma`, `small` configuration | about 0.5 GB for 1 h (estimated, not checked) |
| Portuguese Piper voices (4) | `huggingface.co/rhasspy/piper-voices`, `pt/pt_BR/*` | 63 MB each, 253 MB in total |
| `piper-sample-generator` | `github.com/rhasspy/piper-sample-generator` | small |
| openWakeWord training packages (`openwakeword[full]` without TensorFlow: `torchaudio`, `torchmetrics`, `audiomentations`, `speechbrain`...) | PyPI | a few hundred MB (estimated) |

The weight is in the negatives: 17.3 GB. One way to save is to use only a slice of it (`hey-claude` used 27.8%), but
the file is a single `.npy` and has to be downloaded whole before cutting.

**How long (estimated, to prove):** half a day to set up and run the first phrase, counting the 17 GB download (about
35 minutes at the speed measured here, about 8 MB/s), and 1 to 2 hours per phrase in the following rounds.

### Sources

- [openWakeWord automatic training notebook](https://github.com/dscripka/openWakeWord/blob/main/notebooks/automatic_model_training.ipynb)
- [Per-person verifier](https://github.com/dscripka/openWakeWord/blob/main/docs/custom_verifier_models.md)
- [piper-sample-generator](https://github.com/rhasspy/piper-sample-generator)
- [Piper voices](https://huggingface.co/rhasspy/piper-voices)
- [hey-claude model (training on the M2, CPU only)](https://huggingface.co/gdiamos/hey-claude)
- [openwakeword-train, Home Assistant forum](https://community.home-assistant.io/t/tool-openwakeword-train-train-your-own-wake-words-locally-tts-examples-real-mic-negatives-onnx-tflite-export/1026289)
- File sizes: Hugging Face API (`paths-info`) and GitHub API, queried on 28/11/2026.

## English voices (round 9)

All voices come from Kokoro-82M (Apache-2.0), revision `f3ff3571`, the engine already in use. The catalog in
`voice/src/assistant_voice/models.py` lists every American, British and Brazilian voice with its size and sha256;
`voice/src/assistant_voice/voices.py` holds the six voices the product offers, with label, language, accent,
gender, the model card grade and the pace each was chosen at. Setup downloads all six. The `voice.install` command
fetches one of them again when its file is missing; `python -m assistant_voice.setup --voice <id>` is a developer
tool that fetches any voice of the engine's table. Every file is checked by size and sha256.

- **Language follows the voice.** The first letter of the id picks it: `a` American English, `b` British English,
  `p` Brazilian Portuguese. Hearing stays Portuguese.
- **English phonemes.** `english_g2p.py` reads the misaki gold and silver lexicons (American or British) and asks
  espeak only for words missing from them. It does not use the misaki English pipeline, because that one downloads a
  spaCy model on first use.
- **Speakable English.** The same rules as Portuguese, in English words: numbers, times (`fourteen thirty`,
  `nine oh five`), percent, versions, tickets, URLs (`dot`, `port`), paths (`slash`), spelled acronyms. Product and
  project names stay as written.
- **Portuguese inside English.** A word with a Portuguese accent mark, the capitalised words after it (`São Paulo`)
  and the session titles are spoken with Portuguese phonemes.
- **Prosody.** Kokoro exposes speed and voice blending (the average of two voice tensors). There is no pitch, energy
  or pause control. Calm delivery comes from the voice choice and a speed of 0.85 to 0.95.
- **Installed and rendered on 2026-11-29.** With the VPN off, the eleven English voices were downloaded and
  checked by size and sha256, and `python -m assistant_voice.measurement.voice_samples --out <folder>` rendered 27
  samples (24 English, 3 Portuguese). An earlier attempt failed the TLS certificate check behind the VPN; checks
  stayed on.
- **Chosen by ear on 2026-11-29.** The product offers the three British voices `bm_daniel` and `bm_george` at pace
  0.95 and `bm_lewis` at 0.92, beside the three Portuguese voices at 1. The other eight English voices were heard and
  left out, and their files and samples were removed. The engine's speed is the voice's pace times the `rate`
  setting, so `rate` 1 sounds like the sample that was chosen. The samples tool now renders only the six offered
  voices at their pace: two English sentences for each British voice and one Portuguese sentence for each
  Portuguese voice.
