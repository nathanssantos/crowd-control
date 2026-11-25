import {
  type Connection,
  type MachineCheck,
  type SetupDetails,
  type TerminalOpening,
  type TerminalPurpose,
  type WorkspaceSettings,
} from '@crowd-control/protocol';
import type { ApiClient } from '../api/client.ts';
import { ApiError } from '../api/errors.ts';
import { LOJA_PROJECT_ID } from './demoScript.ts';

const NOT_FOUND = 404;
const DEMO_SETUP_STEPS = 4;
const DEMO_DESIGN_KEY = 'DESIGN_API_KEY';
const DEMO_PYTHONS = [
  { path: '/usr/bin/python3', version: '3.9.6', supported: true },
  { path: '/opt/homebrew/bin/python3', version: '3.14.1', supported: true },
];

export interface DemoSetupContext {
  sleep: (steps: number) => Promise<void>;
  latency: () => Promise<void>;
  nextId: (prefix: string) => string;
  saveSettings: (patch: Partial<WorkspaceSettings>) => WorkspaceSettings;
  settings: () => WorkspaceSettings;
  loginCommandOf: (accountId: string) => string;
}

type DemoSetup = Pick<
  ApiClient,
  | 'setupDetails'
  | 'saveSetupKey'
  | 'saveSetupIdentity'
  | 'decideSetupNote'
  | 'connections'
  | 'checkConnections'
  | 'checkMachine'
  | 'choosePython'
  | 'chooseProjectsFolder'
  | 'openTerminal'
  | 'terminalOpenings'
  | 'connectTerminal'
>;

function initialDetails(): SetupDetails {
  return {
    keys: {
      file: { path: '/home/dev/projetos/loja/.env.local', refusal: null },
      list: [
        {
          name: 'GITHUB_TOKEN',
          description:
            'Token do GitHub, para ler e abrir revisões (Settings → Developer settings).',
          present: true,
          hasDefault: false,
        },
        {
          name: 'BOARD_API_TOKEN',
          description: 'Token do board, para ler as tarefas e lançar horas.',
          present: false,
          hasDefault: false,
        },
        {
          name: DEMO_DESIGN_KEY,
          description: 'Token do arquivo de desenho.',
          present: false,
          hasDefault: false,
        },
        {
          name: 'DEV_PASSWORD_ADMIN',
          description: 'Senha da persona de administrador no ambiente local.',
          present: false,
          hasDefault: true,
        },
      ],
    },
    identity: {
      provider: 'github',
      login: null,
      emails: [],
      suggestedEmails: ['dev@empresa.example'],
      file: { path: '/home/dev/projetos/loja/.claude/projeto.local.json', refusal: null },
    },
    notes: [
      {
        file: '/home/dev/projetos/loja/CLAUDE.local.md',
        line: 12,
        kind: 'squash',
        text: '- Sempre fazer squash antes de mesclar.',
        teamRule: 'o merge é por commit de merge, nunca squash',
        editable: true,
      },
      {
        file: '/home/dev/.claude/CLAUDE.md',
        line: 40,
        kind: 'gate_per_change',
        text: '- Rodar os testes a cada mudança.',
        teamRule: 'o portão inteiro roda uma vez, no estado final',
        editable: false,
      },
    ],
  };
}

