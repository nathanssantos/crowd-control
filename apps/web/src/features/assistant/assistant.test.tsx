import { emptyAssistantView, emptyWorkspace } from '@crowd-control/core';
import {
  type AttachedImage,
  type AssistantCaption,
  type AssistantSettings,
  type AssistantStatus,
  type AssistantView,
  DEFAULT_ASSISTANT_SETTINGS,
  type PersonaView,
  type ProposalItem,
  ROOT_ASSISTANT_ID,
  type SavedSettings,
  STARTING_ASSISTANT_STATUS,
} from '@crowd-control/protocol';
import { act, waitFor, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient, LevelsStreamHandlers } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { embedPage, PANEL_ORIGIN } from '../../testing/embedding.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { VOICES } from '../../testing/fixtures.ts';
import { AssistantPage } from './AssistantPage.tsx';

const NAME = 'Case';
const AT = '2026-11-28T12:00:00.000Z';
const IDLE: AssistantStatus = { ...STARTING_ASSISTANT_STATUS, state: 'idle', reason: null };

function caption(overrides: Partial<AssistantCaption>): AssistantCaption {
  return {
    id: 'c',
    assistantId: ROOT_ASSISTANT_ID,
    role: 'person',
    text: '',
    at: AT,
    voiced: 0,
    cut: false,
    outcome: 'done',
    ...overrides,
  };
}

interface Scene {
  status?: Partial<AssistantStatus>;
  captions?: AssistantCaption[];
  persona?: PersonaView | null;
  wakeByVoice?: boolean;
  settings?: Partial<AssistantSettings>;
  items?: ProposalItem[];
  windows?: AssistantView['windows'];
  audioDevices?: AssistantView['audioDevices'];
  attachments?: AttachedImage[];
  client?: Partial<ApiClient>;
}

function renderFace(scene: Scene = {}) {
  const store = createPanelStore();
  store.getState().seedWorkspace({
    ...emptyWorkspace(),
    settings: {
      alertsEnabled: true,
      assistant: {
        ...DEFAULT_ASSISTANT_SETTINGS,
        name: NAME,
        wakeByVoice: scene.wakeByVoice ?? false,
        ...scene.settings,
      },
    },
    assistant: {
      ...emptyAssistantView(),
      status: { ...IDLE, ...scene.status },
      captions: scene.captions ?? [],
      persona: scene.persona ?? null,
      items: scene.items ?? [],
      windows: scene.windows ?? {},
      audioDevices: scene.audioDevices ?? null,
      attachments: scene.attachments ?? [],
    },
  });
  const assistantTalk = vi.fn<ApiClient['assistantTalk']>().mockResolvedValue(undefined);
  const assistantStop = vi.fn<ApiClient['assistantStop']>().mockResolvedValue(undefined);
  const updateSettings = vi
    .fn<ApiClient['updateSettings']>()
    .mockResolvedValue({ settings: { alertsEnabled: true }, lastEventId: 0 });
  const levels: LevelsStreamHandlers[] = [];
  const openAssistantLevels = vi.fn((handlers: LevelsStreamHandlers) => {
    levels.push(handlers);
    return { close: vi.fn() };
  });
  const rendered = renderWithPanel(<AssistantPage />, {
    store,
    client: fakeClient({
      assistantTalk,
      assistantStop,
      updateSettings,
      openAssistantLevels,
      ...scene.client,
    }),
  });
  return {
    assistantTalk,
    assistantStop,
    updateSettings,
    openAssistantLevels,
    levels,
    store,
    unmount: rendered.unmount,
    user: userEvent.setup(),
  };
}

function heldSaves() {
  const held: { resolve: (saved: SavedSettings) => void; reject: (error: unknown) => void }[] = [];
  const updateSettings = vi.fn<ApiClient['updateSettings']>(
    () =>
      new Promise<SavedSettings>((resolve, reject) => {
        held.push({ resolve, reject });
      }),
  );
  const oldest = () => {
    const first = held.shift();
    if (first === undefined) throw new Error('no save is waiting for an answer');
    return first;
  };
  return {
    updateSettings,
    pending: () => held.length,
    answer: ({ lastEventId }: { lastEventId: number }) => {
      oldest().resolve({ settings: { alertsEnabled: true }, lastEventId });
    },
    refuse: () => {
      oldest().reject(new ApiError({ status: 500, code: 'failed', message: 'refused' }));
    },
  };
}

function echoReviewBeforeSending(
  store: ReturnType<typeof createPanelStore>,
  { id, on }: { id: number; on: boolean },
) {
  const { settings } = store.getState().workspace;
  store.getState().applyEvent({
    id,
    at: AT,
    stream: 'workspace',
    type: 'workspace.settings_changed',
    payload: {
      settings: {
        ...settings,
        assistant: {
          ...DEFAULT_ASSISTANT_SETTINGS,
          ...settings.assistant,
          reviewBeforeSending: on,
        },
      },
    },
  });
}

function resizeTo(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
  window.dispatchEvent(new Event('resize'));
}

const WAKE_LISTENING = `Escutar o "Ei ${NAME}"`;
const callButton = () => screen.getByRole('button', { name: 'Ligação' });

async function renderWithItsOwnTurnRunning() {
  const assistantInterrupt = vi.fn<ApiClient['assistantInterrupt']>().mockResolvedValue(undefined);
  const rendered = renderFace({
    status: { state: 'thinking', rootTurnRunning: true },
    client: { assistantInterrupt },
  });
  expect(screen.queryByRole('button', { name: 'Calar' })).toBeNull();
  const stopWork = screen.getByRole('button', { name: 'Parar' });
  expect(stopWork).toBeEnabled();
  stopWork.focus();
  expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Parar$/);
  return { ...rendered, assistantInterrupt, stopWork };
}
const wakeListeningButton = () => screen.getByRole('button', { name: WAKE_LISTENING });

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the face of the assistant', () => {
  it('carries the configured name in the title of the page and of the window', () => {
    renderFace();
    expect(screen.getByRole('heading', { level: 1, name: NAME })).toBeInTheDocument();
    expect(document.title).toBe(`${NAME} · Crowd Control`);
  });

  it('the line is hidden from assistive technology, and a live region says the state', () => {
    renderFace({ status: { state: 'listening' } });
    expect(document.querySelector('canvas')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(`${NAME}: Ouvindo`);
  });

  it.each([
    ['thinking', 'Pensando'],
    ['speaking', 'Falando'],
    ['waiting', 'Esperando você'],
    ['muted', 'No mudo'],
    ['idle', 'Pronto'],
  ] as const)('the state %s reads as %s', (state, word) => {
    renderFace({ status: { state } });
    expect(screen.getByRole('status')).toHaveTextContent(word);
  });

  it('holding the call button presses and releases, in that order', async () => {
    const { assistantTalk } = renderFace();
    fireEvent.pointerDown(callButton(), { button: 0, pointerId: 1 });
    fireEvent.pointerUp(callButton(), { pointerId: 1 });
    await vi.waitFor(() => {
      expect(assistantTalk.mock.calls).toEqual([['press'], ['release']]);
    });
  });

  it('a button other than the main one does not talk, and a release without a press is ignored', async () => {
    const { assistantTalk } = renderFace();
    fireEvent.pointerDown(callButton(), { button: 2, pointerId: 1 });
    fireEvent.pointerUp(callButton(), { pointerId: 1 });
    await act(async () => {
      await Promise.resolve();
    });
    expect(assistantTalk).not.toHaveBeenCalled();
  });

  it('the keyboard taps the call button; the click that follows a pointer does not tap again', async () => {
    const { assistantTalk, user } = renderFace();
    callButton().focus();
    await user.keyboard('{Enter}');
    await user.click(callButton());
    await vi.waitFor(() => {
      expect(assistantTalk.mock.calls).toEqual([['tap'], ['press'], ['release']]);
    });
  });

  it('Calar says only Calar', async () => {
    renderFace({ status: { state: 'speaking' } });
    const stop = screen.getByRole('button', { name: 'Calar' });
    stop.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Calar$/);
  });

  it('with no call the call button is not pressed and says Ligar', async () => {
    renderFace({ status: { conversation: 'asleep' } });
    expect(callButton()).toHaveAttribute('aria-pressed', 'false');
    callButton().focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Ligar$/);
  });

  it('during a call the call button is pressed and says Desligar', async () => {
    renderFace({ status: { conversation: 'open' } });
    expect(callButton()).toHaveAttribute('aria-pressed', 'true');
    callButton().focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Desligar$/);
  });

  it('the call button draws a phone, and another drawing while the call is on', () => {
    const { unmount } = renderFace({ status: { conversation: 'asleep' } });
    const closed = callButton().querySelector('svg')?.innerHTML ?? '';
    unmount();
    renderFace({ status: { conversation: 'open' } });
    const open = callButton().querySelector('svg')?.innerHTML ?? '';
    expect(closed).not.toBe('');
    expect(open).not.toBe(closed);
  });

  it('the call button works with the microphone closed', async () => {
    const { assistantTalk, user } = renderFace({ status: { muted: true } });
    expect(callButton()).toBeEnabled();
    await user.click(callButton());
    expect(assistantTalk).toHaveBeenCalledWith('press');
  });

  it('wake listening off: the button is not pressed, says Escutar with the wake phrase, and turns the setting on', async () => {
    const { updateSettings, user } = renderFace({ wakeByVoice: false });
    expect(wakeListeningButton()).toHaveAttribute('aria-pressed', 'false');
    wakeListeningButton().focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Escutar "ei Case"$/);
    await user.click(wakeListeningButton());
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { wakeByVoice: true } });
  });

  it('wake listening on: the button is pressed, says Parar de escutar with the wake phrase, and turns the setting off', async () => {
    const { updateSettings, user } = renderFace({ wakeByVoice: true });
    expect(wakeListeningButton()).toHaveAttribute('aria-pressed', 'true');
    wakeListeningButton().focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Parar de escutar "ei Case"$/);
    await user.click(wakeListeningButton());
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { wakeByVoice: false } });
  });

  it('the wake listening button is built from the configured name and wake phrase', () => {
    renderFace({ settings: { name: 'Nina', wakePhrases: ['olá {nome}'] } });
    expect(screen.getByRole('button', { name: 'Escutar o "Olá Nina"' })).toBeInTheDocument();
  });

  it('the wake listening tooltip names the first configured wake phrase with the configured name', async () => {
    renderFace({
      settings: { name: 'Nina', wakePhrases: ['olá {nome}', 'ei {nome}'] },
      wakeByVoice: true,
    });
    screen.getByRole('button', { name: 'Escutar o "Olá Nina"' }).focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Parar de escutar "olá Nina"$/);
  });

  it('stop only works while it speaks', () => {
    renderFace();
    expect(screen.getByRole('button', { name: 'Calar' })).toBeDisabled();
  });

  it('stop silences the voice while it speaks', async () => {
    const { assistantStop, user } = renderFace({ status: { state: 'speaking' } });
    await user.click(screen.getByRole('button', { name: 'Calar' }));
    expect(assistantStop).toHaveBeenCalledTimes(1);
  });

  it('while its own turn runs, the stop button becomes Parar, says Parar, and a click interrupts', async () => {
    const { assistantInterrupt, assistantStop, stopWork, user } =
      await renderWithItsOwnTurnRunning();
    await user.click(stopWork);
    expect(assistantInterrupt).toHaveBeenCalledTimes(1);
    expect(assistantStop).not.toHaveBeenCalled();
  });

  it('with no own turn running, the stop button stays Calar and only silences the voice', async () => {
    const { assistantStop, user } = renderFace({
      status: { state: 'speaking', rootTurnRunning: false },
    });
    expect(screen.queryByRole('button', { name: 'Parar' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Calar' }));
    expect(assistantStop).toHaveBeenCalledTimes(1);
  });

  it('while an attached project conversation works, the stop button stays Calar and waits for a voice to silence', () => {
    renderFace({
      status: {
        state: 'thinking',
        rootTurnRunning: false,
        projectConversation: {
          folder: '/dev/shop',
          sessionId: 'session-1',
          terminalId: 'terminal-1',
          origin: 'running',
          title: 'Corrige o frete',
          canType: true,
        },
      },
    });
    expect(screen.queryByRole('button', { name: 'Parar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Calar' })).toBeDisabled();
  });

  it('the call and wake listening are the only listening controls: no mute, no talk, no toggle of the call by voice', () => {
    renderFace({ wakeByVoice: true });
    expect(callButton()).toBeInTheDocument();
    expect(wakeListeningButton()).toBeInTheDocument();
    for (const name of ['Mudo', 'Falar', 'Chamada por voz']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('every control of the face is a small icon with no label written on it', () => {
    renderFace();
    for (const name of ['Ligação', WAKE_LISTENING, 'Calar', 'Volume e voz']) {
      const control = screen.getByRole('button', { name });
      expect(control).toHaveTextContent('');
    }
    expect(screen.getByRole('switch', { name: 'Voz' })).toHaveTextContent('');
  });

  it('a request the service refuses shows a notice', async () => {
    const { user } = renderFace({
      client: {
        assistantStop: () =>
          Promise.reject(new ApiError({ status: 409, code: 'refused', message: 'no' })),
      },
      status: { state: 'speaking' },
    });
    await user.click(screen.getByRole('button', { name: 'Calar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O assistente não respondeu ao pedido.',
    );
  });
});

describe('the name as a watermark', () => {
  it('is off by default: nothing is drawn for it, and the face still carries the name as its heading', () => {
    renderFace();
    expect(document.querySelector('[data-watermark]')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: NAME })).toBeInTheDocument();
  });

  it('turned on, the name is drawn behind the line as decoration, and the face still carries it as its heading', () => {
    renderFace({ settings: { nameWatermark: true } });
    const watermark = document.querySelector('[data-watermark]');
    expect(watermark).toHaveTextContent(NAME);
    expect(watermark).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('heading', { level: 1, name: NAME })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Pronto');
  });
});

const SURFACE_OPENERS: readonly (readonly [string, () => void])[] = [
  ['panel', () => undefined],
  [
    'tab',
    () => {
      embedPage();
    },
  ],
  [
    'widget-full',
    () => {
      window.history.replaceState(null, '', '/assistant?surface=widget');
      resizeTo(1280, 800);
    },
  ],
  [
    'widget-compact',
    () => {
      window.history.replaceState(null, '', '/assistant?surface=widget');
      resizeTo(168, 168);
    },
  ],
];

describe('no mode control, on any surface', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
    resizeTo(1024, 768);
  });

  it.each(SURFACE_OPENERS)(
    'the %s shows no mode button, alone or with a project conversation',
    (surface, open) => {
      open();
      const { unmount } = renderFace({ settings: { autonomy: 'manual' } });
      expect(document.documentElement.dataset.surface).toBe(surface);
      expect(callButton()).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /modo/iu })).toBeNull();
      unmount();
      renderFace({
        status: {
          projectConversation: {
            folder: '/projects/shop',
            sessionId: 'p-1',
            terminalId: null,
            origin: 'running',
            title: 'Ajustar o checkout',
            canType: true,
          },
        },
      });
      expect(callButton()).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /modo/iu })).toBeNull();
    },
  );

  it('each control has its own drawing, and the ear and the speaker change shape with their state', () => {
    const drawingOf = (control: HTMLElement) => control.querySelector('svg')?.innerHTML ?? '';
    const speaker = () => drawingOf(screen.getByRole('switch', { name: 'Voz' }));
    const { unmount } = renderFace({ wakeByVoice: false, settings: { voiceOn: false } });
    const drawings = ['Ligação', WAKE_LISTENING, 'Calar', 'Volume e voz'].map((name) =>
      drawingOf(screen.getByRole('button', { name })),
    );
    const muted = speaker();
    expect(new Set([...drawings, muted]).size).toBe(drawings.length + 1);
    unmount();
    renderFace({ settings: { voiceOn: true, speechVolume: 0.8 } });
    expect(speaker()).not.toBe(muted);
  });
});

