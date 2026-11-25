import { describe, expect, it } from 'vitest';
import { decideLink, HARDENED_WEB_PREFERENCES, mayLoad, mayUse } from './panelGuard.ts';
import { agentsAtWork, isRefusalOfTheService, panelCookie } from './panelSession.ts';
import { pathIn, searchPathFrom } from './searchPath.ts';
import { servicePlan } from './servicePlan.ts';
import { shellSettings, variablesIn } from './shellSettings.ts';
import { trayMenu, type TrayActions } from './trayMenu.ts';

const ORIGIN = 'http://127.0.0.1:4317';

describe('what the shell reads of the machine', () => {
  it('the data folder and the port come from the same places as the command line', () => {
    const files: Record<string, string> = {
      '/home/dev/.crowd-control/env':
        'CROWD_CONTROL_PORT=4400\nCROWD_CONTROL_PYTHON=/usr/bin/python3\nPATH=/evil\n# note\n',
    };
    const settings = shellSettings({}, '/home/dev', (path) => files[path] ?? '');
    expect(settings).toEqual({
      dataDirectory: '/home/dev/.crowd-control',
      port: 4400,
      origin: 'http://127.0.0.1:4400',
      serviceVariables: { CROWD_CONTROL_PORT: '4400', CROWD_CONTROL_PYTHON: '/usr/bin/python3' },
    });
  });

  it('what the environment says wins over the file, and a broken port falls back', () => {
    const settings = shellSettings(
      { CROWD_CONTROL_HOME: '/data', CROWD_CONTROL_PORT: 'many' },
      '/home/dev',
      () => 'CROWD_CONTROL_PORT=4400',
    );
    expect(settings.dataDirectory).toBe('/data');
    expect(settings.port).toBe(4317);
  });

  it('only the settings of the panel are read from the machine file', () => {
    expect(
      variablesIn('CROWD_CONTROL_X=1\nNODE_OPTIONS=--inspect\nexport CROWD_CONTROL_Y=2'),
    ).toEqual({ CROWD_CONTROL_X: '1' });
  });
});

describe('how the service is started', () => {
  const settings = {
    dataDirectory: '/data',
    port: 4317,
    origin: ORIGIN,
    serviceVariables: { CROWD_CONTROL_PYTHON: '/usr/bin/python3' },
  };
  const base = {
    resourcesDirectory: '/App/Resources',
    repositoryDirectory: '/repo',
    executable: '/App/MacOS/Crowd Control',
    node: '/usr/local/bin/node',
    settings,
    parentEnvironment: { HOME: '/home/dev', ELECTRON_ENABLE_LOGGING: '1', PATH: '/usr/bin' },
    searchPath: '/opt/homebrew/bin:/usr/bin',
  };

  it('in development it is the same service the command line starts, on its own node', () => {
    expect(servicePlan({ ...base, packaged: false })).toEqual({
      file: '/usr/local/bin/node',
      arguments: ['--import', 'tsx', 'src/main.ts'],
      directory: '/repo/apps/daemon',
      environment: {
        HOME: '/home/dev',
        PATH: '/opt/homebrew/bin:/usr/bin',
        CROWD_CONTROL_PYTHON: '/usr/bin/python3',
        CROWD_CONTROL_HOME: '/data',
        CROWD_CONTROL_PORT: '4317',
      },
    });
  });

  it('packaged, it is a separate process of the bundled service, with the bundled panel', () => {
    const plan = servicePlan({ ...base, packaged: true });
    expect(plan.file).toBe('/App/MacOS/Crowd Control');
    expect(plan.arguments).toEqual(['/App/Resources/service/dist/entry.js']);
    expect(plan.environment).toMatchObject({
      ELECTRON_RUN_AS_NODE: '1',
      CROWD_CONTROL_WEB_DIST: '/App/Resources/web',
    });
    expect(plan.environment).not.toHaveProperty('ELECTRON_ENABLE_LOGGING');
  });
});

