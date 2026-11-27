import { useEffect } from 'react';
import { messages } from '../messages.ts';

export function useDocumentTitle(pageTitle: string): void {
  useEffect(() => {
    document.title = `${pageTitle} · ${messages.productName}`;
  }, [pageTitle]);
}
