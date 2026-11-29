import { MAX_LOOP_QUESTION_LENGTH, pauseLoopBodySchema } from '@crowd-control/protocol';
import { Button, Dialog, TextArea } from '@crowd-control/ui';
import { useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useLoopActions } from './useLoopActions.ts';

const words = messages.loops;
const NOT_IN_A_TABLE_ROW = /[\r\n|]+/g;

export interface PauseLoopDialogProps {
  projectId: string;
  scope: string;
  title: string;
  onClose: () => void;
}

interface PauseQuestionProps {
  question: string;
  pausing: boolean;
  onQuestion: (question: string) => void;
}

function PauseQuestion({ question, pausing, onQuestion }: PauseQuestionProps) {
  return (
    <TextArea
      label={words.pauseQuestion}
      hint={words.pauseHint}
      rows={2}
      maxLength={MAX_LOOP_QUESTION_LENGTH}
      value={question}
      readOnly={pausing}
      onChange={(event) => {
        onQuestion(event.target.value.replaceAll(NOT_IN_A_TABLE_ROW, ' '));
      }}
    />
  );
}

export function PauseLoopDialog({ projectId, scope, title, onClose }: PauseLoopDialogProps) {
  const actions = useLoopActions(projectId, scope);
  const [question, setQuestion] = useState('');
  const body = pauseLoopBodySchema.safeParse({ question });
  const pausing = actions.changing !== null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={words.pause}
      description={title}
      closeLabel={messages.close}
      size="sm"
      footer={
        <>
          <Button variant="ghost" className="ml-auto" onClick={onClose}>
            {words.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={!body.success || pausing}
            onClick={() => {
              if (body.success) actions.pause(body.data.question, onClose);
            }}
          >
            {pausing ? words.pausing : words.pause}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-dense text-ink-muted">{words.pauseDescription}</p>
        <PauseQuestion question={question} pausing={pausing} onQuestion={setQuestion} />
        {actions.failed ? (
          <FailureNotice summary={words.changeFailed} error={actions.error} />
        ) : null}
      </div>
    </Dialog>
  );
}
