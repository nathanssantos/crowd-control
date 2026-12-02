import {
  type AssistantSettingKey,
  assistantSettingSchemas,
  PROJECT_REQUEST_DELAY_STEP_MS,
  SPEECH_RATE_STEP,
} from '@crowd-control/protocol';
import { z } from 'zod';
import { canonicalJson } from './digest.ts';
import type { SpeechLanguage } from './language.ts';
import { speakable, spokenText } from './spoken.ts';

export type SettingKind = 'choice' | 'number' | 'switch' | 'text' | 'list' | 'path' | 'record';

export type SettingClass = 'free' | 'checked' | 'authorize';

export type SettingEffect =
  'now' | 'next_sentence' | 'next_turn' | 'restarts_session' | 'next_start';

export type SettingStore = 'settings' | 'identity' | 'persona';

type Words = Readonly<Record<SpeechLanguage, string>>;

interface SpokenNumber {
  scale: number;
  unit: Words;
}

interface Narrowing {
  applies: (before: unknown, after: unknown) => boolean;
  described: string;
}

export interface SettingEntry {
  kind: SettingKind;
  label: Words;
  gateClass: SettingClass;
  narrowing?: Narrowing;
  takesEffect: SettingEffect;
  stored: SettingStore;
  step?: number;
  spokenNumber?: SpokenNumber;
  choiceWords?: Readonly<Record<string, Words>>;
  nullWords?: Words;
  shape?: string;
}

const SECONDS: Words = { 'pt-BR': 'segundos', en: 'seconds' };
const PERCENT: Words = { 'pt-BR': 'por cento', en: 'percent' };
const MS_PER_SECOND = 1000;
const WHOLE_PERCENT = 100;
const IN_SECONDS: SpokenNumber = { scale: 1 / MS_PER_SECOND, unit: SECONDS };
const AS_PERCENT: SpokenNumber = { scale: WHOLE_PERCENT, unit: PERCENT };
const THE_DEFAULT: Words = { 'pt-BR': 'o padrão', en: 'the default' };
const THE_MAC_DEFAULT: Words = { 'pt-BR': 'o padrão do Mac', en: 'the Mac default' };
const AUDIO_DEVICE_SHAPE =
  'an object {id, name} of a device the helper lists, or null to follow the Mac default';
const EVERY_CONNECTED: Words = { 'pt-BR': 'todos os conectados', en: 'every connected one' };
const SPEECH_VOLUME_STEP = 0.1;
const END_OF_SPEECH_STEP_MS = 100;
const CONVERSATION_STEP_SECONDS = 15;

const TURNING_OFF: Narrowing = {
  applies: (before, after) => before === true && after === false,
  described: 'turning it off is free',
};

const REMOVING_NAMES: Narrowing = {
  applies: (before, after) => {
    if (!Array.isArray(after)) return false;
    if (!Array.isArray(before)) return true;
    return after.every((name) => before.includes(name));
  },
  described: 'removing names is free',
};

function grantsReading(before: unknown, after: unknown): boolean {
  const was = (before ?? {}) as Record<string, string>;
  const now = (after ?? {}) as Record<string, string>;
  return Object.entries(now).some(([project, mode]) => mode === 'read' && was[project] !== 'read');
}

