# Crowd Control voice process — protocol

Protocol version **1**. The voice process is a long-running Python process. It hears through the helper's
`capture.sock`, speaks through the helper's `playback.sock` (`native/helper/PROTOCOL.md`), and talks to the service over
its own Unix socket. It never sends commands to the helper: the service owns the helper's `control.sock` (start and stop
the capture, `play.stop`, duck, voice processing).

## Starting it

```
voice/scripts/uv.sh run python -m assistant_voice.process.main \
  --data-dir <folder> --helper-dir <helper data folder> --owner-pid <service pid>
```

- It creates `<data-dir>/voice.sock` (mode 0600) and prints `voice.sock=<path>` once the socket listens.
- It exits when `--owner-pid` exits, on `voice.quit`, and on SIGTERM, SIGINT or SIGHUP. It stops its whisper servers.
- Each `whisper-server` runs under a small watchdog (`/bin/sh`) that reads a pipe from the voice process. When the voice
  process dies, even by SIGKILL, the pipe closes and the watchdog kills the server. No orphan stays behind.
- `ASSISTANT_VOICE_MODELS` points to the models folder (default `.local/assistant-models` of the checkout).
- It connects to `<helper-dir>/capture.sock` and keeps retrying every 0.2 s, so the helper can start before or after it,
  and restart. The service must start the capture only after `audio.capture` says `connected: true`: the helper drops
  audio that has no client.
- On start it loads the VAD at once, and the small whisper and Kokoro in the background (`model.state` events). The
  large whisper loads on demand.

## Framing

Newline-delimited JSON, UTF-8, on `voice.sock`, the same shapes as the helper's control socket. Any number of clients;
every client receives every event; every command answers exactly once, on its own connection.

```json
{"id": "c1", "command": "speak", "params": {"text": "O build passou."}}
{"id": "c1", "ok": true, "result": {"id": "4f2a9c01b7de"}}
{"id": "c1", "ok": false, "error": {"code": "param.invalid", "message": "…", "param": "text"}}
{"event": "wake", "at": 1795886626950, "data": {"phrase": "ei Vega", "…": "…"}}
```

- `at` and every `…At` field are Unix epoch milliseconds. Audio times (`audioAt`, `audioStartAt`, `audioEndAt`) are
  estimated from when the capture bytes arrived.
- Lines are limited to 1 MiB.

## Commands

