import {
  createScriptedBrain,
  type VoiceCommand,
  type VoiceEvent,
} from '@crowd-control/assistant-runtime';
import { manualClock, recordingBrain } from '@crowd-control/assistant-runtime/testing';
import type {
  PipelineSettings,
  WakeDiagnosticsEvent,
  WindowEvent,
} from '@crowd-control/assistant-voice-pipeline';
import { assistantViewOf } from '@crowd-control/core';
import {
  type AssistantAudioDevices,
  type AssistantSettingsPatch,
  assistantSettingsOf,
  DEFAULT_ASSISTANT_SETTINGS,
  FALLBACK_ASSISTANT_MODELS,
} from '@crowd-control/protocol';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { counter, createTestBench } from '../testing.ts';
import { type AssistantHost, createAssistantHost } from './assistant-host.ts';
import { createScriptedVoiceCatalog } from './voice-catalog.ts';
import { createProjectVoices } from './project-voices.ts';
import { createWindowMemory } from './window-memory.ts';
import {
  deferredVoice,
  type NativeVoice,
  type NativeVoiceStart,
  type NativeWindowState,
  voiceProblemOf,
  windowMenu,
} from './native-voice.ts';

const CHOICES = {
  models: FALLBACK_ASSISTANT_MODELS,
  model: DEFAULT_ASSISTANT_SETTINGS.model,
  effort: DEFAULT_ASSISTANT_SETTINGS.effort,
  handedOver: false,
  voices: createScriptedVoiceCatalog().list(),
  voice: 'pm_alex',
};
const WITHOUT_A_CATALOG = { ...CHOICES, voices: [] };
const PERSONA_POLL_MS = 400;
const FACE = { url: 'http://127.0.0.1:4999/assistant?surface=widget', token: 'secret' };

interface FakeVoice extends NativeVoice {
  sent: VoiceCommand[];
  calls: string[];
  menus: unknown[];
  window: (event: WindowEvent) => void;
  hear: (event: VoiceEvent) => void;
  hearForWakeDiagnostics: (event: WakeDiagnosticsEvent) => void;
  devicesChange: (devices: AssistantAudioDevices) => void;
  devices: AssistantAudioDevices | null;
  stopped: boolean;
}

function windowState(overrides: Partial<NativeWindowState> = {}): NativeWindowState {
  return {
    visible: true,
    onScreen: true,
    seen: true,
    mode: 'widget',
    frame: { x: 0, y: 0, width: 360, height: 220 },
    interactive: true,
    alwaysOnTop: true,
    fullScreen: false,
    url: FACE.url,
    offscreen: false,
    menu: [],
    ...overrides,
  };
}

function fakeVoice(): FakeVoice {
  const voiceListeners = new Set<(event: VoiceEvent) => void>();
  const windowListeners = new Set<(event: WindowEvent) => void>();
  const wakeDiagnosticsListeners = new Set<(event: WakeDiagnosticsEvent) => void>();
  const devicesListeners = new Set<(devices: AssistantAudioDevices) => void>();
  const fake: FakeVoice = {
    sent: [],
    calls: [],
    menus: [],
    stopped: false,
    devices: null,
    audioDevices: () => fake.devices,
    listenAudioDevices: (listener) => {
      devicesListeners.add(listener);
      return () => devicesListeners.delete(listener);
    },
    devicesChange: (devices) => {
      fake.devices = devices;
      for (const listener of devicesListeners) listener(devices);
    },
    listen: (listener) => {
      voiceListeners.add(listener);
      return () => voiceListeners.delete(listener);
    },
    send: (command) => {
      fake.sent.push(command);
    },
    settingsChanged: () => {
      fake.calls.push('settingsChanged');
    },
    showWindow: (shown) => {
      fake.calls.push(
        ['show', shown.url, shown.token, ...(shown.mode === undefined ? [] : [shown.mode])].join(
          ' ',
        ),
      );
      return Promise.resolve(undefined);
    },
    hideWindow: () => {
      fake.calls.push('hide');
      return Promise.resolve(undefined);
    },
    moveWindowToPerson: () => {
      fake.calls.push('move to the person');
      return Promise.resolve(undefined);
    },
    setWindowInteractive: (interactive) => {
      fake.calls.push(`interactive ${String(interactive)}`);
      return Promise.resolve(undefined);
    },
    setWindowMenu: (items) => {
      fake.menus.push(items);
      return Promise.resolve(undefined);
    },
    voices: () => Promise.resolve([]),
    installVoice: () => Promise.resolve({ installed: false, reason: 'network' }),
    diagnoseWake: (enabled) =>
      Promise.resolve({ untilAt: enabled ? '2026-11-30T10:05:00.000Z' : null }),
    listenWakeDiagnostics: (listener) => {
      wakeDiagnosticsListeners.add(listener);
      return () => wakeDiagnosticsListeners.delete(listener);
    },
    listenWindow: (listener) => {
      windowListeners.add(listener);
      return () => windowListeners.delete(listener);
    },
    stop: () => {
      fake.stopped = true;
      return Promise.resolve();
    },
    window: (event) => {
      for (const listener of windowListeners) listener(event);
    },
    hear: (event) => {
      for (const listener of voiceListeners) listener(event);
    },
    hearForWakeDiagnostics: (event) => {
      for (const listener of wakeDiagnosticsListeners) listener(event);
    },
  };
  return fake;
}

let host: AssistantHost | null = null;

