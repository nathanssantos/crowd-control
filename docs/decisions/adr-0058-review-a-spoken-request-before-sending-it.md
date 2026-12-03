# ADR-0058: review a spoken request in the Claude Code input box before sending it

- **Status:** accepted. The place of the switch was chosen by the owner on 02/12/2026
- **Date:** 02/12/2026
- **Builds on:** [ADR-0039](adr-0039-voice-on-a-project-conversation.md) (the voice on a project conversation, typed
  into its terminal), [ADR-0040](adr-0040-one-settings-registry.md) (one settings registry) and
  [ADR-0054](adr-0054-an-image-pasted-on-the-face-goes-with-the-next-request.md) (an image pasted on the face goes with
  the next request)

## Context

The owner asked for a mode where he speaks, the words are transcribed, and they stop in the Claude Code input box,
as if he had typed them. Nothing is sent. He reviews and edits the text there, and sends it himself. The mode is off
by default, and it must be possible to turn it on from the face and from every other place that has the controls.

Before this decision a spoken request to a project conversation either waited in the preview on the face, with a
countdown, "Mandar agora (Enter)" and "Cancelar (Esc)" (`projectRequestDelayMs`), or was typed into the terminal and
submitted with Enter at once. The owner confirmed that, with the mode on, the preview and its countdown do not appear
at all: the text goes straight into the input box.

Claude Code reads the input box only when the person presses Enter. Its `UserPromptSubmit` hook then reports the
prompt, and the terminal brain already follows a prompt the person typed as a turn of its own
([ADR-0052](adr-0052-a-spoken-request-is-matched-to-its-turn-by-the-transcript.md)).

## Decision

1. **One setting, `reviewBeforeSending`, off by default.** It lives in the settings registry like `voiceOn`: the
   service keeps it, every window reads it, and it changes by voice for free ("revisar antes de enviar o pedido
   falado"). Off, everything works as before.
2. **On, a spoken request to a conversation that has an input box is typed without Enter.** The runtime asks the brain
   of the face whether it can place text (`Brain.canPlace`) and, if so, hands it the words (`Brain.place`). The brain
   types them with the same command as before, now with `submit: false` (`type_into_session` or
   `type_into_terminal`). The extension pastes the text in bracketed paste and leaves out the Enter. The typing still
   waits while the session shows a permission prompt, as any typing does.
3. **A placed request opens no turn.** No "thinking", no preview, no countdown, no automatic send, no person line on
   the face: the text in the Claude Code box is the feedback (the owner's choice on 02/12/2026). The call stays open and listening as after any request. A request said while the conversation works is
   placed too, and the running answer goes on. A second request placed before any send goes after a space, so the
   words do not join.
4. **The send is the person's.** When he presses Enter in Claude Code, the prompt arrives as a typed prompt and the
   face follows it as any typed turn: a person line with the words he sent, "thinking", and the spoken answer.
5. **Pasted images go with the placed text.** The image list of the face is taken when the text is placed, the path
   of each image is added after the words, and the list empties, as on a normal send. The 30-minute retention covers
   the time the text waits in the box.
6. **Where text can be placed:** an attached project conversation in a VS Code terminal, and the assistant's own
   conversation while it is open in Claude Code. Where it cannot (a project conversation in another terminal program,
   the assistant's own conversation through the Agent SDK), the request goes as with the mode off (the owner's choice
   on 02/12/2026).
7. **A text that does not reach the box leaves a failed person line** with the words, so they are not lost silently.
8. **An answer to a notice of the service is not placed.** It belongs to the assistant, which asked the question.

## Alternatives set aside

- **A flag on the turn (`BrainTurn`) telling the far end not to submit.** A brain with no input box (the Agent SDK)
  would have ignored it and sent the request. The capability is asked of the brain instead, where the knowledge lives.
- **Keeping the preview without its countdown.** The owner asked for the text in the Claude Code box, where it can be
  edited; the preview cannot edit.
- **Tracking the placed text to match it at the send.** The person may edit it; a typed prompt is already followed as
  a turn, so nothing has to be matched.

## Consequences

- With the mode on, a project conversation answers only after the person presses Enter in the terminal.
- `projectRequestDelayMs` has no effect while the mode is on and the conversation can be typed into.

## The switch on the face (02/12/2026)

The owner chose the place, the icon and the words.

1. **One component on every surface:** a switch (`role="switch"`, `aria-checked`) named "Revisar antes de enviar".
   Its tooltip says what the click does: "Revisar antes de enviar" while off, "Enviar direto" while on. The icon is the
   note with a pencil of the set (Phosphor `NotePencil`), drawn filled while on.
2. **Compact circle:** it closes the top row, after Abrir no Claude Code: Modelo, Esforço, Abrir, Revisar. Both rows
   keep four controls, so the rule that picks the size of the circle controls does not change.
3. **Tab, side panel and larger window:** right after the speaker and its volume arrow: Ligação, Escutar, Calar,
   Voz ▸, Revisar, then Abrir (in the tab), Modelo and Esforço.
4. A click saves the setting in the service; every window and face follows it. Presses faster than the save are kept
   and saved in order, and the switch shows the last choice until the service echoes it, so the last choice is the
   one that stays (the same for every setting a screen saves).
