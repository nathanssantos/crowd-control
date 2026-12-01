# ADR-0053: a held sentence waits for its transcript

- **Status:** accepted
- **Date:** 01/12/2026
- **Amends:** [ADR-0049](adr-0049-the-voice-follows-its-setting-not-the-call.md) (the voice follows its setting). The
  press, the tap and the speech said before a hang-up stay as they were. What changes is how long the runtime waits for
  the transcript of a hold, what the face shows meanwhile, what happens to a transcript that comes too late, and how much
  audio a hold can hold.

## Context

On 01/12/2026 the owner held the call button of the compact circle for one long sentence, twice. Nothing happened:
no preview, no message, no line.

The event store and the service log (UTC) show:

| Hold | Held | Release to rest | Service log |
|---|---|---|---|
| 22:12:34.984 to 22:13:17.278 | 42 s | 2.87 s, no preview | `voice heard (pushToTalk): 525 characters` |
| 22:14:28.620 to 22:15:17.382 | 49 s | 2.53 s, no preview | `voice heard (pushToTalk): 620 characters` |
| 22:11:15.067 to 22:11:33.533 | 18 s | 1.09 s, preview in that status | worked |
| 22:06:28.156 to 22:06:43.137 | 15 s | 1.03 s, preview in that status | worked |

Every hold that worked rested about 1 s after the release, and the status of that rest already carried the preview: the
transcript had arrived. The two long ones rested without a preview, and their transcripts reached the service later.
The circle sends the same press and release as the panel (one `CallButton`, one `useTalkPress`, with the pointer
captured on the press), and both releases reached the runtime, so the surface was not the cause.

The cause is in the runtime:

1. During a hold, the speech detector reports the start of the speech. The runtime keeps the phase it had before
   (`beforeSpeech`), as it does for any speech it listens to.
2. When the detector reports the end of that speech, the runtime arms `heard_nothing` (`HEARD_NOTHING_MS`, 2.5 s). When
   it fires with the hold released, `backFromSpeech` leaves the listening phase: the face rests. The wait for the
   transcription (`TRANSCRIPTION_GRACE_MS`, 5 s) had the same effect when it ran out first.
3. A transcript that arrives after that, with no call open, is not addressed to anyone (`addressedKind`), and the
   runtime dropped it in silence: no line, no log, no message.

Whisper takes longer on longer audio. An 18 s hold came back in about 1 s; the 42 s and 49 s holds came back after the
2.5 s. A test with the real voice process reproduces it: a 40 s hold released 3 s after the last word is lost, and a
short one goes through.

## Decision

1. **After a hold, the runtime waits for its transcript, and the face thinks.** The voice process always ends a
   push-to-talk with an `utterance` or an `utterance.dropped` (`voice/PROTOCOL.md`). Until one of them arrives, the
   status says `thinking`, the look the face already has, also for a short hold. Inside the runtime the phase stays
   listening, so the transcript is still taken as the person's request; only the published state changes. The end of
   the speech (`heard_nothing`) no longer ends the wait. When the transcript arrives, the face goes where it went
   before: the preview of a project conversation (idle, with the pending request) or the turn of the request. A drop,
   a failure or the end of the ceiling leaves it idle.
2. **The wait has a ceiling as long as the hold**, and never shorter than before: `max(TRANSCRIPTION_GRACE_MS, time
   held)`. A hold of up to 5 s waits 5 s, as before. A 42 s hold waits up to 42 s. Whisper large-v3-turbo transcribes
   much faster than real time on this machine, so the ceiling only runs out when the transcription is lost.
3. **A dropped or failed transcription ends the wait at once.** A drop of the voice process (noise, too little voice)
   already reaches the runtime. A failed transcription (`error` with `transcription.failed`) now reaches it too, as an
   `utterance_dropped` with that reason. The face rests, with no line.
4. **A held transcript is never dropped in silence.** The runtime counts the transcripts it owes to holds. When one
   arrives and nothing can take it (the wait ran out, the voice became unavailable, or the call was hung up in the
   meantime), it becomes a person line with the text and the `failed` outcome, the same outcome a request that never
   ran gets. Nothing is sent. The event store keeps it, so what was said can be recovered. The face does not show it:
   it shows no captions, and a screen for it would be a design decision.
5. **Only a hold owes a transcript.** Talk that the runtime ignores on purpose stays ignored, with no line: speech
   after a hang-up, talk without the wake phrase, a late dictation. The service log keeps writing only the length of
   what was heard: the text stays out of it.

## The longest hold: 5 minutes

A hold has no limit of its own. What bounds it is the audio the voice process keeps (`KEPT_AUDIO_SECONDS`): a hold is
transcribed in full while it fits, and a longer one loses its beginning. It was 120 s. It is now 300 s (5 min), and the
wait for the transcript follows the hold. The 60 s limit of the voice process (`TAP_MAXIMUM_SECONDS`) is for a tap and
stays.

- **Memory.** The engine keeps 16 kHz mono PCM16, 32,000 bytes a second: 300 s take 9.6 MB, against 3.84 MB before.
  The speech evidence of the same span (`KEPT_VAD_FRAMES`, one measure per 512-sample frame) grows from 3,750 to 9,375
  measures, about 1.7 MB, against 0.7 MB. About 11.3 MB in all, 6.8 MB more, inside a process of 1.7 GB.
- **Processor.** The kept audio was a growing array copied whole on every chunk that arrived. At 300 s that copy would
  cost 340 to 620 µs per chunk, up to 3.4% of a core with 10 ms chunks. It is now a ring of fixed size
  (`process/kept_audio.py`), allocated once: about 1 µs per chunk, and 0.9 ms to read back 300 s.
- **The playback history** (`KEPT_HISTORY_SECONDS`, which tells whether an utterance overlapped the assistant's own
  voice) also covers 300 s, so a long hold that began over the assistant's voice is still marked as such. A test locks
  that it never covers less than the kept audio.

## Alternatives set aside

- **A longer fixed grace.** Any fixed number fails for a hold long enough, and it makes every short hold that brings
  nothing wait longer.
- **Ignore the end of the speech during a hold, but keep the 5 s grace.** The 42 s hold would still be lost to a slow
  transcription.
- **Keep showing listening while the transcript is on the way.** The person already let go: nothing more is heard
  from that hold, so the face shows the work, with the thinking look it already has.
- **A new visible state for "transcribing".** Thinking already says it. A new state would be a design decision.
- **A real-time limit on the hold instead of a larger buffer.** The owner chose to raise the buffer to 5 minutes.
- **Write the text of a lost transcript to the service log.** It would put what the owner says in a plain log. The
  failed line keeps it in the event store, where the rest of the conversation already is.

## Consequences

- After a hold, the face thinks until the transcript arrives. The microphone stays open meanwhile, as it did during the
  5 s wait before.
- A late or untaken transcript of a hold is in the event store as a failed person line, recovered from there, not on
  the screen.
- A hold over 5 minutes still loses its beginning.
