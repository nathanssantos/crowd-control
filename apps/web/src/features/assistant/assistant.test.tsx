import { emptyAssistantView, emptyWorkspace } from '@crowd-control/core';
import {
  type AssistantCaption,
  type AssistantSettings,
  type AssistantStatus,
  type AssistantView,
  DEFAULT_ASSISTANT_SETTINGS,
  type PersonaView,
  type ProposalItem,
  ROOT_ASSISTANT_ID,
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
  assistantChange?: AssistantView['assistantChange'];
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
      assistantChange: scene.assistantChange ?? null,
    },
  });
  const assistantTalk = vi.fn<ApiClient['assistantTalk']>().mockResolvedValue(undefined);
  const assistantMute = vi.fn<ApiClient['assistantMute']>().mockResolvedValue(IDLE);
  const assistantStop = vi.fn<ApiClient['assistantStop']>().mockResolvedValue(undefined);
  const updateSettings = vi
    .fn<ApiClient['updateSettings']>()
    .mockResolvedValue({ alertsEnabled: true });
  const levels: LevelsStreamHandlers[] = [];
  const openAssistantLevels = vi.fn((handlers: LevelsStreamHandlers) => {
    levels.push(handlers);
    return { close: vi.fn() };
  });
  const rendered = renderWithPanel(<AssistantPage />, {
    store,
    client: fakeClient({
      assistantTalk,
      assistantMute,
      assistantStop,
      updateSettings,
      openAssistantLevels,
      ...scene.client,
    }),
  });
  return {
    assistantTalk,
    assistantMute,
    assistantStop,
    updateSettings,
    openAssistantLevels,
    levels,
    store,
    unmount: rendered.unmount,
    user: userEvent.setup(),
  };
}