export const SETTINGS: Readonly<Record<AssistantSettingKey, SettingEntry>> = Object.freeze({
  name: {
    kind: 'text',
    label: { 'pt-BR': 'o nome', en: 'the name' },
    gateClass: 'checked',
    takesEffect: 'restarts_session',
    stored: 'identity',
  },
  wakeByVoice: {
    kind: 'switch',
    label: { 'pt-BR': 'a escuta da chamada por voz', en: 'wake listening' },
    gateClass: 'checked',
    narrowing: TURNING_OFF,
    takesEffect: 'now',
    stored: 'settings',
  },
  wakePhrases: {
    kind: 'list',
    label: { 'pt-BR': 'as formas de chamar', en: 'the wake phrases' },
    gateClass: 'checked',
    takesEffect: 'now',
    stored: 'identity',
  },
  stopPhrases: {
    kind: 'list',
    label: { 'pt-BR': 'as palavras que fazem calar', en: 'the stop words' },
    gateClass: 'checked',
    takesEffect: 'now',
    stored: 'settings',
  },
  closingPhrases: {
    kind: 'list',
    label: {
      'pt-BR': 'as palavras que encerram a conversa',
      en: 'the words that end the conversation',
    },
    gateClass: 'checked',
    takesEffect: 'now',
    stored: 'settings',
  },
  conversationIdleSeconds: {
    kind: 'number',
    label: {
      'pt-BR': 'o tempo de silêncio que encerra a conversa',
      en: 'the silence that ends the conversation',
    },
    gateClass: 'free',
    takesEffect: 'now',
    stored: 'settings',
    step: CONVERSATION_STEP_SECONDS,
    spokenNumber: { scale: 1, unit: SECONDS },
  },
  endOfSpeechMs: {
    kind: 'number',
    label: {
      'pt-BR': 'a espera depois que você para de falar',
      en: 'the wait after you stop speaking',
    },
    gateClass: 'free',
    takesEffect: 'now',
    stored: 'settings',
    step: END_OF_SPEECH_STEP_MS,
    spokenNumber: IN_SECONDS,
  },
  home: {
    kind: 'path',
    label: { 'pt-BR': 'a pasta da casa', en: 'the home folder' },
    gateClass: 'authorize',
    takesEffect: 'next_start',
    stored: 'settings',
    nullWords: THE_DEFAULT,
  },
  personaPath: {
    kind: 'path',
    label: { 'pt-BR': 'o arquivo da personalidade', en: 'the persona file' },
    gateClass: 'authorize',
    takesEffect: 'restarts_session',
    stored: 'settings',
    nullWords: THE_DEFAULT,
  },
  personaText: {
    kind: 'text',
    label: { 'pt-BR': 'o texto da personalidade', en: 'the persona text' },
    gateClass: 'authorize',
    takesEffect: 'restarts_session',
    stored: 'persona',
  },
  personaTraits: {
    kind: 'record',
    label: { 'pt-BR': 'os ajustes da personalidade', en: 'the persona traits' },
    gateClass: 'checked',
    takesEffect: 'restarts_session',
    stored: 'persona',
    shape: 'an object with honestidade and humor, each a whole number from 0 to 100',
  },
  model: {
    kind: 'text',
    label: { 'pt-BR': 'o modelo', en: 'the model' },
    gateClass: 'checked',
    takesEffect: 'next_turn',
    stored: 'identity',
  },
  voice: {
    kind: 'text',
    label: { 'pt-BR': 'a voz', en: 'the voice' },
    gateClass: 'free',
    takesEffect: 'next_sentence',
    stored: 'identity',
  },
  voiceOn: {
    kind: 'switch',
    label: { 'pt-BR': 'a voz ligada', en: 'the voice on' },
    gateClass: 'free',
    takesEffect: 'now',
    stored: 'settings',
  },
  speechVolume: {
    kind: 'number',
    label: { 'pt-BR': 'o volume da voz', en: 'the voice volume' },
    gateClass: 'free',
    takesEffect: 'next_sentence',
    stored: 'settings',
    step: SPEECH_VOLUME_STEP,
    spokenNumber: AS_PERCENT,
  },
  inputDevice: {
    kind: 'record',
    label: { 'pt-BR': 'o microfone do assistente', en: 'the assistant microphone' },
    gateClass: 'free',
    takesEffect: 'now',
    stored: 'settings',
    nullWords: THE_MAC_DEFAULT,
    shape: AUDIO_DEVICE_SHAPE,
  },
  outputDevice: {
    kind: 'record',
    label: { 'pt-BR': 'a saída de som do assistente', en: 'the assistant sound output' },
    gateClass: 'free',
    takesEffect: 'now',
    stored: 'settings',
    nullWords: THE_MAC_DEFAULT,
    shape: AUDIO_DEVICE_SHAPE,
  },
  speechRate: {
    kind: 'number',
    label: { 'pt-BR': 'a velocidade da fala', en: 'the speech rate' },
    gateClass: 'free',
    takesEffect: 'next_sentence',
    stored: 'settings',
    step: SPEECH_RATE_STEP,
    spokenNumber: AS_PERCENT,
  },
  projectRequestDelayMs: {
    kind: 'number',
    label: {
      'pt-BR': 'a espera antes de um pedido falado ir para a conversa do projeto',
      en: 'the wait before a spoken request goes to the project conversation',
    },
    gateClass: 'free',
    takesEffect: 'now',
    stored: 'settings',
    step: PROJECT_REQUEST_DELAY_STEP_MS,
    spokenNumber: IN_SECONDS,
  },
  reviewBeforeSending: {
    kind: 'switch',
    label: {
      'pt-BR': 'revisar antes de enviar o pedido falado',
      en: 'reviewing a spoken request before sending it',
    },
    gateClass: 'free',
    takesEffect: 'now',
    stored: 'settings',
  },
  listeningHours: {
    kind: 'record',
    label: { 'pt-BR': 'o horário de escuta', en: 'the listening hours' },
    gateClass: 'checked',
    takesEffect: 'now',
    stored: 'settings',
    shape: 'an object {enabled, start "HH:MM", end "HH:MM", days [0-6, 0 is Sunday]}',
  },
  teamsSending: {
    kind: 'switch',
    label: { 'pt-BR': 'o envio no Teams', en: 'sending on Teams' },
    gateClass: 'authorize',
    narrowing: TURNING_OFF,
    takesEffect: 'now',
    stored: 'settings',
  },
  nameWatermark: {
    kind: 'switch',
    label: { 'pt-BR': 'o nome ao fundo', en: 'the name in the background' },
    gateClass: 'free',
    takesEffect: 'now',
    stored: 'settings',
  },
  color: {
    kind: 'text',
    label: { 'pt-BR': 'a cor da linha', en: 'the line color' },
    gateClass: 'free',
    takesEffect: 'now',
    stored: 'identity',
    nullWords: THE_DEFAULT,
  },
  effort: {
    kind: 'choice',
    label: { 'pt-BR': 'o esforço', en: 'the effort' },
    gateClass: 'checked',
    takesEffect: 'next_turn',
    stored: 'settings',
    nullWords: THE_DEFAULT,
  },
  answerLanguage: {
    kind: 'choice',
    label: { 'pt-BR': 'a língua das respostas', en: 'the answer language' },
    gateClass: 'free',
    takesEffect: 'restarts_session',
    stored: 'settings',
    choiceWords: {
      voice: { 'pt-BR': 'a da voz', en: 'the voice’s' },
      'pt-BR': { 'pt-BR': 'português', en: 'Portuguese' },
      en: { 'pt-BR': 'inglês', en: 'English' },
    },
  },
  allowedConnectors: {
    kind: 'list',
    label: { 'pt-BR': 'os conectores liberados', en: 'the allowed connectors' },
    gateClass: 'authorize',
    narrowing: REMOVING_NAMES,
    takesEffect: 'restarts_session',
    stored: 'settings',
    nullWords: EVERY_CONNECTED,
  },
  allowedMcpServers: {
    kind: 'list',
    label: { 'pt-BR': 'os servidores MCP liberados', en: 'the allowed MCP servers' },
    gateClass: 'authorize',
    narrowing: REMOVING_NAMES,
    takesEffect: 'restarts_session',
    stored: 'settings',
    nullWords: EVERY_CONNECTED,
  },
  claudeInChrome: {
    kind: 'switch',
    label: { 'pt-BR': 'o Claude in Chrome', en: 'Claude in Chrome' },
    gateClass: 'authorize',
    narrowing: TURNING_OFF,
    takesEffect: 'restarts_session',
    stored: 'settings',
  },
  autonomy: {
    kind: 'choice',
    label: { 'pt-BR': 'o modo de agir', en: 'the mode of acting' },
    gateClass: 'authorize',
    narrowing: {
      applies: (_before, after) => after === 'manual',
      described: 'going back to manual is free',
    },
    takesEffect: 'now',
    stored: 'settings',
    choiceWords: {
      auto: { 'pt-BR': 'automático', en: 'automatic' },
      manual: { 'pt-BR': 'manual', en: 'manual' },
    },
  },
  secretFiles: {
    kind: 'record',
    label: { 'pt-BR': 'a leitura dos arquivos de segredo', en: 'reading the secret files' },
    gateClass: 'authorize',
    narrowing: {
      applies: (before, after) => !grantsReading(before, after),
      described: 'a change that grants no new reading is free',
    },
    takesEffect: 'now',
    stored: 'settings',
    shape: 'an object of project to "names" or "read"',
  },
});

