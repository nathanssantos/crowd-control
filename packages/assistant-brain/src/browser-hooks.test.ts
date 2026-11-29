import type { HookCallback, Options } from '@anthropic-ai/claude-agent-sdk';
import {
  createAssistantGate,
  createBrowserFacts,
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
  NO_FACTS,
  type ToolCall,
} from '@crowd-control/assistant-gate';
import { describe, expect, it } from 'vitest';
import { assistantSessionOptions } from './brain.ts';
import type { InputRewrite } from './guard.ts';

const TAB = 296160546;
const NAVIGATED = 'Navigated to https://the-internet.herokuapp.com/login';
const READ_PAGE = `link "The Internet: home" [ref_1] href="/"
textbox "Username" [ref_2] type="text"
textbox "Password" [ref_3] type="password"
button [ref_4] type="submit"`;
const TEAMS_TABS = `{"availableTabs":[{"tabId":296160546,"title":"Teams","url":"https://teams.microsoft.com/v2/"}],"selectedTabId":296160546}`;

function session(
  settings: Record<string, unknown> = { autonomy: 'auto' },
  rewrite: InputRewrite = { kind: 'unchanged' },
) {
  const facts = createBrowserFacts();
  const gate = createAssistantGate({
    judge: createScriptedJudge(() => []),
    relay: createScriptedRelay(() => 'no'),
    checker: createScriptedChecker(() => 'allow'),
    settings: { read: (key) => settings[key] },
    record: () => undefined,
    now: () => new Date('2026-11-28T12:00:00.000Z'),
    newId: () => 'item-1',
  });
  const options: Options = assistantSessionOptions({
    dataDirectory: '/data/assistant',
    configDirectory: null,
    model: 'sonnet',
    persona: { name: 'Case', text: '', traits: {} },
    mcpServers: {},
    chrome: true,
    gate,
    factsOf: (call: ToolCall) => Promise.resolve({ ...NO_FACTS, ...facts.factsFor(call) }),
    rewriteInput: () => Promise.resolve(rewrite),
    afterTool: (call, response) => {
      facts.observe(call, response);
      return undefined;
    },
    parentEnvironment: {},
    resume: null,
    persistSession: false,
  });
  const hookOf = (event: 'PreToolUse' | 'PostToolUse'): HookCallback => {
    const hook = options.hooks?.[event]?.[0]?.hooks[0];
    if (!hook) throw new Error(`no ${event} hook`);
    return hook;
  };
  const base = { session_id: 's', transcript_path: '/t', cwd: '/data', tool_use_id: 'toolu_1' };
  const before = (tool: string, input: Record<string, unknown>) =>
    hookOf('PreToolUse')(
      {
        ...base,
        hook_event_name: 'PreToolUse',
        tool_name: `mcp__claude-in-chrome__${tool}`,
        tool_input: { tabId: TAB, ...input },
      },
      'toolu_1',
      { signal: new AbortController().signal },
    );
  const after = (tool: string, input: Record<string, unknown>, text: string) =>
    hookOf('PostToolUse')(
      {
        ...base,
        hook_event_name: 'PostToolUse',
        tool_name: `mcp__claude-in-chrome__${tool}`,
        tool_input: { tabId: TAB, ...input },
        tool_response: [{ type: 'text', text }],
      },
      'toolu_1',
      { signal: new AbortController().signal },
    );
  const ran = async (tool: string, input: Record<string, unknown>, text: string) => {
    await before(tool, input);
    await after(tool, input, text);
  };
  return { gate, before, after, ran };
}

function decision(result: unknown): {
  permissionDecision?: string;
  permissionDecisionReason?: string;
} {
  return (result as { hookSpecificOutput?: Record<string, string> }).hookSpecificOutput ?? {};
}

