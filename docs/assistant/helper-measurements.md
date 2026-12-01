# Native helper measurements

Phase T0 of `docs/assistant-plan.md`, the helper part. The protocol is in `native/helper/PROTOCOL.md`, and the
identity in [ADR-0036](../decisions/adr-0036-native-helper.md).

- **Date:** 28/11/2026, in two rounds.
- **Machine:** Apple M3 Pro, 18 GB of memory, macOS 27.2.1 (26B131), Swift 6.3.3 from the command line tools,
  without Xcode.
- **Code measured:** the first round at `bf37545`; the second after `d438f58`, which replaces playback with an
  `AVAudioEngine` source of its own, accepts 24 kHz and marks the timeline of each utterance.
- **No measurement used the microphone or the speakers.** The input is a WAV, and the output is rendered off the device
  (the offline mode of `AVAudioEngine`). What needs real sound is in the last section.

## Measured

| Measurement | Number | Round | How |
|---|---|---|---|
| Clean build (release) | **67 s** wall clock (51 s of CPU) | 1 | `rm -rf .build build` and `time pnpm helper:build` |
| Build with no change | **1.2 s** | 1 | the same command again |
| App size | **700 KB** (the binary is 692 KB) | 1 | `du -sk "build/Crowd Control.app"` |
| Idle helper memory | **9.8 MB** footprint; RSS of 52 MB | 1 | opened by `launch.sh`, in use mode, 30 s idle; `footprint -p` and `ps -o rss`. RSS counts the pages of the system libraries, shared with other processes |
| Idle helper processor | **0.11 s** of CPU in 35 s | 1 | `ps -o time` |
| `play.stop` to silence, 20 times | min **0.1 ms**, median **7.3 ms**, max **9.9 ms** | 2 | see below. In round 1, with `AVAudioPlayerNode`: 10.2 / 17.7 / 19.9 ms |
| Capture delay with the WAV, 10 times | min **5.6 ms**, median **5.6 ms**, max **5.8 ms** | 2 | see below |
| The same delay, after the block filled | min **0.3 ms**, median **0.3 ms**, max **0.5 ms** | 2 | see below |
| Frequency response, 16 kHz speech | flat up to **6 kHz**; −1.4 dB at 7 kHz; −24 dB at 7.5 kHz | 2 | see below |
| Frequency response, 24 kHz speech | flat up to **10 kHz**; −12 dB at 11 kHz; −44 dB at 11.5 kHz | 2 | see below |
| Timeline: duration of an utterance | error of **0 ms** in 20 utterances | 2 | see below |
| Timeline: first sound after the marked start | **0.02 ms** (1 sample), at 16 and at 24 kHz | 2 | see below |
| Timeline: event arrives after the marked start | min **10.4 ms**, median **10.9 ms**, max **11.8 ms** | 2 | see below |
| Who was recording the microphone at the time | **nobody**: `{"processes": []}` | 1 and 2 | `mic.users` |
| Helper tests | **78 tests, 11 suites**, about 20 s with the build | 2 | `pnpm helper:test` |
| TypeScript client tests | **79** unit (in the gate) and **8** against the real helper, 5 s | 2 | `vitest` and `pnpm helper:client:test` |

### `play.stop` to silence

- The helper, in test mode, plays a 3 s tone through the socket. After 300 ms comes `play.stop`. The number is the time
  between the command arriving and the first output block with no sound. The output is rendered in 10 ms blocks, pulled
  every 5 ms.
- The 20 values of round 2, in ms: 7.3 · 9.5 · 0.1 · 9.8 · 6.2 · 9.6 · 9.9 · 3.7 · 1.5 · 6.1 · 7.3 · 0.2 · 2.2 · 0.6 ·
  9.7 · 9.0 · 7.6 · 4.2 · 9.7 · 9.8.
- The number dropped because the new source empties the queue and the next block already comes out silent. It stays
  between 0 and one block, depending on when the command arrives.