export function isSettingKey(key: string): key is AssistantSettingKey {
  return Object.hasOwn(SETTINGS, key);
}

export function isValidSettingValue(key: AssistantSettingKey, value: unknown): boolean {
  return assistantSettingSchemas[key].safeParse(value).success;
}

export interface SettingTransition {
  key: AssistantSettingKey;
  before: unknown;
  after: unknown;
}

export function settingClassOf({ key, before, after }: SettingTransition): SettingClass {
  const entry = SETTINGS[key];
  return entry.narrowing?.applies(before, after) === true ? 'free' : entry.gateClass;
}

export interface SettingRange {
  kind: SettingKind;
  nullable: boolean;
  options?: readonly string[];
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  mostItems?: number;
}

function mostItemsOf(schema: z.ZodArray): number | undefined {
  for (const found of schema._zod.def.checks ?? []) {
    const definition = found._zod.def as { check?: string; maximum?: number };
    if (definition.check === 'max_length') return definition.maximum;
  }
  return undefined;
}

export function settingRange(key: AssistantSettingKey): SettingRange {
  const entry = SETTINGS[key];
  const declared: z.ZodType = assistantSettingSchemas[key];
  const nullable = declared instanceof z.ZodNullable;
  const schema: unknown = declared instanceof z.ZodNullable ? declared.unwrap() : declared;
  const range: SettingRange = { kind: entry.kind, nullable };
  if (schema instanceof z.ZodEnum) return { ...range, options: schema.options as string[] };
  if (schema instanceof z.ZodNumber) {
    return {
      ...range,
      ...(schema.minValue === null ? {} : { min: schema.minValue }),
      ...(schema.maxValue === null ? {} : { max: schema.maxValue }),
      ...(entry.step === undefined ? {} : { step: entry.step }),
      ...(schema.format === 'safeint' ? { integer: true } : {}),
    };
  }
  if (schema instanceof z.ZodArray) {
    const most = mostItemsOf(schema);
    return most === undefined ? range : { ...range, mostItems: most };
  }
  return range;
}