describe('what the window may reach', () => {
  it.each([
    [`${ORIGIN}/sessions/s1`, 'panel'],
    ['https://example.test/pr/12', 'browser'],
    ['http://localhost:4317/', 'browser'],
    ['http://127.0.0.1:9999/', 'browser'],
    ['file:///etc/passwd', 'blocked'],
    ['javascript:alert(1)', 'blocked'],
    ['not an address', 'blocked'],
  ] as const)('%s opens in the %s', (address, decision) => {
    expect(decideLink(address, ORIGIN)).toBe(decision);
  });

  it.each([
    [`${ORIGIN}/api/workspace`, true],
    ['ws://127.0.0.1:4317/api/events?after=0', true],
    ['data:image/png;base64,AAAA', true],
    ['https://fonts.example/geist.woff2', false],
    ['http://127.0.0.1:5180/', false],
    ['ws://127.0.0.1:9999/', false],
    ['file:///Users/dev/.ssh/id_rsa', false],
  ] as const)('the panel loads %s: %s', (address, allowed) => {
    expect(mayLoad(address, ORIGIN)).toBe(allowed);
  });

  it('only the notifications and the copy of the panel are allowed, and only to the panel', () => {
    expect(mayUse('notifications', `${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(mayUse('clipboard-sanitized-write', `${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(mayUse('media', `${ORIGIN}/`, ORIGIN)).toBe(false);
    expect(mayUse('notifications', 'https://example.test/', ORIGIN)).toBe(false);
  });

  it('the page never reaches node, and runs in the sandbox, isolated', () => {
    expect(HARDENED_WEB_PREFERENCES).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
    });
  });
});

describe('the session of the window', () => {
  it('signs in with a cookie scripts cannot read, never with the token in the address', () => {
    expect(panelCookie(ORIGIN, 'token-1')).toEqual({
      url: ORIGIN,
      name: 'crowd_control_session',
      value: 'token-1',
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
    });
  });

  it('a service of the panel is told by its refusal to talk without the cookie', () => {
    expect(isRefusalOfTheService(401, { error: 'not_signed_in', message: 'x' })).toBe(true);
    expect(isRefusalOfTheService(200, { error: 'not_signed_in' })).toBe(false);
    expect(isRefusalOfTheService(401, 'Unauthorized')).toBe(false);
  });

  it('counts the agents that would stop with the service', () => {
    expect(
      agentsAtWork({
        sessions: { a: { state: 'working' }, b: { state: 'waiting' }, c: { state: 'idle' } },
      }),
    ).toBe(2);
    expect(agentsAtWork('broken')).toBe(0);
  });
});

describe('the search path of the service', () => {
  it('is the one of the login shell, after whatever the profile printed', () => {
    expect(pathIn('welcome!\n\ncrowd-control-path:/a:/b\n')).toBe('/a:/b');
    expect(pathIn('nothing here')).toBeNull();
  });

  it('without the login shell, the usual folders join the inherited ones', () => {
    expect(searchPathFrom(null, '/usr/bin:/custom')).toBe(
      '/usr/bin:/custom:/opt/homebrew/bin:/usr/local/bin:/bin:/usr/sbin:/sbin',
    );
    expect(searchPathFrom('/from/shell', '/usr/bin')).toBe('/from/shell');
  });
});

describe('the menu of the tray', () => {
  const calls: string[] = [];
  const actions: TrayActions = {
    openPanel: () => calls.push('open'),
    startService: () => calls.push('start'),
    stopService: () => calls.push('stop'),
    setOpenAtLogin: (open) => calls.push(`login:${String(open)}`),
    quit: () => calls.push('quit'),
  };
  const labels = (state: Parameters<typeof trayMenu>[0]['state']) =>
    trayMenu({ state, openAtLogin: false, canOpenAtLogin: true, actions }).map((item) => [
      item.label ?? '—',
      item.enabled ?? true,
    ]);

  it('with the service running it opens the panel and stops the service', () => {
    expect(labels('running')).toEqual([
      ['Serviço rodando', false],
      ['—', true],
      ['Abrir o painel', true],
      ['Parar o serviço', true],
      ['—', true],
      ['Abrir ao entrar no sistema', true],
      ['Sair', true],
    ]);
  });

  it('with the service stopped the panel cannot open, and the service can start', () => {
    expect(labels('stopped').slice(2, 4)).toEqual([
      ['Abrir o painel', false],
      ['Iniciar o serviço', true],
    ]);
  });

  it('a service started outside the app is used, and is not stopped from here', () => {
    expect(labels('adopted').slice(2, 4)).toEqual([
      ['Abrir o painel', true],
      ['Parar o serviço', false],
    ]);
  });

  it('while it starts nothing can be pressed twice', () => {
    expect(labels('starting').slice(2, 4)).toEqual([
      ['Abrir o painel', false],
      ['Iniciar o serviço', false],
    ]);
  });

  it('the start at login is a switch, and outside an installed app it stays off', () => {
    const items = trayMenu({ state: 'running', openAtLogin: true, canOpenAtLogin: false, actions });
    const login = items.find((item) => item.type === 'checkbox');
    expect(login).toMatchObject({ checked: true, enabled: false });
    login?.click?.();
    expect(calls).toContain('login:false');
  });
});