- **The target is 300 ms.** On the speakers, the output device's latency adds up. In use mode, `play.stop` replies with
  an estimate (the time of the call, plus the I/O buffer, plus the presentation latency), not with an observation. The
  attended session checks it by ear.

### Capture delay

- The WAV has 0.4 s of silence and a 1 kHz tone, in 48 kHz stereo. The helper delivers it in blocks of 1024 frames
  (21.3 ms), as the microphone does, and converts it to 16 kHz mono. The client reads the socket and marks the time of
  each read.
- The first number goes from the instant the tone "sounded" in the WAV to the bytes reaching the client. The tone starts
  5.3 ms before the end of the block, and that is why the number is close to 5.5 ms. On a microphone, that wait goes
  from 0 to the block size.
- The second number removes that wait: it is the helper's path (conversion, socket and read).

### Frequency response

- A tone of 0.5 amplitude, 0.5 s, plays through an utterance with a header. The number is the tone's gain in the
  rendered output (48 kHz), measured with the Goertzel filter on a 0.3 s window in the middle of the utterance.
- The helper resamples each utterance to 48 kHz with `AVAudioConverter` at maximum quality, normal algorithm. The
  "mastering" algorithm left the band the same, but added about 30 ms of delay at the end of the utterance, and so it
  was left out.
- Measured, per frequency:

  | Speech | 1 kHz | 4 kHz | 6 kHz | 7 kHz | 7.5 kHz | 8 kHz | 10 kHz | 11 kHz | 11.5 kHz |
  |---|---|---|---|---|---|---|---|---|---|
  | 16 kHz | 0.0 dB | 0.0 dB | 0.0 dB | −1.4 dB | −24.5 dB | | | | |
  | 24 kHz | 0.0 dB | 0.0 dB | | | | 0.0 dB | 0.0 dB | −12.1 dB | −44.4 dB |

- At 24 kHz, Kokoro's speech keeps the band up to 10 kHz, where the "s" lives.

### Speech timeline

- 20 utterances of 0.4 s, half at 16 kHz and half at 24 kHz, on the offline clock of test mode.
- The difference between the marked end and start is the duration of the utterance, with no error.
- The first sound appears in the output file 1 sample after the marked start. That is the resampler's delay.
- The `play.started` event arrives about 11 ms after the instant it marks. In test mode, a 10 ms block is only rendered
  after its time has passed. The event serves to map time, not to notify right away: the exact instant is inside it.
- **In use mode, none of this was measured.** The instant comes from the audio cycle clock (`renderHostTime`), and the
  latency to the speaker is an estimate. Step 3b of the attended session measures the real path from the speaker to the
  microphone and says how far off the estimate is.

## Round 3: the whole voice path

Measured on 28/11/2026 with `packages/assistant-voice-pipeline`: the helper in test mode, the real voice process
(whisper and Kokoro, the models from `.local/assistant-models` of the main checkout, read only) and the assistant
runtime with a brain that answers right away, with no model. The person's speech is a WAV made with the macOS Eddy
voice (`say`), with the test name "Vega". 10 times each path.

| Path | Up to the transcription | From the transcription to the first sound of the reply | Total |
|---|---|---|---|
| Wake word: from the end of the utterance ("Ei, Vega, abre o loop da loja.") to the first sound of the reply | median **1,525 ms** (1,407 to 2,943) | median **279 ms** (240 to 362) | min **1,677 ms**, median **1,826 ms**, max **3,266 ms** |
| Push-to-talk button: from releasing the key to the first sound of the reply | median **782 ms** (757 to 1,500) | median **247 ms** (191 to 336) | min **948 ms**, median **1,039 ms**, max **1,743 ms** |

- The 10 wake word totals, in ms: 3,266 · 1,949 · 1,677 · 1,698 · 1,919 · 1,938 · 2,466 · 1,693 · 1,732 · 1,716.
- The 10 button totals, in ms: 1,743 · 1,031 · 1,011 · 1,058 · 1,029 · 1,047 · 1,051 · 1,120 · 994 · 948.
- **The first of each series is the slowest:** whisper large loads on demand the first time.
- **Up to the transcription**, for the wake word, includes the end of speech the detector waits for (400 ms of silence)
  and the transcription by whisper large. The button has no such wait, and the key is released 0.3 s after the end of
  the utterance.
