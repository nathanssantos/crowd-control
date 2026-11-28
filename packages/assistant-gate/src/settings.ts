import { type AssistantSettingKey, assistantSettingSchemas } from '@crowd-control/protocol';
import { canonicalJson } from './digest.ts';

interface SettingRule {
  label: string;
  hearsLess?: (before: unknown, after: unknown) => boolean;
}

const SETTING_RULES: Readonly<Record<AssistantSettingKey, SettingRule>> = Object.freeze({
  name: { label: 'o nome' },
  wakeByVoice: {
    label: 'a chamada por voz',
    hearsLess: (before, after) => before === true && after === false,
  },
  wakePhrases: { label: 'as formas de chamar' },
  persona: { label: 'o arquivo da personalidade' },
  personaText: { label: 'o texto da personalidade' },
  personaTraits: { label: 'os ajustes da personalidade' },
  model: { label: 'o modelo' },
  voice: { label: 'a voz' },
  listeningHours: { label: 'o horário de escuta' },
  teamsSending: { label: 'o envio no Teams' },
  secretFiles: {
    label: 'a leitura dos arquivos de segredo',
    hearsLess: (before, after) => !grantsReading(before, after),
  },
});

function grantsReading(before: unknown, after: unknown): boolean {
  const was = (before ?? {}) as Record<string, string>;
  const now = (after ?? {}) as Record<string, string>;
  return Object.entries(now).some(([project, mode]) => mode === 'read' && was[project] !== 'read');
}

export function isSettingKey(key: string): key is AssistantSettingKey {
  return Object.hasOwn(assistantSettingSchemas, key);
}

export function isValidSettingValue(key: AssistantSettingKey, value: unknown): boolean {
  return assistantSettingSchemas[key].safeParse(value).success;
}

export function hearsLess(key: AssistantSettingKey, before: unknown, after: unknown): boolean {
  return SETTING_RULES[key].hearsLess?.(before, after) ?? false;
}

function shown(value: unknown): string {
  if (typeof value === 'string') return `“${value}”`;
  if (typeof value === 'boolean') return value ? 'ligado' : 'desligado';
  return canonicalJson(value);
}

export function settingSummary(key: AssistantSettingKey, before: unknown, after: unknown): string {
  return `Mudar ${SETTING_RULES[key].label}: de ${shown(before)} para ${shown(after)}`;
}