export function createDemoSetup(context: DemoSetupContext): DemoSetup {
  let details = initialDetails();
  let checkedAt: string | null = null;
  const openings: TerminalOpening[] = [];

  function refuseOtherProjects(projectId: string): void {
    if (projectId !== LOJA_PROJECT_ID) {
      throw new ApiError(NOT_FOUND, 'not_found', 'Este projeto não tem configuração.');
    }
  }

  function connections(): Connection[] {
    const designKey = details.keys.list.find((key) => key.name === DEMO_DESIGN_KEY);
    const base = { message: null, fix: null };
    return [
      { source: 'code', provider: 'github', state: 'ok', ...base },
      {
        source: 'tasks',
        provider: 'clickup',
        state: 'error',
        message: 'URLError: certificate verify failed',
        fix: { kind: 'certificate' },
      },
      { source: 'time_tracking', provider: null, state: 'not_configured', ...base },
      designKey?.present
        ? { source: 'design', provider: 'figma', state: 'ok', ...base }
        : {
            source: 'design',
            provider: 'figma',
            state: 'error',
            message: 'sem credencial para o provedor de design',
            fix: { kind: 'missing_key', key: DEMO_DESIGN_KEY },
          },
    ];
  }

  function commandOf(purpose: TerminalPurpose): string {
    return purpose.kind === 'account_login'
      ? context.loginCommandOf(purpose.accountId)
      : 'gh auth login';
  }

  function machine(): MachineCheck {
    const settings = context.settings();
    const inUse = settings.skillsPython ?? '/opt/homebrew/bin/python3';
    const folder = settings.projectsFolder;
    return {
      checkedAt: new Date().toISOString(),
      claudeCode: { path: '/home/dev/.local/bin/claude', version: '2.1.332' },
      python: {
        inUse,
        found: DEMO_PYTHONS.find((candidate) => candidate.path === inUse) ?? null,
        candidates: DEMO_PYTHONS,
      },
      projectsFolder: { path: folder ?? '/home/dev/projetos', chosen: folder !== undefined },
      adaptedProjects: [
        { name: 'loja', path: '/home/dev/projetos/loja' },
        { name: 'estoque', path: '/home/dev/projetos/estoque' },
      ],
    };
  }

  return {
    setupDetails: async (projectId) => {
      await context.latency();
      return projectId === LOJA_PROJECT_ID
        ? { available: true, details }
        : { available: false, details: null };
    },
    saveSetupKey: async (projectId, name) => {
      refuseOtherProjects(projectId);
      await context.sleep(1);
      const list = details.keys.list.map((key) =>
        key.name === name ? { ...key, present: true } : key,
      );
      details = { ...details, keys: { ...details.keys, list } };
    },
    saveSetupIdentity: async (projectId, { login, emails }) => {
      refuseOtherProjects(projectId);
      await context.sleep(1);
      details = {
        ...details,
        identity: { ...details.identity, login, emails, suggestedEmails: [] },
      };
    },
    decideSetupNote: async (projectId, { line }) => {
      refuseOtherProjects(projectId);
      await context.latency();
      details = { ...details, notes: details.notes.filter((note) => note.line !== line) };
    },
    connections: async (projectId) => {
      await context.latency();
      if (projectId !== LOJA_PROJECT_ID) {
        return { available: false, checkedAt: null, connections: [] };
      }
      return {
        available: true,
        checkedAt,
        connections: checkedAt === null ? [] : connections(),
      };
    },
    checkConnections: async (projectId) => {
      refuseOtherProjects(projectId);
      await context.sleep(DEMO_SETUP_STEPS);
      checkedAt = new Date().toISOString();
      return { available: true, checkedAt, connections: connections() };
    },
    checkMachine: async () => {
      await context.sleep(DEMO_SETUP_STEPS);
      return machine();
    },
    choosePython: async (path) => {
      await context.latency();
      return context.saveSettings({ skillsPython: path });
    },
    chooseProjectsFolder: async (path) => {
      await context.latency();
      return context.saveSettings({ projectsFolder: path });
    },
    openTerminal: async (purpose) => {
      await context.latency();
      const terminalId = context.nextId('terminal');
      const command = commandOf(purpose);
      const directory = '/home/dev/projetos/loja';
      openings.unshift({
        terminalId,
        purpose,
        command,
        directory,
        openedAt: new Date().toISOString(),
        end: null,
        exitCode: null,
        endedAt: null,
      });
      return { terminalId, command, directory };
    },
    terminalOpenings: async () => {
      await context.latency();
      return openings;
    },
    connectTerminal: (terminalId, _size, handlers) => {
      const opening = openings.find((candidate) => candidate.terminalId === terminalId);
      let typed = '';
      const say = (data: string) => {
        handlers.onMessage({ type: 'output', data });
      };
      const end = (exitCode: number | null) => {
        if (opening?.end !== null) return;
        opening.end = exitCode === null ? 'panel_closed' : 'exited';
        opening.exitCode = exitCode;
        opening.endedAt = new Date().toISOString();
        if (exitCode !== null) handlers.onMessage({ type: 'exit', exitCode });
        handlers.onClose();
      };
      const greeting = setTimeout(() => {
        say(`\u001B[1m$ ${opening?.command ?? ''}\u001B[0m\r\n`);
        say('Esta é uma demonstração: nada roda de verdade.\r\n');
        say('\u001B[33m?\u001B[0m Cole o código e tecle Enter: ');
      }, 0);
      return {
        input: (data) => {
          if (!data.includes('\r')) {
            typed += data;
            say('*'.repeat(data.length));
            return;
          }
          say(`\r\n\u001B[32mCódigo com ${String(typed.length)} caracteres recebido.\u001B[0m\r\n`);
          end(0);
        },
        resize: () => undefined,
        close: () => {
          clearTimeout(greeting);
          end(null);
        },
      };
    },
  };
}
