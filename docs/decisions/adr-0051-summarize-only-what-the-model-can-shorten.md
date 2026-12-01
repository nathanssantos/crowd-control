# ADR-0051: the spoken answer goes to the model only when the model can shorten it

- **Status:** accepted. The 600-character limit waits for the owner's confirmation
- **Date:** 01/12/2026
- **Amends:** [ADR-0041](adr-0041-spoken-summary-and-replies-to-notices.md) items 1 and 3. The model call, its wait,
  the fallback by whole blocks, the refusals and the notices stay as they were.

## Context

ADR-0041 sent every final answer of a project conversation to a fast model (`haiku`), except a plain answer of up to
240 characters. The model was asked for two to four sentences, at most 450 characters.

On 01/12/2026 the owner heard a spoken answer that matched the screen in size, with a few words changed. The answer
had 566 characters of prose. The model gave back 476 characters (84 %). His request: use the model only when it really
shortens a long text, and otherwise read the original.

The event store and the session transcripts were matched, read only, from 30/11 13:18Z to 01/12 19:54Z. There were 110
spoken final answers. 63 went through the model, 33 fell back to whole blocks, and 14 were spoken at once. "Prose" is
what is left of the answer after the local cleanup: no code, tables, headings, link targets or marks.

| Prose of the answer | Summaries | Spoken / prose (median) | Within ±25 % of the prose |
|---|---|---|---|
| up to 300 characters | 2 | 1.09 | 2 |
| 300 to 450 | 13 | 0.86 | 11 |
| 450 to 600 | 13 | 0.78 | 7 |
| 600 to 900 | 10 | 0.52 | 0 |
| 900 to 1,500 | 13 | 0.31 | 0 |
| over 1,500 | 7 | 0.21 | 0 |

- Under 600 characters, the model reworded more than it shortened: 20 of 28 summaries kept 75 % to 125 % of the prose.
  Over 600, it always shortened: the largest share was 63 %.
- A summary kept the voice silent for a median of 5.7 s after the answer was written, and up to 8 s. An answer spoken
  without the model started in 40 ms.
- The voice speaks about 15 characters, or 2.7 words, per second. 600 characters is about 40 s.
- A summary can have up to 450 characters. To be worth it, it should be at most three quarters of what it replaces.
  So it can only help an answer with more than 600 characters of prose (450 / 0.75).

## Decision

1. **The local cleanup always runs, with no model.** It drops code blocks, tables, headings, link targets, bare
   addresses and marks, and reads list items as sentences (ADR-0041 item 2).
2. **An answer whose prose has up to 600 characters is spoken whole, at once, with no model call.** Every paragraph,
   list and quote of it is spoken. The cut of ADR-0041 item 2, which stops at 400 characters, does not apply to it. This
   replaces the 240-character rule of ADR-0041 item 3.
3. **Only three kinds of answer go to the model** (`summaryReason` in `apps/daemon/src/assistant-brain/spoken-answer.ts`):
   - `long`: the prose has more than 600 characters;
   - `structure`: the code blocks and table rows are longer than the prose, as when the answer is a message in a code
     block. The model can say what they hold; the cleanup would drop them;
   - `other_language`: the answer is not in the voice language, and the model speaks it in that language.
4. **The request carries a word limit, `maxWords`.** For a `long` answer it is half the words of its prose, and never
   more than 75 words (about 28 s). For the other two kinds it is 75. The rules say to condense, never to paraphrase,
   and that rewording the answer at its own length is a failure. The 450-character line of the rules is gone. The
   refusal over 500 characters stays.
5. **A summary of a `long` answer that keeps more than 75 % of the prose is refused** (`not_shorter`). The service log
   says so, with the time it took and no text. The voice then speaks the whole-block cut of ADR-0041 item 2. A
   translation or a description of code is never refused for its length.

## Alternatives set aside

- **A limit of 450 characters (30 s).** It would still send 13 answers between 450 and 600 to the model, and the model
  kept 75 % or more of 7 of them.
- **Never summarizing, and reading every answer whole.** An answer of 1,500 characters would take 100 s to speak. Over
  600 characters the model cut the prose to a median of 31 %.
- **Sending the answers with many list items to the model.** The cleanup already reads a list as sentences, and
  ADR-0041 asks for a list read to its end. A long list is caught by the length.
- **Asking for a share of characters.** A model counts words better than characters, and words map to speech time.

## Consequences

- In the matched period, 30 of the 63 summaries would have been spoken whole at once: 149 s of silence and 30 model
  calls saved. The other 33 still go to the model: 30 `long` and 3 `structure`.
- An answer of up to 600 characters can take about 40 s to speak. "Para" still stops it.
- None of the 30 long summaries of the period would have been refused by the 75 % guard.
- The scripted rigs keep their simulated summary, which is the whole-block cut itself. Kept or refused by the guard,
  the scripted speech is the same text as before.
