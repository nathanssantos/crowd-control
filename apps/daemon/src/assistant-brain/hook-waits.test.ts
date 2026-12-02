import { describe, expect, it } from 'vitest';
import { createHookWaits } from './hook-waits.ts';

const AT = new Date('2026-12-02T20:00:00.000Z');

function waits(answer: 'allowed' | 'refused' | null) {
  const asked: unknown[] = [];
  const hookWaits = createHookWaits({
    now: () => AT,
    answerOf: (path, wait) => {
      asked.push({ path, wait });
      return answer;
    },
  });
  return { hookWaits, asked };
}

describe('the waits of a conversation the service opened, from its own hooks', () => {
  it('a permission, a question and a plan approval each wait as what they are', () => {
    const { hookWaits } = waits(null);
    expect(hookWaits.after({ kind: 'asked', toolName: 'Bash' })).toEqual({
      waitingFor: 'permission',
    });
    expect(hookWaits.after({ kind: 'asked', toolName: 'AskUserQuestion' })).toEqual({
      waitingFor: 'question',
    });
    expect(hookWaits.after({ kind: 'asked', toolName: 'ExitPlanMode' })).toEqual({
      waitingFor: 'plan',
    });
  });

  it('the tool going on ends it with the answer the transcript holds', () => {
    const { hookWaits, asked } = waits('refused');
    hookWaits.after({ kind: 'asked', toolName: 'Bash' });
    const moved = { kind: 'moved_on', answered: true, transcriptPath: '/t/s.jsonl' } as const;
    expect(hookWaits.after(moved)).toEqual({
      waitingFor: null,
      waitEnded: { kind: 'permission', outcome: 'refused', at: AT.toISOString() },
    });
    expect(asked).toEqual([
      {
        path: '/t/s.jsonl',
        wait: { kind: 'permission', toolName: 'Bash', since: AT.toISOString() },
      },
    ]);
  });

  it('with nothing in the transcript the tool that went on was allowed, and a stop leaves it', () => {
    const { hookWaits } = waits(null);
    hookWaits.after({ kind: 'asked', toolName: 'Bash' });
    expect(
      hookWaits.after({ kind: 'moved_on', answered: true, transcriptPath: null }).waitEnded,
    ).toMatchObject({ outcome: 'allowed' });
    hookWaits.after({ kind: 'asked', toolName: 'Bash' });
    expect(
      hookWaits.after({ kind: 'moved_on', answered: false, transcriptPath: '/t/s.jsonl' })
        .waitEnded,
    ).toMatchObject({ outcome: 'left' });
    expect(hookWaits.after({ kind: 'moved_on', answered: true, transcriptPath: null })).toEqual({
      waitingFor: null,
    });
  });
});
