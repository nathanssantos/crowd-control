import {
  Banner,
  Button,
  CopyIcon,
  Dialog,
  DoneIcon,
  ProblemIcon,
  SkeletonRows,
} from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { meetingSections, meetingText } from './meetingText.ts';

const words = messages.meeting;

type CopyState = 'idle' | 'copied' | 'failed';

export interface MeetingSummaryDialogProps {
  since: string;
  onClose: () => void;
}

export function MeetingSummaryDialog({ since, onClose }: MeetingSummaryDialogProps) {
  const client = useApiClient();
  const [copy, setCopy] = useState<CopyState>('idle');
  const summary = useQuery({
    queryKey: ['meeting-summary', since],
    queryFn: () => client.meetingSummary(since),
  });
  const text = summary.data ? meetingText(summary.data) : null;

  const copyText = () => {
    if (text === null) return;
    navigator.clipboard.writeText(text).then(
      () => {
        setCopy('copied');
      },
      () => {
        setCopy('failed');
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={words.title}
      description={words.description}
      closeLabel={messages.close}
      size="lg"
      footer={
        <Button variant="primary" className="ml-auto" disabled={text === null} onClick={copyText}>
          <CopyIcon size="button" />
          {words.copy}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <span role="status" className="contents">
          {copy === 'copied' ? (
            <Banner tone="success" icon={<DoneIcon />}>
              {words.copied}
            </Banner>
          ) : copy === 'failed' ? (
            <Banner tone="danger" icon={<ProblemIcon />}>
              {words.copyFailed}
            </Banner>
          ) : null}
        </span>
        {summary.isPending ? (
          <SkeletonRows label={words.loading} rows={4} />
        ) : summary.isError ? (
          <FailureNotice
            summary={words.failed}
            error={summary.error}
            onRetry={() => {
              void summary.refetch();
            }}
          />
        ) : (
          meetingSections(summary.data).map((section) => (
            <section key={section.title} className="flex flex-col gap-1.5">
              <h3 className="text-sm font-semibold">{section.title}</h3>
              {section.lines.length === 0 ? (
                <p className="text-dense text-ink-muted">{words.nothing}</p>
              ) : (
                <ul className="flex list-disc flex-col gap-1 pl-5 text-dense">
                  {section.lines.map((line, index) => (
                    <li key={`${String(index)}-${line}`} className="text-pretty">
                      {line}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))
        )}
      </div>
    </Dialog>
  );
}
