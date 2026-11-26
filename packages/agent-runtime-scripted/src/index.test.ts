import type { OutgoingMessage, SessionHandlers } from '@crowd-control/agent-runtime';
import {
  type AttentionResolution,
  type DomainEvent,
  HAND_OVER_TOOL,
  triageCandidateLine,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createScriptedRuntime,
  HOURS_QUESTION,
  FINISH_LOOP_MARKER,
  GATE_REQUEST_MARKER,
  LIMIT_REQUEST_MARKER,
  REVIEW_REQUEST_MARKER,
  SCRIPTED_GATE_COMMAND,
  SCRIPTED_LOOP_TO_FINISH,
  SCRIPTED_LOGIN_FILE,
  SCRIPTED_REPORT,
  SCRIPTED_REPORT_POINTER,
  scriptedTriageAnswer,
  SLOW_REQUEST_MARKER,
} from './index.ts';

function message(text: string, images = 0): OutgoingMessage {
  return {
    messageId: `message-${text}`,
    text,
    images: Array.from({ length: images }, () => ({ mediaType: 'image/png', dataBase64: 'AAAA' })),
    priority: 'next',
  };
}

function start(answers: AttentionResolution[], deniedRules: string[] = []) {
  const events: DomainEvent[] = [];
  let finished: () => void = () => undefined;
  const turnEnded = new Promise<void>((resolve) => {
    finished = resolve;
  });
  const handlers: SessionHandlers = {
    onEvent: (event) => {
      events.push(event);
      if (event.type === 'turn.finished') finished();
    },
    onLive: () => undefined,
    onPermissionRequest: () =>
      Promise.resolve(answers.shift() ?? { decision: 'deny', message: '' }),
    onPermissionAborted: () => undefined,
    onClosed: () => undefined,
  };
  const session = createScriptedRuntime({ stepDelayMs: 0 }).startSession({
    sessionId: 's1',
    cwd: '/repos/shop',
    permissionMode: 'default',
    resumeClaudeSessionId: null,
    forkConversation: false,
    model: null,
    effort: null,
    instructions: null,
    configDirectory: null,
    costSoFarUsd: 0,
    deniedRules,
    handlers,
  });
  return { session, events, turnEnded };
}

function texts(events: DomainEvent[]): string[] {
  return events.flatMap((event) =>
    event.type === 'message.assistant' ? [event.payload.text] : [],
  );
}

describe('scripted engine', () => {
  it('a turn asks for a permission and a question and reports both answers', async () => {
    const { session, events, turnEnded } = start([
      { decision: 'allow', remember: false, answers: {} },
      { decision: 'allow', remember: false, answers: { [HOURS_QUESTION]: '2 hours' } },
    ]);
    session.send(message('Finish this', 1));
    await turnEnded;
    expect(texts(events).at(0)).toBe('I received 1 image(s) with the request: Finish this');
    expect(texts(events).at(-1)).toBe('Done. The write was allowed and I will log 2 hours.');
    expect(events.at(-1)).toEqual({
      type: 'session.state_changed',
      payload: { sessionId: 's1', state: 'idle' },
    });
  });

  it('a declined permission fails the tool and the turn still ends', async () => {
    const { session, events, turnEnded } = start([{ decision: 'deny', message: 'no' }]);
    session.send(message('Finish this'));
    await turnEnded;
    const write = events.find((event) => event.type === 'tool.finished' && event.payload.isError);
    expect(write).toBeDefined();
    expect(texts(events).at(-1)).toContain('declined');
  });

  it.each([['Write'], ['Write(notes.txt)'], ['Write(note:*)']])(
    'a write the project denies with %s fails without asking the person',
    async (rule) => {
      const { session, events, turnEnded } = start(
        [{ decision: 'allow', remember: false, answers: { [HOURS_QUESTION]: '1 hour' } }],
        [rule],
      );
      session.send(message('Finish this'));
      await turnEnded;
      const write = events.find(
        (event) => event.type === 'tool.finished' && event.payload.toolUseId.endsWith('write'),
      );
      expect(write).toMatchObject({
        payload: {
          isError: true,
          output: `Permission to use Write has been denied by the project rule ${rule}.`,
        },
      });
      expect(texts(events).at(-1)).toBe('Done. The write was declined and I will log 1 hour.');
    },
  );

  it.each([['Bash(git push:*)'], ['Write(other.txt)'], ['Read']])(
    'a rule that does not reach the write, %s, leaves it to the person',
    async (rule) => {
      const { session, events, turnEnded } = start(
        [
          { decision: 'allow', remember: false, answers: {} },
          { decision: 'allow', remember: false, answers: { [HOURS_QUESTION]: '1 hour' } },
        ],
        [rule],
      );
      session.send(message('Finish this'));
      await turnEnded;
      expect(texts(events).at(-1)).toBe('Done. The write was allowed and I will log 1 hour.');
    },
  );

  it('a subagent appears with the name, model and effort asked for it', async () => {
    const { session, events, turnEnded } = start([]);
    session.send(message('Finish this'));
    await turnEnded;
    expect(events.find((event) => event.type === 'agent.spawned')?.payload).toMatchObject({
      name: 'checker',
      requestedModel: 'haiku',
      requestedEffort: 'low',
    });
  });

  it('the turn says which message it answered', async () => {
    const { session, events, turnEnded } = start([]);
    session.send(message('Finish this'));
    await turnEnded;
    const turn = events.find((event) => event.type === 'turn.finished');
    expect(turn?.payload).toMatchObject({ answeredMessageIds: ['message-Finish this'] });
  });

  it('a slow turn ends as an error when it is interrupted', async () => {
    const { session, events, turnEnded } = start([]);
    session.send(message(`Work ${SLOW_REQUEST_MARKER}`));
    await new Promise((resolve) => setImmediate(resolve));
    await session.interrupt();
    await turnEnded;
    expect(events.find((event) => event.type === 'turn.finished')?.payload).toMatchObject({
      isError: true,
    });
  });
});

