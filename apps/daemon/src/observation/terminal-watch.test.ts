import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TerminalSession } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { ClaudePresence } from './claude-presence.ts';
import type { PermissionAnswer } from './permission-answer.ts';
import {
  createTerminalWatch,
  ANSWERED_PROMPT_SETTLE_MS,
  IDLE_WITHOUT_A_HOOK_WAIT_MS,
  type ProcessOfHook,
  receivingOnlyWhileStarted,
  WAIT_BEFORE_CALLING_MS,
} from './terminal-watch.ts';

const MINUTE = 1000 * 60; // 1 min
const HOUR = 1000 * 60 * 60; // 1 h
const PID = 4242;

function bench() {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-watch-'));
  const shop = join(root, 'shop');
  const elsewhere = join(root, 'elsewhere');
  const transcriptsRoot = join(root, 'claude', 'projects');
  for (const directory of [shop, elsewhere, transcriptsRoot]) {
    mkdirSync(directory, { recursive: true });
  }
  let time = Date.UTC(2026, 10, 25, 12, 0, 0);
  const sessions: Record<string, TerminalSession> = {};
  const recorded: TerminalSession[] = [];
  const called: (string | null)[] = [];
  const turnsEnded: TerminalSession[] = [];
  const accounts = new Map<string, string>([['/accounts/home', 'home']]);
  const alive = new Set<number>([PID]);
  const written = new Map<string, number>();
  let scheduled: { delayMs: number; task: () => void; stopped: boolean }[] = [];
  const projects = [{ id: 'p1', path: shop }];
  let presence: ClaudePresence | null = null;
  const presenceAsked: unknown[] = [];
  let answer: PermissionAnswer | null = null;
  const answersAsked: unknown[] = [];
  const watch = createTerminalWatch({
    projects: () => projects,
    known: () => sessions,
    record: (session) => {
      sessions[session.id] = session;
      recorded.push(session);
    },
    forget: (id) => {
      Reflect.deleteProperty(sessions, id);
    },
    call: (session) => called.push(session.projectId),
    turnEnded: (session) => turnsEnded.push(session),
    accountOf: (folder) => (folder === null ? 'default' : (accounts.get(folder) ?? null)),
    isAlive: (pid) => alive.has(pid),
    modifiedAt: (path) => written.get(path) ?? null,
    transcriptsRoot,
    now: () => new Date(time),
    later: (delayMs, task) => {
      const entry = { delayMs, task, stopped: false };
      scheduled.push(entry);
      return () => {
        entry.stopped = true;
      };
    },
    presenceOf: (place) => {
      presenceAsked.push(place);
      return presence;
    },
    answerOf: (path, wait) => {
      answersAsked.push({ path, wait });
      return answer;
    },
  });
  return {
    watch,
    shop,
    elsewhere,
    projects,
    transcriptsRoot,
    sessions,
    recorded,
    called,
    turnsEnded,
    alive,
    written,
    pass: (milliseconds: number) => {
      time += milliseconds;
    },
    claudeCode: (status: string) => {
      presence = { status, changedAt: time };
    },
    transcriptSays: (said: PermissionAnswer | null) => {
      answer = said;
    },
    answersAsked,
    presenceAsked,
    runScheduled: () => {
      const due = scheduled;
      scheduled = [];
      for (const entry of due) if (!entry.stopped) entry.task();
    },
    scheduledDelays: () => scheduled.map((entry) => entry.delayMs),
    hook: (
      event: string,
      fields: Record<string, unknown> = {},
      pid: number | null = PID,
      process: Partial<ProcessOfHook> = {},
    ) => {
      watch.receive(
        { hook_event_name: event, session_id: 't1', cwd: shop, ...fields },
        { pid, configDirectory: null, termProgram: null, ...process },
      );
    },
    session: () => sessions.t1,
  };
}

const question = {
  tool_name: 'AskUserQuestion',
  tool_input: {
    questions: [{ question: 'Which base?', options: [{ label: 'main' }, { label: 'develop' }] }],
  },
};

