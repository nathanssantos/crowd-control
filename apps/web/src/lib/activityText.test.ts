import { describe, expect, it } from 'vitest';
import { activitySpokenText, activityText, countsItsOwnTime } from './activityText.ts';

describe('what the engine is doing, in words', () => {
  it('compaction, the call to the model and a hook have their own sentence', () => {
    expect(activityText({ kind: 'compacting', phase: 'started' })).toBe('Compactando o contexto…');
    expect(activityText({ kind: 'requesting' })).toBe('Chamando o modelo…');
    expect(
      activityText({
        kind: 'hook',
        phase: 'started',
        name: 'lint',
        event: 'PostToolUse',
        outcome: null,
      }),
    ).toBe('Rodando o hook lint (PostToolUse)…');
  });

  it('thinking shows the tokens once there are some', () => {
    expect(activityText({ kind: 'thinking', tokens: 0 })).toBe('Pensando…');
    expect(activityText({ kind: 'thinking', tokens: 1240 })).toMatch(/^Pensando… 1,2\smil tokens$/);
  });

  it('a running tool says its name and for how long', () => {
    expect(
      activityText({
        kind: 'tool_progress',
        toolUseId: 't1',
        toolName: 'Bash',
        elapsedSeconds: 35,
      }),
    ).toBe('Rodando Bash há 35 s');
  });

  it('a retry says the error, the wait and which attempt it is', () => {
    const retry = { kind: 'api_retry', attempt: 2, maxRetries: 10, retryDelayMs: 4000 } as const;
    expect(activityText({ ...retry, status: 529 })).toBe(
      'A chamada falhou (erro 529). Tentando de novo em 4 s, tentativa 2 de 10',
    );
    expect(activityText({ ...retry, status: null })).toBe(
      'A chamada falhou. Tentando de novo em 4 s, tentativa 2 de 10',
    );
  });

  it('a notification of the engine is shown as it came', () => {
    expect(
      activityText({ kind: 'notification', text: 'Waiting for the lock', priority: 'low' }),
    ).toBe('Waiting for the lock');
  });

  it('what is spoken leaves out the numbers that change every second', () => {
    expect(activitySpokenText({ kind: 'thinking', tokens: 1240 })).toBe('Pensando…');
    expect(
      activitySpokenText({
        kind: 'tool_progress',
        toolUseId: 't1',
        toolName: 'Bash',
        elapsedSeconds: 35,
      }),
    ).toBe('Rodando Bash');
    expect(activitySpokenText({ kind: 'requesting' })).toBe('Chamando o modelo…');
  });

  it('a tool and a retry count their own time, the rest uses the clock of the panel', () => {
    expect(
      countsItsOwnTime({
        kind: 'tool_progress',
        toolUseId: 't1',
        toolName: 'Bash',
        elapsedSeconds: 1,
      }),
    ).toBe(true);
    expect(
      countsItsOwnTime({
        kind: 'api_retry',
        attempt: 1,
        maxRetries: 2,
        retryDelayMs: 1,
        status: null,
      }),
    ).toBe(true);
    expect(countsItsOwnTime({ kind: 'requesting' })).toBe(false);
  });
});
