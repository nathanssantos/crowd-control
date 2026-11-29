import type {
  CommandName,
  CommandParams,
  CommandResult,
} from '@crowd-control/assistant-helper-client';
import type { HelperPort } from './core.ts';

export interface DesktopWindow {
  id: string;
  app: string;
  title: string;
}

export type DesktopTarget = { windowId: string } | { app: string };

export interface Desktop {
  openAddress: (url: string) => Promise<void>;
  openApp: (name: string) => Promise<void>;
  focus: (target: DesktopTarget) => Promise<void>;
  listWindows: () => Promise<DesktopWindow[]>;
  notify: (title: string, body: string) => Promise<void>;
}

export class DesktopError extends Error {
  override readonly name = 'DesktopError';

  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const UNKNOWN_FAILURE = 'internal';
const APP_NOT_RUNNING = 'app.notRunning';
const WINDOW_NOT_FOUND = 'window.notFound';

export function createDesktop(helper: Pick<HelperPort, 'command'>): Desktop {
  const run = async <C extends CommandName>(
    name: C,
    params: CommandParams<C>,
  ): Promise<CommandResult<C>> => {
    try {
      return await helper.command(name, params);
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      throw new DesktopError(
        typeof code === 'string' ? code : UNKNOWN_FAILURE,
        error instanceof Error ? error.message : String(error),
      );
    }
  };
  const windows = async () => (await run('window.list', { layers: 'normal' })).windows;
  return {
    openAddress: async (url) => {
      await run('url.open', { url });
    },
    openApp: async (name) => {
      await run('app.open', { name, activate: true });
    },
    focus: async (target) => {
      if ('windowId' in target) {
        const windowId = Number(target.windowId);
        if (!Number.isInteger(windowId)) {
          throw new DesktopError(WINDOW_NOT_FOUND, `There is no window ${target.windowId}.`);
        }
        await run('window.focus', { windowId });
        return;
      }
      const wanted = target.app.toLocaleLowerCase();
      const found = (await windows()).find((each) => each.app?.toLocaleLowerCase() === wanted);
      if (found === undefined) {
        throw new DesktopError(APP_NOT_RUNNING, `${target.app} has no window open.`);
      }
      await run('app.activate', { pid: found.pid });
    },
    listWindows: async () =>
      (await windows()).map((each) => ({
        id: String(each.windowId),
        app: each.app ?? '',
        title: each.title ?? '',
      })),
    notify: async (title, body) => {
      await run('notification.show', body === '' ? { title } : { title, body });
    },
  };
}