const ENGLISH_SAMPLE = `Hello, I'm ${NAME}. This is how I sound.`;
const PORTUGUESE_SAMPLE = `Olá, eu sou ${NAME}. É assim que eu falo.`;
const SAMPLE_WINDOW_MS = 400;

function previewSpy() {
  return vi.fn<ApiClient['assistantPreviewVoice']>().mockResolvedValue(undefined);
}

async function chooseVoice(
  user: ReturnType<typeof userEvent.setup>,
  { from, to }: { from: string; to: RegExp },
) {
  const choice = await screen.findByRole('combobox', { name: `Voz: ${from}` });
  await waitFor(() => {
    expect(choice).toBeEnabled();
  });
  await user.click(choice);
  await user.click(screen.getByRole('option', { name: to }));
}

function sampleWindowPasses() {
  return act(() => new Promise((resolve) => setTimeout(resolve, SAMPLE_WINDOW_MS)));
}

describe('choosing the voice in the face', () => {
  it('lists the voices by language with their accent and grade, and an installed one is chosen at once', async () => {
    const { updateSettings, user } = renderFace({
      settings: { voice: 'pm_alex' },
      client: { assistantVoices: () => Promise.resolve(VOICES) },
    });
    const choice = await screen.findByRole('combobox', { name: 'Voz: Alex' });
    await user.click(choice);
    const american = screen.getByRole('group', { name: 'Inglês (Estados Unidos)' });
    expect(within(american).getByRole('option', { name: /Heart/ })).toHaveTextContent(
      'americano · nota A',
    );
    await user.click(screen.getByRole('option', { name: /Heart/ }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voice: 'af_heart' } });
  });

  it('a voice not on disk shows its size, is downloaded on choosing it, and then becomes the voice', async () => {
    const assistantInstallVoice = vi
      .fn<ApiClient['assistantInstallVoice']>()
      .mockResolvedValue({ ...VOICES[1]!, installed: true });
    const { updateSettings, user } = renderFace({
      settings: { voice: 'pm_alex' },
      client: { assistantVoices: () => Promise.resolve(VOICES), assistantInstallVoice },
    });
    await user.click(await screen.findByRole('combobox', { name: 'Voz: Alex' }));
    expect(screen.getByRole('option', { name: /Emma/ })).toHaveTextContent('baixar 0,5 MB');
    await user.click(screen.getByRole('option', { name: /Emma/ }));
    expect(assistantInstallVoice).toHaveBeenCalledWith('bf_emma');
    await waitFor(() => {
      expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voice: 'bf_emma' } });
    });
  });

  it('a refused certificate says to check the VPN, and the voice stays the same', async () => {
    const assistantInstallVoice = vi
      .fn<ApiClient['assistantInstallVoice']>()
      .mockRejectedValue(new ApiError({ status: 409, code: 'tls', message: 'refused' }));
    const { updateSettings, user } = renderFace({
      settings: { voice: 'pm_alex' },
      client: { assistantVoices: () => Promise.resolve(VOICES), assistantInstallVoice },
    });
    await user.click(await screen.findByRole('combobox', { name: 'Voz: Alex' }));
    await user.click(screen.getByRole('option', { name: /Emma/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Confira se a VPN está ligada');
    expect(updateSettings).not.toHaveBeenCalledWith({ assistant: { voice: 'bf_emma' } });
  });

  it('has no button to hear the voice next to the choice', async () => {
    renderFace({
      settings: { voice: 'pm_alex' },
      client: { assistantVoices: () => Promise.resolve(VOICES) },
    });
    await screen.findByRole('combobox', { name: 'Voz: Alex' });
    expect(screen.queryByRole('button', { name: /^Ouvir a voz/ })).not.toBeInTheDocument();
  });

  it('choosing another voice speaks the short sentence once, in that voice and its language, after it is saved', async () => {
    const assistantPreviewVoice = previewSpy();
    const { updateSettings, user } = renderFace({
      settings: { voice: 'af_heart' },
      client: { assistantVoices: () => Promise.resolve(VOICES), assistantPreviewVoice },
    });
    await chooseVoice(user, { from: 'Heart', to: /Alex/ });
    await waitFor(() => {
      expect(assistantPreviewVoice).toHaveBeenCalledWith('pm_alex', PORTUGUESE_SAMPLE);
    });
    await sampleWindowPasses();
    expect(assistantPreviewVoice).toHaveBeenCalledTimes(1);
    expect(updateSettings.mock.invocationCallOrder[0]).toBeLessThan(
      assistantPreviewVoice.mock.invocationCallOrder[0]!,
    );
  });

  it('choosing the voice already chosen speaks nothing', async () => {
    const assistantPreviewVoice = previewSpy();
    const { updateSettings, user } = renderFace({
      settings: { voice: 'pm_alex' },
      client: { assistantVoices: () => Promise.resolve(VOICES), assistantPreviewVoice },
    });
    await chooseVoice(user, { from: 'Alex', to: /Alex/ });
    await sampleWindowPasses();
    expect(updateSettings).not.toHaveBeenCalled();
    expect(assistantPreviewVoice).not.toHaveBeenCalled();
  });

  it('a voice the service refuses to save speaks nothing', async () => {
    const assistantPreviewVoice = previewSpy();
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockRejectedValue(new ApiError({ status: 422, code: 'voice_not_installed', message: 'no' }));
    const { user } = renderFace({
      settings: { voice: 'pm_alex' },
      client: {
        assistantVoices: () => Promise.resolve(VOICES),
        assistantPreviewVoice,
        updateSettings,
      },
    });
    await chooseVoice(user, { from: 'Alex', to: /Heart/ });
    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith({ assistant: { voice: 'af_heart' } });
    });
    await sampleWindowPasses();
    expect(assistantPreviewVoice).not.toHaveBeenCalled();
  });

  it('two quick changes speak only the last voice chosen', async () => {
    const assistantPreviewVoice = previewSpy();
    const assistantInstallVoice = vi
      .fn<ApiClient['assistantInstallVoice']>()
      .mockResolvedValue({ ...VOICES[1]!, installed: true });
    const { updateSettings, user } = renderFace({
      settings: { voice: 'pm_alex' },
      client: {
        assistantVoices: () => Promise.resolve(VOICES),
        assistantPreviewVoice,
        assistantInstallVoice,
      },
    });
    await chooseVoice(user, { from: 'Alex', to: /Heart/ });
    await chooseVoice(user, { from: 'Alex', to: /Emma/ });
    await waitFor(() => {
      expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voice: 'bf_emma' } });
    });
    await waitFor(() => {
      expect(assistantPreviewVoice).toHaveBeenCalledWith('bf_emma', ENGLISH_SAMPLE);
    });
    await sampleWindowPasses();
    expect(assistantPreviewVoice).toHaveBeenCalledTimes(1);
  });
});

describe('a request waiting before it goes to a project', () => {
  const attached = {
    folder: '/projects/shop',
    sessionId: 'p-1',
    terminalId: 't-9',
    origin: 'running' as const,
    title: 'Ajustar o checkout',
    canType: true,
  };
  const pendingRequest = {
    id: 'pending-1',
    text: 'roda os testes do checkout',
    sendsAt: new Date(Date.now() + 3000).toISOString(),
  };

  it('shows the text, where it goes, and Enter sends it while Escape cancels it', async () => {
    const assistantPendingRequest = vi
      .fn<ApiClient['assistantPendingRequest']>()
      .mockResolvedValue(undefined);
    const { user } = renderFace({
      status: { projectConversation: attached, pendingRequest },
      client: { assistantPendingRequest },
    });
    const pending = screen.getByRole('region', { name: 'Pedido esperando' });
    expect(pending).toHaveTextContent('roda os testes do checkout');
    expect(pending).toHaveTextContent('para a conversa Ajustar o checkout do projeto shop');
    await user.keyboard('{Enter}');
    expect(assistantPendingRequest).toHaveBeenLastCalledWith('send', null);
    await user.keyboard('{Escape}');
    expect(assistantPendingRequest).toHaveBeenLastCalledWith('cancel', null);
    await user.click(within(pending).getByRole('button', { name: 'Cancelar o pedido' }));
    await waitFor(() => {
      expect(assistantPendingRequest).toHaveBeenCalledTimes(3);
    });
  });

  it('is announced once with its text, in one polite region, never as a count down', () => {
    renderFace({ status: { projectConversation: attached, pendingRequest } });
    const announced = screen.getAllByText(/^Pedido esperando, para a conversa/, {
      selector: '[aria-live="polite"]',
    });
    expect(announced).toHaveLength(1);
    expect(announced[0]).toHaveTextContent('roda os testes do checkout');
    expect(announced[0]).not.toHaveTextContent(/\d s/);
  });

  it('a correction keeps the first announcement and reads only the new text', () => {
    const { store } = renderFace({ status: { projectConversation: attached, pendingRequest } });
    act(() => {
      const workspace = store.getState().workspace;
      const view = workspace.assistant ?? emptyAssistantView();
      store.getState().seedWorkspace({
        ...workspace,
        assistant: {
          ...view,
          status: {
            ...view.status,
            pendingRequest: { ...pendingRequest, text: 'roda os testes do carrinho' },
          },
        },
      });
    });
    const regions = screen
      .getAllByText((_, element) => element?.getAttribute('aria-live') === 'polite')
      .map((element) => element.textContent);
    expect(regions.filter((text) => text.startsWith('Pedido esperando'))).toHaveLength(1);
    expect(regions).toContain('Pedido corrigido: roda os testes do carrinho');
  });

  it('in the circle, the text fits two lines and the whole of it is in the accessible text, with send and cancel and their keys', async () => {
    window.history.replaceState(null, '', '/assistant?surface=widget');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 240 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 240 });
    window.dispatchEvent(new Event('resize'));
    try {
      renderFace({ status: { projectConversation: attached, pendingRequest } });
      const shown = document.querySelector('[data-pending-request] [aria-hidden="true"]');
      expect(shown).toHaveClass('line-clamp-2');
      expect(
        screen.getByText(
          /^Pedido esperando, para a conversa Ajustar o checkout do projeto shop: roda/,
          {
            selector: '[data-pending-request] .sr-only',
          },
        ),
      ).toBeInTheDocument();
      const send = screen.getByRole('button', { name: 'Mandar agora' });
      expect(await hoveredTooltipOf(send)).toBe('Mandar agora (Enter)');
      expect(
        await hoveredTooltipOf(screen.getByRole('button', { name: 'Cancelar o pedido' })),
      ).toBe('Cancelar (Esc)');
      expect(screen.queryByRole('button', { name: 'Ligação' })).toBeNull();
    } finally {
      window.history.replaceState(null, '', '/');
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
      window.dispatchEvent(new Event('resize'));
    }
  });
});

