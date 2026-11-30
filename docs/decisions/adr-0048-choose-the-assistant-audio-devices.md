# ADR-0048: the person can choose the assistant's own audio devices

- **Status:** accepted. Whether the voice unit takes a chosen device on real hardware is for the attended session
- **Date:** 30/11/2026

## Context

ADR-0047 made the helper follow the macOS default input and output, and left a setting out ("a setting can come back on
top of this decision, if the owner wants it"). The owner then asked: "Put an audio device selector next to the volume
controls. It switches automatically as it already should, but also allows switching manually, just like on the Mac."

The owner decided:

- the manual choice changes only the assistant, never the macOS default;
- two choices, "Entrada" (input) and "Saída" (output), in the face's volume panel;
- the first option of each is "Automático (padrão do Mac)": today's behaviour;
- a chosen device that disappears falls back to the macOS default until it comes back, then the assistant returns to
  it, and the face shows that state honestly;
- the choice persists across restarts of the service.

## Decision

1. **Two settings, one per side.** `inputDevice` and `outputDevice` in the assistant settings (ADR-0040), each
   `{id, name}` or `null`. `null` is "Automático": follow the macOS default, as in ADR-0047. `id` is the Core Audio
   device UID, which stays the same when the device comes back. The name is kept so the face can show a chosen device
   that is not connected. Both are free settings that take effect at once.
2. **The helper lists the devices and takes a preference.** `audio.devices` and `audio.devicesChanged` also carry
   `inputs` and `outputs` (every device with input or output streams, hidden devices left out, the defaults always
   listed) and `preferredInput` and `preferredOutput`. The new command `audio.setPreferredDevices` takes `input` and
   `output` (a device id or `null`). The helper never changes the macOS default.
3. **The helper uses the preferred device when it is present, and the default otherwise.** The devices in use are
   chosen per side: the preferred device if the device list has it, else the default. The follower of ADR-0047
   compares these devices, not the defaults, so its waits, its pacing and its rebuilds stay the same. A preferred device
   that leaves moves that side to the default, and one that comes back moves it back. With a preferred device in use, a
   new macOS default changes nothing on that side.
4. **The live engines are bound to the chosen device.** Only a side that has a preferred device present is bound
   (`AUAudioUnit.setDeviceID` on the input node, the output node, or both with voice processing on). A side on
   "Automático" is built as before. The Bluetooth wait of ADR-0047 item 7 reads the device in use, so a chosen headset
   gets the longer wait too.
5. **The pipeline sends the preference and passes the lists on.** The voice pipeline reads the two ids from its
   settings, sends them at every connection to the helper and again when the settings change them. It keeps the
   helper's lists and tells the service of each change. The service records `assistant.audio_devices_changed` with
   `{input, output, inputs, outputs}` (each device `{id, name}`), and `null` when the voice stops.
6. **The face shows the two choices in the volume panel.** Below the speech rate, with the panel's small selects:
   "Automático (padrão do Mac)" first, then the listed devices. A chosen device the list does not have is shown as
   "<name> (indisponível)". Before the voice lists the devices, both choices show what is saved and cannot change.
7. **Test mode simulates the lists.** `test.setAudioDevices` takes `inputs` and `outputs`. A simulated engine stops
   when it followed the default and the device in use changed, or when its chosen device left the list, as a real one
   would. The simulated service takes `{kind: "audio_devices", audioDevices}` on `POST /api/assistant/simulate`.

## Alternatives

- **Change the macOS default from the face.** Rejected by the owner: the choice is the assistant's only.
- **Keep the choice in the helper.** The helper has no storage of its own and restarts with the service. The settings
  registry already persists, validates and lets the assistant change a setting when asked.
- **Prefer the built-in microphone in "Automático"** (the branch on hold, `front/assistant-helper`). "Automático" stays
  the Mac's default, as ADR-0047 decided; a person who wants the built-in microphone chooses it.

## Consequences

- The device list reaches a screen for the first time. The diagnostics view still shows only the devices in use.
- Binding an engine with voice processing on to a device that is not the default is not measured on real devices yet.
  If the voice unit refuses it, the capture start fails with the device name in the message, and "Automático" brings
  the old behaviour back. The attended session checks it with a USB microphone and a Bluetooth headset.
