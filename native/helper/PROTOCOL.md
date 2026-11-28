# Crowd Control helper — protocol

Protocol version **1**. The helper is the native macOS app "Crowd Control" (`local.crowd-control.helper`). It is the
only process of the assistant that holds macOS permissions. Clients talk to it over three Unix domain sockets. This file
is the contract: a client needs nothing else.

## Starting the helper

```
native/helper/launch.sh <data-dir> --owner-pid <service pid>
```

- `launch.sh` opens `build/Crowd Control.app` through LaunchServices (`open -n -g -j`). The helper is then its own
  app, with launchd as its parent, and macOS asks for permissions in its name. Do not spawn the binary as a child
  of the service or of VS Code: macOS would attribute the permissions to VS Code (ADR-0036).
- The helper exits when the process `--owner-pid` exits, on `helper.quit`, and on SIGTERM, SIGINT or SIGHUP.
- One helper per data folder. A second one on the same folder exits with status 70 (`helper.lock` is held).
- The helper writes its pid on the first line of `<data-dir>/helper.lock`. `launch.sh` waits until the sockets exist
  and prints `pid=<pid>` and `control=<path>`.
- The data folder path must be short: a socket path has a 103-byte limit. The data folder is created with mode 0700,
  and every socket with mode 0600.

Arguments of the binary:

| Argument | Meaning |
|---|---|
| `--data-dir <folder>` | Required. Holds the sockets and the lock |
| `--owner-pid <pid>` | Exit when this process exits |
| `--test-mode` | WAV in place of the microphone, offline rendering in place of the speakers, no permission dialog ever, `test.*` commands on |
| `--capture-file <wav>` | Test mode only. The WAV that `capture.start` plays as if it were the microphone (16-bit or 24-bit PCM, or 32-bit float; any rate; any channel count) |
| `--playback-sink <wav>` | Test mode only. Writes everything the offline output renders (48 kHz mono, 16-bit) |
| `--deny-all-permissions` | Test mode only. Every permission reads as `denied`, so the refusal paths can be tested |

In test mode the helper never touches the microphone or the speakers.

## The three sockets

| Socket | Direction | Content |
|---|---|---|
| `<data-dir>/control.sock` | both ways | Newline-delimited JSON, UTF-8: commands in, responses and events out |
| `<data-dir>/capture.sock` | helper → client | Raw PCM while capture runs |
| `<data-dir>/playback.sock` | client → helper | PCM to play, with an optional one-line header |

**Audio format:** PCM, signed 16-bit little-endian (`s16le`), mono. Capture is always 16 000 Hz, with no header.
Playback is 16 000 Hz by default, or 24 000 Hz when the stream says so in its header (below).

### Control

- Any number of clients can connect. Every client receives every event.
- One JSON object per line. Lines longer than 1 MiB are refused with `request.lineTooLong`.
- **Every command answers**, exactly once, on the connection that sent it, even when the line is not JSON.

Command:

```json
{"id": "c1", "command": "play.duck", "params": {"level": 0.25}}
```

`id` is any JSON value and comes back unchanged. `params` is optional and must be an object.

Success:

```json
{"id": "c1", "ok": true, "result": {"volume": 0.25, "ducked": true, "playing": true, "streamOpen": true, "queuedMs": 120}}
```

Failure:

```json
{"id": "c1", "ok": false, "error": {"code": "permission.missing", "message": "…", "permission": "accessibility"}}
```

`error.permission` is present only with `permission.missing`. A line that is not JSON answers with `"id": null`.

Event:

```json
{"event": "levels", "uptimeNs": 123456789012, "data": {"input": 0.12, "output": 0.0, "inputDbfs": -18.4, "outputDbfs": -120}}
```

`uptimeNs` is the helper's `DispatchTime` uptime in nanoseconds (the Mach absolute clock, the same in every process
on the Mac, and it stops while the Mac sleeps).

### Capture

