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
  ASSISTANT_PERSONA_FILE,
  type AssistantSettings,
  type PersonaProblem,
  type PersonaView,
  type RestoredPersona,
} from '@crowd-control/protocol';

const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;
const WATCH_EVERY_MS = 400;
const HOME_PREFIX = '~/';
const CREATED_MESSAGE = 'Create the persona from the default';
const RESTORED_MESSAGE = 'Restore the default persona';

export interface PersonaFile {
  path: () => string;
  current: () => PersonaForTurn;
  view: () => PersonaView;
  reload: () => PersonaView;
  restore: () => RestoredPersona;
  watch: () => () => void;
}

export interface PersonaFileOptions {
  home: () => string;
  settings: () => AssistantSettings;
  now: () => Date;
  onLoaded: (view: PersonaView) => void;
  onWritten?: (message: string) => void;
  defaultSource?: string;
}

function personaOf(source: string): Persona {
  const reading = readPersona(source);
  if (!reading.ok) throw new Error(`the default persona does not read: ${reading.problem.problem}`);
  return reading.persona;
}

export function createPersonaFile(options: PersonaFileOptions): PersonaFile {
  const defaultSource = options.defaultSource ?? readFileSync(DEFAULT_PERSONA_FILE, 'utf8');
  let valid = personaOf(defaultSource);
  let problem: PersonaProblem | null = null;
  let loadedAt = options.now().toISOString();
  let signature = '';

  const path = () => {
    const configured = options.settings().personaPath;
    if (configured === null) return join(options.home(), ASSISTANT_PERSONA_FILE);
    return configured.startsWith(HOME_PREFIX)
      ? join(homedir(), configured.slice(HOME_PREFIX.length))
      : resolve(options.home(), configured);
  };

  const ensure = (file: string) => {
    if (existsSync(file)) return;
    mkdirSync(dirname(file), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
    writeFileSync(file, defaultSource, { mode: OWNER_ONLY_FILE });
    options.onWritten?.(CREATED_MESSAGE);
  };

  const view = (): PersonaView => ({
    path: path(),
    honesty: valid.honesty,
    humor: valid.humor,
    loadedAt,
    problem,
  });

  const reload = (): PersonaView => {
    const file = path();
    let source: string;
    try {
      ensure(file);
      source = readFileSync(file, 'utf8');
    } catch {
      signature = '';
      problem = { line: 0, problem: 'unreadable', setting: null };
      loadedAt = options.now().toISOString();
      options.onLoaded(view());
      return view();
    }
    const seen = `${file}\u0000${source}`;
    if (seen === signature) return view();
    signature = seen;
    const reading = readPersona(source);
    if (reading.ok) valid = reading.persona;
    problem = reading.ok ? null : reading.problem;
    loadedAt = options.now().toISOString();
    options.onLoaded(view());
    return view();
  };

  return {
    path,
    current: () => {
      reload();
      return personaForTurn(valid, options.settings().name);
    },
    view,
    reload,
    restore: () => {
      const file = path();
      const backup = existsSync(file)
        ? join(dirname(file), `persona-${options.now().toISOString().replace(/[:.]/gu, '-')}.md`)
        : null;
      if (backup !== null) copyFileSync(file, backup);
      mkdirSync(dirname(file), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
      writeFileSync(file, defaultSource, { mode: OWNER_ONLY_FILE });
      options.onWritten?.(RESTORED_MESSAGE);
      signature = '';
      reload();
      return { path: file, backup };
    },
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
