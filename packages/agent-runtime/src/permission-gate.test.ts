import type { HookInput } from '@anthropic-ai/claude-agent-sdk';
import type { AttentionResolution } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createPermissionGate, fingerprint } from './permission-gate.ts';
import type { PermissionRequest } from './runtime.ts';

const ALLOW: AttentionResolution = { decision: 'allow', remember: false, answers: {} };
const DENY: AttentionResolution = { decision: 'deny', message: '' };
const COMMAND = { command: 'gh run cancel 12' };

function denied(extra: Record<string, unknown> = {}): HookInput {
  return {
    hook_event_name: 'PermissionDenied',
    session_id: 'claude-1',
    transcript_path: '/tmp/t.jsonl',
    cwd: '/repos/shop',
    permission_mode: 'auto',
    tool_name: 'Bash',
    tool_input: COMMAND,
    tool_use_id: 'tool-1',
    reason: '[Outside the request]',
    ...extra,
  };
}

function gateAnswering(answer: AttentionResolution) {
  const asked: PermissionRequest[] = [];
  const gate = createPermissionGate({
    onPermissionRequest: (request) => {
      asked.push(request);
      return Promise.resolve(answer);
    },
    onPermissionAborted: () => undefined,
  });
  const hookOptions = { signal: new AbortController().signal };
  return {
    gate,
    asked,
    deny: (input: HookInput) => gate.onPermissionDenied(input, 'tool-1', hookOptions),
  };
}

describe('an action blocked by the automatic mode', () => {
  it('becomes a request to the person, who sees the reason and starts on decline', async () => {
    const { asked, deny } = gateAnswering(DENY);
    await deny(denied());
    expect(asked).toMatchObject([
      {
        origin: 'auto_denied',
        toolName: 'Bash',
        input: COMMAND,
        description: '[Outside the request]',
        reason: '[Outside the request]',
        canRemember: false,
        startsOnDecline: true,
      },
    ]);
  });

  it('approved by the person, the agent may retry and exactly that call passes once', async () => {
    const { gate, deny } = gateAnswering(ALLOW);
    const output = await deny(denied());
    expect(output).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionDenied', retry: true },
    });
    expect(gate.preApproval('Bash', COMMAND)).toMatchObject({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' },
    });
    expect(gate.preApproval('Bash', COMMAND)).toBeNull();
  });

  it('an approval does not cover a different command', async () => {
    const { gate, deny } = gateAnswering(ALLOW);
    await deny(denied());
    expect(gate.preApproval('Bash', { command: 'gh run cancel 13' })).toBeNull();
  });

  it('declined by the person, the block stands and nothing is approved', async () => {
    const { gate, deny } = gateAnswering(DENY);
    expect(await deny(denied())).toEqual({});
    expect(gate.preApproval('Bash', COMMAND)).toBeNull();
  });

  it('is not offered outside the automatic mode', async () => {
    const { asked, deny } = gateAnswering(ALLOW);
    expect(await deny(denied({ permission_mode: 'default' }))).toEqual({});
    expect(asked).toEqual([]);
  });

  it('is not offered when a rule of the project denied it', async () => {
    const { gate, asked, deny } = gateAnswering(ALLOW);
    gate.noteDenial('tool-1', 'rule');
    expect(await deny(denied())).toEqual({});
    expect(asked).toEqual([]);
  });

  it('is offered once: the same call blocked again is not asked a second time', async () => {
    const { asked, deny } = gateAnswering(ALLOW);
    await deny(denied());
    expect(await deny(denied({ tool_use_id: 'tool-2' }))).toEqual({});
    expect(asked).toHaveLength(1);
  });

  it('approvals left unused do not survive the end of the turn', async () => {
    const { gate, deny } = gateAnswering(ALLOW);
    await deny(denied());
    gate.forgetApprovals();
    expect(gate.preApproval('Bash', COMMAND)).toBeNull();
  });
});

describe('a permission the engine asks for', () => {
  it('carries the reason the engine gave, apart from the description of the action', async () => {
    const { gate, asked } = gateAnswering(ALLOW);
    await gate.canUseTool('Bash', COMMAND, {
      signal: new AbortController().signal,
      toolUseID: 'tool-1',
      requestId: 'request-1',
      description: 'Cancel the run',
      decisionReason: 'This command is not in the allowed list',
    });
    expect(asked).toMatchObject([
      {
        origin: 'ask',
        description: 'Cancel the run',
        reason: 'This command is not in the allowed list',
      },
    ]);
  });

  it('has no reason when the engine gave none', async () => {
    const { gate, asked } = gateAnswering(ALLOW);
    await gate.canUseTool('Bash', COMMAND, {
      signal: new AbortController().signal,
      toolUseID: 'tool-1',
      requestId: 'request-1',
    });
    expect(asked).toMatchObject([{ description: '', reason: null }]);
  });
});

describe('fingerprint of a tool call', () => {
  it('does not depend on the order of the keys', () => {
    expect(fingerprint('Bash', { a: 1, b: { c: 2, d: [3] } })).toBe(
      fingerprint('Bash', { b: { d: [3], c: 2 }, a: 1 }),
    );
  });

  it('differs for another tool with the same input', () => {
    expect(fingerprint('Bash', COMMAND)).not.toBe(fingerprint('Write', COMMAND));
  });
});