function numberText(value: number): string {
  return String(Number(value.toFixed(4)));
}

function settingAccepts(key: AssistantSettingKey): string {
  const range = settingRange(key);
  const orNull = range.nullable ? ', or null for the default' : '';
  if (range.options !== undefined) return `one of ${range.options.join(', ')}${orNull}`;
  if (range.min !== undefined && range.max !== undefined) {
    const step = range.step === undefined ? '' : `, in steps of ${numberText(range.step)}`;
    return `a number from ${numberText(range.min)} to ${numberText(range.max)}${step}${orNull}`;
  }
  if (range.kind === 'switch') return 'true or false';
  if (range.kind === 'list') {
    const most = range.mostItems === undefined ? '' : ` (at most ${String(range.mostItems)})`;
    return `a list of texts${most}${orNull}`;
  }
  if (range.kind === 'record') return SETTINGS[key].shape ?? 'an object';
  if (range.kind === 'path') return `a file path${orNull}`;
  return `a text${orNull}`;
}

export function settingRangeSentence(key: AssistantSettingKey): string {
  return `${key} accepts ${settingAccepts(key)}.`;
}

function shown(value: unknown): string {
  if (typeof value === 'string') return `“${value}”`;
  if (typeof value === 'boolean') return value ? 'ligado' : 'desligado';
  return canonicalJson(value);
}

export function settingSummary({ key, before, after }: SettingTransition): string {
  return `Mudar ${SETTINGS[key].label['pt-BR']}: de ${shown(before)} para ${shown(after)}`;
}

export function settingTargetSummary(key: string, after: unknown): string {
  if (!isSettingKey(key)) return `Mudar o ajuste ${key}`;
  return `Mudar ${SETTINGS[key].label['pt-BR']} para ${shown(after)}`;
}

const SWITCH_WORDS: Readonly<Record<SpeechLanguage, { on: string; off: string }>> = {
  'pt-BR': { on: 'ligado', off: 'desligado' },
  en: { on: 'on', off: 'off' },
};

interface SpokenSettingValue<T> {
  entry: SettingEntry;
  value: T;
  language: SpeechLanguage;
}

function spokenNumber({ entry, value, language }: SpokenSettingValue<number>): string {
  const spoken = entry.spokenNumber;
  if (spoken === undefined) return numberText(value);
  const scaled = numberText(value * spoken.scale);
  const written = language === 'pt-BR' ? scaled.replace('.', ',') : scaled;
  return `${written} ${spoken.unit[language]}`;
}

function spokenValue({ entry, value, language }: SpokenSettingValue<unknown>): string | null {
  if (value === null) return entry.nullWords?.[language] ?? null;
  if (entry.kind === 'path' || entry.kind === 'record') return null;
  if (typeof value === 'boolean') {
    return value ? SWITCH_WORDS[language].on : SWITCH_WORDS[language].off;
  }
  if (typeof value === 'number') return spokenNumber({ entry, value, language });
  if (typeof value === 'string') {
    const choice = entry.choiceWords?.[value];
    return choice === undefined ? spokenText(value, language) : choice[language];
  }
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return spokenText(value.join(', '), language);
  }
  return null;
}

export interface SettingTarget {
  key: string;
  after: unknown;
}

