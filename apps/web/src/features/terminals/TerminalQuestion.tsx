import type { TerminalWait } from '@crowd-control/protocol';
import { cx } from '@crowd-control/ui';
import { messages } from '../../messages.ts';

export function TerminalQuestion({ wait }: { wait: TerminalWait }) {
  return (
    <>
      <p
        className={cx(
          'wrap-break-word whitespace-pre-wrap',
          wait.kind === 'permission'
            ? 'rounded-sm bg-raised px-2 py-1.5 font-mono text-dense'
            : 'text-sm font-medium',
        )}
      >
        {wait.text}
      </p>
      {wait.options.length === 0 ? null : (
        <div className="flex flex-col gap-0.5">
          <p className="text-xs text-ink-muted">{messages.terminals.options}</p>
          <ul className="list-disc pl-5 text-dense">
            {wait.options.map((option) => (
              <li key={option}>{option}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