describe('a session opened in a terminal', () => {
  it('appears in the project of its folder as soon as it starts', () => {
    const { hook, session, shop } = bench();
    hook('SessionStart', { source: 'startup' });
    expect(session()).toMatchObject({
      projectId: 'p1',
      directory: shop,
      state: 'idle',
      waiting: null,
    });
  });

  it('works while the person waits for the answer, and is ready when the turn ends', () => {
    const { hook, session } = bench();
    hook('SessionStart');
    hook('UserPromptSubmit', { prompt: 'Fix the   build' });
    expect(session()).toMatchObject({ state: 'working', title: 'Fix the build' });
    hook('Stop', { background_tasks: [] });
    expect(session()?.state).toBe('idle');
  });

  it('a session that was already running when the panel started appears on its next event', () => {
    const { hook, session } = bench();
    hook('PostToolBatch');
    expect(session()?.state).toBe('working');
  });

  it('a turn the api failed is shown as failed', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    hook('StopFailure', { error: 'server_error' });
    expect(session()?.state).toBe('failed');
  });

  it('leaves the tree when it ends, and a late event does not bring it back', () => {
    const { hook, session } = bench();
    hook('SessionStart');
    hook('SessionEnd', { reason: 'prompt_input_exit' });
    hook('Stop');
    expect(session()).toBeUndefined();
    hook('SessionStart', { source: 'resume' });
    expect(session()?.state).toBe('idle');
  });

  it('leaves the tree when its process is gone without saying goodbye', () => {
    const { hook, session, alive, watch } = bench();
    hook('SessionStart');
    hook('UserPromptSubmit', { prompt: 'Go' });
    alive.delete(PID);
    watch.tick();
    expect(session()).toBeUndefined();
  });

  it('a process number seen only once is not trusted to end the session', () => {
    const { hook, session, alive, watch } = bench();
    hook('SessionStart');
    alive.delete(PID);
    watch.tick();
    expect(session()).toBeDefined();
  });

  it('a folder that is not a project is recorded too, with no project and its folder', () => {
    const { hook, session, elsewhere } = bench();
    hook('SessionStart', { cwd: elsewhere });
    hook('UserPromptSubmit', { cwd: elsewhere, prompt: 'private' });
    expect(session()).toMatchObject({ projectId: null, directory: elsewhere, state: 'working' });
  });

  it('a session with no project joins the project once its folder is registered', () => {
    const { hook, session, elsewhere, projects } = bench();
    hook('SessionStart', { cwd: elsewhere });
    projects.push({ id: 'p2', path: elsewhere });
    hook('UserPromptSubmit', { cwd: elsewhere, prompt: 'Go' });
    expect(session()?.projectId).toBe('p2');
  });

  it('carries the process of claude, its folder of configuration resolved to the account, and the terminal', () => {
    const { hook, session } = bench();
    hook('SessionStart', {}, PID, { configDirectory: '/accounts/home', termProgram: 'vscode' });
    expect(session()).toMatchObject({
      id: 't1',
      pid: PID,
      configDirectory: '/accounts/home',
      accountId: 'home',
      termProgram: 'vscode',
    });
    hook('UserPromptSubmit', { prompt: 'Go' });
    expect(session()).toMatchObject({ configDirectory: null, accountId: 'default' });
    hook('UserPromptSubmit', { prompt: 'Go' }, PID, { configDirectory: '/somewhere/else' });
    expect(session()?.accountId).toBeNull();
  });

  it('tells when a turn ends, with the session as it is then', () => {
    const { hook, turnsEnded } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' }, PID, { configDirectory: '/accounts/home' });
    expect(turnsEnded).toEqual([]);
    hook('Stop', { background_tasks: [] }, PID, { configDirectory: '/accounts/home' });
    expect(turnsEnded).toMatchObject([{ id: 't1', state: 'idle', accountId: 'home' }]);
  });

  it('stays in its project when it walks into another folder', () => {
    const { hook, session, elsewhere, shop } = bench();
    hook('SessionStart');
    hook('UserPromptSubmit', { prompt: 'Go', cwd: elsewhere });
    expect(session()).toMatchObject({ projectId: 'p1', directory: shop, state: 'working' });
  });

  it('counts the subagents that run in it', () => {
    const { hook, session } = bench();
    hook('SubagentStart', { agent_id: 'a1', agent_type: 'code-review' });
    hook('SubagentStart', { agent_id: 'a2', agent_type: 'lessons' });
    hook('SubagentStop', { agent_id: 'a1' });
    expect(session()?.agents).toEqual([{ id: 'a2', agentType: 'lessons' }]);
    hook('Stop', { background_tasks: [] });
    expect(session()?.agents).toEqual([]);
  });
});