- **From the transcription to the first sound** includes the runtime, Kokoro's synthesis of the first sentence, the
  write through the socket and the first output block. With the real model, add the time to its first word.
- The final instant is the `outputStartUptimeNs` of the helper's `play.started`, on the helper's clock. The starting
  instant comes from the WAV (`capture.started` plus the position of the end of the utterance) or from the time the test
  released the key.
- **The clocks.** Node's `process.hrtime` and the helper's clock (the same as the voice process,
  `CLOCK_UPTIME_RAW`) differed by 77 thousand seconds on this machine: Node's counts the time the Mac slept. The tests
  convert using the minimum delay of the helper's events. The service must never compare a helper time with
  `hrtime` or `Date` without that conversion.

- **A second series of 10**, in the full `pnpm assistant:pipeline:test` run, confirmed: wake word with a median of
  1,668 ms (1,613 to 2,445), button with a median of 1,010 ms (965 to 1,439).

**Silencing a reply (`stop_speaking`), 10 times**, with a long sentence that had been playing for 300 ms:

| Measurement | Min | Median | Max |
|---|---|---|---|
| From the command to `spoken(false)` on the port | 1.6 ms | 7.6 ms | 12.6 ms |
| From `play.stop` to the first block with no sound, measured by the helper | 0.8 ms | 5.1 ms | 9.8 ms |

The plan's target is 300 ms. On the speakers, the device latency adds up, which the attended session measures.

**The window's memory**, in test mode (invisible window, alpha 0), with a simple page, 4 s after opening:

| Process | Footprint |
|---|---|
| The helper, without the window | 9.5 MB |
| The helper, with the window | 23 MB |
| `com.apple.WebKit.WebContent` (new) | 10 MB |
| `com.apple.WebKit.GPU` (new) | 9.4 MB |
| `com.apple.WebKit.Networking` (new) | 5.0 MB |

The window adds about 38 MB. The real assistant face, with animation, should weigh more: step 6b of the attended session
measures with the window in view.

## Round 4: the live session, with sound and window

Run on 28/11/2026 with `pnpm assistant:live`, in use mode (app opened by LaunchServices), without the microphone.

- **One sentence** (`--say "O deploy da branch main terminou sem erro."`): Kokoro (voice `pm_alex`) spoke through the
  speakers. The helper measured 2,875 ms played and a max output level of 0.114. The whole round took 10 s, counting
  the startup of the two processes.
- **20 s with the window** (`--no-microphone --window widget --seconds 20`):
  - "TARS está pronto, sem microfone." (2,425 ms) played and, 20 s later, "TARS parou de ouvir." (1,750 ms);
  - the window appeared: the system window list showed a helper window at the floating level (layer 3),
    360 × 140, in the bottom right corner of the screen the person was on;
  - the frontmost app was Google Chrome before and after the window appeared: it did not take focus;
  - after it was hidden, the system list had no helper window left, and no process stayed up;
  - memory at the end: helper 27 MB, voice process 1.4 GB, whisper small 679 MB.
- **Two defects that only the real round showed**, fixed:
  - in use mode, the first audio of an utterance asked for the engine before the utterance existed, and the engine did
    not start: nothing played. In test mode the offline engine did not have this condition;
  - `launch.sh` opens the app hidden (`open -j`), and macOS does not show a window of a hidden app. The helper now
    shows itself without activating before opening the window.

## Round 5: the microphone failure and the real devices

**What happened.** In the live session with the person, the capture failed with error -10875 when initializing the
output, and the session went on deaf for 3 minutes without saying anything.

**The cause, reproduced here with the helper as a child process (which inherits the VS Code permission):**

1. The helper turned on voice mode before building the speech path in the engine. With the output already tied to voice
   mode, the output unit does not initialize (-10875). Building the speech first and turning on voice mode afterwards
   solves it. It had nothing to do with speech playing, sample rates or the order of the permission: the failure
   happened with the output silent.