describe('scripted accounts', () => {
  it('a request made to reach the limit ends in error after a limit reading', async () => {
    const { session, events, turnEnded } = start([]);
    session.send(message(`Work ${LIMIT_REQUEST_MARKER}`));
    await turnEnded;
    const readings = events.flatMap((event) =>
      event.type === 'usage.rate_limited' ? [event.payload] : [],
    );
    expect(readings).toMatchObject([
      { status: 'rejected', limitType: 'five_hour', utilization: 1 },
    ]);
    expect(events.at(-2)).toMatchObject({ type: 'turn.finished', payload: { isError: true } });
  });

  it('the message that continues after a limit gets a short answer and no question', async () => {
    const { session, events, turnEnded } = start([]);
    session.send(message('The account in use reached its usage limit. Continue.'));
    await turnEnded;
    expect(texts(events)).toEqual(['Continuing on the other account. Nothing was left to do.']);
    expect(events.some((event) => event.type === 'tool.started')).toBe(false);
  });

  it('the machine is signed in, and an account folder only after its sign-in file exists', async () => {
    const runtime = createScriptedRuntime();
    const folder = mkdtempSync(join(tmpdir(), 'crowd-control-scripted-account-'));
    expect(await runtime.inspectAccount(null)).toMatchObject({
      account: { plan: 'team' },
      usage: {
        windows: [
          { limitType: 'five_hour', utilization: 0.42 },
          { limitType: 'seven_day' },
          { limitType: 'model:Opus', label: 'Opus', utilization: 0.64 },
        ],
      },
    });
    expect(await runtime.inspectAccount(folder)).toEqual({ account: null, usage: null });
    writeFileSync(join(folder, SCRIPTED_LOGIN_FILE), '');
    expect((await runtime.inspectAccount(folder)).account).toMatchObject({ plan: 'max' });
  });
});

describe('a scripted review with two reviewers', () => {
  it('one hands its report back and ends with the pointer of the engine, the other ends after the answer', async () => {
    const { session, events, turnEnded } = start([
      { decision: 'allow', remember: false, answers: {} },
    ]);
    session.send(message(`Review this ${REVIEW_REQUEST_MARKER}`));
    await turnEnded;

    const handback = events.find(
      (event) => event.type === 'tool.started' && event.payload.name === 'SubagentHandback',
    );
    expect(handback).toMatchObject({
      payload: { agentToolUseId: 'turn-1-first-call', input: { message: SCRIPTED_REPORT } },
    });
    const ends = events.flatMap((event) =>
      event.type === 'agent.finished' ? [[event.payload.agentId, event.payload.summary]] : [],
    );
    expect(ends).toEqual([
      ['turn-1-first-reviewer', SCRIPTED_REPORT_POINTER],
      ['turn-1-second-reviewer', 'No lesson was broken.'],
    ]);
    const question = events.findIndex(
      (event) => event.type === 'tool.started' && event.payload.name === 'AskUserQuestion',
    );
    const secondEnded = events.findIndex(
      (event) =>
        event.type === 'agent.finished' && event.payload.agentId === 'turn-1-second-reviewer',
    );
    expect(question).toBeGreaterThan(-1);
    expect(secondEnded).toBeGreaterThan(question);
    expect(texts(events).at(-1)).toBe('Both reviewers are done.');
  });

  it('ends by publishing a page and handing a file over', async () => {
    const { session, events, turnEnded } = start([
      { decision: 'allow', remember: false, answers: {} },
    ]);
    session.send(message(`Review this ${REVIEW_REQUEST_MARKER}`));
    await turnEnded;
    const delivered = events.flatMap((event) =>
      event.type === 'tool.started' && ['Artifact', HAND_OVER_TOOL].includes(event.payload.name)
        ? [[event.payload.name, event.payload.input.title ?? event.payload.input.file_path]]
        : [],
    );
    expect(delivered).toEqual([
      ['Artifact', 'review.html'],
      [HAND_OVER_TOOL, 'Review report'],
    ]);
  });

  it('the reviewer launched without a type gets the type the engine resolved', async () => {
    const { session, events, turnEnded } = start([
      { decision: 'allow', remember: false, answers: {} },
    ]);
    session.send(message(`Review this ${REVIEW_REQUEST_MARKER}`));
    await turnEnded;
    const observed = events.find(
      (event) =>
        event.type === 'agent.observed' && event.payload.agentId === 'turn-1-second-reviewer',
    );
    expect(observed).toMatchObject({ payload: { agentType: 'general-purpose', effort: 'low' } });
  });
});

