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

1. **The final answer of a project conversation is spoken as a summary** (since 01/12/2026, only a long answer, one
   made mostly of code or tables, or one in another language, with a word limit:
   [ADR-0051](adr-0051-summarize-only-what-the-model-can-shorten.md)), in the voice language, made by a single
   model call outside any conversation (`createModelAnswerSummarizer` in `packages/assistant-brain`, the same one-shot
   path as the judge, the relay check and the project cards). It uses the fastest model alias (`haiku`), no tools, no
   session saved, and the answer goes as data, already masked. It asks for two to four short spoken sentences, with
   the question to the owner when the answer asks one, and no markdown, paths, hashes, links or long numbers. A list
   is summed up as a whole or named in full, never in part, in at most 450 characters.
2. **The wait is bounded at 8 s** (changed on 29/11/2026; it was 4 s). On timeout, failure, or a summary that is
   refused (empty, over 500 characters, in another language, without the question the answer asks, or naming some
   items of a list but not all), the voice speaks whole blocks of the answer instead. Each reason is written to the
   service log with the time it took, never with the text. **The fallback speaks a block whole or not at all**
   (changed on 29/11/2026, at the owner's request: "never stop in the middle of a stanza, a block of text or a list;
   always read it to the end"). A block is a paragraph, a list, a numbered list or a quote:
   - a block that starts before 400 characters is read to its end, as long as the speech stays under 900 characters;
   - a block that would take the speech past 900 characters is not started;
   - a first block over 900 characters is cut at a sentence end inside 400 characters. When it is a list with a lead
     sentence, the sentences before the lead are spoken, never the lead alone;
   - a sentence that leads into a list with a colon is never spoken without the whole list;
   - list items lose a trailing semicolon or comma before they are joined, and each ends as a sentence;
   - the question to the owner at the end is always kept.
3. **A short answer is spoken whole, with no model call:** one stretch of plain text, nothing left out, up to 240
   characters. Since 01/12/2026, any answer with up to 900 characters of prose after the local cleanup
   ([ADR-0051](adr-0051-summarize-only-what-the-model-can-shorten.md)).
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

- A long answer is spoken after up to 8 s more of silence, while the face stays in "thinking". The 4 s bound was
  measured too short on 29/11/2026: of 13 long answers in one session, 3 summaries arrived in 2.8 to 3.8 s, 9 answers
  fell back at exactly 4.0 s, and 1 fell back at 3.85 s, before the bound, with a reply that was not used. A summary that misses the
  wait is still timed until it arrives (up to 30 s), and the log says when, so the bound can be set from measurement.
- The fallback can speak up to 900 characters, about a minute at the 14 characters per second measured on the same
  session (400 characters in 28 s).
- "Para" while the summary is being made drops it, and a new request drops a summary not yet spoken.
- The scripted rigs use a simulated summary made by the whole-thought cut, so no test reaches the real `claude`.
- The root's reply to a notice is also marked "Aviso:", because it is still the root speaking over an attached
  conversation, and the window after it keeps the conversation with the root.
