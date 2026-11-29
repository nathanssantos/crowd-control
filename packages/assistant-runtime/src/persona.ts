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

export const RUNS_CHOICES = ['service', 'terminal'] as const;
export const CONVERSATION_CHOICES = ['pinned', 'latest', 'new'] as const;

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

function failed(line: number, problem: PersonaProblem['problem'], setting: string | null = null) {
  return { ok: false as const, problem: { line, problem, setting } };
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
  key: IdentityKey,
  value: string,
): AssistantIdentity | null {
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

export function readPersona(source: string): PersonaReading {
  const lines = source.replace(/^\uFEFF/u, '').split(/\r?\n/u);
  const opening = lines.findIndex((line) => line.trim() !== '');
  if (opening === -1 || lines[opening]?.trim() !== HEADER_FENCE) {
    return failed(opening === -1 ? 1 : opening + 1, 'no_header');
  }
  const closing = lines.findIndex((line, index) => index > opening && line.trim() === HEADER_FENCE);
  if (closing === -1) return failed(opening + 1, 'unclosed_header');
  const found: Partial<Record<SettingName, number>> = {};
  const seenIdentity = new Set<string>();
  let identity: AssistantIdentity = {};
  for (let index = opening + 1; index < closing; index += 1) {
    const line = (lines[index] ?? '').trim();
    if (line === '') continue;
    const match = /^([^:]+):(.*)$/u.exec(line);
    if (!match) return failed(index + 1, 'not_a_setting');
    const name = (match[1] ?? '').trim().toLowerCase();
    if (isIdentityKey(name)) {
      if (seenIdentity.has(name)) return failed(index + 1, 'repeated_setting', name);
      seenIdentity.add(name);
      const next = withIdentity(identity, name, (match[2] ?? '').trim());
      if (next === null) return failed(index + 1, 'not_a_choice', name);
      identity = next;
      continue;
    }
    if (!isSetting(name)) return failed(index + 1, 'unknown_setting', name);
    if (found[name] !== undefined) return failed(index + 1, 'repeated_setting', name);
    const written = (match[2] ?? '').trim().replace(/%$/u, '').trim();
    if (!/^\d+$/u.test(written)) return failed(index + 1, 'not_a_number', name);
    const value = Number(written);
    if (value > WHOLE) return failed(index + 1, 'out_of_range', name);
    found[name] = value;
  }
  const honesty = found.honestidade;
  if (honesty === undefined) return failed(closing + 1, 'missing_setting', 'honestidade');
  const humor = found.humor;
  if (humor === undefined) return failed(closing + 1, 'missing_setting', 'humor');
  const text = lines
    .slice(closing + 1)
    .join('\n')
    .trim();
  return { ok: true, persona: { honesty, humor, text, identity } };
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
