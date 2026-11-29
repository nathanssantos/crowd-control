# ADR-0032 — Talking to an agent through VS Code dictation

- **Status:** accepted
- **Date:** 28/11/2026

## Context

The person wants to send the request to an agent by speaking, without typing. The conversation stays in the terminal,
with Claude Code itself ([ADR-0029](adr-0029-extensao-do-vscode.md)). The request needed a free and reliable
solution, and a clear place for the button.

Read in the installed VS Code 1.148 (folder `Contents/Resources/app/out`, read-only) and measured in the proof:

- Dictation in the terminal is two commands: `workbench.action.terminal.startVoice` ("Start Dictation in Terminal")
  and `workbench.action.terminal.stopVoice` ("Stop Dictation in Terminal"). The first one also stops, if it is already
  recording. The names `workbench.action.terminal.startDictation` and `stopDictation` only exist as translation keys of
  those titles: VS Code's command list does not have them.
- The built-in engine runs on the computer itself. The audio comes from the microphone in the window (`getUserMedia`,
  16 kHz, mono). Transcription runs in a separate VS Code process (`localTranscriptionMain`), with the model
  `nemotron-3.5-asr-streaming-0.6b`. Measured on this machine: the model is 757 MB and the engine that runs it, 70 MB.
  Both stay in the VS Code user folder and download once.
- The built-in one runs on macOS with Apple silicon, Linux (x64 and arm64) and Windows (x64 and arm64). It does not
  run on an Intel Mac. It does not ask for a Copilot account. It respects `dictation.enabled`.
- The text goes into the terminal through `sendText` with no line break: it never presses Enter.
- Dictation stops on its own when another terminal becomes active, when the terminal closes, at 20 min, and when the
  person clicks the microphone it draws in the terminal.
- The language hint is `agents.voice.language`. Portuguese is the value `pt`, which VS Code reads as `pt-PT`. With the
  automatic hint, VS Code uses the language of its own interface, not the system's.
- Measured with a simulated microphone: with the hint `pt` or `pt-BR`, dictation transcribes nothing and stops after a
  minute ("transcription stream stalled for 60000ms"). With `en` or the automatic one on an English interface, it
  transcribes: "fix the total of the cart" became "fix the total of the card". Speech in Portuguese, with the
  automatic hint, comes out garbled: "corrige o total do carrinho" ("fix the cart total") became "Toda do curso".
- With `dictation.experimental.llmCleanup` on (the default), VS Code sends the transcribed TEXT to a Copilot model to
  clean it up. The audio does not go.
- The VS Code command disappears from the palette when the AI features are off (`chat.disableAIFeatures`). Called by
  the extension, it runs anyway: the proof runs with that setting off.
- No API tells the extension whether dictation is recording. The menus and the keys read the
  `terminalDictationInProgress` key.

## Decision

1. **The engine is VS Code dictation.** The extension does not record audio or carry a model. It only focuses the
   right terminal and calls `startVoice` or `stopVoice`.
2. **The microphone stays on the session.** Each session in "Sessões" ("Sessions") and each session that waits in
   "Precisa de você" ("Needs you") has the action "Falar com esta sessão" ("Talk to this session"). It finds the
   session's terminal the way "Ir para o terminal" ("Go to terminal") finds it (the process chain, then the folder),
   focuses that terminal and starts dictation in it. While recording, the same row shows "Parar de gravar" ("Stop
   recording").
3. **A session outside VS Code has no microphone.** Dictation only reaches a VS Code terminal.
4. **The status bar shows the recording**: "● Gravando · <projeto>" ("● Recording · <project>"), with the session's
   name in the accessible name. Clicking stops dictation.
5. **⌥⌘V turns dictation on and off in the focused terminal** (Ctrl+Alt+V on Linux and Windows). It is the key VS Code
   already uses to dictate in the editor. ⌥⌘M, proposed before, has no shortcut in VS Code, but VS Code's Window menu
   on macOS has "Minimizar" ("Minimize") (⌘M), and macOS usually binds ⌥⌘M to "Minimizar todas" ("Minimize All").
   This was not measured: hence the change.
6. **Sending is always the person's.** The text goes into Claude Code's input. The person checks it and presses Enter.
   There is no setting to send on its own.
7. **"Crowd Control: Preparar o ditado"** ("Crowd Control: Prepare dictation") shows the state (does dictation run on
   this machine? `dictation.enabled`, the language hint, the model cleanup) and offers, only on a click, to turn off
   the cleanup. No VS Code setting changes without that click. It does not offer the `pt` hint, because that hint
   makes dictation stop transcribing. With the hint in Portuguese, it warns and offers to go back to automatic.
8. **Where the built-in one does not run**, the microphone says so and points to the VS Code Speech extension, which
   brings dictation to VS Code. There is no fallback engine of ours.

## Consequences

- Dictation is free and the audio does not leave the machine. The first use downloads the model (about 830 MB).
- **Portuguese does not yet work well in the built-in dictation of VS Code 1.148.** The microphone, the recording and
  the text input work. What fails is the transcription in Portuguese. That is VS Code's, and the engine choice stands
  for when it improves. If the proof with the person's voice confirms the failure, the closest alternative is Claude
  Code's `/voice`, with the privacy cost described below.
- VS Code dictation is marked as experimental. A new VS Code may change the commands. The automatic proof catches
  that.
- The status bar is ours and does not see dictation stop on its own. It disappears when we stop, when another terminal
  becomes active, when the terminal closes and at 20 min. If the person stops through the microphone inside the
  terminal, the bar stays until the next click on it, which only confirms the stop. The row buttons and the keys always
  read the right state.
- In one round of the proof, stopping right after starting, before dictation heard the first word, did not stop VS
  Code's dictation. The likely cause is the model still loading. The proof now stops only after hearing the word.
- With the cleanup on and Copilot connected, the dictated text goes to a Copilot model. "Preparar o ditado" lets the
  person turn that off.

## Rejected alternatives

- **Claude Code's own `/voice`.** It is free, spends no tokens and understands Portuguese (`language: pt`). But the
  audio goes to Anthropic's servers, and it records while the space bar is held inside the program. An extension
  cannot hold that key.
- **whisper.cpp.** It runs on the computer, but the extension would have to record the microphone and carry the model.
  That is what VS Code already does.
