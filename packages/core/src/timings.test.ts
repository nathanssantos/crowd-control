import type { DomainEvent, EventEnvelope } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  agentTimingKey,
  backgroundTimingKey,
  commandLabel,
  commandTimingKey,
  forecastOf,
  sessionForecast,
  timingsOf,
} from './timings.ts';
import { applyToTranscript, emptyTranscript, type TranscriptState } from './transcript.ts';

const START = Date.parse('2026-11-25T12:00:00.000Z');
const MINUTE = 60_000;

function at(minutes: number): string {
  return new Date(START + minutes * MINUTE).toISOString();
}

type Timed = [minutes: number, event: DomainEvent];

function transcriptOf(timed: Timed[], sessionId = 's1'): TranscriptState {
  return timed
    .map(
      ([minutes, event], index) =>
        ({
          ...event,
          payload: { ...event.payload, sessionId },
          id: index + 1,
          at: at(minutes),
          stream: sessionId,
        }) as EventEnvelope,
    )
    .reduce(applyToTranscript, emptyTranscript(sessionId));
}

function spawned(agentId: string, agentType: string | null): DomainEvent {
  return {
    type: 'agent.spawned',
    payload: {
      sessionId: 's1',
      agentId,
      toolUseId: `call-${agentId}`,
      parentAgentId: null,
      name: null,
      description: 'work',
      agentType,
      taskType: 'local_agent',
      requestedModel: null,
      requestedEffort: null,
      background: true,
    },
  };
}

function ended(
  agentId: string,
  status: 'completed' | 'failed' | 'stopped' = 'completed',
): DomainEvent {
  return { type: 'agent.finished', payload: { sessionId: 's1', agentId, status, summary: '' } };
}

function bash(toolUseId: string, command: string): DomainEvent {
  return {
    type: 'tool.started',
    payload: { sessionId: 's1', toolUseId, agentToolUseId: null, name: 'Bash', input: { command } },
  };
}

function done(toolUseId: string, isError = false): DomainEvent {
  return {
    type: 'tool.finished',
    payload: {
      sessionId: 's1',
      toolUseId,
      isError,
      output: '',
      truncated: false,
      structured: null,
    },
  };
}

function backgroundStarted(taskId: string, toolUseId: string): DomainEvent {
  return {
    type: 'background.started',
    payload: { sessionId: 's1', taskId, toolUseId, description: 'gate', taskType: 'local_bash' },
  };
}

function backgroundEnded(
  taskId: string,
  status: 'completed' | 'failed' = 'completed',
): DomainEvent {
  return { type: 'background.finished', payload: { sessionId: 's1', taskId, status, summary: '' } };
}

describe('the name a command is measured under', () => {
  it('is the command that does the work, without where it runs, what it sets and where it writes', () => {
    expect(commandLabel('cd frontend && PATH="$HOME/bin:$PATH" yarn ci > ../gate.log 2>&1')).toBe(
      'yarn ci',
    );
    expect(commandLabel('export JAVA_HOME=/jdk; ./gradlew clean build | tail -20')).toBe(
      './gradlew clean build',
    );
    expect(commandLabel('TZ=UTC NODE_ENV=test   yarn   test  --run')).toBe('yarn test --run');
  });

  it('the same gate run from two folders or with two logs is the same command', () => {
    expect(commandTimingKey('cd /a/frontend && yarn ci > one.log')).toBe(
      commandTimingKey('cd /b/frontend && yarn ci > two.log 2>&1'),
    );
  });

  it('a separator inside quotes does not cut the command', () => {
    expect(commandLabel("sed 's/a;b/c/g' build.log | head -3")).toBe("sed 's/a;b/c/g' build.log");
    expect(commandLabel('grep -n "a && b" notes.md')).toBe('grep -n "a && b" notes.md');
  });

  it('a script written inline is not the command: what runs after it is', () => {
    const command = [
      "cat > /tmp/fix.py <<'E'",
      'import re; x = 1',
      'print(x)',
      'E',
      'python3 /tmp/fix.py && yarn ci',
    ];
    expect(commandLabel(command.join('\n'))).toBe('yarn ci');
    expect(commandLabel(["python3 - <<'EOF'", 'print(1); print(2)', 'EOF'].join('\n'))).toBe(
      'python3 -',
    );
  });

  it('a pipe, a redirect and a numbered redirect end the command', () => {
    expect(commandLabel('yarn e2e 2>&1 | tee smoke.log')).toBe('yarn e2e');
    expect(commandLabel('./gradlew clean build >build.log')).toBe('./gradlew clean build');
  });

  it('a line that only sets the scene has no command to measure', () => {
    expect(commandLabel('cd frontend')).toBeNull();
    expect(commandLabel('   ')).toBeNull();
    expect(commandTimingKey('export A=1')).toBeNull();
  });
});