| Command | Params | Result |
|---|---|---|
| `voice.hello` | — | `protocolVersion`, `pid`, `models` {`vad`, `whisperSmall`, `whisperLarge`, `kokoro`: `loading`/`ready`/`unloaded`/`failed`}, `settings`, `wakeListening`, `wakeDiagnosticsUntilAt` (epoch ms, or null when off), `captureConnected`, `children` [{`model`, `pid`}]: the watchdog and the `whisper-server` of each loaded whisper |
| `configure` | any of the settings below | `settings`. Applies at once, without restart. Unknown or invalid fields fail with `param.invalid`, change nothing, and also emit the event `error` with `code: configure.refused` and the `field` |
| `wake.diagnose` | `enabled` bool | `enabled`, `untilAt` (epoch ms, or null). While on, every speech heard by wake listening comes out as `wake.heard`. Off by default; it turns itself off 5 minutes after it was turned on (`wake.diagnostics` with `reason: expired`). Sending `true` again starts the 5 minutes over. Nothing of it is written to disk |
| `wake.set` | `enabled` bool | `wakeListening`. Off by default: until the service turns it on, speech that is not push-to-talk is not transcribed |
| `ptt.open` | `id` (optional), `glossary` (optional list of words for this utterance only, such as code terms), `mode` (`hold`, the default, or `tap`), `timeoutSeconds` (tap only, default 8), `endOfSpeechMs` (tap only: the closing silence for this utterance, 400 to 3000 ms, for example a short one while an answer to an authorization is awaited), `continuation` (optional bool: true when this tap continues a request the person already started; then an utterance made only of filler sounds the whisper spells as `Um.`, `Eta.`, `Hmm.` is dropped with `fillerOnly` instead of joining the request) | `id`, `mode`. Starts recording everything from the capture, with no wake phrase. Starts loading the large whisper. **`hold`** (press and release): it records until `ptt.close`. **`tap`**: it ends by itself when the person stops speaking (400 ms of silence), with `ptt.closed` and the `utterance`; with no speech before `timeoutSeconds`, it ends with `ptt.closed` (`timeout`) and no utterance; it never records more than 60 s. `ptt.close` and `ptt.cancel` also end a tap. Fails with `ptt.alreadyOpen` |
| `ptt.close` | — | `id`. The `utterance` event follows. On a tap the person is still speaking in, it sends only that speech, as the tap would have at its end, and the detector starts fresh, so the rest of that speech is never heard again (the open announced speech ends with `speech.ended`, `voiced: false`). Fails with `ptt.notOpen` |
| `ptt.cancel` | — | `id` of the cancelled one, or null |
| `capture.reset` | — | `reset: true`. A new capture starts: the detector forgets the speech it had open, so the next speech starts fresh. An announced speech still open ends with `speech.ended` (`voiced: false`). The service sends it before every `capture.start`, because the capture socket stays connected across captures |
| `speak` | `text` (1 to 4000 characters), `id` (optional), `voice` (optional, for this speech only, such as a preview: it speaks at that voice's `pace`), `rate` (optional, 0.7 to 1.3, for this speech only: it overrides the `rate` setting) | `id`. Queued behind the current speech. A `voice` outside `voices.list` fails with `param.invalid` (unknown voice). A `rate` out of range fails with `param.invalid` (`param: rate`); it is never clamped |
| `voices.list` | — | `voices`: the six voices the product offers, `pm_alex`, `pm_santa`, `pf_dora`, `bm_daniel`, `bm_george`, `bm_lewis` [{`id`, `label`, `language` (`en-GB`, `pt-BR`), `accent`, `gender`, `grade` (the Kokoro model card grade, null for the Portuguese voices), `installed` bool, `sizeBytes`, `pace` (the speed the voice was chosen at: 0.95 for `bm_daniel` and `bm_george`, 0.92 for `bm_lewis`, 1 for the Portuguese voices)}]. Setup installs all six; other voices of the engine are not offered |
| `voice.install` | `id` (a voice of `voices.list`; any other id fails with `param.invalid`, unknown voice) | `id`, `installed` (as it was before). Downloads the voice file (about 0.5 MB) from the pinned Kokoro revision in the background and checks its size and sha256. Then `voice.installed` follows, or `error` with `code: voice.installFailed` (`reason`: `tls` when a certificate check failed, `checksum` when the file's size or sha256 does not match, `network` when the connection failed or broke; `tls: true` also stays on a certificate failure for now: checks never turn off). Only on the person's action, never on its own |
| `speak.stop` | — | `stopped`: the ids of the current and queued speeches. The service sends `play.stop` to the helper too: this only stops synthesis and closes the stream |
| `playback.timing` | `speech`, `audibleFromUptimeNs`, `audibleUntilUptimeNs` (either optional) | `corrected` bool. The service forwards the helper's `play.started`/`play.finished` timing so the overlap uses the helper's clock instead of the estimate |
| `model.load` | `model`: `whisperLarge` or `whisperSmall` | `model`, `state`. Loads in the background |
| `model.unload` | `model` | `model`, `unloaded` (false while it is transcribing or not loaded), `state` |
| `voice.quit` | — | `quitting: true` |

### Settings

| Field | Default | Meaning |
|---|---|---|
| `name` | `TARS` | The assistant's name. Changing it changes the phrases and every prompt at once |
| `wakePhrases` | `["ei {nome}", "oi {nome}", "ô {nome}"]` | **Templates, never phrases with the name written in:** each holds `{nome}`, and the name travels apart in `name`; a phrase without `{nome}` is refused |
| `glossary` | `[]` | Extra words for every transcription, first in the prompt. One exception: a short utterance (1.5 s or less) that starts and ends in quiet, in which wake listening found no phrase and which is not only a reply word (`ok`, `sim`, `tá`...), is transcribed a second time with only the wake phrases as prompt (`Ei, TARS. Oi, TARS. Ô, TARS.`), and wakes only when that second text is exactly one phrase |
| `skills` | `[]` | Skill names, as written (`workflow-loop`). Put the skills of the project in focus first |
| `projects` | `[]` | Project names (`web-port`, `crowd-control`) |
| `sessions` | `[]` | Session titles. They go into the prompt, but are never spoken as English |
| `focusProject` | `""` | The project in focus: it goes first in the prompt |
| `language` | `pt` | The transcription language |
| `voice` | `pm_alex` | Any id of `voices.list`; any other id is refused as an unknown voice. The speech language follows the voice: `a…` American English, `b…` British English, `p…` Brazilian Portuguese. A voice not on disk fails each `speak` with `error` `voice.notInstalled`. Hearing stays Portuguese whatever the voice. With an English voice, Portuguese words and the `sessions` titles are spoken with Portuguese sounds; with a Portuguese voice, the English terms are spoken with English sounds |
| `playbackSampleRate` | `16000` | `24000` only when the helper's `helper.hello` lists it in `playbackSampleRates` |
| `playbackHeader` | `true` | Every stream starts with `CCPCM/1 rate=<rate> speech=<id>`, at both rates, so the helper's `play.*` events carry the speech id. `false` only for a helper whose `hello` has no `playbackSampleRates`: then the stream is raw 16 kHz, and 24 kHz is refused |
| `echoCancelled` | `false` | Whether the helper's voice processing is on. It only travels in `speech.overAssistant` |
| `followUpSeconds` | `6` | How long after a phrase said alone the next speech counts as the request |
| `endOfSpeechMs` | `1000` | The silence (400 to 3000 ms) that closes an utterance in a conversation: a tap, a push-to-talk and the speech after a phrase said alone. Wake listening and speech over the assistant close after 400 ms |
| `rate` | `1` | The speech rate, 0.7 to 1.3 (below 1 is slower). The engine's speed is the voice's `pace` times `rate`, so `rate` 1 sounds like the voice's sample; across the six voices the engine's speed goes from 0.644 (`bm_lewis` at 0.7) to 1.3 (a Portuguese voice at 1.3). Out of range fails with `param.invalid`, never clamped. A change applies from the next sentence, also in a speech already playing |
| `largeIdleSeconds` | `90` | The large whisper unloads after this long unused |

## Events

| Event | Data | When |
|---|---|---|
| `voice.installed` | `id`, `sizeBytes`, `downloaded` (false when the file was already on disk and only checked) | The voice of a `voice.install` is on disk and verified |
| `model.state` | `model`, `state`, `loadSeconds` (ready), `reason` (`idle`, `command`, `quit`), `error` (failed) | A model changed state |
| `audio.capture` | `connected`, `path` | The capture socket connected or went away |
| `speech.overAssistant` | `speechId`, `audioAt`, `echoCancelled` | Speech started while the assistant's voice was sounding (plus 0.3 s of echo). Sent at once, before any transcription, so the service can duck. Without echo cancellation, the assistant's own voice also fires it |
| `speech.started` | `audioAt`, `overAssistant` | Speech started while the process is attending: push-to-talk open, waiting for the request after a phrase, or over the assistant. Not sent while it only listens for the phrase |
| `speech.ended` | `audioStartAt`, `audioEndAt`, `voiced` | The speech announced by `speech.started` ended (400 ms of silence). `voiced: false` when the detector opened on something that is not speech (too few voiced frames): nothing is transcribed |
| `ptt.closed` | `id`, `reason` (`speechEnded`, `timeout`, `maximumLength`) | A tap ended by itself. With `speechEnded` and `maximumLength`, the `utterance` with the same `id` follows |
| `wake.heard` | `outcome` (`woke`; `noWakePhrase`: the small whisper wrote no wake phrase; `tooLittleVoice`: the detector threw the sound away before any transcription), `text` (what the small whisper wrote, null for `tooLittleVoice`), `lonePhraseText` (the second transcription of a short utterance, with only the phrases as prompt; null when there was none), `seconds`, `audioStartAt`, `audioEndAt` | Only while `wake.diagnose` is on, for speech outside a push-to-talk and outside the conversation window |
| `wake.diagnostics` | `enabled: false`, `reason: expired` | The diagnostics turned themselves off |
| `wake` | `phrase`, `text` (what the small whisper heard), `heard`, `confidence` (0 to 1), `audioStartAt`, `audioEndAt`, `overAssistant`, `utteranceId` (when the request came in the same breath), `awaitingRequestUntil` (when the phrase came alone), `source` (`wake`, `followUp`, `pushToTalk`: where the phrase was heard) | A wake phrase was found in the transcription. The transcription itself is the check. Inside a conversation or a push-to-talk, a speech that is only the phrase is reported as a `wake` too |
| `utterance` | `id`, `text` (corrected), `rawText` (as the whisper wrote it), `corrections` [{`heard`, `term`, `rule`}], `source` (`wake`, `followUp`, `pushToTalk`), `audioStartAt`, `audioEndAt`, `overlappedOwnSpeech`, `model`, `strippedTailCharacters`, `evidence` | A request, transcribed by the large whisper. A wake phrase at its start is stripped, in every source. A subtitle credit whisper wrote as the last sentence ("Legenda por …", "Legendas pela comunidade Amara.org") is cut from `text` and `rawText`; `strippedTailCharacters` is its length, 0 when nothing was cut. A push-to-talk always ends with an `utterance` or an `utterance.dropped`. `evidence` is {`voicedFrames`, `speechProbability`, `levelDb`, `floorDb`, `snrDb`}: the voiced frames of the utterance, their mean speech probability and level, and the room floor of the 3 s before it (`null` when no quiet audio came before) |
| `utterance.dropped` | `id`, `source`, `reason` (`wakePhraseOnly`, `interjectionOnly`, `empty`, `littleVoice`, `repetitionLoop`, `foreignLanguage`, `notSpeech`, `fillerOnly`, `phantomPhrase`, `faintSpeech`, `subtitleCredit`), `rawText`, `evidence` | What was said is not a request. Sent for every push-to-talk without a request, for every `phantomPhrase`, `faintSpeech` and `subtitleCredit` in any source, and when a request promised by `wake.utteranceId` turned out to be only the phrase. A follow-up made only of interjections is dropped without an event |
| `speak.started` | `id`, `sampleRate` | The first audio of a speech was written to `playback.sock` |
| `speak.sentence` | `id`, `index`, `text` (the original, for the caption), `spoken` (what the voice said), `seconds` | One sentence was written |
| `speak.finished` | `id`, `reason` (`done`, `stopped`, `failed`), `playsUntil` | All audio was written, or the speech stopped. The helper's `play.finished` says when it was heard |
| `error` | `code` (`transcription.failed`, `speech.failed`, `configure.refused`), `message`, and `source`, `speechId` or `field` | Something failed; the process keeps running |

## Rules

- **Confidence.** 1.0 when the phrase is heard as configured. Each tolerance lowers it: an interjection written another
  way (−0.1), the interjection glued to the name (−0.1), the name a letter off or with an inserted vowel (−0.15), the
  interjection missing at the start (−0.25).
- **When an utterance ends.** Inside a conversation (a tap, a push-to-talk, the speech after a phrase said alone) an
  utterance closes after `endOfSpeechMs` of silence, so a pause to think does not cut the sentence. Three cases stay
  quick, at 400 ms: wake listening (the phrase keeps its timing), speech that starts over the assistant's own voice (a
  stop or an interruption), and a tap opened with its own `endOfSpeechMs` (the service passes a short one while it
  waits for a yes or a no). Whether a stretch started over the
  assistant is decided when it starts.
- **Noise is not speech.** An utterance counts only with at least 6 voiced frames (192 ms with speech probability at
  or above 0.5) and a run of at least 4 in a row (128 ms). Key clicks and thumps open the detector for a frame or two
  and never pass. A push-to-talk with less voice than that is dropped before the whisper (`littleVoice`), and a `tap`
  sends the whisper only its speech, never the wait before it.
- **Invented text is not a request.** After the whisper, a transcript is dropped when it loops (the same span three or
  more times, at least 6 words, or a compression ratio above 2.4: `repetitionLoop`), when 40% or more of its words have
  letters outside Portuguese and English (`foreignLanguage`), or when it is only an annotation (`*music*`, `[Música]`) or
  a text measured over pure noise ("ENDE", "END", "So,", "Se inscreva no canal…": `notSpeech`).
- **A stock phrase needs a voice to carry it.** Over noise, whisper writes stock phrases: "Obrigado.", "Obrigada.",
  "Muito obrigado.", "Obrigado por assistir.", "Legendas pela comunidade Amara.org", "Tchau.", "Valeu.", "Thank you.",
  "Thanks for watching." and others (the list is `voice/src/assistant_voice/phantom_phrases.py`). When the request is
  exactly one of them (case, punctuation and accents ignored), it passes only if the stretch had at least 7 voiced
  frames and 0.08 s of voiced frames for each syllable of the whole transcript. A voiced frame is one with speech
  probability at or above 0.5, counted only inside the audio sent to whisper. Otherwise it is dropped with
  `phantomPhrase`, in every source. "Obrigado." needs 10 voiced frames (0.32 s); a clear "Obrigado" has 15 or more.
  The same words inside a longer request are never touched.
- **A request is what comes after the phrase.** The phrase is stripped from the front of every transcript (after
  leading interjections such as "hum" or "ou"), in any of its tolerated spellings: "Ei", "E", "E aí", "Em", "OK", "Hey"
  for "ei"; "Ô", "O", "Oh", "Ou", "Ao", "Opa" for "ô"; and the name as the tolerance allows. If nothing is left, or only
  interjections ("e aí", "oi", "ô", "opa", "hum", "eita"…), there is no request: a lone phrase is a `wake` and nothing
  else. Words that can be a reply ("tá", "ok", "sim", "não", "isso", "pode", "vai", "manda", "é") are never dropped, and
  "E aí, tudo certo?" passes. Inside a conversation or a push-to-talk, the name alone at the start ("Vega, abre o loop")
  is kept in the request.
- **One breath.** "ei Vega, abre o loop" gives one `wake` and one `utterance` with `text: "abre o loop"`. The large
  whisper transcribes the whole utterance again, and the phrase is stripped from its text; when the large whisper loses
  the phrase, the request comes from the small one.
- **Overlap.** The process knows when its own voice sounds because it wrote the audio: from the first byte, at real
  time, queued after any speech still playing, cut by `speak.stop`. `playback.timing` replaces the estimate with the
  helper's own times.
- **Large whisper.** Loaded on demand: on `ptt.open`, after a phrase said alone, and when a request needs it. Unloaded
  after `largeIdleSeconds` unused. The small whisper stays loaded for the phrase.
- **Vocabulary.** Every request is transcribed with a prompt built from the vocabulary, cut at 700 characters (the
  measured best): the push-to-talk `glossary`, the name, `glossary`, the project in focus and the other projects,
  `skills` in the order given, `sessions`, then the shipped development terms
  (`voice/src/assistant_voice/data/development_terms.txt`). The language stays `pt`: automatic detection switched
  sentences to other languages.
- **Correction.** After the transcription, a near miss comes back to its vocabulary term, and the utterance lists it in
  `corrections` with its `rule`: `joinedSpelling` (the same letters with other breaks: "work flow loop" → `workflow-loop`),
  `soundAlike` (sounds the same after normalizing; never a word with a Portuguese accent, never another vocabulary term,
  never with an extra word) and `contextAlias` (a measured confusion, such as "lobby" → `loop`, only after a command verb).
  The wake phrase is never corrected.
- **Speaking.** The voice says text in a speakable form (`workflow-loop` → "workflow loop", `ABC-123`, `PR #480`, paths,
  URLs, versions, times, percentages) and the vocabulary terms with English sounds, inside the Portuguese sentence. The
  caption (`speak.sentence.text`) keeps the original. The name is never spelled out letter by letter.
- **Audio format.** Capture is s16le, 16 kHz, mono. Speech is written at `playbackSampleRate`, s16le, mono.

## Error codes

`request.invalidJSON`, `request.missingCommand`, `request.invalidParams`, `request.lineTooLong`, `command.unknown`,
`param.missing`, `param.invalid`, `ptt.alreadyOpen`, `ptt.notOpen`, `internal`.