describe('the request waiting, in the circle', () => {
  const pendingRequest = {
    id: 'pending-2',
    text: 'roda os testes',
    sendsAt: new Date(Date.now() + 3000).toISOString(),
  };

  afterEach(() => {
    window.history.replaceState(null, '', '/');
    resizeTo(1024, 768);
  });

  it.each([168, 300])(
    'at %i points, send and cancel are the buttons of the circle rows, with no background of their own',
    (side) => {
      window.history.replaceState(null, '', '/assistant?surface=widget');
      resizeTo(side, side);
      const { unmount } = renderFace();
      const rowButton = screen.getByRole('button', { name: /^Modelo/ }).className;
      const rowClass = document.querySelector('[data-controls]')?.className ?? '';
      unmount();
      renderFace({ status: { pendingRequest } });
      const send = screen.getByRole('button', { name: 'Mandar agora' });
      const cancel = screen.getByRole('button', { name: 'Cancelar o pedido' });
      expect(send.className).toBe(rowButton);
      expect(cancel.className).toBe(rowButton);
      const row = document.querySelector('[data-pending-controls]');
      expect(row?.className.split(' ').filter((name) => name.startsWith('bg-'))).toEqual([]);
      expect(row?.className.split(' ').filter((name) => !name.startsWith('opacity-'))).toEqual(
        rowClass.split(' ').filter((name) => !name.startsWith('opacity-')),
      );
    },
  );

  it('in the panel, send and cancel keep their size, outside the rows of the circle', () => {
    renderFace({ status: { pendingRequest } });
    expect(screen.getByRole('button', { name: 'Mandar agora' }).className).toContain('size-8');
    expect(document.querySelector('[data-pending-controls]')).toBeNull();
  });
});

describe('the model and the effort on the face', () => {
  it('the tab shows the model and the effort the service publishes, and a choice saves it', async () => {
    const { updateSettings, user } = renderFace({ settings: { model: 'sonnet', effort: 'high' } });
    expect(screen.getByRole('combobox', { name: 'Modelo' })).toHaveTextContent('Sonnet');
    expect(screen.getByRole('combobox', { name: 'Esforço' })).toHaveTextContent('Alto');
    await user.click(screen.getByRole('combobox', { name: 'Modelo' }));
    await user.click(screen.getByRole('option', { name: 'Opus' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { model: 'opus' } });
  });

  it('the list comes from the service, and a level the model does not take shows its default', async () => {
    renderFace({
      settings: { model: 'fast', effort: 'max' },
      client: {
        assistantModels: () =>
          Promise.resolve([
            { id: 'fast', label: 'Rápido', effortLevels: [] },
            { id: 'deep', label: 'Fundo', effortLevels: ['low', 'high'] },
          ]),
      },
    });
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Modelo' })).toHaveTextContent('Rápido');
    });
    expect(screen.getByRole('combobox', { name: 'Esforço' })).toHaveTextContent('Padrão do modelo');
    expect(screen.getByRole('combobox', { name: 'Esforço' })).toBeDisabled();
  });
});

function inCircle() {
  window.history.replaceState(null, '', '/assistant?surface=widget');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 168 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 168 });
}

function backToTheBrowser() {
  window.history.replaceState(null, '', '/');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
}

describe('the model and the effort in the circle', () => {
  afterEach(backToTheBrowser);

  it('each is a button that names the value and moves to the next one on a click', async () => {
    inCircle();
    const { updateSettings, user } = renderFace({ settings: { model: 'sonnet', effort: null } });
    await user.click(screen.getByRole('button', { name: 'Modelo: Sonnet' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { model: 'haiku' } });
    await user.click(screen.getByRole('button', { name: 'Esforço: Padrão do modelo' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { effort: 'low' } });
  });
});

describe('the voice switch in the circle', () => {
  afterEach(backToTheBrowser);

  function bottomRow(): HTMLElement {
    const row = document.querySelector<HTMLElement>('[data-controls]');
    if (row === null) throw new Error('the bottom row is missing');
    return row;
  }

  it('comes after Calar in the bottom row, as the switch of the tab, with no volume arrow', async () => {
    inCircle();
    renderFace({ wakeByVoice: false, settings: { voiceOn: true, speechVolume: 0.6 } });
    expect(document.documentElement.dataset.surface).toBe('widget-compact');
    expect(
      Array.from(bottomRow().querySelectorAll('button'), (button) =>
        button.getAttribute('aria-label'),
      ),
    ).toEqual(['Ligação', WAKE_LISTENING, 'Calar', 'Voz']);
    const speaker = within(bottomRow()).getByRole('switch', { name: 'Voz' });
    expect(speaker).toHaveAttribute('aria-checked', 'true');
    expect(await hoveredTooltipOf(speaker)).toBe('Desligar a voz');
    expect(screen.queryByRole('button', { name: 'Volume e voz' })).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('one click turns the voice off without touching the volume, and the next turns it back on', async () => {
    inCircle();
    const { updateSettings, user, unmount } = renderFace({
      settings: { voiceOn: true, speechVolume: 0.6 },
    });
    await user.click(within(bottomRow()).getByRole('switch', { name: 'Voz' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voiceOn: false } });
    unmount();
    const off = renderFace({ settings: { voiceOn: false, speechVolume: 0.6 } });
    const speaker = within(bottomRow()).getByRole('switch', { name: 'Voz' });
    expect(speaker).toHaveAttribute('aria-checked', 'false');
    expect(await hoveredTooltipOf(speaker)).toBe('Ligar a voz');
    await off.user.click(speaker);
    expect(off.updateSettings).toHaveBeenLastCalledWith({ assistant: { voiceOn: true } });
  });

  it('draws the same speaker as the tab, slashed when nothing would be spoken', () => {
    const drawingOf = () =>
      screen.getByRole('switch', { name: 'Voz' }).querySelector('svg')?.innerHTML ?? '';
    const drawings = (settings: { voiceOn: boolean; speechVolume: number }) => {
      const tab = renderFace({ settings });
      const inTheTab = drawingOf();
      tab.unmount();
      inCircle();
      const circle = renderFace({ settings });
      const inTheCircle = drawingOf();
      circle.unmount();
      backToTheBrowser();
      return { inTheTab, inTheCircle };
    };
    const on = drawings({ voiceOn: true, speechVolume: 0.6 });
    const off = drawings({ voiceOn: false, speechVolume: 0.6 });
    const quiet = drawings({ voiceOn: true, speechVolume: 0 });
    expect(on.inTheCircle).toBe(on.inTheTab);
    expect(off.inTheCircle).toBe(off.inTheTab);
    expect(quiet.inTheCircle).toBe(off.inTheCircle);
    expect(off.inTheCircle).not.toBe(on.inTheCircle);
  });

  it('Space then Enter, faster than the save, end on the voice the keyboard chose last', async () => {
    inCircle();
    const saves = heldSaves();
    const { user } = renderFace({
      settings: { voiceOn: true },
      client: { updateSettings: saves.updateSettings },
    });
    const speaker = within(bottomRow()).getByRole('switch', { name: 'Voz' });
    speaker.focus();
    await user.keyboard(' ');
    await user.keyboard('{Enter}');
    expect(speaker).toHaveAttribute('aria-checked', 'true');
    saves.answer({ lastEventId: 1 });
    await waitFor(() => {
      expect(saves.updateSettings).toHaveBeenCalledTimes(2);
    });
    expect(saves.updateSettings).toHaveBeenLastCalledWith({ assistant: { voiceOn: true } });
  });

  it('Space switches the voice from the keyboard and keeps the focus while it saves', async () => {
    inCircle();
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockReturnValue(new Promise(() => undefined));
    const { user } = renderFace({ settings: { voiceOn: true }, client: { updateSettings } });
    const speaker = within(bottomRow()).getByRole('switch', { name: 'Voz' });
    speaker.focus();
    await user.keyboard(' ');
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voiceOn: false } });
    expect(speaker).toHaveFocus();
  });
});

describe('the switch of review before sending', () => {
  const NAME = 'Revisar antes de enviar';
  afterEach(backToTheBrowser);

  function labelsOf(row: Element | null): (string | null)[] {
    if (row === null) throw new Error('the row is missing');
    return Array.from(row.querySelectorAll('button'), (button) =>
      button.getAttribute('aria-label'),
    );
  }

  it('in the circle it closes the top row, which keeps four controls like the bottom row', () => {
    inCircle();
    renderFace({ settings: { model: 'opus', effort: 'medium' } });
    const top = labelsOf(document.querySelector('[data-controls-top]'));
    expect(top).toHaveLength(4);
    expect(top.slice(-2)).toEqual(['Abrir no Claude Code', NAME]);
    expect(labelsOf(document.querySelector('[data-controls]'))).toHaveLength(4);
  });

  it('in the tab it comes right after the speaker and its volume arrow', () => {
    embedPage();
    renderFace();
    const row = labelsOf(document.querySelector('[data-controls]'));
    expect(row.slice(row.indexOf('Volume e voz'), row.indexOf('Volume e voz') + 2)).toEqual([
      'Volume e voz',
      NAME,
    ]);
  });

  it.each(['circle', 'tab'] as const)(
    'in the %s, off by default, a click turns it on and the next one off, with the tooltip saying what the click does',
    async (surface) => {
      if (surface === 'circle') inCircle();
      else embedPage();
      const off = renderFace();
      const control = screen.getByRole('switch', { name: NAME });
      expect(control).toHaveAttribute('aria-checked', 'false');
      expect(await hoveredTooltipOf(control)).toBe('Revisar antes de enviar');
      await off.user.click(control);
      expect(off.updateSettings).toHaveBeenLastCalledWith({
        assistant: { reviewBeforeSending: true },
      });
      off.unmount();
      const on = renderFace({ settings: { reviewBeforeSending: true } });
      const shown = screen.getByRole('switch', { name: NAME });
      expect(shown).toHaveAttribute('aria-checked', 'true');
      expect(await hoveredTooltipOf(shown)).toBe('Enviar direto');
      await on.user.click(shown);
      expect(on.updateSettings).toHaveBeenLastCalledWith({
        assistant: { reviewBeforeSending: false },
      });
    },
  );

  it.each(['circle', 'tab'] as const)(
    'in the %s, a second press while the first is still saving is kept, and the last choice is the one saved',
    async (surface) => {
      if (surface === 'circle') inCircle();
      else embedPage();
      const saves = heldSaves();
      const { user } = renderFace({ client: { updateSettings: saves.updateSettings } });
      const control = screen.getByRole('switch', { name: NAME });
      await user.click(control);
      expect(control).toHaveAttribute('aria-checked', 'true');
      await user.click(control);
      expect(control).toHaveAttribute('aria-checked', 'false');
      expect(saves.updateSettings).toHaveBeenCalledTimes(1);
      saves.answer({ lastEventId: 1 });
      await waitFor(() => {
        expect(saves.updateSettings).toHaveBeenCalledTimes(2);
      });
      saves.answer({ lastEventId: 2 });
      expect(saves.updateSettings.mock.calls.map(([body]) => body)).toEqual([
        { assistant: { reviewBeforeSending: true } },
        { assistant: { reviewBeforeSending: false } },
      ]);
      expect(control).toHaveAttribute('aria-checked', 'false');
    },
  );

  it('the echo of the first choice arriving after the second one does not bring the first back', async () => {
    inCircle();
    const saves = heldSaves();
    const { user, store } = renderFace({ client: { updateSettings: saves.updateSettings } });
    const control = screen.getByRole('switch', { name: NAME });
    await user.click(control);
    await user.click(control);
    saves.answer({ lastEventId: 1 });
    await waitFor(() => {
      expect(saves.updateSettings).toHaveBeenCalledTimes(2);
    });
    saves.answer({ lastEventId: 2 });
    await waitFor(() => {
      expect(saves.pending()).toBe(0);
    });
    act(() => {
      echoReviewBeforeSending(store, { id: 1, on: true });
    });
    expect(control).toHaveAttribute('aria-checked', 'false');
    await user.click(control);
    expect(saves.updateSettings).toHaveBeenLastCalledWith({
      assistant: { reviewBeforeSending: true },
    });
    act(() => {
      echoReviewBeforeSending(store, { id: 2, on: false });
    });
    expect(control).toHaveAttribute('aria-checked', 'true');
  });

  it('a press the service refuses goes back to the choice before it', async () => {
    inCircle();
    const saves = heldSaves();
    const { user } = renderFace({ client: { updateSettings: saves.updateSettings } });
    const control = screen.getByRole('switch', { name: NAME });
    await user.click(control);
    expect(control).toHaveAttribute('aria-checked', 'true');
    saves.refuse();
    await waitFor(() => {
      expect(control).toHaveAttribute('aria-checked', 'false');
    });
  });

  it('its note is drawn filled while it is on', () => {
    const drawingOf = () =>
      screen.getByRole('switch', { name: NAME }).querySelector('svg')?.innerHTML ?? '';
    const off = renderFace();
    const whenOff = drawingOf();
    off.unmount();
    renderFace({ settings: { reviewBeforeSending: true } });
    expect(drawingOf()).not.toBe(whenOff);
  });
});

describe('the conversation the voice follows, on the face', () => {
  const FOLLOWED = {
    folder: '/projects/shop',
    sessionId: 'p-1',
    terminalId: null,
    origin: 'running' as const,
    title: 'Ajustar o checkout',
    canType: true,
    model: 'sonnet',
    effort: 'high',
    optionsControl: 'typed' as const,
  };
  const faceLine = () => {
    const line = document.querySelector('[data-face-line]');
    if (!(line instanceof HTMLElement)) throw new Error('no face line');
    return line;
  };

  afterEach(backToTheBrowser);

  it('hovering the face line shows no tooltip, attached or not, in the tab and in the circle', async () => {
    const { user, unmount } = renderFace({ status: { projectConversation: FOLLOWED } });
    await user.hover(faceLine());
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.queryByRole('tooltip')).toBeNull();
    unmount();
    inCircle();
    const circle = renderFace({ status: { projectConversation: FOLLOWED } });
    await circle.user.hover(faceLine());
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('the model and effort controls show the attached conversation, a choice goes to it, and detached they show the settings again', async () => {
    const assistantProjectOptions = vi
      .fn<ApiClient['assistantProjectOptions']>()
      .mockResolvedValue(undefined);
    const { store, updateSettings, user } = renderFace({
      settings: { model: 'opus', effort: 'low' },
      status: { projectConversation: FOLLOWED },
      client: { assistantProjectOptions },
    });
    expect(screen.getByRole('combobox', { name: 'Modelo' })).toHaveTextContent('Sonnet');
    expect(screen.getByRole('combobox', { name: 'Esforço' })).toHaveTextContent('Alto');
    await user.click(screen.getByRole('combobox', { name: 'Modelo' }));
    await user.click(screen.getByRole('option', { name: 'Haiku' }));
    await waitFor(() => {
      expect(assistantProjectOptions).toHaveBeenLastCalledWith({ model: 'haiku' });
    });
    expect(updateSettings).not.toHaveBeenCalled();
    act(() => {
      store.getState().seedWorkspace({
        ...store.getState().workspace,
        assistant: { ...emptyAssistantView(), status: { ...IDLE, projectConversation: null } },
      });
    });
    expect(screen.getByRole('combobox', { name: 'Modelo' })).toHaveTextContent('Opus');
    expect(screen.getByRole('combobox', { name: 'Esforço' })).toHaveTextContent('Baixo');
  });

  it('a model or effort changed in the attached conversation shows on the controls with no choice on the face', () => {
    const { store } = renderFace({ status: { projectConversation: FOLLOWED } });
    act(() => {
      store.getState().seedWorkspace({
        ...store.getState().workspace,
        assistant: {
          ...emptyAssistantView(),
          status: { ...IDLE, projectConversation: { ...FOLLOWED, model: 'haiku', effort: 'low' } },
        },
      });
    });
    expect(screen.getByRole('combobox', { name: 'Modelo' })).toHaveTextContent('Haiku');
    expect(screen.getByRole('combobox', { name: 'Esforço' })).toHaveTextContent('Baixo');
  });

  it('a conversation whose options cannot change from the face has controls that are off and say why', () => {
    const reason = 'Essa conversa roda fora do VS Code: o modelo e o esforço não mudam daqui.';
    renderFace({
      status: {
        projectConversation: { ...FOLLOWED, canType: false, optionsControl: 'read_only' },
      },
    });
    expect(screen.getByRole('combobox', { name: `Modelo. ${reason}` })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: `Esforço. ${reason}` })).toBeDisabled();
  });

  it('in the circle, the cycle buttons name the conversation values and are off when it cannot change', () => {
    inCircle();
    renderFace({
      status: { projectConversation: { ...FOLLOWED, optionsControl: 'read_only' } },
    });
    expect(screen.getByRole('button', { name: /^Modelo: Sonnet\. Essa conversa/u })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Esforço: Alto\. Essa conversa/u })).toBeDisabled();
  });
});

