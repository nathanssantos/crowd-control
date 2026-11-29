# ADR-0041: the spoken answer of a project conversation is a summary, and a reply goes to whoever spoke

## Context

With a project conversation attached (ADR-0039), the voice spoke the opening of its final answer: the first paragraph,
then its first two sentences, then "O resto está na tela." Real captions showed the cut losing the meaning: a sentence
that ended in a colon was spoken without the list after it, and two opening sentences missed the point of the answer.
The owner asked for a voice answer that matches the screen: a summary of what was said there, not the first sentence
and a cut.

In the same session, a notice of the assistant's own conversation (the root) was spoken between two project answers
with nothing marking the change of speaker. The owner answered it, and the answer went to the project conversation,
because ADR-0039 item 3 sends everything said to the attached conversation.

## Decision

1. **The final answer of a project conversation is spoken as a summary**, in the voice language, made by a single
   model call outside any conversation (`createModelAnswerSummarizer` in `packages/assistant-brain`, the same one-shot
   path as the judge, the relay check and the project cards). It uses the fastest model alias (`haiku`), no tools, no
   session saved, and the answer goes as data, already masked. It asks for two to four short spoken sentences, with
   the question to the owner when the answer asks one, and no markdown, paths, hashes, links or long numbers.
2. **The wait is bounded at 4 s.** On timeout, failure, or a summary that is refused (too long, in another language,
   or without the question the answer asks), the voice speaks whole thoughts of the answer instead: whole paragraphs
   and whole list items up to about 400 characters, a sentence that leads into a list is never spoken without what
   follows it, and the question to the owner at the end is always kept.
3. **A short answer is spoken whole, with no model call:** one stretch of plain text, nothing left out, up to 240
   characters.
4. **Nothing is said about the rest** (changed on 29/11/2026 at the owner's request). The voice ends with the summary
   or the whole-thought cut; the full text stays in the terminal. Until then "O resto está na tela." was said when
   something was left out.
5. **The root's speech is marked while a project conversation is attached:** it starts with "Aviso:" ("Notice:" in
   English), on the voice and on the caption, which carries the spoken text.
6. **A reply goes to whoever spoke.** This is the exception to ADR-0039 item 3. A request spoken inside the
   conversation window that opens right after a root notice goes to the root, at once, without being shown first as a
   project request. Outside that window, everything said goes to the attached conversation as before. The runtime owns
   the window, so it says which notice a request answers (`BrainTurn.answersNotice`), and the root's turns arrive
   marked as notices (`notice` on the `done` event).

## Alternatives set aside

- **Asking the project conversation itself to speak shorter.** It already has an appended voice rule (ADR-0039 item 2),
  and the captions show it is not enough: the answer is written for the screen first.
- **Cutting smarter without a model.** It keeps whole thoughts, but it cannot say what the answer means in fewer words.
  It stays as the fallback.
- **A window kept in the service, apart from the runtime's.** It would drift from the window the person hears, which
  also stretches while a request waits on the screen.

## Consequences

- A long answer is spoken after up to 4 s more of silence, while the face stays in "thinking". The real latency of the
  summary call is to be measured in a session.
- "Para" while the summary is being made drops it, and a new request drops a summary not yet spoken.
- The scripted rigs use a simulated summary made by the whole-thought cut, so no test reaches the real `claude`.
- The root's reply to a notice is also marked "Aviso:", because it is still the root speaking over an attached
  conversation, and the window after it keeps the conversation with the root.
