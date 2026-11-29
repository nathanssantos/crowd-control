import { describe, expect, it } from 'vitest';
import { createDesktop, DesktopError } from './desktop.ts';
import { FakeHelper } from './testing-fakes.ts';

const WINDOWS = {
  windows: [
    {
      windowId: 41,
      layer: 0,
      pid: 900,
      app: 'Safari',
      bundleId: 'com.apple.Safari',
      title: 'YouTube',
      bounds: { x: 0, y: 0, width: 1, height: 1 },
    },
    {
      windowId: 42,
      layer: 0,
      pid: 901,
      app: null,
      bundleId: null,
      title: null,
      bounds: { x: 0, y: 0, width: 1, height: 1 },
    },
  ],
  titlesNeed: 'screenRecording',
  screenRecording: 'granted',
};

function helperWithWindows(): FakeHelper {
  const helper = new FakeHelper();
  helper.results.set('window.list', WINDOWS);
  return helper;
}

describe('the desktop commands', () => {
  it('open an address, an app by name, focus a window or an app, and notify, through the helper', async () => {
    const helper = helperWithWindows();
    const desktop = createDesktop(helper);
    await desktop.openAddress('https://www.youtube.com');
    await desktop.openApp('Música');
    await desktop.focus({ windowId: '41' });
    await desktop.focus({ app: 'safari' });
    await desktop.notify('Pronto', 'O deploy passou.');
    await desktop.notify('Pronto', '');
    expect(helper.sent).toEqual([
      { name: 'url.open', params: { url: 'https://www.youtube.com' } },
      { name: 'app.open', params: { name: 'Música', activate: true } },
      { name: 'window.focus', params: { windowId: 41 } },
      { name: 'window.list', params: { layers: 'normal' } },
      { name: 'app.activate', params: { pid: 900 } },
      { name: 'notification.show', params: { title: 'Pronto', body: 'O deploy passou.' } },
      { name: 'notification.show', params: { title: 'Pronto' } },
    ]);
  });

  it('list the windows with ids as text, and blanks where the system hides a name', async () => {
    const desktop = createDesktop(helperWithWindows());
    expect(await desktop.listWindows()).toEqual([
      { id: '41', app: 'Safari', title: 'YouTube' },
      { id: '42', app: '', title: '' },
    ]);
  });

  it('a refusal of the helper is an error with its code', async () => {
    const helper = helperWithWindows();
    helper.failures.set('url.open', {
      code: 'url.invalid',
      message: 'Only http and https addresses open.',
    });
    const desktop = createDesktop(helper);
    await expect(desktop.openAddress('file:///etc/hosts')).rejects.toMatchObject({
      name: 'DesktopError',
      code: 'url.invalid',
      message: 'Only http and https addresses open.',
    });
    await expect(desktop.focus({ app: 'Teams' })).rejects.toMatchObject({ code: 'app.notRunning' });
    await expect(desktop.focus({ windowId: 'w1' })).rejects.toMatchObject({
      code: 'window.notFound',
    });
    const lost = createDesktop({
      command: () => Promise.reject(new Error('the helper went away')),
    });
    await expect(lost.notify('Pronto', '')).rejects.toEqual(
      new DesktopError('internal', 'the helper went away'),
    );
  });
});