describe('how long things take on this machine', () => {
  it('an agent type is measured by the runs that completed, the middle one being the typical', () => {
    const transcript = transcriptOf([
      [0, spawned('a1', 'code-review')],
      [0, spawned('a2', 'code-review')],
      [0, spawned('a3', 'code-review')],
      [7, ended('a1')],
      [12, ended('a2')],
      [37, ended('a3')],
    ]);
    expect(timingsOf([transcript])[agentTimingKey('code-review')]).toEqual({
      key: 'agent:code-review',
      kind: 'agent',
      label: 'code-review',
      typicalMs: 12 * MINUTE,
      shortestMs: 7 * MINUTE,
      longestMs: 37 * MINUTE,
      runs: 3,
      lastAt: at(37),
    });
  });

  it('with an even number of runs the typical is between the two in the middle', () => {
    const transcript = transcriptOf([
      [0, spawned('a1', 'code-review')],
      [0, spawned('a2', 'code-review')],
      [10, ended('a1')],
      [20, ended('a2')],
    ]);
    expect(timingsOf([transcript])['agent:code-review']?.typicalMs).toBe(15 * MINUTE);
  });

  it('only the last five runs count, so the number follows the machine', () => {
    const runs = [50, 51, 2, 2, 2, 2, 2].flatMap((minutes, index): Timed[] => [
      [index * 100, spawned(`a${String(index)}`, 'code-review')],
      [index * 100 + minutes, ended(`a${String(index)}`)],
    ]);
    expect(timingsOf([transcriptOf(runs)])['agent:code-review']).toMatchObject({
      typicalMs: 2 * MINUTE,
      longestMs: 2 * MINUTE,
      runs: 5,
    });
  });

  it('a run that failed, was stopped or is still going measures nothing', () => {
    const transcript = transcriptOf([
      [0, spawned('a1', 'code-review')],
      [0, spawned('a2', 'code-review')],
      [0, spawned('a3', 'code-review')],
      [9, ended('a1', 'failed')],
      [9, ended('a2', 'stopped')],
    ]);
    expect(timingsOf([transcript])).toEqual({});
  });

  it('an agent launched without a type is measured as the general one', () => {
    const transcript = transcriptOf([
      [0, spawned('a1', null)],
      [3, ended('a1')],
    ]);
    expect(Object.keys(timingsOf([transcript]))).toEqual([agentTimingKey(null)]);
    expect(agentTimingKey(null)).toBe('agent:general-purpose');
  });

  it('a long command is measured, a quick one is not worth an estimate', () => {
    const transcript = transcriptOf([
      [0, bash('t1', 'cd frontend && yarn ci > gate.log')],
      [9, done('t1')],
      [9, bash('t2', 'git status')],
      [9.1, done('t2')],
      [10, bash('t3', 'yarn lint')],
      [10.75, done('t3')],
    ]);
    expect(timingsOf([transcript])).toMatchObject({
      'command:yarn ci': { kind: 'command', label: 'yarn ci', typicalMs: 9 * MINUTE, runs: 1 },
    });
    expect(Object.keys(timingsOf([transcript]))).toHaveLength(1);
  });

  it('a command run by a subagent is not measured: only what the project agent runs', () => {
    const transcript = transcriptOf([
      [
        0,
        {
          type: 'tool.started',
          payload: {
            sessionId: 's1',
            toolUseId: 't1',
            agentToolUseId: 'agent-call',
            name: 'Bash',
            input: { command: 'python3 mutate.py' },
          },
        },
      ],
      [6, done('t1')],
    ]);
    expect(timingsOf([transcript])).toEqual({});
  });

  it('a command that failed measures nothing', () => {
    const transcript = transcriptOf([
      [0, bash('t1', 'yarn ci')],
      [4, done('t1', true)],
    ]);
    expect(timingsOf([transcript])).toEqual({});
  });

  it('a command left in the background is measured until it ends, not until it was launched', () => {
    const transcript = transcriptOf([
      [0, bash('t1', './gradlew clean build')],
      [0, done('t1')],
      [0, backgroundStarted('b1', 't1')],
      [14, backgroundEnded('b1')],
    ]);
    expect(timingsOf([transcript])).toMatchObject({
      'command:./gradlew clean build': { typicalMs: 14 * MINUTE, runs: 1 },
    });
  });

  it('runs of every session of the project count together', () => {
    const one = transcriptOf([
      [0, spawned('a1', 'code-review')],
      [10, ended('a1')],
    ]);
    const other = transcriptOf(
      [
        [100, spawned('a2', 'code-review')],
        [130, ended('a2')],
      ],
      's2',
    );
    expect(timingsOf([one, other])['agent:code-review']).toMatchObject({
      typicalMs: 20 * MINUTE,
      runs: 2,
    });
  });
});

