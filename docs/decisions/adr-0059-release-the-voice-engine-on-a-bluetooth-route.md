# ADR-0059: the helper does not keep its voice engine on a Bluetooth route

- **Status:** accepted. Asked by the owner on 21/12/2026; the headset check is in Results
- **Date:** 21/12/2026
- **Amends:** [ADR-0056](adr-0056-keep-the-voice-engine-between-captures.md) (keep the voice engine between captures).
  [ADR-0047](adr-0047-follow-the-default-audio-devices.md) and [ADR-0048](adr-0048-choose-the-assistant-audio-devices.md)
  stay as they are: the helper follows the macOS defaults, or the devices the owner chose, and never changes a default.

## Context

The owner said the headset kept falling into its call profile (16 kHz mono) while nobody was talking to the assistant
and no call was open. He asked for the behaviour of any app that uses a microphone: listen on the configured device,
follow it when it changes, and let the headset go back to music quality when the microphone closes.

On 21/12/2026, with no process running audio input or output, setting the JBL headset as the default input dropped
its output from 44.1 kHz to 16 kHz within 2 seconds. The helper was holding a kept voice engine (ADR-0056), built on
the built-in microphone with the headset as output. The service log showed no capture at that moment, only the device
change.

ADR-0056 measured that a stopped voice engine holds nothing, but on the built-in microphone and speakers only. It left
the headset for an attended session. A stopped engine with voice processing on still owns its voice unit, which
follows the default devices. With a Bluetooth device in the route, that is enough to keep or bring the headset into
its call profile.

## Decision

1. **A capture on a route with a Bluetooth input or output does not keep its engine.** The engine is released when
   the capture ends, so the headset leaves its call profile as with any app that closes its microphone.
2. **A kept engine is released when the devices change.** On every device change (a default, the device list or the
   owner's choice), the helper drops the kept engine unless the new choice is the same and has no Bluetooth device.
   Before, only a rebuild of running engines released it.
3. **Everything else in ADR-0056 stays.** On the built-in microphone and speakers, or any route without Bluetooth, the
   engine is kept and the next press restarts it in about 0.1 s.

## Results

Unit rule: `KeptVoiceEngine.staysKept` and `keepsAfterCapture`, in `KeptVoiceEngineTests`. Both new cases fail
without the Bluetooth rule.

The headset check on the owner's machine is recorded in the history of this decision when it runs.

## Alternatives

- **Keep the engine and pin it to the built-in microphone.** It changes the device the owner configured. Rejected:
  the owner wants the assistant to listen on the configured device.
- **Switch the macOS default input away from the headset between captures.** That is what the removed background
  switcher did. Rejected: it changes a default, against ADR-0047 and ADR-0048.
- **Release the engine after every capture, on every route.** It brings back the 1 s start on the built-in
  microphone that ADR-0056 removed, with no gain where no Bluetooth device is involved.

## Consequences

- With the headset, each press builds the voice engine again: about 1 s more before the first word, on top of the 1 to
  3 s the call profile takes. The face keeps showing "listening" only once the audio flows (ADR-0056 item 5).
- Releasing the engine drops the other outputs of the device for about 0.3 s, twice, at the end of a headset capture
  and at a device change.
- The headset is in its call profile only while the assistant listens, or while another app uses its microphone.
