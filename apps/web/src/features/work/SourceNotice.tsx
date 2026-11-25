import type { WorkSourceState } from '@crowd-control/protocol';
import { Banner, ProblemIcon } from '@crowd-control/ui';
import { messages } from '../../messages.ts';

export function SourceNotice({ name, source }: { name: string; source: WorkSourceState }) {
  if (source.state === 'ok') return null;
  if (source.state === 'not_configured') {
    return (
      <p className="text-dense text-ink-muted">
        {name}: {messages.work.sourceNotConfigured}
      </p>
    );
  }
  return (
    <Banner tone="danger" role="alert" icon={<ProblemIcon />}>
      <p className="font-medium">{messages.work.sourceFailed(name)}</p>
      <p className="text-xs wrap-break-word">{source.message}</p>
    </Banner>
  );
}
