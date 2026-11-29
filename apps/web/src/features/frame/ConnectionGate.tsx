import { Button, EmptyState, ServiceDownIcon, SignInIcon, SkeletonRows } from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';

function FullPage({ children }: { children: ReactNode }) {
  return <main className="flex h-full items-center justify-center p-6">{children}</main>;
}

export function ConnectionGate({ children }: { children: ReactNode }) {
  const connection = usePanelStore((state) => state.connection);
  const workspaceLoaded = usePanelStore((state) => state.workspaceLoaded);

  if (connection === 'unauthorized') {
    return (
      <FullPage>
        <div className="flex max-w-md flex-col items-center gap-3 text-center">
          <SignInIcon size="illustration" className="text-ink-muted" />
          <h1 className="text-xl font-semibold">{messages.signIn.title}</h1>
          <p className="text-dense text-ink-muted">{messages.signIn.description}</p>
          <p className="text-dense text-ink-muted">{messages.signIn.hint}</p>
          <Button
            variant="primary"
            onClick={() => {
              window.location.reload();
            }}
          >
            {messages.signIn.reload}
          </Button>
        </div>
      </FullPage>
    );
  }
  if (workspaceLoaded) return children;
  if (connection === 'unreachable') {
    return (
      <FullPage>
        <EmptyState
          icon={<ServiceDownIcon />}
          title={messages.connection.unreachableTitle}
          description={messages.connection.unreachableDescription}
        />
      </FullPage>
    );
  }
  return (
    <FullPage>
      <SkeletonRows label={messages.connection.connecting} rows={5} className="w-full max-w-xl" />
    </FullPage>
  );
}
