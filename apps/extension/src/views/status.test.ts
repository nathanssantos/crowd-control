import {
  DEFAULT_ASSISTANT_SETTINGS,
  PROTOCOL_VERSION,
  STARTING_ASSISTANT_STATUS,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { FoundService } from '../service/locate.ts';
import type { ConnectionState, Problem, Snapshot } from '../service/supervisor.ts';
import { pending, silentLog, terminal, waitingFor, workspaceWith } from '../testing/workspaces.ts';
import { sentences } from './labels.ts';
import { problemText, screenOf, serviceReport, statusBarOf } from './status.ts';

const CLOCK = { now: new Date('2026-11-27T15:00:00.000Z'), timeZone: 'UTC' };
const FOLDER = '/data/cc';
const RETRY_AT = new Date('2026-11-27T15:00:08.000Z');
const SERVICE: FoundService = {
  folder: FOLDER,
  record: { pid: 321, port: 4341, startedAt: '2026-11-27T14:00:00.000Z' },
  address: { port: 4341, token: 'secret-token' },
  info: { protocolVersion: PROTOCOL_VERSION, lastEventId: 9 },
};
const CONNECTED: ConnectionState = { kind: 'connected', service: SERVICE };

function bar(connection: ConnectionState, waiting: number, alertsEnabled = true) {
  return statusBarOf({ connection, waiting, alertsEnabled, clock: CLOCK });
}

function screenFor(snapshot: Snapshot, folders: string[] = [], faceFolder: string | null = null) {
  return screenOf({ snapshot, clock: CLOCK, log: silentLog, folders, faceFolder });
}

describe('the status bar item', () => {
  it('says how many things wait once connected', () => {
    expect(bar(CONNECTED, 0)).toEqual({
      text: '$(pass) Crowd Control',
      tooltip: 'Nada espera por você.',
      accessibleLabel: 'Crowd Control: Nada espera por você.',
      alarming: false,
    });
    expect(bar(CONNECTED, 1).accessibleLabel).toBe('Crowd Control: 1 coisa espera por você.');
    expect(bar(CONNECTED, 3)).toEqual({
      text: '$(bell-dot) Crowd Control: 3',
      tooltip: '3 coisas esperam por você.',
      accessibleLabel: 'Crowd Control: 3 coisas esperam por você.',
      alarming: false,
    });
  });

  it('shows the alerts are off, with or without something waiting', () => {
    expect(bar(CONNECTED, 0, false)).toEqual({
      text: '$(bell-slash) Crowd Control',
      tooltip: 'Nada espera por você. Avisos desligados.',
      accessibleLabel: 'Crowd Control: Nada espera por você. Avisos desligados.',
      alarming: false,
    });
    expect(bar(CONNECTED, 2, false)).toEqual({
      text: '$(bell-slash) Crowd Control: 2',
      tooltip: '2 coisas esperam por você. Avisos desligados.',
      accessibleLabel: 'Crowd Control: 2 coisas esperam por você. Avisos desligados.',
      alarming: false,
    });
  });

  it('says it is looking for or starting the service', () => {
    expect(bar({ kind: 'searching', folder: FOLDER }, 0).accessibleLabel).toBe(
      'Crowd Control: Procurando o serviço…',
    );
    expect(bar({ kind: 'starting', folder: FOLDER, logFile: 'x' }, 0).text).toBe(
      '$(loading~spin) Crowd Control',
    );
  });

  it('says the connection dropped and when it tries again', () => {
    expect(
      bar({ kind: 'reconnecting', service: SERVICE, message: 'closed', retryAt: RETRY_AT }, 2),
    ).toEqual({
      text: '$(debug-disconnect) Crowd Control',
      tooltip: 'Sem conexão com o serviço. Nova tentativa às 15:00.',
      accessibleLabel: 'Crowd Control: Sem conexão com o serviço. Nova tentativa às 15:00.',
      alarming: true,
    });
  });

  it('says the service is down, with the reason in the tooltip', () => {
    expect(
      bar(
        { kind: 'unreachable', folder: FOLDER, problem: { kind: 'no_command' }, retryAt: RETRY_AT },
        0,
      ),
    ).toEqual({
      text: '$(error) Crowd Control',
      tooltip:
        'Serviço fora do ar. Nova tentativa às 15:00.\nNão sei como subir o serviço. Ajuste crowdControl.serviceCommand.',
      accessibleLabel: 'Crowd Control: Serviço fora do ar. Nova tentativa às 15:00.',
      alarming: true,
    });
  });
});

describe('why the service is not reachable', () => {
  const cases: [Problem, string][] = [
    [{ kind: 'no_record' }, 'Nenhum serviço anunciado em /data/cc/service.json.'],
    [{ kind: 'process_gone', pid: 77 }, 'O processo 77 anunciado em service.json não existe mais.'],
    [{ kind: 'no_token' }, 'Falta o arquivo /data/cc/token.'],
    [
      { kind: 'not_answering', port: 4341, message: 'ECONNREFUSED' },
      'O serviço não respondeu em http://127.0.0.1:4341: ECONNREFUSED',
    ],
    [
      { kind: 'refused', port: 4341, status: 401 },
      'O serviço em http://127.0.0.1:4341 recusou o token desta pasta (401).',
    ],
    [
      { kind: 'not_the_service', port: 4341 },
      'O endereço http://127.0.0.1:4341 responde, mas não é o serviço do Crowd Control.',
    ],
    [
      { kind: 'incompatible', port: 4341, protocolVersion: 2 },
      'O serviço em http://127.0.0.1:4341 fala o protocolo 2, que esta extensão não lê.',
    ],
    [{ kind: 'start_failed', message: 'EACCES' }, 'Não consegui subir o serviço: EACCES'],
    [
      { kind: 'start_timeout', logFile: '/data/cc/service.log' },
      'O serviço não respondeu depois de subir. O registro está em /data/cc/service.log.',
    ],
    [
      { kind: 'start_timeout', logFile: null },
      'Outra janela subiu o serviço, e ele não respondeu.',
    ],
    [
      { kind: 'no_node', wanted: '24.18.0' },
      'O serviço precisa do Node 24.18.0. Instale com: nvm install 24.18.0',
    ],
    [
      { kind: 'workspace_failed', message: 'the service answered 500' },
      'O serviço respondeu, mas não entregou o estado: the service answered 500',
    ],
    [{ kind: 'unexpected', message: 'boom' }, 'Falha inesperada: boom'],
  ];

  it.each(cases)('explains %j', (problem, text) => {
    expect(problemText(problem, FOLDER)).toBe(text);
  });
});

describe('the report of "mostrar o serviço"', () => {
  it('says where the service is and its state when connected', () => {
    expect(serviceReport(CONNECTED, CLOCK)).toEqual([
      'Pasta de dados: /data/cc',
      'Endereço: http://127.0.0.1:4341',
      'Processo: 321, no ar desde 27/11/2026, 14:00:00',
      'Protocolo: 2. Último evento: 9.',
      'Estado: conectado.',
    ]);
  });

  it('never prints the token', () => {
    const lines = serviceReport(CONNECTED, CLOCK).join('\n');
    expect(lines).not.toContain('secret-token');
  });

  it('says when the connection dropped and when it tries again', () => {
    const dropped = serviceReport(
      {
        kind: 'reconnecting',
        service: SERVICE,
        message: 'closed with 1006',
        retryAt: RETRY_AT,
      },
      CLOCK,
    );
    expect(dropped.slice(3)).toEqual([
      'Protocolo: 2. Último evento: 9.',
      'Estado: Sem conexão com o serviço. closed with 1006. Nova tentativa às 15:00.',
    ]);
  });

  it('says what it is doing before it connects', () => {
    expect(serviceReport({ kind: 'searching', folder: FOLDER }, CLOCK)).toEqual([
      'Pasta de dados: /data/cc',
      'Estado: Procurando o serviço…',
    ]);
    expect(
      serviceReport({ kind: 'starting', folder: FOLDER, logFile: '/data/cc/service.log' }, CLOCK),
    ).toEqual([
      'Pasta de dados: /data/cc',
      'Estado: Subindo o serviço…',
      'Registro do serviço: /data/cc/service.log',
    ]);
    expect(serviceReport({ kind: 'starting', folder: FOLDER, logFile: null }, CLOCK)).toEqual([
      'Pasta de dados: /data/cc',
      'Estado: Subindo o serviço…',
      'Outra janela está subindo o serviço.',
    ]);
    expect(
      serviceReport(
        { kind: 'unreachable', folder: FOLDER, problem: { kind: 'no_token' }, retryAt: RETRY_AT },
        CLOCK,
      ),
    ).toEqual([
      'Pasta de dados: /data/cc',
      'Estado: serviço fora do ar. Nova tentativa às 15:00.',
      'Falta o arquivo /data/cc/token.',
    ]);
  });
});

describe('the whole screen', () => {
  it('shows the trees and the count when connected', () => {
    const workspace = workspaceWith({
      terminals: [terminal({ waiting: waitingFor(), state: 'waiting' })],
      pendings: [pending()],
    });
    const screen = screenFor({ connection: CONNECTED, workspace });
    expect(screen.statusBar.text).toBe('$(bell-dot) Crowd Control: 2');
    expect(screen.alertsEnabled).toBe(true);
    expect(screen.usageBar?.text).toBe('$(dashboard) Sem leitura ainda');
    expect(screen.needsYou.message).toBeUndefined();
    expect(screen.needsYou.nodes).toHaveLength(1);
    expect(screen.sessions.message).toBeUndefined();
    expect(screen.sessions.nodes).toHaveLength(1);
  });

  it('marks the session the assistant is attached to with the configured name', () => {
    const base = workspaceWith({
      terminals: [terminal({ id: 'session-7', title: null, state: 'idle' })],
    });
    const workspace = {
      ...base,
      settings: { ...base.settings, assistant: { ...DEFAULT_ASSISTANT_SETTINGS, name: 'Nina' } },
      assistant: {
        captions: [],
        persona: null,
        items: [],
        projectVoice: null,
        audioDevices: null,
        front: null,
        windows: {},
        status: {
          ...STARTING_ASSISTANT_STATUS,
          projectConversation: {
            folder: '/work/loja',
            sessionId: 'session-7',
            terminalId: null,
            origin: 'running' as const,
            title: null,
            canType: true,
          },
        },
      },
    };
    const screen = screenFor({ connection: CONNECTED, workspace });
    expect(screen.sessions.nodes[0]?.children[0]).toMatchObject({
      label: 'Nina · Sessão sem título',
      description: 'Pronta · 12:05',
    });
  });

  it('each window marks the session attached to the face of its front folder (its focused terminal, else its own folder), and the front one without a folder', () => {
    const attachedTo = (folder: string, sessionId: string) => ({
      ...STARTING_ASSISTANT_STATUS,
      projectConversation: {
        folder,
        sessionId,
        terminalId: null,
        origin: 'running' as const,
        title: null,
        canType: true,
      },
    });
    const base = workspaceWith({
      terminals: [
        terminal({ id: 'session-shop', title: 'Loja', directory: '/work/loja', state: 'idle' }),
        terminal({ id: 'session-blog', title: 'Blog', directory: '/work/blog', state: 'idle' }),
      ],
    });
    const workspace = {
      ...base,
      settings: { ...base.settings, assistant: { ...DEFAULT_ASSISTANT_SETTINGS, name: 'Nina' } },
      assistant: {
        captions: [],
        persona: null,
        items: [],
        projectVoice: null,
        audioDevices: null,
        front: '/work/blog',
        windows: {
          '/work/loja': {
            status: attachedTo('/work/loja', 'session-shop'),
            captions: [],
            projectVoice: null,
          },
          '/work/blog': {
            status: attachedTo('/work/blog', 'session-blog'),
            captions: [],
            projectVoice: null,
          },
        },
        status: attachedTo('/work/blog', 'session-blog'),
      },
    };
    const marked = (folders: string[], faceFolder: string | null = null) =>
      screenFor({ connection: CONNECTED, workspace }, folders, faceFolder)
        .sessions.nodes.flatMap((node) => node.children)
        .map((node) => node.label)
        .filter((label) => label.startsWith('Nina · '));
    expect(marked(['/work/loja'])).toEqual(['Nina · Loja']);
    expect(marked([])).toEqual(['Nina · Blog']);
    expect(marked(['/work/loja'], '/work/blog')).toEqual(['Nina · Blog']);
  });

  it('says the views are empty when connected and nothing is there', () => {
    const screen = screenFor({ connection: CONNECTED, workspace: workspaceWith({}) });
    expect(screen.needsYou.message).toBe('Nada espera por você.');
    expect(screen.sessions.message).toBe('Nenhuma sessão aberta no terminal.');
  });

  it('keeps the last state it read, under a message, while disconnected', () => {
    const workspace = workspaceWith({ terminals: [terminal()] });
    const reconnecting = screenFor({
      connection: { kind: 'reconnecting', service: SERVICE, message: 'x', retryAt: RETRY_AT },
      workspace,
    });
    expect(reconnecting.sessions.nodes).toHaveLength(1);
    expect(reconnecting.sessions.message).toBe('Sem conexão com o serviço.');
    const searching = screenFor({
      connection: { kind: 'searching', folder: FOLDER },
      workspace: null,
    });
    expect(searching.needsYou).toEqual({ nodes: [], message: 'Procurando o serviço…' });
    expect(searching.statusBar.text).toBe('$(loading~spin) Crowd Control');
    const starting = screenFor({
      connection: { kind: 'starting', folder: FOLDER, logFile: 'x' },
      workspace: null,
    });
    expect(starting.sessions.message).toBe('Subindo o serviço…');
    const unreachable = screenFor({
      connection: {
        kind: 'unreachable',
        folder: FOLDER,
        problem: { kind: 'no_record' },
        retryAt: RETRY_AT,
      },
      workspace: null,
    });
    expect(unreachable.needsYou.message).toBe('Sem conexão com o serviço.');
  });
});

describe('a feature turned off', () => {
  const loopsRead = [
    {
      project: {
        id: 'p-shop',
        name: 'Loja',
        path: '/work/loja',
        createdAt: '2026-11-01T00:00:00.000Z',
      },
      loops: [
        {
          scope: 'epic-9',
          title: 'epic-9 — Supplier form',
          status: 'RUNNING',
          mode: 'performance',
          lastTick: '2026-11-27T14:00:00.000Z',
          reportUrl: null,
          updatedAt: '2026-11-27T14:30:00.000Z',
          counts: { done: 1, open: 2, inProgress: 1, blocked: 0, dropped: 0 },
        },
      ],
      questions: {},
    },
  ];

  function screenWith(features: Record<string, boolean>) {
    const base = workspaceWith({
      terminals: [terminal({ waiting: waitingFor(), state: 'waiting' })],
      pendings: [pending()],
    });
    const workspace = { ...base, settings: { ...base.settings, features } };
    return screenOf({
      snapshot: { connection: CONNECTED, workspace },
      clock: CLOCK,
      log: silentLog,
      folders: [],
      loops: loopsRead,
    });
  }

  it('leaves nothing in its view, while the others keep showing', () => {
    const everyOn = screenWith({});
    expect(everyOn.loops.nodes).not.toHaveLength(0);
    const screen = screenWith({ sessions: false, loops: false });
    expect(screen.sessions.nodes).toEqual([]);
    expect(screen.loops.nodes).toEqual([]);
    expect(screen.needsYou.nodes).toHaveLength(1);
  });

  it('needs-you off counts nothing waiting in the status bar', () => {
    const screen = screenWith({ needsYou: false });
    expect(screen.needsYou.nodes).toEqual([]);
    expect(screen.statusBar.text).toBe('$(pass) Crowd Control');
    expect(screen.sessions.nodes).toHaveLength(1);
  });
});

describe('accessible names', () => {
  it('end every part as a sentence, without doubling the punctuation', () => {
    expect(sentences(['Pergunta: Sim?', 'Loja', '  ', 'Pronta.', 'Opções:'])).toBe(
      'Pergunta: Sim? Loja. Pronta. Opções:',
    );
  });
});

describe('the Loops view message', () => {
  it('says it is reading until the loops arrive, then lists them or says there are none', () => {
    const snapshot = { connection: CONNECTED, workspace: workspaceWith({}) };
    expect(screenOf({ snapshot, clock: CLOCK, log: silentLog, folders: [] }).loops).toEqual({
      nodes: [],
      message: 'Lendo os loops…',
    });
    expect(
      screenOf({ snapshot, clock: CLOCK, log: silentLog, folders: [], loops: [] }).loops,
    ).toEqual({
      nodes: [],
      message: 'Nenhum loop nos projetos.',
    });
    const searching = {
      connection: { kind: 'searching' as const, folder: FOLDER },
      workspace: null,
    };
    expect(
      screenOf({ snapshot: searching, clock: CLOCK, log: silentLog, folders: [] }).loops.message,
    ).toBe('Procurando o serviço…');
  });

  it('counts a project that needs setup in the status bar', () => {
    const snapshot = { connection: CONNECTED, workspace: workspaceWith({}) };
    expect(
      screenOf({ snapshot, clock: CLOCK, log: silentLog, folders: [], setupNeeds: { 'p-shop': 1 } })
        .statusBar.accessibleLabel,
    ).toBe('Crowd Control: 1 coisa espera por você.');
  });
});
