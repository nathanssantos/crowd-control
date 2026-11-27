import { emptyWorkspace, type WorkspaceState } from '@crowd-control/core';
import type { Pending, TerminalSession, TerminalWait } from '@crowd-control/protocol';

const SHOP = {
  id: 'p-shop',
  name: 'Loja',
  path: '/work/loja',
  createdAt: '2026-11-01T00:00:00.000Z',
};
export const STOCK = {
  id: 'p-stock',
  name: 'Estoque',
  path: '/work/estoque',
  createdAt: '2026-11-01T00:00:00.000Z',
};

export function terminal(overrides: Partial<TerminalSession> = {}): TerminalSession {
  return {
    id: 't1',
    projectId: SHOP.id,
    directory: SHOP.path,
    title: 'Corrige o total',
    state: 'working',
    waiting: null,
    agents: [],
    startedAt: '2026-11-27T12:00:00.000Z',
    lastActivityAt: '2026-11-27T12:05:00.000Z',
    ...overrides,
  };
}

export function waitingFor(overrides: Partial<TerminalWait> = {}): TerminalWait {
  return {
    kind: 'question',
    toolName: 'AskUserQuestion',
    text: 'Para cima ou para baixo?',
    options: ['Para cima', 'Para baixo'],
    since: '2026-11-27T12:06:00.000Z',
    ...overrides,
  };
}

export function pending(overrides: Partial<Pending> = {}): Pending {
  return {
    id: 'pr-12',
    projectId: SHOP.id,
    source: 'code',
    kind: 'review_requested',
    reference: '#12',
    title: 'Ajusta o frete',
    url: 'https://example.test/12',
    count: null,
    detail: null,
    stale: false,
    ...overrides,
  };
}

export const SIGNED_IN = {
  organization: null,
  plan: 'max',
  email: 'person@home.test',
  authentication: null,
  checkedAt: '2026-11-27T12:00:00.000Z',
};

export function workspaceWith(parts: {
  terminals?: TerminalSession[];
  pendings?: Pending[];
}): WorkspaceState {
  const workspace = emptyWorkspace();
  const pendings: Record<string, Pending[]> = {};
  for (const each of parts.pendings ?? []) {
    pendings[each.projectId] = [...(pendings[each.projectId] ?? []), each];
  }
  return {
    ...workspace,
    accounts: Object.fromEntries(
      Object.entries(workspace.accounts).map(([id, account]) => [
        id,
        { ...account, identity: SIGNED_IN },
      ]),
    ),
    projects: {
      [SHOP.id]: SHOP,
      [STOCK.id]: STOCK,
    },
    terminals: Object.fromEntries((parts.terminals ?? []).map((each) => [each.id, each])),
    pendings,
  };
}

export const silentLog = { info: () => undefined, warn: () => undefined };
