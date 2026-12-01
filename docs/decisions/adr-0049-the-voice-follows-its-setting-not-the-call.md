# ADR-0049: the voice follows its setting, the call only drives the microphone

- **Status:** accepted. How it feels in a real call is for the attended session
- **Date:** 01/12/2026

## Context

The event store of 01/12/2026 holds two cases from one morning:

- At 11:12:56Z the owner asked by voice with the call open. At 11:13:06Z a tap on the call hung up. The answer arrived
  at 11:15:19Z with `conversation: 'asleep'` and `muted: true`, and its caption has `voiced: 0, cut: true`: it was never
  spoken. A hang-up cut the running turn, so its answer only reached the caption.
- At 11:13:05Z the owner said a sentence while the turn was thinking, and a tap at 11:13:05.933Z hung up. At 11:15:33Z
  the status said `hearingWhileThinking: true`, and a tap at 11:15:38Z hung up again. Nothing of what he said became a
  message. The press of a tap dropped the listening tap that was capturing his speech (`ptt.cancel`) before the
  runtime could tell it was a tap.

The owner decided:

- with the voice on, the assistant speaks, with the call open or not. The call governs only the microphone;
- one click on the speaker of the face turns the voice on and off. An arrow beside it opens the "Volume e voz" panel.
  The setting is independent of the volume, persists, and reaches every window. Turning it off while it speaks stops
  that speech;
- what he said before hanging up becomes a message, in every phase, also while the assistant thinks. Only real speech.

## Decision

1. **Speech follows the voice setting only.** An answer is spoken when `voiceOn` is on and `speechVolume` is above zero
   (`speaksAloud`), never because a call is open. Hanging up (a tap, a quick press, a closing phrase, the silence of
   the conversation) ends the listening: it does not cut the running turn, and it does not stop the speech in
   progress. This holds for an answer of the root conversation and of a project conversation, and for every runtime
   of ADR-0046, whose background answers are already spoken in their project's voice. Calar, Parar, the stop phrases,
   "fica quieto", a new request said over the voice and the mute route keep silencing as before, and they now also stop
   an announcement in progress (a voice sample, a line of the service). Before, they reported rest while the
   announcement kept playing, and the next phrase was taken as the assistant's own voice and ignored.
2. **A press over the speech waits for a tap to pass before it silences.** A press while the assistant speaks lowers
   the voice at once (`duck`). Held past a tap (`TAP_MS`, 350 ms), it silences the answer, as before. Released before,
   it is a tap: the voice comes back up, the answer goes on, and the call opens or hangs up.
3. **The speaker of the face is a split control.** The speaker is a switch named "Voz" (`role="switch"`,
   `aria-checked`) that turns `voiceOn` on and off with one click, Space or Enter. It shows the speaker with a slash
   whenever nothing is spoken (voice off or volume at zero). The arrow beside it, named "Volume e voz", with
   `aria-expanded` and `aria-controls`, opens and closes the panel (volume, speech rate, input and output). The setting
   is the existing `voiceOn` of the settings registry (ADR-0040): the service keeps it, every window and face reads
   it, and changing it never touches `speechVolume`, so turning the voice back on brings back the same volume. Turning
   it off while an answer is spoken stops that runtime's speech, and the rest of the answer stays in the caption.
4. **Speech said before a hang-up is a message in every phase.** A press during a call closes the listening tap with
   `ptt.close` when the person is speaking, instead of dropping it, so that speech is transcribed. When the press turns
   out to be a tap that hangs up, the transcript arrives after the hang-up and is taken because its audio ended before
   it (plus `HANG_UP_AUDIO_SLACK_MS`, as before). It goes to the same runtime: while a turn runs, it waits for it
   (queued, or typed ahead into the project conversation) and is sent as the next message. Only real speech counts:
   the voice process drops audio with too little voice, and an empty or noise transcript sends nothing.

## Alternatives set aside

- **Keep hanging up as a way to silence.** The owner hung up to stop listening, not to lose the answer. Calar already
  silences.
- **Tell the pipeline about a press only after a tap passes.** It would keep the listening tap open, but every real
  hold would lose its first 350 ms of speech.
- **A new setting for "speak outside the call".** `voiceOn` already says whether it speaks; a second switch would
  make the call govern speech again.
- **One button that toggles on a click and opens the panel on a long press.** The owner chose the split button, which
  the keyboard and the screen reader reach as two plain controls.

## Consequences

- A tap that hangs up while it speaks no longer silences it. To silence, Calar.
- During the first 350 ms of a held press over the speech, the voice keeps playing, lowered.
- A press that is a real hold over speech the person was already saying sends that speech as one message and the hold
  as another. While a turn runs, both wait for it and go together; with no turn running, the first starts a turn and
  the second waits for it.
- The volume panel still has its own "Voz" button beside the slider, the same setting as the speaker.
