import { describe, expect, it } from 'vitest';
import { settingsBodySchema } from './api.ts';
import {
  assistantSettingSchemas,
  assistantSettingsOf,
  assistantSettingsSchema,
  DEFAULT_ASSISTANT_SETTINGS,
  LEVELS_BAND_COUNT,
  levelsFrameSchema,
  phraseWithName,
  ROOT_ASSISTANT_ID,
  speaksAloud,
  wakePhrasesOf,
  withAssistantPatch,
} from './assistant.ts';
import { parseEnvelope } from './events.ts';
import { workspaceSettingsSchema } from './model.ts';

const OTHER_NAME = 'Case';

describe('the settings of the assistant', () => {
  it('settings without the assistant read with the defaults', () => {
    expect(assistantSettingsOf({})).toEqual(DEFAULT_ASSISTANT_SETTINGS);
  });

  it('the wait after the person stops speaking starts at a second and stays from 400 ms to 3 s', () => {
    expect(DEFAULT_ASSISTANT_SETTINGS.endOfSpeechMs).toBe(1000);
    expect(assistantSettingSchemas.endOfSpeechMs.safeParse(399).success).toBe(false);
    expect(assistantSettingSchemas.endOfSpeechMs.safeParse(3001).success).toBe(false);
    expect(assistantSettingSchemas.endOfSpeechMs.safeParse(1200).success).toBe(true);
  });

  it('the speech rate starts at 1 and moves from 0.7 to 1.3 in steps of 0.05', () => {
    expect(DEFAULT_ASSISTANT_SETTINGS.speechRate).toBe(1);
    const accepts = (rate: number) => assistantSettingSchemas.speechRate.safeParse(rate).success;
    expect([0.7, 0.85, 1.15, 1.3].map(accepts)).toEqual([true, true, true, true]);
    expect([0.65, 1.35, 1.03].map(accepts)).toEqual([false, false, false]);
  });

  it('a spoken project request waits 3 s by default, from 0 (straight) to 10 s', () => {
    expect(DEFAULT_ASSISTANT_SETTINGS.projectRequestDelayMs).toBe(3000);
    const accepts = (delay: number) =>
      assistantSettingSchemas.projectRequestDelayMs.safeParse(delay).success;
    expect([0, 3000, 10_000].map(accepts)).toEqual([true, true, true]);
    expect([-1, 10_001, 1500.5].map(accepts)).toEqual([false, false, false]);
  });

  it('the call by voice starts off in this phase', () => {
    expect(DEFAULT_ASSISTANT_SETTINGS.wakeByVoice).toBe(false);
  });

  it('a wake phrase is a template with the name inside', () => {
    expect(wakePhrasesOf({ ...DEFAULT_ASSISTANT_SETTINGS, name: OTHER_NAME })).toEqual([
      'ei Case',
      'oi Case',
      'ô Case',
    ]);
  });

  it('a template keeps one space between words whatever the name brings', () => {
    expect(phraseWithName('  ei   {nome} ', 'Case')).toBe('ei Case');
  });

  it('a patch changes only what it carries, and is checked against the contract', () => {
    const changed = withAssistantPatch(DEFAULT_ASSISTANT_SETTINGS, { name: OTHER_NAME });
    expect(changed).toEqual({ ...DEFAULT_ASSISTANT_SETTINGS, name: OTHER_NAME });
    expect(() => withAssistantPatch(DEFAULT_ASSISTANT_SETTINGS, { name: '  ' })).toThrow();
  });

  it('the hours of listening refuse a time that is not on the clock', () => {
    expect(
      assistantSettingsSchema.safeParse({
        ...DEFAULT_ASSISTANT_SETTINGS,
        listeningHours: { ...DEFAULT_ASSISTANT_SETTINGS.listeningHours, start: '25:00' },
      }).success,
    ).toBe(false);
  });

  it('the general settings carry a partial change of the assistant', () => {
    expect(settingsBodySchema.parse({ assistant: { wakeByVoice: true } })).toEqual({
      assistant: { wakeByVoice: true },
    });
  });

  it('the workspace settings keep the assistant they were saved with', () => {
    const assistant = { ...DEFAULT_ASSISTANT_SETTINGS, name: OTHER_NAME };
    expect(workspaceSettingsSchema.parse({ alertsEnabled: true, assistant }).assistant).toEqual(
      assistant,
    );
  });
});

describe('one shape for the settings', () => {
  it('settings stored before the voice volume read with the new parts at their defaults', () => {
    const {
      voiceOn: _on,
      speechVolume: _volume,
      teamsSending: _teams,
      home: _home,
      ...older
    } = DEFAULT_ASSISTANT_SETTINGS;
    expect(assistantSettingsSchema.parse({ ...older, speech: 'voice' })).toEqual(
      DEFAULT_ASSISTANT_SETTINGS,
    );
  });

  it('the old silent mode reads as the voice off', () => {
    const { voiceOn: _on, ...older } = DEFAULT_ASSISTANT_SETTINGS;
    expect(assistantSettingsSchema.parse({ ...older, speech: 'silent' }).voiceOn).toBe(false);
  });

  it('what the assistant can change by itself is every stored setting plus the text and numbers of the persona', () => {
    expect(Object.keys(assistantSettingSchemas).sort()).toEqual(
      [...Object.keys(DEFAULT_ASSISTANT_SETTINGS), 'personaText', 'personaTraits'].sort(),
    );
  });

  it('speaks aloud only with the voice on and some volume', () => {
    expect(speaksAloud({ voiceOn: true, speechVolume: 0.5 })).toBe(true);
    expect(speaksAloud({ voiceOn: false, speechVolume: 0.5 })).toBe(false);
    expect(speaksAloud({ voiceOn: true, speechVolume: 0 })).toBe(false);
  });
});

describe('the events of the assistant', () => {
  it('a caption recorded by the service reads back', () => {
    const caption = {
      id: 'u1',
      role: 'person',
      text: 'oi',
      at: '2026-11-28T12:00:00.000Z',
      voiced: 0,
      cut: false,
      outcome: 'done',
    };
    expect(
      parseEnvelope({
        id: 1,
        at: caption.at,
        stream: 'assistant',
        type: 'assistant.caption',
        payload: { caption },
      }).payload,
    ).toEqual({ caption: { ...caption, assistantId: ROOT_ASSISTANT_ID } });
  });
});

describe('the frame of the sound levels', () => {
  const bands = Array.from({ length: LEVELS_BAND_COUNT }, (_, band) => band / LEVELS_BAND_COUNT);

  it('carries the spectrum as two lists of 24 bands, or none', () => {
    expect(
      levelsFrameSchema.safeParse({
        input: 0.1,
        output: 0,
        inputBands: bands,
        outputBands: bands,
        at: 1,
      }).success,
    ).toBe(true);
    expect(levelsFrameSchema.safeParse({ input: 0.1, output: 0, at: 1 }).success).toBe(true);
    expect(
      levelsFrameSchema.safeParse({ input: 0.1, output: 0, inputBands: [], at: 1 }).success,
    ).toBe(true);
  });

  it('refuses a spectrum of another length or outside 0 to 1', () => {
    expect(
      levelsFrameSchema.safeParse({ input: 0, output: 0, inputBands: bands.slice(1), at: 1 })
        .success,
    ).toBe(false);
    expect(
      levelsFrameSchema.safeParse({ input: 0, output: 0, outputBands: bands.map(() => 2), at: 1 })
        .success,
    ).toBe(false);
  });
});