afterEach(() => {
  void host?.stop();
  host = null;
});

function settle() {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function start(
  startVoice: (settings: () => PipelineSettings) => Promise<NativeVoiceStart>,
  takeBack: () => boolean = () => false,
) {
  return startWith(startVoice, { hostOptions: { takeBack } });
}

interface StartChoices {
  hostOptions?: Partial<Parameters<typeof createAssistantHost>[0]>;
  assistant?: AssistantSettingsPatch;
}

function startWith(
  startVoice: (settings: () => PipelineSettings) => Promise<NativeVoiceStart>,
  { hostOptions = {}, assistant }: StartChoices,
) {
  const bench = createTestBench();
  const manager = bench.newManager();
  if (assistant !== undefined) manager.updateSettings({ assistant });
  const clock = manualClock();
  const logged: string[] = [];
  const nextId = counter();
  host = createAssistantHost({
    mode: 'native',
    browseRoot: bench.projectPath,
    manager,
    store: bench.store,
    newId: () => `id-${String(nextId())}`,
    now: clock.now,
    clock,
    brain: createScriptedBrain({ clock }),
    startVoice,
    faceAddress: () => FACE,
    log: (message) => logged.push(message),
    ...hostOptions,
  });
  host.start();
  const status = () => assistantViewOf(manager.snapshot()).status;
  return { host, manager, status, logged, store: bench.store };
}

describe('the real voice pipeline in the native mode', () => {
  it('with wake listening on, the voice that finishes starting is asked for the microphone and listens for the wake phrase, with no click', async () => {
    const voice = fakeVoice();
    let finish: (started: NativeVoiceStart) => void = (_started) => undefined;
    const { status } = startWith(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      { assistant: { wakeByVoice: true } },
    );
    finish({ available: true, voice });
    await settle();
    const lastClose = voice.sent.findLastIndex((command) => command.kind === 'close_microphone');
    const afterStart = voice.sent.slice(lastClose + 1).map((command) => command.kind);
    expect(afterStart).toContain('ask_microphone');
    expect(afterStart.indexOf('ask_microphone')).toBeLessThan(
      afterStart.indexOf('open_microphone'),
    );
    expect(voice.sent.findLast((command) => command.kind === 'wake_by_voice')).toMatchObject({
      enabled: true,
    });
    expect(voice.sent.map((command) => command.kind)).not.toContain('talk');
    expect(status()).toMatchObject({ reason: null, microphoneOpen: true, conversation: 'asleep' });
  });

  it('is unavailable while it starts, then the commands sent meanwhile reach it in order', async () => {
    const voice = fakeVoice();
    let finish: (started: NativeVoiceStart) => void = (_started) => undefined;
    const seen: { settings: (() => PipelineSettings) | null } = { settings: null };
    const { status, host: running } = start((settings) => {
      seen.settings = settings;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    expect(status()).toMatchObject({ state: 'unavailable', reason: 'voice_starting' });
    expect(running.talk('tap')).toBe('unavailable');
    finish({ available: true, voice });
    await settle();
    expect(status()).toMatchObject({ state: 'idle', reason: null });
    expect(status().window).toMatchObject({ available: true, visible: false });
    expect(voice.sent.map((command) => command.kind)).toContain('volume');
    expect(seen.settings?.()).toMatchObject({
      name: DEFAULT_ASSISTANT_SETTINGS.name,
      voice: DEFAULT_ASSISTANT_SETTINGS.voice,
    });
    expect(seen.settings?.().glossary).toContain('merge');
    expect(running.talk('press')).toBe('accepted');
    expect(voice.sent.at(-1)).toEqual({ kind: 'talk', action: 'press' });
  });

  it('the voices come from the voice process, and a voice is installed only on request', async () => {
    const voice = fakeVoice();
    const heart = {
      id: 'af_heart',
      label: 'Heart',
      language: 'en-US' as const,
      accent: 'American',
      gender: 'female',
      grade: 'A',
      installed: false,
      sizeBytes: 523425,
    };
    const listed = [heart];
    voice.voices = () => Promise.resolve(listed);
    const installs: string[] = [];
    voice.installVoice = (id) => {
      installs.push(id);
      listed[0] = { ...heart, installed: true };
      return Promise.resolve({ installed: true, sizeBytes: 523425 });
    };
    const { host: running } = start(() => Promise.resolve({ available: true, voice }));
    await settle();
    expect(running.voices()).toEqual([heart]);
    expect(installs).toEqual([]);
    expect(running.voiceRefusal('af_heart')).toContain('Install it first');
    expect(await running.installVoice('af_heart')).toEqual({
      kind: 'installed',
      voice: { ...heart, installed: true },
    });
    expect(running.voiceRefusal('af_heart')).toBeNull();
  });

  it('the pipeline gets the phrase templates and the name, so a rename reaches the voice process', async () => {
    const seen: { settings: (() => PipelineSettings) | null } = { settings: null };
    const { manager } = start((settings) => {
      seen.settings = settings;
      return Promise.resolve({ available: true, voice: fakeVoice() });
    });
    await settle();
    manager.updateSettings({ assistant: { name: 'Nina' } });
    expect(seen.settings?.()).toMatchObject({
      name: 'Nina',
      wakePhrases: DEFAULT_ASSISTANT_SETTINGS.wakePhrases,
    });
    expect(seen.settings?.().wakePhrases.every((phrase) => phrase.includes('{nome}'))).toBe(true);
  });

  it('each reason the pipeline gives becomes the reason of the assistant, and the detail is logged', async () => {
    const { status, logged } = start(() =>
      Promise.resolve({ available: false, reason: 'models_missing', detail: 'run voice:setup' }),
    );
    await settle();
    expect(status()).toMatchObject({ state: 'unavailable', reason: 'models_missing' });
    expect(logged.join('\n')).toContain('run voice:setup');
    expect(voiceProblemOf('start_failed')).toBe('voice_start_failed');
    expect(voiceProblemOf('helper_missing')).toBe('helper_missing');
    expect(voiceProblemOf('voice_environment_missing')).toBe('voice_environment_missing');
  });

  it('a start that throws counts as a failed start', async () => {
    const { status } = start(() => Promise.reject(new Error('no socket')));
    await settle();
    expect(status().reason).toBe('voice_start_failed');
  });

  it('a window face made after the voice failed to start shows the failure and refuses to listen', async () => {
    const { host: running, manager } = start(() => Promise.reject(new Error('no socket')));
    await settle();
    running.windowAssistant(['/dev/first']);
    running.placeWindowFace('/dev/behind');
    running.windowAssistant(['/dev/later']);
    const windows = assistantViewOf(manager.snapshot()).windows;
    expect(windows['/dev/later']?.status).toMatchObject({
      state: 'unavailable',
      reason: 'voice_start_failed',
    });
    expect(windows['/dev/behind']?.status.reason).toBe('voice_start_failed');
    expect(running.talk('tap')).toBe('unavailable');
  });

  it('the window state says whether the person can see the window, apart from whether it was asked to show', async () => {
    const voice = fakeVoice();
    const { status } = start(() => Promise.resolve({ available: true, voice }));
    await settle();
    voice.window({ kind: 'changed', state: windowState({ visible: true, seen: false }) });
    expect(status().window).toMatchObject({ visible: true, seen: false });
    voice.window({ kind: 'changed', state: windowState({ visible: true, seen: true }) });
    expect(status().window).toMatchObject({ visible: true, seen: true });
  });

  it('the window opens on the face page with the token, takes clicks and gets the menu', async () => {
    const voice = fakeVoice();
    const { status, host: running } = start(() => Promise.resolve({ available: true, voice }));
    await settle();
    expect(running.showWindow(true)).toBe('shown');
    await settle();
    expect(voice.calls).toEqual([`show ${FACE.url} ${FACE.token}`, 'interactive true']);
    expect(voice.menus).toEqual([windowMenu(null, WITHOUT_A_CATALOG)]);
    voice.window({ kind: 'changed', state: windowState() });
    expect(status().window).toEqual({
      available: true,
      visible: true,
      seen: true,
      mode: 'widget',
      fullScreen: false,
      size: { width: 360, height: 220 },
      clicksPass: false,
    });
    expect(voice.menus.at(-1)).toEqual(windowMenu(windowState(), WITHOUT_A_CATALOG));
    voice.window({
      kind: 'changed',
      state: windowState({ frame: { x: 9, y: 9, width: 1280, height: 800 } }),
    });
    expect(voice.menus).toHaveLength(2);
    expect(status().window.size).toEqual({ width: 1280, height: 800 });
    expect(running.showWindow(false)).toBe('hidden');
    await settle();
    expect(voice.calls.at(-1)).toBe('hide');
  });

  it('the menu has only the planned entries, and choosing one leaves the window taking clicks', async () => {
    const voice = fakeVoice();
    start(() => Promise.resolve({ available: true, voice }));
    await settle();
    voice.window({ kind: 'changed', state: windowState() });
    const menu = voice.menus.at(-1) as { id?: string }[];
    expect(menu.flatMap((entry) => (entry.id === undefined ? [] : [entry.id]))).toEqual([
      'window.maximize',
      'window.fullScreen',
      'window.compact',
      'window.larger',
      'window.smaller',
      'window.toggleAlwaysOnTop',
      'assistant.openInClaudeCode',
      'window.hide',
    ]);
    const calls = voice.calls.length;
    voice.window({ kind: 'menu_selected', id: 'window.maximize' });
    voice.window({ kind: 'loaded', url: FACE.url });
    expect(voice.calls).toHaveLength(calls);
  });

  it('the compact window offers larger and smaller, and the window format does not', () => {
    const idsOf = (state: NativeWindowState) =>
      windowMenu(state, CHOICES).flatMap((entry) =>
        'id' in entry && entry.id !== undefined ? [entry.id] : [],
      );
    expect(idsOf(windowState({ mode: 'widget' }))).toEqual(
      expect.arrayContaining(['window.larger', 'window.smaller']),
    );
    expect(idsOf(windowState({ mode: 'window' }))).not.toContain('window.larger');
    expect(idsOf(windowState({ mode: 'window' }))).not.toContain('window.smaller');
  });

  it('the Voz submenu lists the installed voices only, with a check on the current one, and a choice sets it', async () => {
    const voz = windowMenu(windowState(), CHOICES).find(
      (entry) => 'label' in entry && entry.label === 'Voz',
    ) as { items: { id: string; label: string; checked?: boolean }[] } | undefined;
    expect(voz?.items.map((item) => item.id)).toEqual([
      'assistant.voice:pm_alex',
      'assistant.voice:pm_santa',
      'assistant.voice:pf_dora',
    ]);
    expect(voz?.items.filter((item) => item.checked === true).map((item) => item.id)).toEqual([
      'assistant.voice:pm_alex',
    ]);
    const voice = fakeVoice();
    const { manager } = start(() => Promise.resolve({ available: true, voice }));
    await settle();
    voice.window({ kind: 'changed', state: windowState() });
    voice.window({ kind: 'menu_selected', id: 'assistant.voice:pf_dora' });
    expect(manager.snapshot().settings.assistant?.voice).toBe('pf_dora');
  });

  it('a voice chosen in the menu with a project window is kept for the project, and the voice is told when the window changes', async () => {
    const voice = fakeVoice();
    const seen: { settings: (() => PipelineSettings) | null } = { settings: null };
    const bench = createTestBench();
    const shop = join(bench.projectPath, 'shop');
    mkdirSync(shop, { recursive: true });
    const voices = createProjectVoices({ dataDirectory: join(bench.projectPath, 'data') });
    const { manager, host: running } = startWith(
      (settings) => {
        seen.settings = settings;
        return Promise.resolve({ available: true, voice });
      },
      { hostOptions: { browseRoot: bench.projectPath, projectVoices: voices } },
    );
    await settle();
    voice.window({ kind: 'changed', state: windowState() });
    running.windowAssistant([shop]);
    const toldBefore = voice.calls.filter((call) => call === 'settingsChanged').length;
    voice.window({ kind: 'menu_selected', id: 'assistant.voice:pf_dora' });
    expect(voices.voiceOf(shop)).toBe('pf_dora');
    expect(manager.snapshot().settings.assistant?.voice).toBeUndefined();
    expect(seen.settings?.().voice).toBe('pf_dora');
    running.windowAssistant([]);
    expect(seen.settings?.().voice).toBe(DEFAULT_ASSISTANT_SETTINGS.voice);
    expect(voice.calls.filter((call) => call === 'settingsChanged')).toHaveLength(toldBefore + 2);
  });

  it('the menu opens in Claude Code from any format, and offers to close it there once it is open', () => {
    const idsOf = (choices: typeof CHOICES, mode: 'widget' | 'window') =>
      windowMenu(windowState({ mode }), choices).flatMap((entry) =>
        'id' in entry && entry.id !== undefined ? [entry.id] : [],
      );
    for (const mode of ['widget', 'window'] as const) {
      expect(idsOf(CHOICES, mode)).toContain('assistant.openInClaudeCode');
      const open = idsOf({ ...CHOICES, handedOver: true }, mode);
      expect(open).toContain('assistant.takeBack');
      expect(open).not.toContain('assistant.openInClaudeCode');
    }
  });

  it('choosing open opens the conversation, and shows the window format only when no VS Code window answered', async () => {
    for (const inVsCode of [true, false]) {
      const voice = fakeVoice();
      const opened: boolean[] = [];
      startWith(() => Promise.resolve({ available: true, voice }), {
        hostOptions: {
          openInClaudeCode: () => {
            opened.push(inVsCode);
            return Promise.resolve({ opened: { inVsCode } });
          },
        },
      });
      await settle();
      voice.window({ kind: 'changed', state: windowState() });
      const calls = voice.calls.length;
      voice.window({ kind: 'menu_selected', id: 'assistant.openInClaudeCode' });
      await settle();
      expect(opened).toEqual([inVsCode]);
      const shown = voice.calls.slice(calls).filter((call) => call.startsWith('show '));
      expect(shown).toHaveLength(inVsCode ? 0 : 1);
      await host?.stop();
    }
  });

  it('choosing open shows the window format with the open action, and choosing close takes the conversation back', async () => {
    const voice = fakeVoice();
    const takenBack: string[] = [];
    start(
      () => Promise.resolve({ available: true, voice }),
      () => {
        takenBack.push('asked');
        return true;
      },
    );
    await settle();
    voice.window({ kind: 'changed', state: windowState() });
    voice.window({ kind: 'menu_selected', id: 'assistant.openInClaudeCode' });
    await settle();
    expect(voice.calls.at(-1)).toMatch(/^show \S*action=open_in_claude_code\S* secret window$/);
    voice.window({ kind: 'menu_selected', id: 'assistant.takeBack' });
    expect(takenBack).toEqual(['asked']);
  });

  it('the menu carries the model and the effort, checks the current ones, and a choice changes the setting', async () => {
    const voice = fakeVoice();
    const { manager } = start(() => Promise.resolve({ available: true, voice }));
    await settle();
    voice.window({ kind: 'changed', state: windowState() });
    interface Entry {
      id?: string;
      label?: string;
      checked?: boolean;
      items?: Entry[];
    }
    const submenu = (label: string) =>
      (voice.menus.at(-1) as Entry[]).find((entry) => entry.label === label)?.items ?? [];
    expect(submenu('Modelo').find((entry) => entry.checked)?.label).toBe('Opus');
    expect(submenu('Esforço').find((entry) => entry.checked)?.label).toBe('Médio');
    voice.window({ kind: 'menu_selected', id: 'assistant.model:sonnet' });
    voice.window({ kind: 'menu_selected', id: 'assistant.effort:high' });
    await settle();
    expect(assistantSettingsOf(manager.snapshot().settings)).toMatchObject({
      model: 'sonnet',
      effort: 'high',
    });
    expect(submenu('Modelo').find((entry) => entry.checked)?.label).toBe('Sonnet');
    expect(submenu('Esforço').find((entry) => entry.checked)?.label).toBe('Alto');
    voice.window({ kind: 'menu_selected', id: 'assistant.effort:default' });
    await settle();
    expect(assistantSettingsOf(manager.snapshot().settings).effort).toBeNull();
  });

  it('a settings change reaches the pipeline, and stopping the service stops it', async () => {
    const voice = fakeVoice();
    const { manager } = start(() => Promise.resolve({ available: true, voice }));
    await settle();
    manager.updateSettings({ assistant: { voice: 'pf_dora' } });
    await settle();
    expect(voice.calls).toContain('settingsChanged');
    void host?.stop();
    host = null;
    await settle();
    expect(voice.stopped).toBe(true);
  });

  it('the pipeline gets the ids of the devices chosen for the assistant, or null for the Mac default', async () => {
    const seen: { settings: (() => PipelineSettings) | null } = { settings: null };
    const { manager } = start((settings) => {
      seen.settings = settings;
      return Promise.resolve({ available: true, voice: fakeVoice() });
    });
    await settle();
    expect(seen.settings?.()).toMatchObject({ inputDeviceId: null, outputDeviceId: null });
    manager.updateSettings({
      assistant: { inputDevice: { id: 'usb-mic', name: 'Desk Microphone' } },
    });
    expect(seen.settings?.()).toMatchObject({ inputDeviceId: 'usb-mic', outputDeviceId: null });
  });

  it('the devices the helper lists reach the face, each change once, and stopping the voice clears them', async () => {
    const voice = fakeVoice();
    const desk: AssistantAudioDevices = {
      input: { id: 'built-in-mic', name: 'MacBook Microphone' },
      output: { id: 'speakers', name: 'MacBook Speakers' },
      inputs: [{ id: 'built-in-mic', name: 'MacBook Microphone' }],
      outputs: [{ id: 'speakers', name: 'MacBook Speakers' }],
    };
    voice.devices = desk;
    const { manager, store } = start(() => Promise.resolve({ available: true, voice }));
    await settle();
    expect(assistantViewOf(manager.snapshot()).audioDevices).toEqual(desk);
    const plugged = {
      ...desk,
      inputs: [...desk.inputs, { id: 'usb-mic', name: 'Desk Microphone' }],
    };
    voice.devicesChange(plugged);
    voice.devicesChange(plugged);
    expect(assistantViewOf(manager.snapshot()).audioDevices?.inputs).toHaveLength(2);
    const recorded = () =>
      store.readAfter(0).filter((event) => event.type === 'assistant.audio_devices_changed');
    expect(recorded()).toHaveLength(2);
    void host?.stop();
    host = null;
    await settle();
    expect(assistantViewOf(manager.snapshot()).audioDevices).toBeNull();
    voice.devicesChange(desk);
    expect(recorded()).toHaveLength(3);
  });

  it('there are no wake diagnostics while the real voice is still starting', async () => {
    const { host: running } = start(() => new Promise<NativeVoiceStart>((_resolve) => undefined));
    await settle();
    expect(running.wakeDiagnostics()).toBeNull();
  });

  it('stopping the service forgets what wake diagnostics heard', async () => {
    const voice = fakeVoice();
    const { host: running } = start(() => Promise.resolve({ available: true, voice }));
    await settle();
    const diagnostics = running.wakeDiagnostics();
    await diagnostics?.turnOn();
    voice.hearForWakeDiagnostics({
      kind: 'heard',
      heard: {
        outcome: 'noWakePhrase',
        text: 'E aí, Taras',
        lonePhraseText: null,
        seconds: 1.1,
        audioStartAt: '2026-11-30T10:00:01.000Z',
        audioEndAt: '2026-11-30T10:00:02.100Z',
      },
    });
    expect(diagnostics?.view().heard).toHaveLength(1);
    await running.stop();
    host = null;
    expect(diagnostics?.view()).toEqual({ untilAt: null, heard: [] });
    expect(running.wakeDiagnostics()).toBeNull();
  });

  it('a pipeline that finishes starting after the service stopped is stopped at once', async () => {
    const voice = fakeVoice();
    let finish: (started: NativeVoiceStart) => void = (_started) => undefined;
    start(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    void host?.stop();
    host = null;
    finish({ available: true, voice });
    await settle();
    expect(voice.stopped).toBe(true);
  });

  it('turning the assistant off stops its voice, and turning it on starts a new one without a restart', async () => {
    const first = fakeVoice();
    const second = fakeVoice();
    const voices = [first, second];
    const { host: running, status } = start(() =>
      Promise.resolve({ available: true, voice: voices.shift() ?? fakeVoice() }),
    );
    await settle();
    await running.stop();
    expect(first.stopped).toBe(true);
    const sentToTheStoppedVoice = first.sent.length;
    running.start();
    await settle();
    expect(status()).toMatchObject({ state: 'idle', reason: null });
    expect(running.talk('tap')).toBe('accepted');
    expect(second.sent.at(-1)).toMatchObject({ kind: 'open_microphone' });
    expect(first.sent).toHaveLength(sentToTheStoppedVoice);
  });

  it('the native window comes back as the person left it after the assistant is turned off and on, or the service starts again', async () => {
    const dataDirectory = mkdtempSync(join(tmpdir(), 'cc-window-memory-'));
    const first = fakeVoice();
    const second = fakeVoice();
    const third = fakeVoice();
    const voices = [first, second, third];
    const { host: running } = startWith(
      () => Promise.resolve({ available: true, voice: voices.shift() ?? fakeVoice() }),
      { hostOptions: { windowMemory: createWindowMemory({ dataDirectory }) } },
    );
    await settle();
    expect(first.calls.filter((call) => call.startsWith('show'))).toEqual([]);
    first.window({ kind: 'changed', state: windowState({ visible: true }) });
    await running.stop();
    running.start();
    await settle();
    expect(second.calls.filter((call) => call.startsWith('show'))).toEqual([
      `show ${FACE.url} ${FACE.token}`,
    ]);
    second.window({ kind: 'changed', state: windowState({ visible: false }) });
    await running.stop();
    const { host: restarted } = startWith(
      () => Promise.resolve({ available: true, voice: third }),
      { hostOptions: { windowMemory: createWindowMemory({ dataDirectory }) } },
    );
    await settle();
    expect(third.calls.filter((call) => call.startsWith('show'))).toEqual([]);
    await restarted.stop();
  });

  it('a voice that finishes starting after the assistant was turned off and on again is stopped, not used', async () => {
    const late = fakeVoice();
    const current = fakeVoice();
    let finishLate: (started: NativeVoiceStart) => void = (_started) => undefined;
    const starts: (() => Promise<NativeVoiceStart>)[] = [
      () =>
        new Promise((resolve) => {
          finishLate = resolve;
        }),
      () => Promise.resolve({ available: true, voice: current }),
    ];
    const { host: running } = start(
      () => (starts.shift() ?? starts[0])?.() ?? new Promise(() => undefined),
    );
    await running.stop();
    running.start();
    await settle();
    finishLate({ available: true, voice: late });
    await settle();
    expect(late.stopped).toBe(true);
    expect(running.talk('tap')).toBe('accepted');
    expect(current.sent.at(-1)).toMatchObject({ kind: 'open_microphone' });
  });

  it('turning the assistant off stops reading the persona file, and turning it on reads it again', async () => {
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const cleared = vi.spyOn(globalThis, 'clearInterval');
    const { host: running } = start(() => new Promise<NativeVoiceStart>((_resolve) => undefined));
    const personaPolls = () =>
      intervals.mock.calls.flatMap(([, delay], index) =>
        delay === PERSONA_POLL_MS ? [intervals.mock.results[index]?.value as unknown] : [],
      );
    const [firstPoll] = personaPolls();
    await running.stop();
    expect(cleared).toHaveBeenCalledWith(firstPoll);
    running.start();
    expect(personaPolls()).toHaveLength(2);
    intervals.mockRestore();
    cleared.mockRestore();
  });

  it('a deferred voice answers whether the capture flows from the pipeline it waits for', () => {
    const waiting = deferredVoice();
    expect(waiting.pipeline.captureFlowing?.()).toBe(true);
    const capture = { flowing: false };
    const voice = { ...fakeVoice(), captureFlowing: () => capture.flowing };
    waiting.attach(voice);
    expect(waiting.pipeline.captureFlowing?.()).toBe(false);
    capture.flowing = true;
    expect(waiting.pipeline.captureFlowing?.()).toBe(true);
  });

  it('a deferred voice drops what waited once the start failed', () => {
    const waiting = deferredVoice();
    waiting.pipeline.send({ kind: 'mute', muted: true });
    waiting.drop();
    const voice = fakeVoice();
    waiting.attach(voice);
    expect(voice.sent).toEqual([]);
    const heard: VoiceEvent[] = [];
    const leave = waiting.pipeline.listen((event) => heard.push(event));
    voice.hear({ kind: 'microphone_released' });
    leave();
    voice.hear({ kind: 'microphone_released' });
    expect(heard).toEqual([{ kind: 'microphone_released' }]);
  });
});

function heardFromThePerson(text: string): VoiceEvent {
  return {
    kind: 'utterance',
    utterance: {
      id: `heard-${text}`,
      text,
      capturedAt: '',
      source: 'microphone',
      overlapsAssistantSpeech: false,
    },
  };
}

describe('one face per VS Code window', () => {
  async function twoWindows() {
    const voice = fakeVoice();
    const brain = recordingBrain();
    const bench = createTestBench();
    const shop = join(bench.projectPath, 'shop');
    const garage = join(bench.projectPath, 'garage');
    mkdirSync(shop, { recursive: true });
    mkdirSync(garage, { recursive: true });
    const voices = createProjectVoices({ dataDirectory: join(bench.projectPath, 'data') });
    voices.keep(shop, 'pf_dora');
    voices.keep(garage, 'pm_santa');
    const {
      manager,
      host: running,
      store,
    } = startWith(() => Promise.resolve({ available: true, voice }), {
      hostOptions: { browseRoot: bench.projectPath, projectVoices: voices, brain: brain.brain },
    });
    await settle();
    const view = () => assistantViewOf(manager.snapshot());
    const speeches = () =>
      voice.sent.filter(
        (command): command is Extract<VoiceCommand, { kind: 'speak' }> => command.kind === 'speak',
      );
    const askInShop = () => {
      running.windowAssistant([shop]);
      running.talk('tap');
      voice.hear(heardFromThePerson('qual o status'));
      return brain.sent.at(-1)?.turnId ?? '';
    };
    const askInGarage = () => {
      running.windowAssistant([garage]);
      voice.hear(heardFromThePerson('e a garagem'));
      return brain.sent.at(-1)?.turnId ?? '';
    };
    return { voice, brain, shop, garage, running, view, speeches, askInShop, askInGarage, store };
  }

  it('a turn asked in one window runs to its end on the face of that window, in its voice, after another window comes to the front', async () => {
    const { brain, shop, garage, running, view, speeches, askInShop } = await twoWindows();
    const asked = askInShop();
    running.windowAssistant([garage]);
    expect(view().front).toBe(garage);
    expect(view().windows[shop]?.status).toMatchObject({
      state: 'thinking',
      microphoneOpen: false,
    });
    expect(view().status).toMatchObject({ state: 'idle', conversation: 'open' });
    brain.emit({ kind: 'piece', turnId: asked, text: 'Tudo verde.' });
    brain.emit({ kind: 'done', turnId: asked, waitsForYou: false });
    expect(speeches().at(-1)).toMatchObject({ text: 'Tudo verde.', voice: 'pf_dora' });
    expect(view().windows[shop]?.captions.map((caption) => caption.text)).toEqual([
      'qual o status',
      'Tudo verde.',
    ]);
    expect(view().captions).toEqual([]);
    expect(view().windows[garage]?.status.state).toBe('idle');
  });

  it('each answer is spoken in the voice of the project that asked it, never in the voice of the window in front', async () => {
    const { voice, brain, speeches, askInShop, askInGarage } = await twoWindows();
    const askedInShop = askInShop();
    const askedInGarage = askInGarage();
    brain.emit({ kind: 'piece', turnId: askedInShop, text: 'A loja está verde.' });
    brain.emit({ kind: 'done', turnId: askedInShop, waitsForYou: false });
    voice.hear({ kind: 'spoken', speechId: speeches().at(-1)?.speechId ?? '', completed: true });
    brain.emit({ kind: 'piece', turnId: askedInGarage, text: 'A garagem também.' });
    brain.emit({ kind: 'done', turnId: askedInGarage, waitsForYou: false });
    expect(speeches().map((speech) => [speech.text, speech.voice])).toEqual([
      ['A loja está verde.', 'pf_dora'],
      ['A garagem também.', 'pm_santa'],
    ]);
  });

  it('only the face of the window in front listens; the face behind never shows listening', async () => {
    const { voice, brain, shop, garage, running, view } = await twoWindows();
    running.windowAssistant([shop]);
    running.windowAssistant([garage]);
    running.talk('tap');
    voice.hear(heardFromThePerson('abre o painel'));
    expect(brain.sent.map((turn) => turn.text)).toEqual(['abre o painel']);
    expect(view().windows[garage]?.captions[0]).toMatchObject({ text: 'abre o painel' });
    expect(view().windows[shop]?.captions).toEqual([]);
    expect(view().windows[shop]?.status).toMatchObject({
      microphoneOpen: false,
      conversation: 'asleep',
      talk: 'none',
    });
    expect(running.talk('press')).toBe('accepted');
    expect(view().windows[shop]?.status.state).not.toBe('listening');
    expect(view().status.state).toBe('listening');
  });

  it('coming back to a window shows its own state, not the turn of the window it left', async () => {
    const { shop, garage, running, view, askInShop } = await twoWindows();
    askInShop();
    running.windowAssistant([garage]);
    expect(view().status.state).toBe('idle');
    running.windowAssistant([shop]);
    expect(view().status.state).toBe('thinking');
    expect(view().captions.map((caption) => caption.text)).toEqual(['qual o status']);
  });

  it('the stop on the face of one window acts on that window only', async () => {
    const { voice, brain, shop, garage, running, askInShop } = await twoWindows();
    const asked = askInShop();
    running.windowAssistant([garage]);
    brain.emit({ kind: 'piece', turnId: asked, text: 'Tudo verde.' });
    running.stopSpeaking(garage);
    expect(voice.sent.some((command) => command.kind === 'stop_speaking')).toBe(false);
    running.stopSpeaking(shop);
    expect(voice.sent.at(-1)).toEqual({ kind: 'stop_speaking' });
  });

  it('a window placed behind shows its own face at once, and neither takes the front nor hears the voice', async () => {
    const { voice, brain, shop, garage, running, view } = await twoWindows();
    running.windowAssistant([garage]);
    running.placeWindowFace(shop);
    expect(view().front).toBe(garage);
    expect(view().windows[shop]?.status).toMatchObject({
      state: 'idle',
      conversation: 'asleep',
      microphoneOpen: false,
    });
    expect(view().windows[shop]?.projectVoice).toEqual({ folder: shop, voice: 'pf_dora' });
    running.setFolderConversation(shop, {
      folder: shop,
      sessionId: 'shop-session',
      terminalId: 'terminal-1',
      origin: 'running',
      title: 'Corrige o frete',
      canType: true,
    });
    expect(view().windows[shop]?.status.projectConversation).toMatchObject({
      sessionId: 'shop-session',
    });
    expect(view().status.projectConversation).toBeNull();
    running.talk('tap');
    voice.hear(heardFromThePerson('abre o painel'));
    expect(brain.sent.map((turn) => turn.text)).toEqual(['abre o painel']);
    expect(view().windows[garage]?.captions[0]).toMatchObject({ text: 'abre o painel' });
    expect(view().windows[shop]?.captions).toEqual([]);
  });

  it('a window placed behind before any window comes to the front leaves the front to the window that claims it', async () => {
    const { voice, brain, shop, running, view, store } = await twoWindows();
    running.placeWindowFace(shop);
    expect(view().front).toBeNull();
    expect(view().windows[shop]?.status.conversation).toBe('asleep');
    running.windowAssistant([shop]);
    expect(view().front).toBe(shop);
    expect(view().projectVoice).toEqual({ folder: shop, voice: 'pf_dora' });
    running.talk('tap');
    voice.hear(heardFromThePerson('qual o status'));
    expect(brain.sent.map((turn) => turn.text)).toEqual(['qual o status']);
    expect(view().status.state).toBe('thinking');
    const claimed = store.readAfter(0).at(-1)?.id ?? 0;
    running.handOver('terminal-1');
    running.handOver(null);
    const statusesWithoutAFolder = store
      .readAfter(claimed)
      .filter((event) => event.type === 'assistant.status_changed' && !('folder' in event.payload));
    expect(statusesWithoutAFolder).toEqual([]);
    expect(view().captions.map((caption) => caption.text)).toEqual(['qual o status']);
  });

  it('an answer the first face gives after a placed window claims the front never shows on the face in front', async () => {
    const { voice, brain, shop, running, view } = await twoWindows();
    running.placeWindowFace(shop);
    running.talk('tap');
    voice.hear(heardFromThePerson('antes de qualquer janela'));
    const asked = brain.sent.at(-1)?.turnId ?? '';
    running.windowAssistant([shop]);
    brain.emit({ kind: 'piece', turnId: asked, text: 'Resposta sem janela.' });
    brain.emit({ kind: 'done', turnId: asked, waitsForYou: false });
    expect(view().front).toBe(shop);
    expect(view().captions.map((caption) => caption.text)).not.toContain('Resposta sem janela.');
    expect(view().windows[shop]?.captions).toEqual([]);
  });

  it('one window whose focused terminal moves between two projects hands the one microphone over, and its turns stay with their project', async () => {
    const { voice, brain, shop, garage, running, view, askInShop } = await twoWindows();
    const asked = askInShop();
    running.windowAssistant([garage]);
    expect(view().front).toBe(garage);
    expect(view().windows[shop]?.status).toMatchObject({
      state: 'thinking',
      microphoneOpen: false,
    });
    voice.hear(heardFromThePerson('e a garagem'));
    expect(brain.sent.map((turn) => turn.text)).toEqual(['qual o status', 'e a garagem']);
    expect(view().windows[garage]?.captions.map((caption) => caption.text)).toEqual([
      'e a garagem',
    ]);
    running.windowAssistant([shop]);
    expect(view().windows[garage]?.status.microphoneOpen).toBe(false);
    brain.emit({ kind: 'piece', turnId: asked, text: 'Tudo verde.' });
    brain.emit({ kind: 'done', turnId: asked, waitsForYou: false });
    expect(view().captions.map((caption) => caption.text)).toEqual([
      'qual o status',
      'Tudo verde.',
    ]);
    expect(view().windows[garage]?.captions.map((caption) => caption.text)).toEqual([
      'e a garagem',
    ]);
  });

  it('a window that tells its folder after the native window opened knows the window is there and shown, in front and behind', async () => {
    const { voice, shop, garage, running, view } = await twoWindows();
    voice.window({ kind: 'changed', state: windowState({ visible: true }) });
    running.windowAssistant([shop]);
    running.windowAssistant([garage]);
    expect(view().status.window).toMatchObject({ available: true, visible: true });
    expect(view().windows[garage]?.status.window).toMatchObject({ available: true, visible: true });
    const third = join(shop, 'third');
    mkdirSync(third, { recursive: true });
    running.placeWindowFace(third);
    expect(view().windows[third]?.status.window).toMatchObject({ available: true, visible: true });
    voice.window({ kind: 'changed', state: windowState({ visible: false }) });
    const fourth = join(shop, 'fourth');
    mkdirSync(fourth, { recursive: true });
    running.windowAssistant([fourth]);
    expect(view().status.window).toMatchObject({ available: true, visible: false });
  });

  it('each change of the window in front moves the native window to the display in use, and the same window again does not', async () => {
    const { voice, shop, garage, running } = await twoWindows();
    const moves = () => voice.calls.filter((call) => call === 'move to the person').length;
    running.windowAssistant([shop]);
    expect(moves()).toBe(1);
    running.windowAssistant([shop]);
    expect(moves()).toBe(1);
    running.windowAssistant([garage]);
    expect(moves()).toBe(2);
    running.placeWindowFace(shop);
    expect(moves()).toBe(2);
  });

  it('an answer of the window behind waits for the speech of the window in front to end', async () => {
    const { voice, brain, garage, running, speeches, askInShop } = await twoWindows();
    const asked = askInShop();
    running.windowAssistant([garage]);
    running.announce('Um aviso longo da janela da frente.');
    brain.emit({ kind: 'piece', turnId: asked, text: 'Tudo verde.' });
    expect(speeches().map((speech) => speech.text)).toEqual([
      'Um aviso longo da janela da frente.',
    ]);
    const first = speeches()[0]?.speechId ?? '';
    voice.hear({ kind: 'spoken', speechId: first, completed: true });
    expect(speeches().map((speech) => [speech.text, speech.voice])).toEqual([
      ['Um aviso longo da janela da frente.', 'pm_santa'],
      ['Tudo verde.', 'pf_dora'],
    ]);
  });
});
