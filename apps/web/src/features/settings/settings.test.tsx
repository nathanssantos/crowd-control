import { emptyAssistantView, emptyWorkspace } from '@crowd-control/core';
import { DEFAULT_ASSISTANT_SETTINGS, type WorkspaceSettings } from '@crowd-control/protocol';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { sizesOfControls } from '../../testing/controlSizes.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, projectRegistered, VOICES } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { SettingsPage } from './SettingsPage.tsx';

const defaults = emptyWorkspace().settings;
const THRESHOLD = 'Trocar quando a sessão de 5 h passar de';

function storeWith(settings: Partial<WorkspaceSettings>) {
  const store = createPanelStore();
  store.getState().seedWorkspace({ ...emptyWorkspace(), settings: { ...defaults, ...settings } });
  return store;
}

function renderSettings(settings: Partial<WorkspaceSettings> = {}, overrides = {}) {
  const updateSettings = vi
    .fn<ApiClient['updateSettings']>()
    .mockImplementation(({ assistant: _assistant, ...body }) =>
      Promise.resolve({ settings: { ...defaults, ...body }, lastEventId: 0 }),
    );
  const testAlert = vi.fn<ApiClient['testAlert']>().mockResolvedValue(undefined);
  const changeAssistantIdentity = vi
    .fn<ApiClient['changeAssistantIdentity']>()
    .mockResolvedValue(undefined);
  const store = storeWith(settings);
  renderWithPanel(<SettingsPage />, {
    store,
    client: fakeClient({ updateSettings, testAlert, changeAssistantIdentity, ...overrides }),
  });
  return { updateSettings, testAlert, changeAssistantIdentity, store, user: userEvent.setup() };
}

async function choose(user: ReturnType<typeof userEvent.setup>, select: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: select }));
  await user.click(screen.getByRole('option', { name: option }));
}

