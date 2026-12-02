# ADR-0056: the helper keeps its voice engine between captures

- **Status:** accepted. Built-in microphone measured on 02/12/2026; the Bluetooth headset is for the attended session
- **Date:** 02/12/2026
- **Amends:** [ADR-0047](adr-0047-follow-the-default-audio-devices.md) (follow the default audio devices). The devices,
  the waits and the rebuilds stay as they were. What changes is what happens to the voice engine when a capture ends.

## Context

The owner said: "When I tap the call button, or hold it, and start talking, the first words I say are not transcribed
most of the time. It seems it has not started capturing yet. It is worse with the headset, but it happens without it
too."

Each press with the microphone closed starts a capture, and each capture built a new `AVAudioEngine` with voice
processing. The service log of 01–02/12/2026 has the time from `capture.start` to the first sound: 1,050 to 2,415 ms
on the built-in microphone, 1,430 to 2,981 ms on the JBL headset. Everything said before that is lost.

Measured on this machine on 02/12/2026, built-in microphone and speakers, outside the service:

| Step of a capture start | Time |
|---|---|
| `setVoiceProcessingEnabled(true)` on a new engine | 390 to 2,000 ms, usually 850 ms |
| `engine.start()` of an engine whose voice processing is already on | 45 to 130 ms |
| First buffer after the start | about 105 ms more (the tap's buffer; the audio itself is not lost) |
| The same engine without voice processing, from scratch to the first buffer | 270 ms |
| The same voice engine, stopped and started again | 60 to 90 ms to start, 170 to 220 ms to the first buffer, even right after the stop |

So almost all the start went into turning on the voice unit, once per press. Two more facts:

- A stopped engine whose voice processing is on holds nothing: the input device is not running, Core Audio does not
  list the process as an input user, and no other process sees it. Turning voice processing on without starting the
  engine does not run the input or the output either.
- Turning the voice unit on, and disposing of it, each drops every other output of the device twice for about 0.3 s,
  also in another process. Each press did both, so music or speech playing on the Mac dropped four times per press.

## Decision

1. **A capture that ends keeps its voice engine, stopped.** When the capture stops on the devices it was built on and
   macOS did not stop the engine, the helper stops the engine as before (the microphone closes, the taps go) but keeps
   the engine object with its voice processing on.
2. **The next capture restarts the kept engine** when the device choice is the same (the same defaults and the same
   preferred devices). It installs the taps again and starts it, without the wait for the devices to settle. If the
   kept engine does not start or delivers nothing, the helper drops it and builds a new one, as before.
3. **Anything else drops it.** A rebuild after a device change, a choice of other devices, a failed start and the
   helper's exit all release the kept engine. A capture that starts on other devices builds a new engine, which is kept
   in turn.
4. **The start says which engine it used.** `capture.start` reports `firstAudio.engine` (`kept` or `built`), and the
   service log line ends with "kept engine" or "new engine".
5. **The face shows "listening" only once the audio flows** (the owner's choice of 02/12/2026). Between a press and
   the first captured audio the face keeps the look it had before (idle, thinking, speaking), and it switches to
   listening when the capture delivers. No new visual: only the timing changes, and the press and tap gestures stay as
   they were. The pipeline emits `capture_flowing` (a voice event every face hears) when its capture starts
   delivering, that is when `capture.start` answers after the first sound, and when it stops; a pipeline also answers
   `captureFlowing()` for the face that asks later. A pipeline that does not report it (the scripted voice) keeps the
   old timing. A capture that fails to start goes through the existing failure handling. An open call keeps showing
   "conversa aberta" at the tap, as before: that look is not the listening state.
6. **`pnpm helper:start:probe`** times the start on the real default devices, outside the service: the first press,
   six more, and two presses 0.3 s apart. For each it reports the time to the answer, the moment the first captured
   sample was heard (`audioFromMs`, measured from the command), and checks that the microphone is released between
   presses. It plays no sound and is not part of any gate.

## Results

`pnpm helper:start:probe`, built-in microphone, 02/12/2026:

| Press | Before: audio from | After: audio from |
|---|---|---|
| First after the helper starts | 1,233 ms | 1,105 ms (new engine) |
| Later presses, median of 5 | 1,031 ms | 89 ms (kept engine) |
| A press 0.3 s after the last one ended | 1,893 ms | 86 ms |

The microphone was released after every press in both runs. With a silent stream playing in another process, the
presses of one run dropped its output 16 times before and 4 times after (twice when the first engine was built,
twice when the helper exited).

## Alternatives

- **Keep the capture running, without sending audio, while a press is likely** (the face visible, the pointer over
  the call button). It would remove the start entirely, also the headset's switch to its call profile. It keeps the
  microphone open: the orange dot stays on, and a Bluetooth headset stays in its call profile, which lowers music to
  call quality and can pause media. That is the owner's call, not this decision's.
- **Keep a rolling pre-roll from a running engine** and prepend it to the press. The same cost: the microphone stays
  open.
- **Prepare the voice engine when the helper starts**, before the first press. It would make the first press fast too,
  and it opens no device. It drops the sound of every app on the device twice for 0.3 s at a moment the person did
  nothing (the helper starts with the service). Left as an option for the owner.
- **Capture without voice processing until the voice unit is ready.** Faster to start (270 ms), but the first second
  would have no echo cancellation while the assistant speaks, and the switch between engines opens a gap.

## Consequences

- From the second press on, a press loses about 0.1 s on the built-in microphone instead of about 1 s. The first press
  after the helper starts, and the first after a change of devices, still build the engine.
- With the headset, the switch to the call profile still happens at each press, because the microphone closes between
  presses. What the kept engine saves there, and whether a stopped engine lets the headset go back to its music profile
  as before, is for the attended session.
- The helper holds one stopped voice engine while idle. It runs no device and claims no microphone.
- With the headset, the face stays in its previous look for the one to three seconds the call profile takes, so the
  person sees when to start speaking.
