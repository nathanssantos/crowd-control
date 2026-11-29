import type { AdapterResponse, SchemaNode } from '@crowd-control/protocol';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, shopRegistered } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { AdapterSection } from '../setup/AdapterSection.tsx';
import { AdapterPage } from './AdapterPage.tsx';

const SCHEMA: SchemaNode = {
  type: 'object',
  required: ['project'],
  properties: {
    project: { type: 'string', title: 'Projeto' },
    code: {
      type: 'object',
      title: 'Hospedagem do código',
      required: ['provider'],
      properties: {
        provider: { type: 'string', title: 'Serviço', enum: ['github', 'gitlab'] },
        repositories: { type: 'array', title: 'Repositórios', items: { type: 'string' } },
      },
    },
    delivery: {
      type: 'object',
      title: 'Entrega',
      properties: {
        merge_on_green: { type: 'boolean', title: 'Mesclar no verde' },
        gates: { type: 'object', title: 'Portões' },
      },
    },
  },
};

function adapter(overrides: Partial<AdapterResponse> = {}): AdapterResponse {
  return {
    file: '.claude/projeto.json',
    schema: SCHEMA,
    schemaPath: '/repos/shop/.claude/skills/setup-project/projeto.schema.json',
    current: null,
    version: null,
    problems: [],
    ...overrides,
  };
}

function renderPage(overrides: Partial<ApiClient>) {
  const store = createPanelStore();
  for (const event of envelopes(shopRegistered)) store.getState().applyEvent(event);
  renderWithPanel(<AdapterPage />, {
    client: fakeClient(overrides),
    store,
    path: '/projects/p1/adapter',
    routePattern: '/projects/:projectId/adapter',
  });
  return userEvent.setup();
}

function previewOf(
  text: string,
  extra: Partial<Awaited<ReturnType<ApiClient['previewAdapter']>>> = {},
) {
  return vi
    .fn<ApiClient['previewAdapter']>()
    .mockResolvedValue({ text, keptKeys: [], invalid: [], ...extra });
}

