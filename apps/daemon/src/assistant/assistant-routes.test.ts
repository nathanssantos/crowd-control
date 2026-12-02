import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { manualClock } from '@crowd-control/assistant-runtime/testing';
import { effectiveAssistantSettings } from '@crowd-control/core';
import {
  type AssistantSnapshot,
  type AssistantStatus,
  assistantSettingsOf,
  DEFAULT_ASSISTANT_SETTINGS,
  LEVELS_BAND_COUNT,
  type LevelsFrame,
  levelsFrameSchema,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { FROM_THE_PANEL, SIGNED_IN, startTestServer } from '../server-testing.ts';
import { counter, createTestBench } from '../testing.ts';
import { type AssistantHost, createAssistantHost } from './assistant-host.ts';
import { createLevelsBroadcast } from './levels-broadcast.ts';
import { createProjectVoices } from './project-voices.ts';

const DEFAULT_PERSONA = '---\nhonestidade: 90\nhumor: 75\n---\nVocê é {nome}.\n';
const LONG = 1000 * 60; // 1 min
const DEFAULT_NAME = DEFAULT_ASSISTANT_SETTINGS.name;

let running: { server: FastifyInstance; host: AssistantHost } | null = null;

afterEach(async () => {
  void running?.host.stop();
  await running?.server.close();
  running = null;
});

async function start(mode: 'scripted' | 'native' = 'scripted') {
  const bench = createTestBench();
  const clock = manualClock();
  const built: AssistantHost[] = [];
  const nextId = counter();
  const { server, manager, config } = await startTestServer(bench, {
    assistant: (owner, settings) => {
      const host = createAssistantHost({
        mode,
        browseRoot: settings.browseRoot,
        manager: owner,
        store: bench.store,
        newId: () => `id-${String(nextId())}`,
        now: clock.now,
        clock,
        levels: createLevelsBroadcast({
          schedule: (task) => {
            task();
          },
        }),
        defaultPersona: DEFAULT_PERSONA,
        projectVoices: createProjectVoices({ dataDirectory: settings.dataDirectory }),
      });
      built.push(host);
      return host;
    },
  });
  const started = built[0];
  if (started === undefined) throw new Error('the host was not built');
  started.start();
  await server.ready();
  running = { server, host: started };
  const post = (url: string, payload?: unknown) =>
    server.inject({
      method: 'POST',
      url,
      headers: FROM_THE_PANEL,
      ...(payload === undefined ? {} : { payload: payload as object }),
    });
  const snapshot = async () =>
    (
      await server.inject({ method: 'GET', url: '/api/assistant', headers: SIGNED_IN })
    ).json<AssistantSnapshot>();
  const settle = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };
  const say = async (text: string) => {
    await post('/api/assistant/simulate', { kind: 'say', text, durationMs: 300 });
    clock.advance(300);
  };
  return {
    server,
    manager,
    config,
    clock,
    post,
    snapshot,
    settle,
    say,
    store: bench.store,
    database: bench.database,
    host: started,
  };
}

