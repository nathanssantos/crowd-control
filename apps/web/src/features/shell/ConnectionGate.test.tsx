import { emptyWorkspace } from '@crowd-control/core';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { type ConnectionStatus, createPanelStore } from '../../store/panelStore.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { ConnectionGate } from './ConnectionGate.tsx';

function renderGate(connection: ConnectionStatus, workspaceLoaded: boolean) {
  const store = createPanelStore();
  if (workspaceLoaded) store.getState().seedWorkspace(emptyWorkspace());
  store.getState().setConnection(connection);
  renderWithPanel(
    <ConnectionGate>
      <p>the panel itself</p>
    </ConnectionGate>,
    { store },
  );
}

describe('connection gate', () => {
  it('a person who is not signed in is told to open the link from the terminal', () => {
    renderGate('unauthorized', false);
    expect(screen.getByRole('heading', { name: 'Você ainda não entrou' })).toBeInTheDocument();
    expect(
      screen.getByText(/Abra o link que o serviço mostrou no terminal quando subiu\./),
    ).toBeInTheDocument();
    expect(screen.queryByText('the panel itself')).toBeNull();
  });

  it('a sign out in the middle of the work hides the panel too', () => {
    renderGate('unauthorized', true);
    expect(screen.queryByText('the panel itself')).toBeNull();
  });

  it('while the workspace loads the panel says that it is connecting', () => {
    renderGate('connecting', false);
    expect(screen.getByText('Conectando ao serviço…')).toBeInTheDocument();
  });

  it('a service that does not answer at start is explained', () => {
    renderGate('unreachable', false);
    expect(screen.getByText('O serviço local não respondeu')).toBeInTheDocument();
  });

  it('a loaded workspace shows the panel even while the socket reconnects', () => {
    renderGate('reconnecting', true);
    expect(screen.getByText('the panel itself')).toBeInTheDocument();
  });
});