describe('a session of the terminal that asks something', () => {
  it('shows the question and its options', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    hook('PermissionRequest', question);
    expect(session()).toMatchObject({
      state: 'waiting',
      waiting: { kind: 'question', text: 'Which base?', options: ['main', 'develop'] },
    });
  });

  it('shows the exact command of a permission, with any secret masked', () => {
    const { hook, session } = bench();
    hook('PermissionRequest', {
      tool_name: 'Bash',
      tool_input: { command: 'curl -H "Authorization: Bearer abc123def456" https://x.test' },
    });
    expect(session()?.waiting).toMatchObject({ kind: 'permission', toolName: 'Bash' });
    expect(session()?.waiting?.text).toContain('https://x.test');
    expect(session()?.waiting?.text).not.toContain('abc123def456');
  });

  it('works again when the person answers in the terminal', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    hook('PermissionRequest', question);
    hook('PostToolBatch');
    expect(session()).toMatchObject({ state: 'working', waiting: null });
  });

  it('what another agent did does not hide the question that is still open', () => {
    const { hook, session } = bench();
    hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm x' } });
    hook('PostToolBatch', { agent_id: 'a1', agent_type: 'code-review' });
    expect(session()?.waiting?.text).toBe('rm x');
  });

  it('shows first the question that waits longest', () => {
    const { hook, session, pass } = bench();
    hook('PermissionRequest', {
      agent_id: 'a1',
      tool_name: 'Bash',
      tool_input: { command: 'first' },
    });
    pass(1000);
    hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'second' } });
    expect(session()?.waiting?.text).toBe('first');
    hook('PostToolBatch', { agent_id: 'a1' });
    expect(session()?.waiting?.text).toBe('second');
  });

  it('an answer that arrives after the end of the turn does not make it look busy', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    hook('Stop');
    hook('PostToolBatch');
    expect(session()?.state).toBe('idle');
  });

  it('a question the person refused leaves when the terminal goes idle', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    hook('PermissionRequest', question);
    hook('Notification', { notification_type: 'idle_prompt', message: 'Waiting for your input' });
    expect(session()).toMatchObject({ state: 'idle', waiting: null });
  });

  it('an idle reminder after the turn is no question, only a session ready for a new request', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    hook('Stop', { background_tasks: [] });
    hook('Notification', {
      notification_type: 'idle_prompt',
      message: 'Claude is waiting for your input',
    });
    expect(session()).toMatchObject({ state: 'idle', waiting: null });
  });

  it('a notification that does not say its type never becomes a question', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    hook('Stop', { background_tasks: [] });
    hook('Notification', { message: 'Claude is waiting for your input' });
    expect(session()).toMatchObject({ state: 'idle', waiting: null });
  });

  it('a reminder of a wait nobody described still shows that it waits, and what it waits for', () => {
    const { hook, session } = bench();
    hook('Notification', {
      notification_type: 'permission_prompt',
      message: 'Claude needs your permission',
    });
    expect(session()?.waiting).toMatchObject({
      kind: 'permission',
      text: 'Claude needs your permission',
    });
  });

  it('a form a tool or an agent asks to fill is a question', () => {
    const { hook, session } = bench();
    hook('Notification', { notification_type: 'elicitation_dialog', message: 'Fill the form' });
    expect(session()?.waiting).toMatchObject({ kind: 'question', text: 'Fill the form' });
    hook('Stop', { background_tasks: [] });
    hook('Notification', { notification_type: 'agent_needs_input', message: 'The agent asks' });
    expect(session()?.waiting?.kind).toBe('question');
  });

  it('a notification that asks for nothing changes nothing', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    hook('Notification', { notification_type: 'auth_success', message: 'Signed in' });
    expect(session()).toMatchObject({ state: 'working', waiting: null });
  });

  it('calls the person only when the wait goes on for a while', () => {
    const { hook, called, runScheduled, scheduledDelays } = bench();
    hook('PermissionRequest', question);
    expect(scheduledDelays()).toEqual([WAIT_BEFORE_CALLING_MS]);
    runScheduled();
    expect(called).toEqual(['p1']);
  });

  it('a question answered right away calls nobody', () => {
    const { hook, called, runScheduled } = bench();
    hook('PermissionRequest', question);
    hook('PostToolBatch');
    runScheduled();
    expect(called).toEqual([]);
  });

  it('the same wait reported twice calls once', () => {
    const { hook, called, runScheduled } = bench();
    hook('PermissionRequest', question);
    hook('Notification', { notification_type: 'permission_prompt', message: 'Waiting' });
    runScheduled();
    expect(called).toEqual(['p1']);
  });
});