2. Right after the voice unit stops, the devices take about 1.1 s to settle. An engine started before that fails or
   starts without delivering audio.
3. Turning on the voice unit pauses any other output of the same device for about 0.4 s (measured on a separate engine,
   with nothing of the helper). That is why switching voice mode in the middle of an utterance opened a gap of up to
   1.9 s.

**The fix:** capture always uses the voice unit, and `voiceProcessing` turns the processing on or bypasses it on the
fly, without touching the engine. Speech switches engines with no gap: the new engine starts with the old one still
playing, and the speech moves to it only afterwards. The helper waits for the devices to settle, checks that the
microphone delivered the first chunk of audio and tries again when it did not. The pipeline retries a `capture.start`
that failed, warns when the microphone delivers no audio (`listenHealth`), and the live session speaks aloud and exits
with code 3 when it does not come back.

**`pnpm helper:devices:test`, 28/11/2026, on this machine** (MacBook Pro speakers and microphone, 48 kHz):

| Proof | Result |
|---|---|
| Capture starts during an utterance, without voice mode | starts in 1.9 s; audio arriving; the utterance plays in full (1,500 ms), with a 601 ms pause |
| Capture starts during an utterance, with voice mode | starts in 2.5 s; audio arriving; the utterance plays in full, with a 674 ms pause |
| An utterance starts during capture, with and without voice mode | the utterance plays in full (1,000 ms), with no pause; capture keeps delivering audio |
| Voice mode switched three times during capture and speech | each switch in 17 to 39 ms; the audio continues; the utterance plays in full, with 85 ms of pause in total |
| Stopping releases the microphone | the helper and a second process (through the system list) agree: held during, released after |
| 20 on and off cycles | 20 of 20; each start in 2.9 s median (1.6 s the first) |

**The live session through the pipeline**, with the helper as a child process, no window, 12 s: the microphone went
from "ligando" ("starting") to "recebendo áudio" ("receiving audio") in 2.7 s, before the greeting; the greeting played
(3,850 ms); the line "com o microfone recebendo áudio" ("with the microphone receiving audio") only appeared after that.

**What only the session with the person proves:** the app opened by LaunchServices with its own permission (each ad hoc
build asks for the click again), the orange dot, the lowering of other apps' sound with the voice unit bypassed, and the
conversation with the person's voice.

## Round 6: the mute microphone and the session on the real service

