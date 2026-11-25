import type { WorkspaceState } from '@crowd-control/core';
import type {
  DomainEvent,
  EventEnvelope,
  ObservationStatus,
  PruneDecision,
  Worktree,
} from '@crowd-control/protocol';
import { ApiError } from '../api/errors.ts';
import type { FleetClient } from '../api/fleetClient.ts';
import { DEMO_MODEL, ESTOQUE_PROJECT_ID, LOJA_PROJECT_ID, LOJA_SESSION_ID } from './demoScript.ts';

const MS_PER_MINUTE = 1000 * 60; // 1 min
const MS_PER_DAY = 1000 * 60 * 60 * 24; // 1 day
const NOT_FOUND = 404;
const BAD_REQUEST = 400;
const LOJA_PATH = '/home/dev/projetos/loja';
const ESTOQUE_SESSION_ID = 'session-estoque-main';
const WAITING_TERMINAL_ID = 'terminal-loja-cupom';

const ago = (now: number, milliseconds: number) => new Date(now - milliseconds).toISOString();

export function demoFleetPrelude(now: number): DomainEvent[] {
  return [
    {
      type: 'terminal.session_seen',
      payload: {
        session: {
          id: WAITING_TERMINAL_ID,
          projectId: LOJA_PROJECT_ID,
          directory: `${LOJA_PATH}-cupom`,
          title: 'Cupom de desconto no carrinho',
          state: 'waiting',
          waiting: {
            kind: 'question',
            toolName: 'AskUserQuestion',
            text: 'O cupom vale para o frete também?',
            options: ['Sim, para tudo', 'Só para os produtos'],
            since: ago(now, 4 * MS_PER_MINUTE),
          },
          agents: [],
          startedAt: ago(now, 50 * MS_PER_MINUTE),
          lastActivityAt: ago(now, 4 * MS_PER_MINUTE),
        },
      },
    },
    {
      type: 'terminal.session_seen',
      payload: {
        session: {
          id: 'terminal-estoque-inventario',
          projectId: ESTOQUE_PROJECT_ID,
          directory: '/home/dev/projetos/estoque',
          title: 'Inventário por código de barras',
          state: 'working',
          waiting: null,
          agents: [{ id: 'a1', agentType: 'code-review' }],
          startedAt: ago(now, 20 * MS_PER_MINUTE),
          lastActivityAt: ago(now, MS_PER_MINUTE),
        },
      },
    },
    {
      type: 'session.started',
      payload: {
        sessionId: 'session-estoque-etiquetas',
        projectId: ESTOQUE_PROJECT_ID,
        title: 'Etiquetas de prateleira',
        main: false,
        startedAt: ago(now, 3 * 60 * MS_PER_MINUTE),
        claudeSessionId: 'claude-etiquetas',
      },
    },
    {
      type: 'message.user',
      payload: {
        sessionId: 'session-estoque-etiquetas',
        messageId: 'message-etiquetas',
        requestId: null,
        text: 'Gera as etiquetas das prateleiras novas',
        attachments: [],
      },
    },
    {
      type: 'session.state_changed',
      payload: { sessionId: 'session-estoque-etiquetas', state: 'stopped' },
    },
    {
      type: 'heavy.started',
      payload: {
        toolUseId: 'heavy-estoque',
        sessionId: ESTOQUE_SESSION_ID,
        projectId: ESTOQUE_PROJECT_ID,
        agentId: null,
        label: 'Portão do servidor',
        command: './gradlew clean build',
        resources: ['machine'],
      },
    },
    {
      type: 'heavy.queued',
      payload: {
        toolUseId: 'heavy-loja',
        sessionId: LOJA_SESSION_ID,
        projectId: LOJA_PROJECT_ID,
        agentId: null,
        label: 'Portão da tela',
        command: 'cd web && yarn ci',
        resources: ['machine'],
      },
    },
  ];
}

function worktree(path: string, overrides: Partial<Worktree>): Worktree {
  return {
    path,
    main: false,
    branch: null,
    head: '9f8e7d6',
    locked: false,
    state: 'clean',
    changedFiles: 0,
    lastCommitAt: null,
    createdAt: null,
    sessionIds: [],
    ...overrides,
  };
}

