import type { AgentNode } from '@crowd-control/core';
import { Button, Dialog } from '@crowd-control/ui';
import { useState } from 'react';
import { Markdown } from '../../components/Markdown.tsx';
import { messages } from '../../messages.ts';

const PREVIEW_LINES = 12;

type CopyOutcome = 'none' | 'copied' | 'failed';

function beginningOf(report: string): string {
  return report.trim().split('\n').slice(0, PREVIEW_LINES).join('\n');
}

interface AgentReportProps {
  report: string;
  label: string;
}

function AgentReport({ report, label }: AgentReportProps) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<CopyOutcome>('none');
  const copy = () => {
    navigator.clipboard.writeText(report).then(
      () => {
        setOutcome('copied');
      },
      () => {
        setOutcome('failed');
      },
    );
  };
  return (
    <>
      <div className="pl-6">
        <Markdown text={beginningOf(report)} preview />
      </div>
      <Button
        size="sm"
        variant="ghost"
        className="ml-6 self-start"
        onClick={() => {
          setOutcome('none');
          setOpen(true);
        }}
      >
        {messages.agents.seeReport}
      </Button>
      {open ? (
        <Dialog
          open
          onOpenChange={setOpen}
          title={messages.agents.reportOf(label)}
          closeLabel={messages.close}
          size="lg"
          footer={
            <>
              <span role="status" className="mr-auto text-dense text-ink-muted">
                {outcome === 'none' ? null : messages.agents.copyOutcomes[outcome]}
              </span>
              <Button onClick={copy}>{messages.agents.copyReport}</Button>
            </>
          }
        >
          <Markdown text={report} />
        </Dialog>
      ) : null}
    </>
  );
}

export interface AgentHandbackProps {
  agent: Pick<AgentNode, 'report' | 'summary'>;
  label: string;
}

export function AgentHandback({ agent, label }: AgentHandbackProps) {
  if (agent.report !== null && agent.report.trim() !== '') {
    return <AgentReport report={agent.report} label={label} />;
  }
  if (agent.summary === null || agent.summary === '') return null;
  return (
    <p className="line-clamp-4 pl-6 text-xs wrap-break-word whitespace-pre-wrap text-pretty text-ink-muted">
      {agent.summary}
    </p>
  );
}
