import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  DEFAULT_PERSONA_FILE,
  type Persona,
  type PersonaForTurn,
  personaForTurn,
  readPersona,
} from '@crowd-control/assistant-runtime';
import {
  ASSISTANT_FILE,
  ASSISTANT_FILE_FOLDER,
  ASSISTANT_LOCAL_FILE,
  type AssistantIdentity,
  type AssistantSettings,
  type PersonaProblem,
  type PersonaView,
  type RestoredPersona,
} from '@crowd-control/protocol';

const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;
const WATCH_EVERY_MS = 400;
const HOME_PREFIX = '~/';

export interface PersonaFile {
  path: () => string;
  current: () => PersonaForTurn;
  identity: () => AssistantIdentity;
  text: () => string;
  view: () => PersonaView;
  reload: () => PersonaView;
  restore: () => RestoredPersona;
  watch: () => () => void;
}

export interface PersonaChange {
  text?: string;
  traits?: Readonly<Record<string, number>>;
}

export interface PersonaFileOptions {
  folder: () => string;
  settings: () => AssistantSettings;
  now: () => Date;
  onLoaded: (view: PersonaView) => void;
  defaultSource?: string;
}

function personaOf(source: string): Persona {
  const reading = readPersona(source);
  if (!reading.ok) throw new Error(`the default persona does not read: ${reading.problem.problem}`);
  return reading.persona;
}

function personaPath({ folder, settings }: PersonaFileOptions): string {
  const configured = settings().personaPath;
  if (configured !== null) {
    return configured.startsWith(HOME_PREFIX)
      ? join(homedir(), configured.slice(HOME_PREFIX.length))
      : resolve(folder(), configured);
  }
  const local = join(folder(), ASSISTANT_FILE_FOLDER, ASSISTANT_LOCAL_FILE);
  return existsSync(local) ? local : join(folder(), ASSISTANT_FILE_FOLDER, ASSISTANT_FILE);
}

function writeDefault(file: string, defaultSource: string): void {
  mkdirSync(dirname(file), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  writeFileSync(file, defaultSource, { mode: OWNER_ONLY_FILE });
}

interface PersonaState {
  valid: Persona;
  problem: PersonaProblem | null;
  loadedAt: string;
  signature: string;
}

interface PersonaReading {
  options: PersonaFileOptions;
  state: PersonaState;
  defaultSource: string;
}

function viewOf({ options, state }: PersonaReading): PersonaView {
  return {
    path: personaPath(options),
    honesty: state.valid.honesty,
    humor: state.valid.humor,
    loadedAt: state.loadedAt,
    problem: state.problem,
    identity: state.valid.identity,
  };
}

function sourceOf(file: string, defaultSource: string): string | null {
  try {
    if (!existsSync(file)) writeDefault(file, defaultSource);
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function reloadPersona(reading: PersonaReading): PersonaView {
  const { options, state } = reading;
  const file = personaPath(options);
  const source = sourceOf(file, reading.defaultSource);
  if (source === null) {
    state.signature = '';
    state.problem = { line: 0, problem: 'unreadable', setting: null };
  } else {
    const seen = `${file}\u0000${source}`;
    if (seen === state.signature) return viewOf(reading);
    state.signature = seen;
    const read = readPersona(source);
    if (read.ok) state.valid = read.persona;
    state.problem = read.ok ? null : read.problem;
  }
  state.loadedAt = options.now().toISOString();
  options.onLoaded(viewOf(reading));
  return viewOf(reading);
}

function restorePersona(reading: PersonaReading): RestoredPersona {
  const { options, state } = reading;
  const file = personaPath(options);
  const backup = existsSync(file)
    ? join(dirname(file), `assistant-${options.now().toISOString().replace(/[:.]/gu, '-')}.md`)
    : null;
  if (backup !== null) copyFileSync(file, backup);
  writeDefault(file, reading.defaultSource);
  state.signature = '';
  reloadPersona(reading);
  return { path: file, backup };
}

export function createPersonaFile(options: PersonaFileOptions): PersonaFile {
  const defaultSource = options.defaultSource ?? readFileSync(DEFAULT_PERSONA_FILE, 'utf8');
  const state: PersonaState = {
    valid: personaOf(defaultSource),
    problem: null,
    loadedAt: options.now().toISOString(),
    signature: '',
  };
  const reading: PersonaReading = { options, state, defaultSource };
  const reload = () => reloadPersona(reading);

  return {
    path: () => personaPath(options),
    current: () => {
      reload();
      return personaForTurn(state.valid, state.valid.identity.name ?? options.settings().name);
    },
    identity: () => state.valid.identity,
    text: () => state.valid.text,
    view: () => viewOf(reading),
    reload,
    restore: () => restorePersona(reading),
    watch: () => {
      const timer = setInterval(() => {
        reload();
      }, WATCH_EVERY_MS);
      timer.unref();
      return () => {
        clearInterval(timer);
      };
    },
  };
}
