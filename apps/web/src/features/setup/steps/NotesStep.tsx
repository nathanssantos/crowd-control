import type { DecideSetupNoteBody, SetupNote, SetupNoteDecision } from '@crowd-control/protocol';
import { Button } from '@crowd-control/ui';
import { FailureNotice } from '../../../components/FailureNotice.tsx';
import { messages } from '../../../messages.ts';
import { useOnceAtATime } from './useOnceAtATime.ts';

const words = messages.setup;

export interface NotesStepProps {
  notes: SetupNote[];
  decide: (body: DecideSetupNoteBody) => Promise<void>;
}

interface NoteRowProps {
  note: SetupNote;
  busy: boolean;
  onChoose: (note: SetupNote, decision: SetupNoteDecision) => void;
}

function NoteRow({ note, busy, onChoose }: NoteRowProps) {
  return (
    <li className="flex flex-col gap-2 py-3">
      <span className="text-xs break-all text-ink-muted">
        {words.noteWhere(note.file, note.line)}
      </span>
      <blockquote className="border-l-2 border-line-strong pl-3 text-dense wrap-break-word">
        {note.text}
      </blockquote>
      <p className="text-dense wrap-break-word text-ink-muted">
        <span className="font-medium text-ink">{words.noteRule}:</span> {note.teamRule}
      </p>
      {note.editable ? (
        <span className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            aria-label={words.noteRemoveFor(note.line)}
            disabled={busy}
            onClick={() => {
              onChoose(note, 'remove');
            }}
          >
            {words.noteRemove}
          </Button>
          <Button
            size="sm"
            aria-label={words.noteMoveFor(note.line)}
            disabled={busy}
            onClick={() => {
              onChoose(note, 'move');
            }}
          >
            {words.noteMove}
          </Button>
          <span className="text-xs text-ink-muted">{words.noteKeep}</span>
        </span>
      ) : (
        <p className="text-xs text-pretty text-ink-muted">{words.noteGlobal}</p>
      )}
    </li>
  );
}

export function NotesStep({ notes, decide }: NotesStepProps) {
  const deciding = useOnceAtATime();
  if (notes.length === 0) return <p className="text-dense text-ink-muted">{words.notesNone}</p>;

  const choose = (note: SetupNote, decision: SetupNoteDecision) => {
    deciding.run(() => decide({ line: note.line, text: note.text, decision }));
  };

  return (
    <>
      <p className="text-dense text-pretty text-ink-muted">{words.notesIntro}</p>
      <ul className="flex flex-col divide-y divide-line">
        {notes.map((note) => (
          <NoteRow
            key={`${note.file}:${String(note.line)}`}
            note={note}
            busy={deciding.busy}
            onChoose={choose}
          />
        ))}
      </ul>
      {deciding.failure === null ? null : (
        <FailureNotice summary={words.noteFailed} error={deciding.failure} />
      )}
    </>
  );
}
