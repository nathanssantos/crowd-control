import { ASSISTANT_TOOL_SERVER, assistantToolInputSchemas } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_TOOL_DESCRIPTIONS,
  assistantToolDefinitions,
  createAssistantToolServer,
} from './tool-server.ts';

describe('the assistant tool server', () => {
  it('declares every tool of the contract, each with a description', () => {
    const definitions = assistantToolDefinitions(() =>
      Promise.resolve({ text: '', isError: false }),
    );
    expect(definitions.map((definition) => definition.name).sort()).toEqual(
      Object.keys(assistantToolInputSchemas).sort(),
    );
    for (const definition of definitions) {
      expect(definition.description).toBe(
        ASSISTANT_TOOL_DESCRIPTIONS[definition.name as keyof typeof ASSISTANT_TOOL_DESCRIPTIONS],
      );
    }
  });

  it('a call goes to the service with the tool name and input, and its answer comes back', async () => {
    const calls: unknown[] = [];
    const definitions = assistantToolDefinitions((name, input) => {
      calls.push({ name, input });
      return Promise.resolve({ text: 'Ainda não está disponível.', isError: true });
    });
    const merge = definitions.find((definition) => definition.name === 'merge')!;
    const result = await merge.handler({ projectId: 'shop', pullRequest: '#12' }, {});
    expect(calls).toEqual([{ name: 'merge', input: { projectId: 'shop', pullRequest: '#12' } }]);
    expect(result).toEqual({
      content: [{ type: 'text', text: 'Ainda não está disponível.' }],
      isError: true,
    });
  });

  it('is an in-process server under the assistant name', () => {
    const server = createAssistantToolServer(() => Promise.resolve({ text: '', isError: false }));
    expect(server).toMatchObject({ type: 'sdk', name: ASSISTANT_TOOL_SERVER });
  });
});
