import type { PendingRequestAction } from '@crowd-control/protocol';

export interface PendingRequestPort {
  act: (action: PendingRequestAction) => 'done' | 'none';
}
