# ADR-0047: the helper follows the macOS default audio devices

- **Status:** accepted. A real Bluetooth headset was measured on 01/12/2026 (item 8); whether its sound is audible is
  for the attended session. ADR-0048 adds a choice of the assistant's own devices on top of this decision;
  "Automático" keeps this behaviour
- **Date:** 30/11/2026

## Context

The owner asked: "Make it work with Bluetooth headsets and others. And when the active device changes on the Mac, it
must switch along automatically."

Until now the helper (ADR-0036) built an `AVAudioEngine` for each capture or speech. A new engine takes the default
input and output devices of that moment, and the capture converted whatever the device gave to 16 kHz mono. So a
headset that was already the default worked. But nothing watched the devices after that:

- macOS stops an `AVAudioEngine` when its device changes format or goes away, and posts
  `AVAudioEngineConfigurationChange`. Nobody restarted it. The capture stayed "on" and delivered nothing, and a speech
  stopped in the middle, until the service restarted.
- A new default device (picked in System Settings or the menu bar, or a headset that connects) was used only by the
  next engine, and an engine lives as long as the call.
- A Bluetooth headset changes format on its own: it leaves its music profile (A2DP) for its call profile (HFP, 8 or
  16 kHz) when its microphone opens, and comes back when the microphone closes. Each switch stops the engines.

A branch put on hold (`front/assistant-helper`, commit 8bb718d) listed the input devices and let a setting pick the
microphone. In automatic mode it preferred the built-in microphone to a Bluetooth default.

## Decision

1. **The helper always uses the default input and output devices**, and follows each one on its own. It never picks a
   device of its own. The person picks the device the way they do for any Mac app. Headphones without a microphone
   take only the speech, and the capture stays on the default input. A headset with a microphone takes both sides when
   macOS makes it the default for both.
2. **It watches the defaults and its own engines.** Core Audio tells it when the default input, the default output or
   the device list changes. Each engine tells it when macOS stopped it (`AVAudioEngineConfigurationChange`).
3. **It decides on the facts, after a short wait.** 0.25 s after the last notice, the helper compares the devices its
   engines were built on with the current defaults, and checks whether a wanted engine stopped. It rebuilds only when
   one of the two is true, so a notice caused by its own engines changes nothing. While the engines keep stopping with
   the same devices, each wait doubles, up to 8 s. A real change of device, or 10 s without a rebuild, starts over at
   0.25 s. This keeps a headset that flips between profiles from rebuilding in a loop.
4. **A rebuild keeps the state.** It stops the engines and builds new ones on the current defaults. The capture keeps
   its clients, its frame count and its clock; a speech goes on where it stopped; the call, the hold to talk and the
   echo cancellation (the voice unit plays the speech it hears) stay as they were. With no input device at all, the
   capture stays on, sends nothing, and goes on when a device comes back.
5. **The helper says which devices it uses.** `audio.devices` and the event `audio.devicesChanged` name the input and
   the output ({`id`, `name`, `transport`}). The event comes after the move. The voice pipeline logs each change and
   keeps the names in its diagnostics (`inputDevice`, `outputDevice`).
6. **Test mode simulates the devices.** `test.setAudioDevices` changes the default devices and the format of the input.
   Like a real device change, it stops the running capture and output, and the same code rebuilds them. The tests prove
   with it that the capture and the speech go on, that a missing device falls back to the new default, and that 8 kHz
   mono and 44.1 kHz stereo both arrive as 16 kHz mono with the right pitch.
7. **A capture start waits for the device, not for a fixed time** (added on 30/11/2026). With a Bluetooth headset as
   both defaults, every start failed: "The microphone started but delivered no audio", four times in a row. A start
   waited 0.8 s for the first sound, then threw the engine away. The headset needs one to three seconds to switch to
   its call profile when its microphone opens, delivers nothing meanwhile, and the switch stops the engine. Each new
   attempt closed the microphone and opened it again, so the headset started over. Now:
   - the wait is 4 s when the engine opens a Bluetooth device, and stays 0.8 s otherwise;
   - an engine that stops during the wait gets a new input tap in the new format and starts again at once, on the same
     engine, so the microphone stays claimed. Three restarts at most, and the whole wait never passes 1.6 s (6 s with
     Bluetooth);
   - no new attempt starts 10 s after the first one, so a real failure answers before the client gives up at 20 s, with
     the device and the time in the message;
   - `capture.start` reports `firstAudio`, and the voice pipeline logs the time to the first sound for each start.
   Voice processing stays on with a Bluetooth headset: the voice unit takes the headset's call profile on both sides,
   as calls do on macOS. Test mode simulates the slow headset (`inputFirstAudioAfterMs`, `inputProfileSwitchAfterMs`,
   `inputSilent`).
8. **Each engine names its device and format, and a failed one is reported** (added on 01/12/2026). With a headset as
   the default, a speech the person did not hear left no trace: the service log had no line about where it went, and
   a speech output that failed to start was dropped in silence. Measured on the real headset (round 12 of
   `docs/assistant/helper-measurements.md`), the helper did play on it in its music profile. Now:
   - every engine the helper starts sends `audio.engineStarted` with each side's device, the format the device
     negotiated and, for Bluetooth, its profile: music (44.1 kHz or more) or call (below). A rebuild after a profile
     switch sends a new one, so the switch shows;
   - an engine that does not start sends `audio.engineFailed` with the reason. A failed speech output marks the output
     failed; a capture engine that fails while the microphone is open marks the microphone failed with the reason. A
     capture start still fails as before, and its message now has the format too;
   - `capture.start` reports the input format in `firstAudio`;
   - the voice pipeline writes each engine to the service log once until it changes, and each failure as a warning;
   - `pnpm helper:headset:probe` runs the helper's own engines on the current defaults, outside the service, plays
     short quiet tones and reports the device, the format, the frames that arrive and the devices that ran. It is not
     part of any gate.

## Alternatives

- **Restart the same engine** after `AVAudioEngineConfigurationChange`. Its input tap keeps the old format, and a tap
  whose format no longer matches the device makes `AVAudioEngine` throw. A new engine reads the new format. The start
  is the exception (item 7): there the helper removes the tap and puts a new one in the new format before it starts
  the same engine again, because a new engine would let the headset leave its call profile.
- **Capture without voice processing on a Bluetooth input**, with only the echo guard against the assistant's own
  voice. Nothing showed that the voice unit fails on a headset: the failure came from the short wait. This stays the
  next step if the live check shows the voice unit delivers nothing on the call profile.
- **Let a setting pick the microphone** (the branch on hold). The owner asked to follow the Mac, and preferring the
  built-in microphone to a Bluetooth default goes against "make it work with Bluetooth headsets". The branch stays on
  hold. A setting can come back on top of this decision, if the owner wants it.

## Consequences

- With voice processing on, the capture and the speech run in one engine, so that the echo cancellation hears the
  speech. A change of the output alone rebuilds that engine too: the capture stays on the same input device, but has
  the same short gap.
- A device change costs a short gap in the capture: the rebuild, and about 1.2 s more when the voice unit restarts
  (the devices need that time after it stops). The audio of the gap is lost. A speech only pauses.
- The device names reach no screen yet. The face and the diagnostics view would need a design for that.
- Whether the voice unit cancels the echo as well on a Bluetooth headset as on the built-in devices is for the attended
  session to measure.
- With voice processing on, the voice unit puts a Bluetooth headset in its call profile even when the input is the
  Mac's microphone, so the speech is heard at call quality while the microphone is open (measured on 01/12/2026).
  Headphones without a microphone have no call profile, so they should keep their music profile; no such headphones
  were measured.
