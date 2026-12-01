import { describe, expect, it } from 'vitest';
import { conversationLanguageOf, voicedSessionGuidance } from './terminal-prompts.ts';

describe('the language a session talks to the person in, from the selected voice', () => {
  it('comes from the language letter of a Kokoro voice', () => {
    expect(conversationLanguageOf('af_heart')).toBe('English');
    expect(conversationLanguageOf('bm_george')).toBe('English');
    expect(conversationLanguageOf('pm_alex')).toBe('Brazilian Portuguese');
    expect(conversationLanguageOf('ef_dora')).toBe('Spanish');
    expect(conversationLanguageOf('ff_siwis')).toBe('French');
    expect(conversationLanguageOf('zf_xiaobei')).toBe('Mandarin Chinese');
  });

  it('is unknown for a voice it cannot read, and then the session answers in the language of the person', () => {
    expect(conversationLanguageOf('qf_nobody')).toBeNull();
    expect(conversationLanguageOf('narrator')).toBeNull();
    expect(voicedSessionGuidance({ name: 'Vega', language: null })).toContain('in their language');
  });

  it('takes precedence over other instructions only for talking to the person, never for text meant for others', () => {
    const guidance = voicedSessionGuidance({ name: 'Vega', language: 'English' });
    expect(guidance).toContain('While Vega is active, talk to the person in English');
    expect(guidance).toContain('even if other instructions set another language');
    expect(guidance).toContain('keep following the rules of the project');
    expect(guidance).toContain('Never use `say`');
  });
});
