import { type AssistantSettingKey, assistantSettingSchemas } from '@crowd-control/protocol';
import { canonicalJson } from './digest.ts';
import type { SpeechLanguage } from './language.ts';
import { speakable, spokenText } from './spoken.ts';

interface SettingRule {
  label: string;
  english: string;
  hearsLess?: (before: unknown, after: unknown) => boolean;
  free?: true;
}

const SETTING_RULES: Readonly<Record<AssistantSettingKey, SettingRule>> = Object.freeze({
  name: { label: 'o nome', english: 'the name' },
  wakeByVoice: {
    label: 'a chamada por voz',
    english: 'the voice wake',
    hearsLess: (before, after) => before === true && after === false,
  },
  wakePhrases: { label: 'as formas de chamar', english: 'the wake phrases' },
  stopPhrases: { label: 'as palavras que fazem calar', english: 'the stop words' },
  closingPhrases: {
    label: 'as palavras que encerram a conversa',
    english: 'the words that end the conversation',
  },
  conversationIdleSeconds: {
    label: 'o tempo de silêncio que encerra a conversa',
    english: 'the silence that ends the conversation',
  },
  endOfSpeechMs: {
    label: 'a espera depois que você para de falar',
    english: 'the wait after you stop speaking',
    free: true,
  },
  home: { label: 'a pasta da casa', english: 'the home folder' },
  personaPath: { label: 'o arquivo da personalidade', english: 'the persona file' },
  personaText: { label: 'o texto da personalidade', english: 'the persona text' },
  personaTraits: { label: 'os ajustes da personalidade', english: 'the persona traits' },
  model: { label: 'o modelo', english: 'the model' },
  voice: { label: 'a voz', english: 'the voice', free: true },
  voiceOn: { label: 'a voz ligada', english: 'the voice on', free: true },
  speechVolume: { label: 'o volume da voz', english: 'the voice volume', free: true },
  speechRate: { label: 'a velocidade da fala', english: 'the speech rate', free: true },
  nameWatermark: { label: 'o nome ao fundo', english: 'the name in the background', free: true },
  projectRequestDelayMs: {
    label: 'a espera antes de um pedido falado ir para a conversa do projeto',
    english: 'the wait before a spoken request goes to the project conversation',
    free: true,
  },
  listeningHours: { label: 'o horário de escuta', english: 'the listening hours' },
  teamsSending: { label: 'o envio no Teams', english: 'sending on Teams' },
  color: { label: 'a cor da linha', english: 'the line color' },
  effort: { label: 'o esforço', english: 'the effort' },
  answerLanguage: { label: 'a língua das respostas', english: 'the answer language', free: true },
  allowedConnectors: { label: 'os conectores liberados', english: 'the allowed connectors' },
  allowedMcpServers: {
    label: 'os servidores MCP liberados',
    english: 'the allowed MCP servers',
    hearsLess: (before, after) => onlyNarrows(before, after),
  },
  claudeInChrome: {
    label: 'o Claude in Chrome',
    english: 'Claude in Chrome',
    hearsLess: (before, after) => before === true && after === false,
  },
  autonomy: {
    label: 'o modo de agir',
    english: 'the mode of acting',
    hearsLess: (_before, after) => after === 'manual',
  },
  secretFiles: {
    label: 'a leitura dos arquivos de segredo',
    english: 'reading the secret files',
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

const SWITCH_WORDS: Readonly<Record<SpeechLanguage, { on: string; off: string }>> = {
  'pt-BR': { on: 'ligado', off: 'desligado' },
  en: { on: 'on', off: 'off' },
};

function spokenValue(value: unknown, language: SpeechLanguage): string | null {
  if (typeof value === 'string') return spokenText(value, language);
  if (typeof value === 'boolean')
    return value ? SWITCH_WORDS[language].on : SWITCH_WORDS[language].off;
  if (typeof value === 'number') return String(value);
  return null;
}

export function settingSpoken(
  key: AssistantSettingKey,
  after: unknown,
  language: SpeechLanguage = 'pt-BR',
): string {
  const value = spokenValue(after, language);
  const rule = SETTING_RULES[key];
  const change = language === 'en' ? `Change ${rule.english}` : `Mudar ${rule.label}`;
  const to = language === 'en' ? 'to' : 'para';
  return speakable(value === null ? change : `${change} ${to} ${value}`, language);
}
