import { GLASS_MATERIALS } from '@crowd-control/assistant-helper-client';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createEchoBrain, echoAnswer } from './echoBrain.ts';
import { LiveLog, median } from './liveLog.ts';
import {
  DEFAULT_DURATION_SECONDS,
  LIVE_USAGE,
  LiveOptionsError,
  parseLiveOptions,
} from './options.ts';
import {
  DENIED_LINE,
  DIALOG_LINE,
  ensureMicrophone,
  GRANTED_LINE,
  NOT_ASKING_LINE,
  TIMEOUT_LINE,
} from './permission.ts';
import { privateHome, serviceAddressOf, serviceEnvironment } from './service.ts';
import { ServiceFollower, SOUND_LEVEL } from './serviceLog.ts';
import { brainLine } from './session.ts';

describe('the live options', () => {
  it('default to the settings defaults, 3 minutes, the microphone and the widget', () => {
    expect(parseLiveOptions([])).toEqual({
      name: DEFAULT_ASSISTANT_SETTINGS.name,
      wakePhrases: DEFAULT_ASSISTANT_SETTINGS.wakePhrases,
      voice: DEFAULT_ASSISTANT_SETTINGS.voice,
      volume: 1,
      durationSeconds: DEFAULT_DURATION_SECONDS,
      microphone: true,
      window: 'widget',
      brain: 'echo',
      projectsFolder: null,
      projects: [],
      snapshots: false,
      helperBinary: null,
      glass: null,
    });
  });

  it('read every flag', () => {
    const options = parseLiveOptions([
      '--',
      '--name',
      'Vega',
      '--wake',
      'ei {nome}',
      '--wake',
      'olá {nome}',
      '--voice',
      'pf_dora',
      '--volume',
      '0.4',
      '--seconds',
      '20',
      '--no-microphone',
      '--window',
      'window',
      '--brain',
      'real',
      '--projects',
      '/projects',
      '--project',
      '/projects/one',
      '--project',
      '/projects/two',
      '--helper-binary',
      '/bin/helper',
      '--glass',
      'sidebar',
    ]);
    expect(options).toEqual({
      name: 'Vega',
      wakePhrases: ['ei {nome}', 'olá {nome}'],
      voice: 'pf_dora',
      volume: 0.4,
      durationSeconds: 20,
      microphone: false,
      window: 'window',
      brain: 'real',
      projectsFolder: '/projects',
      projects: ['/projects/one', '/projects/two'],
      snapshots: false,
      helperBinary: '/bin/helper',
      glass: 'sidebar',
    });
  });

  it.each([
    [['--bogus'], 'opção desconhecida: --bogus'],
    [['--name'], '--name precisa de um valor'],
    [['--name', '--seconds'], '--name precisa de um valor'],
    [['--brain', 'model'], '--brain aceita echo ou real'],
    [['--window', 'none', '--snapshots'], '--snapshots precisa de uma janela'],
    [['--name', '  '], '--name não pode ser vazio'],
    [['--wake', 'ei Vega'], '--wake precisa de {nome} na frase'],
    [['--volume', '2'], '--volume precisa de um número entre 0 e 1'],
    [['--seconds', 'muito'], '--seconds precisa de um número entre 1 e 3600'],
    [['--window', 'popup'], '--window aceita widget, window ou none'],
  ])('refuse %j', (argv, message) => {
    expect(() => parseLiveOptions(argv)).toThrow(new LiveOptionsError(message));
  });

  it('snapshots ask for the window', () => {
    expect(parseLiveOptions(['--snapshots']).snapshots).toBe(true);
  });

  it('the glass is one of the listed materials, and the usage lists them', () => {
    expect(parseLiveOptions(['--glass', 'popover']).glass).toBe('popover');
    expect(() => parseLiveOptions(['--glass', 'windowBackground'])).toThrow(LiveOptionsError);
    for (const material of GLASS_MATERIALS) expect(LIVE_USAGE).toContain(material);
  });
});