describe('the routes of the assistant', () => {
  it('the state shows the settings, the phrases with the name and the view', async () => {
    const { snapshot } = await start();
    const state = await snapshot();
    expect(state.mode).toBe('scripted');
    expect(state.wakePhrases).toEqual(
      state.settings.wakePhrases.map((phrase) => phrase.replace('{nome}', state.settings.name)),
    );
    expect(state.view.status).toMatchObject({ state: 'idle', microphoneOpen: false });
    expect(state.view.persona).toMatchObject({ honesty: 90, humor: 75, problem: null });
  });

  it('with the assistant turned off it refuses to talk, and answers again once it is on', async () => {
    const { post, snapshot, manager } = await start();
    manager.updateSettings({ features: { assistant: false } });
    const refused = await post('/api/assistant/talk', { action: 'tap' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'assistant_off' });
    expect((await post('/api/assistant/announce', { text: 'oi' })).statusCode).toBe(409);
    expect((await snapshot()).view.status.state).toBe('idle');
    manager.updateSettings({ features: { assistant: true } });
    expect((await post('/api/assistant/talk', { action: 'tap' })).statusCode).toBe(204);
  });

  it('a tap turns the call on, and a phrase and the answer go through the service into the caption', async () => {
    const { post, snapshot, say, clock } = await start();
    expect((await post('/api/assistant/talk', { action: 'tap' })).statusCode).toBe(204);
    expect((await snapshot()).view.status.conversation).toBe('open');
    await say('oi');
    clock.advance(LONG);
    const captions = (await snapshot()).view.captions.map((caption) => [
      caption.role,
      caption.text,
    ]);
    expect(captions).toEqual([
      ['person', 'oi'],
      ['assistant', 'Ouvi: oi.'],
    ]);
  });

  it('a spoken request held for a project conversation is sent or dropped from the screen', async () => {
    const { post, snapshot, say, host } = await start();
    const nothing = await post('/api/assistant/pending-request', { action: 'send' });
    expect(nothing.statusCode).toBe(409);
    expect(nothing.json()).toMatchObject({ error: 'none' });
    host.setProjectConversation({
      folder: '/dev/shop',
      sessionId: 'session-1',
      terminalId: 'terminal-1',
      origin: 'opened',
      title: 'Corrige o frete',
      canType: true,
    });
    await post('/api/assistant/talk', { action: 'tap' });
    await say('corrige o frete');
    expect((await snapshot()).view.status.pendingRequest).toMatchObject({
      text: 'corrige o frete',
    });
    const sent = await post('/api/assistant/pending-request', { action: 'send' });
    expect(sent.statusCode).toBe(200);
    expect(sent.json<{ status: AssistantStatus }>().status).toMatchObject({
      pendingRequest: null,
      state: 'thinking',
    });
    await say('e o desconto');
    const dropped = await post('/api/assistant/pending-request', { action: 'cancel' });
    expect(dropped.json<{ status: AssistantStatus }>().status.pendingRequest).toBeNull();
    expect((await snapshot()).view.captions.filter((caption) => caption.role === 'person')).toEqual(
      [
        expect.objectContaining({ text: 'corrige o frete', outcome: 'done' }),
        expect.objectContaining({ text: 'e o desconto', outcome: 'canceled' }),
      ],
    );
  });

  it('mute closes the microphone and answers with the status, and a tap then turns the call on', async () => {
    const { post, snapshot } = await start();
    const muted = await post('/api/assistant/mute', { muted: true });
    expect(muted.json<{ status: AssistantStatus }>().status).toMatchObject({
      muted: true,
      microphoneOpen: false,
    });
    expect((await post('/api/assistant/talk', { action: 'tap' })).statusCode).toBe(204);
    expect((await snapshot()).view.status).toMatchObject({
      conversation: 'open',
      muted: false,
      microphoneOpen: true,
    });
  });

  it('stop silences the voice, and the turn shows as thinking until it ends', async () => {
    const { post, snapshot, say, clock } = await start();
    await post('/api/assistant/talk', { action: 'tap' });
    await say('conta uma história');
    clock.advance(700);
    expect((await snapshot()).view.status.state).toBe('speaking');
    expect((await post('/api/assistant/stop')).statusCode).toBe(204);
    expect((await snapshot()).view.status.state).toBe('thinking');
    clock.advance(LONG);
    expect((await snapshot()).view.status.state).toBe('idle');
  });

  it('interrupt stops the assistant own running turn: it rests, and the answer never comes', async () => {
    const { post, snapshot, say, clock } = await start();
    await post('/api/assistant/talk', { action: 'tap' });
    await say('pensa devagar');
    expect((await snapshot()).view.status).toMatchObject({
      state: 'thinking',
      rootTurnRunning: true,
    });
    expect((await post('/api/assistant/interrupt')).statusCode).toBe(204);
    expect((await snapshot()).view.status).toMatchObject({ state: 'idle', rootTurnRunning: false });
    clock.advance(LONG);
    const view = (await snapshot()).view;
    expect(view.status.state).toBe('idle');
    expect(view.captions.map((caption) => caption.text).join('\n')).not.toContain('Pensei devagar');
  });

  it('interrupt with nothing running changes nothing', async () => {
    const { post, snapshot } = await start();
    const before = (await snapshot()).view.status;
    expect((await post('/api/assistant/interrupt')).statusCode).toBe(204);
    expect((await snapshot()).view.status).toEqual(before);
  });

  it('a change of the settings reaches the assistant: the call by voice opens the microphone', async () => {
    const { post, snapshot, settle } = await start();
    await post('/api/settings', { assistant: { wakeByVoice: true, name: 'Case' } });
    await settle();
    const state = await snapshot();
    expect(state.view.status.microphoneOpen).toBe(true);
    expect(state.wakePhrases).toEqual(['ei Case', 'oi Case', 'ô Case']);
  });

  it('"fica quieto" turns the silent mode on in the settings of the service, and the turn shows as thinking until it ends', async () => {
    const { post, snapshot, say, clock, manager } = await start();
    await post('/api/assistant/talk', { action: 'tap' });
    await say('conta uma história');
    clock.advance(700);
    await say('fica quieto');
    expect(manager.snapshot().settings.assistant?.voiceOn).toBe(false);
    expect((await snapshot()).view.status.state).toBe('thinking');
    clock.advance(LONG);
    expect((await snapshot()).view.status.state).toBe('idle');
  });

  it('an edit of the persona reaches the next turn, and a broken header keeps the last valid one', async () => {
    const { post, snapshot, say, clock, server } = await start();
    const persona = await server.inject({
      method: 'GET',
      url: '/api/assistant/persona',
      headers: SIGNED_IN,
    });
    const path = persona.json<{ path: string }>().path;
    writeFileSync(path, '---\nhonestidade: 95\nhumor: 40\n---\nVocê é {nome}.\n');
    await post('/api/assistant/talk', { action: 'tap' });
    await say('qual o seu humor');
    clock.advance(LONG);
    writeFileSync(path, '---\nhonestidade: 95\nhumor: 4o\n---\nVocê é {nome}.\n');
    await post('/api/assistant/talk', { action: 'tap' });
    await say('e o humor agora');
    clock.advance(LONG);
    const view = (await snapshot()).view;
    expect(
      view.captions
        .filter((caption) => caption.role === 'assistant')
        .map((caption) => caption.text),
    ).toEqual([
      'Humor em 40 por cento. Honestidade em 95 por cento.',
      'Humor em 40 por cento. Honestidade em 95 por cento.',
    ]);
    expect(view.persona).toMatchObject({
      humor: 40,
      problem: { line: 3, problem: 'not_a_number' },
    });
  });

  it('restoring the persona keeps a copy and writes the default back', async () => {
    const { post, server } = await start();
    const { path } = (
      await server.inject({ method: 'GET', url: '/api/assistant/persona', headers: SIGNED_IN })
    ).json<{ path: string }>();
    writeFileSync(path, '---\nhonestidade: 1\nhumor: 1\n---\nMeu.\n');
    const restored = (await post('/api/assistant/persona/restore')).json<{ backup: string }>();
    expect(readFileSync(path, 'utf8')).toBe(DEFAULT_PERSONA);
    expect(readFileSync(restored.backup, 'utf8')).toContain('Meu.');
  });

  it('the persona file lives in the home of the assistant, inside the folder of the projects', async () => {
    const { server, config } = await start();
    const persona = await server.inject({
      method: 'GET',
      url: '/api/assistant/persona',
      headers: SIGNED_IN,
    });
    expect(persona.json<{ path: string }>().path).toBe(
      join(config.browseRoot, '.claude', 'assistant.md'),
    );
  });

  it('a change of the home keeps the assistant file in the projects folder, and the home is created', async () => {
    const { server, post, config, host } = await start();
    const home = join(config.browseRoot, 'outra-casa');
    await post('/api/settings', { assistant: { home } });
    const persona = await server.inject({
      method: 'GET',
      url: '/api/assistant/persona',
      headers: SIGNED_IN,
    });
    expect(persona.json<{ path: string }>().path).toBe(
      join(config.browseRoot, '.claude', 'assistant.md'),
    );
    expect(host.home()).toBe(home);
    expect(existsSync(home)).toBe(true);
  });

  it('the name in the assistant file is the name the assistant answers to', async () => {
    const { server, config, snapshot } = await start();
    writeFileSync(
      join(config.browseRoot, '.claude', 'assistant.md'),
      '---\nname: Hub\nwake: ei {nome}\nhonestidade: 90\nhumor: 75\n---\nVocê é {nome}.\n',
    );
    await server.inject({ method: 'GET', url: '/api/assistant/persona', headers: SIGNED_IN });
    expect((await snapshot()).settings.name).toBe('Hub');
    expect((await snapshot()).wakePhrases).toEqual(['ei Hub']);
  });

  it('a change of identity from the screen is written to the assistant file, and the rest of it stays', async () => {
    const { post, snapshot, config, server } = await start();
    await server.inject({ method: 'GET', url: '/api/assistant/persona', headers: SIGNED_IN });
    const file = join(config.browseRoot, '.claude', 'assistant.md');
    const before = readFileSync(file, 'utf8');
    const answer = await post('/api/assistant/identity', {
      name: 'Mestre',
      wakePhrases: ['ei {nome}', 'oi {nome}'],
    });
    expect(answer.json()).toMatchObject({
      persona: { identity: { name: 'Mestre', wakePhrases: ['ei {nome}', 'oi {nome}'] } },
    });
    const after = readFileSync(file, 'utf8');
    expect(after).toContain('name: Mestre');
    expect(after).toContain('wake: ei {nome}, oi {nome}');
    expect(after.slice(after.lastIndexOf('---'))).toBe(before.slice(before.lastIndexOf('---')));
    expect((await snapshot()).settings.name).toBe('Mestre');
  });

  it('the assistants are the one of the projects folder and one per project with its own file', async () => {
    const { server, post, config } = await start();
    const project = join(config.browseRoot, 'oficina');
    mkdirSync(join(project, '.claude'), { recursive: true });
    writeFileSync(
      join(project, '.claude', 'assistant.md'),
      '---\nname: Oficina\nhonestidade: 90\nhumor: 75\n---\n',
    );
    await post('/api/projects', { path: project });
    const listed = await server.inject({
      method: 'GET',
      url: '/api/assistants',
      headers: SIGNED_IN,
    });
    expect(listed.json<{ assistants: { name: string; folder: string }[] }>().assistants).toEqual([
      expect.objectContaining({ id: 'root', folder: config.browseRoot }),
      expect.objectContaining({ name: 'Oficina', folder: project }),
    ]);
  });

  it('a window on another folder changes the assistant at once, with no notice of the change, while the turn of the other window goes on', async () => {
    const { post, config, store, say, clock, host } = await start();
    const project = join(config.browseRoot, 'oficina');
    mkdirSync(join(project, '.claude'), { recursive: true });
    writeFileSync(
      join(project, '.claude', 'assistant.md'),
      '---\nname: Oficina\nhonestidade: 90\nhumor: 75\n---\n',
    );
    await post('/api/projects', { path: project });
    const recorded: string[] = [];
    store.subscribe((event) => recorded.push(event.type));
    const assistantOf = async (folders: string[]) =>
      (await post('/api/assistant/window-assistant', { folders })).json<{
        assistant: { name: string };
      }>().assistant.name;
    expect(await assistantOf([project])).toBe('Oficina');
    expect(await assistantOf([])).toBe(DEFAULT_NAME);
    await post('/api/assistant/talk', { action: 'tap' });
    await say('conta uma história');
    clock.advance(1000);
    expect(await assistantOf([project])).toBe('Oficina');
    expect(host.snapshot().view.windows[config.browseRoot]?.status.state).toBe('speaking');
    expect(host.snapshot().view.status.state).toBe('idle');
    expect(recorded).not.toContain('assistant.window_assistant_changed');
  });

  it('a window placed behind on load shows its own face at once, and the window in front keeps the front', async () => {
    const { post, config, store } = await start();
    const shop = join(config.browseRoot, 'shop');
    const garage = join(config.browseRoot, 'garage');
    mkdirSync(shop, { recursive: true });
    mkdirSync(garage, { recursive: true });
    const placedFirst = await post('/api/assistant/window-face', { folder: shop });
    expect(placedFirst.json()).toMatchObject({ face: { status: { conversation: 'asleep' } } });
    await post('/api/assistant/window-assistant', { folders: [garage] });
    await post('/api/assistant/window-face', { folder: shop });
    const view = (await post('/api/assistant/window-face', { folder: shop })).json<{
      face: { status: { microphoneOpen: boolean } } | null;
    }>();
    expect(view.face?.status.microphoneOpen).toBe(false);
    const fronts = store
      .readAfter(0)
      .flatMap((event) =>
        event.type === 'assistant.front_window_changed' ? [event.payload.folder] : [],
      );
    expect(fronts).toEqual([null, garage]);
  });

  it('the stop of a face names its window folder and never cuts the speech of another window', async () => {
    const { post, config, say, clock, host } = await start();
    const shop = join(config.browseRoot, 'shop');
    const garage = join(config.browseRoot, 'garage');
    mkdirSync(shop, { recursive: true });
    mkdirSync(garage, { recursive: true });
    await post('/api/assistant/window-assistant', { folders: [shop] });
    await post('/api/assistant/talk', { action: 'tap' });
    await say('conta uma história');
    clock.advance(1000);
    await post('/api/assistant/window-assistant', { folders: [garage] });
    const shopState = () => host.snapshot().view.windows[shop]?.status.state;
    expect(shopState()).toBe('speaking');
    expect((await post('/api/assistant/stop', { folder: garage })).statusCode).toBe(204);
    expect((await post('/api/assistant/stop')).statusCode).toBe(204);
    expect(shopState()).toBe('speaking');
    await post('/api/assistant/stop', { folder: shop });
    expect(shopState()).not.toBe('speaking');
    expect(host.snapshot().view.windows[shop]?.captions.at(-1)).toMatchObject({ cut: true });
  });

  it('an announcement is spoken through the assistant and shows as speaking until it ends', async () => {
    const { post, snapshot, clock } = await start();
    expect((await post('/api/assistant/announce', { text: 'Estou ouvindo.' })).statusCode).toBe(
      204,
    );
    expect((await snapshot()).view.status.state).toBe('speaking');
    clock.advance(LONG);
    expect((await snapshot()).view.status.state).toBe('idle');
    await post('/api/settings', { assistant: { voiceOn: false } });
    const refused = await post('/api/assistant/announce', { text: 'Estou ouvindo.' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'voice_off' });
  });

  it('a request waiting for the project shows in the status, is sent or cancelled on request, and nothing waiting is a 409', async () => {
    const { post, snapshot } = await start();
    await post('/api/assistant/simulate', { kind: 'pending_request', text: 'roda os testes' });
    expect((await snapshot()).view.status.pendingRequest).toMatchObject({ text: 'roda os testes' });
    const cancelled = await post('/api/assistant/pending-request', { action: 'cancel' });
    expect(cancelled.json()).toMatchObject({ status: { pendingRequest: null } });
    expect((await snapshot()).view.captions.at(-1)).toMatchObject({
      role: 'person',
      text: 'roda os testes',
      outcome: 'canceled',
    });
    const none = await post('/api/assistant/pending-request', { action: 'send' });
    expect(none.statusCode).toBe(409);
    expect(none.json()).toMatchObject({ error: 'none' });
    await post('/api/assistant/simulate', { kind: 'pending_request', text: 'conta uma história' });
    await post('/api/assistant/pending-request', { action: 'send' });
    expect(
      (await snapshot()).view.captions.findLast(
        (caption) => caption.role === 'person' && caption.outcome === 'done',
      )?.text,
    ).toBe('conta uma história');
  });

  it('a simulated wait in the terminal shows the face waiting for it, and its end says how it ended', async () => {
    const { post, snapshot } = await start();
    await post('/api/assistant/simulate', { kind: 'terminal_wait', waitingFor: 'question' });
    expect((await snapshot()).view.status).toMatchObject({
      state: 'waiting',
      projectConversation: { waitingInTerminal: true, waitingFor: 'question' },
    });
    await post('/api/assistant/simulate', { kind: 'terminal_wait', waitingFor: 'permission' });
    await post('/api/assistant/simulate', {
      kind: 'terminal_wait',
      waitingFor: null,
      outcome: 'allowed',
    });
    const { status } = (await snapshot()).view;
    expect(status.state).not.toBe('waiting');
    expect(status.projectConversation).toMatchObject({
      waitingInTerminal: false,
      waitingFor: null,
      waitEnded: { kind: 'permission', outcome: 'allowed' },
    });
    await post('/api/assistant/simulate', { kind: 'terminal_wait', waitingFor: null });
    expect((await snapshot()).view.status.projectConversation).toBeNull();
  });

  it('the voices are listed, one is installed only on request, and a refused download says why', async () => {
    const { server, post } = await start();
    const listed = await server.inject({
      method: 'GET',
      url: '/api/assistant/voices',
      headers: SIGNED_IN,
    });
    const voices = listed.json<{ voices: { id: string; installed: boolean; language: string }[] }>()
      .voices;
    expect(voices.filter((voice) => voice.installed).map((voice) => voice.language)).toEqual([
      'pt-BR',
      'pt-BR',
      'pt-BR',
    ]);
    expect(voices.find((voice) => voice.id === 'bf_emma')?.installed).toBe(false);
    const installed = await post('/api/assistant/voices/bf_emma/install');
    expect(installed.json()).toMatchObject({ voice: { id: 'bf_emma', installed: true } });
    const refused = await post('/api/assistant/voices/bf_lily/install');
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'tls' });
    expect((await post('/api/assistant/voices/nobody/install')).json()).toMatchObject({
      error: 'unknown_voice',
    });
  });

  it('a voice that is not installed is refused as the voice, in the settings and in the identity', async () => {
    const { post } = await start();
    for (const [url, payload] of [
      ['/api/settings', { assistant: { voice: 'bf_emma' } }],
      ['/api/assistant/identity', { voice: 'bf_emma' }],
    ] as const) {
      const refused = await post(url, payload);
      expect(refused.statusCode).toBe(409);
      expect(refused.json()).toMatchObject({
        error: 'voice_not_installed',
        message: expect.stringContaining('Install it first') as unknown,
      });
    }
    expect((await post('/api/settings', { assistant: { voice: 'nobody' } })).statusCode).toBe(409);
    await post('/api/assistant/voices/bf_emma/install');
    expect((await post('/api/settings', { assistant: { voice: 'bf_emma' } })).statusCode).toBe(200);
    expect((await post('/api/assistant/identity', { voice: 'pf_dora' })).statusCode).toBe(200);
  });

  it('a conversation is chosen for the folder among the assistant ones, never while open in Claude Code', async () => {
    const { server, post, store } = await start();
    store.append({ type: 'assistant.conversation_started', payload: { sessionId: 'claude-1' } });
    const listed = await server.inject({
      method: 'GET',
      url: '/api/assistant/conversation',
      headers: SIGNED_IN,
    });
    expect(listed.json()).toMatchObject({
      chosen: null,
      current: 'claude-1',
      conversations: [{ sessionId: 'claude-1' }],
    });
    const unknown = await post('/api/assistant/conversation', { sessionId: 'someone-else' });
    expect(unknown.statusCode).toBe(409);
    expect(unknown.json()).toMatchObject({ error: 'unknown' });
    const fresh = await post('/api/assistant/conversation', { sessionId: null });
    expect(fresh.json()).toMatchObject({ chosen: { sessionId: null }, current: null });
    await post('/api/assistant/simulate', { kind: 'hand_over', terminalId: 'terminal-x' });
    const open = await post('/api/assistant/conversation', { sessionId: 'claude-1' });
    expect(open.json()).toMatchObject({ error: 'handed_over' });
    await post('/api/assistant/simulate', { kind: 'hand_over', terminalId: null });
  });

  it('the native window is unavailable without the helper; with it, the button shows and hides it', async () => {
    const { post } = await start();
    const refused = await post('/api/assistant/window', { visible: true });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'unavailable' });
    await post('/api/assistant/simulate', { kind: 'helper', installed: true });
    const shown = await post('/api/assistant/window', { visible: true });
    expect(shown.json<{ status: AssistantStatus }>().status.window).toMatchObject({
      available: true,
      visible: true,
    });

    const hidden = await post('/api/assistant/window', { visible: false });
    expect(hidden.json<{ status: AssistantStatus }>().status.window.visible).toBe(false);
    await post('/api/assistant/simulate', { kind: 'helper', installed: false });
    expect((await post('/api/assistant/window', { visible: false })).statusCode).toBe(409);
  });

  it('the simulated voice lists audio devices for the face, and null clears them', async () => {
    const { post, snapshot } = await start();
    const audioDevices = {
      input: { id: 'usb-mic', name: 'Desk Microphone' },
      output: { id: 'speakers', name: 'Desk Speakers' },
      inputs: [{ id: 'usb-mic', name: 'Desk Microphone' }],
      outputs: [{ id: 'speakers', name: 'Desk Speakers' }],
    };
    await post('/api/assistant/simulate', { kind: 'audio_devices', audioDevices });
    expect((await snapshot()).view.audioDevices).toEqual(audioDevices);
    await post('/api/assistant/simulate', { kind: 'audio_devices', audioDevices: null });
    expect((await snapshot()).view.audioDevices).toBeNull();
  });

  it('a dictation for a session sends the phrase to that session and not to the assistant', async () => {
    const { post, snapshot, clock, store } = await start();
    expect(
      (await post('/api/assistant/dictate', { sessionId: 's1', action: 'tap' })).statusCode,
    ).toBe(204);
    expect((await snapshot()).view.status.dictatingFor).toBe('s1');
    await post('/api/assistant/simulate', {
      kind: 'say',
      text: 'corrige o total',
      durationMs: 300,
    });
    clock.advance(300);
    const heard = store
      .readAfter(0)
      .flatMap((event) => (event.type === 'assistant.dictation_heard' ? [event.payload] : []));
    expect(heard).toEqual([expect.objectContaining({ sessionId: 's1', text: 'corrige o total' })]);
    expect((await snapshot()).view.captions).toEqual([]);
  });

  it('a dictation with the microphone closed is accepted: the press opens it', async () => {
    const { post } = await start();
    await post('/api/assistant/mute', { muted: true });
    const accepted = await post('/api/assistant/dictate', { sessionId: 's1', action: 'tap' });
    expect(accepted.statusCode).toBe(204);
  });

  it('the scripted source proposes items that wait, with their class and the setting change', async () => {
    const { post, snapshot } = await start();
    await post('/api/assistant/simulate', {
      kind: 'propose',
      summary: 'Mudar o modelo',
      gateClass: 'authorize',
      setting: { key: 'model', before: 'sonnet', after: 'opus' },
    });
    await post('/api/assistant/simulate', {
      kind: 'propose',
      summary: 'Publicar',
      gateClass: 'screen_only',
    });
    const items = (await snapshot()).view.items;
    expect(items.map((item) => [item.summary, item.gateClass, item.state])).toEqual([
      ['Mudar o modelo', 'authorize', 'proposed'],
      ['Publicar', 'screen_only', 'proposed'],
    ]);
    expect(items[0]?.setting).toEqual({ key: 'model', before: 'sonnet', after: 'opus' });
  });

  it('also open in Claude Code, the status names the terminal and talking still works', async () => {
    const { post, snapshot } = await start();
    await post('/api/assistant/simulate', { kind: 'hand_over', terminalId: 'terminal-7' });
    expect((await snapshot()).view.status).toMatchObject({
      state: 'idle',
      handedOverTo: 'terminal-7',
    });
    expect((await post('/api/assistant/talk', { action: 'tap' })).statusCode).toBe(204);
    await post('/api/assistant/simulate', { kind: 'hand_over', terminalId: null });
    expect((await snapshot()).view.status.handedOverTo).toBeNull();
  });

  it('without a real pipeline it is unavailable, and the simulation route does not exist', async () => {
    const { post, snapshot } = await start('native');
    expect((await snapshot()).view.status).toMatchObject({
      state: 'unavailable',
      reason: 'no_voice_pipeline',
    });
    expect((await post('/api/assistant/talk', { action: 'tap' })).json()).toMatchObject({
      error: 'unavailable',
    });
    expect((await post('/api/assistant/simulate', { kind: 'wake' })).statusCode).toBe(404);
  });

  it('the simulation answers whether the phrase was heard', async () => {
    const { post } = await start();
    expect((await post('/api/assistant/simulate', { kind: 'wake' })).json()).toEqual({
      heard: false,
    });
  });

  it('the levels go out on their own socket, and never into the event store', async () => {
    const { server, post, clock, manager } = await start();
    const frames: LevelsFrame[] = [];
    const socket = await server.injectWS(
      '/api/assistant/levels',
      { headers: FROM_THE_PANEL },
      {
        onInit: (client) => {
          client.on('message', (raw: Buffer) =>
            frames.push(JSON.parse(raw.toString('utf8')) as LevelsFrame),
          );
        },
      },
    );
    const eventsBefore = manager.snapshot().lastEventId;
    await post('/api/assistant/simulate', { kind: 'microphone_released' });
    await post('/api/assistant/talk', { action: 'tap' });
    const eventsAfterTheTap = manager.snapshot().lastEventId;
    clock.advance(500);
    await expect.poll(() => frames.length).toBeGreaterThan(5);
    expect(manager.snapshot().lastEventId).toBe(eventsAfterTheTap);
    expect(eventsAfterTheTap).toBeGreaterThan(eventsBefore);
    socket.terminate();
  });

  it('the spectrum rides with the levels on their socket, and never reaches the event store', async () => {
    const { server, post, clock, database } = await start();
    const frames: LevelsFrame[] = [];
    const socket = await server.injectWS(
      '/api/assistant/levels',
      { headers: FROM_THE_PANEL },
      {
        onInit: (client) => {
          client.on('message', (raw: Buffer) =>
            frames.push(levelsFrameSchema.parse(JSON.parse(raw.toString('utf8')))),
          );
        },
      },
    );
    await post('/api/assistant/simulate', { kind: 'microphone_released' });
    await post('/api/assistant/talk', { action: 'tap' });
    await post('/api/assistant/simulate', { kind: 'say', text: 'abre o loop', durationMs: 400 });
    clock.advance(400);
    await expect
      .poll(() => frames.filter((frame) => frame.inputBands?.some((band) => band > 0)).length)
      .toBeGreaterThan(3);
    expect(frames.every((frame) => frame.inputBands?.length === LEVELS_BAND_COUNT)).toBe(true);
    expect(frames.every((frame) => frame.outputBands?.length === LEVELS_BAND_COUNT)).toBe(true);
    const stored = JSON.stringify(database.prepare('SELECT * FROM events').all());
    expect(stored).not.toMatch(/Bands/);
    socket.terminate();
  });

  it('a screen inside the editor opens the levels with a ticket', async () => {
    const { server } = await start();
    const ticket = (
      await server.inject({ method: 'POST', url: '/api/events/ticket', headers: FROM_THE_PANEL })
    ).json<{ ticket: string }>().ticket;
    const socket = await server.injectWS(`/api/assistant/levels?ticket=${ticket}`, {
      headers: { host: SIGNED_IN.host, origin: FROM_THE_PANEL.origin },
    });
    expect(socket.readyState).toBe(socket.OPEN);
    socket.terminate();
    await expect(
      server.injectWS(`/api/assistant/levels?ticket=${ticket}`, {
        headers: { host: SIGNED_IN.host, origin: FROM_THE_PANEL.origin },
      }),
    ).rejects.toThrow(/401/);
  });

  it('the hand-over recorded by the service before a restart is still in force after it', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    manager.recordAssistantEvent({
      type: 'assistant.handed_over',
      payload: { terminalId: 'terminal-9', sessionId: 's' },
    });
    const clock = manualClock();
    const host = createAssistantHost({
      mode: 'scripted',
      browseRoot: bench.projectPath,
      manager,
      store: bench.store,
      newId: () => 'id',
      now: clock.now,
      clock,
      defaultPersona: DEFAULT_PERSONA,
    });
    host.start();
    expect(host.snapshot().view.status).toMatchObject({ handedOverTo: 'terminal-9' });
    manager.recordAssistantEvent({
      type: 'assistant.terminal_seen',
      payload: { permissionMode: 'plan' },
    });
    expect(host.snapshot().view.status.terminalPermissionMode).toBe('plan');
    manager.recordAssistantEvent({
      type: 'assistant.taken_back',
      payload: { sessionId: 's', reason: 'terminal_closed' },
    });
    expect(host.snapshot().view.status.handedOverTo).toBeNull();
    expect(host.snapshot().view.status.terminalPermissionMode).toBeNull();
    void host.stop();
  });

  it('in the simulated mode, an item can be marked as shown and answered by a click', async () => {
    const { post, snapshot, store } = await start();
    await post('/api/assistant/simulate', {
      kind: 'propose',
      summary: 'Mesclar',
      gateClass: 'authorize',
    });
    const [waiting] = (await snapshot()).view.items;
    if (waiting === undefined) throw new Error('nothing waits');
    expect((await post(`/api/assistant/items/${waiting.id}/shown`)).statusCode).toBe(204);
    expect((await snapshot()).view.items[0]?.state).toBe('shown');
    const answered = await post(`/api/assistant/items/${waiting.id}/answer`, { decision: 'deny' });
    expect(answered.json()).toEqual({ refusal: null, approved: [], denied: [waiting.id] });
    expect((await snapshot()).view.items).toEqual([]);
    expect(
      store
        .readAfter(0)
        .flatMap((event) =>
          event.type === 'assistant.gate.decided' ? [event.payload.decision] : [],
        ),
    ).toEqual(['denied']);
    expect(
      (await post(`/api/assistant/items/${waiting.id}/answer`, { decision: 'approve' })).statusCode,
    ).toBe(404);
    expect((await post('/api/assistant/items/nothing/shown')).statusCode).toBe(404);
  });

  it('an approved item leaves the list with the approval', async () => {
    const { post, snapshot } = await start();
    await post('/api/assistant/simulate', {
      kind: 'propose',
      summary: 'Mesclar',
      gateClass: 'authorize',
    });
    const id = (await snapshot()).view.items[0]?.id ?? '';
    expect(
      (await post(`/api/assistant/items/${id}/answer`, { decision: 'approve' })).json(),
    ).toEqual({
      refusal: null,
      approved: [id],
      denied: [],
    });
  });

  it('in the simulated mode, a command goes out, the first window claims it and finishes it', async () => {
    const { post, store } = await start();
    await post('/api/assistant/simulate', {
      kind: 'command',
      command: { kind: 'focus_terminal', sessionId: 's1' },
    });
    const requested = store
      .readAfter(0)
      .flatMap((event) => (event.type === 'assistant.command_requested' ? [event.payload] : []));
    const commandId = requested[0]?.commandId ?? '';
    expect(requested[0]?.command).toEqual({ kind: 'focus_terminal', sessionId: 's1' });
    expect(
      (await post(`/api/assistant/commands/${commandId}/claim`, { windowId: 'w1' })).statusCode,
    ).toBe(204);
    expect(
      (await post(`/api/assistant/commands/${commandId}/claim`, { windowId: 'w2' })).statusCode,
    ).toBe(409);
    expect(
      (await post(`/api/assistant/commands/${commandId}/result`, { windowId: 'w2', ok: true }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await post(`/api/assistant/commands/${commandId}/result`, {
          windowId: 'w1',
          ok: false,
          message: 'no',
        })
      ).statusCode,
    ).toBe(204);
    expect(
      store
        .readAfter(0)
        .flatMap((event) => (event.type === 'assistant.command_finished' ? [event.payload] : [])),
    ).toEqual([{ commandId, outcome: 'failed', message: 'no' }]);
    expect(
      (await post('/api/assistant/commands/nobody/claim', { windowId: 'w1' })).statusCode,
    ).toBe(404);
  });

  it('a command carried out reports done', async () => {
    const { post, store } = await start();
    await post('/api/assistant/simulate', {
      kind: 'command',
      command: { kind: 'type_into_session', sessionId: 's1', text: 'oi' },
    });
    const commandId =
      store
        .readAfter(0)
        .flatMap((event) =>
          event.type === 'assistant.command_requested' ? [event.payload.commandId] : [],
        )[0] ?? '';
    await post(`/api/assistant/commands/${commandId}/claim`, { windowId: 'w1' });
    await post(`/api/assistant/commands/${commandId}/result`, { windowId: 'w1', ok: true });
    expect(
      store
        .readAfter(0)
        .flatMap((event) =>
          event.type === 'assistant.command_finished' ? [event.payload.outcome] : [],
        ),
    ).toEqual(['done']);
  });
});

