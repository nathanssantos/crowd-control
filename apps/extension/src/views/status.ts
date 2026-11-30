import { SERVICE_FILE, TOKEN_FILE } from '@crowd-control/protocol';
import { attachedSessionOf, workspaceOfWindow } from '../assistant/assistant.ts';
import { featureOn } from '../features/feature-switches.ts';
import { originOf } from '../service/service-client.ts';
import type { ConnectionState, Problem, Snapshot } from '../service/supervisor.ts';
import { TEXTS } from './labels.ts';
import { loopsNodes, type ProjectLoops } from './loops.ts';
import { needsYouNodes, type SetupNeeds, waitingCount } from './needs-you.ts';
import { sessionsNodes } from './sessions.ts';
import { type Clock, clockTime, fullTime, type ViewNode } from './view-node.ts';
import type { Warner } from './labels.ts';
import { projectOfFolders, type UsageBarView, usageBarOf } from './usage.ts';

export interface StatusBarView {
  text: string;
  tooltip: string;
  accessibleLabel: string;
  alarming: boolean;
}

export interface TreeView {
  nodes: ViewNode[];
  message: string | undefined;
}

export interface Screen {
  statusBar: StatusBarView;
  usageBar: UsageBarView | null;
  alertsEnabled: boolean;
  needsYou: TreeView;
  sessions: TreeView;
  loops: TreeView;
}

export interface ScreenInput {
  snapshot: Snapshot;
  clock: Clock;
  log: Warner;
  folders: readonly string[];
  faceFolder?: string | null;
  setupNeeds?: SetupNeeds;
  loops?: readonly ProjectLoops[] | null;
}

interface FeatureTrees {
  needsYou: ViewNode[];
  waiting: number;
  sessions: ViewNode[];
  loopNodes: ViewNode[];
}

function treesOf(
  workspace: Snapshot['workspace'],
  {
    clock,
    log,
    setupNeeds,
    loops,
    faceFolder,
  }: Pick<ScreenInput, 'clock' | 'log'> & {
    setupNeeds: SetupNeeds;
    loops: readonly ProjectLoops[] | null;
    faceFolder: string | null;
  },
): FeatureTrees {
  const needsYouOn = workspace !== null && featureOn(workspace, 'needsYou');
  const sessionsOn = workspace !== null && featureOn(workspace, 'sessions');
  const loopsOn = loops !== null && featureOn(workspace, 'loops');
  return {
    needsYou: needsYouOn ? needsYouNodes(workspace, { log, setupNeeds }) : [],
    waiting: needsYouOn ? waitingCount(workspace, setupNeeds) : 0,
    sessions: sessionsOn
      ? sessionsNodes(workspace, {
          clock,
          log,
          attachedTo: attachedSessionOf(workspaceOfWindow(workspace, faceFolder) ?? workspace),
        })
      : [],
    loopNodes: loopsOn ? loopsNodes(loops, { now: clock.now, log }) : [],
  };
}

export function screenOf({
  snapshot,
  clock,
  log,
  folders,
  faceFolder = null,
  setupNeeds = {},
  loops = null,
}: ScreenInput): Screen {
  const { workspace, connection } = snapshot;
  const { needsYou, waiting, sessions, loopNodes } = treesOf(workspace, {
    clock,
    log,
    setupNeeds,
    loops,
    faceFolder: faceFolder ?? folders[0] ?? null,
  });
  const alertsEnabled = workspace?.settings.alertsEnabled ?? true;
  return {
    statusBar: statusBarOf({
      connection,
      waiting,
      alertsEnabled,
      clock,
    }),
    usageBar: usageBarOf(workspace, {
      clock,
      projectId: workspace ? projectOfFolders(workspace.projects, folders) : null,
    }),
    alertsEnabled,
    needsYou: {
      nodes: needsYou,
      message: messageOf(connection, { nodes: needsYou, whenEmpty: TEXTS.nothingWaits }),
    },
    sessions: {
      nodes: sessions,
      message: messageOf(connection, { nodes: sessions, whenEmpty: TEXTS.noSessions }),
    },
    loops: {
      nodes: loopNodes,
      message:
        connection.kind === 'connected' && loops === null
          ? TEXTS.readingLoops
          : messageOf(connection, { nodes: loopNodes, whenEmpty: TEXTS.noLoops }),
    },
  };
}

function messageOf(
  connection: ConnectionState,
  list: { nodes: ViewNode[]; whenEmpty: string },
): string | undefined {
  const { nodes, whenEmpty } = list;
  switch (connection.kind) {
    case 'searching':
      return TEXTS.searching;
    case 'starting':
      return TEXTS.starting;
    case 'reconnecting':
    case 'unreachable':
      return TEXTS.disconnected;
    case 'connected':
      return nodes.length === 0 ? whenEmpty : undefined;
  }
}

export interface StatusBarInput {
  connection: ConnectionState;
  waiting: number;
  alertsEnabled: boolean;
  clock: Clock;
}

function quietStatus(icon: string, sentence: string): StatusBarView {
  const name = TEXTS.product;
  return {
    text: `${icon} ${name}`,
    tooltip: sentence,
    accessibleLabel: `${name}: ${sentence}`,
    alarming: false,
  };
}

