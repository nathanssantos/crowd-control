import type { MessagePriority } from '@crowd-control/protocol';
import { Button, Select, type SelectOption, SendIcon, TextArea } from '@crowd-control/ui';
import { type ClipboardEvent, type DragEvent, type KeyboardEvent, useState } from 'react';
import { AttachButton } from '../../components/AttachButton.tsx';
import { AttachmentTray } from '../../components/AttachmentTray.tsx';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { imageFilesOf, toUpload } from '../../lib/attachments.ts';
import { useAttachments } from '../../lib/useAttachments.ts';
import { messages } from '../../messages.ts';
import type { EngineChoiceState } from '../engine/useEngineChoice.ts';
import { SkillMenu } from '../skills/SkillMenu.tsx';
import { useSkillMenu } from '../skills/useSkillMenu.ts';
import { useCreateRequest } from './useCreateRequest.ts';

const DEFAULT_PRIORITY: MessagePriority = 'next';

const PRIORITY_OPTIONS: SelectOption[] = [
  { value: 'now', label: messages.composer.priorityNow },
  { value: 'next', label: messages.composer.priorityNext },
  { value: 'later', label: messages.composer.priorityLater },
];

function isPriority(value: string): value is MessagePriority {
  return value === 'now' || value === 'next' || value === 'later';
}

export interface ComposerProps {
  sessionId: string;
  projectId: string;
  working: boolean;
  engineChoice?: EngineChoiceState;
  compact?: boolean;
}

export function Composer({
  sessionId,
  projectId,
  working,
  engineChoice,
  compact = false,
}: ComposerProps) {
  const [text, setText] = useState('');
  const [priority, setPriority] = useState<MessagePriority>(DEFAULT_PRIORITY);
  const draft = useAttachments();
  const request = useCreateRequest((_response, sent) => {
    setText('');
    draft.clear();
    engineChoice?.forget(sent);
  });
  const skillMenu = useSkillMenu({ projectId, text, onText: setText });
  const hasContent = text.trim() !== '' || draft.attachments.length > 0;
  const canSend = hasContent && !draft.reading && !request.sending;

  const submit = () => {
    if (!canSend) return;
    request.send({
      projectId,
      text,
      target: { kind: 'session', sessionId },
      ...(working ? { priority } : {}),
      ...engineChoice?.changed,
      attachments: draft.attachments.map(toUpload),
    });
  };

  const sendOnEnter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (skillMenu.handleKey(event)) return;
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const attachPasted = (event: ClipboardEvent) => {
    const files = imageFilesOf(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    draft.add(files);
  };

  const attachDropped = (event: DragEvent) => {
    event.preventDefault();
    draft.add(imageFilesOf(event.dataTransfer));
  };

  const field = (
    <div className="relative">
      <SkillMenu menu={skillMenu} placement="above" />
      <TextArea
        {...skillMenu.fieldProps}
        label={messages.composer.label}
        labelHidden
        placeholder={compact ? messages.composer.shortPlaceholder : messages.composer.placeholder}
        rows={compact ? 1 : 2}
        className="resize-none"
        value={text}
        readOnly={request.sending}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={sendOnEnter}
      />
    </div>
  );
  const sendButton = (
    <Button
      variant="primary"
      className={compact ? 'px-3' : 'max-sm:px-3'}
      disabled={!canSend}
      onClick={submit}
    >
      <SendIcon size="button" />
      <span className={compact ? 'sr-only' : 'max-sm:sr-only'}>{messages.composer.send}</span>
    </Button>
  );

  return (
    <div
      className="flex flex-col gap-2"
      onPaste={attachPasted}
      onDrop={attachDropped}
      onDragOver={(event) => {
        event.preventDefault();
      }}
    >
      {request.failed ? (
        <FailureNotice summary={messages.composer.failed} error={request.error} />
      ) : null}
      <AttachmentTray draft={draft} />
      {compact ? (
        <div className="flex items-end gap-2">
          <AttachButton onFiles={draft.add} />
          <div className="min-w-0 flex-1">{field}</div>
          {sendButton}
        </div>
      ) : (
        <>
          {field}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AttachButton onFiles={draft.add} />
            <span className="inline-flex items-center gap-2">
              {working ? (
                <Select
                  label={messages.composer.priorityLabel}
                  labelHidden
                  className="w-48"
                  value={priority}
                  options={PRIORITY_OPTIONS}
                  onValueChange={(value) => {
                    if (isPriority(value)) setPriority(value);
                  }}
                />
              ) : null}
              {sendButton}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