- Connect to `capture.sock` and read. Nothing needs to be written.
- While capture runs, every connected client receives the same bytes. With no client, the audio is dropped.
- A client that cannot take its bytes for 2 s is disconnected.
- A capture client can stay connected across `capture.stop` and `capture.start`.

### Playback

- Connect to `playback.sock`, write PCM, then close the connection (or shut down writing) when the utterance ends.
- **Optional header.** A stream may start with one ASCII line before its PCM:

  ```
  CCPCM/1 rate=24000 speech=reply-42\n
  ```

  - The line starts with the 8 bytes `CCPCM/1 ` and ends with `\n`. It has at most 128 bytes.
  - `rate` is `16000` or `24000`. Without it, the stream is 16 000 Hz.
  - `speech` is optional: 1 to 64 characters from `A-Z a-z 0-9 . _ -`. It comes back in the `play.*` events of that
    stream. Without it, the helper names the stream `s1`, `s2`, and so on.
  - Fields are separated by one space; the order does not matter; an unknown field is refused.
  - **A stream whose first 8 bytes are not `CCPCM/1 ` is raw 16 000 Hz PCM**, exactly as in protocol version 1 without
    the header. Clients that never send the header keep working.
  - A header that does not parse closes the connection, with the event `play.refused` (`reason: "invalidHeader"`).
- The helper resamples every stream to the output device. A 24 000 Hz stream keeps its band up to 12 kHz.
- **One stream at a time.** A second connection while one is open is closed right away, without reading, with the
  event `play.refused` (`reason: "busy"`).
- One connection is one stream: `play.started` comes when its first sample reaches the output, `play.finished` when the
  writer closed and the last sample left the output. A stream that closes with no audio sends only `play.finished`.
- A new stream that opens while the previous one is still playing out plays after it.
- `play.stop` cuts the sound, discards everything queued and closes the open stream. Writes after that fail
  (`EPIPE`): the writer must stop and open a new connection for the next utterance.

## Commands

`Permission` is the macOS permission the command needs. A command that needs a permission checks it first, without
prompting, and fails with `permission.missing` when it is not granted. Only `permissions.request` can show a dialog.
`helper.hello` returns this list (`commands`), with `permission`, `permissionForExtraDetail` and `testModeOnly`.

