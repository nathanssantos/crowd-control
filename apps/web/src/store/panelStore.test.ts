import { emptyWorkspace } from '@crowd-control/core';
import { describe, expect, it } from 'vitest';
import { envelopes, projectRegistered, shopRegistered } from '../testing/fixtures.ts';
import { createPanelStore } from './panelStore.ts';

describe('panel store', () => {
  it('starts connecting, with nothing loaded', () => {
    const state = createPanelStore().getState();
    expect(state.connection).toBe('connecting');
    expect(state.workspaceLoaded).toBe(false);
  });

  it('a seeded workspace counts as loaded', () => {
    const store = createPanelStore();
    store.getState().seedWorkspace({ ...emptyWorkspace(), lastEventId: 9 });
    expect(store.getState().workspaceLoaded).toBe(true);
    expect(store.getState().workspace.lastEventId).toBe(9);
  });

  it('an event the workspace already has is not applied again', () => {
    const store = createPanelStore();
    const [registered] = envelopes(shopRegistered, 5);
    store.getState().seedWorkspace({ ...emptyWorkspace(), lastEventId: 5 });
    store.getState().applyEvent(registered!);
    expect(store.getState().workspace.projects).toEqual({});
    const [later] = envelopes([projectRegistered('p2', 'Stock')], 6);
    store.getState().applyEvent(later!);
    expect(Object.keys(store.getState().workspace.projects)).toEqual(['p2']);
  });
});
