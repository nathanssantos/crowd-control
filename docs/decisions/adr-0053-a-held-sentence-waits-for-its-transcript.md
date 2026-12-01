# ADR-0053: a held sentence waits for its transcript

- **Status:** accepted
- **Date:** 01/12/2026
- **Amends:** [ADR-0049](adr-0049-the-voice-follows-its-setting-not-the-call.md) (the voice follows its setting). The
  press, the tap and the speech said before a hang-up stay as they were. What changes is how long the runtime waits for
  the transcript of a hold, and what happens to a transcript that comes too late.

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

1. **After a hold, the runtime waits for its transcript.** The voice process always ends a push-to-talk with an
   `utterance` or an `utterance.dropped` (`voice/PROTOCOL.md`). Until one of them arrives, the face stays in the
   listening phase it already shows after a release. The end of the speech (`heard_nothing`) no longer ends the wait.
2. **The wait has a ceiling as long as the hold**, and never shorter than before: `max(TRANSCRIPTION_GRACE_MS, time
   held)`. A hold of up to 5 s waits 5 s, as before. A 42 s hold waits up to 42 s. Whisper large-v3-turbo transcribes
   much faster than real time on this machine, so the ceiling only runs out when the transcription is lost.
3. **A dropped or failed transcription ends the wait at once.** A drop of the voice process (noise, too little voice)
   already reaches the runtime. A failed transcription (`error` with `transcription.failed`) now reaches it too, as an
   `utterance_dropped` with that reason. The face rests, with no line.
4. **A held transcript is never dropped in silence.** The runtime counts the transcripts it owes to holds. When one
   arrives and nothing can take it (the wait ran out, the voice became unavailable, or the call was hung up in the
   meantime), it becomes a person line with the text and the `failed` outcome, the same outcome a request that never
   ran gets. Nothing is sent. The event store keeps it, so what was said can be recovered.
5. **Only a hold owes a transcript.** Talk that the runtime ignores on purpose stays ignored, with no line: speech
   after a hang-up, talk without the wake phrase, a late dictation. The service log keeps writing only the length of
   what was heard: the text stays out of it.

## The longest hold

The voice process keeps the last 120 s of audio (`KEPT_AUDIO_SECONDS`). A hold has no other limit: it is transcribed in
full up to 120 s, and the wait follows it. A hold longer than that loses its beginning, silently. The 60 s limit of the
voice process (`TAP_MAXIMUM_SECONDS`) is for a tap, not for a hold.

## Alternatives set aside

- **A longer fixed grace.** Any fixed number fails for a hold long enough, and it makes every short hold that brings
  nothing wait longer.
- **Ignore the end of the speech during a hold, but keep the 5 s grace.** The 42 s hold would still be lost to a slow
  transcription.
- **A new visible state for "transcribing".** The face already shows listening after a release. A new state is a
  design decision for the owner.
- **Write the text of a lost transcript to the service log.** It would put what the owner says in a plain log. The
  failed line keeps it in the event store, where the rest of the conversation already is.

## Consequences

- After a long hold, the face stays listening, and the microphone open, until the transcript arrives.
- A late or untaken transcript of a hold is in the event store as a failed person line. The face shows no captions, so
  today it is recovered from there, not on the screen.
- A hold over 120 s still loses its beginning.
