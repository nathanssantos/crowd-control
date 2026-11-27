import { Banner, Button, RefreshIcon } from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import { useStalePanel } from './useStalePanel.ts';

function reloadThePage(): void {
  window.location.reload();
}

export function StalePanelBar({ onReload = reloadThePage }: { onReload?: () => void }) {
  const stale = useStalePanel();
  if (!stale) return null;
  return (
    <Banner
      tone="neutral"
      role="status"
      icon={<RefreshIcon />}
      className="rounded-none"
      action={
        <Button size="sm" onClick={onReload}>
          {messages.shell.reload}
        </Button>
      }
    >
      {messages.shell.stalePanel}
    </Banner>
  );
}