describe('a scripted loop that ends', () => {
  it('the ledger in the project is closed by a tool call on that file', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'scripted-loop-'));
    const ledger = join(cwd, '.claude', 'loops', `${SCRIPTED_LOOP_TO_FINISH}.md`);
    mkdirSync(join(cwd, '.claude', 'loops'), { recursive: true });
    writeFileSync(ledger, 'status:  RUNNING\nended:   —\n');
    const events: DomainEvent[] = [];
    let finished: () => void = () => undefined;
    const turnEnded = new Promise<void>((resolve) => {
      finished = resolve;
    });
    const session = createScriptedRuntime({ stepDelayMs: 0 }).startSession({
      sessionId: 's1',
      cwd,
      permissionMode: 'default',
      resumeClaudeSessionId: null,
      forkConversation: false,
      model: null,
      effort: null,
      instructions: null,
      configDirectory: null,
      costSoFarUsd: 0,
      handlers: {
        onEvent: (event) => {
          events.push(event);
          if (event.type === 'turn.finished') finished();
        },
        onLive: () => undefined,
        onPermissionRequest: () => Promise.resolve({ decision: 'deny', message: '' }),
        onPermissionAborted: () => undefined,
        onClosed: () => undefined,
      },
    });
    session.send(message(`Please ${FINISH_LOOP_MARKER}`));
    await turnEnded;
    expect(readFileSync(ledger, 'utf8')).toBe('status:  DONE\nended:   2026-11-25T12:00:00Z\n');
    const edit = events.find((event) => event.type === 'tool.started');
    expect(edit).toMatchObject({ payload: { name: 'Edit', input: { file_path: ledger } } });
    expect(texts(events).at(-1)).toBe('The loop is finished.');
  });
});

describe('a scripted triage', () => {
  const instructions = [
    'Registered projects:',
    triageCandidateLine({ id: 'p-shop', name: 'Loja', path: '/projects/loja' }),
    triageCandidateLine({ id: 'p-stock', name: 'Estoque', path: '/projects/estoque' }),
  ].join('\n');

  it('names the project the request cites, and the turn ends with that answer', () => {
    expect(
      JSON.parse(scriptedTriageAnswer(instructions, 'O relatório do estoque quebrou')),
    ).toEqual({
      projectId: 'p-stock',
      reason: 'O pedido cita Estoque.',
    });
  });

  it('names no project when the request cites none', () => {
    expect(JSON.parse(scriptedTriageAnswer(instructions, 'Arruma isso'))).toEqual({
      projectId: null,
      reason: 'O pedido não cita nenhum projeto registrado.',
    });
  });
});

describe('a scripted command that the panel may hold', () => {
  function startGate() {
    const events: DomainEvent[] = [];
    let letIn: () => void = () => undefined;
    let held: { command: unknown; signal: AbortSignal } | null = null;
    const session = createScriptedRuntime({ stepDelayMs: 0 }).startSession({
      sessionId: 's1',
      cwd: '/repos/shop',
      permissionMode: 'default',
      resumeClaudeSessionId: null,
      forkConversation: false,
      model: null,
      effort: null,
      instructions: null,
      configDirectory: null,
      costSoFarUsd: 0,
      handlers: {
        onEvent: (event) => events.push(event),
        onLive: () => undefined,
        onPermissionRequest: () => Promise.resolve({ decision: 'deny', message: '' }),
        onPermissionAborted: () => undefined,
        onToolAboutToRun: (call, signal) => {
          held = { command: call.input.command, signal };
          return new Promise((resolve) => {
            letIn = () => {
              resolve(null);
            };
            signal.addEventListener('abort', () => {
              resolve(null);
            });
          });
        },
        onClosed: () => undefined,
      },
    });
    session.send(message(`Please ${GATE_REQUEST_MARKER}`));
    const outputOf = () =>
      events.flatMap((event) => (event.type === 'tool.finished' ? [event.payload.output] : []));
    return {
      session,
      held: () => held,
      letIn: () => {
        letIn();
      },
      outputOf,
    };
  }

  const aMoment = () => new Promise((resolve) => setTimeout(resolve, 10));

  it('runs only after it is let in', async () => {
    const { held, letIn, outputOf } = startGate();
    await aMoment();
    expect(held()?.command).toBe(SCRIPTED_GATE_COMMAND);
    expect(outputOf()).toEqual([]);
    letIn();
    await aMoment();
    expect(outputOf()).toEqual(['green']);
  });

  it('leaves the line when it is interrupted', async () => {
    const { session, held, outputOf } = startGate();
    await aMoment();
    await session.interrupt();
    await aMoment();
    expect(held()?.signal.aborted).toBe(true);
    expect(outputOf()).toEqual(['interrupted']);
  });
});