describe('when something that is running should end', () => {
  const typical = {
    key: 'agent:code-review',
    kind: 'agent' as const,
    label: 'code-review',
    typicalMs: 12 * MINUTE,
    shortestMs: 7 * MINUTE,
    longestMs: 37 * MINUTE,
    runs: 3,
    lastAt: at(0),
  };

  it('is its start plus the typical time of its kind', () => {
    expect(forecastOf(typical, at(100), new Date(at(105)))).toEqual({
      typicalMs: 12 * MINUTE,
      runs: 3,
      endsAt: at(112),
      overdue: false,
    });
  });

  it('past that time it is overdue, never negative', () => {
    expect(forecastOf(typical, at(100), new Date(at(120)))).toMatchObject({
      endsAt: at(112),
      overdue: true,
    });
  });

  it('without a measured time there is no forecast', () => {
    expect(forecastOf(undefined, at(100), new Date(at(105)))).toBeNull();
  });

  it('a session ends its running work when the last measured piece ends, and says what it could not measure', () => {
    const history = transcriptOf([
      [0, spawned('h1', 'code-review')],
      [12, ended('h1')],
      [0, bash('h2', 'yarn ci')],
      [9, done('h2')],
    ]);
    const live = transcriptOf(
      [
        [100, spawned('a1', 'code-review')],
        [100, spawned('a2', 'never-measured')],
        [103, bash('t1', 'cd frontend && yarn ci > gate.log')],
        [103, done('t1')],
        [103, backgroundStarted('b1', 't1')],
      ],
      's2',
    );
    const timings = timingsOf([history]);
    expect(backgroundTimingKey(live, 't1')).toBe('command:yarn ci');
    expect(sessionForecast(live, timings, new Date(at(104)))).toEqual({
      endsAt: at(112),
      overdue: false,
      measured: 2,
      unmeasured: 1,
    });
  });

  it('a session with nothing running has no forecast, and one with nothing measured has no time', () => {
    const idle = transcriptOf([
      [0, spawned('a1', 'code-review')],
      [5, ended('a1')],
    ]);
    expect(sessionForecast(idle, {}, new Date(at(6)))).toBeNull();
    const live = transcriptOf([[0, spawned('a1', 'code-review')]]);
    expect(sessionForecast(live, {}, new Date(at(1)))).toEqual({
      endsAt: null,
      overdue: false,
      measured: 0,
      unmeasured: 1,
    });
  });
});