describe('the echo brain', () => {
  it('repeats what it understood, with the corrected English terms once each', () => {
    expect(echoAnswer('abre o work flow loop.', [])).toBe('Entendi: abre o work flow loop.');
    expect(
      echoAnswer('roda o workflow-loop e o deploy', [
        { heard: 'work flow loop', term: 'workflow-loop' },
        { heard: 'diploi', term: 'deploy' },
        { heard: 'deplói', term: 'deploy' },
      ]),
    ).toBe('Entendi: roda o workflow-loop e o deploy. Termos em inglês: workflow-loop, deploy.');
    expect(echoAnswer('  ', [])).toBe('Não entendi nada.');
  });

  it('answers a turn at once with one piece and done', async () => {
    const brain = createEchoBrain(() => [{ heard: 'merdj', term: 'merge' }]);
    const events: unknown[] = [];
    const leave = brain.listen((event) => events.push(event));
    brain.send({
      turnId: 't1',
      text: 'faz o merge',
      name: 'Vega',
      model: 'sonnet',
      persona: { prompt: '', honesty: 90, humor: 75 },
    });
    brain.interrupt('t1');
    await Promise.resolve();
    expect(events).toEqual([
      { kind: 'piece', turnId: 't1', text: 'Entendi: faz o merge. Termos em inglês: merge.' },
      { kind: 'done', turnId: 't1', waitsForYou: false },
    ]);
    leave();
  });
});

