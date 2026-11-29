import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PERSONA_FILE, personaForTurn, readPersona } from './persona.ts';

const VALID =
  '---\nhonestidade: 90\nhumor: 75%\n---\n\nVocê é {nome}. Humor {humor}, honestidade {honestidade}.\n';

describe('the persona file', () => {
  it('the header carries the numbers and the text below is the prompt', () => {
    expect(readPersona(VALID)).toEqual({
      ok: true,
      persona: {
        honesty: 90,
        humor: 75,
        text: 'Você é {nome}. Humor {humor}, honestidade {honestidade}.',
        identity: {},
      },
    });
  });

  it('the header of an assistant file also carries who it is', () => {
    const file = [
      '---',
      'name: Hub',
      'wake: ei {nome}, oi {nome}',
      'voice: pm_santa',
      'color: #3ba',
      'model: opus',
      'conversation: latest',
      'runs: terminal',
      'honestidade: 80',
      'humor: 30',
      '---',
      'Você é {nome}.',
    ].join('\n');
    expect(readPersona(file)).toMatchObject({
      ok: true,
      persona: {
        honesty: 80,
        identity: {
          name: 'Hub',
          wakePhrases: ['ei {nome}', 'oi {nome}'],
          voice: 'pm_santa',
          color: '#3ba',
          model: 'opus',
          conversation: 'latest',
          runs: 'terminal',
        },
      },
    });
  });

  it.each([
    ['runs: everywhere', 'runs'],
    ['name:', 'name'],
    ['wake: ,', 'wake'],
  ])('"%s" is not one of the choices, and says where', (line, setting) => {
    expect(readPersona(`---\n${line}\nhonestidade: 90\nhumor: 75\n---\n`)).toEqual({
      ok: false,
      problem: { line: 2, problem: 'not_a_choice', setting },
    });
  });

  it('an identity key written twice says where', () => {
    expect(readPersona('---\nname: A\nname: B\nhonestidade: 90\nhumor: 75\n---\n')).toEqual({
      ok: false,
      problem: { line: 3, problem: 'repeated_setting', setting: 'name' },
    });
  });

  it('the prompt of a turn carries the configured name and the numbers', () => {
    const reading = readPersona(VALID);
    if (!reading.ok) throw new Error('the valid persona did not read');
    expect(personaForTurn(reading.persona, 'Case')).toEqual({
      honesty: 90,
      humor: 75,
      prompt: 'Você é Case. Humor 75, honestidade 90.',
    });
  });

  it.each([
    ['', 1, 'no_header', null],
    ['Você é alguém.', 1, 'no_header', null],
    ['---\nhumor: 75\n', 1, 'unclosed_header', null],
    ['---\nhumor 75\n---\n', 2, 'not_a_setting', null],
    ['---\ncoragem: 75\n---\n', 2, 'unknown_setting', 'coragem'],
    ['---\nhumor: 75\nhumor: 60\n---\n', 3, 'repeated_setting', 'humor'],
    ['---\nhumor: muito\n---\n', 2, 'not_a_number', 'humor'],
    ['---\nhumor: 120\n---\n', 2, 'out_of_range', 'humor'],
    ['---\nhumor: 75\n---\n', 3, 'missing_setting', 'honestidade'],
    ['---\nhonestidade: 90\n---\n', 3, 'missing_setting', 'humor'],
  ])('an invalid header says the line and the problem: %j', (source, line, problem, setting) => {
    expect(readPersona(source)).toEqual({ ok: false, problem: { line, problem, setting } });
  });

  it('blank lines before the header and inside it are fine', () => {
    expect(readPersona('\n\n---\n\nhonestidade: 1\n\nhumor: 2\n---\ntexto').ok).toBe(true);
  });

  it('the default persona that ships with the package reads, with the name as a placeholder', () => {
    const reading = readPersona(readFileSync(DEFAULT_PERSONA_FILE, 'utf8'));
    expect(reading).toMatchObject({ ok: true, persona: { honesty: 90, humor: 75 } });
    expect(reading.ok && reading.persona.text).toContain('Você é {nome}');
  });

  it('the default persona leaves the answer language to the setting', () => {
    const text = readFileSync(DEFAULT_PERSONA_FILE, 'utf8');
    expect(text).toContain('Em uma ou duas frases.');
    expect(text).not.toMatch(/em português|em inglês/iu);
  });
});
