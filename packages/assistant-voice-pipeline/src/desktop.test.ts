import { describe, expect, it } from 'vitest';
import { createDesktop } from './desktop.ts';
import { FakeHelper } from './testing-fakes.ts';

describe('the desktop commands', () => {
  it('each one sends its helper command with its parameters', async () => {
    const helper = new FakeHelper();
    const desktop = createDesktop(helper);
    await desktop.openUrl('https://www.youtube.com');
    await desktop.openApp({ bundleId: 'com.apple.Safari' });
    await desktop.activateApp({ pid: 42 });
    await desktop.listWindows();
    await desktop.listWindows('all');
    await desktop.focusWindow(7);
    await desktop.showNotification('Pronto');
    await desktop.showNotification('Pronto', 'O deploy passou.');
    expect(helper.sent).toEqual([
      { name: 'url.open', params: { url: 'https://www.youtube.com' } },
      { name: 'app.open', params: { bundleId: 'com.apple.Safari' } },
      { name: 'app.activate', params: { pid: 42 } },
      { name: 'window.list', params: { layers: 'normal' } },
      { name: 'window.list', params: { layers: 'all' } },
      { name: 'window.focus', params: { windowId: 7 } },
      { name: 'notification.show', params: { title: 'Pronto' } },
      { name: 'notification.show', params: { title: 'Pronto', body: 'O deploy passou.' } },
    ]);
  });

  it('a success carries the result, and a refusal comes back as a result with its code', async () => {
    const helper = new FakeHelper();
    const desktop = createDesktop(helper);
    expect(await desktop.openUrl('https://www.youtube.com')).toEqual({ ok: true, value: {} });
    helper.failures.set('url.open', {
      code: 'url.invalid',
      message: 'Only http and https addresses open.',
    });
    expect(await desktop.openUrl('file:///etc/hosts')).toEqual({
      ok: false,
      code: 'url.invalid',
      message: 'Only http and https addresses open.',
    });
  });

  it('a failure without a code is an internal one', async () => {
    const desktop = createDesktop({
      command: () => Promise.reject(new Error('the helper went away')),
    });
    expect(await desktop.focusWindow(1)).toEqual({
      ok: false,
      code: 'internal',
      message: 'the helper went away',
    });
    const thrown = createDesktop({
      command: () => Promise.reject('closed' as unknown as Error),
    });
    expect(await thrown.focusWindow(1)).toMatchObject({ ok: false, message: 'closed' });
  });
});
