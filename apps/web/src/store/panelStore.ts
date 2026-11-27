import { applyToWorkspace, emptyWorkspace, type WorkspaceState } from '@crowd-control/core';
import type { EventEnvelope } from '@crowd-control/protocol';
import { createStore, type StoreApi } from 'zustand/vanilla';

export type ConnectionStatus =
  'connecting' | 'online' | 'reconnecting' | 'unauthorized' | 'unreachable';

export interface PanelState {
  connection: ConnectionStatus;
  workspaceLoaded: boolean;
  workspace: WorkspaceState;
  setConnection: (connection: ConnectionStatus) => void;
  seedWorkspace: (workspace: WorkspaceState) => void;
  applyEvent: (event: EventEnvelope) => void;
}

export type PanelStore = StoreApi<PanelState>;

export function createPanelStore(): PanelStore {
  return createStore<PanelState>()((set) => ({
    connection: 'connecting',
    workspaceLoaded: false,
    workspace: emptyWorkspace(),
    setConnection: (connection) => {
      set({ connection });
    },
    seedWorkspace: (workspace) => {
      set({ workspace, workspaceLoaded: true });
    },
    applyEvent: (event) => {
      set((state) =>
        event.id > state.workspace.lastEventId
          ? { workspace: applyToWorkspace(state.workspace, event) }
          : state,
      );
    },
  }));
}
