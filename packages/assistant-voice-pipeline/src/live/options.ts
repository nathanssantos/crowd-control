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

function numberOf(flag: string, value: string, minimum: number, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
    throw new LiveOptionsError(
      `${flag} precisa de um número entre ${String(minimum)} e ${String(maximum)}`,
    );
  }
  return parsed;
}

export function parseLiveOptions(argv: readonly string[]): LiveOptions {
  const options: LiveOptions = {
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
  const rest = [...argv];
  const valueFor = (flag: string): string => {
    const value = rest.shift();
    if (value === undefined || value.startsWith('--'))
      throw new LiveOptionsError(`${flag} precisa de um valor`);
    return value;
  };
  while (rest.length > 0) {
    const flag = rest.shift() ?? '';
    switch (flag) {
      case '--':
        break;
      case '--name':
        options.name = valueFor(flag).trim();
        if (options.name === '') throw new LiveOptionsError('--name não pode ser vazio');
        break;
      case '--wake': {
        const phrase = valueFor(flag);
        if (!phrase.includes('{nome}'))
          throw new LiveOptionsError('--wake precisa de {nome} na frase');
        options.wakePhrases.push(phrase);
        break;
      }
      case '--voice':
        options.voice = valueFor(flag);
        break;
      case '--volume':
        options.volume = numberOf(flag, valueFor(flag), 0, 1);
        break;
      case '--seconds':
        options.durationSeconds = numberOf(flag, valueFor(flag), 1, MAXIMUM_DURATION_SECONDS);
        break;
      case '--no-microphone':
        options.microphone = false;
        break;
      case '--window': {
        const value = valueFor(flag);
        if (value !== 'widget' && value !== 'window' && value !== 'none') {
          throw new LiveOptionsError('--window aceita widget, window ou none');
        }
        options.window = value;
        break;
      }
      case '--brain': {
        const value = valueFor(flag);
        if (value !== 'echo' && value !== 'real') {
          throw new LiveOptionsError('--brain aceita echo ou real');
        }
        options.brain = value;
        break;
      }
      case '--projects':
        options.projectsFolder = valueFor(flag);
        break;
      case '--glass': {
        const value = valueFor(flag);
        const material = GLASS_MATERIALS.find((each) => each === value);
        if (material === undefined) {
          throw new LiveOptionsError(`--glass aceita ${GLASS_MATERIALS.join(', ')}`);
        }
        options.glass = material;
        break;
      }
      case '--project':
        options.projects.push(valueFor(flag));
        break;
      case '--snapshots':
        options.snapshots = true;
        break;
      case '--helper-binary':
        options.helperBinary = valueFor(flag);
        break;
      default:
        throw new LiveOptionsError(`opção desconhecida: ${flag}`);
    }
  }
  if (options.wakePhrases.length === 0)
    options.wakePhrases = [...DEFAULT_ASSISTANT_SETTINGS.wakePhrases];
  if (options.snapshots && options.window === 'none') {
    throw new LiveOptionsError('--snapshots precisa de uma janela');
  }
  return options;
}
