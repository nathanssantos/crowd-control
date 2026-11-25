import type { SetupReport } from '@crowd-control/protocol';
import { Button, CommandIcon } from '@crowd-control/ui';
import { type ReactNode, useId } from 'react';
import { messages } from '../../../messages.ts';

const words = messages.setup;

interface ToolListProps {
  title: string;
  names: string[];
  report: SetupReport;
  onRun: (item: string) => void;
  busy: boolean;
}

function ToolList({ title, names, report, onRun, busy }: ToolListProps) {
  const headingId = useId();
  if (names.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-xs font-semibold tracking-label text-ink-muted uppercase">
        {title}
      </h3>
      <ul className="flex flex-col divide-y divide-line">
        {names.map((name) => {
          const command = report.commands?.[name];
          const fix = report.fixes[name] ?? words.noFix;
          return (
            <li key={name} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
              <span className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
                <span className="font-mono text-dense font-medium">{name}</span>
                {fix === command ? null : (
                  <span className="text-dense wrap-break-word text-ink-muted">{fix}</span>
                )}
                {command === undefined ? null : (
                  <code className="w-fit max-w-full rounded-sm bg-raised px-1.5 py-0.5 font-mono text-xs break-all">
                    {command}
                  </code>
                )}
              </span>
              {command === undefined ? null : (
                <Button
                  size="sm"
                  aria-label={words.runInTerminalFor(name)}
                  disabled={busy}
                  onClick={() => {
                    onRun(name);
                  }}
                >
                  <CommandIcon size="button" />
                  {words.runInTerminal}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export interface ToolsStepProps {
  report: SetupReport;
  onRun: (item: string) => void;
  busy: boolean;
}

export function ToolsStep({ report, onRun, busy }: ToolsStepProps): ReactNode {
  if (report.missingRequired.length + report.missingOptional.length === 0) {
    return <p className="text-dense text-ink-muted">{words.toolsReady}</p>;
  }
  return (
    <>
      <ToolList
        title={words.required}
        names={report.missingRequired}
        report={report}
        onRun={onRun}
        busy={busy}
      />
      <ToolList
        title={words.optional}
        names={report.missingOptional}
        report={report}
        onRun={onRun}
        busy={busy}
      />
    </>
  );
}
