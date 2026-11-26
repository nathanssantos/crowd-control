import {
  Banner,
  BrandIcon,
  Button,
  cx,
  Dialog,
  FOCUS_RING,
  IconButton,
  Kbd,
  MenuIcon,
  NewRequestIcon,
  OfflineIcon,
} from '@crowd-control/ui';
import { useEffect, useMemo, useState } from 'react';
import { Outlet } from 'react-router';
import { ThemeToggle } from '../../components/ThemeToggle.tsx';
import { FirstStepsOffer } from '../../guides/FirstStepsOffer.tsx';
import { GuideLayerHost } from '../../guides/GuideLayerHost.tsx';
import { HelpMenu } from '../../guides/HelpMenu.tsx';
import { onGuidePreparation } from '../../guides/signals.ts';
import { useGuideRunner } from '../../guides/useGuideRunner.ts';
import { commandKeyLabel, isCommandKey } from '../../lib/platform.ts';
import { useBreakpoint } from '../../lib/useBreakpoint.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { AttentionInbox } from '../attention/AttentionInbox.tsx';
import { AlertsToggle } from '../settings/AlertsToggle.tsx';
import { SettingsPopover } from '../settings/SettingsPopover.tsx';
import { type ShellActions, ShellActionsContext } from './shellActions.ts';
import type { ShellDialog } from './shellDialog.ts';
import { ShellDialogsHost } from './ShellDialogsHost.tsx';
import { Sidebar } from './Sidebar.tsx';
import { StalePanelBar } from './StalePanelBar.tsx';

const MAIN_CONTENT_ID = 'main-content';
const NEW_REQUEST_KEY = 'k';

function Wordmark({ className }: { className?: string }) {
  return (
    <p
      className={cx(
        'flex items-center gap-2 font-mono text-sm font-medium tracking-label',
        className,
      )}
    >
      <BrandIcon size="header" className="text-accent-ink" />
      <span className="truncate">{messages.productName}</span>
    </p>
  );
}

export function AppShell() {
  const sidebarBesideContent = useBreakpoint('shell');
  const reconnecting = usePanelStore((state) => state.connection === 'reconnecting');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openDialog, setOpenDialog] = useState<ShellDialog | null>(null);
  const guides = useGuideRunner();

  const actions = useMemo<ShellActions>(
    () => ({
      openRequestDialog: (draft) => {
        setOpenDialog(draft === undefined ? { kind: 'request' } : { kind: 'request', draft });
      },
      openAddProject: () => {
        setOpenDialog({ kind: 'add-project' });
      },
      openAccounts: (signInTo) => {
        setOpenDialog(
          signInTo === undefined ? { kind: 'accounts' } : { kind: 'accounts', signInTo },
        );
      },
      openHistory: (projectId) => {
        setOpenDialog({ kind: 'history', projectId });
      },
      openRemoveProject: (projectId) => {
        setOpenDialog({ kind: 'remove-project', projectId });
      },
    }),
    [],
  );

  useEffect(() => {
    const openOnShortcut = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== NEW_REQUEST_KEY || !isCommandKey(event)) return;
      event.preventDefault();
      setOpenDialog({ kind: 'request' });
    };
    window.addEventListener('keydown', openOnShortcut);
    return () => {
      window.removeEventListener('keydown', openOnShortcut);
    };
  }, []);

  useEffect(
    () =>
      onGuidePreparation((preparation) => {
        if (preparation === 'open-sidebar' && !sidebarBesideContent) setDrawerOpen(true);
        if (preparation === 'close-sidebar') setDrawerOpen(false);
      }),
    [sidebarBesideContent],
  );

  const closeDialog = () => {
    setOpenDialog(null);
  };
  const closeDrawer = () => {
    setDrawerOpen(false);
  };

  return (
    <ShellActionsContext value={actions}>
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className={cx(
          'sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md',
          'focus:bg-overlay focus:px-3 focus:py-2 focus:text-sm',
          FOCUS_RING,
        )}
      >
        {messages.skipToContent}
      </a>
      <div className="flex h-full min-h-0">
        {sidebarBesideContent ? (
          <aside className="flex w-sidebar shrink-0 flex-col border-r border-line bg-surface">
            <Wordmark className="h-14 shrink-0 px-5" />
            <Sidebar onNavigate={closeDrawer} />
          </aside>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="@container flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-4 max-sm:px-2">
            {sidebarBesideContent ? null : (
              <>
                <IconButton
                  label={messages.shell.openMenu}
                  onClick={() => {
                    setDrawerOpen(true);
                  }}
                >
                  <MenuIcon size="header" />
                </IconButton>
                <Wordmark className="min-w-0 max-sm:hidden" />
              </>
            )}
            <div className="ml-auto flex items-center gap-2 max-sm:gap-1">
              <AttentionInbox />
              <span className="contents @max-xs:hidden">
                <AlertsToggle />
              </span>
              <HelpMenu completed={guides.state.completed} onStart={guides.start} />
              <ThemeToggle />
              <SettingsPopover />
              <Button
                variant="primary"
                className="max-sm:px-3"
                data-tour="new-request"
                onClick={() => {
                  actions.openRequestDialog();
                }}
              >
                <NewRequestIcon size="button" />
                <span className="max-sm:sr-only">{messages.shell.newRequest}</span>
                <span className="hidden shell:inline-flex">
                  <Kbd tone="inherit">{commandKeyLabel()} K</Kbd>
                </span>
              </Button>
            </div>
          </header>
          <StalePanelBar />
          {reconnecting ? (
            <Banner tone="neutral" role="status" icon={<OfflineIcon />} className="rounded-none">
              {messages.connection.reconnecting}
            </Banner>
          ) : null}
          <main id={MAIN_CONTENT_ID} tabIndex={-1} className="min-h-0 flex-1 focus:outline-none">
            <Outlet />
          </main>
        </div>
      </div>
      {sidebarBesideContent ? null : (
        <Dialog
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          title={messages.productName}
          closeLabel={messages.close}
          placement="left"
          flush
        >
          <Sidebar onNavigate={closeDrawer} />
        </Dialog>
      )}
      {openDialog === null ? null : (
        <ShellDialogsHost
          dialog={openDialog}
          onClose={closeDialog}
          onAddProject={actions.openAddProject}
        />
      )}
      <FirstStepsOffer guideRunning={guides.state.active !== null} onStart={guides.start} />
      {guides.state.active === null ? null : <GuideLayerHost runner={guides} />}
    </ShellActionsContext>
  );
}
