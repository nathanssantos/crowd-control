# ADR-0037 — The assistant's voice runs on the machine: whisper.cpp, Kokoro, Silero VAD and openWakeWord

- **Status:** proposed. The numbers come from synthetic voices; the measurement with the owner's recordings is still
  missing
- **Date:** 28/11/2026

## Context

The voice assistant (`docs/assistant-plan.md`) listens, transcribes, speaks and wakes up by its name. All of it runs
on the Mac, for free, and the audio does not leave the machine (plan, section 9.5). Phase T0 measured each piece on
files, on an M3 Pro with 18 GB. The numbers are in `docs/assistant/voice-measurements.md`. Facts that weigh:

- the native helper (ADR-0036, `native/helper/PROTOCOL.md`) delivers and receives PCM s16le, 16 kHz, mono, over a
  socket;
- VS Code dictation did not transcribe Portuguese on this machine, according to the measurement of the helper track;
- memory is already contested: 4.1 GB of swap in use out of 5.1 (plan, section 4.2).

## Decision

1. **A `voice/` folder, in Python, with `uv`.** Python is pinned to 3.12, because Kokoro asks for less than 3.13. The
   environment and the models live in the data folder (`.local/` in development), never in the repository nor in the
   `.vsix`. The setup shows the size of each file before downloading and refuses a file whose checksum does not match.
2. **Transcription: whisper.cpp with Metal, through the official `whisper-server`**, compiled from tag v1.9.6.
   - **large-v3-turbo** for requests and dictation: 0.8 to 1.1 s per utterance of 3 to 22 s, 7.1% error on commands
     with a glossary (14.1% without), 13.0% on dictation of requests with code terms. 2.0 GB of memory.
   - **small** for listening for the wake word and for the confirmation: 0.2 to 0.6 s per utterance, 0.87 GB. On the
     wake word it gets as many right as large (16 of 24 against 14 of 24) and costs a quarter of the time.
   - **Why the server:** the model loads once and stays in memory; it runs in a separate process, and stopping the
     process gives the memory back (the plan already predicts unloading whisper when nobody speaks; it comes back in
     0.7 s with the file in the cache); the Node service can call it the same way; and it comes from the same code we
     compile, with Metal. The per-call binary would reload the model on every utterance (6.6 s with a cold disk). The
     PyPI bindings bring their own copy of whisper.cpp, of another version.
   - **Each transcription carries a glossary** in the `prompt`: projects, session titles, the everyday English terms
     and the assistant's name. The glossary cuts the error in half. The name in the glossary makes whisper write the
     name instead of a known word.
3. **Speech: Kokoro on the CPU, sentence by sentence.** The first audio comes out 0.35 to 0.45 s after the text;
   Kokoro generates speech 9 times faster than real time; 1.74 GB of memory in the process. The default voice is
   `pm_alex`, chosen by the owner by listening to the samples; the voice is a setting. The output is 24 kHz.
   Resampling to the helper's 16 kHz costs 1 ms and removes less than 1% of the energy (the 8 to 12 kHz band). When the
   helper offers 24 kHz, the voice process writes 24 kHz, with the helper's stream header.
4. **Speech detection: Silero VAD v6.3 in ONNX**, called directly through `onnxruntime`, without the `silero-vad`
   package (which pulls in `torchaudio`). An utterance closes after 400 ms of silence.
5. **The wake word has two forms, and the choice is by phrase:**
   - **with a trained model of the phrase:** the openWakeWord detector runs all the time, and the confirmation by
     transcription (small, on a 2.3 s window) confirms each trigger. The ready-made detector (`hey_jarvis`) cost 2.9% of
     a core, 182 MB and 27 ms of delay;
   - **without a model:** listening by transcription. The VAD cuts out each utterance, small transcribes it, and the
     phrase is searched for in the text. It caught 23 of 24 wake words followed by a request and 13 of 24 wake words on
     their own, with 0 false accepts in 137 utterances, 1% of a core and 0.61 s of delay.
6. **The phrase search is a pure, generic function.** The name and the phrases are settings (`{nome}` inside the
   phrase). The tolerance came from how whisper wrote the default name spoken by 12 voices, and each rule has a test
   that fails without it. The default name only appears in `voice/src/assistant_voice/defaults.py`, and a test locks
   that.
7. **A long-running voice process** brings everything together (`voice/PROTOCOL.md`). It reads the helper's
   `capture.sock` and writes to its `playback.sock`, and talks to the service through JSON lines on its own socket. It
   does not send commands to the helper: the service owns the control socket. large unloads after 90 s without use;
   small stays for the wake word. Measured end to end with the helper in test mode: the request arrives 1.4 s after the
   end of the utterance (2.8 s with large unloaded), the voice starts 0.31 s after `speak`, and the person speaking
   over its voice is reported in 46 ms. Idle, the process weighs 1.7 GB and 3.3% of a core.
8. **English in the middle of Portuguese, in both directions** (plan, section 4.3).
   - **When listening:** a vocabulary the service sends (skills, projects, sessions) plus 47 fixed terms in a data file
     becomes the whisper prompt, cut at 700 characters, the best measured. Then a conservative correction brings the
     term back to the right form. With synthetic voices, large went from 30% of the terms right (with nothing) to 52%
     (with the vocabulary) and 65% (with the correction), without correcting any word of the 160 utterances with no
     term. The language stays fixed at `pt`: automatic switched sentences to other languages.
   - **When speaking:** the vocabulary term comes out with English phonemes, from the dictionary that comes with
     Kokoro, inside the Portuguese sentence, in the same voice. Transcribed back, the speech kept 58 of 81 terms,
     against 30 when read in Portuguese. Text that cannot be read as it is becomes speakable text; the caption keeps
     the original.
9. **The trained model of the phrase comes later,** trained on the Mac itself, with Kokoro and Piper utterances in
   Portuguese. The research and the list of what to download are in `docs/assistant/voice-measurements.md`. It was not
   trained in this phase.

## Consequences

- Everything loaded (Kokoro, detector, VAD, whisper large and small) needs a 4.4 GB peak. Without small, 3.6 GB. With
  another project's gate running at the same time, memory gets tight: unloading large when nobody speaks becomes a
  requirement, not an option.
- The first audio of the answer depends on the brain, not on the voice.
- PyTorch comes in only because of Kokoro: 569 MB of the environment's 1.3 GB.
- The `voice/` folder has its own tests (`pnpm voice:test`), outside `pnpm gate`, because they need the models.
- The connection with the helper and with the service comes after the tracks are joined. All components already
  receive 16 kHz mono PCM and return PCM, as the helper speaks it.

## Rejected alternatives

- **Porcupine:** the free plan ended on 30/06/2026 (plan, section 3).
- **Vosk with a grammar:** the grammar only chooses between words the model knows, and an invented name is not there.
- **whisper large for listening for the wake word:** it gets the same right as small and costs 3.6 times more time and
  2.3 times more memory.
- **Only small for everything:** double the error of large on commands (15.1% against 7.1%) and on dictation (24.6%
  against 13.0%).
- **Python bindings of whisper.cpp (PyPI):** they bring another copy and another version of whisper.cpp, with Metal to
  be checked.
- **Kokoro in ONNX (`kokoro-onnx`):** it would remove PyTorch, but the weights and the voices come from a third-party
  repository, outside the official sources.
- **The `silero-vad` package from PyPI:** it pulls in `torchaudio`; the ONNX model alone is enough.
- **VS Code dictation for the sessions:** it did not transcribe Portuguese on this machine.
