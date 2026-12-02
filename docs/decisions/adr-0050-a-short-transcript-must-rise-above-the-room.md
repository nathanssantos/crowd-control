# ADR-0050: a short transcript must rise above the room

- **Status:** accepted. The thresholds wait for the owner's own levels, which the service log now records
- **Date:** 01/12/2026
- **Amends:** [ADR-0037](adr-0037-local-voice.md) (local voice). It adds a check after the transcription; the speech
  detector, the model, the fixed language and the prompt stay as they were.

## Context

The owner speaks Portuguese, with English terms in the middle (skill, tool and product names). A fan runs near the
microphone. The event store holds person captions he never said, from 30/11 to 01/12/2026:

- "Obrigado." at 16:08:24Z and 16:53:17Z on 30/11 (the second was typed into his session), and at 11:26:28Z and
  11:27:00Z on 01/12;
- "A" (16:06:05Z, typed into a terminal), "Rrrr." (18:20:51Z), "Ehm." (11:20:52Z, sent), "Um, shkaltem." and "Pegou
  coisa do pai." (11:21Z);
- "So, how do you start with the problem?" at 15:28:14Z on 01/12, sent to his session, in English. The MacBook's
  built-in microphone took it: the headset was off.

All of them came in with the call open, through the `tap` that listens between turns, while the assistant thought or
waited. From 16:53Z on 30/11, each one came through the built-in microphone: it is the input of the last
`audio_devices_changed` event before it. The two earlier ones have no such event before them.

What was already there:

- the capture runs Apple's voice processing (echo cancellation, noise suppression, gain) on every path: the call, the
  push-to-talk and the wake listening share one capture, and the service always starts it with `voiceProcessing:
  true` (`VOICE_PROCESSING` in the pipeline);
- the speech detector needs 6 voiced frames, 4 in a row, before anything reaches whisper (round of keyboard noise);
- after whisper, loops, foreign letters, annotations and text measured over pure noise drop;
- a listed stock phrase ("Obrigado.", "Tchau.", credit lines) needs 0.08 s of voiced frames per syllable (P26, round
  12). The four thank-yous above came after it, so the room gave them enough voiced frames.

## What was measured

A harness feeds audio files to the real voice engine, with Silero and whisper large, the request prompt with the
owner's skills and terms, and a `tap` like the call (`assistant_voice.measurement.bench_fan`, opt-in, outside the test
run). Nothing is played on the speakers; the speech comes from macOS `say` in four Brazilian voices, rendered to a
temporary folder.

Two microphone profiles:

- **built-in:** full band, a synthetic fan (brown and pink noise, 60 Hz hum, blade flutter) at 4 levels, speech at a
  normal and a quiet level;
- **headset:** 100 to 7,000 Hz, a fan about 10 dB quieter (the microphone is at the mouth), speech at a normal level.

Noise scenes (253 stretches of 20 s): the fan alone, the fan pumping (as noise suppression and gain do), breath,
murmur (a buzz with syllable rhythm), speech played backwards and real speech, both "distant", at 4 levels each.

| Finding | Value |
|---|---|
| Fan alone, pumped fan, breath, room silence | never opened the detector, on either microphone |
| Whisper on the fan with no detector (84 clips of 0.8 to 2.4 s) | only ".", "E aí" and "*sad*", which the old rules already drop |
| Murmur and distant speech | opened it, and whisper wrote 125 texts: "Uh-huh.", "Sim.", "Obrigado.", "Boop.", whole sentences |
| `no_speech_prob` of the server | 0 on every clip, speech or noise |
| `avg_logprob` | noise from -1.0 to 0, the same range as speech |
| Speech probability of the voiced frames | 0.7 to 0.97 for murmur and distant speech, the same as speech |
| Level of the voiced frames over the room floor | real speech at a normal level: 7.6 dB and up on the built-in microphone with the fan up to the third level, 18.1 dB and up on the headset |

So a steady fan is not what writes the text. A voice-like sound in the room is: a murmur, a voice from another room, a
video. The detector and whisper both take it as speech, and whisper's own confidence does not tell it apart. What
tells it apart is how far it rises above the room, and only while it is quieter than the owner. A voice as loud as his
own cannot be told apart by level.

## Decision

1. **The engine measures the evidence of each utterance** (`speech_evidence.py`): the voiced frames, their mean speech
   probability, their mean level, and the room floor, the 20th percentile of the level of the quiet frames in the 3 s
   before the utterance. A steady fan raises the floor. Without quiet frames before the speech, the floor is unknown.
2. **A transcript must rise above the room** (`faint_speech.py`, reason `faintSpeech`): a transcript of up to 6
   syllables needs its voiced frames 7 dB over the floor; any transcript needs 4 dB. With the floor unknown, nothing
   drops. The words do not matter: the same rule holds for "Obrigado.", "Sim.", an English term or a whole sentence in
   English. A thank-you said clearly passes.
3. **Every utterance writes one line in the service log**, with the evidence: `voice heard` with the length of the text,
   or `voice dropped` with the reason and the text. That is how the thresholds get tuned on the owner's own levels.