function connectedStatus(waiting: number, alertsEnabled: boolean): StatusBarView {
  const name = TEXTS.product;
  const silenced = alertsEnabled ? '' : ` ${TEXTS.alertsOff}`;
  if (waiting === 0) {
    return quietStatus(
      alertsEnabled ? '$(pass)' : '$(bell-slash)',
      `${TEXTS.nothingWaits}${silenced}`,
    );
  }
  const sentence = `${TEXTS.waitingCount(waiting)}.${silenced}`;
  return {
    text: `${alertsEnabled ? '$(bell-dot)' : '$(bell-slash)'} ${name}: ${String(waiting)}`,
    tooltip: sentence,
    accessibleLabel: `${name}: ${sentence}`,
    alarming: false,
  };
}

export function statusBarOf({
  connection,
  waiting,
  alertsEnabled,
  clock,
}: StatusBarInput): StatusBarView {
  const name = TEXTS.product;
  switch (connection.kind) {
    case 'searching':
      return quietStatus('$(loading~spin)', TEXTS.searching);
    case 'starting':
      return quietStatus('$(loading~spin)', TEXTS.starting);
    case 'connected':
      return connectedStatus(waiting, alertsEnabled);
    case 'reconnecting': {
      const sentence = `${TEXTS.disconnected} Nova tentativa às ${clockTime(connection.retryAt.toISOString(), clock)}.`;
      return { ...quietStatus('$(debug-disconnect)', sentence), alarming: true };
    }
    case 'unreachable': {
      const sentence = `Serviço fora do ar. Nova tentativa às ${clockTime(connection.retryAt.toISOString(), clock)}.`;
      return {
        text: `$(error) ${name}`,
        tooltip: `${sentence}\n${problemText(connection.problem, connection.folder)}`,
        accessibleLabel: `${name}: ${sentence}`,
        alarming: true,
      };
    }
  }
}

function startTimeoutText(logFile: string | null): string {
  return logFile === null
    ? 'Outra janela subiu o serviço, e ele não respondeu.'
    : `O serviço não respondeu depois de subir. O registro está em ${logFile}.`;
}

export function problemText(problem: Problem, folder: string): string {
  switch (problem.kind) {
    case 'no_record':
      return `Nenhum serviço anunciado em ${folder}/${SERVICE_FILE}.`;
    case 'process_gone':
      return `O processo ${String(problem.pid)} anunciado em ${SERVICE_FILE} não existe mais.`;
    case 'no_token':
      return `Falta o arquivo ${folder}/${TOKEN_FILE}.`;
    case 'not_answering':
      return `O serviço não respondeu em ${originOf(problem.port)}: ${problem.message}`;
    case 'refused':
      return `O serviço em ${originOf(problem.port)} recusou o token desta pasta (${String(problem.status)}).`;
    case 'not_the_service':
      return `O endereço ${originOf(problem.port)} responde, mas não é o serviço do Crowd Control.`;
    case 'incompatible':
      return `O serviço em ${originOf(problem.port)} fala o protocolo ${String(problem.protocolVersion)}, que esta extensão não lê.`;
    case 'no_command':
      return 'Não sei como subir o serviço. Ajuste crowdControl.serviceCommand.';
    case 'start_failed':
      return `Não consegui subir o serviço: ${problem.message}`;
    case 'no_node':
      return `O serviço precisa do Node ${problem.wanted}. Instale com: nvm install ${problem.wanted}`;
    case 'start_timeout':
      return startTimeoutText(problem.logFile);
    case 'workspace_failed':
      return `O serviço respondeu, mas não entregou o estado: ${problem.message}`;
    case 'unexpected':
      return `Falha inesperada: ${problem.message}`;
  }
}

export function serviceReport(connection: ConnectionState, clock: Clock): string[] {
  switch (connection.kind) {
    case 'searching':
      return [`Pasta de dados: ${connection.folder}`, `Estado: ${TEXTS.searching}`];
    case 'starting':
      return [
        `Pasta de dados: ${connection.folder}`,
        `Estado: ${TEXTS.starting}`,
        connection.logFile === null
          ? 'Outra janela está subindo o serviço.'
          : `Registro do serviço: ${connection.logFile}`,
      ];
    case 'connected':
    case 'reconnecting': {
      const { service } = connection;
      const state =
        connection.kind === 'connected'
          ? 'conectado.'
          : `${TEXTS.disconnected} ${connection.message}. Nova tentativa às ${clockTime(connection.retryAt.toISOString(), clock)}.`;
      return [
        `Pasta de dados: ${service.folder}`,
        `Endereço: ${originOf(service.address.port)}`,
        `Processo: ${String(service.record.pid)}, no ar desde ${fullTime(service.record.startedAt, clock)}`,
        `Protocolo: ${String(service.info.protocolVersion)}. Último evento: ${String(service.info.lastEventId)}.`,
        `Estado: ${state}`,
      ];
    }
    case 'unreachable':
      return [
        `Pasta de dados: ${connection.folder}`,
        `Estado: serviço fora do ar. Nova tentativa às ${clockTime(connection.retryAt.toISOString(), clock)}.`,
        problemText(connection.problem, connection.folder),
      ];
  }
}
