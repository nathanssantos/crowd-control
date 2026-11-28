import type {
  CommandName,
  CommandParams,
  CommandResult,
} from '@crowd-control/assistant-helper-client';
import type { HelperPort } from './core.ts';

export type DesktopResult<T> =
  { ok: true; value: T } | { ok: false; code: string; message: string };

export interface Desktop {
  openUrl: (url: string) => Promise<DesktopResult<CommandResult<'url.open'>>>;
  openApp: (app: CommandParams<'app.open'>) => Promise<DesktopResult<CommandResult<'app.open'>>>;
  activateApp: (
    app: CommandParams<'app.activate'>,
  ) => Promise<DesktopResult<CommandResult<'app.activate'>>>;
  listWindows: (layers?: 'normal' | 'all') => Promise<DesktopResult<CommandResult<'window.list'>>>;
  focusWindow: (windowId: number) => Promise<DesktopResult<CommandResult<'window.focus'>>>;
  showNotification: (
    title: string,
    body?: string,
  ) => Promise<DesktopResult<CommandResult<'notification.show'>>>;
}

const UNKNOWN_FAILURE = 'internal';

export function createDesktop(helper: Pick<HelperPort, 'command'>): Desktop {
  const run = async <C extends CommandName>(
    name: C,
    params: CommandParams<C>,
  ): Promise<DesktopResult<CommandResult<C>>> => {
    try {
      return { ok: true, value: await helper.command(name, params) };
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      return {
        ok: false,
        code: typeof code === 'string' ? code : UNKNOWN_FAILURE,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  };
  return {
    openUrl: (url) => run('url.open', { url }),
    openApp: (app) => run('app.open', app),
    activateApp: (app) => run('app.activate', app),
    listWindows: (layers = 'normal') => run('window.list', { layers }),
    focusWindow: (windowId) => run('window.focus', { windowId }),
    showNotification: (title, body) =>
      run('notification.show', body === undefined ? { title } : { title, body }),
  };
}
