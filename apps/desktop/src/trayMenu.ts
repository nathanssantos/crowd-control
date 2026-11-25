import type { ServiceState } from './serviceControl.ts';
import { words } from './words.ts';

export interface TrayActions {
  openPanel: () => void;
  startService: () => void;
  stopService: () => void;
  setOpenAtLogin: (open: boolean) => void;
  quit: () => void;
}

export interface TrayMenuItem {
  label?: string;
  type?: 'separator' | 'checkbox';
  enabled?: boolean;
  checked?: boolean;
  click?: () => void;
}

export interface TrayMenuOptions {
  state: ServiceState;
  openAtLogin: boolean;
  canOpenAtLogin: boolean;
  actions: TrayActions;
}

const ANSWERING: readonly ServiceState[] = ['running', 'adopted'];

export function trayMenu({
  state,
  openAtLogin,
  canOpenAtLogin,
  actions,
}: TrayMenuOptions): TrayMenuItem[] {
  const service: TrayMenuItem =
    state === 'running' || state === 'adopted'
      ? { label: words.stopService, enabled: state === 'running', click: actions.stopService }
      : { label: words.startService, enabled: state !== 'starting', click: actions.startService };
  return [
    { label: words.states[state], enabled: false },
    { type: 'separator' },
    { label: words.openPanel, enabled: ANSWERING.includes(state), click: actions.openPanel },
    service,
    { type: 'separator' },
    {
      label: words.openAtLogin,
      type: 'checkbox',
      checked: openAtLogin,
      enabled: canOpenAtLogin,
      click: () => {
        actions.setOpenAtLogin(!openAtLogin);
      },
    },
    { label: words.quit, click: actions.quit },
  ];
}
