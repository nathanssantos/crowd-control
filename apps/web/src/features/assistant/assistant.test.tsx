import { emptyAssistantView, emptyWorkspace } from '@crowd-control/core';
import {
  type AssistantCaption,
  type AssistantStatus,
  DEFAULT_ASSISTANT_SETTINGS,
  type PersonaView,
  STARTING_ASSISTANT_STATUS,
} from '@crowd-control/protocol';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient, LevelsStreamHandlers } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { AssistantPage } from './AssistantPage.tsx';

const NAME = 'Case';
const AT = '2026-11-28T12:00:00.000Z';
const IDLE: AssistantStatus = { ...STARTING_ASSISTANT_STATUS, state: 'idle', reason: null };

function caption(overrides: Partial<AssistantCaption>): AssistantCaption {
  return {
    id: 'c',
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
      },
    },
    assistant: {
      ...emptyAssistantView(),
      status: { ...IDLE, ...scene.status },
      captions: scene.captions ?? [],
      persona: scene.persona ?? null,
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

  it('the switches change the call by voice and the silent mode in the settings', async () => {
    const { updateSettings, user } = renderFace();
    await user.click(screen.getByRole('switch', { name: 'Chamada por voz' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { wakeByVoice: true } });
    await vi.waitFor(() => {
      expect(screen.getByRole('switch', { name: 'Modo silencioso' })).toBeEnabled();
    });
    await user.click(screen.getByRole('switch', { name: 'Modo silencioso' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { speech: 'silent' } });
  });

  it('the switch of the call by voice shows the first phrase with the name', () => {
    renderFace();
    expect(screen.getByText('Ele ouve "ei Case" sem você apertar nada.')).toBeInTheDocument();
  });

  it('a request the service refuses shows a notice', async () => {
    const { user } = renderFace({
      client: {
        assistantStop: () => Promise.reject(new ApiError(409, 'refused', 'no')),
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

describe('the notices of the face', () => {
  it('unavailable says what is missing', () => {
    renderFace({ status: { state: 'unavailable', reason: 'no_voice_pipeline' } });
    expect(screen.getByText('A voz ainda não está instalada nesta máquina.')).toBeInTheDocument();
    expect(talkButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Mudo' })).toBeDisabled();
  });

  it('a broken persona header says the line and that the last valid one holds', () => {
    renderFace({
      persona: {
        path: '/data/assistant/persona.md',
        honesty: 90,
        humor: 75,
        loadedAt: AT,
        problem: { line: 3, problem: 'not_a_number', setting: 'humor' },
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
