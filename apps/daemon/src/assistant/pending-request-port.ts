import type { PendingRequestAction } from '@crowd-control/protocol';

export interface PendingRequestPort {
  act: (action: PendingRequestAction, folder?: string) => 'done' | 'none';
}
