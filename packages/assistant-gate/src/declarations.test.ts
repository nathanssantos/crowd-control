import { assistantToolInputSchemas, type AssistantToolName } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  CLAUDE_IN_CHROME_SERVER,
  CLAUDE_IN_CHROME_TOOLS,
  containsCardNumber,
  hostOf,
  TOOL_DECLARATIONS,
} from './declarations.ts';
import { SAMPLE_INPUTS, tool } from './testing/harness.ts';

const TOOL_NAMES = Object.keys(assistantToolInputSchemas) as AssistantToolName[];

describe('tool declarations', () => {
  it('every tool of the contract and of the Chrome table has a declaration, and nothing else', () => {
    const chrome = Object.keys(CLAUDE_IN_CHROME_TOOLS).map(
      (name) => `mcp__${CLAUDE_IN_CHROME_SERVER}__${name}`,
    );
    expect([...TOOL_DECLARATIONS.keys()].sort()).toEqual(
      ['ToolSearch', ...TOOL_NAMES.map(tool), ...chrome].sort(),
    );
  });

  it.each(Object.keys(CLAUDE_IN_CHROME_TOOLS))('the Chrome tool %s has a summary', (name) => {
    const declaration = TOOL_DECLARATIONS.get(`mcp__${CLAUDE_IN_CHROME_SERVER}__${name}`)!;
    expect(declaration.summarize({ action: 'x' }).length).toBeGreaterThan(0);
  });

  it.each(TOOL_NAMES)('%s has a short summary for the read-out', (name) => {
    const declaration = TOOL_DECLARATIONS.get(tool(name))!;
    const input = declaration.parse(SAMPLE_INPUTS[name])!;
    expect(declaration.summarize(input).length).toBeGreaterThan(0);
  });

  it('the summary of a recoverable delete says it goes to the trash', () => {
    const declaration = TOOL_DECLARATIONS.get(tool('delete'))!;
    expect(declaration.summarize({ target: 'branch', recoverable: true })).toBe(
      'Mandar branch para a lixeira',
    );
  });

  it('the host of an address ignores the user part and the port', () => {
    expect(hostOf('https://user@Teams.Microsoft.com:443/x')).toBe('teams.microsoft.com');
  });

  it('a card number is found with spaces or dashes, and only when it passes the check', () => {
    expect(containsCardNumber('cartão 5555-5555-5555-4444 ok')).toBe(true);
    expect(containsCardNumber('pedido 1234 5678 9012 3456')).toBe(false);
  });
});