describe('the adapter wizard', () => {
  it('has one step for the loose fields, one per block, and the review last', async () => {
    renderPage({ adapter: () => Promise.resolve(adapter()) });
    const steps = await screen.findByRole('navigation', { name: 'Passos' });
    expect(
      within(steps)
        .getAllByRole('button')
        .map((step) => step.textContent),
    ).toEqual(['1.Geral', '2.Hospedagem do código', '3.Entrega', '4.Conferir e gravar']);
    expect(screen.getByRole('textbox', { name: 'Projeto (obrigatório)' })).toBeVisible();
  });

  it('the review goes back to the last block, beside the button that writes', async () => {
    const user = renderPage({
      adapter: () => Promise.resolve(adapter()),
      previewAdapter: previewOf('{}\n'),
    });
    await user.click(await screen.findByRole('button', { name: '4.Conferir e gravar' }));
    await screen.findByRole('button', { name: 'Gravar o adaptador' });
    expect(screen.queryByRole('button', { name: 'Próximo' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(screen.getByRole('button', { name: '3.Entrega' })).toHaveAttribute(
      'aria-current',
      'step',
    );
  });

  it('starts empty for a new file and from the file for an existing one, inventing nothing', async () => {
    const user = renderPage({
      adapter: () =>
        Promise.resolve(
          adapter({ current: { project: 'shop', code: { provider: 'gitlab' } }, version: 'v1' }),
        ),
    });
    expect(await screen.findByRole('textbox', { name: 'Projeto (obrigatório)' })).toHaveValue(
      'shop',
    );
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    expect(screen.getByRole('combobox', { name: 'Serviço (obrigatório)' })).toHaveTextContent(
      'gitlab',
    );
    expect(screen.getByRole('textbox', { name: /Repositórios/ })).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Próximo' }));
    expect(screen.getByRole('combobox', { name: 'Mesclar no verde' })).toHaveTextContent(
      'Sem valor',
    );
  });

  it('shows the whole file before writing, and writes it only after the confirmation', async () => {
    const previewAdapter = previewOf('{\n  "project": "loja"\n}\n', { keptKeys: ['review'] });
    const writeAdapter = vi
      .fn<ApiClient['writeAdapter']>()
      .mockResolvedValue({ text: '{}', version: 'v2' });
    const user = renderPage({
      adapter: () => Promise.resolve(adapter({ current: { review: { x: 1 } }, version: 'v1' })),
      previewAdapter,
      writeAdapter,
    });
    await user.type(await screen.findByRole('textbox', { name: 'Projeto (obrigatório)' }), 'loja');
    await user.click(screen.getByRole('button', { name: '2.Hospedagem do código' }));
    await user.type(
      screen.getByRole('textbox', { name: /Repositórios/ }),
      'shop/web{Enter}shop/api',
    );
    await user.click(screen.getByRole('button', { name: '4.Conferir e gravar' }));
    const preview = await screen.findByRole('region', { name: 'O arquivo que vai ser gravado' });
    expect(previewAdapter).toHaveBeenLastCalledWith('p1', {
      project: 'loja',
      code: { repositories: ['shop/web', 'shop/api'] },
    });
    expect(within(preview).getByText(/"project": "loja"/)).toBeVisible();
    expect(preview).toHaveTextContent(
      'Ficam como estão, porque o esquema não as descreve: review.',
    );
    await user.click(screen.getByRole('button', { name: 'Gravar o adaptador' }));
    expect(writeAdapter).not.toHaveBeenCalled();
    const confirm = screen.getByRole('dialog', { name: 'Gravar o adaptador' });
    expect(confirm).toHaveTextContent('O arquivo é versionado');
    await user.click(within(confirm).getByRole('button', { name: 'Gravar' }));
    expect(writeAdapter).toHaveBeenCalledWith('p1', {
      values: { project: 'loja', code: { repositories: ['shop/web', 'shop/api'] } },
      version: 'v1',
    });
    expect(await screen.findByText('.claude/projeto.json gravado.')).toBeVisible();
  });

  it('what does not follow the schema is named by its titles, and nothing can be written', async () => {
    const user = renderPage({
      adapter: () => Promise.resolve(adapter()),
      previewAdapter: previewOf('{}\n', {
        invalid: [
          { path: 'project', code: 'required' },
          { path: 'code.provider', code: 'required' },
        ],
      }),
    });
    await user.click(await screen.findByRole('button', { name: '4.Conferir e gravar' }));
    expect(await screen.findByText('Projeto é obrigatório')).toBeVisible();
    expect(screen.getByText('Hospedagem do código › Serviço é obrigatório')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Gravar o adaptador' })).toBeDisabled();
  });

  it('a file changed on disk since the page opened is not overwritten, and can be read again', async () => {
    const read = vi
      .fn<ApiClient['adapter']>()
      .mockResolvedValue(adapter({ version: 'v1', current: {} }));
    const user = renderPage({
      adapter: read,
      previewAdapter: previewOf('{}\n'),
      writeAdapter: () =>
        Promise.reject(
          new ApiError({ status: 409, code: 'refused', message: 'The adapter changed.' }),
        ),
    });
    await user.click(await screen.findByRole('button', { name: '4.Conferir e gravar' }));
    await user.click(await screen.findByRole('button', { name: 'Gravar o adaptador' }));
    await user.click(screen.getByRole('button', { name: 'Gravar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O arquivo mudou no disco desde que a página abriu.',
    );
    read.mockResolvedValue(adapter({ version: 'v2', current: { project: 'other' } }));
    await user.click(screen.getByRole('button', { name: 'Ler de novo' }));
    expect(await screen.findByRole('textbox', { name: 'Projeto (obrigatório)' })).toHaveValue(
      'other',
    );
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('after a write the page keeps the confirmation, and the next write carries the new version', async () => {
    const read = vi
      .fn<ApiClient['adapter']>()
      .mockResolvedValue(adapter({ version: 'v1', current: {} }));
    const writeAdapter = vi
      .fn<ApiClient['writeAdapter']>()
      .mockResolvedValue({ text: '{}', version: 'v2' });
    const user = renderPage({ adapter: read, previewAdapter: previewOf('{}\n'), writeAdapter });
    await user.type(await screen.findByRole('textbox', { name: 'Projeto (obrigatório)' }), 'a');
    await user.click(screen.getByRole('button', { name: '4.Conferir e gravar' }));
    await user.click(await screen.findByRole('button', { name: 'Gravar o adaptador' }));
    read.mockResolvedValue(adapter({ version: 'v2', current: { project: 'a' } }));
    await user.click(screen.getByRole('button', { name: 'Gravar' }));
    expect(await screen.findByText('.claude/projeto.json gravado.')).toBeVisible();
    await waitFor(() => {
      expect(read).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByText('.claude/projeto.json gravado.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '1.Geral' }));
    await user.type(screen.getByRole('textbox', { name: 'Projeto (obrigatório)' }), 'b');
    await user.click(screen.getByRole('button', { name: '4.Conferir e gravar' }));
    await user.click(await screen.findByRole('button', { name: 'Gravar o adaptador' }));
    await user.click(screen.getByRole('button', { name: 'Gravar' }));
    expect(writeAdapter).toHaveBeenLastCalledWith('p1', {
      values: { project: 'ab' },
      version: 'v2',
    });
  });

  it('a field kept as JSON says so, and a broken JSON does not replace the value', async () => {
    const previewAdapter = previewOf('{}\n');
    const user = renderPage({ adapter: () => Promise.resolve(adapter()), previewAdapter });
    await user.click(await screen.findByRole('button', { name: '3.Entrega' }));
    const gates = screen.getByRole('textbox', { name: 'Portões' });
    await user.type(gates, '{{"front": "yarn ci"}');
    await user.type(gates, '{{');
    expect(screen.getByRole('alert')).toHaveTextContent('Isto não é um JSON válido.');
    await user.click(screen.getByRole('combobox', { name: 'Mesclar no verde' }));
    await user.click(screen.getByRole('option', { name: 'Não' }));
    await user.click(screen.getByRole('button', { name: '4.Conferir e gravar' }));
    await screen.findByRole('region', { name: 'O arquivo que vai ser gravado' });
    expect(previewAdapter).toHaveBeenLastCalledWith('p1', {
      delivery: { gates: { front: 'yarn ci' }, merge_on_green: false },
    });
  });

  it('without the schema in the skills the page says why it writes nothing', async () => {
    renderPage({ adapter: () => Promise.resolve(adapter({ schema: null, schemaPath: null })) });
    expect(await screen.findByText(/não trazem o esquema do adaptador/)).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Passos' })).toBeNull();
  });

  it('a file that is not JSON is not edited from the screen', async () => {
    renderPage({
      adapter: () =>
        Promise.resolve(
          adapter({ version: 'v1', problems: [{ code: 'file_not_readable', detail: 'broken' }] }),
        ),
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Conserte à mão');
    expect(screen.queryByRole('navigation', { name: 'Passos' })).toBeNull();
  });
});

describe('the adapter on the project page', () => {
  function renderSection(response: AdapterResponse) {
    renderWithPanel(<AdapterSection projectId="p1" />, {
      client: fakeClient({ adapter: () => Promise.resolve(response) }),
    });
    return screen.getByRole('region', { name: 'Adaptador do time' });
  }

  it('offers to create the file when there is none', async () => {
    const region = renderSection(adapter());
    expect(await within(region).findByRole('link', { name: 'Criar o adaptador' })).toHaveAttribute(
      'href',
      '/projects/p1/adapter',
    );
    expect(region).toHaveTextContent('ainda não tem o .claude/projeto.json');
  });

  it('offers to edit an existing file', async () => {
    const region = renderSection(adapter({ version: 'v1', current: {} }));
    expect(await within(region).findByRole('link', { name: 'Editar o adaptador' })).toBeVisible();
  });

  it('without the schema it offers nothing and says where the schema would be', async () => {
    const region = renderSection(adapter({ schema: null, schemaPath: null }));
    expect(await within(region).findByText(/setup-project\/projeto\.schema\.json/)).toBeVisible();
    expect(within(region).queryByRole('link')).toBeNull();
  });
});
