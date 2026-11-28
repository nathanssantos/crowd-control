import { describe, expect, it } from 'vitest';
import { assistantChangeNotice, assistantOfWindow } from './window-assistant.ts';

const ROOT = { id: 'root', name: 'Mestre', folder: '/dev' };
const HUB = { id: 'hub', name: 'Hub', folder: '/dev/web-port' };

describe('the assistant of a window', () => {
  it('is the one whose folder is the folder of the window', () => {
    expect(
      assistantOfWindow([ROOT, HUB], { workspaceFolders: ['/dev/web-port/'], rootId: 'root' }),
    ).toBe(HUB);
  });

  it('a project folder with no assistant of its own falls back to the one of the projects folder', () => {
    expect(
      assistantOfWindow([ROOT, HUB], { workspaceFolders: ['/dev/loja'], rootId: 'root' }),
    ).toBe(ROOT);
    expect(assistantOfWindow([ROOT], { workspaceFolders: [], rootId: 'root' })).toBe(ROOT);
  });

  it('with several folders open, the first one that has an assistant wins', () => {
    expect(
      assistantOfWindow([ROOT, HUB], {
        workspaceFolders: ['/dev/loja', '/dev/web-port', '/dev'],
        rootId: 'root',
      }),
    ).toBe(HUB);
  });

  it('with no assistant at all there is none', () => {
    expect(assistantOfWindow([], { workspaceFolders: ['/dev'], rootId: 'root' })).toBeNull();
  });
});

describe('the notice when the assistant of the window changes', () => {
  it('names the new one and the one before, with their folders', () => {
    expect(assistantChangeNotice(ROOT, HUB)).toBe(
      'Você passa a conversar com Hub, de /dev/web-port. Antes era Mestre, de /dev.',
    );
  });

  it('says nothing when it is the same assistant', () => {
    expect(assistantChangeNotice(ROOT, { ...ROOT })).toBeNull();
  });
});