describe('the voice kept per project', () => {
  const PROJECT_VOICE = 'pf_dora';
  const ASSISTANT_VOICE = DEFAULT_ASSISTANT_SETTINGS.voice;

  async function startWithProjects() {
    const started = await start();
    const { config, post, manager } = started;
    const project = (name: string) => {
      const folder = join(config.browseRoot, name);
      mkdirSync(folder, { recursive: true });
      return folder;
    };
    const personaFile = join(config.browseRoot, '.claude', 'assistant.md');
    return {
      ...started,
      shop: project('shop'),
      garage: project('garage'),
      personaFile,
      personaBefore: readFileSync(personaFile, 'utf8'),
      focus: (folders: string[]) => post('/api/assistant/window-assistant', { folders }),
      keptFor: (folder: string) =>
        createProjectVoices({ dataDirectory: config.dataDirectory }).voiceOf(folder),
      storedVoice: () => assistantSettingsOf(manager.snapshot().settings).voice,
      faceVoice: () => effectiveAssistantSettings(manager.snapshot()).voice,
    };
  }

  it('chosen in the settings with a project window, it is kept for that project, and the settings and the persona stay', async () => {
    const { post, host, shop, focus, keptFor, storedVoice, faceVoice, ...files } =
      await startWithProjects();
    await focus([shop]);
    const answer = await post('/api/settings', { assistant: { voice: PROJECT_VOICE } });
    expect(answer.statusCode).toBe(200);
    expect(keptFor(shop)).toBe(PROJECT_VOICE);
    expect(host.voice()).toBe(PROJECT_VOICE);
    expect(host.snapshot().settings.voice).toBe(PROJECT_VOICE);
    expect(faceVoice()).toBe(PROJECT_VOICE);
    expect(storedVoice()).toBe(ASSISTANT_VOICE);
    expect(readFileSync(files.personaFile, 'utf8')).toBe(files.personaBefore);
  });

  it('chosen with other settings, only the voice goes to the project', async () => {
    const { post, shop, focus, keptFor, storedVoice, manager } = await startWithProjects();
    await focus([shop]);
    await post('/api/settings', { assistant: { voice: PROJECT_VOICE, wakeByVoice: true } });
    expect(keptFor(shop)).toBe(PROJECT_VOICE);
    expect(storedVoice()).toBe(ASSISTANT_VOICE);
    expect(assistantSettingsOf(manager.snapshot().settings).wakeByVoice).toBe(true);
  });

  it('declared in the persona and changed through the identity, it is kept for the project and the persona is not rewritten', async () => {
    const { post, shop, focus, keptFor, personaFile } = await startWithProjects();
    writeFileSync(personaFile, '---\nvoice: pm_santa\nhonestidade: 90\nhumor: 75\n---\nOi.\n');
    const declared = readFileSync(personaFile, 'utf8');
    await focus([shop]);
    const answer = await post('/api/assistant/identity', { voice: PROJECT_VOICE, name: 'Nina' });
    expect(answer.statusCode).toBe(200);
    expect(keptFor(shop)).toBe(PROJECT_VOICE);
    const after = readFileSync(personaFile, 'utf8');
    expect(after).toContain('voice: pm_santa');
    expect(after).toContain('name: Nina');
    expect(after).not.toBe(declared);
  });

  it('a voice that is not installed is still refused, and nothing is kept for the project', async () => {
    const { post, shop, focus, keptFor } = await startWithProjects();
    await focus([shop]);
    expect((await post('/api/settings', { assistant: { voice: 'bf_emma' } })).statusCode).toBe(409);
    expect((await post('/api/assistant/identity', { voice: 'bf_emma' })).statusCode).toBe(409);
    expect(keptFor(shop)).toBeNull();
  });

  it('follows the focused window: the project voice in its window, the assistant voice elsewhere', async () => {
    const { post, host, shop, garage, focus, faceVoice, config } = await startWithProjects();
    await focus([shop]);
    await post('/api/settings', { assistant: { voice: PROJECT_VOICE } });
    const voices = () => [host.voice(), faceVoice()];
    await focus([garage]);
    expect(voices()).toEqual([ASSISTANT_VOICE, ASSISTANT_VOICE]);
    await focus([config.browseRoot]);
    expect(voices()).toEqual([ASSISTANT_VOICE, ASSISTANT_VOICE]);
    await focus([shop]);
    expect(voices()).toEqual([PROJECT_VOICE, PROJECT_VOICE]);
    await focus([]);
    expect(voices()).toEqual([ASSISTANT_VOICE, ASSISTANT_VOICE]);
    const { windows } = host.snapshot().view;
    expect(windows[shop]?.projectVoice?.voice).toBe(PROJECT_VOICE);
    expect(windows[garage]?.projectVoice).toBeNull();
    expect(windows[config.browseRoot]?.projectVoice).toBeNull();
  });

  it('gives the voice of a folder whatever window is in front: its own project voice, or the assistant voice', async () => {
    const { post, host, shop, garage, focus } = await startWithProjects();
    await focus([shop]);
    await post('/api/settings', { assistant: { voice: PROJECT_VOICE } });
    await focus([garage]);
    expect(host.voiceOfFolder(shop)).toBe(PROJECT_VOICE);
    expect(host.voiceOfFolder(garage)).toBe(ASSISTANT_VOICE);
    expect(host.voiceOfFolder(null)).toBe(ASSISTANT_VOICE);
  });

  it('in the root folder or a folder with its own assistant file, the voice changes as before', async () => {
    const { post, host, focus, keptFor, storedVoice, config } = await startWithProjects();
    const workshop = join(config.browseRoot, 'workshop');
    mkdirSync(join(workshop, '.claude'), { recursive: true });
    writeFileSync(
      join(workshop, '.claude', 'assistant.md'),
      '---\nname: Nina\nhonestidade: 90\nhumor: 75\n---\n',
    );
    await post('/api/projects', { path: workshop });
    await focus([workshop]);
    await post('/api/settings', { assistant: { voice: PROJECT_VOICE } });
    expect(keptFor(workshop)).toBeNull();
    expect(storedVoice()).toBe(PROJECT_VOICE);
    await focus([config.browseRoot]);
    await post('/api/settings', { assistant: { voice: 'pm_santa' } });
    expect(keptFor(config.browseRoot)).toBeNull();
    expect(storedVoice()).toBe('pm_santa');
    expect(host.voice()).toBe('pm_santa');
  });

  it('a service started again speaks with the project voice once the window says where it is', async () => {
    const { post, shop, focus, manager, store, config } = await startWithProjects();
    await focus([shop]);
    await post('/api/settings', { assistant: { voice: PROJECT_VOICE } });
    await running?.host.stop();
    const clock = manualClock();
    const again = createAssistantHost({
      mode: 'scripted',
      browseRoot: config.browseRoot,
      manager,
      store,
      newId: () => 'id',
      now: clock.now,
      clock,
      defaultPersona: DEFAULT_PERSONA,
      projectVoices: createProjectVoices({ dataDirectory: config.dataDirectory }),
    });
    again.start();
    expect(again.voice()).toBe(ASSISTANT_VOICE);
    expect(effectiveAssistantSettings(manager.snapshot()).voice).toBe(ASSISTANT_VOICE);
    again.windowAssistant([shop]);
    expect(again.voice()).toBe(PROJECT_VOICE);
    void again.stop();
  });
});
