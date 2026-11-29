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

export function createTerminalSettings(options: TerminalSettingsOptions): TerminalSettings {
  const after = options.after ?? later;
  let terminal: SessionValues = options.settings();
  let lastMode: string | null = null;
  let restartWanted = false;
  let reopen = false;

  const matches = () => {
    const wanted = options.settings();
    return wanted.model === terminal.model && wanted.effort === terminal.effort;
  };

  const tryRestart = () => {
    if (!restartWanted || !options.inTerminal()) return;
    if (!options.idle()) {
      after(RESTART_CHECK_MS, tryRestart);
      return;
    }
    restartWanted = false;
    reopen = true;
    options.restart();
  };

  return {
    opened: () => {
      terminal = options.settings();
      lastMode = null;
      restartWanted = false;
    },
    seen: (seen) => {
      if (seen.permissionMode !== undefined && seen.permissionMode !== lastMode) {
        lastMode = seen.permissionMode;
        options.recordMode(seen.permissionMode);
      }
      const wanted = options.settings();
      if (seen.model !== undefined) {
        const model = settingOfModel(seen.model, terminal.model);
        if (model !== terminal.model) {
          terminal = { ...terminal, model };
          if (wanted.model !== model) options.write?.({ model });
        }
      }
      if (seen.effort !== undefined && isEffort(seen.effort) && seen.effort !== terminal.effort) {
        terminal = { ...terminal, effort: seen.effort };
        if (wanted.effort !== seen.effort) options.write?.({ effort: seen.effort });
      }
      if (restartWanted && matches()) restartWanted = false;
    },
    settingsChanged: () => {
      if (!options.inTerminal()) return;
      if (matches()) {
        restartWanted = false;
        return;
      }
      restartWanted = true;
      tryRestart();
    },
    reopenAfterClose: () => {
      const wanted = reopen;
      reopen = false;
      return wanted;
    },
  };
}
