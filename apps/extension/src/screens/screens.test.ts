import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  embeddedUrl,
  type Screen,
  screenPath,
  screenTitle,
  terminalAskedBy,
  terminalRequestOf,
  themeOfColorKind,
  webviewHtml,
} from './screens.ts';
import { missingInSetup } from './setup-needs.ts';
import { closeBodyOf, openingShellArgs } from './terminal-opening.ts';

const ORIGIN = 'http://127.0.0.1:4341';

describe('the address of each screen', () => {
  const cases: [Screen, string, string][] = [
    [{ kind: 'loops', projectId: 'p 1' }, '/projects/p%201/loops', 'Loops: Loja'],
    [
      { kind: 'loop', projectId: 'p1', scope: 'epic/9' },
      '/projects/p1/loops/epic%2F9',
      'Loop epic/9: Loja',
    ],
    [
      { kind: 'project_setup', projectId: 'p1' },
      '/projects/p1/setup',
      'Configuração do projeto: Loja',
    ],
    [{ kind: 'adapter', projectId: 'p1' }, '/projects/p1/adapter', 'Adaptador: Loja'],
    [{ kind: 'machine' }, '/setup', 'Configuração da máquina'],
    [{ kind: 'accounts' }, '/accounts', 'Contas do Claude'],
    [{ kind: 'settings' }, '/settings', 'Ajustes'],
    [{ kind: 'observation' }, '/observation', 'Sessões do terminal'],
    [{ kind: 'assistant' }, '/assistant', 'Assistente'],
  ];

  it.each(cases)('%j is %s', (screen, path, title) => {
    expect(screenPath(screen)).toBe(path);
    expect(screenTitle(screen, 'Loja')).toBe(title);
  });

  it('names a project screen without the project when it is not known', () => {
    expect(screenTitle({ kind: 'adapter', projectId: 'gone' }, null)).toBe('Adaptador');
  });
});

describe('the theme of the embedded screen', () => {
  it('is light for the light themes of VS Code, and dark for the others', () => {
    expect(themeOfColorKind(1)).toBe('light');
    expect(themeOfColorKind(4)).toBe('light');
    expect(themeOfColorKind(2)).toBe('dark');
    expect(themeOfColorKind(3)).toBe('dark');
  });
});

describe('the address the panel loads', () => {
  it('carries the theme in the query and the token only in the fragment', () => {
    const url = embeddedUrl({
      origin: ORIGIN,
      screen: { kind: 'loop', projectId: 'p1', scope: 'epic-9' },
      theme: 'light',
      token: 'a+b/c=',
    });
    expect(url).toBe(
      'http://127.0.0.1:4341/projects/p1/loops/epic-9?theme=light#token=a%2Bb%2Fc%3D',
    );
    const parsed = new URL(url);
    expect(parsed.search).not.toContain('token');
  });

  it('the face of a window carries the folder of that window, so it shows its own assistant', () => {
    const url = new URL(
      embeddedUrl({
        origin: ORIGIN,
        screen: { kind: 'assistant' },
        theme: 'dark',
        token: 't',
        faceFolder: '/dev/my shop',
      }),
    );
    expect(url.searchParams.get('folder')).toBe('/dev/my shop');
  });
});

describe('a terminal asked by the embedded page', () => {
  const asked = (origin: unknown, data: unknown) => terminalAskedBy({ origin, data }, ORIGIN);

  it('is accepted only from the service origin, with the message of the screens', () => {
    expect(asked(ORIGIN, { type: 'crowd-control:open-terminal', terminalId: 'term-1_a' })).toBe(
      'term-1_a',
    );
  });

  it('is refused from another origin, with another shape, or with an odd id', () => {
    const message = { type: 'crowd-control:open-terminal', terminalId: 'term-1' };
    expect(asked('http://127.0.0.1:9999', message)).toBeNull();
    expect(asked('vscode-webview://abc', message)).toBeNull();
    expect(asked(ORIGIN, null)).toBeNull();
    expect(asked(ORIGIN, 'crowd-control:open-terminal')).toBeNull();
    expect(asked(ORIGIN, { type: 'crowd-control:run', terminalId: 'term-1' })).toBeNull();
    expect(asked(ORIGIN, { type: 'crowd-control:open-terminal', terminalId: 7 })).toBeNull();
    expect(
      asked(ORIGIN, { type: 'crowd-control:open-terminal', terminalId: 'rm -rf /' }),
    ).toBeNull();
    expect(asked(ORIGIN, { type: 'crowd-control:open-terminal', terminalId: '' })).toBeNull();
    expect(terminalAskedBy(null, ORIGIN)).toBeNull();
    expect(terminalAskedBy('message', ORIGIN)).toBeNull();
  });

  it('the face can also ask to show the terminal of the conversation, never to open it that way', () => {
    const show = { type: 'crowd-control:show-terminal', terminalId: 'term-1' };
    expect(terminalRequestOf({ origin: ORIGIN, data: show }, ORIGIN)).toEqual({
      kind: 'show',
      terminalId: 'term-1',
    });
    expect(asked(ORIGIN, show)).toBeNull();
    expect(terminalRequestOf({ origin: 'http://x', data: show }, ORIGIN)).toBeNull();
  });
});