describe('the title of a terminal session', () => {
  it('is the one the person gave, before anything else', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Fix the build', session_title: 'Release 12' });
    expect(session()?.title).toBe('Release 12');
  });

  it('without a name, it is the first request, and the end of the turn keeps it', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: 'Fix the build please' });
    hook('Stop');
    hook('UserPromptSubmit', { prompt: 'Now the tests' });
    expect(session()?.title).toBe('Fix the build please');
  });

  it('a message of the engine is not a title', () => {
    const { hook, session } = bench();
    hook('UserPromptSubmit', { prompt: '<task-notification>done</task-notification>' });
    expect(session()?.title).toBeNull();
  });
});

describe('the last activity', () => {
  it('follows what the transcript file says while a long step runs', () => {
    const { hook, session, pass, watch, written, transcriptsRoot } = bench();
    const path = join(transcriptsRoot, 'shop', 't1.jsonl');
    hook('UserPromptSubmit', { prompt: 'Go', transcript_path: path });
    const before = Date.parse(session()?.lastActivityAt ?? '');
    pass(5 * MINUTE);
    written.set(path, before + 4 * MINUTE);
    watch.tick();
    expect(Date.parse(session()?.lastActivityAt ?? '')).toBe(before + 4 * MINUTE);
  });

  it('a transcript path outside the folder of conversations is never looked at', () => {
    const { hook, session, pass, watch, written, elsewhere } = bench();
    const path = join(elsewhere, 't1.jsonl');
    hook('UserPromptSubmit', { prompt: 'Go', transcript_path: path });
    const before = session()?.lastActivityAt;
    pass(5 * MINUTE);
    written.set(path, Date.parse(before ?? '') + 4 * MINUTE);
    watch.tick();
    expect(session()?.lastActivityAt).toBe(before);
  });

  it('a busy session with no news for long is shown without news, not as working', () => {
    const { hook, session, pass, watch } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' }, null);
    pass(31 * MINUTE);
    watch.tick();
    expect(session()?.state).toBe('unknown');
  });

  it('a session nobody heard of for a day leaves the tree', () => {
    const { hook, session, pass, watch } = bench();
    hook('SessionStart', {}, null);
    pass(25 * HOUR);
    watch.tick();
    expect(session()).toBeUndefined();
  });

  it('small steps of the same turn are not recorded one by one', () => {
    const { hook, recorded, pass } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    for (let step = 0; step < 5; step += 1) {
      pass(1000);
      hook('PostToolBatch');
    }
    expect(recorded).toHaveLength(1);
    pass(MINUTE);
    hook('PostToolBatch');
    expect(recorded).toHaveLength(2);
  });
});

describe('when the service starts again', () => {
  it('a session of before is shown without news until it speaks', () => {
    const { hook, session, watch } = bench();
    hook('UserPromptSubmit', { prompt: 'Go' });
    hook('PermissionRequest', question);
    const stop = watch.start();
    expect(session()).toMatchObject({ state: 'unknown', waiting: null });
    hook('PostToolBatch');
    expect(session()?.state).toBe('working');
    stop();
  });
});

