import { placeholdersOf } from '@crowd-control/core';
import type { CreateRequestBody, CreateRequestResponse, WorkAction } from '@crowd-control/protocol';
import { Button, TextArea, TextField } from '@crowd-control/ui';
import { type SyntheticEvent, useId, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { type GuidedValues, guidedRequestText } from './guidedRequest.ts';
import { useCreateRequest } from './useCreateRequest.ts';

const words = messages.guided;

const EMPTY: GuidedValues = { key: '', title: '', url: '' };

export interface GuidedActionFormProps {
  projectId: string;
  action: WorkAction;
  target: CreateRequestBody['target'];
  onSent: (response: CreateRequestResponse) => void;
  onBack: () => void;
}

export function GuidedActionForm({
  projectId,
  action,
  target,
  onSent,
  onBack,
}: GuidedActionFormProps) {
  const previewId = useId();
  const [values, setValues] = useState<GuidedValues>(EMPTY);
  const [details, setDetails] = useState('');
  const request = useCreateRequest(onSent);
  const asked = placeholdersOf(action.request);
  const complete = asked.every((name) => values[name].trim() !== '');
  const text = guidedRequestText(action, values, details);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!complete || request.sending) return;
    request.send({ projectId, text, target, attachments: [] });
  };

  return (
    <form aria-label={action.label} className="flex flex-col gap-4" onSubmit={submit}>
      <h3 className="text-base font-semibold tracking-title">{action.label}</h3>
      {asked.map((name) => (
        <TextField
          key={name}
          label={words.fields[name]}
          hint={words.fieldHints[name]}
          required
          value={values[name]}
          onChange={(event) => {
            setValues({ ...values, [name]: event.target.value });
          }}
        />
      ))}
      <TextArea
        label={words.details}
        rows={3}
        value={details}
        onChange={(event) => {
          setDetails(event.target.value);
        }}
      />
      <div className="flex flex-col gap-1">
        <span id={previewId} className="text-xs font-medium text-ink-muted">
          {words.preview}
        </span>
        <p
          aria-labelledby={previewId}
          className="rounded-md border border-line bg-canvas p-3 text-dense wrap-break-word whitespace-pre-wrap"
        >
          {text}
        </p>
      </div>
      {request.failed ? <FailureNotice summary={words.sendFailed} error={request.error} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="lg" variant="primary" disabled={!complete || request.sending}>
          {request.sending ? words.sending : words.send}
        </Button>
        <Button size="lg" variant="ghost" onClick={onBack}>
          {words.back}
        </Button>
      </div>
    </form>
  );
}