describe('the browser facts through the session hooks', () => {
  it('a password field typed by ref waits for the person, never for the checker', async () => {
    const { gate, ran, before } = session();
    await ran('navigate', { url: 'https://the-internet.herokuapp.com/login' }, NAVIGATED);
    await ran('read_page', { filter: 'interactive' }, READ_PAGE);
    const answer = decision(await before('form_input', { ref: 'ref_3', value: 'abc' }));
    expect(answer.permissionDecision).toBe('deny');
    expect(answer.permissionDecisionReason).toContain('Held for the person');
    expect(answer.permissionDecisionReason).not.toContain('abc');
    expect(gate.items()).toMatchObject([
      { sensitive: true, spoken: 'Digitar a senha no campo “Password”' },
    ]);
  });

  it('the username typed after a click by ref runs', async () => {
    const { ran, before } = session();
    await ran('navigate', { url: 'https://the-internet.herokuapp.com/login' }, NAVIGATED);
    await ran('read_page', { filter: 'interactive' }, READ_PAGE);
    await ran('computer', { action: 'left_click', ref: 'ref_2' }, 'Clicked');
    expect(
      decision(await before('computer', { action: 'type', text: 'hello' })).permissionDecision,
    ).toBe('allow');
  });

  it('a search costs five calls: navigate, read, click by ref, type, Enter', async () => {
    const { before, after } = session();
    const flow: [string, Record<string, unknown>, string][] = [
      ['navigate', { url: 'https://the-internet.herokuapp.com/login' }, NAVIGATED],
      ['read_page', { filter: 'interactive' }, 'searchbox "Busca" [ref_9] type="search"'],
      ['computer', { action: 'left_click', ref: 'ref_9' }, 'Clicked'],
      ['computer', { action: 'type', text: 'Galãs Feios' }, 'Typed'],
      ['computer', { action: 'key', text: 'Enter' }, 'Pressed'],
    ];
    const answers: (string | undefined)[] = [];
    for (const [tool, input, text] of flow) {
      answers.push(decision(await before(tool, input)).permissionDecision);
      await after(tool, input, text);
    }
    expect(answers).toEqual(['allow', 'allow', 'allow', 'allow', 'allow']);
  });

  it('typing after a click by coordinate is refused with what to do', async () => {
    const { ran, before } = session();
    await ran('navigate', { url: 'https://the-internet.herokuapp.com/login' }, NAVIGATED);
    await ran('computer', { action: 'left_click', coordinate: [500, 300] }, 'Clicked');
    const answer = decision(await before('computer', { action: 'type', text: 'abc' }));
    expect(answer.permissionDecision).toBe('deny');
    expect(answer.permissionDecisionReason).toContain('click the field by its ref');
  });

  it('typing on a Teams tab with sending off is refused', async () => {
    const { ran, before } = session();
    await ran('tabs_context_mcp', {}, TEAMS_TABS);
    await ran('read_page', { filter: 'interactive' }, READ_PAGE);
    await ran('computer', { action: 'left_click', ref: 'ref_2' }, 'Clicked');
    const answer = decision(await before('computer', { action: 'type', text: 'oi' }));
    expect(answer.permissionDecisionReason).toContain('(never)');
  });

  it('typing on a tab whose address is unknown asks for the tab context first', async () => {
    const { ran, before } = session();
    await ran('read_page', { filter: 'interactive' }, READ_PAGE);
    await ran('computer', { action: 'left_click', ref: 'ref_2' }, 'Clicked');
    const answer = decision(await before('computer', { action: 'type', text: 'oi' }));
    expect(answer.permissionDecisionReason).toContain('tabs_context_mcp');
  });

  it('a released call can carry a rewritten input, and a refused rewrite denies it', async () => {
    const rewritten = session(
      { autonomy: 'auto' },
      { kind: 'rewritten', input: { tabId: TAB, x: 1 } },
    );
    const released = (await rewritten.before('computer', { action: 'screenshot' })) as {
      hookSpecificOutput?: Record<string, unknown>;
    };
    expect(released.hookSpecificOutput).toMatchObject({
      permissionDecision: 'allow',
      updatedInput: { tabId: TAB, x: 1 },
    });
    const refused = session({ autonomy: 'auto' }, { kind: 'refused', reason: 'Sem a chave.' });
    expect(decision(await refused.before('computer', { action: 'screenshot' }))).toMatchObject({
      permissionDecision: 'deny',
      permissionDecisionReason: 'Sem a chave.',
    });
  });
});
