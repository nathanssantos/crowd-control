import {
  everyAccountAtLimit,
  pendingKey,
  pendingsInOrder,
  type WorkspaceState,
} from '@crowd-control/core';
import type { AssistantState } from '@crowd-control/protocol';
import { oneLine } from '../observation/masked-text.ts';
import { WAIT_BEFORE_CALLING_MS } from '../observation/terminal-watch.ts';

export interface NoticeFact {
  key: string;
  text: string;
  dueInMs: number;
}

export interface NoticeRound {
  notices: NoticeFact[];
  book: NoticeBook;
  checkAgainInMs: number | null;
}

export interface NoticeBook {
  baseline: ReadonlySet<string> | null;
  announced: ReadonlySet<string>;
}

export const EMPTY_NOTICE_BOOK: NoticeBook = { baseline: null, announced: new Set() };

const DUE_NOW = 0;
const QUOTED_WAIT_LENGTH = 160;
const QUIET_STATES: ReadonlySet<AssistantState> = new Set(['idle', 'waiting']);
const WAIT_WORDS = {
  question: 'uma pergunta',
  permission: 'um pedido de permissão',
  other: 'um aviso',
};

function data(text: string): string {
  return JSON.stringify(text);
}

function quotedWait(text: string): string {
  const quoted = oneLine(text, QUOTED_WAIT_LENGTH);
  return quoted.length === 0 ? '' : `: ${data(quoted)}`;
}

function folderName(directory: string): string {
  return (
    directory
      .split('/')
      .filter((part) => part.length > 0)
      .at(-1) ?? directory
  );
}

export function noticeFacts(state: WorkspaceState, now: Date): NoticeFact[] {
  const projectName = (projectId: string | null) =>
    projectId === null ? null : (state.projects[projectId]?.name ?? null);
  const waiting = Object.values(state.terminals).flatMap((session) => {
    if (session.waiting === null) return [];
    const project = projectName(session.projectId);
    const where = project === null ? '' : ` do projeto ${data(project)}`;
    return [
      {
        key: `waiting:${session.id}:${session.waiting.since}`,
        text: `A sessão ${data(session.title ?? folderName(session.directory))}${where} começou a esperar você, com ${WAIT_WORDS[session.waiting.kind]}${quotedWait(session.waiting.text)}.`,
        dueInMs: Math.max(
          DUE_NOW,
          Date.parse(session.waiting.since) + WAIT_BEFORE_CALLING_MS - now.getTime(),
        ),
      },
    ];
  });
  const paused = pendingsInOrder(state)
    .filter((pending) => pending.kind === 'loop_paused')
    .map((pending) => ({
      key: `loop_paused:${pendingKey(pending)}:${pending.reference}`,
      text: `O loop ${data(pending.title)} do projeto ${data(projectName(pending.projectId) ?? pending.projectId)} pausou com uma pergunta para você.`,
      dueInMs: DUE_NOW,
    }));
  const limit = everyAccountAtLimit(state, now);
  const limits =
    limit === null
      ? []
      : [
          {
            key: `every_account_at_limit:${limit.firstBackAt ?? 'unknown'}`,
            text:
              limit.firstBackAt === null
                ? 'Todas as contas chegaram ao limite.'
                : `Todas as contas chegaram ao limite. A primeira volta em ${limit.firstBackAt}.`,
            dueInMs: DUE_NOW,
          },
        ];
  return [...waiting, ...paused, ...limits];
}

export function nextNotices(book: NoticeBook, facts: readonly NoticeFact[]): NoticeRound {
  if (book.baseline === null) {
    return {
      notices: [],
      book: { baseline: new Set(facts.map((fact) => fact.key)), announced: book.announced },
      checkAgainInMs: null,
    };
  }
  const baseline = book.baseline;
  const fresh = facts.filter((fact) => !baseline.has(fact.key) && !book.announced.has(fact.key));
  const notices = fresh.filter((fact) => fact.dueInMs === DUE_NOW);
  const notYetDue = fresh.filter((fact) => fact.dueInMs > DUE_NOW).map((fact) => fact.dueInMs);
  return {
    notices,
    book: { baseline, announced: new Set([...book.announced, ...notices.map((fact) => fact.key)]) },
    checkAgainInMs: notYetDue.length === 0 ? null : Math.min(...notYetDue),
  };
}

export function mayInterrupt(state: AssistantState, inTurn: boolean): boolean {
  return QUIET_STATES.has(state) && !inTurn;
}
