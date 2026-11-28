import { ASSISTANT_NAME_PLACEHOLDER, type PersonaProblem } from '@crowd-control/protocol';
import type { PersonaForTurn } from './ports.ts';

export const DEFAULT_PERSONA_FILE = new URL('./default-persona.md', import.meta.url);

const HEADER_FENCE = '---';
const SETTINGS = { honestidade: 'honesty', humor: 'humor' } as const;
type SettingName = keyof typeof SETTINGS;
const HONESTY_PLACEHOLDER = '{honestidade}';
const HUMOR_PLACEHOLDER = '{humor}';
const WHOLE = 100;

export interface Persona {
  honesty: number;
  humor: number;
  text: string;
}

export type PersonaReading =
  { ok: true; persona: Persona } | { ok: false; problem: PersonaProblem };

function failed(line: number, problem: PersonaProblem['problem'], setting: string | null = null) {
  return { ok: false as const, problem: { line, problem, setting } };
}

function isSetting(name: string): name is SettingName {
  return Object.hasOwn(SETTINGS, name);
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
  for (let index = opening + 1; index < closing; index += 1) {
    const line = (lines[index] ?? '').trim();
    if (line === '') continue;
    const match = /^([^:]+):(.*)$/u.exec(line);
    if (!match) return failed(index + 1, 'not_a_setting');
    const name = (match[1] ?? '').trim().toLowerCase();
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
  return { ok: true, persona: { honesty, humor, text } };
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
