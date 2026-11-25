import type { AgentStatus, RequestState, SessionState } from '@crowd-control/protocol';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AgentStatusChip, RequestStateChip, SessionStateChip } from './stateChips.tsx';

describe('state chips', () => {
  it.each([
    ['working', 'Trabalhando'],
    ['waiting', 'Espera você'],
    ['idle', 'Pronta'],
    ['failed', 'Falhou'],
    ['stopped', 'Parada'],
  ] as const)('a %s session reads "%s"', (state, label) => {
    render(<SessionStateChip state={state} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it.each([
    ['queued', 'Na fila'],
    ['running', 'Em andamento'],
    ['waiting', 'Espera você'],
    ['done', 'Concluído'],
    ['failed', 'Falhou'],
    ['cancelled', 'Cancelado'],
  ] as const)('a %s request reads "%s"', (state, label) => {
    render(<RequestStateChip state={state} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it.each([
    ['running', 'Rodando'],
    ['completed', 'Concluído'],
    ['failed', 'Falhou'],
    ['stopped', 'Interrompido'],
  ] as const)('a %s agent reads "%s"', (status, label) => {
    render(<AgentStatusChip status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('a state the panel does not know yet is shown by its own name instead of breaking', () => {
    render(
      <>
        <SessionStateChip state={'paused' as SessionState} />
        <RequestStateChip state={'archived' as RequestState} />
        <AgentStatusChip status={'suspended' as AgentStatus} />
      </>,
    );
    expect(screen.getByText('paused')).toBeInTheDocument();
    expect(screen.getByText('archived')).toBeInTheDocument();
    expect(screen.getByText('suspended')).toBeInTheDocument();
  });

  it('a compact chip keeps the state readable without the visible label', () => {
    render(<SessionStateChip state="waiting" compact />);
    expect(screen.getByText('Espera você')).toBeInTheDocument();
  });
});
