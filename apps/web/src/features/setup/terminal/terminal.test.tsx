import type { TerminalPurpose } from '@crowd-control/protocol';
import type { TerminalProps } from '@crowd-control/ui';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient, TerminalHandlers } from '../../../api/client.ts';
import { ApiError } from '../../../api/errors.ts';
import { fakeClient } from '../../../testing/fakeClient.ts';
import { FIXTURE_TIME } from '../../../testing/fixtures.ts';
import { renderWithPanel } from '../../../testing/renderWithPanel.tsx';
import { TerminalPanel } from './TerminalPanel.tsx';
import { useTerminalDesk } from './useTerminalDesk.ts';

vi.mock('./renderTerminal.ts', () => {
  function FakeTerminal({ label, connect, onLeave }: TerminalProps) {
    const [said, setSaid] = useState('');
    const [connectOnce] = useState(() => connect);
    const link = useRef<ReturnType<typeof connect> | null>(null);
    useEffect(() => {
      const opened = connectOnce(
        {
          write: (data) => {
            setSaid((before) => before + data);
          },
        },
        { columns: 80, rows: 24 },
      );
      link.current = opened;
      return () => {
        opened.close();
      };
    }, [connectOnce]);
    return (
      <div role="group" aria-label={label}>
        <samp>{said}</samp>
        <button type="button" onClick={() => link.current?.input('typed\r')}>
          type
        </button>
        <button type="button" onClick={onLeave}>
          leave
        </button>
      </div>
    );
  }
  return {
    renderTerminal: ({ key, ...props }: TerminalProps & { key: string }) => (
      <FakeTerminal key={key} {...props} />
    ),
  };
});

const PURPOSE: TerminalPurpose = { kind: 'setup_fix', projectId: 'p1', item: 'gh' };

function Bench({ onEnded }: { onEnded: (purpose: TerminalPurpose) => void }) {
  const desk = useTerminalDesk(onEnded);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          desk.open(PURPOSE);
        }}
      >
        open
      </button>
      <TerminalPanel desk={desk} />
    </>
  );
}

function renderTerminalBench(overrides: Partial<ApiClient> = {}) {
  const connections: {
    terminalId: string;
    handlers: TerminalHandlers;
    typed: string[];
    closed: number;
  }[] = [];
  const onEnded = vi.fn<(purpose: TerminalPurpose) => void>();
  let opened = 0;
  const openTerminal = vi.fn<ApiClient['openTerminal']>(() => {
    opened += 1;
    return Promise.resolve({
      terminalId: `t${String(opened)}`,
      command: 'gh auth login',
      directory: '/repos/shop',
    });
  });
  const { unmount } = renderWithPanel(<Bench onEnded={onEnded} />, {
    client: fakeClient({
      openTerminal,
      terminalOpenings: () => Promise.resolve([]),
      connectTerminal: (terminalId, _size, handlers) => {
        const connection = { terminalId, handlers, typed: [] as string[], closed: 0 };
        connections.push(connection);
        return {
          input: (data) => connection.typed.push(data),
          resize: () => undefined,
          close: () => {
            connection.closed += 1;
          },
        };
      },
      ...overrides,
    }),
  });
  return { user: userEvent.setup(), connections, onEnded, openTerminal, unmount };
}

