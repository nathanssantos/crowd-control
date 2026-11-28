import { emptyWorkspace } from '@crowd-control/core';
import type { WorkspaceSettings } from '@crowd-control/protocol';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { sizesOfControls } from '../../testing/controlSizes.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes } from '../../testing/fixtures.ts';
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
      Promise.resolve({ ...defaults, ...body }),
    );
  const testAlert = vi.fn<ApiClient['testAlert']>().mockResolvedValue(undefined);
  const store = storeWith(settings);
  renderWithPanel(<SettingsPage />, {
    store,
    client: fakeClient({ updateSettings, testAlert, ...overrides }),
  });
  return { updateSettings, testAlert, store, user: userEvent.setup() };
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

  it('every select and button has the normal size', () => {
    renderSettings();
    expect(
      sizesOfControls([...screen.getAllByRole('combobox'), ...screen.getAllByRole('button')]),
    ).toEqual(['md']);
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

  it('the test button asks the service for one alert and says it went', async () => {
    const { testAlert, user } = renderSettings();
    await user.click(screen.getByRole('button', { name: 'Testar aviso' }));
    expect(testAlert).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Aviso enviado.')).toBeInTheDocument();
  });

  it('a test alert that fails says so', async () => {
    const testAlert = vi
      .fn<ApiClient['testAlert']>()
      .mockRejectedValue(new ApiError(500, 'internal', 'no sound device'));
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
      .mockRejectedValue(new ApiError(500, 'internal', 'The settings file is read-only.'));
    const { user } = renderSettings({}, { updateSettings });
    await user.click(screen.getByRole('switch', { name: 'Trocar de conta sozinho' }));
    expect(await screen.findByText('Não deu para gravar a configuração.')).toBeInTheDocument();
    expect(screen.getByText('The settings file is read-only.')).toBeInTheDocument();
  });
});