function demoWorktrees(now: number, removed: ReadonlySet<string>): Worktree[] {
  return [
    worktree(LOJA_PATH, {
      main: true,
      branch: 'develop',
      lastCommitAt: ago(now, 3 * 60 * MS_PER_MINUTE),
      createdAt: ago(now, 200 * MS_PER_DAY),
      sessionIds: [LOJA_SESSION_ID],
    }),
    worktree(`${LOJA_PATH}-cupom`, {
      branch: 'feat/cupom',
      state: 'changed',
      changedFiles: 4,
      lastCommitAt: ago(now, 40 * MS_PER_MINUTE),
      createdAt: ago(now, MS_PER_DAY),
    }),
    worktree(`${LOJA_PATH}-frete`, {
      branch: 'fix/frete-por-regiao',
      lastCommitAt: ago(now, 9 * MS_PER_DAY),
      createdAt: ago(now, 12 * MS_PER_DAY),
    }),
    worktree(`${LOJA_PATH}-vitrine`, { state: 'missing', head: '1a2b3c4' }),
  ].filter((candidate) => !removed.has(candidate.path));
}

function demoDecisions(removed: ReadonlySet<string>): PruneDecision[] {
  const decision = (
    path: string,
    branch: string | null,
    action: PruneDecision['action'],
    reason: string,
  ): PruneDecision => ({
    path,
    branch,
    head: '9f8e7d6',
    action,
    reason,
    backup: null,
    archive: null,
  });
  return [
    decision(`${LOJA_PATH}-cupom`, 'feat/cupom', 'keep', 'tem alteração sem commit'),
    decision(
      `${LOJA_PATH}-frete`,
      'fix/frete-por-regiao',
      'remove',
      'entrega de fix/frete-por-regiao já mergeada',
    ),
    decision(`${LOJA_PATH}-vitrine`, null, 'prune', 'a pasta já não existe'),
  ].filter((candidate) => !removed.has(candidate.path));
}

const DEMO_HOOK_COMMAND =
  'if [ -n "$CROWD_CONTROL_MANAGED" ]; then cat >/dev/null; else curl -q --config \'/home/dev/.crowd-control/hooks/observation.curl\' --header "x-crowd-control-pid: $PPID" --data-binary @- >/dev/null 2>&1; fi; true';
const DEMO_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PermissionRequest',
  'PostToolBatch',
  'Notification',
  'Stop',
  'StopFailure',
  'SubagentStart',
  'SubagentStop',
  'SessionEnd',
];

function demoObservation(installed: boolean): ObservationStatus {
  const hooks = DEMO_EVENTS.map((event) => ({ event, matcher: null, command: DEMO_HOOK_COMMAND }));
  return {
    state: installed ? 'installed' : 'not_installed',
    settingsFile: '/home/dev/.claude/settings.json',
    settingsFileExists: true,
    fingerprint: installed ? 'demo-installed' : 'demo-clean',
    hooks,
    adds: JSON.stringify(
      {
        hooks: Object.fromEntries(
          DEMO_EVENTS.map((event) => [
            event,
            [{ hooks: [{ type: 'command', command: DEMO_HOOK_COMMAND, timeout: 5, async: true }] }],
          ]),
        ),
      },
      null,
      2,
    ),
    otherHooks: 2,
    rewritesLayout: false,
    secretFile: '/home/dev/.crowd-control/hooks/observation.curl',
    backupDirectory: '/home/dev/.crowd-control/hooks/backups',
    hooksDisabled: false,
    claudeVersion: '2.1.332',
    oldestClaudeVersion: '2.1.332',
    claudeVersionSupported: true,
    lastBackup: installed
      ? '/home/dev/.crowd-control/hooks/backups/settings-2026-11-25T12-00-00-000Z.json'
      : null,
    lastEventAt: installed ? new Date().toISOString() : null,
  };
}

export interface DemoFleetOptions {
  record: (event: DomainEvent) => void;
  workspace: () => WorkspaceState;
  nextId: (prefix: string) => string;
  wait: () => Promise<void>;
}

