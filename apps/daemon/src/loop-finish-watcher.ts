import { loopStatus } from '@crowd-control/core';
import type { EventEnvelope, FinishedLoop } from '@crowd-control/protocol';
import type { LoopReader } from './loops.ts';

const LEDGER_SCRIPT = 'ledger.py';
const LEDGERS_FOLDER = '.claude/loops/';
const JUST_CHANGED_MS = 1000 * 60 * 10; // 10 min

export interface RecordedFinish {
  sessionId: string;
  reportUrl: string | null;
}

export interface LoopFinishWatcherOptions {
  loops: Pick<LoopReader, 'list' | 'read'>;
  now: () => Date;
  projectOfSession: (sessionId: string) => { id: string; path: string } | null;
  recorded: (projectId: string, scope: string, endedAt: string | null) => RecordedFinish | null;
  record: (sessionId: string, loop: FinishedLoop) => void;
}

export interface LoopFinishWatcher {
  observe: (event: EventEnvelope) => void;
  settled: () => Promise<void>;
}

function mentionsLedgers(input: Record<string, unknown>): boolean {
  const text = JSON.stringify(input);
  return text.includes(LEDGER_SCRIPT) || text.includes(LEDGERS_FOLDER);
}

export function createLoopFinishWatcher(options: LoopFinishWatcherOptions): LoopFinishWatcher {
  const { loops, now, projectOfSession, recorded, record } = options;
  const touching = new Set<string>();
  let work: Promise<void> = Promise.resolve();

  async function check(sessionId: string): Promise<void> {
    const project = projectOfSession(sessionId);
    if (!project) return;
    const listing = await loops.list(project.path);
    for (const loop of listing.loops) {
      const changedMsAgo = now().getTime() - Date.parse(loop.updatedAt);
      if (loopStatus(loop, now()).kind !== 'done' || !(changedMsAgo < JUST_CHANGED_MS)) continue;
      const ledger = await loops.read(project.path, loop.scope);
      const earlier = recorded(project.id, loop.scope, ledger.endedAt);
      const nothingNew =
        earlier !== null && (earlier.reportUrl !== null || loop.reportUrl === null);
      if (nothingNew) continue;
      record(earlier?.sessionId ?? sessionId, {
        projectId: project.id,
        scope: loop.scope,
        title: loop.title,
        reportUrl: loop.reportUrl,
        counts: loop.counts,
        startedAt: ledger.startedAt,
        endedAt: ledger.endedAt,
      });
    }
  }

  return {
    observe(event) {
      if (event.type === 'tool.started' && mentionsLedgers(event.payload.input)) {
        touching.add(event.payload.toolUseId);
        return;
      }
      if (event.type === 'tool.finished' && touching.delete(event.payload.toolUseId)) {
        const { sessionId } = event.payload;
        work = work.then(() => check(sessionId)).catch(() => undefined);
      }
    },
    settled: () => work,
  };
}
