import type { ProjectView } from '@crowd-control/core';
import type { AttachmentUpload, TriageSuggestion } from '@crowd-control/protocol';
import { Button, DestinationIcon, Spinner } from '@crowd-control/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { formatCost } from '../../lib/format.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';

const words = messages.triage;

export interface DestinationFinderProps {
  text: string;
  uploads: () => AttachmentUpload[];
  hasAttachments: boolean;
  projects: ProjectView[];
  onUse: (projectId: string) => void;
}

export function DestinationFinder({
  text,
  uploads,
  hasAttachments,
  projects,
  onUse,
}: DestinationFinderProps) {
  const client = useApiClient();
  const [shown, setShown] = useState<TriageSuggestion | null>(null);
  const find = useMutation({
    mutationFn: () => client.suggestDestination({ text, attachments: uploads() }),
    onSuccess: setShown,
  });
  const hasContent = text.trim() !== '' || hasAttachments;
  const suggested = projects.find((project) => project.id === shown?.projectId) ?? null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          size="sm"
          disabled={!hasContent || find.isPending}
          onClick={() => {
            setShown(null);
            find.mutate();
          }}
        >
          <DestinationIcon size="button" />
          {words.find}
        </Button>
        {find.isPending ? (
          <span role="status" className="flex items-center gap-1.5 text-xs text-ink-muted">
            <Spinner />
            {words.finding}
          </span>
        ) : (
          <span className="text-xs text-ink-muted">
            {hasContent ? words.hint : words.needsContent}
          </span>
        )}
      </div>
      {find.isError ? <FailureNotice summary={words.failed} error={find.error} /> : null}
      {shown === null ? null : (
        <div
          role="status"
          className="flex flex-col gap-2 border-l-2 border-accent bg-raised py-2 pr-3 pl-3"
        >
          <p className="text-sm font-medium">
            {suggested === null ? words.noProject : words.suggestion(suggested.name)}
          </p>
          <p className="text-dense text-pretty">{shown.reason}</p>
          {shown.costUsd === null ? null : (
            <p className="text-xs text-ink-muted tabular-nums">
              {words.cost(formatCost(shown.costUsd))}
            </p>
          )}
          <span className="flex flex-wrap gap-2">
            {suggested === null ? null : (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onUse(suggested.id);
                  setShown(null);
                }}
              >
                {words.use}
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => {
                setShown(null);
              }}
            >
              {words.dismiss}
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