describe('a terminal watch that is turned off', () => {
  const event = { pid: PID, configDirectory: null, termProgram: null };

  it('drops the hook events while it is stopped, and follows them again once started', () => {
    const { watch, shop, sessions } = bench();
    const gated = receivingOnlyWhileStarted(watch);
    const heard: unknown[] = [];
    gated.listen((raw) => heard.push(raw));
    const raw = { hook_event_name: 'SessionStart', session_id: 't1', cwd: shop };
    gated.receive(raw, event);
    expect(sessions).toEqual({});
    expect(heard).toEqual([]);
    const stop = gated.start();
    gated.receive(raw, event);
    expect(sessions.t1?.state).toBe('idle');
    stop();
    gated.receive({ ...raw, session_id: 't2' }, event);
    expect(Object.keys(sessions)).toEqual(['t1']);
    expect(heard).toHaveLength(1);
  });

  it('stops calling the person about a wait once it is stopped', () => {
    const { watch, shop, called, runScheduled } = bench();
    const gated = receivingOnlyWhileStarted(watch);
    const stop = gated.start();
    gated.receive(
      { hook_event_name: 'UserPromptSubmit', session_id: 't1', cwd: shop, prompt: 'Go' },
      event,
    );
    gated.receive(
      { hook_event_name: 'PermissionRequest', session_id: 't1', cwd: shop, ...question },
      event,
    );
    stop();
    runScheduled();
    expect(called).toEqual([]);
  });
});

describe('what the endpoint hands over', () => {
  it.each([
    ['nothing', undefined],
    ['a text', 'hello'],
    ['an event this version does not follow', { hook_event_name: 'PreCompact', session_id: 't1' }],
    ['an event without a session', { hook_event_name: 'Stop', cwd: '/x' }],
    ['a broken event', { hook_event_name: 'UserPromptSubmit', session_id: 't1', cwd: '/x' }],
  ])('%s changes nothing', (_what, raw) => {
    const { watch, recorded } = bench();
    watch.receive(raw, { pid: null, configDirectory: null, termProgram: null });
    expect(recorded).toEqual([]);
    expect(watch.lastEventAt()).toBeNull();
  });

  it('hands every event it follows, whole, to whoever listens', () => {
    const { watch } = bench();
    const heard: unknown[] = [];
    const leave = watch.listen((raw) => heard.push(raw));
    const raw = {
      hook_event_name: 'UserPromptSubmit',
      session_id: 't1',
      cwd: '/x',
      prompt: 'e o deploy?',
    };
    watch.receive(raw, { pid: null, configDirectory: null, termProgram: null });
    watch.receive('nothing', { pid: null, configDirectory: null, termProgram: null });
    leave();
    watch.receive(raw, { pid: null, configDirectory: null, termProgram: null });
    expect(heard).toEqual([raw]);
  });

  it('says when the last event arrived', () => {
    const { hook, watch } = bench();
    hook('SessionStart');
    expect(watch.lastEventAt()).toBe('2026-11-25T12:00:00.000Z');
  });
});

describe('a session the person stops with Esc, which sends no hook', () => {
  it('Esc on a permission prompt leaves waiting once Claude Code went idle, and nobody is called', () => {
    const { watch, hook, session, called, claudeCode, pass, runScheduled, presenceAsked } = bench();
    hook('UserPromptSubmit', { prompt: 'Apaga o build' });
    hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm -rf dist' } });
    expect(session()?.state).toBe('waiting');
    pass(3000);
    claudeCode('idle');
    pass(IDLE_WITHOUT_A_HOOK_WAIT_MS - 1);
    watch.checkPresence();
    expect(session()?.state).toBe('waiting');
    pass(1);
    watch.checkPresence();
    expect(session()).toMatchObject({ state: 'idle', waiting: null });
    runScheduled();
    expect(called).toEqual([]);
    expect(presenceAsked.at(-1)).toEqual({ configDirectory: null, pid: PID, sessionId: 't1' });
  });

  it('an unanswered prompt still calls the person when Claude Code really waits', () => {
    const { hook, called, claudeCode, pass, runScheduled } = bench();
    hook('PermissionRequest', question);
    claudeCode('waiting');
    pass(WAIT_BEFORE_CALLING_MS);
    runScheduled();
    expect(called).toEqual(['p1']);
  });

  it('Esc before any answer leaves working once Claude Code went idle', () => {
    const { watch, hook, session, claudeCode, pass } = bench();
    hook('UserPromptSubmit', { prompt: 'tem 3 merge requests' });
    claudeCode('shell');
    pass(IDLE_WITHOUT_A_HOOK_WAIT_MS);
    watch.checkPresence();
    expect(session()?.state).toBe('idle');
  });

  it('a session that works, or an idle older than its last hook, stays as the hooks left it', () => {
    const { watch, hook, session, claudeCode, pass } = bench();
    claudeCode('idle');
    pass(1000);
    hook('UserPromptSubmit', { prompt: 'roda a prova' });
    pass(10 * MINUTE);
    watch.checkPresence();
    expect(session()?.state).toBe('working');
    claudeCode('busy');
    pass(10 * MINUTE);
    watch.checkPresence();
    expect(session()?.state).toBe('working');
  });
});

