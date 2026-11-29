import { pendingKey, pendingSignature } from '@crowd-control/core';
import { describe, expect, it } from 'vitest';
import {
  pending,
  silentLog,
  STOCK,
  terminal,
  waitingFor,
  workspaceWith,
} from '../testing/workspaces.ts';
import { needsYouNodes, waitingCount } from './needs-you.ts';

describe('Precisa de você', () => {
  it('lists the waiting terminal sessions and the pendings, grouped by project', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({ id: 't1', title: 'Corrige o total', waiting: waitingFor() }),
        terminal({ id: 't2', title: 'Só trabalha', waiting: null }),
        terminal({
          id: 't3',
          projectId: STOCK.id,
          directory: STOCK.path,
          title: null,
          waiting: waitingFor({
            kind: 'permission',
            toolName: 'Bash',
            text: 'pnpm test --filter loja',
            options: [],
          }),
        }),
      ],
      pendings: [pending()],
    });
    const nodes = needsYouNodes(workspace, { log: silentLog });
    expect(nodes.map((node) => [node.label, node.description, node.icon])).toEqual([
      ['Estoque', '1 espera', 'repo'],
      ['Loja', '2 esperam', 'repo'],
    ]);
    const [stock, shop] = nodes;
    expect(stock?.children[0]).toMatchObject({
      id: 'waiting:t3',
      label: 'pnpm test --filter loja',
      description: 'Sessão sem título',
      icon: 'shield',
      accessibleLabel: 'Permissão: pnpm test --filter loja. Sessão Sessão sem título.',
    });
    expect(shop?.children.map((node) => node.id)).toEqual(['waiting:t1', 'pending:p-shop:pr-12']);
    expect(shop?.children[0]).toMatchObject({
      label: 'Para cima ou para baixo?',
      icon: 'question',
      tooltip:
        'Corrige o total\nPergunta: Para cima ou para baixo?\nOpções: Para cima, Para baixo\nResponda no terminal.',
      accessibleLabel:
        'Pergunta: Para cima ou para baixo? Opções: Para cima, Para baixo. Sessão Corrige o total.',
    });
    expect(shop?.children[1]).toMatchObject({
      label: 'Ajusta o frete',
      description: 'Revisão pedida a você · #12',
      icon: 'git-pull-request',
      tooltip: 'Ajusta o frete\nRevisão pedida a você · #12\nhttps://example.test/12',
    });
    expect(waitingCount(workspace)).toBe(3);
  });

  it('orders the waiting sessions by how long they have waited', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({ id: 'late', waiting: waitingFor({ since: '2026-11-27T12:10:00.000Z' }) }),
        terminal({ id: 'early', waiting: waitingFor({ since: '2026-11-27T12:01:00.000Z' }) }),
      ],
    });
    expect(
      needsYouNodes(workspace, { log: silentLog })[0]?.children.map((node) => node.id),
    ).toEqual(['waiting:early', 'waiting:late']);
  });

  it('shows the first line of a long wait, and names the kind when the text is empty', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({ id: 'two', waiting: waitingFor({ text: 'Primeira?\nSegunda?' }) }),
        terminal({
          id: 'blank',
          waiting: waitingFor({
            kind: 'other',
            text: '',
            options: [],
            since: '2026-11-27T12:07:00.000Z',
          }),
        }),
      ],
    });
    const children = needsYouNodes(workspace, { log: silentLog })[0]?.children ?? [];
    expect(children.map((node) => [node.label, node.icon])).toEqual([
      ['Primeira?', 'question'],
      ['Espera no terminal', 'bell'],
    ]);
  });

  it('puts the session of a folder that is no project under the folder name', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({ id: 'x', projectId: 'gone', directory: '/tmp/scratch', waiting: waitingFor() }),
        terminal({ id: 'root', projectId: 'gone', directory: '/', waiting: waitingFor() }),
      ],
    });
    expect(
      needsYouNodes(workspace, { log: silentLog }).map((node) => [
        node.id,
        node.label,
        node.icon,
        node.tooltip,
      ]),
    ).toEqual([
      ['folder:/', '/', 'folder', '/'],
      ['folder:/tmp/scratch', 'scratch', 'folder', '/tmp/scratch'],
    ]);
  });

  it('shows the detail of a pending, and only the pendings of known projects', () => {
    const workspace = {
      ...workspaceWith({
        pendings: [
          pending({
            source: 'loops',
            kind: 'loop_paused',
            detail: 'Espera a sua escolha',
            url: null,
          }),
        ],
      }),
    };
    workspace.pendings.removed = [pending({ projectId: 'removed', id: 'lost' })];
    const nodes = needsYouNodes(workspace, { log: silentLog });
    expect(nodes).toHaveLength(1);
    expect(nodes[0]?.children[0]).toMatchObject({
      description: 'Loop pausado · #12',
      icon: 'sync',
      tooltip: 'Ajusta o frete\nLoop pausado · #12\nEspera a sua escolha',
    });
    expect(waitingCount(workspace)).toBe(1);
  });

  it('warns and falls back when the service sends a kind it does not know', () => {
    const warnings: string[] = [];
    const log = { warn: (message: string) => warnings.push(message) };
    const workspace = workspaceWith({
      terminals: [terminal({ waiting: { ...waitingFor(), kind: 'elicitation' as 'other' } })],
      pendings: [pending({ kind: 'new_kind' as 'conflicts', source: 'chat' as 'code' })],
    });
    const children = needsYouNodes(workspace, { log })[0]?.children ?? [];
    expect(children.map((node) => [node.icon, node.accessibleLabel.split(':')[0]])).toEqual([
      ['bell', 'Espera'],
      ['bell', 'Pendência'],
    ]);
    expect(warnings).toEqual([
      'O serviço mandou "elicitation", que a extensão não conhece. Usando "Espera".',
      'O serviço mandou "elicitation", que a extensão não conhece. Usando "bell".',
      'O serviço mandou "new_kind", que a extensão não conhece. Usando "Pendência".',
      'O serviço mandou "chat", que a extensão não conhece. Usando "bell".',
    ]);
  });

  it('is empty when nothing waits', () => {
    expect(needsYouNodes(workspaceWith({ terminals: [terminal()] }), { log: silentLog })).toEqual(
      [],
    );
    expect(waitingCount(workspaceWith({}))).toBe(0);
  });

  it('hides a pending the person dismissed, until it changes', () => {
    const dismissedOne = pending({ id: 'pr-1', title: 'Dispensada' });
    const workspace = workspaceWith({ pendings: [dismissedOne, pending({ id: 'pr-2' })] });
    workspace.dismissed = { [pendingKey(dismissedOne)]: pendingSignature(dismissedOne) };
    const titles = () =>
      needsYouNodes(workspace, { log: silentLog })[0]?.children.map((node) => node.label);
    expect(titles()).toEqual(['Ajusta o frete']);
    expect(waitingCount(workspace)).toBe(1);
    workspace.pendings[dismissedOne.projectId] = [
      { ...dismissedOne, title: 'Dispensada, com outra thread' },
      pending({ id: 'pr-2' }),
    ];
    expect(titles()).toEqual(['Dispensada, com outra thread', 'Ajusta o frete']);
  });

  it('names a finished loop', () => {
    const workspace = workspaceWith({
      pendings: [pending({ source: 'loops', kind: 'loop_finished', reference: 'epic-9' })],
    });
    expect(needsYouNodes(workspace, { log: silentLog })[0]?.children[0]?.description).toBe(
      'Loop terminou · epic-9',
    );
  });

  it('gives the microphone to a waiting session in a VS Code terminal, never to one outside or to a pending', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({ id: 'here', waiting: waitingFor() }),
        terminal({ id: 'there', termProgram: 'Apple_Terminal', waiting: waitingFor() }),
      ],
      pendings: [pending()],
    });
    const nodes = needsYouNodes(workspace, { log: silentLog })[0]?.children ?? [];
    expect(nodes.map((node) => [node.id, node.speakTo])).toEqual([
      ['waiting:here', 'here'],
      ['waiting:there', undefined],
      ['pending:p-shop:pr-12', undefined],
    ]);
  });

  it('opens the source of a pending, takes a waiting session to its terminal, and keeps the dismissed apart', () => {
    const dismissedOne = pending({ id: 'pr-1', title: 'Dispensada', url: null });
    const workspace = workspaceWith({
      terminals: [terminal({ waiting: waitingFor() })],
      pendings: [dismissedOne, pending({ id: 'pr-2' })],
    });
    workspace.dismissed = { [pendingKey(dismissedOne)]: pendingSignature(dismissedOne) };
    const [shop, dismissed] = needsYouNodes(workspace, { log: silentLog });
    expect(shop?.children.map((node) => [node.role, node.action, node.waitingKey])).toEqual([
      ['waiting_session', { kind: 'go_to_terminal', terminalId: 't1' }, undefined],
      ['pending', { kind: 'open_url', url: 'https://example.test/12' }, 'p-shop:pr-2'],
    ]);
    expect(dismissed).toMatchObject({
      id: 'dismissed',
      label: 'Dispensadas',
      description: '1',
      role: 'dismissed_group',
      collapsed: true,
      accessibleLabel: 'Dispensadas. 1.',
    });
    expect(dismissed?.children).toEqual([
      expect.objectContaining({
        id: 'dismissed:p-shop:pr-1',
        description: 'Loja · Revisão pedida a você · #12',
        role: 'dismissed_pending',
        waitingKey: 'p-shop:pr-1',
        accessibleLabel: 'Revisão pedida a você: Dispensada, #12. Loja. Dispensada.',
      }),
    ]);
    expect(dismissed?.children[0]?.action).toBeUndefined();
  });

  it('shows a project whose setup check fails, counted, opening its setup screen', () => {
    const workspace = workspaceWith({});
    const nodes = needsYouNodes(workspace, {
      log: silentLog,
      setupNeeds: { 'p-shop': 2, 'p-stock': 0, gone: 3 },
    });
    expect(nodes.map((node) => node.label)).toEqual(['Loja']);
    expect(nodes[0]?.children[0]).toMatchObject({
      id: 'setup:p-shop',
      label: 'Configurar o projeto',
      description: '2 itens faltam',
      icon: 'tools',
      action: { kind: 'open_screen', screen: { kind: 'project_setup', projectId: 'p-shop' } },
    });
    expect(
      needsYouNodes(workspace, { log: silentLog, setupNeeds: { 'p-shop': 1 } })[0]?.children[0]
        ?.description,
    ).toBe('1 item falta');
    expect(waitingCount(workspace, { 'p-shop': 2, 'p-stock': 0, gone: 3 })).toBe(1);
  });

  it('opens the loop page from a loop pending, paused or finished', () => {
    const workspace = workspaceWith({
      pendings: [
        pending({ id: 'a', source: 'loops', kind: 'loop_paused', reference: 'epic-9', url: null }),
        pending({
          id: 'b',
          source: 'loops',
          kind: 'loop_finished',
          reference: 'epic-8',
          url: 'https://r',
        }),
      ],
    });
    expect(
      needsYouNodes(workspace, { log: silentLog })[0]?.children.map((node) => node.action),
    ).toEqual([
      { kind: 'open_screen', screen: { kind: 'loop', projectId: 'p-shop', scope: 'epic-9' } },
      { kind: 'open_screen', screen: { kind: 'loop', projectId: 'p-shop', scope: 'epic-8' } },
    ]);
  });
});
