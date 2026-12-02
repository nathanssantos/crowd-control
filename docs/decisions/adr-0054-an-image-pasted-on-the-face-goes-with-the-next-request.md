# ADR-0054: an image pasted on the face goes with the next request

- **Status:** accepted
- **Date:** 02/12/2026
- **Builds on:** [ADR-0010](adr-0010-request-project-agent-and-attachment.md) (the attachment is material of the
  request, not an instruction) and [ADR-0046](adr-0046-one-assistant-per-window.md) (one face per window)

## Context

In the terminal, the owner asks for work with a sentence and, often, a pasted screenshot. The face of the assistant took
only the voice. The owner asked to click the face, press Cmd+V (Ctrl+V), and have the image go with the next request,
with a mark that it is attached and an X to remove it.

A request reaches one of two places:

- **A project conversation** (or the assistant conversation opened in Claude Code). The service types the request into
  the Claude Code terminal (`type_into_session` or `type_into_terminal`). Claude Code reads an image from an absolute
  path written in the prompt ("Analyze this image: /path/to/your/image.png", checked on 02/12/2026 in
  https://code.claude.com/docs/en/common-workflows, "Work with images").
- **The assistant's own conversation**, through the Agent SDK. Its user message is a list of content blocks, and an
  image block (`{ type: 'image', source: { type: 'base64', media_type, data } }`) is one of them.

The terminal brain matches a typed request to its turn by the exact text the hook reports
([ADR-0052](adr-0052-a-spoken-request-is-matched-to-its-turn-by-the-transcript.md)). Whatever is typed must be the
text the brain remembers.

## Decision

1. **The service keeps the images, per face.** `POST /api/assistant/attachments?folder=` takes the image bytes.
   The kind comes from the first bytes, never from the declared type: PNG, JPEG, GIF and WebP only. At most 5 images
   per request, each up to 5 MB (the image limit of the model API). Anything else is refused with a code
   (`not_an_image`, `too_large`, `too_many`), and the face says it in one short sentence. A face whose project
   conversation cannot be typed into (it runs outside VS Code) refuses with `not_here`. `DELETE
   /api/assistant/attachments/:imageId?folder=` removes one image and deletes its file at once.
2. **The list is part of the face.** Every change records `assistant.attachments_changed` with the whole list
   (`id`, `mediaType`, `bytes`; never the bytes themselves nor the path) and the folder of the face, and the view
   keeps it per window, as it keeps the status.
3. **The next request takes the whole list.** The brain of each face takes the list when the runtime sends a turn,
   whatever started it: a spoken request, a request held in the preview and sent with "Mandar agora", or sent when its
   time runs out. The list empties at that moment. The runtime itself does not change: the images ride on the turn
   (`BrainTurn.images`).
4. **Typed into a terminal, the request carries the path of each image**, after the words, separated by spaces:
   `termina isso aqui /…/pasted-images/<id>.png`. The path is added before the terminal brain sees the turn, so the
   text it types is the text it matches.
5. **The assistant's own conversation gets the images themselves**, read from their files when the turn is delivered,
   as image blocks before the words. A file that is gone fails the turn instead of sending it without the image.
6. **The paste is taken on the whole page of the face**, on every surface (circle, tab, side panel, larger window): an
   image file in the clipboard is attached; a file of another kind is refused with the message; text, and anything
   pasted into a field, are left alone.
7. **The face shows what is attached** (layout chosen by the owner on 02/12/2026):
   - **Compact circle:** a chip under the status line, always visible, inside the safe square, without moving the face
     or the rows: the image icon, the count and an X that removes the last image pasted. Tooltips "Imagem anexada" and
     "Remover imagem". A refused paste shows its short sentence in the place of the chip for 4 seconds.
   - **Tab, side panel and larger window:** one row of chips between the face and the controls, one chip per image
     ("Imagem PNG · 120 KB"), each with its own X. A refused paste shows in the failure notice the face already has.
   - A live region says "1 imagem anexada" / "N imagens anexadas" when the list grows.
8. **The helper lets Cmd+V reach the page.**
   - A click that reaches the page of the compact circle makes it the key window, so it takes the keyboard until the
     person clicks another app (VS Code included); then it gives the keyboard back and needs another click. Hovering,
     and a press that drags the circle, never take the keyboard. The panel stays non-activating: VS Code stays the
     active app.
   - The helper has a standard Edit menu ("Editar": Recortar ⌘X, Copiar ⌘C, Colar ⌘V, Selecionar tudo ⌘A). A
     `WKWebView` gets ⌘V only through that menu: without it, the paste reached neither the circle nor the larger
     window in the helper's tests.

## Privacy

- The images live in the service's own data folder (`<data>/pasted-images`, folder `0700`, files `0600`). They never
  go to a log, an event or a task source. Only Claude Code (by the path) or the model (by the turn) reads them.
- **Removed with the X:** deleted at once.
- **Sent:** deleted 30 minutes after the send. A project conversation reads the file when its turn comes, and a
  request can wait in Claude Code's queue, so the file cannot go at the moment of the send. A request that fails is
  covered by the same 30 minutes.
- **The service stops or starts:** the folder is emptied. Nothing attached survives a restart.

## Alternatives set aside

- **Keep the list in the screen and send it with the request.** A spoken request never passes through the screen, and
  two surfaces of the same face would disagree.
- **Read the clipboard with `navigator.clipboard.read()` on Cmd+V.** It needs a permission the frames of VS Code do
  not grant, and it would read the clipboard without a paste.
- **Type `@path` instead of the bare path.** The documented form is the bare path; `@` also brings the `CLAUDE.md` of
  the image folder into the context.
- **Delete a sent file at once.** The project conversation would find no file when a queued request runs.
- **A circle that becomes key on hover, or always.** It would take the keyboard from VS Code without a click.
- **Read the pasteboard in the helper and hand the image to the page.** The Edit menu already brings the paste event
  to the page, the same path the tab and the side panel use.

## Consequences

- A request with images costs the image tokens on the model or on Claude Code.
- The paths of the data folder show in the Claude Code prompt and transcript, as any pasted path does.
- After a click on the circle, VS Code's own shortcuts wait until the person clicks back into VS Code.
- In window format the menu bar shows the Edit menu of the helper.
