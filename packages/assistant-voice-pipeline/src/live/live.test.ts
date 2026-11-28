import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createEchoBrain, echoAnswer } from './echoBrain.ts';
import { LiveLog, median } from './liveLog.ts';
import { DEFAULT_DURATION_SECONDS, LiveOptionsError, parseLiveOptions } from './options.ts';
import { liveMenu, livePage, PASS_CLICKS_ID } from './page.ts';
import {
  DENIED_LINE,
  DIALOG_LINE,
  ensureMicrophone,
  GRANTED_LINE,
  NOT_ASKING_LINE,
  TIMEOUT_LINE,
} from './permission.ts';
import { findServiceFacePage, serviceDataFolder } from './servicePage.ts';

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
      say: null,
      page: null,
      modelsDirectory: null,
      helperBinary: null,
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
      '--say',
      'O deploy passou.',
      '--page',
      'http://127.0.0.1:4317/assistant?surface=widget',
      '--models',
      '/models',
      '--helper-binary',
      '/bin/helper',
    ]);
    expect(options).toEqual({
      name: 'Vega',
      wakePhrases: ['ei {nome}', 'olá {nome}'],
      voice: 'pf_dora',
      volume: 0.4,
      durationSeconds: 20,
      microphone: false,
      window: 'window',
      say: 'O deploy passou.',
      page: 'http://127.0.0.1:4317/assistant?surface=widget',
      modelsDirectory: '/models',
      helperBinary: '/bin/helper',
    });
  });

  it.each([
    [['--bogus'], 'opção desconhecida: --bogus'],
    [['--name'], '--name precisa de um valor'],
    [['--name', '--say'], '--name precisa de um valor'],
    [['--name', '  '], '--name não pode ser vazio'],
    [['--wake', 'ei Vega'], '--wake precisa de {nome} na frase'],
    [['--volume', '2'], '--volume precisa de um número entre 0 e 1'],
    [['--seconds', 'muito'], '--seconds precisa de um número entre 1 e 3600'],
    [['--window', 'popup'], '--window aceita widget, window ou none'],
  ])('refuse %j', (argv, message) => {
    expect(() => parseLiveOptions(argv)).toThrow(new LiveOptionsError(message));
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

describe('the window menu and page', () => {
  it('lists the window actions in Portuguese, with the click switch that follows its state', () => {
    expect(liveMenu(false).map((item) => ('label' in item ? item.label : '—'))).toEqual([
      'Maximizar',
      'Tela cheia',
      'Tamanho compacto',
      'Sempre na frente',
      'Deixar os cliques passarem',
      '—',
      'Ocultar',
    ]);
    expect(liveMenu(true).find((item) => 'id' in item && item.id === PASS_CLICKS_ID)).toMatchObject(
      { checked: true },
    );
  });

  it('the page takes the token from the fragment and never shows markup from the name', () => {
    const page = livePage('Vega <b>');
    expect(page).toContain('<title>Vega b</title>');
    expect(page).toContain('location.hash.slice(1)');
    expect(page).toContain("'Bearer ' + token");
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
  const decision = await ensureMicrophone(
    helper,
    {
      print: (line) => printed.push(line),
      sleep: (ms) => {
        time += ms;
        return Promise.resolve();
      },
      now: () => time,
    },
    waitMs,
    mayAsk,
  );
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

describe('the service face page', () => {
  const files = (entries: Record<string, string>) => ({
    readText: (path: string) => entries[path] ?? null,
    isRunning: (pid: number) => pid === 41,
  });

  it('a running service gives its face page with the widget surface and its token', () => {
    expect(
      findServiceFacePage(
        '/data',
        files({
          '/data/service.json': JSON.stringify({
            pid: 41,
            port: 4317,
            startedAt: '2026-11-28T12:00:00Z',
          }),
          '/data/token': 'abc\n',
        }),
      ),
    ).toEqual({ url: 'http://127.0.0.1:4317/assistant?surface=widget', token: 'abc' });
  });

  it.each([
    ['no service file', { '/data/token': 'abc' }],
    ['no token', { '/data/service.json': JSON.stringify({ pid: 41, port: 4317, startedAt: 'x' }) }],
    ['a broken service file', { '/data/service.json': '{', '/data/token': 'abc' }],
    ['a record of another shape', { '/data/service.json': '{"pid":"x"}', '/data/token': 'abc' }],
    [
      'a service that is not running',
      {
        '/data/service.json': JSON.stringify({ pid: 7, port: 4317, startedAt: 'x' }),
        '/data/token': 'abc',
      },
    ],
  ])('%s gives no page', (_name, entries) => {
    expect(findServiceFacePage('/data', files(entries))).toBeNull();
  });

  it('the data folder follows CROWD_CONTROL_HOME', () => {
    expect(serviceDataFolder({ CROWD_CONTROL_HOME: '/elsewhere' })).toBe('/elsewhere');
    expect(serviceDataFolder({}).endsWith('/.crowd-control')).toBe(true);
  });
});
