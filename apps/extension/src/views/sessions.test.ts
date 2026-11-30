import { describe, expect, it } from 'vitest';
import { silentLog, STOCK, terminal, waitingFor, workspaceWith } from '../testing/workspaces.ts';
import { limit, withAccounts } from '../testing/accounts.ts';
import { sessionsNodes } from './sessions.ts';
import { clockTime } from './view-node.ts';

const CLOCK = { now: new Date('2026-11-27T15:00:00.000Z'), timeZone: 'UTC' };

describe('Sessões', () => {
  it('groups every terminal session by project, the latest activity first', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({
          id: 'old',
          title: 'Antiga',
          state: 'idle',
          lastActivityAt: '2026-11-27T10:00:00.000Z',
        }),
        terminal({
          id: 'new',
          title: 'Nova',
          state: 'working',
          lastActivityAt: '2026-11-27T14:30:00.000Z',
        }),
        terminal({ id: 'stock', projectId: STOCK.id, directory: STOCK.path, state: 'failed' }),
      ],
    });
    const nodes = sessionsNodes(workspace, { clock: CLOCK, log: silentLog });
    expect(nodes.map((node) => [node.label, node.description])).toEqual([
      ['Estoque', '1 sessão'],
      ['Loja', '2 sessões'],
    ]);
    expect(nodes[0]?.accessibleLabel).toBe('Estoque. 1 sessão.');
    expect(nodes[1]?.children.map((node) => [node.label, node.description, node.icon])).toEqual([
      ['Nova', 'Trabalhando · 14:30', 'sync~spin'],
      ['Antiga', 'Pronta · 10:00', 'check'],
    ]);
    expect(nodes[0]?.children[0]?.icon).toBe('error');
  });

  it('describes a waiting session with what it waits for, its agents and where it runs', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({
          title: null,
          state: 'waiting',
          waiting: waitingFor(),
          agents: [
            { id: 'a1', agentType: 'reviewer' },
            { id: 'a2', agentType: null },
          ],
          lastActivityAt: '2026-11-26T09:15:00.000Z',
        }),
      ],
    });
    const [session] = sessionsNodes(workspace, { clock: CLOCK, log: silentLog })[0]?.children ?? [];
    expect(session).toMatchObject({
      id: 'session:t1',
      label: 'Sessão sem título',
      description: 'Espera você · 26/11 09:15 · 2 subagentes',
      icon: 'bell-dot',
      accessibleLabel:
        'Sessão sem título. Espera você. Para cima ou para baixo? Última atividade 26/11 09:15. 2 subagentes.',
    });
    expect(session?.tooltip).toBe(
      'Sessão sem título\nEspera você · 2 subagentes\nPara cima ou para baixo?\nÚltima atividade: 26/11/2026, 09:15:00\nPasta: /work/loja',
    );
  });

  it('says one subagent in the singular and marks a session without news', () => {
    const workspace = workspaceWith({
      terminals: [terminal({ state: 'unknown', agents: [{ id: 'a1', agentType: null }] })],
    });
    const [session] = sessionsNodes(workspace, { clock: CLOCK, log: silentLog })[0]?.children ?? [];
    expect(session?.description).toBe('Sem notícia · 12:05 · 1 subagente');
    expect(session?.icon).toBe('question');
  });

  it('warns and shows "Sem notícia" for a state it does not know', () => {
    const warnings: string[] = [];
    const workspace = workspaceWith({ terminals: [terminal({ state: 'paused' as 'idle' })] });
    const [session] =
      sessionsNodes(workspace, {
        clock: CLOCK,
        log: { warn: (message) => warnings.push(message) },
      })[0]?.children ?? [];
    expect(session?.description).toBe('Sem notícia · 12:05');
    expect(session?.icon).toBe('question');
    expect(warnings).toHaveLength(2);
  });

  it('puts sessions outside the projects under their folder, the latest first', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({
          id: 'a',
          projectId: null,
          directory: '/tmp/rascunho',
          title: 'Antes',
          lastActivityAt: '2026-11-27T10:00:00.000Z',
        }),
        terminal({
          id: 'b',
          projectId: 'none',
          directory: '/tmp/rascunho',
          title: 'Depois',
          lastActivityAt: '2026-11-27T11:00:00.000Z',
        }),
      ],
    });
    const [folder] = sessionsNodes(workspace, { clock: CLOCK, log: silentLog });
    expect(folder).toMatchObject({ id: 'folder:/tmp/rascunho', label: 'rascunho', icon: 'folder' });
    expect(folder?.children.map((node) => node.label)).toEqual(['Depois', 'Antes']);
  });

  it('says when a session will change account, at the end of the turn or now', () => {
    const workspace = withAccounts();
    workspace.accounts.work = { ...workspace.accounts.work!, allowedProjectIds: null };
    workspace.limits.work = { five_hour: limit('five_hour', 0.95) };
    workspace.terminals = {
      busy: terminal({ id: 'busy', accountId: 'work', state: 'working', title: 'Ocupada' }),
      calm: terminal({
        id: 'calm',
        accountId: 'work',
        state: 'idle',
        title: 'Parada',
        lastActivityAt: '2026-11-27T12:00:00.000Z',
      }),
    };
    const [shop] = sessionsNodes(workspace, { clock: CLOCK, log: silentLog });
    expect(shop?.children.map((node) => node.description)).toEqual([
      'Trabalhando · 12:05 · troca para Conta desta máquina no fim do turno',
      'Pronta · 12:00 · trocando para Conta desta máquina',
    ]);
    expect(shop?.children[0]?.accessibleLabel).toContain(
      'troca para Conta desta máquina no fim do turno.',
    );
  });

  it('gives the microphone to a session in a VS Code terminal and never to one outside', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({ id: 'here', termProgram: 'vscode' }),
        terminal({ id: 'there', termProgram: 'iTerm.app' }),
      ],
    });
    const nodes = sessionsNodes(workspace, { clock: CLOCK, log: silentLog })[0]?.children ?? [];
    expect(nodes.map((node) => [node.id, node.speakTo])).toEqual([
      ['session:here', 'here'],
      ['session:there', undefined],
    ]);
  });

  it('puts the assistant name before the title only of the session the assistant is attached to', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({
          id: 'attached',
          title: 'Ligada',
          state: 'idle',
          lastActivityAt: '2026-11-27T14:30:00.000Z',
        }),
        terminal({
          id: 'other',
          title: 'Outra',
          state: 'working',
          lastActivityAt: '2026-11-27T10:00:00.000Z',
        }),
      ],
    });
    const [shop] = sessionsNodes(workspace, {
      clock: CLOCK,
      log: silentLog,
      attachedTo: { sessionId: 'attached', assistantName: 'Nina' },
    });
    expect(shop?.description).toBe('2 sessões');
    expect(shop?.children.map((node) => [node.label, node.description, node.icon])).toEqual([
      ['Nina · Ligada', 'Pronta · 14:30', 'check'],
      ['Outra', 'Trabalhando · 10:00', 'sync~spin'],
    ]);
    expect(shop?.children[0]?.accessibleLabel).toBe(
      'Ligada. Pronta. Última atividade 14:30. Ligada a Nina.',
    );
    expect(shop?.children[1]?.accessibleLabel).toBe('Outra. Trabalhando. Última atividade 10:00.');
  });

  it('marks no session when the assistant is attached to none', () => {
    const workspace = workspaceWith({
      terminals: [terminal({ id: 'only', title: 'Única', state: 'idle' })],
    });
    const [session] =
      sessionsNodes(workspace, { clock: CLOCK, log: silentLog, attachedTo: null })[0]?.children ??
      [];
    expect([session?.label, session?.description]).toEqual(['Única', 'Pronta · 12:05']);
    expect(session?.accessibleLabel).toBe('Única. Pronta. Última atividade 12:05.');
  });

  it('is empty without sessions', () => {
    expect(sessionsNodes(workspaceWith({}), { clock: CLOCK, log: silentLog })).toEqual([]);
  });
});

describe('the time shown next to an activity', () => {
  it('is the clock time on the same day, and the day too on another day', () => {
    expect(clockTime('2026-11-27T08:04:00.000Z', CLOCK)).toBe('08:04');
    expect(clockTime('2026-11-26T23:59:00.000Z', CLOCK)).toBe('26/11 23:59');
    expect(clockTime('2026-11-27T08:04:00.000Z', { ...CLOCK, timeZone: 'America/Sao_Paulo' })).toBe(
      '05:04',
    );
  });
});
