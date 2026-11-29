import { describe, expect, it } from 'vitest';
import { createTerminalSettings, type SessionValues, settingOfModel } from './terminal-settings.ts';

function setup() {
  let stored: SessionValues = { model: 'sonnet', effort: null };
  const written: Partial<SessionValues>[] = [];
  const modes: string[] = [];
  const later: (() => void)[] = [];
  const state = { inTerminal: true, idle: true, restarts: 0 };
  const sync = createTerminalSettings({
    settings: () => stored,
    write: (patch) => {
      written.push(patch);
      stored = { ...stored, ...patch };
    },
    recordMode: (mode) => modes.push(mode),
    inTerminal: () => state.inTerminal,
    idle: () => state.idle,
    restart: () => {
      state.restarts += 1;
    },
    after: (_delay, task) => later.push(task),
  });
  return {
    sync,
    written,
    modes,
    state,
    store: (next: Partial<SessionValues>) => {
      stored = { ...stored, ...next };
      sync.settingsChanged();
    },
    runLater: () => {
      for (const task of later.splice(0)) task();
    },
  };
}

describe('the model and the effort, one value in the face and in the terminal', () => {
  it('a full model name maps to the alias the setting holds', () => {
    expect(settingOfModel('claude-sonnet-5-5', 'sonnet')).toBe('sonnet');
    expect(settingOfModel('claude-opus-5-5', 'sonnet')).toBe('opus');
    expect(settingOfModel('some-other-model', 'sonnet')).toBe('some-other-model');
    expect(settingOfModel('opus', 'opus')).toBe('opus');
  });

  it('creating it reads no setting, so the service can build it before the assistant host exists', () => {
    let reads = 0;
    createTerminalSettings({
      settings: () => {
        reads += 1;
        throw new ReferenceError('the assistant host does not exist yet');
      },
      recordMode: () => undefined,
      inTerminal: () => false,
      idle: () => true,
      restart: () => undefined,
    });
    expect(reads).toBe(0);
  });

  it('a change in the terminal writes the setting once, and the same report again writes nothing', () => {
    const { sync, written } = setup();
    sync.opened();
    sync.seen({ model: 'claude-sonnet-5-5' });
    sync.seen({ model: 'claude-opus-5-5', effort: 'high' });
    sync.seen({ model: 'claude-opus-5-5', effort: 'high' });
    sync.seen({ effort: 'turbo' });
    expect(written).toEqual([{ model: 'opus' }, { effort: 'high' }]);
  });

  it('the permission mode of the terminal is recorded when it changes', () => {
    const { sync, modes } = setup();
    sync.seen({ permissionMode: 'default' });
    sync.seen({ permissionMode: 'default' });
    sync.seen({ permissionMode: 'plan' });
    expect(modes).toEqual(['default', 'plan']);
  });

  it('a change in the face restarts the terminal once it is idle, never in the middle of a turn', () => {
    const { sync, state, store, runLater } = setup();
    sync.opened();
    state.idle = false;
    store({ effort: 'max' });
    expect(state.restarts).toBe(0);
    runLater();
    expect(state.restarts).toBe(0);
    state.idle = true;
    runLater();
    expect(state.restarts).toBe(1);
    expect(sync.reopenAfterClose()).toBe(true);
    expect(sync.reopenAfterClose()).toBe(false);
  });

  it('what the terminal itself reported does not restart it, and nothing restarts with the terminal closed', () => {
    const { sync, state, store } = setup();
    sync.opened();
    sync.seen({ model: 'claude-opus-5-5' });
    sync.settingsChanged();
    expect(state.restarts).toBe(0);
    state.inTerminal = false;
    store({ model: 'haiku' });
    expect(state.restarts).toBe(0);
  });

  it('the last change wins: a change in the terminal after one in the face cancels the restart', () => {
    const { sync, state, store, runLater, written } = setup();
    sync.opened();
    state.idle = false;
    store({ model: 'opus' });
    sync.seen({ model: 'claude-opus-5-5' });
    state.idle = true;
    runLater();
    expect(state.restarts).toBe(0);
    expect(written).toEqual([]);
  });

  it('a change in the face back to what the terminal runs cancels the restart', () => {
    const { sync, state, store, runLater } = setup();
    sync.opened();
    state.idle = false;
    store({ model: 'opus' });
    store({ model: 'sonnet' });
    state.idle = true;
    runLater();
    expect(state.restarts).toBe(0);
  });
});
