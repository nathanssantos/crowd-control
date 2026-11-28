import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';

export type LiveWindow = 'widget' | 'window' | 'none';

export interface LiveOptions {
  name: string;
  wakePhrases: string[];
  voice: string;
  volume: number;
  durationSeconds: number;
  microphone: boolean;
  window: LiveWindow;
  say: string | null;
  page: string | null;
  modelsDirectory: string | null;
  helperBinary: string | null;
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
  --no-microphone          só fala e mostra a janela
  --window widget|window|none
  --say "<texto>"          fala uma frase e sai
  --page <url>             a página da janela (padrão: uma página local que desenha os níveis)
  --models <pasta>         a pasta dos modelos de voz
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
    say: null,
    page: null,
    modelsDirectory: null,
    helperBinary: null,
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
      case '--say':
        options.say = valueFor(flag);
        break;
      case '--page':
        options.page = valueFor(flag);
        break;
      case '--models':
        options.modelsDirectory = valueFor(flag);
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
  return options;
}
