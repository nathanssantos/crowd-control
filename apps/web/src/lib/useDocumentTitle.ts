import { waitingCount } from '@crowd-control/core';
import { useEffect } from 'react';
import { messages } from '../messages.ts';
import { usePanelStore } from '../panelContext.ts';

export function useDocumentTitle(pageTitle: string): void {
  const waiting = usePanelStore((state) => waitingCount(state.workspace));
  useEffect(() => {
    const title = `${pageTitle} · ${messages.productName}`;
    document.title = waiting === 0 ? title : messages.shell.waitingTitle(waiting, title);
  }, [pageTitle, waiting]);
}