describe('the open conversation on the face', () => {
  it('says the conversation is open while it waits for the next phrase, and ready when asleep', () => {
    renderFace({ status: { state: 'idle', conversation: 'open' } });
    expect(screen.getByRole('status')).toHaveTextContent('Em conversa, pode falar');
  });

  it('asleep it is ready, waiting for the call', () => {
    renderFace({ status: { state: 'idle', conversation: 'asleep' } });
    expect(screen.getByRole('status')).toHaveTextContent('Pronto');
  });
});

describe('the notices of the face', () => {
  it('unavailable says what is missing, the call is disabled, and wake listening can still be set', () => {
    renderFace({ status: { state: 'unavailable', reason: 'no_voice_pipeline' } });
    expect(screen.getByText('A voz ainda não está instalada nesta máquina.')).toBeInTheDocument();
    expect(callButton()).toBeDisabled();
    expect(wakeListeningButton()).toBeEnabled();
  });

  it.each([
    ['voice_starting', 'A voz está ligando. Espere alguns segundos.'],
    ['helper_missing', 'Falta o ajudante do Mac. Rode pnpm helper:build e reinicie o serviço.'],
    ['models_missing', 'Faltam os modelos da voz. Rode pnpm voice:setup e reinicie o serviço.'],
    [
      'microphone_silent',
      'O microfone não está mandando som. Confira a permissão do microfone para o ajudante e o dispositivo de entrada.',
    ],
  ] as const)('a voice that is %s says what to do', (reason, sentence) => {
    renderFace({ status: { state: 'unavailable', reason } });
    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  it('a broken persona header says the line and that the last valid one holds', () => {
    renderFace({
      persona: {
        path: '/data/assistant/persona.md',
        honesty: 90,
        humor: 75,
        loadedAt: AT,
        problem: { line: 3, problem: 'not_a_number', setting: 'humor' },
        identity: {},
      },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A personalidade tem um erro na linha 3: o valor precisa ser um número. Vale a última versão válida.',
    );
  });

  it('an unreadable persona file says so without a line', () => {
    renderFace({
      persona: {
        path: '/x',
        honesty: 90,
        humor: 75,
        loadedAt: AT,
        problem: { line: 0, problem: 'unreadable', setting: null },
        identity: {},
      },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('erro no arquivo');
  });

  it('another process on the microphone is named', () => {
    renderFace({ status: { microphoneTakenBy: 'Teams' } });
    expect(
      screen.getByText('Teams está usando o microfone. A escuta volta quando ele soltar.'),
    ).toBeInTheDocument();
  });

  it('outside the hours is shown only with the call by voice on', () => {
    renderFace({ status: { outsideListeningHours: true } });
    expect(screen.queryByText(/Fora do horário/)).toBeNull();
  });

  it('outside the hours, with the call by voice on, the face says the button still works', () => {
    renderFace({ status: { outsideListeningHours: true }, wakeByVoice: true });
    expect(
      screen.getByText('Fora do horário de escuta. O botão Falar continua valendo.'),
    ).toBeInTheDocument();
  });
});

describe('the levels of the line', () => {
  it('open their own channel, and open it again after it drops', () => {
    vi.useFakeTimers();
    const { openAssistantLevels, levels } = renderFace();
    expect(openAssistantLevels).toHaveBeenCalledTimes(1);
    act(() => {
      levels[0]?.onLevels({ input: 0.5, output: 0, at: 1 });
      levels[0]?.onClose();
    });
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(openAssistantLevels).toHaveBeenCalledTimes(2);
  });

  it('a face that leaves stops opening the channel', () => {
    vi.useFakeTimers();
    const { openAssistantLevels, levels, unmount } = renderFace();
    act(() => {
      levels[0]?.onClose();
    });
    unmount();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(openAssistantLevels).toHaveBeenCalledTimes(1);
  });

  it('asleep, the face rests on the still line; in a conversation, on the line that breathes', () => {
    const { unmount } = renderFace({ status: { state: 'idle', conversation: 'asleep' } });
    expect(document.querySelector('canvas')).toHaveAttribute('data-rest', 'line:still');
    unmount();
    renderFace({ status: { state: 'idle', conversation: 'open' } });
    expect(document.querySelector('canvas')).toHaveAttribute('data-rest', 'line');
  });

  it('while it thinks and hears the person, the face shows only the listening line, and the dots come back when they stop', () => {
    const { store } = renderFace({ status: { state: 'thinking', hearingWhileThinking: true } });
    const line = document.querySelector('canvas');
    expect(line).toHaveAttribute('data-hearing', 'true');
    expect(line).toHaveAttribute('data-look', 'listening');
    expect(line).toHaveAttribute('data-rest', 'figure:listening');
    act(() => {
      const workspace = store.getState().workspace;
      const view = workspace.assistant ?? emptyAssistantView();
      store.getState().seedWorkspace({
        ...workspace,
        assistant: { ...view, status: { ...view.status, hearingWhileThinking: false } },
      });
    });
    expect(line).toHaveAttribute('data-hearing', 'false');
    expect(line).toHaveAttribute('data-look', 'thinking');
    expect(line).toHaveAttribute('data-rest', 'sign:thinking');
  });

  it('while it thinks without hearing the person, the line shows the thinking dots alone', () => {
    renderFace({ status: { state: 'thinking', hearingWhileThinking: false } });
    const line = document.querySelector('canvas');
    expect(line).toHaveAttribute('data-hearing', 'false');
    expect(line).toHaveAttribute('data-rest', 'sign:thinking');
  });

  it.each([
    ['permission', 'sign:lock'],
    ['question', 'sign:doubt'],
    ['plan', 'sign:magnifier'],
    ['other', 'sign:attention'],
  ] as const)(
    'while the attached conversation waits for %s in its terminal, the face rests on %s, not on the dots',
    (waitingFor, rest) => {
      renderFace({
        status: {
          state: 'waiting',
          projectConversation: {
            folder: '/projects/shop',
            sessionId: 'p-1',
            terminalId: null,
            origin: 'running',
            title: 'Ajustar o checkout',
            canType: true,
            waitingInTerminal: true,
            waitingFor,
          },
        },
      });
      expect(document.querySelector('canvas')).toHaveAttribute('data-rest', rest);
    },
  );

  it('asking for less motion is passed to the line', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    renderFace();
    expect(document.querySelector('canvas')).toHaveAttribute('data-reduced-motion', 'true');
    vi.unstubAllGlobals();
  });
});

function item(overrides: Partial<ProposalItem> = {}): ProposalItem {
  return {
    id: 'i1',
    assistantId: ROOT_ASSISTANT_ID,
    toolName: 'mcp__assistant__setting_change',
    gateClass: 'authorize',
    payload: {},
    payloadDigest: 'd',
    summary: 'Mudar o modelo',
    spoken: 'Mudar o modelo',
    state: 'proposed',
    proposedAt: AT,
    shownAt: null,
    readOutEndedAt: null,
    expiresAt: AT,
    ceilingAt: AT,
    replaces: null,
    setting: null,
    undo: false,
    ...overrides,
  };
}

describe('the volume and the voice', () => {
  it('the speaker button opens the volume, in percent, and the voice switch next to it', async () => {
    const { user } = renderFace({ settings: { speechVolume: 0.5 } });
    const button = screen.getByRole('button', { name: 'Volume e voz' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('slider')).toBeNull();
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('slider', { name: 'Volume da voz' })).toHaveAttribute(
      'aria-valuetext',
      '50%',
    );
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getAllByRole('switch', { name: 'Voz' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Voz' })).toBeNull();
  });

  it('the keyboard moves the volume, and the change is saved when it stops', async () => {
    const { updateSettings, user } = renderFace({ settings: { speechVolume: 0.5 } });
    await user.click(screen.getByRole('button', { name: 'Volume e voz' }));
    screen.getByRole('slider', { name: 'Volume da voz' }).focus();
    await user.keyboard('{ArrowLeft}');
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { speechVolume: 0.49 } });
  });

  it('the voice switch in the panel turns the voice off, and stays enabled while it saves', async () => {
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockReturnValue(new Promise(() => undefined));
    const { user } = renderFace({ settings: { voiceOn: true }, client: { updateSettings } });
    await user.click(screen.getByRole('button', { name: 'Volume e voz' }));
    const [, inThePanel] = screen.getAllByRole('switch', { name: 'Voz' });
    if (inThePanel === undefined) throw new Error('the panel has no voice switch');
    await user.click(inThePanel);
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voiceOn: false } });
    expect(inThePanel).toBeEnabled();
  });

  it('one click on the speaker turns the voice off, keeps the volume, and leaves the panel closed', async () => {
    const { updateSettings, user } = renderFace({ settings: { voiceOn: true, speechVolume: 0.6 } });
    const speaker = screen.getByRole('switch', { name: 'Voz' });
    expect(speaker).toHaveAttribute('aria-checked', 'true');
    await user.click(speaker);
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voiceOn: false } });
    expect(screen.getByRole('button', { name: 'Volume e voz' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('with the voice off the speaker shows it off, and one click turns it back on with the same volume', async () => {
    const { updateSettings, user } = renderFace({
      settings: { voiceOn: false, speechVolume: 0.6 },
    });
    const speaker = screen.getByRole('switch', { name: 'Voz' });
    expect(speaker).toHaveAttribute('aria-checked', 'false');
    await user.click(speaker);
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voiceOn: true } });
  });

  it('the arrow next to the speaker opens and closes the volume and voice panel', async () => {
    const { updateSettings, user } = renderFace();
    const arrow = screen.getByRole('button', { name: 'Volume e voz' });
    expect(arrow).toHaveAttribute('aria-controls');
    await user.click(arrow);
    expect(arrow).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('slider', { name: 'Volume da voz' })).toBeInTheDocument();
    await user.click(arrow);
    expect(arrow).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('slider')).toBeNull();
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('the keyboard reaches both halves: Space switches the voice and keeps the focus while it saves, and Enter on the arrow opens the panel', async () => {
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockReturnValue(new Promise(() => undefined));
    const { user } = renderFace({ settings: { voiceOn: true }, client: { updateSettings } });
    const speaker = screen.getByRole('switch', { name: 'Voz' });
    speaker.focus();
    await user.keyboard(' ');
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voiceOn: false } });
    expect(speaker).toBeEnabled();
    expect(speaker).toHaveFocus();
    await user.tab();
    const arrow = screen.getByRole('button', { name: 'Volume e voz' });
    expect(arrow).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(arrow).toHaveAttribute('aria-expanded', 'true');
  });

  it.each([[{ voiceOn: false }], [{ speechVolume: 0 }]])(
    'with %j the face says the answer comes only as text',
    (settings) => {
      renderFace({ settings });
      expect(screen.getByText('Sem voz: a resposta vem só em texto.')).toBeInTheDocument();
    },
  );
});