| Command | Params | Permission | Result |
|---|---|---|---|
| `helper.hello` | — | — | `name` (`"Crowd Control"`), `version`, `protocolVersion`, `pid`, `mode` (`live` or `test`), `bundleIdentifier` (null outside the bundle), `executable`, `sockets` {`control`, `capture`, `playback`}, `audioFormat` {`encoding`, `sampleRate`, `channels`} (the capture format and the default playback format), `playbackSampleRates` (`[16000, 24000]`: a client checks it before sending the header), `commands` |
| `helper.quit` | — | — | `{"quitting": true}`. The helper exits 0.1 s later and removes its sockets |
| `capture.start` | `voiceProcessing` bool, `otherAudioDuckingLevel` `default`/`min`/`mid`/`max`, `advancedDucking` bool, all optional | microphone (live mode) | `source` (`microphone` or `file`), `voiceProcessing`, `startedAtUptimeNs`, `format`. Fails with `capture.alreadyRunning`, `capture.noSource` (test mode without a file) or `capture.failed` |
| `capture.stop` | — | — | `wasCapturing`, `heldByThisProcess`, `released`. Releases the device completely: the system's orange indicator turns off. Waits up to 1 s for Core Audio to confirm |
| `capture.status` | — | — | `capturing`, `source`, `voiceProcessing`, `startedAtUptimeNs`, `format`, `captureClients`, `heldByThisProcess` (from Core Audio, not from the helper's own state) |
| `capture.setVoiceProcessing` | same as `capture.start` | microphone | `voiceProcessing`, `appliedToRunningCapture`, `source`. Stored for the next `capture.start`; applied at once to a running microphone capture (the audio engine restarts, a short gap) |
| `play.stop` | — | — | `wasPlaying`, `silencedAfterMs`, `method`, `droppedStream`, plus details. See below |
| `play.duck` | `level` 0…1, default 0.25 | — | `playing`, `streamOpen`, `queuedMs`, `volume` (the duck level), `ducked`, `speechVolume`. The volume changes at once |
| `play.unduck` | — | — | same as `play.duck`, with `volume` 1 |
| `play.setVolume` | `volume` 0…1, required | — | same as `play.duck`. Sets `speechVolume`, the master volume of the assistant's speech, at once. It stays across streams and is independent of the duck: the output gain is `speechVolume × volume` |
| `play.status` | — | — | same as `play.duck` |
| `mic.users` | — | — | `processes`: [{`pid`, `bundleId`, `executable`}] of the **other** processes capturing audio input now, and `excludesPid` (the helper) |
| `hotkey.set` | `key`, `modifiers` (list of `command`, `option`, `control`, `shift`) | — | `hotkey` {`key`, `modifiers`}, `registered`. Replaces the previous hotkey |
| `hotkey.clear` | — | — | `cleared` (false when none was set) |
| `app.open` | `bundleId` or `path`, `activate` bool (default true) | — | `pid`, `bundleId`, `name`, `executable`, `active` |
| `app.activate` | `bundleId` or `pid` | — | the app, plus `activated` (macOS may refuse to activate) |
| `app.frontmost` | — | — | `app`: the frontmost app, or null |
| `window.list` | — | screen recording for titles only | `windows`: [{`windowId`, `pid`, `app`, `bundleId`, `title`, `bounds` {`x`, `y`, `width`, `height`}}], `titlesNeed`, `screenRecording`. On-screen, normal-layer windows, front to back |
| `window.focus` | `windowId` | accessibility | `windowId`, `raised`, `activated`. Checks the window first (`window.notFound`), then the permission |
| `notification.show` | `title`, `body` | notifications | `notificationId`. Needs the app bundle (`notification.unavailable` outside it) |
| `permissions.status` | `automationTargets` (bundle ids, default `["com.apple.systemevents"]`), `includeNotifications` (default true) | — | `microphone`, `accessibility`, `screenRecording`, `automation` {bundle id: status}, `notifications`, `simulated`, `bundleIdentifier`. **Never prompts** |
| `permissions.request` | `which`: `microphone`, `accessibility`, `automation`, `screenRecording`, `notifications`; `automationTarget` | — | `permission`, `result`. **Shows the system dialog.** Refused in test mode |
| `test.injectHotkey` | `phase`: `pressed` or `released` | — | `injected`. Test mode only: sends a synthetic hotkey event through the same handler as the real key |
| `test.setCaptureFile` | `path` | — | `captureFile`. Test mode only: the next `capture.start` plays this WAV. Fails with `capture.alreadyRunning` while a capture runs |

Permission states: `granted`, `denied`, `notDetermined`, `restricted` (microphone); `granted`, `notGranted`
(accessibility and screen recording: macOS does not tell "denied" from "never asked"); `granted`, `denied`,
`notDetermined`, `targetNotRunning` (automation, per target app); `granted`, `denied`, `notDetermined`,
`unavailableOutsideBundle`, `notChecked` (notifications).

### `play.stop` result

```json
{"wasPlaying": true, "silencedAfterMs": 14.0, "method": "observedRenderedSilence", "droppedStream": true, "renderQuantumMs": 10,
 "speech": "reply-42", "playedMs": 812.5, "outputEndUptimeNs": 123456789012, "audibleUntilUptimeNs": 123456789012,
 "outputLatencyNs": 0, "clock": "offlineRender"}
```

- `speech` and the timeline fields say where the speech was cut (see "The speech timeline"). They are null when nothing
  was playing, or when the cut came before the first sample reached the output.

- `method: "observedRenderedSilence"` (test mode): the time from the command to the first rendered output block that
  is silent. Measured.
- `method: "estimatedFromDeviceLatency"` (live mode): the time the stop call took, plus the output device's I/O
  buffer, plus its presentation latency, with each part in `stopCallMs`, `ioBufferMs` and `presentationLatencyMs`.
  Computed, not observed.
- `method: "notPlaying"`: nothing was playing; `silencedAfterMs` is 0.

### The speech timeline

The voice process needs to know when the assistant's own voice is sounding, to tell the person's speech from it. Every
time below is on the helper's clock (`uptimeNs`, the same clock as the events), in nanoseconds.

**Output.** `play.started` and `play.finished` (or `play.stop`) carry, for one speech:

- `outputStartUptimeNs` / `outputEndUptimeNs`: when the first sample entered the output and when the last one left it.
  The helper takes them in the audio render callback, to the sample.
- `outputLatencyNs`: the estimated time from the output to the speaker. Live: the output node's presentation latency
  plus the device's I/O buffer. Test mode: 0, because there is no device.
- `audibleFromUptimeNs` = start + latency, `audibleUntilUptimeNs` = end + latency: when the voice is estimated to sound.
- `clock`: where the time came from. `renderHostTime` (live: the host time of the render cycle), `offlineRender` (test
  mode: the offline output clock, which starts when rendering starts and advances 1/48 000 s per sample), or
  `renderCallback` (live, when the cycle had no host time: the moment of the callback, less precise).
- `offlineSinkFrame` (test mode only): the same instant as a frame index in the `--playback-sink` file.

**Capture.** `capture.clock` maps capture frames to the same clock: frame `frame` of the capture stream (16 kHz,
counted from the first byte since `capture.start`) entered the helper at `uptimeNs`. Live, that is the host time the
audio tap gives for the first sample of the buffer. `inputLatencyNs` is the estimated time from the microphone to that
point. The helper sends it when capture starts and then about once a second, so a client can correct drift.

**Mapping.** Capture frame `k` was heard at about `uptimeNs + (k − frame) / 16000 s − inputLatencyNs`, using the latest
`capture.clock` before `k`. The assistant's voice sounded from `audibleFromUptimeNs` to `audibleUntilUptimeNs`. A
capture frame inside that window, plus a margin for the room echo, overlaps the assistant's own voice.

**Precision.** In test mode both clocks are exact to the sample on their own virtual timelines; the rendered sound
starts less than 1 ms after `outputStartUptimeNs` (the resampler's delay), and the virtual clock follows the real one
within the render pacing (blocks of 10 ms). Live, the two latency estimates are not measured yet: the attended session
measures the real loop from the speaker to the microphone and compares it with the estimate.

A gap in a stream (the writer slower than real time) plays silence and does not end the speech: the window stays open
until the stream ends or stops.

### Voice processing

`voiceProcessing: true` turns on the macOS voice-processing I/O (echo cancellation, noise suppression, automatic gain)
on the microphone, and sends playback through the same audio engine, so the cancellation knows what the helper plays.
While it is on, macOS lowers ("ducks") the sound of other apps. `otherAudioDuckingLevel` and `advancedDucking` set that
ducking (`AVAudioInputNode.voiceProcessingOtherAudioDuckingConfiguration`, macOS 14+). The helper's default is `min`
with advanced ducking on: the least ducking, applied only while someone speaks. No setting turns the ducking off
completely. Keep voice processing off while only listening for the wake word.

## Events

| Event | Data | When |
|---|---|---|
| `capture.started` | same as the `capture.start` result | Capture started |
| `capture.stopped` | `reason` (`command` or `sourceEnded`), `heldByThisProcess` | Capture ended. `sourceEnded` happens in test mode when the WAV ends |
| `capture.clock` | `frame`, `uptimeNs`, `sampleRate` (16000), `inputLatencyNs` | When capture starts, then about once a second. See "The speech timeline" |
| `play.started` | `speech`, `sampleRate`, `outputStartUptimeNs`, `audibleFromUptimeNs`, `outputLatencyNs`, `clock` | The first sample of a stream reached the output |
| `play.finished` | `speech`, `playedMs`, `outputEndUptimeNs`, `audibleUntilUptimeNs`, `outputLatencyNs`, `clock` | The writer closed and the last sample left the output. For a stream with no audio, `playedMs` is 0 and the times and `clock` are null |
| `play.stopped` | the `play.stop` result | After `play.stop` |
| `play.refused` | `reason` (`busy` or `invalidHeader`) | A playback connection was closed without playing |
| `levels` | `input`, `output` (RMS, 0…1), `inputDbfs`, `outputDbfs` (−120 for silence) | About 30 times per second while capture or playback is active, and once more after both end |
| `mic.usersChanged` | `processes`, as in `mic.users` | The set of other processes capturing audio input changed |
| `hotkey.pressed`, `hotkey.released` | `hotkey` {`key`, `modifiers`} | The push-to-talk key went down or up, in any app |

`levels` are for the face only. They are not meant for the event log.

## Error codes

| Code | Meaning |
|---|---|
| `request.invalidJSON`, `request.missingCommand`, `request.invalidParams`, `request.lineTooLong` | The line itself is wrong |
| `command.unknown`, `command.testModeOnly` | The command does not exist here |
| `param.missing`, `param.invalid` | A parameter is missing or has the wrong type or value |
| `permission.missing` | The command needs `error.permission`, which is not granted |
| `permission.refusedInTestMode` | `permissions.request` in test mode |
| `capture.alreadyRunning`, `capture.noSource`, `capture.failed` | Capture |
| `hotkey.unknownKey`, `hotkey.unknownModifier`, `hotkey.needsModifier`, `hotkey.registrationFailed`, `hotkey.notSet` | Hotkey |
| `app.notFound`, `app.notRunning`, `app.openFailed` | Apps |
| `window.notFound`, `window.focusFailed` | Windows |
| `notification.unavailable`, `notification.failed` | Notifications |
| `internal` | A bug in the helper |

## The hotkey

- Keys: `a`–`z` (the ones on the US layout's letter keys), `0`–`9`, `f1`–`f20`, `space`, `return`, `tab`, `escape`,
  `left`, `right`, `up`, `down`. Names are case-insensitive.
- A function key may stand alone. Any other key needs `command`, `option` or `control`, so the hotkey never takes over
  plain typing.
- Prefer a combination with `command` or `control`. Since macOS 15, the system has refused hotkeys whose only
  modifiers are `option` and `shift` in some versions. `hotkey.set` then fails with `hotkey.registrationFailed`.
- The registration uses Carbon's `RegisterEventHotKey`. It needs no Accessibility and no Input Monitoring permission.
  It sees only the registered combination, never other keys.

## Building and testing

```
pnpm helper:build        # swift build -c release, assemble build/Crowd Control.app, sign ad hoc
pnpm helper:test         # Swift Testing: unit tests and every command over the real sockets, in test mode
pnpm helper:client:test  # the TypeScript client against the real helper and the real app
```

**The shapes live in one file:** `protocol/messages.json` has one example of every request, response and event. The
Swift tests compare what the real helper sends with it, field by field, and the TypeScript client
(`packages/assistant-helper-client`) parses every example with its schemas. A change to a message changes that file
first.

`CROWD_CONTROL_HELPER_SIGN_IDENTITY=<name>` signs with a certificate instead of ad hoc, and
`CROWD_CONTROL_HELPER_BUNDLE_VERSION=<n>` sets `CFBundleVersion`. `.build/release/crowd-control-helper-measure` runs
the timed series (`series`) and the attended steps (`echo`, `listen`, `stop`, `wait-mic-user`) against a running
helper. `measure-attended.sh` drives the session that needs the real microphone and speakers.