describe('settings screen', () => {
  it('is a page titled Configurações, with alerts, sources and account switching', () => {
    renderSettings();
    expect(screen.getByRole('heading', { level: 1, name: 'Configurações' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Avisos' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Conferir as fontes sozinho' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Troca de conta' })).toBeInTheDocument();
    expect(document.title).toBe('Configurações · Crowd Control');
  });

  it('turns a feature off and on again, one feature at a time, and shows the saved state', async () => {
    const { updateSettings, user } = renderSettings({ features: { loops: false } });
    const features = screen.getByRole('region', { name: 'Funções' });
    const loops = within(features).getByRole('switch', { name: /Loops/ });
    const assistant = within(features).getByRole('switch', { name: /Assistente/ });
    expect(loops).not.toBeChecked();
    expect(assistant).toBeChecked();
    await user.click(assistant);
    expect(updateSettings).toHaveBeenLastCalledWith({ features: { assistant: false } });
    await user.click(loops);
    await waitFor(() => {
      expect(updateSettings).toHaveBeenLastCalledWith({ features: { loops: true } });
    });
  });

  it('every select and button of the settings is small, the assistant section included', () => {
    renderSettings();
    const assistant = screen.getByRole('region', { name: 'Assistente' });
    const controls = [...screen.getAllByRole('combobox'), ...screen.getAllByRole('button')];
    expect(controls.some((control) => assistant.contains(control))).toBe(true);
    expect(controls.some((control) => !assistant.contains(control))).toBe(true);
    expect(sizesOfControls(controls)).toEqual(['sm']);
  });

  it('turning the alerts off saves only that', async () => {
    const { updateSettings, user } = renderSettings({ alertsEnabled: true });
    await user.click(screen.getByRole('checkbox', { name: 'Avisar quando um agente espera você' }));
    expect(updateSettings).toHaveBeenCalledWith({ alertsEnabled: false });
  });

  it('two clicks on the alerts before the screen updates save once', async () => {
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockReturnValue(new Promise(() => undefined));
    renderSettings({ alertsEnabled: true }, { updateSettings });
    const alerts = screen.getByRole('checkbox', { name: 'Avisar quando um agente espera você' });
    fireEvent.click(alerts);
    fireEvent.click(alerts);
    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledTimes(1);
    });
  });

  it('a feature and the alerts show the choice at once and keep it until the service echoes it', async () => {
    const answers: ((lastEventId: number) => void)[] = [];
    const updateSettings = vi.fn<ApiClient['updateSettings']>(
      () =>
        new Promise((resolve) => {
          answers.push((lastEventId) => {
            resolve({ settings: defaults, lastEventId });
          });
        }),
    );
    const { store, user } = renderSettings(
      { alertsEnabled: true, features: { loops: false } },
      { updateSettings },
    );
    const loops = within(screen.getByRole('region', { name: 'Funções' })).getByRole('switch', {
      name: /Loops/,
    });
    const alerts = screen.getByRole('checkbox', { name: 'Avisar quando um agente espera você' });
    await user.click(loops);
    expect(loops).toBeChecked();
    act(() => answers.shift()?.(1));
    await waitFor(() => {
      expect(alerts).toBeEnabled();
    });
    await user.click(alerts);
    act(() => answers.shift()?.(2));
    await waitFor(() => {
      expect(alerts).toBeEnabled();
    });
    expect(loops).toBeChecked();
    expect(alerts).not.toBeChecked();
    const echoed = { ...defaults, alertsEnabled: false, features: { loops: true } };
    act(() => {
      for (const event of envelopes([
        { type: 'workspace.settings_changed', payload: { settings: echoed } },
        { type: 'workspace.settings_changed', payload: { settings: echoed } },
      ])) {
        store.getState().applyEvent(event);
      }
    });
    expect(loops).toBeChecked();
    expect(alerts).not.toBeChecked();
  });

  it('the test button asks the service for one alert and says it went', async () => {
    const { testAlert, user } = renderSettings();
    await user.click(screen.getByRole('button', { name: 'Testar aviso' }));
    expect(testAlert).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Aviso enviado.')).toBeInTheDocument();
  });

  it('a test alert that fails says so', async () => {
    const testAlert = vi
      .fn<ApiClient['testAlert']>()
      .mockRejectedValue(
        new ApiError({ status: 500, code: 'internal', message: 'no sound device' }),
      );
    const { user } = renderSettings({}, { testAlert });
    await user.click(screen.getByRole('button', { name: 'Testar aviso' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O aviso de teste não saiu.');
  });

  it('the watch of the sources saves the minutes chosen, and never is zero', async () => {
    const { updateSettings, user } = renderSettings();
    await choose(user, 'Conferir as fontes sozinho', 'a cada hora');
    expect(updateSettings).toHaveBeenLastCalledWith({ sourceWatchMinutes: 60 });
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Conferir as fontes sozinho' })).toBeEnabled();
    });
    await choose(user, 'Conferir as fontes sozinho', 'nunca');
    expect(updateSettings).toHaveBeenLastCalledWith({ sourceWatchMinutes: 0 });
  });

  it('the switch of accounts is on by default at 90%, and both controls save the pair', async () => {
    const { updateSettings, user } = renderSettings();
    expect(screen.getByRole('switch', { name: 'Trocar de conta sozinho' })).toBeChecked();
    const threshold = screen.getByRole('combobox', { name: THRESHOLD });
    expect(threshold).toHaveTextContent('90%');
    await user.click(threshold);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '75%',
      '80%',
      '85%',
      '90%',
      '95%',
    ]);
    await user.click(screen.getByRole('option', { name: '80%' }));
    expect(updateSettings).toHaveBeenCalledWith({
      accountSwitching: { automatic: true, sessionThreshold: 0.8 },
    });
  });

  it('the switch turned off saves that, and the threshold cannot be chosen', async () => {
    const { updateSettings, store, user } = renderSettings();
    await user.click(screen.getByRole('switch', { name: 'Trocar de conta sozinho' }));
    expect(updateSettings).toHaveBeenCalledWith({
      accountSwitching: { automatic: false, sessionThreshold: 0.9 },
    });
    const [changed] = envelopes(
      [
        {
          type: 'workspace.settings_changed',
          payload: {
            settings: {
              ...defaults,
              accountSwitching: { automatic: false, sessionThreshold: 0.9 },
            },
          },
        },
      ],
      90,
    );
    act(() => {
      store.getState().applyEvent(changed!);
    });
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: THRESHOLD })).toBeDisabled();
    });
  });

  it('a save that fails says why', async () => {
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockRejectedValue(
        new ApiError({ status: 500, code: 'internal', message: 'The settings file is read-only.' }),
      );
    const { user } = renderSettings({}, { updateSettings });
    await user.click(screen.getByRole('switch', { name: 'Trocar de conta sozinho' }));
    expect(await screen.findByText('Não deu para gravar a configuração.')).toBeInTheDocument();
    expect(screen.getByText('The settings file is read-only.')).toBeInTheDocument();
  });
});

