import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { setupDetails } from '../../testing/setup.ts';
import { KeysStep } from './steps/KeysStep.tsx';

const SECRET = 'typed-secret-41c7';
type Save = (name: string, body: Parameters<ApiClient['saveSetupKey']>[0]['body']) => Promise<void>;

function renderKeys(save: Save, keys = setupDetails().keys) {
  render(<KeysStep keys={keys} asked={null} save={save} />);
  return userEvent.setup();
}

function everythingOnTheScreen(): string {
  const typed = [...document.querySelectorAll('input')].map((input) => input.value).join(' ');
  return `${document.documentElement.outerHTML} ${typed}`;
}

describe('a key typed on the screen', () => {
  it('is masked and kept away from the browser memory', () => {
    renderKeys(vi.fn<Save>());
    const field = screen.getByLabelText('Valor de BOARD_API_TOKEN');
    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveAttribute('autocomplete', 'off');
  });

  it('goes once to the service and leaves the field at once, before the answer', async () => {
    const save = vi.fn<Save>().mockReturnValue(new Promise(() => undefined));
    const user = renderKeys(save);
    const field = screen.getByLabelText('Valor de BOARD_API_TOKEN');
    await user.type(field, SECRET);
    await user.click(screen.getByRole('button', { name: 'Gravar BOARD_API_TOKEN' }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('BOARD_API_TOKEN', { value: SECRET });
    expect(field).toHaveValue('');
    expect(everythingOnTheScreen()).not.toContain(SECRET);
  });

  it('a save that fails asks to type again and never shows the value back', async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValue(
        new ApiError({ status: 400, code: 'refused', message: 'Git does not ignore this file.' }),
      );
    const user = renderKeys(save);
    await user.type(screen.getByLabelText('Valor de BOARD_API_TOKEN'), `${SECRET}{Enter}`);
    expect(
      await screen.findByText(
        'BOARD_API_TOKEN não foi gravada. O campo foi limpo: digite de novo.',
      ),
    ).toBeVisible();
    expect(screen.getByLabelText('Valor de BOARD_API_TOKEN')).toHaveValue('');
    expect(everythingOnTheScreen()).not.toContain(SECRET);
  });

  it('is not left in the storage of the browser', async () => {
    const user = renderKeys(vi.fn<Save>().mockResolvedValue(undefined));
    await user.type(screen.getByLabelText('Valor de BOARD_API_TOKEN'), `${SECRET}{Enter}`);
    for (const storage of [localStorage, sessionStorage]) {
      const kept = Array.from({ length: storage.length }, (_entry, index) => {
        const name = storage.key(index) ?? '';
        return `${name}=${storage.getItem(name) ?? ''}`;
      });
      expect(kept.join('\n')).not.toContain(SECRET);
    }
    expect(window.location.href).not.toContain(SECRET);
  });

  it('two clicks before the screen redraws save once', async () => {
    const save = vi.fn<Save>().mockReturnValue(new Promise(() => undefined));
    const user = renderKeys(save);
    await user.type(screen.getByLabelText('Valor de BOARD_API_TOKEN'), SECRET);
    const button = screen.getByRole('button', { name: 'Gravar BOARD_API_TOKEN' });
    button.click();
    button.click();
    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
  });

  it('nothing typed is nothing to save', async () => {
    const save = vi.fn<Save>();
    const user = renderKeys(save);
    await user.type(screen.getByLabelText('Valor de BOARD_API_TOKEN'), '   {Enter}');
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Gravar BOARD_API_TOKEN' })).toBeDisabled();
  });

  it('the default of the project is asked by name, without any value', async () => {
    const save = vi.fn<Save>().mockResolvedValue(undefined);
    const user = renderKeys(save);
    await user.click(
      screen.getByRole('button', { name: 'Usar o padrão do ambiente local em DEV_PASSWORD' }),
    );
    expect(save).toHaveBeenCalledWith('DEV_PASSWORD', { useDefault: true });
  });

  it('a key already written shows only that, and is replaced on request', async () => {
    const user = renderKeys(vi.fn<Save>());
    expect(screen.queryByLabelText('Valor de GITHUB_TOKEN')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Trocar GITHUB_TOKEN' }));
    expect(screen.getByLabelText('Valor de GITHUB_TOKEN')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByLabelText('Valor de GITHUB_TOKEN')).toBeNull();
  });

  it('a key file git does not ignore locks every field and says why', () => {
    const { keys } = setupDetails();
    renderKeys(vi.fn<Save>(), {
      ...keys,
      file: { ...keys.file, refusal: 'not_ignored' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('O git não ignora este arquivo');
    expect(screen.getByLabelText('Valor de BOARD_API_TOKEN')).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Usar o padrão do ambiente local em DEV_PASSWORD' }),
    ).toBeDisabled();
  });

  it('a project that asks for no key says so', () => {
    const { keys } = setupDetails();
    renderKeys(vi.fn<Save>(), { ...keys, list: [] });
    expect(screen.getByText('Este projeto não pede nenhuma chave.')).toBeVisible();
  });
});