describe('the live log', () => {
  const recorded = () => {
    const lines: Record<string, unknown>[] = [];
    let time = Date.UTC(2026, 10, 28, 12);
    const log = new LiveLog(
      (line) => lines.push(JSON.parse(line) as Record<string, unknown>),
      () => time,
    );
    return { lines, log, advance: (ms: number) => (time += ms) };
  };

  it('writes one JSON line per entry, with the time and the kind', () => {
    const { lines, log } = recorded();
    log.entry('wake', { phrase: 'ei Vega', text: 'ei vega', confidence: 0.9 });
    expect(lines).toEqual([
      {
        at: '2026-11-28T12:00:00.000Z',
        kind: 'wake',
        phrase: 'ei Vega',
        text: 'ei vega',
        confidence: 0.9,
      },
    ]);
  });

  it('summarizes the levels once a second', () => {
    const { lines, log, advance } = recorded();
    log.levels(0.1, 0);
    advance(500);
    log.levels(0.3, 0.2);
    advance(600);
    log.levels(0.5, 0.5);
    expect(lines).toEqual([
      {
        at: '2026-11-28T12:00:01.100Z',
        kind: 'levels',
        inputMean: 0.2,
        inputMax: 0.3,
        outputMean: 0.1,
        outputMax: 0.2,
      },
    ]);
  });

  it('says how fast the assistant ducked and stopped after a speech over it, once each', () => {
    const { lines, log, advance } = recorded();
    log.command('duck');
    log.overAssistant({ speechId: 's1' });
    advance(40);
    log.command('duck');
    advance(200);
    log.command('stop_speaking');
    log.command('duck');
    log.command('speak', { speechId: 's2', text: 'Oi.' });
    expect(lines.map((line) => [line.kind, line.command ?? null, line.afterMs ?? null])).toEqual([
      ['speech.overAssistant', null, null],
      ['overlap.reaction', 'duck', 40],
      ['overlap.reaction', 'stop_speaking', 240],
      ['spoke', null, null],
    ]);
  });

  it('ends with the counts, the answers and their median', () => {
    const { lines, log } = recorded();
    log.levels(0.1, 0.1);
    log.entry('wake');
    log.entry('wake');
    log.answerDelay(900, { speech: 'a' });
    log.answerDelay(1100);
    log.answerDelay(2000);
    log.summary({ memoryMb: { helper: 11 } });
    const summary = lines.at(-1);
    expect(lines.at(-2)?.kind).toBe('levels');
    expect(summary).toMatchObject({
      kind: 'summary',
      counts: { 'answer.delay': 3, wake: 2 },
      answers: 3,
      medianSpeechEndToAnswerMs: 1100,
      memoryMb: { helper: 11 },
    });
  });

  it('a median of nothing is null, and of an even list is the middle mean', () => {
    expect(median([])).toBeNull();
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

class PermissionHelper {
  readonly asked: string[] = [];

  constructor(private readonly statuses: string[]) {}

  command(name: string): Promise<never> {
    this.asked.push(name);
    if (name === 'permissions.request') return Promise.reject(new Error('timed out'));
    const microphone = this.statuses.length > 1 ? this.statuses.shift() : this.statuses[0];
    return Promise.resolve({ microphone } as never);
  }
}

async function decide(statuses: string[], waitMs = 2_000, mayAsk = true) {
  const helper = new PermissionHelper(statuses);
  const printed: string[] = [];
  let time = 0;
  const decision = await ensureMicrophone(helper, {
    io: {
      print: (line) => printed.push(line),
      sleep: (ms) => {
        time += ms;
        return Promise.resolve();
      },
      now: () => time,
    },
    waitMs,
    mayAsk,
  });
  return { decision, printed, asked: helper.asked };
}

describe('the microphone permission', () => {
  it('a granted microphone asks nothing', async () => {
    expect(await decide(['granted'])).toEqual({
      decision: 'granted',
      printed: [],
      asked: ['permissions.status'],
    });
  });

  it('a denied microphone never shows the dialog and goes on without it', async () => {
    expect(await decide(['denied'])).toEqual({
      decision: 'denied',
      printed: [DENIED_LINE],
      asked: ['permissions.status'],
    });
  });

  it('an open question tells the person what to click, asks, and waits for the grant', async () => {
    const result = await decide(['notDetermined', 'notDetermined', 'granted']);
    expect(result.decision).toBe('granted');
    expect(result.printed).toEqual([DIALOG_LINE, GRANTED_LINE]);
    expect(result.asked).toEqual([
      'permissions.status',
      'permissions.request',
      'permissions.status',
      'permissions.status',
    ]);
  });

  it('a refusal in the dialog goes on without the microphone', async () => {
    expect((await decide(['notDetermined', 'denied'])).decision).toBe('denied');
  });

  it('a process that may not ask never shows the dialog', async () => {
    expect(await decide(['notDetermined'], 2_000, false)).toEqual({
      decision: 'denied',
      printed: [NOT_ASKING_LINE],
      asked: ['permissions.status'],
    });
  });

  it('nobody answering ends in a timeout', async () => {
    const result = await decide(['notDetermined'], 1_000);
    expect(result.decision).toBe('timeout');
    expect(result.printed).toEqual([DIALOG_LINE, TIMEOUT_LINE]);
  });
});

describe('the private service', () => {
  const plan = {
    repository: '/repo',
    dataFolder: '/private/data',
    port: 50_123,
    brain: 'echo' as const,
    projectsFolder: '/private/data/projects',
    helperBinary: '/build/helper',
    ownerPid: 777,
  };

  it('runs in native mode on its own port and folder, with the echo brain and no account of the person', () => {
    const environment = serviceEnvironment(plan, {
      PATH: '/bin',
      CROWD_CONTROL_DEV_ORIGINS: 'http://elsewhere',
      CROWD_CONTROL_WEB_DIST: '/other/dist',
    });
    expect(environment).toMatchObject({
      PATH: '/bin',
      CROWD_CONTROL_PORT: '50123',
      CROWD_CONTROL_HOME: '/private/data',
      CROWD_CONTROL_ENGINE: 'scripted',
      CROWD_CONTROL_ASSISTANT: 'native',
      CROWD_CONTROL_ASSISTANT_BRAIN: 'echo',
      CROWD_CONTROL_ASSISTANT_HOME: '/private/data/assistant-home',
      CROWD_CONTROL_BROWSE_ROOT: '/private/data/projects',
      CROWD_CONTROL_SYSTEM_ALERTS: 'off',
      CROWD_CONTROL_SOURCE_WATCH: 'off',
      CROWD_CONTROL_HELPER_BINARY: '/build/helper',
      CROWD_CONTROL_HELPER_WINDOW_STATE: '/repo/.local/assistant-live/window.json',
      CROWD_CONTROL_OWNER_PID: '777',
      CLAUDE_CONFIG_DIR: '/private/data/claude',
    });
    expect(environment).not.toHaveProperty('CROWD_CONTROL_DEV_ORIGINS');
    expect(environment).not.toHaveProperty('CROWD_CONTROL_WEB_DIST');
  });

  it('with the real brain keeps the account in use and reads the projects folder it was given', () => {
    const environment = serviceEnvironment(
      { ...plan, brain: 'real', projectsFolder: '/Users/someone/dev', helperBinary: null },
      { CLAUDE_CONFIG_DIR: '/Users/someone/.claude' },
    );
    expect(environment).toMatchObject({
      CROWD_CONTROL_ASSISTANT_BRAIN: 'real',
      CROWD_CONTROL_BROWSE_ROOT: '/Users/someone/dev',
      CROWD_CONTROL_ASSISTANT_HOME: privateHome('/private/data'),
      CROWD_CONTROL_HELPER_BINARY: '',
      CLAUDE_CONFIG_DIR: '/Users/someone/.claude',
    });
  });

  it('reads the address and the token from the line the service prints', () => {
    expect(serviceAddressOf('Open: http://127.0.0.1:50123/auth?token=abc123')).toEqual({
      origin: 'http://127.0.0.1:50123',
      token: 'abc123',
    });
    expect(serviceAddressOf('Crowd Control is running (engine: scripted).')).toBeNull();
  });

  it('says which brain is in use, and for the real one the account and the model', () => {
    expect(brainLine({ brain: 'echo' }, '/c')).toBe(
      'Cérebro: eco. O assistente repete o que ouviu, sem modelo.',
    );
    expect(brainLine({ brain: 'real' }, '/Users/someone/.claude')).toBe(
      `Cérebro: o Claude Code real, com a conta em uso (/Users/someone/.claude) e o modelo ${DEFAULT_ASSISTANT_SETTINGS.model}. Cada turno gasta o plano dessa conta.`,
    );
  });
});

describe('following the service', () => {
  const followed = () => {
    const lines: Record<string, unknown>[] = [];
    let time = Date.UTC(2026, 10, 28, 12);
    const log = new LiveLog(
      (line) => lines.push(JSON.parse(line) as Record<string, unknown>),
      () => time,
    );
    const follower = new ServiceFollower(log, () => time);
    return { lines, follower, advance: (ms: number) => (time += ms) };
  };
  const status = (state: string, reason: string | null = null) => ({
    type: 'assistant.status_changed',
    payload: {
      status: {
        state,
        reason,
        muted: false,
        microphoneOpen: true,
        conversation: 'open',
        window: { visible: true, mode: 'widget', fullScreen: false, size: null },
      },
    },
  });
  const kinds = (lines: Record<string, unknown>[]) => lines.map((line) => line.kind);

  it('the voice is settled only after it started and left voice_starting', () => {
    const { follower } = followed();
    follower.event(status('idle'));
    expect(follower.voiceSettled).toBe(false);
    follower.event(status('unavailable', 'voice_starting'));
    expect(follower.voiceSettled).toBe(false);
    follower.event(status('idle'));
    expect(follower.voiceSettled).toBe(true);
  });

  it('logs each status and the time from thinking to the first spoken sentence of each turn', () => {
    const { lines, follower, advance } = followed();
    follower.event(status('listening'));
    follower.event(status('thinking'));
    advance(1400);
    follower.event(status('speaking'));
    follower.event(status('speaking'));
    follower.event(status('idle'));
    follower.event(status('speaking'));
    expect(lines.find((line) => line.kind === 'turn.firstSentence')).toMatchObject({ ms: 1400 });
    expect(lines.find((line) => line.kind === 'status')).toMatchObject({ conversation: 'open' });
    expect(kinds(lines).filter((kind) => kind === 'turn.firstSentence')).toHaveLength(1);
    expect(follower.assistantSpoke).toBe(true);
    expect(follower.summary()).toMatchObject({ turns: 1, medianFirstSentenceMs: 1400 });
  });

  it('with several windows, keeps only the face in front, and takes its status when the front moves', () => {
    const { lines, follower } = followed();
    const ofWindow = (event: ReturnType<typeof status>, folder: string) => ({
      ...event,
      payload: { ...event.payload, folder },
    });
    follower.event(status('idle'));
    follower.event({ type: 'assistant.front_window_changed', payload: { folder: '/dev/shop' } });
    follower.event(ofWindow(status('listening'), '/dev/shop'));
    follower.event(ofWindow(status('thinking'), '/dev/blog'));
    follower.event({
      type: 'assistant.caption',
      payload: {
        caption: { role: 'assistant', text: 'Do blog.', outcome: 'done', cut: false },
        folder: '/dev/blog',
      },
    });
    expect(follower.status?.state).toBe('listening');
    expect(lines.some((line) => line.kind === 'caption')).toBe(false);
    follower.event({ type: 'assistant.front_window_changed', payload: { folder: '/dev/blog' } });
    expect(follower.status?.state).toBe('thinking');
  });

  it('keeps the captions with who spoke and how it ended', () => {
    const { lines, follower } = followed();
    follower.event({
      type: 'assistant.caption',
      payload: {
        caption: { role: 'assistant', text: 'O deploy passou.', outcome: 'spoken', cut: false },
      },
    });
    expect(lines[0]).toMatchObject({
      kind: 'caption',
      role: 'assistant',
      text: 'O deploy passou.',
      outcome: 'spoken',
    });
  });

  it('logs the items the gate held and how each was answered', () => {
    const { lines, follower } = followed();
    follower.event({
      type: 'assistant.gate.proposed',
      payload: {
        item: { id: 'i1', toolName: 'merge', gateClass: 'confirm', summary: 'Mesclar o PR 12' },
      },
    });
    follower.event({
      type: 'assistant.gate.decided',
      payload: { itemId: 'i1', decision: 'approved', source: 'microphone' },
    });
    follower.event({ type: 'assistant.gate.executed', payload: { itemId: 'i1' } });
    follower.event({ type: 'assistant.gate.expired', payload: { itemId: 'other' } });
    follower.event({
      type: 'assistant.gate.refused',
      payload: { itemId: null, summary: 'Abrir o Slack', reason: 'no_executor' },
    });
    expect(lines.map(({ at: _at, ...rest }) => rest)).toEqual([
      {
        kind: 'item.held',
        itemId: 'i1',
        toolName: 'merge',
        gateClass: 'confirm',
        summary: 'Mesclar o PR 12',
      },
      {
        kind: 'item.answered',
        itemId: 'i1',
        summary: 'Mesclar o PR 12',
        decision: 'approved',
        source: 'microphone',
      },
      { kind: 'item.executed', itemId: 'i1', summary: 'Mesclar o PR 12' },
      { kind: 'item.expired', itemId: 'other', summary: null },
      { kind: 'item.refused', itemId: null, summary: 'Abrir o Slack', reason: 'no_executor' },
    ]);
    expect(follower.summary()).toMatchObject({
      items: { proposed: 1, answered: 1, executed: 1, expired: 1, refused: 1 },
    });
  });

  it('an answer to an item it never saw keeps the answer without a summary', () => {
    const { lines, follower } = followed();
    follower.event({
      type: 'assistant.gate.decided',
      payload: { itemId: 'x', decision: 'denied', source: 'click' },
    });
    expect(lines[0]).toMatchObject({ kind: 'item.answered', summary: null, decision: 'denied' });
  });

  it('other events of the assistant are named, and anything else is ignored', () => {
    const { lines, follower } = followed();
    follower.event({ type: 'assistant.persona_loaded', payload: {} });
    follower.event({ type: 'workspace.settings_changed', payload: {} });
    follower.event('not an event');
    follower.event({ type: 'assistant.caption' });
    expect(lines.map(({ at: _at, ...rest }) => rest)).toEqual([
      { kind: 'service.event', type: 'assistant.persona_loaded' },
    ]);
  });

  it('the microphone counts as live only on sound above the floor, and a silent one is seen in the status', () => {
    const { lines, follower } = followed();
    follower.levels({ input: 0, output: 0 });
    follower.levels({ input: SOUND_LEVEL, output: 0.2 });
    expect(follower.soundHeard).toBe(false);
    follower.levels({ input: SOUND_LEVEL * 2, output: 0 });
    follower.levels({ input: 'loud' });
    expect(follower.soundHeard).toBe(true);
    expect(follower.maximumOutput).toBeCloseTo(0.2);
    expect(kinds(lines)).toEqual(['microphone.sound']);
    expect(follower.microphoneSilent).toBe(false);
    follower.event(status('unavailable', 'microphone_silent'));
    expect(follower.microphoneSilent).toBe(true);
    expect(follower.status?.reason).toBe('microphone_silent');
  });

  it('sums the tokens and the cost each turn reported, and keeps the other service lines', () => {
    const { lines, follower } = followed();
    const report = {
      isError: false,
      durationMs: 900,
      inputTokens: 1000,
      outputTokens: 50,
      cacheReadTokens: 20_000,
      cacheCreationTokens: 10,
      costUsd: 0.0123456789,
    };
    follower.stderr(`assistant.turn ${JSON.stringify(report)}`);
    follower.stderr(`assistant.turn ${JSON.stringify({ ...report, costUsd: 0.01 })}`);
    follower.stderr('The assistant voice could not do window: busy');
    expect(kinds(lines)).toEqual(['turn.cost', 'turn.cost', 'service.log']);
    expect(follower.summary()).toMatchObject({
      brainTurns: 2,
      tokens: { input: 2000, output: 100, cacheRead: 40_000, cacheCreation: 20 },
      costUsd: 0.022346,
    });
  });
});