**What happened.** After round 5, the session said "o microfone está recebendo áudio" ("the microphone is receiving
audio") and the microphone delivered only zeros. The devices test counted bytes, and "ligado" ("on") came from the
capture clock. Both move with digital silence, so both passed.

**The cause.** The voice unit delivers 9 channels. The converter to 16 kHz mono received all 9 without a channel map and
returned zeros. Measured on a separate engine, with nothing of the helper: channel 0 has sound (-53 dBFS with voice
mode, -88 dBFS bypassed), and all 9 channels are equal. The round 4 path had 1 channel and that is why it worked. The
system saw the helper holding the microphone the whole time: the problem was only the conversion.

**The fix.** The helper takes channel 0 before converting. Without voice mode, the simple input engine of round 4 comes
back: bypassed, the voice unit delivers the sound 35 dB lower. A start only counts when the first chunk goes above
-90 dBFS. The pipeline only calls the microphone on when the levels go above -90 dBFS. Only zeros for 3 s become
"o microfone só entrega silêncio" ("the microphone only delivers silence"), and silence for 5 s after starting becomes
"o microfone ficou em silêncio" ("the microphone went silent"). In both cases it stops, tries again and tells the
runtime (`microphone_health`), which shows `microphone_silent` on the assistant face. The pipeline leaves voice mode
always on: switching engines in the middle of an utterance opens 0.6 s pauses.

**`pnpm helper:devices:test`, 28/11/2026, with the fix** (1 kHz tone at amplitude 0.05 at 24 kHz):

| Proof | Result |
|---|---|
| Capture starts during an utterance, without voice mode | -29 dBFS captured; the utterance plays in full, with no pause |
| Capture starts during an utterance, with voice mode | -65 dBFS captured; the utterance plays in full, with a 675 ms pause |
| Speech during capture, without voice mode | floor of -26 dBFS; the tone rises 34 dB at the microphone (its own voice coming back) |
| Speech during capture, with voice mode | floor of -55 dBFS; the tone still rises 26 dB: echo cancellation does not remove everything |
| Voice mode switched three times | -74, -84 and -66 dBFS after each switch; each switch takes 1.6 to 2.5 s |
| Stopping releases the microphone | floor of -62 dBFS during; the helper and a second process agree |
| 20 cycles | 20 of 20, from -71 to -23 dBFS |

**The same test on the round 5 code** (the helper at `ea57250`): all 7 proofs fail, with -120 dBFS (only zeros) in all
of them, while the system saw the microphone held.

**A sentence played through the Mac's own speakers** (`say -v Eddy`, `afplay` at volume 0.35, 4 s) does not work as an
over-the-air proof. With the voice unit already playing its speech, the microphone stayed below 0.0005 for the whole
sentence. On a new engine, the same sentence rose 20 dB above silence. Echo cancellation treats the Mac's sound as echo,
which is right for the product. The over-the-air proof needs another source: a person or another device.

**How whisper small writes the wake phrases**, with the wake word prompt, from synthetic voices: "Oi, TARS" comes out
right or stuck together ("Oitares", "OITARES"), and the matching already accepts both. The Apple voices get the name
wrong ("TIRS", "DIRS", "TTIS"), and that stays out: loosening the name distance would bring false wake words. The new
accepted case is the spelled-out name ("Oi, T-A-R-S.").

**The session on the real service.** `pnpm assistant:live` starts the service in `native` mode, on its own port and
folder, with the echo brain. The window shows the same page as the tab and the widget. Photos from 28/11/2026, with a
sentence playing: the line in the compact window (360 × 140) and in the maximized one (1800 × 1130, the MacBook screen)
is the same as the browser's at the same size: same thickness, same brightness, same color. The only difference is a
light 1 px tick at the right end of the line, which WebKit draws and Chromium does not.

## Round 7: the open conversation, the flood and Ctrl+C

Three failures of the first conversation with the real brain, and their causes:

1. **The conversation did not stay open.** The runtime sends `follow_up` already at the wake word, with the person still
   saying the request. The pipeline opened the listening tap right there, and ignored the next `follow_up`, the one at
   the end of the reply, because the tap was still open. The tap expired counted from the wake word, or closed on the
   request itself or on the tail of the assistant's speech. Now the tap opens only when the reply has ended and 400 ms
   of echo have passed, restarts at each window, and goes back to listening for the remaining time when it closes by
   timeout or by noise. The integration test with the real voice process delivers the second sentence, without the
   name, inside the window, and does not deliver it after the window. On the round 6 code the same proof fails: the
   second sentence does not arrive.
2. **The flood.** With the permission dialog open, each refused `capture.start` became "microfone falhou" ("microphone
   failed"). The runtime became unavailable and closed the microphone. The pipeline reset the wait and said "desligado"
   ("off"). The runtime wanted the microphone again, and `capture.start` went out again, with no pause: 12,815 attempts
   in seconds. Now the missing permission is a state (`microphone_permission`), checked every 5 s, and no other failure
   skips its wait, even with the microphone closed and opened again. Reconnections to the helper and to the voice
   process also wait longer on each attempt, up to 5 s.
3. **Ctrl+C left everything running.** The tool died without stopping the service, and the owner of the helper and of
   the voice process is the service, which stayed alive: that is why `--owner-pid` did not fire. Now the tool stops the
   service on SIGINT and SIGTERM and waits for it. The service has its own owner (`CROWD_CONTROL_OWNER_PID`, only from
   the tool) and waits for the voice to stop before exiting. The test kills the tool with SIGINT and with SIGKILL and
   finds no process of the tree.

**Other findings from this round:**

- The helper's rate converter delivered only 256 frames of the tail at the end of a large chunk. The rest was lost (66
  ms in a 240 ms chunk), which could cut the end of an utterance. Now it drains the converter to the end.
- `capture.start` with the voice unit takes more than 5 s on a real device. The audio engine commands got 20 s.
- The capture start refused a microphone that was too quiet (below -90 dBFS). Now it refuses only digital silence, and
  the pipeline counts any level above -110 dBFS as sound.

## Round 8: the compact window receives the mouse

**Why the click went through.** The widget let every click go to the app behind it, except on the 12 pt edge or with
Option held (`ignoresMouseEvents` decided by the pointer position). That is why the right button opened the VS Code menu
and no button responded.

**Now:** the widget receives clicks inside the circle without becoming the main window, and the page responds to the
first click. A click in the corner of the square, outside the circle, goes to what is behind. The right button opens our
menu anywhere.

**The hover hint.** WebKit only tracks the mouse when the window is the main one (its tracking area is "active in the
main window"), and the widget never is. An always-active tracking area of the helper delivers the position to the page,
and a helper script fires the real enter and leave events on the element under the pointer (`pointerover`,
`mouseenter` and the others). CSS `:hover` does not happen this way: the element receives the
`data-window-hover` attribute.

**Measured on the real window** (`pnpm helper:devices:test`, 28/11/2026): at the center, macOS hits our panel; at the
corner, it hits what is behind; `ignoresMouseEvents` stays false; the frame is square (168 pt).

**The cost of the glass** (CPU in 10 s, compact window in view, two rounds of each):

| | Helper, idle | Helper, line moving | Page, line moving | WindowServer, idle / line |
|---|---|---|---|---|
| Round 7 (no glass, edge and Option) | 0.3 and 0.4 % | 1.4 and 2.8 % | 1.7 and 2.9 % | 14.5 and 14.6 % / 33.6 and 34.4 % |
| Round 8 (glass, circle) | 0.0 and 0.1 % | 1.2 and 1.8 % | 1.7 and 2.3 % | 14.1 and 12.9 % / 34.6 and 37.9 % |

The helper uses less: the 100 ms timer and the global mouse monitors are gone. The difference in WindowServer is within
the noise of the other apps on screen.

## Round 10: the sound spectrum

**The bands.** 24 mel bands, from 80 Hz to 8 kHz. Capture uses a 64 ms window; output, 85 ms at 24 and
48 kHz. On a pure tone, its band goes above 0.6 and no other goes above 0.1, across the 24 bands, at 16, 24 and 48 kHz.
With log spacing, a tone below about 280 Hz lit up its neighbors with up to 0.54.

**The floors.** Tonight the room had background sound in almost every round, with medians of up to -57 dBFS in the voice
bands. In the quietest round, the p90 of each band was at -70.8 dBFS or below. The capture floor stayed at -68 dBFS and
the ceiling at -28 dBFS. The output starts in digital silence: floor at -80 dBFS and ceiling at -30 dBFS.

**The 100 ms deliveries.** In the first measurement with the devices, only one frame in three had bands: the voice unit
and the mixer deliver about 100 ms at once. Now each delivery is spread over its own time.

**Measured with the devices** (`crowd-control-helper-measure spectrum --voice-processing on --seconds 10`,
29/11/2026, release helper):

- Quiet room, microphone open: the max level was -63.6 dBFS. In 254 of 303 frames, all 24 bands came in at zero.
  The other 49 followed short room sounds, with at most 0.55.
- Test speech played through the output (a signal with a fundamental, formants and hiss, at 24 kHz): 245 of 305 frames
  with bands, all 24 lit at the median of those frames. The max goes from 1 in the low range to 0.64–0.87 in the rest.

**The cost** (helper CPU in 10 s, voice mode on):

| | Idle | Listening | Speaking |
|---|---|---|---|
| Before (4 rounds) | 0.03 to 0.05 % | 9.9 to 15.8 % | 10.4 to 15.9 % |
| With the spectrum (4 rounds) | 0.04 to 0.06 % | 10.0 to 18.1 % | 10.3 to 16.9 % |

The difference is within the noise, which comes from the voice unit. Measured alone, in an optimized build, each frame
costs 4.3 µs at 16 kHz and 12.3 µs at 48 kHz: both sides together use about 0.05 % of one core at 30 frames per
second. Idle, nothing changes: the level timer only runs with sound.

## Round 11: the level on every frame and the speech scale

**The level flickered.** `output` was the average of what arrived since the previous frame. Since the sound arrives in
blocks of about 100 ms, two frames in three had nothing. Now the level uses the same clock as the spectrum.

Measured with the devices (`crowd-control-helper-measure spectrum --play`, the assistant's real voice, three sentences,
9 s, volume 0.8, 29/11/2026):

| | Frames | `output` at 0 | Zeros in the middle of speech (gaps of up to 3 frames) |
|---|---|---|---|
| Before | 285 | 207 | 150 |
| After | 284 | 54 | 0 |

The 54 zeros left are the pauses between the sentences and the end.

**The speech scale.** The ceiling moved to the p99 of the strongest band of the real voice at the default volume:
-23 dBFS. Measured outside the helper, on the same voice:

| | Low (median / p90) | High (median) | Frames at the ceiling |
|---|---|---|---|
| -80 to -30 dBFS | 0.74 to 0.84 / 0.95 to 1 | 0.15 to 0.22 | 1.5 % |
| -72 to -22 dBFS | 0.58 to 0.68 / 0.79 to 0.87 | 0 to 0.06 | 0 |

In consonant frames, the high range sits 3.2 times above the high range of the vowels (1.9 times before). Kokoro's
consonants are weak, about -60 dBFS per band in the high range. Kokoro also does not sustain a consonant: "Shhhh."
comes out the same as a vowel.

**The quiet room**, with the microphone open in the same round: the max level was -79.8 dBFS, and none of the 182
frames had a band above zero.

**The real frames** are in `apps/web/src/features/assistant/spectrumFrames.json`. They are numbers only, never audio:

- `assistantSpeaking`: the real voice, through the real helper.
- `vowel`: an "Aaaa" from Kokoro, through the same path.
- `consonant`: the speech frames where the high range beats the low range.
- `personSpeaking`: a `say` voice, at the level of someone speaking close to the microphone, through the capture file.
- `quietRoom`: 3 s of open microphone in a quiet room.

## Round 12: a Bluetooth headset as the Mac default (01/12/2026)

The report: with a JBL Live 780NC headset as the macOS default input and output, and both choices on "Automático",
the assistant was never heard in the headset and never captured from it.

**What the running service did** (the unified log of the helper process and of `bluetoothd`, read only):

- With the microphone muted, each speech built an output engine on the headset in its music profile (A2DP, 2 ch
  44.1 kHz). `bluetoothd` logged "Starting A2DP audio streaming" for each one, and the headset sent its volume
  buttons to the Mac during the speech. Routing was "Unmanaged": macOS did not arbitrate the headset.
- No error came from the helper. Its standard error stayed empty since the service started.
- The microphone was muted for the whole time the headset was the default, so no capture ran on it. The capture
  failure of ADR-0047 item 7 was from before that fix.
- Nothing in the service log said where a speech went or in which format.

**`pnpm helper:headset:probe`** (a new helper process with its own data folder, the headset as both defaults):

| Step | Result |
|---|---|
| Speech, microphone closed | output engine on the headset, music profile, 2 ch 44.1 kHz; the headset output ran |
| Capture with voice processing | first audio after 1.7 to 2.6 s, 1 engine restart (the switch to the call profile); input 2 ch 16 kHz, output 1 ch 16 kHz, call profile on both sides |
| Speech during that capture | played in the call profile, 16 kHz |
| Speech right after the capture stopped | still 16 kHz: the headset keeps its call profile for a few seconds |
| Capture without voice processing | first audio after 1.4 to 2.8 s, no restart; input 1 ch 16 kHz |
| Capture with voice processing and the Mac microphone chosen | first audio after 3.4 to 5.3 s; the engine reported the Mac microphone at 16 kHz, and the headset microphone ran too: the voice unit put the headset in its call profile even with the Mac microphone chosen |

So the helper plays and captures on the headset with "Automático" when it starts with the headset as the default. The
probe cannot hear: whether the sound was audible in the headset is for the person to say.

## The microphone grant and the ad hoc signature

Read from the build script and the code, not measured on this Mac yet.

- `native/helper/scripts/build-app.sh` signs the app ad hoc by default (`--sign -`). An ad hoc signature has no
  certificate. Its designated requirement is the hash of the code itself (`cdhash`), so every rebuild that changes the
  binary gives a new requirement.
- macOS keeps the microphone grant per app and checks it against that requirement. So after a rebuild the grant can
  stop matching. The app then reads `notDetermined` again, or keeps a stale entry in Privacy & Security that no longer
  applies. This is what the owner saw: `notDetermined` for `local.crowd-control.helper`.
- Since this round, the service asks again on the person's next action (the talk button, the shortcut, turning on the
  call by voice, attaching the voice to a conversation). So a forgotten grant costs one dialog, not a dead microphone.
- A stable local signing identity would change this. The script already reads `CROWD_CONTROL_HELPER_SIGN_IDENTITY`.
  With a certificate from the login keychain, the requirement becomes the bundle identifier plus that certificate, and
  it stays the same across rebuilds. The grant would survive every rebuild. Step 10 of the attended session below
  measures exactly that.

## Not measured yet: the attended session

`native/helper/measure-attended.sh` is ready and has not been run. It needs someone in front of the Mac. The script
says, in Portuguese, what the person will see and where to click:

1. **The microphone dialog.** The script asks for the permission. The person checks that the dialog says
   "Crowd Control" and shows the helper's text, and clicks **Permitir** ("Allow").
2. **The orange dot.** The microphone opens for 8 s. The person checks the orange dot and the name "Crowd Control" in
   the Central de Controle (Control Center). When the microphone closes, they press Enter at the instant the dot goes
   out.
3. **Echo cancellation.** In silence, the Mac plays two tones for 3 s, without and with voice mode. The number is how
   much of its sound comes back through the microphone above silence, in both cases.
4. **The timeline (3b in the script).** In silence, the Mac plays a short click, without and with voice mode. The script
   finds the click in the capture, through `capture.clock`, and compares the time with the one predicted by
   `play.started`. The number is the error of the latency estimate (`estimateErrorMs`).
5. **The sound of other apps.** With music playing in another app, the script opens the microphone in five lowering
   settings. The person says how much the music went down in each one (0, 1 or 2).
6. **Silencing on the speakers.** A tone plays and stops. The person says whether it stopped right away.
7. **Another app on the microphone.** The person opens Gravador (Voice Memos), FaceTime or a call. The script waits for
   the `mic.usersChanged` event with that app in the list.
8. **The assistant window (6b in the script).** The window appears with a test page. The person checks:
   - that it did not take focus from the app they were in, and that a click on the edge leaves the text going to
     TextEdit;
   - that a click in the middle goes through to the app below, and that it can be dragged by the edge;
   - that it stays on top of another full-screen app and goes along to another desktop;
   - the right-click menu on the edge, and with Option in the middle;
   - "Maximizar" ("Maximize"), then "Tela cheia" ("Full screen"), a desktop switch while a 12 s sound plays (the sound
     must not cut), and "Tamanho compacto" ("Compact size").
   The script measures the memory the window adds: the new WebKit processes and the helper.
9. **The permission after a new build.** The script rebuilds the app with another version, ad hoc signed, and checks
   whether the microphone went back to `notDetermined`. The person looks at how many "Crowd Control" rows are left in
   "Privacidade > Microfone" (Privacy > Microphone).
10. **With our own certificate**, if `CROWD_CONTROL_HELPER_SIGN_IDENTITY` is set: the same, expecting the
   permission to stay `granted`.

Results go to `native/helper/build/attended-<data>.log`.
