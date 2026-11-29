import type { LoopSummary } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { pending, silentLog, workspaceWith } from '../testing/workspaces.ts';
import { loopsNodes, loopsRefreshKey } from './loops.ts';

const NOW = new Date('2026-11-27T15:00:00.000Z');
const SHOP = {
  id: 'p-shop',
  name: 'Loja',
  path: '/work/loja',
  createdAt: '2026-11-01T00:00:00.000Z',
};

function loop(overrides: Partial<LoopSummary> = {}): LoopSummary {
  return {
    scope: 'epic-9',
    title: 'epic-9 — Supplier form',
    status: 'PAUSED',
    mode: 'performance',
    lastTick: '2026-11-27T14:00:00.000Z',
    reportUrl: null,
    updatedAt: '2026-11-27T14:30:00.000Z',
    counts: { done: 1, open: 2, inProgress: 1, blocked: 0, dropped: 0 },
    ...overrides,
  };
}

describe('the Loops view', () => {
  it('lists the loops of each project with state and mode, waiting ones first', () => {
    const nodes = loopsNodes(
      [
        {
          project: SHOP,
          loops: [
            loop({
              scope: 'done-1',
              title: 'Finished',
              status: 'DONE',
              updatedAt: '2026-11-27T14:50:00.000Z',
            }),
            loop(),
            loop({
              scope: 'run',
              title: 'Running',
              status: 'RUNNING',
              lastTick: '2026-11-27T14:59:00.000Z',
            }),
          ],
          questions: {
            'epic-9': [
              { text: 'Which centre?', blocking: true, askedAt: null, answeredAt: null },
              { text: 'Old note', blocking: false, askedAt: null, answeredAt: null },
            ],
          },
        },
      ],
      { now: NOW, log: silentLog },
    );
    expect(nodes.map((node) => [node.label, node.description])).toEqual([['Loja', '3 loops']]);
    const [first, second, third] = nodes[0]?.children ?? [];
    expect(first).toMatchObject({
      id: 'loop:p-shop:epic-9',
      label: 'Supplier form',
      description: 'Espera você · modo performance',
      icon: 'bell-dot',
      accessibleLabel: 'Supplier form. Espera você. modo performance. 2 perguntas.',
      action: {
        kind: 'open_screen',
        screen: { kind: 'loop', projectId: 'p-shop', scope: 'epic-9' },
      },
    });
    expect(
      first?.children.map((child) => [child.label, child.description, child.accessibleLabel]),
    ).toEqual([
      ['Which centre?', 'trava o loop', 'Pergunta: Which centre? Trava o loop.'],
      ['Old note', '', 'Pergunta: Old note.'],
    ]);
    expect([second?.label, second?.description, second?.icon]).toEqual([
      'Running',
      'Rodando · modo performance',
      'sync~spin',
    ]);
    expect([third?.label, third?.description, third?.children]).toEqual([
      'Finished',
      'Concluído · modo performance',
      [],
    ]);
  });

  it('says one loop and one question in the singular, and keeps the words of a state it does not know', () => {
    const nodes = loopsNodes(
      [
        {
          project: SHOP,
          loops: [loop({ status: 'ARCHIVED FOR NOW' })],
          questions: {
            'epic-9': [{ text: 'Sim?', blocking: false, askedAt: null, answeredAt: null }],
          },
        },
      ],
      { now: NOW, log: silentLog },
    );
    expect(nodes[0]?.description).toBe('1 loop');
    expect(nodes[0]?.children[0]?.description).toBe('Outro estado · modo performance');
    expect(nodes[0]?.children[0]?.tooltip).toContain('ARCHIVED FOR NOW');
    expect(nodes[0]?.children[0]?.accessibleLabel).toContain('1 pergunta.');
  });

  it('shows a loop whose ledger has no state', () => {
    const nodes = loopsNodes([{ project: SHOP, loops: [loop({ status: null })], questions: {} }], {
      now: NOW,
      log: silentLog,
    });
    expect(nodes[0]?.children[0]?.description).toBe('Sem estado · modo performance');
    expect(nodes[0]?.children[0]?.icon).toBe('circle-outline');
  });

  it('is read again when the projects or the loop pendings change', () => {
    const workspace = workspaceWith({ pendings: [pending()] });
    const before = loopsRefreshKey(workspace);
    expect(loopsRefreshKey(workspaceWith({ pendings: [pending({ id: 'other' })] }))).toBe(before);
    const paused = workspaceWith({
      pendings: [
        pending({ source: 'loops', kind: 'loop_paused', reference: 'epic-9', detail: 'Q?' }),
      ],
    });
    expect(loopsRefreshKey(paused)).not.toBe(before);
    const answered = workspaceWith({
      pendings: [
        pending({ source: 'loops', kind: 'loop_paused', reference: 'epic-9', detail: null }),
      ],
    });
    expect(loopsRefreshKey(answered)).not.toBe(loopsRefreshKey(paused));
    expect(loopsRefreshKey({ ...workspace, projects: {} })).not.toBe(before);
  });
});