const BUILT_IN_MIC = { id: 'built-in-mic', name: 'MacBook Microphone' };
const DESK_MIC = { id: 'usb-mic', name: 'Desk Microphone' };
const SPEAKERS = { id: 'speakers', name: 'MacBook Speakers' };
const HEADPHONES = { id: 'headphones', name: 'Desk Headphones' };
const DESK: NonNullable<AssistantView['audioDevices']> = {
  input: BUILT_IN_MIC,
  output: SPEAKERS,
  inputs: [BUILT_IN_MIC, DESK_MIC],
  outputs: [SPEAKERS, HEADPHONES],
};

async function openVolume(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Volume e voz' }));
}

function optionNames(): string[] {
  return screen.getAllByRole('option').map((option) => option.textContent);
}

describe('the audio devices of the assistant', () => {
  it('the volume panel has an input and an output choice, each starting with the Mac default', async () => {
    const { user } = renderFace({ audioDevices: DESK });
    await openVolume(user);
    const input = screen.getByRole('combobox', { name: 'Entrada' });
    expect(input).toHaveTextContent('Automático (padrão do Mac)');
    await user.click(input);
    expect(optionNames()).toEqual([
      'Automático (padrão do Mac)',
      'MacBook Microphone',
      'Desk Microphone',
    ]);
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('combobox', { name: 'Saída' }));
    expect(optionNames()).toEqual([
      'Automático (padrão do Mac)',
      'MacBook Speakers',
      'Desk Headphones',
    ]);
  });

  it('choosing a device saves it with its name, and Automático saves null', async () => {
    const { updateSettings, user } = renderFace({
      audioDevices: DESK,
      settings: { outputDevice: HEADPHONES },
    });
    await openVolume(user);
    await user.click(screen.getByRole('combobox', { name: 'Entrada' }));
    await user.click(screen.getByRole('option', { name: 'Desk Microphone' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { inputDevice: DESK_MIC } });
    const output = screen.getByRole('combobox', { name: 'Saída' });
    expect(output).toHaveTextContent('Desk Headphones');
    await user.click(output);
    await user.click(screen.getByRole('option', { name: 'Automático (padrão do Mac)' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { outputDevice: null } });
  });

  it('a chosen device that is not connected stays chosen and is marked unavailable', async () => {
    const { user } = renderFace({
      audioDevices: { ...DESK, inputs: [BUILT_IN_MIC] },
      settings: { inputDevice: DESK_MIC },
    });
    await openVolume(user);
    const input = screen.getByRole('combobox', { name: 'Entrada' });
    expect(input).toHaveTextContent('Desk Microphone (indisponível)');
    await user.click(input);
    expect(optionNames()).toEqual([
      'Automático (padrão do Mac)',
      'MacBook Microphone',
      'Desk Microphone (indisponível)',
    ]);
  });

  it('before the voice lists the devices, both choices show what is saved and cannot change', async () => {
    const { user } = renderFace({ settings: { inputDevice: DESK_MIC } });
    await openVolume(user);
    const input = screen.getByRole('combobox', { name: 'Entrada' });
    expect(input).toHaveTextContent('Desk Microphone');
    expect(input).not.toHaveTextContent('indisponível');
    expect(input).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Saída' })).toBeDisabled();
  });
});

describe('the items that wait for authorization', () => {
  it('each shows its summary, its class, the setting change, and buttons to approve and deny', () => {
    renderFace({
      items: [
        item({ setting: { key: 'model', before: 'sonnet', after: 'opus' } }),
        item({ id: 'i2', summary: 'Publicar em produção', gateClass: 'screen_only' }),
        item({
          id: 'i3',
          summary: 'Voz',
          setting: { key: 'voiceOn', before: true, after: { a: 1 } },
        }),
      ],
    });
    const list = screen.getByRole('region', { name: 'Esperando a sua autorização' });
    const first = within(list).getByRole('listitem', { name: 'Mudar o modelo' });
    expect(first).toHaveTextContent('De sonnet para opus');
    expect(first).toHaveTextContent('Pede autorização');
    const second = within(list).getByRole('listitem', { name: 'Publicar em produção' });
    expect(second).toHaveTextContent('Só na tela');
    expect(second).toHaveTextContent('Por voz não vale: só o clique aprova.');
    expect(within(list).getByRole('listitem', { name: 'Voz' })).toHaveTextContent(
      'De ligado para {"a":1}',
    );
    expect(within(first).getByRole('button', { name: 'Aprovar: Mudar o modelo' })).toBeEnabled();
    expect(within(first).getByRole('button', { name: 'Negar: Mudar o modelo' })).toBeEnabled();
  });

  it('with nothing waiting there is no list', () => {
    renderFace();
    expect(screen.queryByRole('region', { name: 'Esperando a sua autorização' })).toBeNull();
  });

  it('the service hears when an item was shown, once', async () => {
    const assistantItemShown = vi.fn<ApiClient['assistantItemShown']>().mockResolvedValue();
    renderFace({ items: [item()], client: { assistantItemShown } });
    await vi.waitFor(() => {
      expect(assistantItemShown).toHaveBeenCalledWith('i1');
    });
    expect(assistantItemShown).toHaveBeenCalledTimes(1);
  });

  it('with a way to see what is on screen, the item counts as shown only when it is visible', () => {
    const observers: { callback: IntersectionObserverCallback; disconnect: () => void }[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          observers.push({ callback, disconnect: () => undefined });
        }
        observe() {
          return undefined;
        }
        disconnect() {
          return undefined;
        }
      },
    );
    const assistantItemShown = vi.fn<ApiClient['assistantItemShown']>().mockResolvedValue();
    renderFace({ items: [item()], client: { assistantItemShown } });
    const observer = observers[0];
    if (observer === undefined) throw new Error('nothing watched the item');
    observer.callback([{ isIntersecting: false } as IntersectionObserverEntry], {} as never);
    expect(assistantItemShown).not.toHaveBeenCalled();
    observer.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as never);
    expect(assistantItemShown).toHaveBeenCalledWith('i1');
    vi.unstubAllGlobals();
  });

  it('a failure to tell the service an item was shown is logged, not shown', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderFace({
      items: [item()],
      client: { assistantItemShown: () => Promise.reject(new Error('down')) },
    });
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalled();
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('approving and denying send the decision for that item', async () => {
    const assistantAnswerItem = vi.fn<ApiClient['assistantAnswerItem']>().mockResolvedValue();
    const { user } = renderFace({
      items: [item(), item({ id: 'i2', summary: 'Publicar' })],
      client: { assistantAnswerItem },
    });
    await user.click(screen.getByRole('button', { name: 'Aprovar: Mudar o modelo' }));
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: 'Negar: Publicar' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Negar: Publicar' }));
    expect(assistantAnswerItem.mock.calls).toEqual([
      ['i1', 'approve'],
      ['i2', 'deny'],
    ]);
  });

  it('two clicks before the answer returns send one decision', () => {
    const assistantAnswerItem = vi
      .fn<ApiClient['assistantAnswerItem']>()
      .mockReturnValue(new Promise(() => undefined));
    renderFace({
      items: [item(), item({ id: 'i2', summary: 'Publicar' })],
      client: { assistantAnswerItem },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar: Mudar o modelo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Negar: Publicar' }));
    expect(assistantAnswerItem).toHaveBeenCalledTimes(1);
  });

  it('a decision the service refuses shows a notice', async () => {
    const { user } = renderFace({
      items: [item()],
      client: {
        assistantAnswerItem: () =>
          Promise.reject(new ApiError({ status: 409, code: 'refused', message: 'no' })),
      },
    });
    await user.click(screen.getByRole('button', { name: 'Aprovar: Mudar o modelo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A resposta não chegou ao serviço.');
  });
});

describe('what the face no longer shows, in any format', () => {
  const said = [
    caption({ id: 'a', text: 'abre o relatório' }),
    caption({ id: 'b', role: 'assistant', text: 'Abri o relatório.', voiced: 9 }),
  ];

  it('in a browser there are no messages, no conversation picker and no box to write', () => {
    renderFace({ captions: said });
    expect(screen.queryByRole('region', { name: 'Legenda' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Conversa' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('on a project conversation, the state still says where the voice is', () => {
    renderFace({
      status: {
        projectConversation: {
          folder: '/projects/shop',
          sessionId: 'p-2',
          terminalId: null,
          origin: 'running',
          title: 'Revisar o PR 12',
          canType: false,
        },
      },
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'na conversa Revisar o PR 12 do projeto shop',
    );
  });
});

describe('inside a tab of VS Code', () => {
  const said = [
    caption({ id: 'a', text: 'abre o relatório' }),
    caption({ id: 'b', role: 'assistant', text: 'Abri o relatório.', voiced: 9 }),
  ];

  it('shows no messages, since the terminal of the conversation has them', () => {
    embedPage();
    renderFace({ captions: said });
    expect(document.documentElement.dataset.surface).toBe('tab');
    expect(screen.queryByRole('region', { name: 'Legenda' })).toBeNull();
  });

  it('puts the button that opens Claude Code in the row of the other buttons, under the line', () => {
    embedPage();
    renderFace();
    const face = document.querySelector<HTMLElement>('[data-face]');
    const row = document.querySelector<HTMLElement>('[data-controls]');
    if (face === null || row === null) throw new Error('the face or its row of buttons is missing');
    expect(within(row).getByRole('button', { name: 'Abrir no Claude Code' })).toBeInTheDocument();
    expect(within(face).queryByRole('button', { name: 'Abrir no Claude Code' })).toBeNull();
  });

  it('has no conversation picker and no box to write, since the chat of the terminal does both', () => {
    embedPage();
    renderFace();
    expect(screen.queryByRole('combobox', { name: 'Conversa' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('in a browser, outside VS Code, the button stays over the line', () => {
    renderFace({ captions: said });
    expect(document.documentElement.dataset.surface).toBe('panel');
    const face = document.querySelector<HTMLElement>('[data-face]');
    if (face === null) throw new Error('the face is missing');
    expect(within(face).getByRole('button', { name: 'Abrir no Claude Code' })).toBeInTheDocument();
  });
});

describe('the conversation in Claude Code', () => {
  const inVsCode = {
    terminalId: 't1',
    sessionId: 'abc',
    opened: { terminalId: 't1', inVsCode: true, command: 'claude --resume abc' },
  };
  const noWindow = { ...inVsCode, opened: { ...inVsCode.opened, inVsCode: false } };

  it('when a VS Code window opened the terminal, the page does nothing more, not even ask its editor', async () => {
    const { postMessage } = embedPage();
    const assistantOpenInClaudeCode = vi
      .fn<ApiClient['assistantOpenInClaudeCode']>()
      .mockResolvedValue(inVsCode);
    const { user } = renderFace({ client: { assistantOpenInClaudeCode } });
    await user.click(screen.getByRole('button', { name: 'Abrir no Claude Code' }));
    await waitFor(() => {
      expect(assistantOpenInClaudeCode).toHaveBeenCalledTimes(1);
    });
    expect(postMessage).not.toHaveBeenCalledWith(
      { type: 'crowd-control:open-terminal', terminalId: 't1' },
      PANEL_ORIGIN,
    );
    expect(screen.queryByText('claude --resume abc')).toBeNull();
  });

  it('when no VS Code window answered, the face says so and shows the command to run', async () => {
    const { user } = renderFace({
      client: { assistantOpenInClaudeCode: () => Promise.resolve(noWindow) },
    });
    await user.click(screen.getByRole('button', { name: 'Abrir no Claude Code' }));
    expect(await screen.findByText('claude --resume abc')).toBeInTheDocument();
    expect(
      screen.getByText(/Nenhuma janela do VS Code com a extensão respondeu/),
    ).toBeInTheDocument();
  });

  it('while the service waits for a window, the button shows it is opening', async () => {
    const { user } = renderFace({
      client: { assistantOpenInClaudeCode: () => new Promise(() => undefined) },
    });
    await user.click(screen.getByRole('button', { name: 'Abrir no Claude Code' }));
    expect(screen.getByRole('button', { name: 'Abrir no Claude Code' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('a hand-over the service refuses shows a notice', async () => {
    const { user } = renderFace({
      client: {
        assistantOpenInClaudeCode: () =>
          Promise.reject(new ApiError({ status: 404, code: 'x', message: 'y' })),
      },
    });
    await user.click(screen.getByRole('button', { name: 'Abrir no Claude Code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A conversa não abriu no Claude Code.',
    );
  });

  it('also open in Claude Code, the face shows no notice, talking still works, and the open button shows the terminal', async () => {
    const { postMessage } = embedPage();
    const { user } = renderFace({ status: { state: 'idle', handedOverTo: 't1' } });
    expect(
      screen.queryByText(
        'Também aberta no Claude Code. O que você fala ou digita aparece nos dois lugares.',
      ),
    ).toBeNull();
    expect(callButton()).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Abrir no Claude Code' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Mostrar o terminal' }));
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'crowd-control:show-terminal', terminalId: 't1' },
      PANEL_ORIGIN,
    );
  });

  it('handed over in a browser, the button shows the command that opens its terminal', async () => {
    const terminalOpening = vi.fn<ApiClient['terminalOpening']>().mockResolvedValue({
      terminalId: 't1',
      command: 'claude --resume s1',
      directory: '/dev/shop',
    });
    const { user } = renderFace({
      status: { state: 'idle', handedOverTo: 't1' },
      client: { terminalOpening },
    });
    await user.click(screen.getByRole('button', { name: 'Mostrar o terminal' }));
    expect(terminalOpening).toHaveBeenCalledWith('t1');
  });
});

const FULL_SURFACES = {
  panel: () => undefined,
  tab: () => {
    embedPage();
  },
  'widget-full': () => {
    window.history.replaceState(null, '', '/assistant?surface=widget');
    resizeTo(1280, 800);
  },
};

async function hoveredTooltipOf(button: HTMLElement) {
  fireEvent.pointerEnter(button);
  const text = (await screen.findByRole('tooltip')).textContent;
  fireEvent.pointerLeave(button);
  await waitFor(() => {
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
  return text;
}

describe.each(Object.keys(FULL_SURFACES) as (keyof typeof FULL_SURFACES)[])(
  'the short tooltips on the %s',
  (surface) => {
    beforeEach(() => {
      FULL_SURFACES[surface]();
    });

    afterEach(() => {
      window.history.replaceState(null, '', '/');
      resizeTo(1024, 768);
    });

    it('with no call, nothing heard and a voice speaking: Ligar, Escutar, Calar and Abrir no Claude Code', async () => {
      renderFace({ status: { state: 'speaking', conversation: 'asleep' }, wakeByVoice: false });
      expect(document.documentElement.dataset.surface).toBe(surface);
      expect(await hoveredTooltipOf(callButton())).toBe('Ligar');
      expect(await hoveredTooltipOf(wakeListeningButton())).toBe('Escutar "ei Case"');
      expect(await hoveredTooltipOf(screen.getByRole('button', { name: 'Calar' }))).toBe('Calar');
      expect(
        await hoveredTooltipOf(screen.getByRole('button', { name: 'Abrir no Claude Code' })),
      ).toBe('Abrir no Claude Code');
    });

    it('during a call, listening, with its own turn running: Desligar, Parar de escutar and Parar', async () => {
      renderFace({
        status: { state: 'thinking', conversation: 'open', rootTurnRunning: true },
        wakeByVoice: true,
      });
      expect(await hoveredTooltipOf(callButton())).toBe('Desligar');
      expect(await hoveredTooltipOf(wakeListeningButton())).toBe('Parar de escutar "ei Case"');
      expect(await hoveredTooltipOf(screen.getByRole('button', { name: 'Parar' }))).toBe('Parar');
    });

    it('the voice switch says Desligar a voz when on and Ligar a voz when off', async () => {
      const { unmount } = renderFace({ settings: { voiceOn: true } });
      expect(await hoveredTooltipOf(screen.getByRole('switch', { name: 'Voz' }))).toBe(
        'Desligar a voz',
      );
      expect(await hoveredTooltipOf(screen.getByRole('button', { name: 'Volume e voz' }))).toBe(
        'Volume e voz',
      );
      unmount();
      renderFace({ settings: { voiceOn: false } });
      expect(await hoveredTooltipOf(screen.getByRole('switch', { name: 'Voz' }))).toBe(
        'Ligar a voz',
      );
    });

    it('while it opens in Claude Code the button says Abrindo no Claude Code', async () => {
      const { user } = renderFace({
        client: { assistantOpenInClaudeCode: () => new Promise(() => undefined) },
      });
      await user.click(screen.getByRole('button', { name: 'Abrir no Claude Code' }));
      expect(
        await hoveredTooltipOf(screen.getByRole('button', { name: 'Abrir no Claude Code' })),
      ).toBe('Abrindo no Claude Code');
    });

    it('also open in Claude Code, the terminal button says Aberta no Claude Code', async () => {
      renderFace({ status: { state: 'idle', handedOverTo: 't1' } });
      expect(
        await hoveredTooltipOf(screen.getByRole('button', { name: 'Mostrar o terminal' })),
      ).toBe('Aberta no Claude Code');
    });

    it('a request waiting says Mandar agora (Enter) and Cancelar (Esc)', async () => {
      renderFace({
        status: {
          projectConversation: {
            folder: '/projects/shop',
            sessionId: 'p-1',
            terminalId: 't-9',
            origin: 'running',
            title: 'Ajustar o checkout',
            canType: true,
          },
          pendingRequest: {
            id: 'pending-1',
            text: 'roda os testes',
            sendsAt: new Date(Date.now() + 60_000).toISOString(),
          },
        },
      });
      const pending = screen.getByRole('region', { name: 'Pedido esperando' });
      expect(
        await hoveredTooltipOf(within(pending).getByRole('button', { name: 'Mandar agora' })),
      ).toBe('Mandar agora (Enter)');
      expect(
        await hoveredTooltipOf(within(pending).getByRole('button', { name: 'Cancelar o pedido' })),
      ).toBe('Cancelar (Esc)');
    });
  },
);

const OTHER_SURFACES = {
  tab: FULL_SURFACES.tab,
  'widget-full': FULL_SURFACES['widget-full'],
  'widget-compact': () => {
    window.history.replaceState(null, '', '/assistant?surface=widget');
    resizeTo(168, 168);
  },
};

const SURFACE_SIZE_CLASS = /^(?:pointer-coarse:)?size-/;
const REVIEW_BEFORE_SENDING = 'Revisar antes de enviar';

interface Control {
  role: 'button' | 'switch';
  name: string;
}

const SCENES: { scene: string; controls: Control[]; render: () => unknown }[] = [
  {
    scene: 'at rest, voice on',
    controls: [
      { role: 'button', name: 'Ligação' },
      { role: 'button', name: WAKE_LISTENING },
      { role: 'button', name: 'Calar' },
      { role: 'switch', name: 'Voz' },
      { role: 'button', name: 'Abrir no Claude Code' },
      { role: 'switch', name: REVIEW_BEFORE_SENDING },
    ],
    render: () => renderFace({ settings: { voiceOn: true, speechVolume: 0.6 } }),
  },
  {
    scene: 'reviewing before sending',
    controls: [{ role: 'switch', name: REVIEW_BEFORE_SENDING }],
    render: () => renderFace({ settings: { reviewBeforeSending: true } }),
  },
  {
    scene: 'in a call, voice off, turn running',
    controls: [
      { role: 'button', name: 'Ligação' },
      { role: 'button', name: WAKE_LISTENING },
      { role: 'button', name: 'Parar' },
      { role: 'switch', name: 'Voz' },
    ],
    render: () =>
      renderFace({
        wakeByVoice: true,
        status: { state: 'thinking', conversation: 'open', rootTurnRunning: true },
        settings: { voiceOn: false, speechVolume: 0.6 },
      }),
  },
  {
    scene: 'with a request waiting',
    controls: [
      { role: 'button', name: 'Mandar agora' },
      { role: 'button', name: 'Cancelar o pedido' },
    ],
    render: () =>
      renderFace({
        status: {
          pendingRequest: {
            id: 'pending-3',
            text: 'roda os testes',
            sendsAt: new Date(Date.now() + 60_000).toISOString(),
          },
        },
      }),
  },
  {
    scene: 'also open in Claude Code',
    controls: [{ role: 'button', name: 'Mostrar o terminal' }],
    render: () => renderFace({ status: { state: 'idle', handedOverTo: 't1' } }),
  },
];

async function lookOf(control: Control) {
  return lookOfElement(screen.getByRole(control.role, { name: control.name }));
}

async function lookOfElement(element: HTMLElement) {
  const disabled = (element as HTMLButtonElement).disabled;
  return {
    pressed: element.getAttribute('aria-pressed'),
    checked: element.getAttribute('aria-checked'),
    busy: element.getAttribute('aria-busy'),
    disabled,
    icon: element.querySelector('svg')?.outerHTML ?? null,
    classes: element.className
      .split(' ')
      .filter((name) => !SURFACE_SIZE_CLASS.test(name))
      .join(' '),
    tooltip: disabled ? null : await hoveredTooltipOf(element),
  };
}

describe('every control is the same on every surface', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
    resizeTo(1024, 768);
  });

  it.each(
    (Object.keys(OTHER_SURFACES) as (keyof typeof OTHER_SURFACES)[]).flatMap((surface) =>
      SCENES.flatMap(({ scene, controls, render }) =>
        controls.map((control) => ({ surface, scene, control, render, name: control.name })),
      ),
    ),
  )(
    'on the $surface, $scene, $name has the name, icon, states and tooltip it has in the panel',
    async ({ surface, control, render }) => {
      const panel = render() as { unmount: () => void };
      const expected = await lookOf(control);
      panel.unmount();
      OTHER_SURFACES[surface]();
      render();
      expect(document.documentElement.dataset.surface).toBe(surface);
      expect(await lookOf(control)).toEqual(expected);
    },
  );

  it.each([
    [{ voiceOn: true, speechVolume: 0.6 }],
    [{ voiceOn: false, speechVolume: 0.6 }],
    [{ voiceOn: true, speechVolume: 0 }],
  ])(
    'with %j the Voz of the volume panel is the speaker switch, and a click switches only the voice',
    async (settings) => {
      const { updateSettings, user } = renderFace({ settings });
      const speaker = await lookOfElement(screen.getByRole('switch', { name: 'Voz' }));
      const arrow = screen.getByRole('button', { name: 'Volume e voz' });
      await user.click(arrow);
      await user.unhover(arrow);
      act(() => {
        arrow.blur();
      });
      await waitFor(() => {
        expect(screen.queryByRole('tooltip')).toBeNull();
      });
      const panel = document.getElementById(arrow.getAttribute('aria-controls') ?? '');
      if (panel === null) throw new Error('the volume panel is missing');
      const inThePanel = within(panel).getByRole('switch', { name: 'Voz' });
      expect(await lookOfElement(inThePanel)).toEqual(speaker);
      await user.click(inThePanel);
      expect(updateSettings).toHaveBeenLastCalledWith({
        assistant: { voiceOn: !settings.voiceOn },
      });
    },
  );
});

describe('the native window of the helper', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/assistant?surface=widget');
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
    resizeTo(1024, 768);
  });

  it('small, it is compact: the same line, the state, call and wake listening, and the caption waits for the large window', () => {
    resizeTo(360, 140);
    renderFace({ captions: [caption({ id: 'a', text: 'oi' })], items: [item()] });
    expect(document.documentElement.dataset.surface).toBe('widget-compact');
    expect(callButton()).toBeInTheDocument();
    expect(wakeListeningButton()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Volume e voz' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Esperando a sua autorização' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Legenda' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: `Escrever para ${NAME}` })).toBeNull();
  });

  async function tooltipOf(button: HTMLElement) {
    act(() => {
      button.focus();
    });
    const tooltip = await screen.findByRole('tooltip');
    const shown = {
      text: tooltip.textContent,
      side: tooltip.closest('[data-side]')?.getAttribute('data-side'),
    };
    act(() => {
      button.blur();
    });
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).toBeNull();
    });
    return shown;
  }

  it.each([168, 300])(
    'in the circle at %i points, the tooltips are short; the top row opens below and the bottom row above',
    async (side) => {
      resizeTo(side, side);
      renderFace({ status: { state: 'idle', conversation: 'asleep' } });
      const model = screen.getByRole('button', { name: /^Modelo/ });
      expect(await tooltipOf(model)).toEqual({
        text: model.getAttribute('aria-label'),
        side: 'bottom',
      });
      const effort = await tooltipOf(screen.getByRole('button', { name: /^Esforço/ }));
      expect(effort.side).toBe('bottom');
      expect(effort.text).toMatch(/^(Esforço: [\p{Ll} ]+|Sem nível de esforço)$/u);
      expect(await tooltipOf(screen.getByRole('button', { name: 'Abrir no Claude Code' }))).toEqual(
        { text: 'Abrir no Claude Code', side: 'bottom' },
      );
      expect(await tooltipOf(callButton())).toEqual({ text: 'Ligar', side: 'top' });
      expect(await tooltipOf(wakeListeningButton())).toEqual({
        text: 'Escutar "ei Case"',
        side: 'top',
      });
    },
  );

  it('in the circle, the call and wake listening tooltips follow their state', async () => {
    resizeTo(168, 168);
    renderFace({ status: { state: 'idle', conversation: 'open' }, wakeByVoice: true });
    expect(await tooltipOf(callButton())).toEqual({ text: 'Desligar', side: 'top' });
    expect(await tooltipOf(screen.getByRole('button', { name: /^Escutar o/ }))).toEqual({
      text: 'Parar de escutar "ei Case"',
      side: 'top',
    });
  });

  const circleRowNames = () =>
    within(document.querySelector<HTMLElement>('[data-controls]') ?? document.body)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));

  it.each([168, 300])(
    'in the circle at %i points, Calar comes last, after wake listening, waits for a voice, and silences it',
    async (side) => {
      resizeTo(side, side);
      const { assistantStop, store, user } = renderFace({ status: { state: 'idle' } });
      expect(circleRowNames()).toEqual(['Ligação', WAKE_LISTENING, 'Calar']);
      expect(screen.getByRole('button', { name: 'Calar' })).toBeDisabled();
      act(() => {
        const workspace = store.getState().workspace;
        const view = workspace.assistant ?? emptyAssistantView();
        store.getState().seedWorkspace({
          ...workspace,
          assistant: { ...view, status: { ...view.status, state: 'speaking' } },
        });
      });
      const stop = screen.getByRole('button', { name: 'Calar' });
      expect(stop).toBeEnabled();
      stop.focus();
      expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Calar$/);
      await user.click(stop);
      expect(assistantStop).toHaveBeenCalledTimes(1);
    },
  );

  it('in the circle, while its own turn runs, the stop button becomes Parar and a click interrupts', async () => {
    resizeTo(168, 168);
    const { assistantInterrupt, assistantStop, stopWork, user } =
      await renderWithItsOwnTurnRunning();
    expect(stopWork).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(assistantInterrupt).toHaveBeenCalledTimes(1);
    expect(assistantStop).not.toHaveBeenCalled();
  });

  it('in the circle, attached to a working project conversation, the stop button stays Calar and waits for a voice', () => {
    resizeTo(168, 168);
    renderFace({
      status: { state: 'thinking', rootTurnRunning: false, projectConversation: ATTACHED_TO_STORE },
    });
    expect(screen.queryByRole('button', { name: 'Parar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Calar' })).toBeDisabled();
  });

  it('in the circle, the open button opens the conversation, and asks for the larger window only when no VS Code window answered', async () => {
    resizeTo(240, 240);
    const assistantShowWindow = vi
      .fn<ApiClient['assistantShowWindow']>()
      .mockResolvedValue(undefined);
    const assistantOpenInClaudeCode = vi
      .fn<ApiClient['assistantOpenInClaudeCode']>()
      .mockResolvedValueOnce({
        terminalId: 't1',
        sessionId: 'abc',
        opened: { terminalId: 't1', inVsCode: true, command: 'claude' },
      })
      .mockResolvedValueOnce({
        terminalId: 't2',
        sessionId: 'abc',
        opened: { terminalId: 't2', inVsCode: false, command: 'claude' },
      });
    const { user } = renderFace({ client: { assistantShowWindow, assistantOpenInClaudeCode } });
    await user.click(screen.getByRole('button', { name: 'Abrir no Claude Code' }));
    await waitFor(() => {
      expect(assistantOpenInClaudeCode).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Abrir no Claude Code' })).toBeEnabled();
    });
    expect(assistantShowWindow).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Abrir no Claude Code' }));
    await waitFor(() => {
      expect(assistantShowWindow).toHaveBeenCalledWith({
        visible: true,
        format: 'window',
        action: 'open_in_claude_code',
      });
    });
  });

  it('in the circle, with the conversation also open in Claude Code, the button shows its terminal through the larger window', async () => {
    resizeTo(240, 240);
    const assistantShowWindow = vi
      .fn<ApiClient['assistantShowWindow']>()
      .mockResolvedValue(undefined);
    const terminalOpening = vi.fn<ApiClient['terminalOpening']>().mockResolvedValue({
      terminalId: 'terminal-x',
      command: 'claude --resume claude-1',
      directory: '/home',
    });
    const { user } = renderFace({
      status: { handedOverTo: 'terminal-x' },
      client: { assistantShowWindow, terminalOpening },
    });
    expect(document.documentElement.dataset.surface).toBe('widget-compact');
    expect(screen.queryByRole('button', { name: 'Abrir no Claude Code' })).toBeNull();
    const show = screen.getByRole('button', { name: 'Mostrar o terminal' });
    expect(show).toBeEnabled();
    await user.click(show);
    expect(terminalOpening).toHaveBeenCalledWith('terminal-x');
    await waitFor(() => {
      expect(assistantShowWindow).toHaveBeenCalledWith({
        visible: true,
        format: 'window',
        action: 'open_in_claude_code',
      });
    });
  });

  const ATTACHED_TO_STORE = {
    folder: '/projects/store-front/',
    sessionId: 'p-9',
    terminalId: null,
    origin: 'running' as const,
    title: 'Ajustar o carrinho',
    canType: true,
    model: 'sonnet',
    effort: 'high',
    optionsControl: 'typed' as const,
  };
  const projectMark = () => document.querySelector('[data-project-mark]');

  it('in the circle, attached to a project conversation, the folder name marks the circle', () => {
    resizeTo(240, 240);
    renderFace({ status: { projectConversation: ATTACHED_TO_STORE } });
    expect(projectMark()).toHaveTextContent(/^store-front$/u);
    expect(screen.getByRole('status')).toHaveTextContent('store-front');
  });

  it('in the circle, with no project conversation attached, there is no project mark', () => {
    resizeTo(240, 240);
    renderFace({ status: { projectConversation: null } });
    expect(document.documentElement.dataset.surface).toBe('widget-compact');
    expect(projectMark()).toBeNull();
  });

  it('in the tab, attached to a project conversation, there is no project mark', () => {
    window.history.replaceState(null, '', '/assistant');
    resizeTo(300, 500);
    renderFace({ status: { projectConversation: ATTACHED_TO_STORE } });
    expect(projectMark()).toBeNull();
  });

  it('the larger window asked to show the command reads it once, without opening again, and the request leaves the address', async () => {
    window.history.replaceState(null, '', '/assistant?surface=widget&action=open_in_claude_code');
    resizeTo(1280, 800);
    const terminalOpening = vi.fn<ApiClient['terminalOpening']>().mockResolvedValue({
      terminalId: 'terminal-x',
      command: 'claude --resume claude-1',
      directory: '/home',
    });
    renderFace({ status: { handedOverTo: 'terminal-x' }, client: { terminalOpening } });
    await waitFor(() => {
      expect(terminalOpening).toHaveBeenCalledWith('terminal-x');
    });
    expect(window.location.search).toBe('?surface=widget');
    expect(await screen.findByText('claude --resume claude-1')).toBeInTheDocument();
  });

  it('maximized or in full screen, it shows the whole face on its themed background', () => {
    resizeTo(1280, 800);
    renderFace({ items: [item()] });
    expect(document.documentElement.dataset.surface).toBe('widget-full');
    expect(screen.getByRole('region', { name: 'Esperando a sua autorização' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volume e voz' })).toBeInTheDocument();
  });

  it('maximized or in full screen, the face takes the fluid size of the large window and the open button leaves it for the window corner', () => {
    resizeTo(1920, 1080);
    renderFace();
    const face = document.querySelector<HTMLElement>('[data-face]');
    expect(face?.style.minHeight).toBe('188px');
    expect(face?.style.aspectRatio).toBe('1 / 1');
    const open = screen.getByRole('button', { name: 'Abrir no Claude Code' });
    expect(face?.contains(open)).toBe(false);
  });

  it.each([
    { page: '/assistant?surface=widget', size: [1920, 1080], below: true },
    { page: '/assistant', size: [384, 600], below: false },
  ] as const)(
    'on $page a notice comes below the toolbar only in the large window, so the face does not move',
    ({ page, size, below }) => {
      window.history.replaceState(null, '', page);
      resizeTo(size[0], size[1]);
      renderFace({ status: { microphoneTakenBy: 'Teams' } });
      const notice = screen.getByText(
        'Teams está usando o microfone. A escuta volta quando ele soltar.',
      );
      const controls = document.querySelector('[data-controls]');
      if (controls === null) throw new Error('no toolbar');
      const follows = Boolean(
        controls.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(follows).toBe(below);
    },
  );

  it('maximized, the face gives up the room that what is shown below the controls needs', () => {
    resizeTo(1280, 800);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ width: 744, height: 300 }),
    );
    renderFace({ items: [item()] });
    const face = document.querySelector<HTMLElement>('[data-face]');
    expect(face?.style.maxHeight).toContain('396px');
  });

  it('in the side panel the face keeps its fixed size and its own open button', () => {
    window.history.replaceState(null, '', '/assistant');
    resizeTo(1920, 1080);
    renderFace();
    const face = document.querySelector<HTMLElement>('[data-face]');
    expect(face?.getAttribute('style')).toBeNull();
    expect(face?.contains(screen.getByRole('button', { name: 'Abrir no Claude Code' }))).toBe(true);
  });

  it.each([
    { size: [360, 140], surface: 'widget-compact' },
    { size: [1280, 800], surface: 'widget-full' },
  ] as const)(
    'in the $surface window the call and wake listening are the listening controls, with no mute',
    ({ size, surface }) => {
      resizeTo(size[0], size[1]);
      renderFace({ wakeByVoice: true });
      expect(document.documentElement.dataset.surface).toBe(surface);
      expect(callButton()).toBeInTheDocument();
      expect(wakeListeningButton()).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Mudo' })).toBeNull();
    },
  );

  it('follows its size as the window changes', () => {
    resizeTo(1280, 800);
    renderFace();
    act(() => {
      resizeTo(360, 200);
    });
    expect(document.documentElement.dataset.surface).toBe('widget-compact');
  });

  it('the side panel of the editor is never the widget, however narrow', () => {
    window.history.replaceState(null, '', '/assistant');
    resizeTo(300, 500);
    const { unmount } = renderFace();
    expect(document.documentElement.dataset.surface).toBe('panel');
    unmount();
    expect(document.documentElement.dataset.surface).toBeUndefined();
  });
});

describe('the face in a VS Code window', () => {
  const SHOP = '/dev/shop';
  const BLOG = '/dev/blog';
  const inWindowOf = (folder: string) => {
    window.history.replaceState(null, '', `/assistant?folder=${encodeURIComponent(folder)}`);
  };

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('shows the state of its own window, not the state of the window in front', () => {
    inWindowOf(SHOP);
    renderFace({
      status: { state: 'listening' },
      windows: {
        [SHOP]: { status: { ...IDLE, state: 'speaking' }, captions: [], projectVoice: null },
      },
    });
    expect(screen.getByRole('status')).toHaveTextContent(`${NAME}: Falando`);
  });

  it('a window whose face the service has not started yet rests, without the turn of another window', () => {
    inWindowOf(BLOG);
    renderFace({ status: { state: 'thinking', microphoneOpen: true } });
    expect(screen.getByRole('status')).toHaveTextContent(`${NAME}: Pronto`);
  });

  it('the voice of its own project shows on its face', async () => {
    inWindowOf(SHOP);
    renderFace({
      settings: { voice: 'pm_alex' },
      client: { assistantVoices: () => Promise.resolve(VOICES) },
      windows: {
        [SHOP]: { status: IDLE, captions: [], projectVoice: { folder: SHOP, voice: 'bf_emma' } },
      },
    });
    expect(await screen.findByRole('combobox', { name: 'Voz: Emma' })).toBeInTheDocument();
  });

  it('its stop names its window folder, so it acts on that window only', async () => {
    inWindowOf(SHOP);
    const { assistantStop, user } = renderFace({
      windows: {
        [SHOP]: { status: { ...IDLE, state: 'speaking' }, captions: [], projectVoice: null },
      },
    });
    await user.click(screen.getByRole('button', { name: 'Calar' }));
    expect(assistantStop).toHaveBeenCalledWith(SHOP);
  });
});

describe('holding the call button to speak one phrase', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
    resizeTo(1024, 768);
  });

  const SURFACES = [
    { surface: 'panel', open: () => undefined },
    { surface: 'tab', open: () => embedPage() },
    {
      surface: 'widget-compact',
      open: () => {
        window.history.replaceState(null, '', '/assistant?surface=widget');
        resizeTo(168, 168);
      },
    },
    {
      surface: 'widget-compact',
      open: () => {
        window.history.replaceState(null, '', '/assistant?surface=widget');
        resizeTo(300, 300);
      },
    },
    {
      surface: 'widget-full',
      open: () => {
        window.history.replaceState(null, '', '/assistant?surface=widget');
        resizeTo(1280, 800);
      },
    },
  ];

  it.each(SURFACES)(
    'in the $surface, the call button looks pressed while held, and goes back on release',
    ({ surface, open }) => {
      open();
      const { store } = renderFace({
        status: { state: 'listening', conversation: 'asleep', talk: 'hold' },
      });
      expect(document.documentElement.dataset.surface).toBe(surface);
      expect(callButton()).toHaveAttribute('aria-pressed', 'true');
      act(() => {
        const workspace = store.getState().workspace;
        const view = workspace.assistant ?? emptyAssistantView();
        store.getState().seedWorkspace({
          ...workspace,
          assistant: { ...view, status: { ...view.status, state: 'idle', talk: 'none' } },
        });
      });
      expect(callButton()).toHaveAttribute('aria-pressed', 'false');
    },
  );

  it('released with the call open, it keeps the look of the open call', () => {
    renderFace({ status: { state: 'idle', conversation: 'open', talk: 'none' } });
    expect(callButton()).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('an image pasted on the face', () => {
  const SCREENSHOT = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'tela.png', {
    type: 'image/png',
  });
  const REPORT = new File(['%PDF'], 'relatorio.pdf', { type: 'application/pdf' });

  function paste(files: File[], target: EventTarget = document.body) {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { files } });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  }

  function renderAttaching(answer?: Promise<never>) {
    const assistantAttachImage = vi
      .fn<ApiClient['assistantAttachImage']>()
      .mockImplementation(
        () => answer ?? Promise.resolve({ id: 'image-1', mediaType: 'image/png', bytes: 4 }),
      );
    renderFace({ client: { assistantAttachImage } });
    return assistantAttachImage;
  }

  it('is attached to the face of its window, and the paste goes no further', async () => {
    window.history.replaceState(null, '', '/assistant?folder=%2Fdev%2Fshop');
    try {
      const assistantAttachImage = renderAttaching();
      const event = paste([SCREENSHOT]);
      await waitFor(() => {
        expect(assistantAttachImage).toHaveBeenCalledWith(SCREENSHOT, '/dev/shop');
      });
      expect(event.defaultPrevented).toBe(true);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('in the circle the paste attaches it too', async () => {
    window.history.replaceState(null, '', '/assistant?surface=widget');
    resizeTo(240, 240);
    try {
      const assistantAttachImage = renderAttaching();
      paste([SCREENSHOT]);
      await waitFor(() => {
        expect(assistantAttachImage).toHaveBeenCalledWith(SCREENSHOT, null);
      });
    } finally {
      window.history.replaceState(null, '', '/');
      resizeTo(1024, 768);
    }
  });

  it('a file that is not an image is refused with a short message and nothing is sent', async () => {
    const assistantAttachImage = renderAttaching();
    paste([REPORT]);
    expect(
      await screen.findByText('Só dá para anexar imagem PNG, JPEG, GIF ou WebP.'),
    ).toBeInTheDocument();
    expect(assistantAttachImage).not.toHaveBeenCalled();
  });

  it('text pasted with no file, or pasted into a field, is left alone', () => {
    const assistantAttachImage = renderAttaching();
    expect(paste([]).defaultPrevented).toBe(false);
    const field = document.createElement('input');
    document.body.append(field);
    try {
      expect(paste([SCREENSHOT], field).defaultPrevented).toBe(false);
    } finally {
      field.remove();
    }
    expect(assistantAttachImage).not.toHaveBeenCalled();
  });

  it('a refusal of the service shows its own message', async () => {
    renderAttaching(
      Promise.reject(
        new ApiError({ status: 409, code: 'too_many', message: 'This request already has…' }),
      ),
    );
    paste([SCREENSHOT]);
    expect(await screen.findByText('O pedido já tem 5 imagens.')).toBeInTheDocument();
  });
});

describe('the images attached on the face', () => {
  const SCREENSHOT: AttachedImage = { id: 'image-1', mediaType: 'image/png', bytes: 120_000 };
  const PHOTO: AttachedImage = { id: 'image-2', mediaType: 'image/jpeg', bytes: 1_500_000 };

  function removing() {
    return vi.fn<ApiClient['assistantRemoveImage']>().mockResolvedValue(undefined);
  }

  function openTheCircle() {
    window.history.replaceState(null, '', '/assistant?surface=widget');
    resizeTo(240, 240);
  }

  function closeTheCircle() {
    window.history.replaceState(null, '', '/');
    resizeTo(1024, 768);
  }

  it('the larger surfaces show one chip per image with its kind and size, and each X removes its own image', async () => {
    const assistantRemoveImage = removing();
    renderFace({ attachments: [SCREENSHOT, PHOTO], client: { assistantRemoveImage } });
    const list = screen.getByRole('list', { name: 'Imagens anexadas' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Imagem PNG · 120 KB', 'Imagem JPEG · 1,5 MB']);
    const removeThePhoto = within(list).getByRole('button', {
      name: 'Remover a imagem JPEG · 1,5 MB',
    });
    expect(await hoveredTooltipOf(removeThePhoto)).toBe('Remover imagem');
    fireEvent.click(removeThePhoto);
    await waitFor(() => {
      expect(assistantRemoveImage).toHaveBeenCalledWith('image-2', null);
    });
  });

  it('with no image attached the larger surfaces show no list', () => {
    renderFace();
    expect(screen.queryByRole('list', { name: 'Imagens anexadas' })).toBeNull();
  });

  it('a new image is said aloud to assistive technology', () => {
    const { store } = renderFace();
    act(() => {
      const workspace = store.getState().workspace;
      const view = workspace.assistant ?? emptyAssistantView();
      store.getState().seedWorkspace({
        ...workspace,
        assistant: { ...view, attachments: [SCREENSHOT] },
      });
    });
    expect(
      screen.getByText('1 imagem anexada', { selector: '[aria-live="polite"]' }),
    ).toBeVisible();
  });

  it('in the circle a chip counts the images, and its X removes the last one pasted', async () => {
    openTheCircle();
    try {
      const assistantRemoveImage = removing();
      renderFace({ attachments: [SCREENSHOT, PHOTO], client: { assistantRemoveImage } });
      const count = screen.getByRole('img', { name: '2 imagens anexadas' });
      expect(await hoveredTooltipOf(count)).toBe('Imagem anexada');
      const removeTheLast = screen.getByRole('button', { name: 'Remover a última imagem' });
      expect(await hoveredTooltipOf(removeTheLast)).toBe('Remover imagem');
      fireEvent.click(removeTheLast);
      await waitFor(() => {
        expect(assistantRemoveImage).toHaveBeenCalledWith('image-2', null);
      });
    } finally {
      closeTheCircle();
    }
  });

  it('in the circle a refused paste shows its short sentence where the chip goes, for a moment', () => {
    openTheCircle();
    vi.useFakeTimers();
    try {
      renderFace({ attachments: [SCREENSHOT] });
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: { files: [new File(['%PDF'], 'relatorio.pdf', { type: 'application/pdf' })] },
      });
      act(() => {
        document.body.dispatchEvent(event);
      });
      expect(
        screen.getByText('Só dá para anexar imagem PNG, JPEG, GIF ou WebP.', {
          selector: '[data-attachment-refusal]',
        }),
      ).toHaveAttribute('role', 'status');
      expect(screen.queryByRole('img', { name: '1 imagem anexada' })).toBeNull();
      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(screen.queryByText('Só dá para anexar imagem PNG, JPEG, GIF ou WebP.')).toBeNull();
      expect(screen.getByRole('img', { name: '1 imagem anexada' })).toBeInTheDocument();
    } finally {
      closeTheCircle();
    }
  });
});
