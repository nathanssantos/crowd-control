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
| `--window-state <file>` | Where the window's mode, frames and glass are kept (default `<data-dir>/window.json`). The live tool keeps it in `.local/assistant-live/window.json`, so the window opens where it was left |
| `--test-mode` | WAV in place of the microphone, offline rendering in place of the speakers, no permission dialog ever, `test.*` commands on |
| `--capture-file <wav>` | Test mode only. The WAV that `capture.start` plays as if it were the microphone (16-bit or 24-bit PCM, or 32-bit float; any rate; any channel count) |
| `--playback-sink <wav>` | Test mode only. Writes everything the offline output renders (48 kHz mono, 16-bit) |
| `--deny-all-permissions` | Test mode only. Every permission reads as `denied`, so the refusal paths can be tested |

In test mode the helper never touches the microphone or the speakers. Its default devices are "Test Microphone" and
"Test Speakers", and `test.setAudioDevices` changes them.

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
{"event": "levels", "uptimeNs": 123456789012, "data": {"input": 0.12, "output": 0.0, "inputDbfs": -18.4, "outputDbfs": -120, "inputBands": [0, 0, 0.12, "…"], "outputBands": [0, 0, 0, "…"]}}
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
| `capture.start` | `voiceProcessing` bool, `otherAudioDuckingLevel` `default`/`min`/`mid`/`max`, `advancedDucking` bool, all optional | microphone (live mode) | `source` (`microphone` or `file`), `voiceProcessing`, `startedAtUptimeNs`, `firstAudio`, `format`. `firstAudio` is {`afterMs` (from the command to the first sound), `attempts`, `engineRestarts`, `input` (the device, as in `audio.devices`), `inputFormat` ({`sampleRate`, `channels`} the device negotiated, or null when unknown), `engine` (`kept` when the voice engine of the last capture was restarted, `built` for a new engine, null in test mode)}, or null when no capture runs. See "Starting the capture". Fails with `capture.alreadyRunning`, `capture.noSource` (test mode without a file) or `capture.failed` |
| `capture.stop` | — | — | `wasCapturing`, `heldByThisProcess`, `released`. Releases the device completely: the system's orange indicator turns off. Waits up to 1 s for Core Audio to confirm |
| `capture.status` | — | — | `capturing`, `source`, `voiceProcessing`, `startedAtUptimeNs`, `firstAudio`, `format`, `captureClients`, `engineRebuilds` (how many times the helper rebuilt its audio engines since it started, see "Audio devices"), `heldByThisProcess` (from Core Audio, not from the helper's own state) |
| `capture.setVoiceProcessing` | same as `capture.start` | microphone | `voiceProcessing`, `appliedToRunningCapture`, `source`. Stored for the next `capture.start`; applied at once to a running microphone capture (the audio engine restarts, a short gap) |
| `play.stop` | — | — | `wasPlaying`, `silencedAfterMs`, `method`, `droppedStream`, plus details. See below |
| `play.duck` | `level` 0…1, default 0.25 | — | `playing`, `streamOpen`, `queuedMs`, `volume` (the duck level), `ducked`, `speechVolume`. The volume changes at once |
| `play.unduck` | — | — | same as `play.duck`, with `volume` 1 |
| `play.setVolume` | `volume` 0…1, required | — | same as `play.duck`. Sets `speechVolume`, the master volume of the assistant's speech, at once. It stays across streams and is independent of the duck: the output gain is `speechVolume × volume` |
| `play.tone` | `tone`: `asleep` (the default) | — | `speech` (`tone-<n>`), `tone`, `durationMs`. A short, soft sound made on the spot (two notes, 240 ms), at the speech volume, with the usual `play.started` and `play.finished`. Fails with `play.busy` while a speech plays |
| `play.status` | — | — | same as `play.duck` |
| `mic.users` | — | — | `processes`: [{`pid`, `bundleId`, `executable`}] of the **other** processes capturing audio input now, and `excludesPid` (the helper) |
| `audio.devices` | — | — | `input`, `output`: the input and output devices the helper uses, each {`id`, `name`, `transport`} or null; `inputs`, `outputs`: every input and output device present, in the same shape; `preferredInput`, `preferredOutput`: the device ids chosen with `audio.setPreferredDevices`, or null. See "Audio devices" |
| `audio.setPreferredDevices` | `input`, `output`: a device id, or null to follow the macOS default; missing means null | — | as `audio.devices`, with the new preference. The helper uses each preferred device while it is present, and the macOS default otherwise. It never changes the macOS default. When the choice moves a running capture or output, `audio.devicesChanged` follows after the move. See "Choosing the devices" |
| `hotkey.set` | `key`, `modifiers` (list of `command`, `option`, `control`, `shift`) | — | `hotkey` {`key`, `modifiers`}, `registered`. Replaces the previous hotkey |
| `hotkey.clear` | — | — | `cleared` (false when none was set) |
| `app.open` | `bundleId`, `path` or `name` (the app's file name or its name in the person's language, without case or accents, looked up in the application folders), `activate` bool (default true) | — | `pid`, `bundleId`, `name`, `executable`, `active` |
| `url.open` | `url`, required: an `http` or `https` address | — | `url`, `opened`. Opens the address in the person's default browser. Fails with `url.invalid` for any other address and `url.openFailed` when the system does not open it. In test mode it checks the address and answers `opened: false`, without opening anything |
| `app.activate` | `bundleId` or `pid` | — | the app, plus `activated` (macOS may refuse to activate) |
| `app.frontmost` | — | — | `app`: the frontmost app, or null |
| `window.list` | `layers`: `normal` (default) or `all` | screen recording for titles only | `windows`: [{`windowId`, `layer`, `pid`, `app`, `bundleId`, `title`, `bounds` {`x`, `y`, `width`, `height`}}], `titlesNeed`, `screenRecording`. On-screen windows, front to back: by default only the normal layer (0); with `all`, also floating panels such as the assistant's widget |
| `window.focus` | `windowId` | accessibility | `windowId`, `raised`, `activated`. Checks the window first (`window.notFound`), then the permission |
| `notification.show` | `title`, `body` | notifications | `notificationId`. Needs the app bundle (`notification.unavailable` outside it) |
| `permissions.status` | `automationTargets` (bundle ids, default `["com.apple.systemevents"]`), `includeNotifications` (default true) | — | `microphone`, `accessibility`, `screenRecording`, `automation` {bundle id: status}, `notifications`, `simulated`, `bundleIdentifier`. **Never prompts** |
| `permissions.request` | `which`: `microphone`, `accessibility`, `automation`, `screenRecording`, `notifications`; `automationTarget` | — | `permission`, `result`. **Shows the system dialog.** Refused in test mode |
| `test.injectHotkey` | `phase`: `pressed` or `released` | — | `injected`. Test mode only: sends a synthetic hotkey event through the same handler as the real key |
| `test.setCaptureFile` | `path`, `atNextStart` bool (default false) | — | `captureFile`. Test mode only: the next `capture.start` plays this WAV. Fails with `capture.alreadyRunning` while a capture runs, unless `atNextStart` is true: then the running capture goes on and the next start plays the new WAV |
| `test.setAudioDevices` | `input`, `output` ({`id`, `name`, `transport`} or null; missing means null), `inputs`, `outputs` (lists of devices also present; the defaults are always present), `inputSampleRate` (8000 to 192000), `inputChannels` (1 to 8, default 1), `inputFirstAudioAfterMs` (0 to 60000, default 0), `inputProfileSwitchAfterMs` (0 to 60000), `inputSilent` bool | — | `input`, `output`: the simulated defaults. Test mode only: makes these the default devices and the lists the devices present, as if the person had switched or plugged them. A change stops the running capture or output when it followed the default and the default moved, or when its chosen device left, as a real device change does, and the helper rebuilds it on the devices it now uses. With `inputSampleRate`, the capture file is heard at that rate and channel count. The last three say how the input behaves at each `capture.start`: its first sound comes `inputFirstAudioAfterMs` after it opens; with `inputProfileSwitchAfterMs` its engine stops once at that time, as a headset that switches to its call profile; with `inputSilent` it never delivers audio |
| `window.show` | `url` (absolute), `token` (optional), `mode` (optional: `widget` or `window`) | — | the window state. Loads the page with `#token=<token>` and shows the window. The larger window comes to the person: out of the Dock when minimized, and to the Space in use when it is on another one (a full-screen window takes the person to its Space). See "The assistant window" |
| `window.hide` | — | — | the window state |
| `window.followPerson` | — | — | the window state. A shown compact window moves to the display under the pointer, in the same corner, as on a change of Space. The service sends it when the window in front changes. Nothing moves in test mode |
| `window.setFrame` | any of `x`, `y`, `width`, `height` (points, origin at the bottom left of the main screen) | — | the window state. Applies to the current mode and is remembered |
| `window.setMode` | `mode`: `widget` or `window` | — | the window state |
| `window.setInteractive` | `interactive` bool | — | the window state. Widget only: `true` (the default) takes the clicks inside the circle, `false` lets every click pass |
| `window.perform` | `action`: one of the built-in menu ids | — | `performed`, `reason` (when not performed), `state` |
| `window.setMenu` | `items`: the menu (below) | — | the window state. Replaces the whole menu |
| `window.state` | — | — | `visible` (asked to show), `onScreen` (AppKit says the window is ordered in), `seen` (shown and not hidden from the person: not minimized, not on another Space, not covered, not with the app hidden; in test mode, the same as `visible`), `mode`, `frame` {`x`, `y`, `width`, `height`}, `interactive`, `alwaysOnTop`, `fullScreen`, `url` (without the fragment), `offscreen`, `menu` |
| `window.inspect` | — | — | What decides the mouse, measured on the real objects: `windowUnderCenter` and `windowUnderCorner` (is the widget the window macOS would hit at the center and at a corner of its square), `hitCenterIsPage`, `hitCornerIsNothing`, `ignoresMouseEvents`, `canBecomeKey` (false until a click reaches the page of the compact window, and false again once it gives up the keyboard), `isKey`, `editMenu` (the entries of the Edit menu, as `title ⌘KEY action:`), `acceptsFirstMouse`, `acceptsMouseMovedEvents`, `tracksHoverWhenInactive`, `glass` (as `window.setGlass` returns it), `square`, `diameter`, `hasShadow`, `spaces` {`widget`, `window`} (the Spaces flags each window carries: `joinsAllSpaces`, `showsOverFullScreenApps`, `staysPutInMissionControl`, `skipsWindowCycling`, `opensItsOwnFullScreen`, `managedBySpaces`), `edgeBand` {`insideOwnedShare`, `outsideOwnedShare`} (the share of 96 points 2 pt inside and 2 pt outside the square's edge where macOS would hit the widget), `menuForRightClick` (the titles of the menu a right click in the middle opens), `dragRequests` (presses that started a drag), `pageLayout` {`dragAreas`, `controls`} (how many rectangles the page last reported) |
| `window.setGlass` | any of `material` (one of the list below), `emphasized` bool, `state` (`active`, `inactive` or `followsWindow`), `alpha` (0 to 1), `clipped` bool | — | `glass` {`present`, `behindWindow`, `material`, `masked`, `belowPage`, `emphasized`, `state`, `alpha`, `clipped`, `materials`}. Changes the compact window's glass at once and keeps it in the window state. See "The glass" |
| `window.replayDrag` | `x`, `y` (fractions of the page, default 0.5), `dx`, `dy` (points, default 0), `steps` (1 to 200, default 8) | — | `before`, `after` {`x`, `y`} (the widget's origin), `reachedPage` (the press went to the page). Builds a press, the drags and a release inside the app and sends them through its own event path to the compact window. For the devices test |
| `test.windowPointer` | `kind`: `moved`, `down`, `up` or `rightDown`; `x`, `y`: fractions of the page (0 to 1, from the top left, default 0.5) | — | `sent`. Test mode only: a mouse event built for that point. `down`, `up` and `rightDown` go through the window, as a click would; `moved` goes to the page, as the hover tracking delivers it. A `down` on the larger window also activates the helper and makes the window key, as a real click does, and the answer waits until the window is key |
| `test.windowKey` | `key`: one character | — | `sent`. Test mode only: a key down with ⌘ for that character, sent through the application as the keyboard delivers it, so the Edit menu answers ⌘X, ⌘C, ⌘V and ⌘A; it reaches the page only when the window is key, which the compact window becomes after a click reached its page |
| `test.windowResignKey` | — | — | `key`: whether the active window is still key. Test mode only: the active window gives up the keyboard, as when the person clicks another app |
| `test.windowReopen` | — | — | the window state. Test mode only: the same path as a click on the helper's Dock icon, which shows the hidden window again with the page it had. Before any page was shown, nothing happens |
| `test.menuSelect` | `id` | — | `selected`. Test mode only: the same path as a click on that menu item. Fails with `window.menuItemUnknown` or `window.menuItemDisabled` |
| `test.windowScript` | `script` | — | `result` (a string or null). Test mode only: runs JavaScript in the page |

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

### Audio devices

The helper always uses the macOS default input device and the default output device: the built-in microphone and
speakers, a Bluetooth headset (AirPods, for instance), a USB device or any other device macOS can use. It follows them
while it runs (ADR-0047).

- **Input and output are followed apart.** The capture uses the default input, and the speech uses the default output,
  each on its own. Headphones without a microphone become only the default output: the speech moves to them, and the
  capture stays on the default input (the built-in microphone, for instance). A headset with a microphone moves both
  sides when macOS makes it the default for both.

- **It watches the defaults.** When the person picks another device (in System Settings or the menu bar), or connects or
  disconnects one, macOS changes the default, and the helper moves the running capture and the running output to the
  new device. The service keeps running, the capture keeps its clients and its frame count, and a speech goes on where
  it stopped. Nothing of the speech is lost.
- **It rebuilds what stopped.** macOS stops an audio engine when its device changes format or goes away. That happens,
  for instance, when a Bluetooth headset switches between its music profile and its call profile (A2DP and HFP), which
  it does when its microphone opens or closes. The helper rebuilds the engine on the current defaults.
- **It waits a moment before rebuilding.** A device change sends several notices in a row. The helper acts 0.25 s after
  the last one. When the engines keep stopping without the defaults changing, it waits longer each time (0.5 s, 1 s,
  2 s, 4 s, then 8 s), until a real change of device, or 10 s without a rebuild, starts over.
- **A capture with no input device waits.** When no input device is left, the capture stays on, sends nothing, and
  `audio.devicesChanged` has `input: null`. It goes on as soon as an input device comes back. The same holds for the
  output and a speech.
- **Any format is resampled.** Capture is always 16 kHz mono, whatever the device gives: 8 or 16 kHz from a headset in
  its call profile, 44.1 or 48 kHz, one channel or several. Playback is resampled to the output device.
- `transport` is `builtIn`, `bluetooth`, `usb`, `virtual`, `aggregate`, `hdmi`, `displayPort`, `airPlay` or `other`.
  `id` is the Core Audio device UID: it stays the same when the device comes back.
- `audio.devicesChanged` comes after the move, so it names the devices in use. A move that fails is retried with the
  same waits, and the helper writes the reason to its standard error. It also comes when only the list of devices
  present or the preference changed.
- **Each engine says where it plays and in which format.** Every engine the helper starts (for a speech, a capture, or
  both with voice processing) sends `audio.engineStarted` with each side's device, the format the device negotiated
  and, for a Bluetooth device, its profile: `music` (A2DP, 44.1 kHz or more) or `call` (HFP, below 44.1 kHz). The
  voice unit puts a Bluetooth headset in its call profile on both sides, even when the input is the Mac's microphone.
  An engine that does not start sends `audio.engineFailed` with the reason, including a speech output, which nothing
  else reports. The helper writes both to its standard error too.

### Choosing the devices

A client can choose the input and the output the assistant uses, apart from the macOS default (ADR-0048).

- `audio.setPreferredDevices` takes a device id per side, or null for "follow the macOS default". The preference lives
  in the helper's memory only: the client sends it again after every connection.
- **A preferred device is used while it is present.** For each side, the helper uses the preferred device when the list
  of devices present has it, and the macOS default otherwise. Everything above (the waits, the rebuilds, the Bluetooth
  wait at capture start) works on the devices in use, so a preferred device that leaves moves that side to the default,
  and one that comes back moves it back. While a preferred device is in use, a new macOS default does not move that
  side.
- **The macOS default never changes.** Only the helper's own engines are bound to the preferred device.
- `inputs` and `outputs` list the devices with input or output streams, without the hidden ones. The defaults are always
  listed. `id` is the same Core Audio UID as in `input` and `output`.

### Starting the capture

`capture.start` answers once the microphone delivers its first sound (a buffer that is not all zeros).

- **The wait depends on the device.** The helper waits up to 0.8 s after the audio engine starts. When the engine
  opens a Bluetooth device (the input, or with voice processing on, the output too), it waits up to 4 s: the headset
  first has to switch to its call profile, which takes one to three seconds, and delivers nothing meanwhile.
- **An engine that stops while it waits is restarted in place.** The switch to the call profile changes the device's
  format, and macOS stops the engine. The helper puts a new input tap on the same engine, in the new format, and starts
  it again at once, so the microphone stays claimed and the headset keeps its call profile. Each restart gives a fresh
  wait, up to 1.6 s in all (6 s with Bluetooth), and three restarts at most.
- **A real failure fails with the device, its format and the time.** For instance: "The microphone (Built-in
  Microphone, builtIn, 48000 Hz x1) started but delivered no audio in 0.8 s." The helper then tries a new engine, as before, but starts no new attempt
  10 s after the first one, so the command answers well within the client's 20 s.
- **The voice engine of the last capture is kept, stopped.** A capture that ends on the devices it was built on keeps
  its engine with voice processing on, running no device. The next capture on the same devices starts it again in
  about 0.2 s instead of building a new one in about 1 s; a capture on other devices, a rebuild or a failed restart
  drops it (ADR-0056).
- **`firstAudio` says how long it took.** The voice pipeline writes one line per capture start to the service log:
  `capture started: first audio after 1834 ms, input Office Headset (bluetooth, 16000 Hz x1), attempts 1, engine
  restarts 1, new engine` (or `kept engine`). It also writes each engine the helper starts, once until it changes: `audio engine: output on output
  Office Headset (bluetooth, music profile, 44100 Hz x2)`, and each `audio.engineFailed` as a warning.
- The notices of the engine's own restarts reach the device follower while the capture starts; it waits for the start
  to end and then finds the engine running, so they cause no rebuild.

### Voice processing

In live mode the capture always runs through the macOS voice-processing I/O, and playback goes through the same audio
engine while the capture runs, so the echo cancellation knows what the helper plays. `voiceProcessing` switches the
processing itself: `true` applies it (echo cancellation, noise suppression, automatic gain); `false` bypasses it
(`isVoiceProcessingBypassed`). The switch is instant and never touches the engine, so it can change in the middle of a
speech. `otherAudioDuckingLevel` and `advancedDucking` set how much macOS lowers ("ducks") other apps' sound while the
unit runs (`voiceProcessingOtherAudioDuckingConfiguration`, macOS 14+). The default is `min` with advanced ducking on.
Whether the bypassed unit still ducks other apps is for the attended session to measure.

What the real devices showed (`pnpm helper:devices:test`, see `docs/assistant/helper-measurements.md`):

- `capture.start` answers when the microphone delivers its first buffer: about 1.7 s, and about 2.9 s when it comes
  right after a `capture.stop` (the devices need about 1.1 s to settle after the unit stops). A start that delivers no
  audio is retried inside the helper (see "Starting the capture").
- Starting the capture during a speech pauses that speech for about 0.6 s: macOS reconfigures the output device when the
  voice-processing unit starts. Nothing of the speech is lost; it goes on where it stopped. Starting a speech during a
  capture, and switching `voiceProcessing`, cause no pause.
- Stopping the capture releases the microphone: `capture.status` and the system's process list agree.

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
| `levels` | `input`, `output` (RMS, 0…1), `inputDbfs`, `outputDbfs` (−120 for silence), `inputBands`, `outputBands` (24 numbers each, 0…1; see "The spectrum") | About 30 times per second while capture or playback is active, and once more after both end |
| `mic.usersChanged` | `processes`, as in `mic.users` | The set of other processes capturing audio input changed |
| `audio.devicesChanged` | as the `audio.devices` result | The devices in use, the devices present or the preference changed. When a device in use changed, the capture and the output already moved to it |
| `audio.engineStarted` | `role` (`output`, `input` or `voice`), `input`, `output`: each {`device` (as in `audio.devices`), `format` ({`sampleRate`, `channels`}), `profile` (`music`, `call` or null)} or null for a side the engine does not open | An engine started or was rebuilt. See "Audio devices" |
| `audio.engineFailed` | `role`, `message` (names the device and its format when known) | An engine did not start. A capture start also fails with the same reason |
| `hotkey.pressed`, `hotkey.released` | `hotkey` {`key`, `modifiers`} | The push-to-talk key went down or up, in any app |
| `window.changed` | the window state | The window was shown, hidden, moved, resized, changed mode, entered or left full screen, or got a new menu |
| `window.menuSelected` | `id` | The person chose a menu item. Sent for every id, built-in or not |
| `window.loaded` | `url` (without the fragment) | The page finished loading |

`levels` are for the face only. They are not meant for the event log.

### The spectrum

- `inputBands` is what the microphone hears, after the voice unit. `outputBands` is the assistant's own speech, as it is
  played, after the volume.
- Each has 24 bands, from low to high, in equal mel steps from 80 Hz to 8 kHz (mel = 2595 × log10(1 + f / 700)). The
  edges are 80, 162, 254, 354, 466, 589, 725, 876, 1043, 1227, 1431, 1656, 1905, 2180, 2485, 2822, 3194, 3605, 4061,
  4564, 5120, 5736, 6416, 7168 and 8000 Hz.
- The helper measures them with Accelerate (Hann window, real FFT), over a window of 64 ms for the capture and 85 ms for
  24 and 48 kHz output. It measures again for every `levels` event.
- The audio units deliver about 100 ms at a time. The helper plays each delivery out over its own length, so every
  `levels` event has its own spectrum and its own level, about 100 ms behind the sound. `input` and `output` are the RMS
  of the sound played out since the previous event.
- A band's value is its energy in dBFS mapped onto 0…1, linear in decibels. 0 is the floor or below it: a quiet room
  gives exact zeros. 1 is the ceiling or above it. The capture maps −68 dBFS to 0 and −28 dBFS to 1. The playback maps
  −72 dBFS to 0 and −22 dBFS to 1.
- A side with no audio for longer than its last delivery and 50 ms sends 24 zeros.
- 24 coarse energies, 30 times a second, are not enough to rebuild speech. They are still kept off the event log and
  off the disk, like the levels.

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
| `url.invalid`, `url.openFailed` | Addresses |
| `play.busy` | The tone, while a speech plays |
| `window.notFound`, `window.focusFailed` | Windows |
| `notification.unavailable`, `notification.failed` | Notifications |
| `internal` | A bug in the helper |

## The assistant window

The face outside VS Code. One web page in two modes of the same window. In test mode every window is invisible
(`offscreen: true`): alpha 0, never activated, never in full screen, and the system's clicks always pass; a test
sends its own with `test.windowPointer`.

| | `widget` | `window` |
|---|---|---|
| Kind | A panel that does not activate the app (`NSPanel`, `nonactivatingPanel`) | A normal window, with a title bar |
| Level | Floating (above the windows of other apps); `window.toggleAlwaysOnTop` makes it normal | Normal; `window.toggleAlwaysOnTop` makes it floating |
| Spaces | Every Space, and over full-screen apps (`canJoinAllSpaces`, `fullScreenAuxiliary`) | Its own: it can be zoomed and enter the macOS full screen in a Space of its own |
| Focus | Clicking it does not activate the app: the app the person types in stays active. A click that reaches the page makes it the key window, so it takes the keyboard (⌘V pastes on the face) until the person clicks another app; hovering or dragging it never does | Activates like any app. The app shows in the Dock and in Cmd+Tab while this mode is on |
| Shape | A circle: a square frame (kept square when resized) with the content, the glass and the shadow masked to a circle | A rectangle |
| Background | Glass: the blur of what is behind it (`NSVisualEffectView`, `hudWindow`, behind the window, following the system appearance), under a transparent page | The page's, opaque |
| Default size | 240 pt across (160 to 480); `window.larger` and `window.smaller` step it by 40 pt | 960 × 640 |
| Moving | By any part of the page marked `data-window-drag` | By the title bar |

- **The page and the token.** `window.show` loads `url` with the token in the fragment (`#token=…`). The token goes
  only over the control socket. The helper keeps it in memory, never logs it, and never sends it back: `window.state`
  and every event carry the URL without the fragment. The page may navigate only inside the same origin (or the same
  file).
- **The mouse.** The widget takes the clicks inside its circle, without becoming the key window and without taking
  the focus from the app the person types in. The page answers the first click (`acceptsFirstMouse`), and hover and
  mouse movement reach it while another app is in front (a tracking area that is always active). A click in a corner
  of the square, outside the circle, passes to what is behind. A right click anywhere in the circle opens the menu
  below, never the web view's own menu.
- **Dragging.** The helper adds a script to the page that reports, whenever the page changes, the rectangles of
  `[data-window-drag]` and of the controls inside them (`button`, `a`, `input`, `textarea`, `select`,
  `[contenteditable]` and anything inside `[data-window-no-drag]`). At the press, the helper decides from those
  rectangles, without waiting for the page: a press on a control goes to the page; a press elsewhere in a drag area
  moves the window with the mouse, and a press and release without moving 3 pt goes to the page as a click.
- **Resizing.** The circle touches its square only at four points, and the corners outside it pass the clicks, so
  the edge cannot be grabbed in practice. The size changes with `window.larger` and `window.smaller` (in the menu),
  or with `window.setFrame`.
- **A widget stored by an older helper** comes back as a square: the shorter side, kept within the limits, anchored at
  the same bottom right corner. A widget stored at 168 pt, the old default, comes back at the new default.
- **Memory.** Mode, size and position of each mode, always-on-top and the glass go to the window state file and come
  back on the next start. A frame whose center is on no screen comes back in the default corner, with its size.
- **Voice does not depend on the window.** Showing, hiding and changing mode change nothing in capture and playback.

### The menu

The right-click menu is data. The service sends it with `window.setMenu` and may replace it at any time:

```json
{"items": [
  {"id": "window.maximize", "label": "Maximizar"},
  {"id": "window.toggleAlwaysOnTop", "label": "Sempre na frente", "checked": true},
  {"separator": true},
  {"label": "Mais", "items": [{"id": "ask.later", "label": "Perguntar depois", "enabled": false}]}
]}
```

- An item has `id`, `label` (1 to 120 characters), `enabled` (default true) and `checked` (default false). A separator
  is `{"separator": true}`. An item with `items` opens a submenu, one level deep, and needs no `id`. At most 64 items per
  level.
- A click sends `window.menuSelected` with the item's `id`. A disabled item cannot be chosen.
- These ids are built in: the helper also executes them on its own, so the menu works when the service is slow:
  `window.maximize` (to window mode, zoomed), `window.fullScreen` (to window mode, macOS full screen), `window.compact`
  (back to the widget, leaving full screen first), `window.larger` and `window.smaller` (the compact circle, 40 pt at
  a time, kept at the same bottom right corner; in window mode they do nothing and answer `notCompact`),
  `window.toggleAlwaysOnTop` (its check mark follows the real state), `window.hide`. Any other id is only passed on.
- Until the service sends a menu, the helper shows a fallback with the built-in ids and labels in Portuguese.
- The helper's main menu has an Edit menu ("Editar": Recortar ⌘X, Copiar ⌘C, Colar ⌘V, Selecionar tudo ⌘A). It is
  what brings those keys to the page in both modes.

### The glass

The compact window's glass is an `NSVisualEffectView` behind the window, masked to the circle with `maskImage`, in the
active state, so the panel keeps the active look whether or not it is the key window. `window.setGlass` changes it while the window
is open, to choose by eye. The default is `hudWindow`.

- `material`: the system's materials whose AppKit description is not opaque. `hudWindow` (heads-up display
  windows), `popover`, `menu`, `sidebar` (window sidebars), `sheet`, `headerView` (in-line header and footer views),
  `titlebar`, `toolTip`, `fullScreenUI` (full-screen modal interface) and `underWindowBackground` (under window
  backgrounds). Left out: `windowBackground` and `contentBackground` (opaque, in AppKit's words), `selection` (the
  selection highlight) and `underPageBackground` (behind document pages).
- `emphasized`: AppKit's emphasized look. Only some materials change with it.
- `state`: `active` (the default), `inactive` or `followsWindow`.
- `alpha`: how much of the glass is drawn, 1 by default.
- `clipped`: whether the page's container is also clipped to the circle (on by default). AppKit documents the mask
  of the glass; it does not say whether an ancestor's clipping changes the blending, so this decides it by eye.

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

`crowd-control-helper-measure spectrum --binary <helper> --voice-processing on` opens the real microphone and
speakers: it measures the helper's CPU while idle, listening and speaking, and prints the bands it sent.

**The shapes live in one file:** `protocol/messages.json` has one example of every request, response and event. The
Swift tests compare what the real helper sends with it, field by field, and the TypeScript client
(`packages/assistant-helper-client`) parses every example with its schemas. A change to a message changes that file
first.

`CROWD_CONTROL_HELPER_SIGN_IDENTITY=<name>` signs with a certificate instead of ad hoc, and
`CROWD_CONTROL_HELPER_BUNDLE_VERSION=<n>` sets `CFBundleVersion`. `.build/release/crowd-control-helper-measure` runs
the timed series (`series`) and the attended steps (`echo`, `listen`, `stop`, `wait-mic-user`) against a running
helper. `measure-attended.sh` drives the session that needs the real microphone and speakers.
