import { assistantToolInputSchemas, type AssistantToolName } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  CLAUDE_IN_CHROME_TOOLS,
  CONNECTOR_OVERRIDES,
  connectorDeclarations,
  TOOL_DECLARATIONS,
} from './declarations.ts';
import { answerLanguageOf, voiceLanguage } from './language.ts';
import { settingSpoken, settingSpokenIn } from './settings.ts';
import { createManualHarness, SAMPLE_INPUTS, tool } from './testing/harness.ts';

const PORTUGUESE_WORDS =
  /\b(?:Abrir|Ler|Trazer|Clicar|Digitar|Mandar|Fazer|Apertar|Mudar|Apagar|página|arquivo|sessão|projeto|ações|na|da|para|uma|ligado|desligado)\b/u;
const TOOL_NAMES = Object.keys(assistantToolInputSchemas) as AssistantToolName[];

describe('the answer language', () => {
  it.each([
    ['voice', 'af_heart', 'en'],
    ['voice', 'bm_george', 'en'],
    ['voice', 'pm_alex', 'pt-BR'],
    ['voice', undefined, 'pt-BR'],
    ['en', 'pm_alex', 'en'],
    ['pt-BR', 'af_heart', 'pt-BR'],
    ['something else', 'af_heart', 'en'],
  ])('%s with the voice %s answers in %s', (setting, voice, language) => {
    expect(answerLanguageOf(setting, voice)).toBe(language);
  });

  it('an English voice id starts with a or b', () => {
    expect(voiceLanguage('af_bella')).toBe('en');
    expect(voiceLanguage('pf_dora')).toBe('pt-BR');
    expect(voiceLanguage(42)).toBe('pt-BR');
  });
});

describe('what the service says, in English', () => {
  it.each(TOOL_NAMES)('the assistant tool %s is spoken in English, with no Portuguese', (name) => {
    const declaration = TOOL_DECLARATIONS.get(tool(name))!;
    const english = declaration.speak(SAMPLE_INPUTS[name], 'en');
    expect(english.length).toBeGreaterThan(0);
    expect(english).not.toMatch(PORTUGUESE_WORDS);
  });

  it.each(Object.keys(CLAUDE_IN_CHROME_TOOLS))(
    'the Chrome tool %s is spoken in English',
    (name) => {
      for (const action of ['left_click', 'type', 'key', 'screenshot', 'something_new']) {
        const spoken = TOOL_DECLARATIONS.get(`mcp__claude-in-chrome__${name}`)!.speak(
          { action, text: 'Enter' },
          'en',
        );
        expect(spoken).not.toMatch(PORTUGUESE_WORDS);
      }
    },
  );

  it('a batch, the tool search and a destructive connector are spoken in English', () => {
    const batch = TOOL_DECLARATIONS.get('mcp__claude-in-chrome__browser_batch')!;
    expect(
      batch.speak({ actions: [{ name: 'computer', input: { action: 'left_click' } }] }, 'en'),
    ).toBe('Do 1 actions in Chrome');
    expect(TOOL_DECLARATIONS.get('ToolSearch')!.speak({}, 'en')).toBe('Search for a tool');
    const servers = [
      { name: 'mail', tools: [{ name: 'purge', annotations: { destructive: true } }] },
    ];
    const purge = connectorDeclarations({
      allowed: ['mail'],
      servers,
      overrides: CONNECTOR_OVERRIDES,
    }).get('mcp__mail__purge')!;
    expect(purge.speak({}, 'en')).toBe('Destructive action. mail, purge');
    expect(purge.speak({})).toBe('Ação destrutiva. mail, purge');
  });

  it('a setting change is spoken in English', () => {
    expect(settingSpokenIn('en', { key: 'model', after: 'opus' })).toBe(
      'Change the model to “opus”',
    );
    expect(settingSpokenIn('en', { key: 'teamsSending', after: true })).toBe(
      'Change sending on Teams to on',
    );
    expect(settingSpoken('teamsSending', true)).toBe('Mudar o envio no Teams para ligado');
    expect(settingSpokenIn('en', { key: 'model', after: 123456 })).toBe(
      'Change the model to a number',
    );
  });

  it('a held item is spoken in the answer language of the moment it was proposed', async () => {
    const harness = createManualHarness({
      settings: { voice: 'af_heart', answerLanguage: 'voice' },
    });
    const english = await harness.screen('slack_send');
    expect(english).toMatchObject({
      item: { spoken: 'Send on Slack to #deploys, @revisor: “Subiu a versão”' },
    });
    harness.settings.answerLanguage = 'pt-BR';
    const portuguese = await harness.screen('publish');
    expect(portuguese).toMatchObject({ item: { spoken: 'Publicar relatório no projeto shop' } });
  });

  it('a sensitive typing is spoken in English without the value', async () => {
    const harness = createManualHarness({ settings: { answerLanguage: 'en' } });
    const outcome = await harness.gate.screen(
      {
        toolName: 'mcp__claude-in-chrome__computer',
        input: { action: 'type', text: 'abc', tabId: 1 },
      },
      {
        pageUrl: 'https://x.test',
        field: null,
        seen: { targets: [{ role: 'textbox', name: 'Password', type: 'password' }] },
      },
    );
    expect(outcome).toMatchObject({
      item: { spoken: 'Type the password in the field “Password”' },
    });
  });
});

describe('the voice and the answer language, changed by the brain', () => {
  it.each([
    ['voice', 'af_heart'],
    ['answerLanguage', 'en'],
  ])('changing %s needs no authorization', async (key, value) => {
    const harness = createManualHarness();
    expect(await harness.screen('setting_change', { key, value })).toMatchObject({
      verdict: 'run',
      gateClass: 'free',
    });
  });
});
