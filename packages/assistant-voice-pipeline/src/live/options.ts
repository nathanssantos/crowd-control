import { GLASS_MATERIALS } from '@crowd-control/assistant-helper-client';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';

export type LiveWindow = 'widget' | 'window' | 'none';
export type LiveBrain = 'echo' | 'real';
export type LiveGlass = (typeof GLASS_MATERIALS)[number];

export interface LiveOptions {
  name: string;
  wakePhrases: string[];
  voice: string;
  volume: number;
  durationSeconds: number;
  microphone: boolean;
  window: LiveWindow;
  brain: LiveBrain;
  projectsFolder: string | null;
  projects: string[];
  snapshots: boolean;
  helperBinary: string | null;
  glass: LiveGlass | null;
}

export class LiveOptionsError extends Error {
  override readonly name = 'LiveOptionsError';
}

export const DEFAULT_DURATION_SECONDS = 60 * 3; // 3 min
const MAXIMUM_DURATION_SECONDS = 60 * 60; // 1 h

export const LIVE_USAGE = `pnpm assistant:live [opções]
  --name <nome>            nome do assistente (padrão: ${DEFAULT_ASSISTANT_SETTINGS.name})
  --wake <frase>           uma frase de chamada com {nome}; repita para mais de uma
  --voice <voz>            pm_alex, pm_santa ou pf_dora (padrão: ${DEFAULT_ASSISTANT_SETTINGS.voice})
  --volume <0 a 1>         volume da fala (padrão: 1)
  --seconds <segundos>     quanto tempo a sessão dura (padrão: ${String(DEFAULT_DURATION_SECONDS)})
  --no-microphone          sem microfone: o assistente fica mudo e só mostra a janela
  --window widget|window|none
                           widget: a janela compacta; window: maximizada pelo comando do menu
  --brain echo|real        echo (padrão): repete o que ouviu; real: o Claude Code da conta em uso
  --projects <pasta>       a pasta dos projetos, só lida (padrão: a pasta pessoal)
  --project <pasta>        um projeto que o assistente conhece; repita para mais de um
  --snapshots              fotografa a janela, compacta e maximizada, enquanto uma frase toca
  --glass <material>       o vidro da janela compacta, para escolher de olho (padrão: o do ajudante, hudWindow):
                           ${GLASS_MATERIALS.join(', ')}
  --helper-binary <path>   desenvolvimento: sobe o ajudante como processo filho (ele herda a permissão do app que o abriu)`;

interface NumberRange {
  minimum: number;
  maximum: number;
}

function numberOf(flag: string, { minimum, maximum }: NumberRange): (value: string) => number {
  return (value) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
      throw new LiveOptionsError(
        `${flag} precisa de um número entre ${String(minimum)} e ${String(maximum)}`,
      );
    }
    return parsed;
  };
}

function defaultLiveOptions(): LiveOptions {
  return {
    name: DEFAULT_ASSISTANT_SETTINGS.name,
    wakePhrases: [],
    voice: DEFAULT_ASSISTANT_SETTINGS.voice,
    volume: 1,
    durationSeconds: DEFAULT_DURATION_SECONDS,
    microphone: true,
    window: 'widget',
    brain: 'echo',
    projectsFolder: null,
    projects: [],
    snapshots: false,
    helperBinary: null,
    glass: null,
  };
}

function isLiveWindow(value: string): value is LiveWindow {
  return value === 'widget' || value === 'window' || value === 'none';
}

function isLiveBrain(value: string): value is LiveBrain {
  return value === 'echo' || value === 'real';
}

type FlagHandler = (options: LiveOptions, valueFor: () => string) => void;

const FLAG_HANDLERS: Readonly<Record<string, FlagHandler>> = {
  '--': () => undefined,
  '--name': (options, valueFor) => {
    options.name = valueFor().trim();
    if (options.name === '') throw new LiveOptionsError('--name não pode ser vazio');
  },
  '--wake': (options, valueFor) => {
    const phrase = valueFor();
    if (!phrase.includes('{nome}')) throw new LiveOptionsError('--wake precisa de {nome} na frase');
    options.wakePhrases.push(phrase);
  },
  '--voice': (options, valueFor) => {
    options.voice = valueFor();
  },
  '--volume': (options, valueFor) => {
    options.volume = numberOf('--volume', { minimum: 0, maximum: 1 })(valueFor());
  },
  '--seconds': (options, valueFor) => {
    options.durationSeconds = numberOf('--seconds', {
      minimum: 1,
      maximum: MAXIMUM_DURATION_SECONDS,
    })(valueFor());
  },
  '--no-microphone': (options) => {
    options.microphone = false;
  },
  '--window': (options, valueFor) => {
    const value = valueFor();
    if (!isLiveWindow(value)) throw new LiveOptionsError('--window aceita widget, window ou none');
    options.window = value;
  },
  '--brain': (options, valueFor) => {
    const value = valueFor();
    if (!isLiveBrain(value)) throw new LiveOptionsError('--brain aceita echo ou real');
    options.brain = value;
  },
  '--projects': (options, valueFor) => {
    options.projectsFolder = valueFor();
  },
  '--glass': (options, valueFor) => {
    const value = valueFor();
    const material = GLASS_MATERIALS.find((each) => each === value);
    if (material === undefined) {
      throw new LiveOptionsError(`--glass aceita ${GLASS_MATERIALS.join(', ')}`);
    }
    options.glass = material;
  },
  '--project': (options, valueFor) => {
    options.projects.push(valueFor());
  },
  '--snapshots': (options) => {
    options.snapshots = true;
  },
  '--helper-binary': (options, valueFor) => {
    options.helperBinary = valueFor();
  },
};

export function parseLiveOptions(argv: readonly string[]): LiveOptions {
  const options = defaultLiveOptions();
  const rest = [...argv];
  while (rest.length > 0) {
    const flag = rest.shift() ?? '';
    const handler = Object.hasOwn(FLAG_HANDLERS, flag) ? FLAG_HANDLERS[flag] : undefined;
    if (handler === undefined) throw new LiveOptionsError(`opção desconhecida: ${flag}`);
    handler(options, () => {
      const value = rest.shift();
      if (value === undefined || value.startsWith('--'))
        throw new LiveOptionsError(`${flag} precisa de um valor`);
      return value;
    });
  }
  if (options.wakePhrases.length === 0)
    options.wakePhrases = [...DEFAULT_ASSISTANT_SETTINGS.wakePhrases];
  if (options.snapshots && options.window === 'none') {
    throw new LiveOptionsError('--snapshots precisa de uma janela');
  }
  return options;
}