describe('how a wait of the session ended', () => {
  const asked = { tool_name: 'Bash', tool_input: { command: 'pnpm test' } };

  it('a permission the tool went on with ended allowed, read from the transcript of the session', () => {
    const { hook, session, transcriptsRoot, transcriptSays, answersAsked } = bench();
    const transcript = join(transcriptsRoot, 'shop', 't1.jsonl');
    hook('UserPromptSubmit', { prompt: 'roda os testes', transcript_path: transcript });
    hook('PermissionRequest', asked);
    transcriptSays('allowed');
    hook('PostToolBatch');
    expect(session()).toMatchObject({
      state: 'working',
      waiting: null,
      waitEnded: { kind: 'permission', outcome: 'allowed' },
    });
    expect(answersAsked).toEqual([
      { path: transcript, wait: { since: expect.any(String) as unknown, toolName: 'Bash' } },
    ]);
  });

  it('a permission the person refused ended refused, and one left by a stop or a new prompt ended left', () => {
    const { hook, session, transcriptSays, transcriptsRoot } = bench();
    hook('UserPromptSubmit', { prompt: 'x', transcript_path: join(transcriptsRoot, 't1.jsonl') });
    hook('PermissionRequest', asked);
    transcriptSays('refused');
    hook('PostToolBatch');
    expect(session()?.waitEnded).toMatchObject({ kind: 'permission', outcome: 'refused' });
    hook('PermissionRequest', { tool_name: 'ExitPlanMode', tool_input: {} });
    hook('Stop', { background_tasks: [] });
    expect(session()?.waitEnded).toMatchObject({ kind: 'plan', outcome: 'left' });
    hook('PermissionRequest', question);
    hook('UserPromptSubmit', { prompt: 'deixa' });
    expect(session()?.waitEnded).toMatchObject({ kind: 'question', outcome: 'left' });
  });

  it('a permission allowed for a long tool ends as soon as Claude Code works again, before the tool ends', () => {
    const { watch, hook, session, claudeCode, pass } = bench();
    hook('PermissionRequest', asked);
    claudeCode('waiting');
    pass(5000);
    claudeCode('busy');
    pass(ANSWERED_PROMPT_SETTLE_MS - 1);
    watch.checkPresence();
    expect(session()?.state).toBe('waiting');
    pass(1);
    watch.checkPresence();
    expect(session()).toMatchObject({
      state: 'working',
      waiting: null,
      waitEnded: { kind: 'permission', outcome: 'allowed' },
    });
  });

  it('a refusal the transcript shows is not taken for an approval when Claude Code works again', () => {
    const { watch, hook, session, claudeCode, pass, transcriptSays, transcriptsRoot } = bench();
    hook('UserPromptSubmit', { prompt: 'x', transcript_path: join(transcriptsRoot, 't1.jsonl') });
    hook('PermissionRequest', asked);
    pass(3000);
    claudeCode('busy');
    transcriptSays('refused');
    pass(ANSWERED_PROMPT_SETTLE_MS);
    watch.checkPresence();
    expect(session()?.waitEnded).toMatchObject({ outcome: 'refused' });
  });

  it('Esc on the prompt ends it left', () => {
    const { watch, hook, session, claudeCode, pass } = bench();
    hook('PermissionRequest', asked);
    pass(3000);
    claudeCode('idle');
    pass(IDLE_WITHOUT_A_HOOK_WAIT_MS);
    watch.checkPresence();
    expect(session()?.waitEnded).toMatchObject({ kind: 'permission', outcome: 'left' });
  });
});
