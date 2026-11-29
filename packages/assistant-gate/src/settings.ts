import { type AssistantSettingKey, assistantSettingSchemas } from '@crowd-control/protocol';
import { canonicalJson } from './digest.ts';
import { speakable, spokenText } from './spoken.ts';

interface SettingRule {
  label: string;
  hearsLess?: (before: unknown, after: unknown) => boolean;
  free?: true;
}

const SETTING_RULES: Readonly<Record<AssistantSettingKey, SettingRule>> = Object.freeze({
  name: { label: 'o nome' },
  wakeByVoice: {
    label: 'a chamada por voz',
    hearsLess: (before, after) => before === true && after === false,
  },
  wakePhrases: { label: 'as formas de chamar' },
  stopPhrases: { label: 'as palavras que fazem calar' },
  closingPhrases: { label: 'as palavras que encerram a conversa' },
  conversationIdleSeconds: { label: 'o tempo de silêncio que encerra a conversa' },
  endOfSpeechMs: { label: 'a espera depois que você para de falar', free: true },
  home: { label: 'a pasta da casa' },
  personaPath: { label: 'o arquivo da personalidade' },
  personaText: { label: 'o texto da personalidade' },
  personaTraits: { label: 'os ajustes da personalidade' },
  model: { label: 'o modelo' },
  voice: { label: 'a voz' },
  voiceOn: { label: 'a voz ligada', free: true },
  speechVolume: { label: 'o volume da voz', free: true },
  listeningHours: { label: 'o horário de escuta' },
  teamsSending: { label: 'o envio no Teams' },
  color: { label: 'a cor da linha' },
  effort: { label: 'o esforço' },
  answerLanguage: { label: 'a língua das respostas' },
  allowedConnectors: { label: 'os conectores liberados' },
  allowedMcpServers: {
    label: 'os servidores MCP liberados',
    hearsLess: (before, after) => onlyNarrows(before, after),
  },
  claudeInChrome: {
    label: 'o Claude in Chrome',
    hearsLess: (before, after) => before === true && after === false,
  },
  autonomy: {
    label: 'o modo de agir',
    hearsLess: (_before, after) => after === 'manual',
  },
  secretFiles: {
    label: 'a leitura dos arquivos de segredo',
    hearsLess: (before, after) => !grantsReading(before, after),
  },
});

function onlyNarrows(before: unknown, after: unknown): boolean {
  if (!Array.isArray(after)) return false;
  if (!Array.isArray(before)) return true;
  return after.every((name) => before.includes(name));
}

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

export function changesWithoutAuthorization(
  key: AssistantSettingKey,
  before: unknown,
  after: unknown,
): boolean {
  const rule = SETTING_RULES[key];
  return rule.free === true || (rule.hearsLess?.(before, after) ?? false);
}

function shown(value: unknown): string {
  if (typeof value === 'string') return `“${value}”`;
  if (typeof value === 'boolean') return value ? 'ligado' : 'desligado';
  return canonicalJson(value);
}

export function settingSummary(key: AssistantSettingKey, before: unknown, after: unknown): string {
  return `Mudar ${SETTING_RULES[key].label}: de ${shown(before)} para ${shown(after)}`;
}

function spokenValue(value: unknown): string | null {
  if (typeof value === 'string') return spokenText(value);
  if (typeof value === 'boolean') return value ? 'ligado' : 'desligado';
  if (typeof value === 'number') return String(value);
  return null;
}

export function settingSpoken(key: AssistantSettingKey, after: unknown): string {
  const value = spokenValue(after);
  const change = `Mudar ${SETTING_RULES[key].label}`;
  return speakable(value === null ? change : `${change} para ${value}`);
}
