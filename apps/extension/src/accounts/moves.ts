import {
  type AccountMove,
  type EveryAccountAtLimit,
  everyAccountAtLimit,
  type WorkspaceState,
} from '@crowd-control/core';
import type { Account, AccountLeaveReason, TerminalSession } from '@crowd-control/protocol';
import { ownerOfProcesses, type WindowRecord, windowToAlert } from '../alerts/election.ts';
import { TEXTS } from '../views/labels.ts';
import { placeOfSession } from '../views/places.ts';
import { accountName } from '../views/usage.ts';
import { type Clock, clockTime } from '../views/view-node.ts';
import { quotedForShell } from './shell.ts';
import { withoutInheritedSession } from '../terminals/inherited-session.ts';
import { CONFIG_FOLDER_VARIABLE } from './terminal-account.ts';

const VSCODE_TERM_PROGRAM = 'vscode';
const AT_THE_LIMIT: ReadonlySet<AccountLeaveReason> = new Set([
  'limit_reached',
  'weekly_limit',
  'usage_credits',
]);

export type MoveAction = 'reopen' | 'wait' | 'notify_outside' | 'another_window';

export function moveAction(options: {
  session: Pick<TerminalSession, 'directory' | 'termProgram'>;
  move: Pick<AccountMove, 'when'>;
  records: readonly WindowRecord[];
  windowId: string;
  processChain: readonly number[];
}): MoveAction {
  const { session, move, records, windowId, processChain } = options;
  const elected = () => windowToAlert(records, session.directory) === windowId;
  const outsideTheEditor = (session.termProgram ?? VSCODE_TERM_PROGRAM) !== VSCODE_TERM_PROGRAM;
  if (outsideTheEditor) return elected() ? 'notify_outside' : 'another_window';
  const owner = ownerOfProcesses(records, processChain);
  if (owner === null) return elected() ? 'notify_outside' : 'another_window';
  if (owner !== windowId) return 'another_window';
  return move.when === 'now' ? 'reopen' : 'wait';
}

export function moveKey(
  session: Pick<TerminalSession, 'id' | 'startedAt' | 'accountChange'>,
  move: Pick<AccountMove, 'fromAccountId' | 'toAccountId'>,
): string {
  const since = session.accountChange?.at ?? session.startedAt;
  return `move|${session.id}|${move.fromAccountId}>${move.toAccountId}|${since}`;
}

export function reopenCommand(
  sessionId: string,
  account: Pick<Account, 'configDirectory'>,
): string {
  const resume = `claude --resume ${quotedForShell(sessionId)}`;
  return account.configDirectory === null
    ? `env -u ${CONFIG_FOLDER_VARIABLE} ${resume}`
    : `${CONFIG_FOLDER_VARIABLE}=${quotedForShell(account.configDirectory)} ${resume}`;
}

export function editorReopenCommand(
  sessionId: string,
  account: Pick<Account, 'configDirectory'>,
): string {
  return withoutInheritedSession(reopenCommand(sessionId, account));
}

export const CONTINUE_AFTER_THE_LIMIT =
  'A conta anterior chegou ao limite. Continue de onde parou.';
const BACKGROUND_STOPPED =
  'O que rodava em segundo plano parou junto com o processo: religue o que ainda faz falta.';

export function continuationOf(
  session: Pick<TerminalSession, 'state' | 'agents'>,
  move: Pick<AccountMove, 'reason'>,
): string | null {
  if (session.state !== 'failed' || !AT_THE_LIMIT.has(move.reason)) return null;
  return session.agents.length > 0
    ? `${CONTINUE_AFTER_THE_LIMIT} ${BACKGROUND_STOPPED}`
    : CONTINUE_AFTER_THE_LIMIT;
}

export interface OutsideNotice {
  text: string;
  command: string;
}

export function outsideNotice(options: {
  session: TerminalSession;
  target: Account;
  workspace: Pick<WorkspaceState, 'projects'>;
}): OutsideNotice {
  const { session, target, workspace } = options;
  const place = placeOfSession(session, workspace);
  const title = session.title ?? TEXTS.untitledSession;
  return {
    text: `${place.name}: ${title} precisa passar para a conta ${accountName(target)}. Ela roda fora do VS Code: reabra com o comando.`,
    command: reopenCommand(session.id, target),
  };
}

export const COPY_COMMAND = 'Copiar comando';

type LimitState = Pick<
  WorkspaceState,
  'accounts' | 'accountOrder' | 'limits' | 'settings' | 'terminals'
>;

export function limitStarted(options: {
  before: LimitState | null;
  after: LimitState | null;
  now: Date;
}): EveryAccountAtLimit | null {
  const { before, after, now } = options;
  if (before === null || after === null) return null;
  if (everyAccountAtLimit(before, now) !== null) return null;
  return everyAccountAtLimit(after, now);
}

export function limitKey(every: EveryAccountAtLimit): string {
  return `limit|${every.firstBackAt ?? 'unknown'}`;
}

export function limitNotice(every: EveryAccountAtLimit, clock: Clock): string {
  return every.firstBackAt === null
    ? 'Todas as contas estão no limite.'
    : `Todas as contas estão no limite. A primeira volta às ${clockTime(every.firstBackAt, clock)}.`;
}