describe('the assistant in the settings', () => {
  const assistant = { ...DEFAULT_ASSISTANT_SETTINGS, name: 'Case' };
  const region = () => screen.getByRole('region', { name: 'Assistente' });
  const saved = (updateSettings: ReturnType<typeof renderSettings>['updateSettings']) =>
    updateSettings.mock.lastCall?.[0];
  const written = (identity: ReturnType<typeof renderSettings>['changeAssistantIdentity']) =>
    identity.mock.lastCall?.[0];

  async function settle() {
    await waitFor(() => {
      expect(within(region()).getByRole('textbox', { name: 'Nome' })).toBeEnabled();
    });
  }

  it('the name saves when the field is left, and an empty name is not saved', async () => {
    const { updateSettings, user } = renderSettings({ assistant });
    const name = within(region()).getByRole('textbox', { name: 'Nome' });
    await user.clear(name);
    await user.type(name, 'Plex');
    await user.tab();
    expect(saved(updateSettings)).toEqual({ assistant: { name: 'Plex' } });
    await settle();
    await user.clear(name);
    await user.keyboard('{Enter}');
    expect(updateSettings).toHaveBeenCalledTimes(1);
  });

  it('a field left unchanged saves nothing', async () => {
    const { changeAssistantIdentity, updateSettings, user } = renderSettings({ assistant });
    await user.click(within(region()).getByRole('textbox', { name: 'Nome' }));
    await user.tab();
    expect(updateSettings).not.toHaveBeenCalled();
    expect(changeAssistantIdentity).not.toHaveBeenCalled();
  });

  it('a wake phrase too short warns, and the warning never blocks the change', async () => {
    const { updateSettings, user } = renderSettings({
      assistant: { ...assistant, wakePhrases: ['ei {nome}', '{nome}'] },
    });
    expect(within(region()).getByText(/"Case" é curta demais/)).toBeInTheDocument();
    expect(within(region()).queryByText(/"ei Case" é curta demais/)).toBeNull();
    const second = within(region()).getByRole('textbox', { name: 'Forma de chamar 2' });
    await user.clear(second);
    await user.type(second, 'ô{Enter}');
    expect(saved(updateSettings)).toEqual({ assistant: { wakePhrases: ['ei {nome}', 'ô'] } });
  });

  it('a phrase is added and removed, and the last one cannot go', async () => {
    const { updateSettings, user } = renderSettings({
      assistant: { ...assistant, wakePhrases: ['ei {nome}'] },
    });
    expect(within(region()).getByRole('button', { name: 'Tirar "ei {nome}"' })).toBeDisabled();
    await user.click(within(region()).getByRole('button', { name: 'Adicionar forma de chamar' }));
    expect(saved(updateSettings)).toEqual({
      assistant: { wakePhrases: ['ei {nome}', 'ei {nome}'] },
    });
  });

  it('removing a phrase keeps the others', async () => {
    const { updateSettings, user } = renderSettings({ assistant });
    await user.click(within(region()).getByRole('button', { name: 'Tirar "ô {nome}"' }));
    expect(saved(updateSettings)).toEqual({
      assistant: { wakePhrases: ['ei {nome}', 'oi {nome}'] },
    });
  });

  it('emptying the only phrase saves nothing', async () => {
    const { updateSettings, user } = renderSettings({
      assistant: { ...assistant, wakePhrases: ['ei {nome}'] },
    });
    await user.clear(within(region()).getByRole('textbox', { name: 'Forma de chamar 1' }));
    await user.tab();
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('a name the assistant file declares is written to the file, not to the stored setting', async () => {
    const { changeAssistantIdentity, updateSettings, store, user } = renderSettings({ assistant });
    act(() => {
      store.getState().seedWorkspace({
        ...store.getState().workspace,
        assistant: {
          ...emptyAssistantView(),
          persona: {
            path: '/dev/.claude/assistant.md',
            honesty: 90,
            humor: 75,
            loadedAt: '2026-11-28T12:00:00.000Z',
            problem: null,
            identity: { name: 'Mestre' },
          },
        },
      });
    });
    const name = within(region()).getByRole('textbox', { name: 'Nome' });
    await user.clear(name);
    await user.type(name, 'Plex{Enter}');
    expect(written(changeAssistantIdentity)).toEqual({ name: 'Plex' });
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('the stop words are a list separated by commas', async () => {
    const { updateSettings, user } = renderSettings({ assistant });
    const field = within(region()).getByRole('textbox', { name: 'Palavras que fazem ele calar' });
    expect(field).toHaveValue('para, chega, quieto, silêncio');
    await user.clear(field);
    await user.type(field, 'para, , basta{Enter}');
    expect(saved(updateSettings)).toEqual({ assistant: { stopPhrases: ['para', 'basta'] } });
  });

  it('the voice, the model, the speech and wake listening save one at a time', async () => {
    const { updateSettings, user } = renderSettings(
      { assistant },
      { assistantVoices: () => Promise.resolve(VOICES) },
    );
    await user.click(within(region()).getByRole('switch', { name: 'Escutar o "Ei Case"' }));
    expect(saved(updateSettings)).toEqual({ assistant: { wakeByVoice: true } });
    await settle();
    await user.click(within(region()).getByRole('switch', { name: 'Voz' }));
    expect(saved(updateSettings)).toEqual({ assistant: { voiceOn: false } });
    await settle();
    await choose(user, 'Modelo', 'Haiku');
    expect(saved(updateSettings)).toEqual({ assistant: { model: 'haiku' } });
    await settle();
    await user.click(await within(region()).findByRole('radio', { name: /^Heart/ }));
    expect(saved(updateSettings)).toEqual({ assistant: { voice: 'af_heart' } });
  });

  it('a model or a voice the list does not have is still shown as chosen', async () => {
    renderSettings(
      { assistant: { ...assistant, model: 'outro', voice: 'pf_dora', voiceOn: false } },
      { assistantVoices: () => Promise.resolve(VOICES) },
    );
    expect(within(region()).getByRole('combobox', { name: 'Modelo' })).toHaveTextContent('outro');
    expect(await within(region()).findByRole('radio', { name: 'pf_dora' })).toBeChecked();
    expect(within(region()).getByRole('switch', { name: 'Voz' })).not.toBeChecked();
  });

  it('an empty persona path goes back to the default file', async () => {
    const { updateSettings, user } = renderSettings({
      assistant: { ...assistant, personaPath: 'outra.md' },
    });
    await user.clear(within(region()).getByRole('textbox', { name: 'Arquivo da personalidade' }));
    await user.tab();
    expect(saved(updateSettings)).toEqual({ assistant: { personaPath: null } });
  });

  it('a persona path is saved as written', async () => {
    const { updateSettings, user } = renderSettings({ assistant });
    await user.type(
      within(region()).getByRole('textbox', { name: 'Arquivo da personalidade' }),
      ' ~/persona.md {Enter}',
    );
    expect(saved(updateSettings)).toEqual({ assistant: { personaPath: '~/persona.md' } });
  });

  it('the hours of listening: off, the times and days wait; on, they save', async () => {
    const { updateSettings, user } = renderSettings({ assistant });
    expect(within(region()).getByRole('combobox', { name: 'Das' })).toBeDisabled();
    expect(within(region()).getByRole('checkbox', { name: 'seg' })).toBeDisabled();
    await user.click(within(region()).getByRole('switch', { name: 'Ouvir só num horário' }));
    expect(saved(updateSettings)).toEqual({
      assistant: { listeningHours: { ...assistant.listeningHours, enabled: true } },
    });
  });

  it('with the hours on, the times and the days save', async () => {
    const hours = { ...assistant.listeningHours, enabled: true };
    const { updateSettings, user } = renderSettings({
      assistant: { ...assistant, listeningHours: hours },
    });
    await choose(user, 'Das', '09:30');
    expect(saved(updateSettings)).toEqual({
      assistant: { listeningHours: { ...hours, start: '09:30' } },
    });
    await settle();
    await choose(user, 'Até', '18:00');
    expect(saved(updateSettings)).toEqual({
      assistant: { listeningHours: { ...hours, end: '18:00' } },
    });
    await settle();
    await user.click(within(region()).getByRole('checkbox', { name: 'sáb' }));
    expect(saved(updateSettings)).toEqual({
      assistant: { listeningHours: { ...hours, days: [1, 2, 3, 4, 5, 6] } },
    });
    await settle();
    await user.click(within(region()).getByRole('checkbox', { name: 'seg' }));
    expect(saved(updateSettings)).toEqual({
      assistant: { listeningHours: { ...hours, days: [2, 3, 4, 5] } },
    });
  });

  it('a time saved outside the half hours is still shown', () => {
    renderSettings({
      assistant: { ...assistant, listeningHours: { ...assistant.listeningHours, start: '08:15' } },
    });
    expect(within(region()).getByRole('combobox', { name: 'Das' })).toHaveTextContent('08:15');
  });

  it('the volume of the voice is a slider in percent, operated by keyboard, saved when it stops', async () => {
    const { updateSettings, user } = renderSettings({
      assistant: { ...assistant, speechVolume: 0.5 },
    });
    const slider = within(region()).getByRole('slider', { name: 'Volume da voz' });
    expect(slider).toHaveAttribute('aria-valuetext', '50%');
    slider.focus();
    await user.keyboard('{ArrowRight}');
    expect(saved(updateSettings)).toEqual({ assistant: { speechVolume: 0.51 } });
  });

  it('the pace moves one step by keyboard, shows the new pace and saves it as a rate', async () => {
    const { updateSettings, user } = renderSettings();
    const slider = screen.getByRole('slider', { name: 'Ritmo da fala' });
    slider.focus();
    await user.keyboard('{ArrowRight}');
    expect(saved(updateSettings)).toEqual({ assistant: { speechRate: 1.05 } });
    expect(slider).toHaveAttribute('aria-valuetext', '1,05×');
  });

  it('the home folder and the sending in Teams are settings too', async () => {
    const { updateSettings, user } = renderSettings({ assistant: { ...assistant, home: '/casa' } });
    await user.clear(within(region()).getByRole('textbox', { name: 'Pasta da casa' }));
    await user.tab();
    expect(saved(updateSettings)).toEqual({ assistant: { home: null } });
    await settle();
    await user.clear(within(region()).getByRole('textbox', { name: 'Pasta da casa' }));
    await user.type(
      within(region()).getByRole('textbox', { name: 'Pasta da casa' }),
      '/outra{Enter}',
    );
    expect(saved(updateSettings)).toEqual({ assistant: { home: '/outra' } });
    await settle();
    await user.click(within(region()).getByRole('switch', { name: 'Enviar mensagens no Teams' }));
    expect(saved(updateSettings)).toEqual({ assistant: { teamsSending: true } });
  });

  it('the allowed connectors are a list; empty lets every connected one through', async () => {
    const { updateSettings, user } = renderSettings({
      assistant: { ...assistant, allowedConnectors: ['claude.ai Gmail'] },
    });
    const field = within(region()).getByRole('textbox', { name: 'Conectores liberados' });
    expect(field).toHaveValue('claude.ai Gmail');
    await user.clear(field);
    await user.tab();
    expect(saved(updateSettings)).toEqual({ assistant: { allowedConnectors: null } });
    await settle();
    await user.clear(field);
    await user.type(field, 'claude.ai Slack, , claude.ai Gmail{Enter}');
    expect(saved(updateSettings)).toEqual({
      assistant: { allowedConnectors: ['claude.ai Slack', 'claude.ai Gmail'] },
    });
  });

  it('the closing words are a list, and the silence that ends a conversation is chosen', async () => {
    const { updateSettings, user } = renderSettings({ assistant });
    const field = within(region()).getByRole('textbox', {
      name: 'Palavras que encerram a conversa',
    });
    expect(field).toHaveValue('valeu, tchau, pode dormir, era isso');
    await user.clear(field);
    await user.type(field, 'valeu, até mais{Enter}');
    expect(saved(updateSettings)).toEqual({ assistant: { closingPhrases: ['valeu', 'até mais'] } });
    await settle();
    await choose(user, 'Silêncio que encerra a conversa', '60 s');
    expect(saved(updateSettings)).toEqual({ assistant: { conversationIdleSeconds: 60 } });
  });

  it('the secret files are chosen per project, by the folder name, and start at only the names', async () => {
    const { updateSettings, store, user } = renderSettings({
      assistant: { ...assistant, secretFiles: { caixa: 'read' } },
    });
    expect(within(region()).queryByRole('group', { name: 'Arquivos de segredo' })).toBeNull();
    for (const event of envelopes([
      projectRegistered('p1', 'Shop'),
      projectRegistered('p2', 'Caixa'),
    ])) {
      act(() => {
        store.getState().applyEvent(event);
      });
    }
    const group = within(region()).getByRole('group', { name: 'Arquivos de segredo' });
    const shop = within(group).getByRole('radiogroup', { name: 'Arquivos de segredo de Shop' });
    expect(within(shop).getByRole('radio', { name: 'Só os nomes' })).toBeChecked();
    expect(
      within(
        within(group).getByRole('radiogroup', { name: 'Arquivos de segredo de Caixa' }),
      ).getByRole('radio', { name: 'Pode ler' }),
    ).toBeChecked();
    await user.click(within(shop).getByRole('radio', { name: 'Pode ler' }));
    expect(saved(updateSettings)).toEqual({
      assistant: { secretFiles: { caixa: 'read', shop: 'read' } },
    });
  });
});

describe('the voice in the settings', () => {
  it('chooses the voice, says the screen stays in Portuguese, and saves the language of the answers', async () => {
    const { updateSettings, user } = renderSettings(
      {},
      { assistantVoices: () => Promise.resolve(VOICES) },
    );
    await screen.findByRole('radiogroup', { name: 'Voz' });
    expect(screen.getByText(/Os textos da tela continuam em português/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Sempre em inglês' }));
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { answerLanguage: 'en' } });
  });

  it('every voice can be heard in its own language without being chosen, by language group, installed first', async () => {
    const assistantPreviewVoice = vi
      .fn<ApiClient['assistantPreviewVoice']>()
      .mockResolvedValue(undefined);
    const { updateSettings, user } = renderSettings(
      {},
      { assistantVoices: () => Promise.resolve(VOICES), assistantPreviewVoice },
    );
    const british = await screen.findByRole('group', { name: 'Inglês (Reino Unido)' });
    expect(within(british).getByRole('radio', { name: /^Emma/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ouvir a voz Heart' }));
    expect(assistantPreviewVoice).toHaveBeenCalledWith(
      'af_heart',
      expect.stringMatching(/^Hello, I'm /) as unknown,
    );
    expect(updateSettings).not.toHaveBeenCalledWith({ assistant: { voice: 'af_heart' } });
  });

  it('a voice not on disk is downloaded from its row, and choosing it downloads it first', async () => {
    const assistantInstallVoice = vi
      .fn<ApiClient['assistantInstallVoice']>()
      .mockResolvedValue({ ...VOICES[1]!, installed: true });
    const { updateSettings, user } = renderSettings(
      {},
      { assistantVoices: () => Promise.resolve(VOICES), assistantInstallVoice },
    );
    await user.click(await screen.findByRole('radio', { name: /^Emma/ }));
    expect(assistantInstallVoice).toHaveBeenCalledWith('bf_emma');
    await waitFor(() => {
      expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { voice: 'bf_emma' } });
    });
  });

  it('the pace is relative to the voice, and the wait before a project request reads in seconds', () => {
    renderSettings();
    expect(screen.getByRole('slider', { name: 'Ritmo da fala' })).toHaveAttribute(
      'aria-valuetext',
      '1,00×',
    );
    expect(screen.getByText('1,00×: o ritmo da própria voz')).toBeInTheDocument();
    expect(
      screen.getByRole('slider', { name: 'Espera antes de mandar um pedido ao projeto' }),
    ).toHaveAttribute('aria-valuetext', '3 s');
  });
});

describe('the name in the background', () => {
  it('is off by default, and turning it on saves only that', async () => {
    const { updateSettings, user } = renderSettings();
    const toggle = screen.getByRole('switch', { name: 'Nome ao fundo' });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    expect(updateSettings).toHaveBeenLastCalledWith({ assistant: { nameWatermark: true } });
  });
});
