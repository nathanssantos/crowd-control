import { NO_PERMISSION_POLICY, type PermissionPolicy } from '@crowd-control/protocol';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { PermissionPolicySection } from './PermissionPolicySection.tsx';

function renderPolicy(permissionPolicy: ApiClient['permissionPolicy']) {
  renderWithPanel(<PermissionPolicySection projectId="p1" />, {
    client: fakeClient({ permissionPolicy }),
  });
  return screen.getByRole('region', { name: 'Política de permissão' });
}

const DECLARED: PermissionPolicy = {
  declared: true,
  initialMode: 'plan',
  deny: ['Bash(git push --force:*)', 'WebFetch'],
  problems: [],
};

describe('permission policy of the project, on the project page', () => {
  it('shows the initial mode and every rule that is always denied, and that nothing loosens them', async () => {
    const permissionPolicy = vi.fn<ApiClient['permissionPolicy']>().mockResolvedValue(DECLARED);
    const region = renderPolicy(permissionPolicy);
    expect(await within(region).findByText('Só planejar')).toBeVisible();
    expect(permissionPolicy).toHaveBeenCalledWith('p1');
    expect(
      within(region)
        .getAllByRole('listitem')
        .map((rule) => rule.textContent),
    ).toEqual(['Bash(git push --force:*)', 'WebFetch']);
    expect(region).toHaveTextContent(
      'Nem "Permitir sempre", nem o modo automático, nem uma aprovação passam por cima.',
    );
    expect(region).toHaveTextContent('vale a partir do próximo início do agente');
  });

  it('a project without a policy says where one is declared', async () => {
    const region = renderPolicy(() => Promise.resolve(NO_PERMISSION_POLICY));
    expect(
      await within(region).findByText(
        'Este projeto não declara uma política. As sessões começam no modo padrão do painel.',
      ),
    ).toBeVisible();
    expect(region).toHaveTextContent('.claude/crowd-control.json');
  });

  it('a policy without a mode starts on the default of the panel, and without rules says so', async () => {
    const region = renderPolicy(() =>
      Promise.resolve({ ...DECLARED, initialMode: null, deny: [] }),
    );
    expect(await within(region).findByText('O modo padrão do painel')).toBeVisible();
    expect(within(region).getByText('Nenhuma regra.')).toBeVisible();
  });

  it('what in the file does not count is named, in plain words', async () => {
    const region = renderPolicy(() =>
      Promise.resolve({
        ...DECLARED,
        problems: [
          { code: 'invalid_mode', position: null, detail: 'bypassPermissions' },
          { code: 'invalid_rule', position: 2, detail: 'not a rule' },
          { code: 'too_many_rules', position: null, detail: '120' },
        ],
      }),
    );
    const problems = await within(region).findByRole('heading', { name: 'O que não vale' });
    expect(problems.nextElementSibling).toHaveTextContent(
      '"bypassPermissions" não é um modo que o painel conhece.' +
        'A regra 2 ("not a rule") não é uma regra.' +
        'O arquivo tem 120 regras. Valem as 100 primeiras.',
    );
  });

  it('a reading that fails says so and reads again on request', async () => {
    const permissionPolicy = vi
      .fn<ApiClient['permissionPolicy']>()
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'Disk error.'))
      .mockResolvedValue(DECLARED);
    const region = renderPolicy(permissionPolicy);
    await userEvent
      .setup()
      .click(await within(region).findByRole('button', { name: 'Tentar de novo' }));
    expect(await within(region).findByText('Só planejar')).toBeVisible();
  });
});
