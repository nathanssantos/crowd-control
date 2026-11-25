import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent, WorkspaceSettings } from '@crowd-control/protocol';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { sizesOfControls } from '../../testing/controlSizes.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { AlertsToggle } from './AlertsToggle.tsx';
import { SettingsPopover } from './SettingsPopover.tsx';

const defaults = emptyWorkspace().settings;

function storeWith(settings: Partial<WorkspaceSettings>, events: DomainEvent[] = []) {
  const store = createPanelStore();
  store.getState().seedWorkspace({
    ...emptyWorkspace(),
    settings: { ...defaults, ...settings },
  });
  for (const event of envelopes(events)) store.getState().applyEvent(event);
  return store;
}

function savingClient(overrides: Partial<ApiClient> = {}) {
  const updateSettings = vi
    .fn<ApiClient['updateSettings']>()
    .mockImplementation((body) => Promise.resolve({ ...defaults, ...body }));
  const testAlert = vi.fn<ApiClient['testAlert']>().mockResolvedValue(undefined);
  return {
    updateSettings,
    testAlert,
    client: fakeClient({ updateSettings, testAlert, ...overrides }),
  };
}

async function openSettings(settings: Partial<WorkspaceSettings> = {}, overrides = {}) {
  const calls = savingClient(overrides);
  const user = userEvent.setup();
  renderWithPanel(<SettingsPopover />, { store: storeWith(settings), client: calls.client });
  await user.click(screen.getByRole('button', { name: 'Configurações' }));
  return { ...calls, user, popover: screen.getByRole('dialog', { name: 'Configurações' }) };
}

async function choose(user: ReturnType<typeof userEvent.setup>, select: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: select }));
  await user.click(screen.getByRole('option', { name: option }));
}

describe('settings of the panel', () => {
  it('explains each mode in one line, the automatic one included', async () => {
    const { popover } = await openSettings();
    expect(
      within(popover).getByText(
        'O agente segue sozinho. O que o classificador não aprovar chega aqui como pedido de autorização.',
      ),
    ).toBeInTheDocument();
    expect(within(popover).getByText('O agente só lê e planeja. Não muda nada.')).toBeVisible();
  });

  it('every select and button of the form has the normal size', async () => {
    const { popover } = await openSettings();
    const controls = within(popover);
    expect(
      sizesOfControls([...controls.getAllByRole('combobox'), ...controls.getAllByRole('button')]),
    ).toEqual(['md']);
  });

  it('choosing the default mode saves only the mode', async () => {
    const { updateSettings, user } = await openSettings();
    expect(screen.getByRole('combobox', { name: 'Modo padrão dos agentes' })).toHaveTextContent(
      'Perguntar antes de agir',
    );
    await choose(user, 'Modo padrão dos agentes', 'Automático');
    expect(updateSettings).toHaveBeenCalledWith({ defaultPermissionMode: 'auto' });
  });

  it('turning the alerts off in the settings saves only that', async () => {
    const { updateSettings, user } = await openSettings({ alertsEnabled: true });
    await user.click(screen.getByRole('checkbox', { name: 'Avisar quando um agente espera você' }));
    expect(updateSettings).toHaveBeenCalledWith({ alertsEnabled: false });
  });

  it('the test button asks the service for one alert and says it went', async () => {
    const { testAlert, user } = await openSettings();
    await user.click(screen.getByRole('button', { name: 'Testar aviso' }));
    expect(testAlert).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Aviso enviado.')).toBeInTheDocument();
  });

  it('a test alert that fails says so', async () => {
    const testAlert = vi
      .fn<ApiClient['testAlert']>()
      .mockRejectedValue(new ApiError(500, 'internal', 'no sound device'));
    const { user } = await openSettings({}, { testAlert });
    await user.click(screen.getByRole('button', { name: 'Testar aviso' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O aviso de teste não saiu.');
  });

  it('editing one profile saves both profiles, with the other one untouched', async () => {
    const { updateSettings, user } = await openSettings();
    await choose(user, 'Esforço da tarefa simples', 'low');
    expect(updateSettings).toHaveBeenCalledWith({
      profiles: { complex: defaults.profiles.complex, simple: { model: 'opus', effort: 'low' } },
    });
  });

  it('without a session that reported models, the aliases and the five levels are offered', async () => {
    const { user } = await openSettings();
    await user.click(screen.getByRole('combobox', { name: 'Modelo da tarefa complexa' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Padrão do Claude Code',
      'opus',
      'sonnet',
      'haiku',
      'fable',
    ]);
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('combobox', { name: 'Esforço da tarefa complexa' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Padrão do modelo',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
  });

  it('the default profile of new requests is saved alone', async () => {
    const { updateSettings, user, popover } = await openSettings();
    const defaultProfile = within(popover).getByRole('radiogroup', {
      name: 'Perfil padrão dos pedidos novos',
    });
    expect(within(defaultProfile).getByRole('radio', { name: 'Tarefa complexa' })).toBeChecked();
    await user.click(within(defaultProfile).getByRole('radio', { name: 'Tarefa simples' }));
    expect(updateSettings).toHaveBeenCalledWith({ defaultProfile: 'simple' });
  });

  it('says who picks the level of each subagent', async () => {
    const { popover } = await openSettings();
    expect(
      within(popover).getByText(/O agente do projeto escolhe, entre estes dois níveis/),
    ).toBeInTheDocument();
  });

  it('a save that fails says why', async () => {
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockRejectedValue(new ApiError(500, 'internal', 'The settings file is read-only.'));
    const { user } = await openSettings({}, { updateSettings });
    await choose(user, 'Modo padrão dos agentes', 'Só planejar');
    expect(await screen.findByText('Não deu para gravar a configuração.')).toBeInTheDocument();
    expect(screen.getByText('The settings file is read-only.')).toBeInTheDocument();
  });
});

describe('alerts toggle of the top bar', () => {
  function renderToggle(alertsEnabled: boolean, overrides: Partial<ApiClient> = {}) {
    const calls = savingClient(overrides);
    renderWithPanel(<AlertsToggle />, {
      store: storeWith({ alertsEnabled }),
      client: calls.client,
    });
    return {
      ...calls,
      toggle: screen.getByRole('button', { name: 'Avisos sonoros e notificações' }),
    };
  }

  it('is pressed while the alerts are on, and one click turns them off', async () => {
    const { toggle, updateSettings } = renderToggle(true);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith({ alertsEnabled: false });
    });
  });

  it('is not pressed while the alerts are off, and one click turns them on', async () => {
    const { toggle, updateSettings } = renderToggle(false);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith({ alertsEnabled: true });
    });
  });

  it('two clicks before the screen updates save once', async () => {
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockReturnValue(new Promise(() => undefined));
    const { toggle } = renderToggle(true, { updateSettings });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledTimes(1);
    });
  });

  it('the tooltip says the current state', async () => {
    const user = userEvent.setup();
    const { toggle } = renderToggle(true);
    await user.hover(toggle);
    expect(
      await screen.findByRole('tooltip', {
        name: 'Avisos ligados: o Mac toca e notifica quando um agente espera você',
      }),
    ).toBeInTheDocument();
  });

  it('with the alerts off the tooltip says so', async () => {
    const user = userEvent.setup();
    const { toggle } = renderToggle(false);
    await user.hover(toggle);
    expect(await screen.findByRole('tooltip', { name: 'Avisos desligados' })).toBeInTheDocument();
  });
});