export function createDemoFleet({
  record,
  workspace,
  nextId,
  wait,
}: DemoFleetOptions): FleetClient {
  const removed = new Set<string>();
  let installed = false;

  function change(fingerprint: string, next: boolean): ObservationStatus {
    if (fingerprint !== demoObservation(installed).fingerprint) {
      throw new ApiError(BAD_REQUEST, 'refused', 'O arquivo mudou desde que foi mostrado.');
    }
    installed = next;
    return demoObservation(installed);
  }

  return {
    observation: async () => {
      await wait();
      return demoObservation(installed);
    },
    installObservation: async (fingerprint) => {
      await wait();
      return change(fingerprint, true);
    },
    uninstallObservation: async (fingerprint) => {
      await wait();
      return change(fingerprint, false);
    },
    terminalEvents: async (terminalId) => {
      await wait();
      const terminal = workspace().terminals[terminalId];
      if (!terminal) throw new ApiError(NOT_FOUND, 'not_found', 'Sessão não encontrada.');
      const said: DomainEvent[] = [
        {
          type: 'message.user',
          payload: {
            sessionId: terminalId,
            messageId: 'm1',
            requestId: null,
            text: terminal.title ?? '',
            attachments: [],
          },
        },
        {
          type: 'message.assistant',
          payload: {
            sessionId: terminalId,
            messageId: 'm2',
            agentToolUseId: null,
            kind: 'text',
            text: 'Li o carrinho e o cálculo do frete. Antes de seguir, preciso de uma decisão sua.',
          },
        },
      ];
      return said.map((event, index): EventEnvelope => ({
        ...event,
        id: index + 1,
        at: terminal.startedAt,
        stream: `session:${terminalId}`,
      }));
    },
    resumeSession: async (sessionId) => {
      await wait();
      const session = workspace().sessions[sessionId];
      if (!session) throw new ApiError(NOT_FOUND, 'not_found', 'Sessão não encontrada.');
      const requestId = nextId('request');
      const text = 'Continue de onde você parou.';
      record({
        type: 'request.created',
        payload: {
          request: {
            id: requestId,
            projectId: session.projectId,
            sessionId,
            text,
            attachments: [],
            createdAt: new Date().toISOString(),
          },
        },
      });
      record({
        type: 'message.user',
        payload: { sessionId, messageId: nextId('message'), requestId, text, attachments: [] },
      });
      record({ type: 'request.state_changed', payload: { requestId, state: 'running' } });
      record({ type: 'session.state_changed', payload: { sessionId, state: 'working' } });
      return { requestId, sessionId };
    },
    leaveLine: async (requestId) => {
      await wait();
      record({ type: 'request.state_changed', payload: { requestId, state: 'cancelled' } });
    },
    heavyWork: async () => {
      await wait();
      return {
        commands: [{ label: 'Portão da tela', command: 'yarn ci', resources: [] }],
        problem: null,
      };
    },
    worktrees: async (projectId) => {
      await wait();
      return projectId === LOJA_PROJECT_ID
        ? { available: true, worktrees: demoWorktrees(Date.now(), removed), canPrune: true }
        : { available: false, worktrees: [], canPrune: false };
    },
    prunePlan: async () => {
      await wait();
      return { applied: false, decisions: demoDecisions(removed) };
    },
    prune: async (_projectId, paths) => {
      await wait();
      const decisions = demoDecisions(removed).map((decision) =>
        decision.action === 'remove'
          ? { ...decision, backup: 'refs/backup/loja-frete-9f8e7d6' }
          : decision,
      );
      for (const path of paths) removed.add(path);
      return { applied: true, decisions };
    },
    openSession: async (projectId, path) => {
      await wait();
      const sessionId = nextId('session');
      const found = demoWorktrees(Date.now(), removed).find((candidate) => candidate.path === path);
      if (!found) throw new ApiError(NOT_FOUND, 'not_found', 'Worktree não encontrada.');
      record({
        type: 'session.started',
        payload: {
          sessionId,
          projectId,
          title: found.branch ?? path,
          main: false,
          startedAt: new Date().toISOString(),
          directory: path,
        },
      });
      record({
        type: 'session.engine_chosen',
        payload: { sessionId, profile: 'custom', model: DEMO_MODEL, effort: 'high' },
      });
      return { sessionId };
    },
  };
}
