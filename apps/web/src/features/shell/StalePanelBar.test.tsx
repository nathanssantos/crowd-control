import type { ServerInfo } from '@crowd-control/protocol';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { StalePanelBar } from './StalePanelBar.tsx';

const SENTENCE = 'O painel foi atualizado. Recarregue para ver a versão nova.';

function served(webBuildId: string | null | undefined): ServerInfo {
  return {
    protocolVersion: 1,
    claudeCodeVersion: null,
    lastEventId: 0,
    ...(webBuildId === undefined ? {} : { webBuildId }),
  };
}

function renderBar(info: ApiClient['info']) {
  const store = createPanelStore();
  store.getState().setConnection('online');
  const onReload = vi.fn<() => void>();
  renderWithPanel(<StalePanelBar onReload={onReload} />, { client: fakeClient({ info }), store });
  return { store, onReload };
}

async function askedTimes(info: ReturnType<typeof vi.fn>, times: number) {
  await waitFor(() => {
    expect(info).toHaveBeenCalledTimes(times);
  });
  await act(() => Promise.resolve());
}

function regainFocus() {
  act(() => {
    window.dispatchEvent(new Event('focus'));
  });
}

describe('bar of a panel older than the service', () => {
  it('the same build on every answer shows nothing', async () => {
    const info = vi.fn<ApiClient['info']>().mockResolvedValue(served('build-a'));
    renderBar(info);
    await askedTimes(info, 1);
    regainFocus();
    await askedTimes(info, 2);
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('another build, seen when the window regains the focus, asks for a reload', async () => {
    const info = vi
      .fn<ApiClient['info']>()
      .mockResolvedValueOnce(served('build-a'))
      .mockResolvedValue(served('build-b'));
    const { onReload } = renderBar(info);
    await askedTimes(info, 1);
    expect(screen.queryByText(SENTENCE)).toBeNull();
    regainFocus();
    expect(await screen.findByText(SENTENCE)).toBeVisible();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Recarregar' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('another build, seen when the event socket opens again, asks for a reload', async () => {
    const info = vi
      .fn<ApiClient['info']>()
      .mockResolvedValueOnce(served('build-a'))
      .mockResolvedValue(served('build-b'));
    const { store } = renderBar(info);
    await askedTimes(info, 1);
    act(() => {
      store.getState().setConnection('reconnecting');
    });
    act(() => {
      store.getState().setConnection('online');
    });
    expect(await screen.findByText(SENTENCE)).toBeVisible();
  });

  it.each([
    ['first', [null, 'build-b']],
    ['later', ['build-a', null]],
    ['missing', [undefined, 'build-b']],
  ] as const)('an unknown build on the %s answer shows nothing', async (_case, [first, later]) => {
    const info = vi
      .fn<ApiClient['info']>()
      .mockResolvedValueOnce(served(first))
      .mockResolvedValue(served(later));
    renderBar(info);
    await askedTimes(info, 1);
    regainFocus();
    await askedTimes(info, 2);
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('a service that does not answer shows nothing', async () => {
    const info = vi.fn<ApiClient['info']>().mockRejectedValue(new TypeError('Failed to fetch'));
    renderBar(info);
    await askedTimes(info, 1);
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('the bar cannot be dismissed', async () => {
    const info = vi
      .fn<ApiClient['info']>()
      .mockResolvedValueOnce(served('build-a'))
      .mockResolvedValue(served('build-b'));
    renderBar(info);
    await askedTimes(info, 1);
    regainFocus();
    const bar = await screen.findByRole('status');
    expect(bar).toHaveTextContent(SENTENCE);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
