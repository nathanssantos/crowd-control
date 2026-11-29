import { EFFORT_LEVELS, type EffortLevel } from '@crowd-control/protocol';
import type { TerminalSeen } from './terminal-brain.ts';

export const RESTART_CHECK_MS = 500;
const MODEL_ALIASES = ['opus', 'sonnet', 'haiku', 'fable'] as const;

export interface SessionValues {
  model: string;
  effort: EffortLevel | null;
}

export interface TerminalSettingsOptions {
  settings: () => SessionValues;
  write?: (patch: Partial<SessionValues>) => void;
  recordMode: (permissionMode: string) => void;
  inTerminal: () => boolean;
  idle: () => boolean;
  restart: () => void;
  after?: (delayMs: number, task: () => void) => void;
}

export interface TerminalSettings {
  opened: () => void;
  seen: (seen: TerminalSeen) => void;
  settingsChanged: () => void;
  reopenAfterClose: () => boolean;
}

export function modelAlias(model: string): string {
  return MODEL_ALIASES.find((alias) => model.toLowerCase().includes(alias)) ?? model;
}

export function settingOfModel(model: string, current: string): string {
  if (model === current || model.toLowerCase().includes(current.toLowerCase())) return current;
  return MODEL_ALIASES.find((alias) => model.toLowerCase().includes(alias)) ?? model;
}

function isEffort(value: string): value is EffortLevel {
  return (EFFORT_LEVELS as readonly string[]).includes(value);
}

const later = (delayMs: number, task: () => void) => {
  setTimeout(task, delayMs).unref();
};

interface SettingsState {
  terminal: SessionValues | null;
  lastMode: string | null;
  restartWanted: boolean;
  reopen: boolean;
}

function terminalNow({
  options,
  state,
}: {
  options: TerminalSettingsOptions;
  state: SettingsState;
}) {
  state.terminal ??= options.settings();
  return state.terminal;
}

function adoptSeen(
  { options, state }: { options: TerminalSettingsOptions; state: SettingsState },
  seen: TerminalSeen,
): void {
  if (seen.permissionMode !== undefined && seen.permissionMode !== state.lastMode) {
    state.lastMode = seen.permissionMode;
    options.recordMode(seen.permissionMode);
  }
  const wanted = options.settings();
  const before = terminalNow({ options, state });
  if (seen.model !== undefined) {
    const model = settingOfModel(seen.model, before.model);
    if (model !== before.model) {
      state.terminal = { ...before, model };
      if (wanted.model !== model) options.write?.({ model });
    }
  }
  const current = terminalNow({ options, state });
  if (seen.effort !== undefined && isEffort(seen.effort) && seen.effort !== current.effort) {
    state.terminal = { ...current, effort: seen.effort };
    if (wanted.effort !== seen.effort) options.write?.({ effort: seen.effort });
  }
}

export function createTerminalSettings(options: TerminalSettingsOptions): TerminalSettings {
  const after = options.after ?? later;
  const state: SettingsState = {
    terminal: null,
    lastMode: null,
    restartWanted: false,
    reopen: false,
  };

  const matches = () => {
    const wanted = options.settings();
    const terminal = terminalNow({ options, state });
    return wanted.model === terminal.model && wanted.effort === terminal.effort;
  };

  const tryRestart = () => {
    if (!state.restartWanted || !options.inTerminal()) return;
    if (!options.idle()) {
      after(RESTART_CHECK_MS, tryRestart);
      return;
    }
    state.restartWanted = false;
    state.reopen = true;
    options.restart();
  };

  return {
    opened: () => {
      state.terminal = options.settings();
      state.lastMode = null;
      state.restartWanted = false;
    },
    seen: (seen) => {
      adoptSeen({ options, state }, seen);
      if (state.restartWanted && matches()) state.restartWanted = false;
    },
    settingsChanged: () => {
      if (!options.inTerminal()) return;
      state.restartWanted = !matches();
      if (state.restartWanted) tryRestart();
    },
    reopenAfterClose: () => {
      const wanted = state.reopen;
      state.reopen = false;
      return wanted;
    },
  };
}