describe('the page of the panel', () => {
  const html = webviewHtml({
    origin: ORIGIN,
    frameUrl: `${ORIGIN}/accounts?theme=dark#token=t"<x>&y`,
    nonce: 'n0nce',
    title: 'Contas "do" Claude',
    theme: 'dark',
  });

  it('frames only the service, and runs only scripts with its nonce', () => {
    expect(html).toContain(
      `content="default-src 'none'; frame-src ${ORIGIN}; script-src 'nonce-n0nce'; style-src 'nonce-n0nce'"`,
    );
    expect(html).toContain('<script nonce="n0nce">');
    expect(html).toContain('<style nonce="n0nce">');
  });

  it('escapes what goes inside attributes', () => {
    expect(html).toContain('title="Contas &quot;do&quot; Claude"');
  });

  it('lets the background of the view show through, with the frame in the same color scheme as the screen', () => {
    expect(html).toContain('background:transparent');
    expect(html).toContain('iframe{color-scheme:dark}');
    const light = webviewHtml({
      origin: ORIGIN,
      frameUrl: ORIGIN,
      nonce: 'n',
      title: 't',
      theme: 'light',
    });
    expect(light).toContain('iframe{color-scheme:light}');
  });

  function runPage(page: string, webviewOrigin: string) {
    const script = /<script nonce="n0nce">([\s\S]*)<\/script>/u.exec(page)?.[1] ?? '';
    const frame = { src: '' };
    const relayed: unknown[] = [];
    const listeners: ((event: { origin: string; data: unknown }) => void)[] = [];
    // eslint-disable-next-line sonarjs/code-eval -- the test runs the panel's own script, with fakes, to prove what it does
    runInNewContext(script, {
      URL,
      acquireVsCodeApi: () => ({ postMessage: (message: unknown) => relayed.push(message) }),
      document: { getElementById: (id: string) => (id === 'screen' ? frame : null) },
      window: {
        location: { origin: webviewOrigin },
        addEventListener: (_type: string, listener: (typeof listeners)[number]) =>
          listeners.push(listener),
      },
    });
    const send = (event: { origin: string; data: unknown }) => {
      for (const listener of listeners) listener(event);
    };
    return { frame, relayed, send };
  }

  it('loads the screen with the panel origin, so the screen posts only to it, and keeps the token', () => {
    const { frame } = runPage(html, 'vscode-webview://panel-1');
    const loaded = new URL(frame.src);
    expect(loaded.origin).toBe(ORIGIN);
    expect(loaded.searchParams.get('embedder')).toBe('vscode-webview://panel-1');
    expect(loaded.searchParams.get('theme')).toBe('dark');
    expect(new URLSearchParams(loaded.hash.slice(1)).get('token')).toBe('t"<x>');
  });

  it('a frame address cannot close the script', () => {
    const page = webviewHtml({
      origin: ORIGIN,
      frameUrl: `${ORIGIN}/accounts#token=</script><script>`,
      nonce: 'n0nce',
      title: 'Contas',
      theme: 'dark',
    });
    expect(page.match(/<\/script>/gu)).toHaveLength(1);
    expect(new URL(runPage(page, 'vscode-webview://p').frame.src).hash).toContain('%3C/script%3E');
  });

  it('relays to the extension only what the service origin sent', () => {
    const { relayed, send } = runPage(html, 'vscode-webview://panel-1');
    send({ origin: 'http://elsewhere', data: { type: 'x' } });
    send({ origin: ORIGIN, data: { type: 'y' } });
    expect(relayed).toEqual([{ origin: ORIGIN, data: { type: 'y' } }]);
  });

  it('relays to the extension only the messages that come from the service origin', () => {
    expect(html).toContain(`const serviceOrigin = "${ORIGIN}";`);
    expect(html).toContain('if (event.origin !== serviceOrigin) return;');
  });
});

describe('how a terminal opened for the service ended', () => {
  it('is the exit code when the command ended, and panel_closed otherwise', () => {
    expect(closeBodyOf({ code: 0, reason: 2 })).toEqual({ end: 'exited', exitCode: 0 });
    expect(closeBodyOf({ code: undefined, reason: 2 })).toEqual({ end: 'exited', exitCode: null });
    expect(closeBodyOf({ code: undefined, reason: 3 })).toEqual({ end: 'panel_closed' });
    expect(closeBodyOf(undefined)).toEqual({ end: 'panel_closed' });
  });

  it('runs the command of the service through the shell, as given', () => {
    expect(openingShellArgs("CLAUDE_CONFIG_DIR='/a b' claude")).toEqual([
      '-c',
      "CLAUDE_CONFIG_DIR='/a b' claude",
    ]);
  });
});

describe('a setup check that needs the person', () => {
  const report = {
    checkedAt: '2026-11-27T12:00:00.000Z',
    missingRequired: ['java 21'],
    missingOptional: ['docker'],
    missingKeys: ['BOARD_API_TOKEN'],
    presentKeys: [],
    fixes: {},
    keysFile: null,
  };

  it('counts what is required and the keys, not what is optional', () => {
    expect(missingInSetup({ available: true, report })).toBe(2);
    expect(
      missingInSetup({
        available: true,
        report: { ...report, missingRequired: [], missingKeys: [] },
      }),
    ).toBe(0);
    expect(missingInSetup({ available: false, report: null })).toBe(0);
    expect(missingInSetup({ available: true, report: null })).toBe(0);
  });
});