const talkButton = () => screen.getByRole('button', { name: 'Falar' });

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

  it('holding the talk button presses and releases, in that order', async () => {
    const { assistantTalk } = renderFace();
    fireEvent.pointerDown(talkButton(), { button: 0, pointerId: 1 });
    fireEvent.pointerUp(talkButton(), { pointerId: 1 });
    await vi.waitFor(() => {
      expect(assistantTalk.mock.calls).toEqual([['press'], ['release']]);
    });
  });

  it('a button other than the main one does not talk, and a release without a press is ignored', async () => {
    const { assistantTalk } = renderFace();
    fireEvent.pointerDown(talkButton(), { button: 2, pointerId: 1 });
    fireEvent.pointerUp(talkButton(), { pointerId: 1 });
    await act(async () => {
      await Promise.resolve();
    });
    expect(assistantTalk).not.toHaveBeenCalled();
  });

  it('the keyboard taps the talk button; the click that follows a pointer does not tap again', async () => {
    const { assistantTalk, user } = renderFace();
    talkButton().focus();
    await user.keyboard('{Enter}');
    await user.click(talkButton());
    await vi.waitFor(() => {
      expect(assistantTalk.mock.calls).toEqual([['tap'], ['press'], ['release']]);
    });
  });

  it('the talk button is pressed while it listens to a push', () => {
    renderFace({ status: { state: 'listening', talk: 'tap' } });
    expect(talkButton()).toHaveAttribute('aria-pressed', 'true');
  });

  it('muted: talking is blocked and the face says how to lift it', async () => {
    const { assistantMute, user } = renderFace({ status: { state: 'muted', muted: true } });
    expect(talkButton()).toBeDisabled();
    expect(screen.getByText('No mudo. Tire do mudo para falar.')).toBeInTheDocument();
    const mute = screen.getByRole('button', { name: 'Mudo' });
    expect(mute).toHaveAttribute('aria-pressed', 'true');
    await user.click(mute);
    expect(assistantMute).toHaveBeenCalledWith(false);
  });

  it('mute is a button that turns the mute on', async () => {
    const { assistantMute, user } = renderFace();
    await user.click(screen.getByRole('button', { name: 'Mudo' }));
    expect(assistantMute).toHaveBeenCalledWith(true);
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

  it('the toggle of the call by voice saves the change in the settings', async () => {
    const { updateSettings, user } = renderFace();
    const toggle = screen.getByRole('button', { name: 'Chamada por voz' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { wakeByVoice: true } });
  });

  it('the toggle of the call by voice says the first phrase with the name in its tooltip', async () => {
    renderFace();
    screen.getByRole('button', { name: 'Chamada por voz' }).focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Ele ouve "ei Case" sem você apertar nada.',
    );
  });

  it('every control of the face is a small icon with no label written on it', () => {
    renderFace();
    for (const name of ['Falar', 'Mudo', 'Calar', 'Volume e voz', 'Chamada por voz']) {
      const control = screen.getByRole('button', { name });
      expect(control).toHaveTextContent('');
    }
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

describe('the caption', () => {
  it('with nothing said yet, it says how to start', () => {
    renderFace();
    expect(
      within(screen.getByRole('region', { name: 'Legenda' })).getByText(
        'Nada ainda. Aperte Falar e diga alguma coisa.',
      ),
    ).toBeInTheDocument();
  });

  it('shows what it heard and what it said, with who said each', () => {
    renderFace({
      captions: [
        caption({ id: 'a', text: 'oi' }),
        caption({ id: 'b', role: 'assistant', text: 'Ouvi: oi.', voiced: 9 }),
      ],
    });
    const items = within(screen.getByRole('region', { name: 'Legenda' })).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['Vocêoi', `${NAME}Ouvi: oi.`]);
  });

  it('when the voice was cut, the rest stays on the screen with a note', () => {
    renderFace({
      captions: [
        caption({ id: 'b', role: 'assistant', text: 'Primeira. Segunda.', voiced: 9, cut: true }),
      ],
    });
    const region = screen.getByRole('region', { name: 'Legenda' });
    expect(within(region).getByText('Segunda.')).toHaveClass('text-ink-muted');
    expect(
      within(region).getByText('Parou de falar aqui. O resto ficou só na tela.'),
    ).toBeInTheDocument();
  });

  it('a failed answer and a canceled one say so', () => {
    renderFace({
      captions: [
        caption({ id: 'f', role: 'assistant', outcome: 'failed' }),
        caption({ id: 'x', role: 'assistant', text: 'Era', outcome: 'canceled', cut: true }),
      ],
    });
    expect(screen.getByText('Não consegui responder.')).toBeInTheDocument();
    expect(screen.getByText('Cancelado.')).toBeInTheDocument();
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

describe('the mode of the assistant', () => {
  it('starts in the automatic mode when the person never chose one', () => {
    renderFace();
    expect(screen.getByRole('button', { name: 'Modo automático' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('the mode button names the mode, switches it through the settings and the change is heard', async () => {
    const { updateSettings, user, store } = renderFace({ settings: { autonomy: 'manual' } });
    const button = screen.getByRole('button', { name: 'Modo manual' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await user.click(button);
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { autonomy: 'auto' } });
    act(() => {
      store.getState().seedWorkspace({
        ...store.getState().workspace,
        settings: {
          ...store.getState().workspace.settings,
          assistant: { ...DEFAULT_ASSISTANT_SETTINGS, name: NAME, autonomy: 'auto' },
        },
      });
    });
    expect(screen.getByRole('button', { name: 'Modo automático' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('Modo automático ligado.')).toBeInTheDocument();
  });

  it('each control has its own drawing, and the ear and the speaker change shape with their state', () => {
    renderFace({ status: { muted: true }, settings: { voiceOn: false } });
    const drawings = [
      'Falar',
      'Mudo',
      'Calar',
      'Volume e voz',
      'Chamada por voz',
      'Modo automático',
    ].map((name) => screen.getByRole('button', { name }).querySelector('svg')?.innerHTML ?? '');
    expect(new Set(drawings).size).toBe(drawings.length);
  });
});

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

  it('the preview speaks a short sentence in the current voice, in its language', async () => {
    const assistantPreviewVoice = vi
      .fn<ApiClient['assistantPreviewVoice']>()
      .mockResolvedValue(undefined);
    const { user } = renderFace({
      settings: { voice: 'af_heart' },
      client: { assistantVoices: () => Promise.resolve(VOICES), assistantPreviewVoice },
    });
    await user.click(await screen.findByRole('button', { name: 'Ouvir a voz Heart' }));
    expect(assistantPreviewVoice).toHaveBeenCalledWith(
      'af_heart',
      `Hello, I'm ${NAME}. This is how I sound.`,
    );
  });
});

describe('a request that was not sent', () => {
  it('stays in the captions struck through, saying it was not sent', () => {
    renderFace({
      captions: [caption({ id: 'p', text: 'apaga a branch', outcome: 'canceled' })],
    });
    const line = screen.getByText('apaga a branch');
    expect(line).toHaveClass('line-through');
    expect(screen.getByText('Não enviado')).toBeInTheDocument();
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
    expect(assistantPendingRequest).toHaveBeenLastCalledWith('send');
    await user.keyboard('{Escape}');
    expect(assistantPendingRequest).toHaveBeenLastCalledWith('cancel');
    await user.click(within(pending).getByRole('button', { name: 'Cancelar o pedido' }));
    await waitFor(() => {
      expect(assistantPendingRequest).toHaveBeenCalledTimes(3);
    });
  });

  it('typing in the text box does not send the pending request', async () => {
    const assistantPendingRequest = vi
      .fn<ApiClient['assistantPendingRequest']>()
      .mockResolvedValue(undefined);
    const assistantWrite = vi.fn<ApiClient['assistantWrite']>().mockResolvedValue(undefined);
    const { user } = renderFace({
      status: { projectConversation: attached, pendingRequest },
      client: { assistantPendingRequest, assistantWrite },
    });
    await user.type(screen.getByRole('textbox', { name: `Escrever para ${NAME}` }), 'oi{Enter}');
    expect(assistantPendingRequest).not.toHaveBeenCalled();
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

  it('in the circle, the text fits two lines and the whole of it is in the accessible text, with send and cancel', () => {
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
      expect(screen.getByRole('button', { name: 'Mandar agora' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Falar' })).toBeNull();
    } finally {
      window.history.replaceState(null, '', '/');
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
      window.dispatchEvent(new Event('resize'));
    }
  });
});

describe('choosing the conversation of the voice', () => {
  const listed = {
    folder: '/projects',
    chosen: null,
    current: 'claude-2',
    conversations: [
      { sessionId: 'claude-2', startedAt: '2026-11-28T14:30:00.000Z' },
      { sessionId: 'claude-1', startedAt: '2026-11-27T09:05:00.000Z' },
    ],
  };

  it('shows the conversation in use, lists the past ones and a new one, and a choice is sent', async () => {
    const assistantChooseConversation = vi
      .fn<ApiClient['assistantChooseConversation']>()
      .mockResolvedValue({ ...listed, chosen: { sessionId: null }, current: null });
    const { user } = renderFace({
      client: {
        assistantConversations: () => Promise.resolve(listed),
        assistantChooseConversation,
      },
    });
    const choice = await screen.findByRole('combobox', { name: 'Conversa' });
    expect(choice).toHaveTextContent(/^Conversa de 28\/11/);
    await user.click(choice);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toHaveLength(3);
    await user.click(screen.getByRole('option', { name: 'Conversa nova' }));
    expect(assistantChooseConversation).toHaveBeenCalledWith(null);
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Conversa' })).toHaveTextContent('Conversa nova');
    });
  });

  const withProject = {
    ...listed,
    folder: '/home/assistant',
    project: {
      folder: '/projects/shop',
      attached: null,
      sessions: [
        {
          sessionId: 'p-1',
          title: 'Ajustar o checkout',
          lastActivityAt: '2026-11-29T10:00:00.000Z',
          place: 'vscode' as const,
        },
        {
          sessionId: 'p-2',
          title: 'Revisar o PR 12',
          lastActivityAt: '2026-11-29T09:00:00.000Z',
          place: 'elsewhere' as const,
        },
        {
          sessionId: 'p-3',
          title: null,
          lastActivityAt: '2026-11-28T18:00:00.000Z',
          place: 'history' as const,
        },
      ],
    },
  };

  it('lists the project sessions by where they are, and a choice attaches the voice to one', async () => {
    const attached = {
      folder: '/projects/shop',
      sessionId: 'p-1',
      terminalId: 't-9',
      origin: 'running' as const,
      title: 'Ajustar o checkout',
      canType: true,
    };
    const assistantChooseProjectConversation = vi
      .fn<ApiClient['assistantChooseProjectConversation']>()
      .mockResolvedValue({
        ...withProject,
        project: { ...withProject.project, attached },
        opened: null,
      });
    const { user } = renderFace({
      client: {
        assistantConversations: () => Promise.resolve(withProject),
        assistantChooseProjectConversation,
      },
    });
    await user.click(await screen.findByRole('combobox', { name: 'Conversa' }));
    expect(
      within(screen.getByRole('group', { name: 'Projeto shop: abertas no VS Code' }))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Conversa nova no projeto', 'shop · Ajustar o checkout']);
    expect(
      screen.getByRole('group', { name: 'Projeto shop: abertas fora do VS Code' }),
    ).toHaveTextContent('Revisar o PR 12');
    expect(screen.getByRole('group', { name: 'Projeto shop: histórico' })).toHaveTextContent(
      /Conversa de 28\/11/,
    );
    await user.click(screen.getByRole('option', { name: 'shop · Ajustar o checkout' }));
    expect(assistantChooseProjectConversation).toHaveBeenCalledWith('p-1');
  });

  it('on a project conversation, the state says where the voice is, and one open elsewhere says it cannot be typed into from here', async () => {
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
      client: { assistantConversations: () => Promise.resolve(withProject) },
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'na conversa Revisar o PR 12 do projeto shop',
    );
    expect(await screen.findByRole('combobox', { name: 'Conversa' })).toHaveTextContent(
      'shop · Revisar o PR 12',
    );
    expect(screen.getByText(/daqui não dá para digitar nela/)).toBeInTheDocument();
  });

  it('a session open elsewhere offers to reopen it here, and a refusal shows the service sentence as it comes', async () => {
    const assistantReopenProjectConversation = vi
      .fn<ApiClient['assistantReopenProjectConversation']>()
      .mockRejectedValue(
        new ApiError({
          status: 409,
          code: 'busy',
          message: 'A outra janela ainda está com a conversa aberta.',
        }),
      );
    const { user } = renderFace({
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
      client: {
        assistantConversations: () => Promise.resolve(withProject),
        assistantReopenProjectConversation,
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Reabrir aqui' }));
    expect(assistantReopenProjectConversation).toHaveBeenCalledWith('p-2');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A outra janela ainda está com a conversa aberta.',
    );
  });

  it('without the list from the service, there is no conversation control', () => {
    renderFace();
    expect(screen.queryByRole('combobox', { name: 'Conversa' })).toBeNull();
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

describe('the model and the effort in the circle', () => {
  function inCircle() {
    window.history.replaceState(null, '', '/assistant?surface=widget');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 168 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 168 });
  }

  afterEach(() => {
    window.history.replaceState(null, '', '/');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
  });

  it('each is a button that names the value and moves to the next one on a click', async () => {
    inCircle();
    const { updateSettings, user } = renderFace({ settings: { model: 'sonnet', effort: null } });
    await user.click(screen.getByRole('button', { name: 'Modelo: Sonnet' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { model: 'haiku' } });
    await user.click(screen.getByRole('button', { name: 'Esforço: Padrão do modelo' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { effort: 'low' } });
  });
});

describe('the change of the assistant of the window', () => {
  const FROM = { id: 'root', name: 'Mestre', folder: '/dev' };
  const TO = { id: 'p1', name: 'Oficina', folder: '/dev/oficina' };

  it('the face says who it talks to now and who it was, until the next conversation', () => {
    renderFace({ assistantChange: { from: FROM, to: TO, windowId: null, at: AT } });
    expect(
      screen.getByText(
        'Você passa a conversar com Oficina, de /dev/oficina. Antes era Mestre, de /dev.',
      ),
    ).toBeInTheDocument();
  });

  it('a caption after the change hides it', () => {
    renderFace({
      assistantChange: { from: FROM, to: TO, windowId: null, at: AT },
      captions: [caption({ id: 'later', at: '2026-11-28T12:00:05.000Z', text: 'oi' })],
    });
    expect(screen.queryByText(/Você passa a conversar com/)).toBeNull();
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
  it('unavailable says what is missing', () => {
    renderFace({ status: { state: 'unavailable', reason: 'no_voice_pipeline' } });
    expect(screen.getByText('A voz ainda não está instalada nesta máquina.')).toBeInTheDocument();
    expect(talkButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Mudo' })).toBeDisabled();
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
    expect(screen.getByRole('button', { name: 'Voz' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('the keyboard moves the volume, and the change is saved when it stops', async () => {
    const { updateSettings, user } = renderFace({ settings: { speechVolume: 0.5 } });
    await user.click(screen.getByRole('button', { name: 'Volume e voz' }));
    screen.getByRole('slider', { name: 'Volume da voz' }).focus();
    await user.keyboard('{ArrowLeft}');
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { speechVolume: 0.49 } });
  });

  it('the voice toggle turns the voice off', async () => {
    const { updateSettings, user } = renderFace();
    await user.click(screen.getByRole('button', { name: 'Volume e voz' }));
    await user.click(screen.getByRole('button', { name: 'Voz' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voiceOn: false } });
  });

  it.each([[{ voiceOn: false }], [{ speechVolume: 0 }]])(
    'with %j the face says the answer comes only as text',
    (settings) => {
      renderFace({ settings });
      expect(screen.getByText('Sem voz: a resposta vem só em texto.')).toBeInTheDocument();
    },
  );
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

  it('in a browser, outside VS Code, the messages and the button over the line stay', () => {
    renderFace({ captions: said });
    expect(document.documentElement.dataset.surface).toBe('panel');
    expect(screen.getByRole('region', { name: 'Legenda' })).toHaveTextContent('Abri o relatório.');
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

  it('also open in Claude Code, the face says so, talking still works, and it offers the terminal', async () => {
    const { postMessage } = embedPage();
    const { user } = renderFace({ status: { state: 'idle', handedOverTo: 't1' } });
    expect(
      screen.getByText(
        'Também aberta no Claude Code. O que você fala ou digita aparece nos dois lugares.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Fechar o terminal não perde nada: a conversa continua aqui.'),
    ).toBeInTheDocument();
    expect(talkButton()).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Abrir no Claude Code' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Mostrar o terminal' }));
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'crowd-control:show-terminal', terminalId: 't1' },
      PANEL_ORIGIN,
    );
  });

  it('handed over in a browser, there is no terminal to show', () => {
    renderFace({ status: { state: 'idle', handedOverTo: 't1' } });
    expect(screen.queryByRole('button', { name: 'Mostrar o terminal' })).toBeNull();
  });
});

describe('writing in the face', () => {
  it('Enter sends the trimmed request and clears the field; an empty field sends nothing', async () => {
    const assistantWrite = vi.fn<ApiClient['assistantWrite']>().mockResolvedValue(undefined);
    const { user } = renderFace({ client: { assistantWrite } });
    const field = screen.getByRole('textbox', { name: `Escrever para ${NAME}` });
    await user.type(field, '{Enter}');
    expect(assistantWrite).not.toHaveBeenCalled();
    await user.type(field, '  abre o relatório  {Enter}');
    expect(assistantWrite).toHaveBeenCalledWith('abre o relatório');
    await waitFor(() => {
      expect(field).toHaveValue('');
    });
  });

  it('Escape clears what was written without sending it', async () => {
    const assistantWrite = vi.fn<ApiClient['assistantWrite']>().mockResolvedValue(undefined);
    const { user } = renderFace({ client: { assistantWrite } });
    const field = screen.getByRole('textbox', { name: `Escrever para ${NAME}` });
    await user.type(field, 'rascunho{Escape}');
    expect(field).toHaveValue('');
    expect(assistantWrite).not.toHaveBeenCalled();
  });

  it('a request that fails stays in the field', async () => {
    const assistantWrite = vi
      .fn<ApiClient['assistantWrite']>()
      .mockRejectedValue(new Error('offline'));
    const { user } = renderFace({ client: { assistantWrite } });
    const field = screen.getByRole('textbox', { name: `Escrever para ${NAME}` });
    await user.type(field, 'abre o relatório{Enter}');
    await waitFor(() => {
      expect(assistantWrite).toHaveBeenCalled();
    });
    expect(field).toHaveValue('abre o relatório');
  });
});

describe('the native window of the helper', () => {
  function resizeTo(width: number, height: number) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
    window.dispatchEvent(new Event('resize'));
  }

  beforeEach(() => {
    window.history.replaceState(null, '', '/assistant?surface=widget');
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
    resizeTo(1024, 768);
  });

  it('small, it is compact: the same line, the state, talk and mute, and the caption waits for the large window', () => {
    resizeTo(360, 140);
    renderFace({ captions: [caption({ id: 'a', text: 'oi' })], items: [item()] });
    expect(document.documentElement.dataset.surface).toBe('widget-compact');
    expect(talkButton()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mudo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Volume e voz' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Esperando a sua autorização' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Legenda' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: `Escrever para ${NAME}` })).toBeNull();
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

  it('in the circle, with the conversation also open in Claude Code, the open button is off', () => {
    resizeTo(240, 240);
    renderFace({ status: { handedOverTo: 'terminal-x' } });
    expect(screen.getByRole('button', { name: 'Abrir no Claude Code' })).toBeDisabled();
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
    expect(screen.getByRole('region', { name: 'Legenda' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Esperando a sua autorização' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volume e voz' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: `Escrever para ${NAME}` })).toBeInTheDocument();
  });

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
