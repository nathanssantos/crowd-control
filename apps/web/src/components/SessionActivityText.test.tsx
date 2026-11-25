import { act, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createPanelStore } from '../store/panelStore.ts';
import { renderWithPanel } from '../testing/renderWithPanel.tsx';
import { SessionActivityText } from './SessionActivityText.tsx';

describe('activity of a session beside its state', () => {
  it('says what the engine of that session is doing, and nothing when it is idle', () => {
    const store = createPanelStore();
    const { container } = renderWithPanel(<SessionActivityText sessionId="s1" />, { store });
    expect(container).toBeEmptyDOMElement();
    act(() => {
      store.getState().applyLive(
        {
          live: 'activity',
          sessionId: 's1',
          agentToolUseId: null,
          activity: { kind: 'requesting' },
        },
        0,
      );
    });
    expect(screen.getByText('Chamando o modelo…')).toBeInTheDocument();
    act(() => {
      store
        .getState()
        .applyLive(
          { live: 'activity', sessionId: 's1', agentToolUseId: null, activity: { kind: 'idle' } },
          0,
        );
    });
    expect(container).toBeEmptyDOMElement();
  });

  it('ignores the activity of another session', () => {
    const store = createPanelStore();
    store.getState().applyLive(
      {
        live: 'activity',
        sessionId: 'another',
        agentToolUseId: null,
        activity: { kind: 'requesting' },
      },
      0,
    );
    const { container } = renderWithPanel(<SessionActivityText sessionId="s1" />, { store });
    expect(container).toBeEmptyDOMElement();
  });
});
