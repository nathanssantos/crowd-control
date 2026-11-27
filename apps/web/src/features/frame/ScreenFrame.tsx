import { Banner, OfflineIcon } from '@crowd-control/ui';
import { Outlet } from 'react-router';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { StalePanelBar } from './StalePanelBar.tsx';

export function ScreenFrame() {
  const reconnecting = usePanelStore((state) => state.connection === 'reconnecting');
  return (
    <div className="flex h-full min-h-0 flex-col">
      <StalePanelBar />
      {reconnecting ? (
        <Banner tone="neutral" role="status" icon={<OfflineIcon />} className="rounded-none">
          {messages.connection.reconnecting}
        </Banner>
      ) : null}
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
    </div>
  );
}
