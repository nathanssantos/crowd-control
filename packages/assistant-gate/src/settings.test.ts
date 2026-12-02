import {
  type AssistantSettingKey,
  assistantSettingSchemas,
  EFFORT_LEVELS,
  FASTEST_SPEECH_RATE,
  identityPatchSchema,
  LONGEST_PROJECT_REQUEST_DELAY_MS,
  PROJECT_REQUEST_DELAY_STEP_MS,
  SLOWEST_SPEECH_RATE,
  SPEECH_RATE_STEP,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { ScreenOutcome } from './gate.ts';
import {
  type SettingKind,
  SETTINGS,
  settingChangedText,
  settingClassOf,
  settingRange,
  settingSpokenIn,
  settingsListText,
} from './settings.ts';
import { createHarness } from './testing/harness.ts';

const SETTING_KEYS = Object.keys(assistantSettingSchemas) as AssistantSettingKey[];

const SCHEMA_TYPES_OF_KIND: Readonly<Record<SettingKind, readonly string[]>> = {
  choice: ['enum'],
  number: ['number'],
  switch: ['boolean'],
  text: ['string'],
  list: ['array'],
  path: ['string'],
  record: ['object', 'record'],
};

function schemaType(key: AssistantSettingKey): string {
  const definition = assistantSettingSchemas[key]._zod.def as {
    type: string;
    innerType?: { _zod: { def: { type: string } } };
  };
  return definition.type === 'nullable'
    ? (definition.innerType?._zod.def.type ?? 'unknown')
    : definition.type;
}

function classOf(outcome: ScreenOutcome): string {
  if (outcome.verdict === 'run') return outcome.gateClass;
  if (outcome.verdict === 'held') return outcome.item.gateClass;
  return outcome.verdict;
}

const FINAL_TABLE: readonly [AssistantSettingKey, string][] = [
  ['voice', 'free'],
  ['answerLanguage', 'free'],
  ['speechRate', 'free'],
  ['speechVolume', 'free'],
  ['inputDevice', 'free'],
  ['outputDevice', 'free'],
  ['voiceOn', 'free'],
  ['color', 'free'],
  ['endOfSpeechMs', 'free'],
  ['projectRequestDelayMs', 'free'],
  ['reviewBeforeSending', 'free'],
  ['conversationIdleSeconds', 'free'],
  ['nameWatermark', 'free'],
  ['model', 'checked'],
  ['effort', 'checked'],
  ['name', 'checked'],
  ['wakeByVoice', 'checked'],
  ['wakePhrases', 'checked'],
  ['stopPhrases', 'checked'],
  ['closingPhrases', 'checked'],
  ['listeningHours', 'checked'],
  ['personaTraits', 'checked'],
  ['autonomy', 'authorize'],
  ['allowedConnectors', 'authorize'],
  ['allowedMcpServers', 'authorize'],
  ['teamsSending', 'authorize'],
  ['claudeInChrome', 'authorize'],
  ['secretFiles', 'authorize'],
  ['home', 'authorize'],
  ['personaPath', 'authorize'],
  ['personaText', 'authorize'],
];

describe('the settings registry', () => {
  it('has exactly one entry for every setting the protocol declares, and nothing else', () => {
    expect(Object.keys(SETTINGS).sort()).toEqual([...SETTING_KEYS].sort());
  });

  it.each(SETTING_KEYS)('%s declares a kind that its schema accepts', (key) => {
    expect(SCHEMA_TYPES_OF_KIND[SETTINGS[key].kind]).toContain(schemaType(key));
  });

  it('keeps in the identity file exactly the settings the identity patch accepts', () => {
    const inIdentity = SETTING_KEYS.filter((key) => SETTINGS[key].stored === 'identity');
    expect(inIdentity.toSorted()).toEqual(Object.keys(identityPatchSchema.shape).toSorted());
  });

  it.each(SETTING_KEYS.filter((key) => SETTINGS[key].kind === 'record'))(
    '%s, an object, says its shape',
    (key) => {
      expect(SETTINGS[key].shape).toBeDefined();
    },
  );

  it('takes the ranges from the protocol schema', () => {
    expect(settingRange('speechRate')).toMatchObject({
      min: SLOWEST_SPEECH_RATE,
      max: FASTEST_SPEECH_RATE,
      step: SPEECH_RATE_STEP,
    });
    expect(settingRange('projectRequestDelayMs')).toMatchObject({
      min: 0,
      max: LONGEST_PROJECT_REQUEST_DELAY_MS,
      step: PROJECT_REQUEST_DELAY_STEP_MS,
    });
    expect(settingRange('effort')).toMatchObject({ nullable: true, options: EFFORT_LEVELS });
  });

  it.each(FINAL_TABLE)('%s has the class %s', (key, gateClass) => {
    expect(SETTINGS[key].gateClass).toBe(gateClass);
  });

  it('lists every setting in the final table', () => {
    expect(FINAL_TABLE.map(([key]) => key).sort()).toEqual([...SETTING_KEYS].sort());
  });

  it.each([
    ['autonomy', 'auto', 'manual'],
    ['allowedConnectors', ['gmail', 'slack'], ['gmail']],
    ['allowedMcpServers', null, ['notes']],
    ['teamsSending', true, false],
    ['claudeInChrome', true, false],
    ['wakeByVoice', true, false],
    ['secretFiles', { shop: 'read' }, { shop: 'names' }],
  ] as const)('narrowing %s is free', (key, before, after) => {
    expect(settingClassOf({ key, before, after })).toBe('free');
    expect(settingClassOf({ key, before: after, after: before })).not.toBe('free');
  });
});

describe('the gate decides a setting change by its class', () => {
  it.each(FINAL_TABLE.filter(([, gateClass]) => gateClass === 'authorize'))(
    '%s asks the person even in automatic mode with a checker that allows',
    async (key) => {
      const harness = createHarness({
        checker: 'allow',
        settings: { autonomy: 'auto', allowedConnectors: [], allowedMcpServers: [] },
      });
      const value = key === 'autonomy' ? 'auto' : sampleValue(key);
      const outcome = await harness.screen('setting_change', { key, value });
      expect(classOf(outcome)).toBe('authorize');
      expect(harness.checker.calls).toHaveLength(0);
    },
  );

  it.each(FINAL_TABLE.filter(([, gateClass]) => gateClass === 'checked'))(
    '%s runs after the checker in automatic mode',
    async (key) => {
      const harness = createHarness({ checker: 'allow', settings: { autonomy: 'auto' } });
      const outcome = await harness.screen('setting_change', { key, value: sampleValue(key) });
      expect(classOf(outcome)).toBe('checked');
      expect(harness.checker.calls[0]?.call.summary).toContain(SETTINGS[key].label['pt-BR']);
    },
  );

  it('a checked setting the checker doubts waits for the person', async () => {
    const harness = createHarness({ checker: 'ask', settings: { autonomy: 'auto' } });
    const outcome = await harness.screen('setting_change', { key: 'name', value: 'Outro' });
    expect(classOf(outcome)).toBe('authorize');
  });

  it.each(FINAL_TABLE.filter(([, gateClass]) => gateClass === 'free'))(
    '%s runs free even in manual mode',
    async (key) => {
      const harness = createHarness({ settings: { autonomy: 'manual' } });
      const outcome = await harness.screen('setting_change', { key, value: sampleValue(key) });
      expect(classOf(outcome)).toBe('free');
    },
  );

  it('a value out of range is refused with the range, never moved into it', async () => {
    const harness = createHarness();
    const outcome = await harness.screen('setting_change', { key: 'speechRate', value: 2 });
    expect(outcome).toEqual({
      verdict: 'refused',
      reason: 'invalid_input',
      detail: `speechRate accepts a number from ${String(SLOWEST_SPEECH_RATE)} to ${String(FASTEST_SPEECH_RATE)}, in steps of ${String(SPEECH_RATE_STEP)}.`,
    });
  });

  it('looking at the settings is free', async () => {
    const harness = createHarness({ settings: { autonomy: 'manual' } });
    expect(classOf(await harness.screen('settings_list', {}))).toBe('free');
  });
});

describe('how a change is said', () => {
  it.each([
    ['speechRate', 0.9, 'pt-BR', 'Mudar a velocidade da fala para 90 por cento'],
    ['speechRate', 0.9, 'en', 'Change the speech rate to 90 percent'],
    [
      'endOfSpeechMs',
      1500,
      'pt-BR',
      'Mudar a espera depois que você para de falar para 1,5 segundos',
    ],
    ['autonomy', 'auto', 'en', 'Change the mode of acting to automatic'],
    ['answerLanguage', 'en', 'pt-BR', 'Mudar a língua das respostas para inglês'],
    ['effort', null, 'en', 'Change the effort to the default'],
    ['home', '/Users/x/casa', 'pt-BR', 'Mudar a pasta da casa'],
  ] as const)('%s to %s in %s', (key, value, language, sentence) => {
    expect(settingSpokenIn(language, { key, after: value })).toBe(sentence);
  });

  it('the answer carries the previous value, so the brain can go back to it', () => {
    expect(
      settingChangedText({
        key: 'speechRate',
        before: 1,
        after: 0.9,
        languageBefore: 'pt-BR',
        languageAfter: 'pt-BR',
      }),
    ).toBe('Changed speechRate from 1 to 0.9. It takes effect from your next sentence.');
  });

  it('a voice that changes the answer language says to confirm in the new language', () => {
    const text = settingChangedText({
      key: 'voice',
      before: 'pf_dora',
      after: 'am_adam',
      languageBefore: 'pt-BR',
      languageAfter: 'en',
    });
    expect(text).toContain('from "pf_dora" to "am_adam"');
    expect(text).toContain('say the confirmation in English');
    expect(text).toContain('restarts after this turn ends');
  });
});

describe('the settings list', () => {
  const values: Partial<Record<AssistantSettingKey, unknown>> = {
    speechRate: 1,
    voice: 'pf_dora',
    model: 'opus',
    personaText: 'Você é {nome}.\nMais texto.',
  };
  const listed = settingsListText({
    values: (key) => values[key] ?? null,
    voices: [
      { id: 'pf_dora', label: 'Dora', language: 'pt-BR', installed: true },
      { id: 'am_adam', label: 'Adam', language: 'en-US', installed: false },
    ],
    models: [{ id: 'opus', label: 'Opus', effortLevels: ['low', 'high'] }],
  });

  it('gives every setting with its value, what it accepts, its class and when it applies', () => {
    for (const key of SETTING_KEYS) expect(listed).toContain(`- ${key} (`);
    expect(listed).toContain(
      `- speechRate (the speech rate) = 1\n  accepts a number from ${String(SLOWEST_SPEECH_RATE)} to ${String(FASTEST_SPEECH_RATE)}, in steps of ${String(SPEECH_RATE_STEP)}; gate: free; takes effect: next sentence`,
    );
    expect(listed).toContain('gate: asks the person every time; going back to manual is free');
  });

  it('gives the voices with their language and whether they are installed, and the models', () => {
    expect(listed).toContain('- am_adam, Adam, en-US, not installed');
    expect(listed).toContain('- opus, Opus, low/high');
  });

  it('shows the persona text by its size and opening, not whole', () => {
    expect(listed).toContain(
      'personaText (the persona text) = 26 characters starting “Você é {nome}.”',
    );
  });

  it('can be asked for one setting', () => {
    const one = settingsListText({ values: () => 1, voices: [], models: [], only: 'speechRate' });
    expect(one.split('\n')).toHaveLength(2);
  });
});

function sampleValue(key: AssistantSettingKey): unknown {
  const samples: Readonly<Record<AssistantSettingKey, unknown>> = {
    name: 'Outro',
    wakeByVoice: true,
    wakePhrases: ['ei {nome}'],
    stopPhrases: ['chega'],
    closingPhrases: ['tchau'],
    conversationIdleSeconds: 60,
    endOfSpeechMs: 1200,
    home: '/casa',
    personaPath: '/casa/persona.md',
    personaText: 'Outro texto',
    personaTraits: { humor: 50 },
    model: 'sonnet',
    voice: 'am_adam',
    voiceOn: false,
    speechVolume: 0.5,
    inputDevice: { id: 'usb-mic', name: 'Desk Microphone' },
    outputDevice: null,
    speechRate: 1.1,
    projectRequestDelayMs: 2000,
    reviewBeforeSending: true,
    listeningHours: { enabled: true, start: '08:00', end: '18:00', days: [1, 2, 3, 4, 5] },
    teamsSending: true,
    color: '#123456',
    nameWatermark: true,
    effort: 'low',
    answerLanguage: 'en',
    allowedConnectors: ['gmail'],
    allowedMcpServers: ['notes'],
    claudeInChrome: true,
    autonomy: 'manual',
    secretFiles: { shop: 'read' },
  };
  return samples[key];
}