describe('the terminal of the panel', () => {
  it('opens nothing on its own', () => {
    const { openTerminal } = renderTerminalBench();
    expect(screen.getByText('Nenhum comando aberto.')).toBeVisible();
    expect(openTerminal).not.toHaveBeenCalled();
  });

  it('shows the command and the folder it runs in, and talks both ways', async () => {
    const { user, connections, openTerminal } = renderTerminalBench();
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(await screen.findByRole('group', { name: 'Terminal: gh auth login' })).toBeVisible();
    expect(openTerminal).toHaveBeenCalledWith(PURPOSE);
    expect(screen.getByText('/repos/shop')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Rodando');
    act(() => {
      connections[0]?.handlers.onMessage({ type: 'output', data: 'paste the code' });
    });
    expect(screen.getByText('paste the code')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'type' }));
    expect(connections[0]?.typed).toEqual(['typed\r']);
  });

  it.each([
    [0, 'Terminou sem erro'],
    [3, 'Terminou com o código 3'],
  ])('the end with code %i stays on the screen and is told once', async (exitCode, words) => {
    const { user, connections, onEnded } = renderTerminalBench();
    await user.click(screen.getByRole('button', { name: 'open' }));
    await screen.findByRole('group', { name: /^Terminal/ });
    act(() => {
      connections[0]?.handlers.onMessage({ type: 'exit', exitCode });
      connections[0]?.handlers.onClose();
    });
    expect(screen.getByRole('status')).toHaveTextContent(words);
    expect(screen.getByRole('group', { name: /^Terminal/ })).toBeVisible();
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(onEnded).toHaveBeenCalledWith(PURPOSE);
  });

  it('a connection that drops is not shown as a command that finished', async () => {
    const { user, connections } = renderTerminalBench();
    await user.click(screen.getByRole('button', { name: 'open' }));
    await screen.findByRole('group', { name: /^Terminal/ });
    act(() => {
      connections[0]?.handlers.onClose();
    });
    expect(screen.getByRole('status')).toHaveTextContent('A ligação com o terminal caiu');
  });

  it('"Rodar de novo" opens another terminal for the same thing', async () => {
    const { user, connections, openTerminal } = renderTerminalBench();
    await user.click(screen.getByRole('button', { name: 'open' }));
    await screen.findByRole('group', { name: /^Terminal/ });
    act(() => {
      connections[0]?.handlers.onMessage({ type: 'exit', exitCode: 1 });
    });
    await user.click(screen.getByRole('button', { name: 'Rodar de novo' }));
    await waitFor(() => {
      expect(connections).toHaveLength(2);
    });
    expect(openTerminal).toHaveBeenLastCalledWith(PURPOSE);
    expect(connections[1]?.terminalId).toBe('t2');
  });

  it('closing it ends the command', async () => {
    const { user, connections, onEnded } = renderTerminalBench();
    await user.click(screen.getByRole('button', { name: 'open' }));
    await screen.findByRole('group', { name: /^Terminal/ });
    await user.click(screen.getByRole('button', { name: 'Fechar o terminal' }));
    expect(connections[0]?.closed).toBe(1);
    expect(screen.getByText('Nenhum comando aberto.')).toBeVisible();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('leaving the screen ends the command', async () => {
    const { user, connections, unmount } = renderTerminalBench();
    await user.click(screen.getByRole('button', { name: 'open' }));
    await screen.findByRole('group', { name: /^Terminal/ });
    unmount();
    expect(connections[0]?.closed).toBe(1);
  });

  it('leaving the terminal by the keyboard lands on the button that closes it', async () => {
    const { user } = renderTerminalBench();
    await user.click(screen.getByRole('button', { name: 'open' }));
    await user.click(await screen.findByRole('button', { name: 'leave' }));
    expect(screen.getByRole('button', { name: 'Fechar o terminal' })).toHaveFocus();
  });

  it('two clicks before the answer open one terminal, and a running one is not replaced', async () => {
    const { user, openTerminal } = renderTerminalBench();
    const open = screen.getByRole('button', { name: 'open' });
    act(() => {
      open.click();
      open.click();
    });
    await screen.findByRole('group', { name: /^Terminal/ });
    await user.click(open);
    expect(openTerminal).toHaveBeenCalledTimes(1);
  });

  it('a refusal says what the service answered and can be tried again', async () => {
    const openTerminal = vi
      .fn<ApiClient['openTerminal']>()
      .mockRejectedValueOnce(new ApiError(400, 'refused', 'Too many terminals are open.'))
      .mockResolvedValue({ terminalId: 't9', command: 'gh auth login', directory: '/repos/shop' });
    const { user } = renderTerminalBench({ openTerminal });
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(await screen.findByText('Too many terminals are open.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('group', { name: /^Terminal/ })).toBeVisible();
  });

  it('every opening is listed with the command and how it ended', async () => {
    const opening = {
      purpose: PURPOSE,
      command: 'gh auth login',
      directory: '/repos/shop',
      openedAt: FIXTURE_TIME,
      endedAt: FIXTURE_TIME,
    };
    const { user } = renderTerminalBench({
      terminalOpenings: () =>
        Promise.resolve([
          { ...opening, terminalId: 'a', end: 'exited', exitCode: 2 },
          { ...opening, terminalId: 'b', end: 'panel_closed', exitCode: null },
          { ...opening, terminalId: 'c', end: 'service_stopped', exitCode: null },
          { ...opening, terminalId: 'd', end: null, exitCode: null, endedAt: null },
        ]),
    });
    await user.click(screen.getByRole('button', { name: 'Aberturas registradas' }));
    const items = await screen.findAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/^gh auth login.*terminou com o código 2$/),
      expect.stringMatching(/fechado na tela$/),
      expect.stringMatching(/fechado com o serviço$/),
      expect.stringMatching(/aberto agora$/),
    ]);
  });
});