export function settingSpoken(key: string, after: unknown): string {
  return settingSpokenIn('pt-BR', { key, after });
}

export function settingSpokenIn(language: SpeechLanguage, { key, after }: SettingTarget): string {
  if (!isSettingKey(key)) {
    return speakable(
      language === 'en' ? `Change the setting ${key}` : `Mudar o ajuste ${key}`,
      language,
    );
  }
  const entry = SETTINGS[key];
  const value = spokenValue({ entry, value: after, language });
  const change = language === 'en' ? `Change ${entry.label.en}` : `Mudar ${entry.label['pt-BR']}`;
  const to = language === 'en' ? 'to' : 'para';
  return speakable(value === null ? change : `${change} ${to} ${value}`, language);
}

const EFFECT_SENTENCES: Readonly<Record<SettingEffect, string>> = {
  now: 'It takes effect now.',
  next_sentence: 'It takes effect from your next sentence.',
  next_turn: 'It takes effect from the next turn.',
  restarts_session:
    'Your session restarts after this turn ends, and the conversation continues where it was.',
  next_start: 'It takes effect the next time the service starts.',
};

const LANGUAGE_NAMES: Words = { 'pt-BR': 'Brazilian Portuguese', en: 'English' };

export interface SettingChanged {
  key: AssistantSettingKey;
  before: unknown;
  after: unknown;
  languageBefore: SpeechLanguage;
  languageAfter: SpeechLanguage;
}

export function settingChangedText(change: SettingChanged): string {
  const { key, before, after, languageBefore, languageAfter } = change;
  const entry = SETTINGS[key];
  const sentences = [
    `Changed ${key} from ${listedValue(key, before)} to ${listedValue(key, after)}.`,
    EFFECT_SENTENCES[entry.takesEffect],
  ];
  if (languageBefore !== languageAfter) {
    const language = LANGUAGE_NAMES[languageAfter];
    sentences.push(`The answer language is now ${language}: say the confirmation in ${language}.`);
    if (entry.takesEffect !== 'restarts_session') {
      sentences.push(EFFECT_SENTENCES.restarts_session);
    }
  }
  return sentences.join(' ');
}

const CLASS_TEXT: Readonly<Record<SettingClass, string>> = {
  free: 'free',
  checked: 'checked against what the person said',
  authorize: 'asks the person every time',
};

const PERSONA_OPENING_CHARS = 60;

function listedValue(key: AssistantSettingKey, value: unknown): string {
  if (key === 'personaText' && typeof value === 'string') {
    const opening = value.split('\n').find((line) => line.trim() !== '') ?? '';
    return `${String(value.length)} characters starting “${opening.slice(0, PERSONA_OPENING_CHARS)}”`;
  }
  return canonicalJson(value ?? null);
}

function settingLine(key: AssistantSettingKey, value: unknown): string {
  const entry = SETTINGS[key];
  const gate =
    entry.narrowing === undefined
      ? CLASS_TEXT[entry.gateClass]
      : `${CLASS_TEXT[entry.gateClass]}; ${entry.narrowing.described}`;
  return [
    `- ${key} (${entry.label.en}) = ${listedValue(key, value)}`,
    `  accepts ${settingAccepts(key)}; gate: ${gate}; takes effect: ${entry.takesEffect.replaceAll('_', ' ')}`,
  ].join('\n');
}

export interface SettingsListInput {
  values: (key: AssistantSettingKey) => unknown;
  voices: readonly { id: string; label: string; language: string; installed: boolean }[] | null;
  models: readonly { id: string; label: string; effortLevels: readonly string[] }[] | null;
  only?: AssistantSettingKey;
}

export function settingsListText(input: SettingsListInput): string {
  const keys =
    input.only === undefined ? (Object.keys(SETTINGS) as AssistantSettingKey[]) : [input.only];
  const lines = keys.map((key) => settingLine(key, input.values(key)));
  if (keys.includes('voice') && input.voices !== null) {
    lines.push(
      'Voices (id, name, language, installed):',
      ...input.voices.map(
        (voice) =>
          `- ${voice.id}, ${voice.label}, ${voice.language}, ${voice.installed ? 'installed' : 'not installed'}`,
      ),
    );
  }
  if ((keys.includes('model') || keys.includes('effort')) && input.models !== null) {
    lines.push(
      'Models of the account (id, name, effort levels):',
      ...input.models.map(
        (model) => `- ${model.id}, ${model.label}, ${model.effortLevels.join('/') || 'none'}`,
      ),
    );
  }
  return lines.join('\n');
}
