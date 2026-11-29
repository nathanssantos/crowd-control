import { ASSISTANT_NAME_PLACEHOLDER, type PersonaProblem } from '@crowd-control/protocol';
import type { PersonaForTurn } from './ports.ts';

export const DEFAULT_PERSONA_FILE = new URL('./default-persona.md', import.meta.url);

const HEADER_FENCE = '---';
const SETTINGS = { honestidade: 'honesty', humor: 'humor' } as const;
type SettingName = keyof typeof SETTINGS;
export const PERSONA_TRAIT_NAMES = Object.keys(SETTINGS) as readonly SettingName[];
const HONESTY_PLACEHOLDER = '{honestidade}';
const HUMOR_PLACEHOLDER = '{humor}';
const WHOLE = 100;

const RUNS_CHOICES = ['service', 'terminal'] as const;

export interface AssistantIdentity {
  name?: string;
  wakePhrases?: string[];
  voice?: string;
  color?: string;
  model?: string;
  conversation?: string;
  runs?: (typeof RUNS_CHOICES)[number];
}

const IDENTITY_KEYS = ['name', 'wake', 'voice', 'color', 'model', 'conversation', 'runs'] as const;
type IdentityKey = (typeof IDENTITY_KEYS)[number];

export interface Persona {
  honesty: number;
  humor: number;
  text: string;
  identity: AssistantIdentity;
}

export type PersonaReading =
  { ok: true; persona: Persona } | { ok: false; problem: PersonaProblem };

function failed(
  line: number,
  reason: { problem: PersonaProblem['problem']; setting?: string | null },
): { ok: false; problem: PersonaProblem } {
  return {
    ok: false as const,
    problem: { line, problem: reason.problem, setting: reason.setting ?? null },
  };
}

function isSetting(name: string): name is SettingName {
  return Object.hasOwn(SETTINGS, name);
}

function isIdentityKey(name: string): name is IdentityKey {
  return (IDENTITY_KEYS as readonly string[]).includes(name);
}

function isRunsChoice(value: string): value is (typeof RUNS_CHOICES)[number] {
  return (RUNS_CHOICES as readonly string[]).includes(value);
}

function withIdentity(
  identity: AssistantIdentity,
  entry: { key: IdentityKey; value: string },
): AssistantIdentity | null {
  const { key, value } = entry;
  switch (key) {
    case 'wake': {
      const phrases = value
        .split(',')
        .map((phrase) => phrase.trim())
        .filter((phrase) => phrase !== '');
      return phrases.length === 0 ? null : { ...identity, wakePhrases: phrases };
    }
    case 'runs':
      return isRunsChoice(value) ? { ...identity, runs: value } : null;
    default:
      return value === '' ? null : { ...identity, [key]: value };
  }
}

interface HeaderReading {
  found: Partial<Record<SettingName, number>>;
  seenIdentity: Set<string>;
  identity: AssistantIdentity;
}

type LineFailure = ReturnType<typeof failed>;

function readIdentityLine(
  reading: HeaderReading,
  entry: { line: number; key: IdentityKey; value: string },
): LineFailure | null {
  const { line, key, value } = entry;
  if (reading.seenIdentity.has(key))
    return failed(line, { problem: 'repeated_setting', setting: key });
  reading.seenIdentity.add(key);
  const next = withIdentity(reading.identity, { key, value });
  if (next === null) return failed(line, { problem: 'not_a_choice', setting: key });
  reading.identity = next;
  return null;
}

function readSettingLine(
  reading: HeaderReading,
  entry: { line: number; name: string; value: string },
): LineFailure | null {
  const { line, name } = entry;
  if (!isSetting(name)) return failed(line, { problem: 'unknown_setting', setting: name });
  if (reading.found[name] !== undefined) {
    return failed(line, { problem: 'repeated_setting', setting: name });
  }
  const written = entry.value.replace(/%$/u, '').trim();
  if (!/^\d+$/u.test(written)) return failed(line, { problem: 'not_a_number', setting: name });
  const value = Number(written);
  if (value > WHOLE) return failed(line, { problem: 'out_of_range', setting: name });
  reading.found[name] = value;
  return null;
}

function readHeaderLine(
  reading: HeaderReading,
  numbered: { line: number; text: string },
): LineFailure | null {
  const { line } = numbered;
  const text = numbered.text.trim();
  if (text === '') return null;
  const match = /^([^:]+):(.*)$/u.exec(text);
  if (!match) return failed(line, { problem: 'not_a_setting' });
  const name = (match[1] ?? '').trim().toLowerCase();
  const value = (match[2] ?? '').trim();
  if (isIdentityKey(name)) return readIdentityLine(reading, { line, key: name, value });
  return readSettingLine(reading, { line, name, value });
}

export function readPersona(source: string): PersonaReading {
  const lines = source.replace(/^\uFEFF/u, '').split(/\r?\n/u);
  const opening = lines.findIndex((line) => line.trim() !== '');
  if (opening === -1 || lines[opening]?.trim() !== HEADER_FENCE) {
    return failed(opening === -1 ? 1 : opening + 1, { problem: 'no_header' });
  }
  const closing = lines.findIndex((line, index) => index > opening && line.trim() === HEADER_FENCE);
  if (closing === -1) return failed(opening + 1, { problem: 'unclosed_header' });
  const reading: HeaderReading = { found: {}, seenIdentity: new Set(), identity: {} };
  for (let index = opening + 1; index < closing; index += 1) {
    const failure = readHeaderLine(reading, { line: index + 1, text: lines[index] ?? '' });
    if (failure !== null) return failure;
  }
  const honesty = reading.found.honestidade;
  if (honesty === undefined) {
    return failed(closing + 1, { problem: 'missing_setting', setting: 'honestidade' });
  }
  const humor = reading.found.humor;
  if (humor === undefined)
    return failed(closing + 1, { problem: 'missing_setting', setting: 'humor' });
  const text = lines
    .slice(closing + 1)
    .join('\n')
    .trim();
  return { ok: true, persona: { honesty, humor, text, identity: reading.identity } };
}

export function personaForTurn(persona: Persona, name: string): PersonaForTurn {
  return {
    honesty: persona.honesty,
    humor: persona.humor,
    prompt: persona.text
      .replaceAll(ASSISTANT_NAME_PLACEHOLDER, name)
      .replaceAll(HONESTY_PLACEHOLDER, String(persona.honesty))
      .replaceAll(HUMOR_PLACEHOLDER, String(persona.humor)),
  };
}