4. **Nothing changes in the transcription.** The language stays fixed at `pt`, and the prompt keeps the owner's terms:
   both are what keep his English terms right (ADR-0037, item 8).

## The trade

On the harness, with the guard (each speech scene is one phrase in one voice; it passes when it is delivered):

| Scenes | Before | After |
|---|---|---|
| Texts whisper wrote over noise | 125 | 77 |
| Texts over murmur | 44 | 16 |
| "Obrigado." over noise | 3 | 0 |
| Headset, normal speech, short replies / mixed requests | 91/96 / 84/84 | 91/96 / 84/84 |
| Built-in, normal speech, fan levels 1 to 3, short / mixed | 88/96 / 84/84 | 88/96 / 84/84 |
| Built-in, normal speech, strongest fan, short / mixed | 24/32 / 28/28 | 17/32 / 24/28 |
| Built-in, quiet speech, fan levels 1 and 2, short / mixed | 56/64 / 55/56 | 54/64 / 54/56 |
| Built-in, quiet speech, fan levels 3 and 4, short / mixed | 35/53 / 44/52 | 7/53 / 22/52 |

- What still passes from the noise is a sound almost as loud as speech.
- Normal speech loses nothing, on either microphone, with the fan up to the third level. That covers every reply the
  owner named ("Sim", "Pode", "Segue", "Ok, perfeito. Bom saber.", "Tá, tudo bem, entendi agora.", "pergunta
  novamente") and the mixed requests ("Roda o workflow-loop na review.", "Faz o merge do PR e o deploy.", "Abre o
  Claude Code.").
- Speech within about 7 dB of the fan loses: quiet speech next to a strong fan, or normal speech next to the strongest
  one. Whisper already got many of those wrong before.
- The misses before the guard (2 to 8 per group) are whisper's: a synthetic voice whose "Sim." it writes as "Hmm.",
  for example.

The harness runs with `voice/scripts/uv.sh run python -m assistant_voice.measurement.bench_fan <noise|speech|direct>
--label <name>` and writes `.local/assistant-work/results/fan-<step>-<name>.json`. It takes about 7 minutes for the
noise and 20 for the speech.

## Rejected

- **Whisper's confidence** (`no_speech_prob`, `avg_logprob`): the first is always 0 on this server, the second
  overlaps.
- **Rejecting by language, or forcing another one:** the owner mixes English into Portuguese, and the detected
  language calls short speech other languages (round of keyboard noise). The language is already fixed at `pt`.
- **A longer list of stock phrases:** it would ban words the owner says, and the false phrases are not only stock
  phrases.
- **More noise suppression on the capture:** voice processing already runs on every path, and the fan alone never
  opened the detector. The sounds that pass are voice-like, which a noise suppressor keeps on purpose.
- **A stricter speech detector:** murmur and distant speech reach the same speech probability as the owner.

## Consequences

- The live cases cannot be replayed: their audio was not kept. Whether they fall under the line is read in the service
  log the next time one happens.
- If voice processing pushes the floor far below the room, the ratio grows for every sound, and the rule weakens. The
  log shows it: a false caption with a large `snr`.
- A voice as loud as the owner's still becomes a message. That needs a different signal, such as the owner's own level
  or his voice, and it is not decided here.

## Amendment (02/12/2026): a subtitle credit at the end of a real sentence

A long request from the owner reached his session as "… com um X do lado para remover. Legenda por Sônia Ruberti".
He never said the last sentence. Whisper writes these subtitle credits over the silence at the end of an utterance. The
rules above judge the whole utterance, and a real sentence carried this one through.

1. **The engine cuts a subtitle credit that ends the utterance** (`subtitle_credit.py`), right after the large
   whisper, before every other check. It only looks at whole sentences at the end, after a `.`, `!`, `?` or `…`. The
   match ignores case and accents.
2. **The list is short and explicit:** a subtitle word (legenda, legendas, legendado, legendagem, transcrição e
   legendas, tradução e legendas, subtítulos, subtitulado, subtitles, captions, sous-titres, sous-titrage,
   Untertitel, Untertitelung) followed by `por`, `pela`, `pelo`, `by`, `par`, `von` or `:` and a name of up to four
   words. Plus a few fixed lines: "Legenda Adriana Zanotto", "Untertitel der Amara.org-Community", "Untertitel im
   Auftrag des ZDF", "Obrigado por assistir", "Inscreva-se no canal", "Se inscreva no canal", "Thanks for watching",
   "Thank you for watching", "Merci d'avoir regardé", "Vielen Dank fürs Zuschauen".
3. **A sentence that only mentions a caption stays:** "A legenda do botão está errada.", "Legenda por favor." and a
   credit in the middle of the text are not cut.
4. **A credit that is the whole utterance drops** with the reason `subtitleCredit`, whatever the voice. Unlike
   "Obrigado.", nobody dictates a subtitle credit to the assistant.
5. **The service log says only the length of the cut**, in the `voice heard` line. The event carries it as
   `strippedTailCharacters`. The cut words never reach the log.
