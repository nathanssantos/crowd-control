import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { permissionAnswerIn, readPermissionAnswer } from './permission-answer.ts';

const ASKED_AT = '2026-11-30T09:59:49.778Z';
const REFUSED =
  "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.";

function line(entry: object): string {
  return `${JSON.stringify(entry)}\n`;
}

function toolUse(id: string, name: string, timestamp = '2026-11-30T09:59:49.698Z'): string {
  return line({
    type: 'assistant',
    isSidechain: false,
    timestamp,
    message: {
      role: 'assistant',
      stop_reason: 'tool_use',
      content: [{ type: 'tool_use', id, name, input: {} }],
    },
  });
}

function toolResult(id: string, content: string, timestamp = '2026-11-30T09:59:56.938Z'): string {
  return line({
    type: 'user',
    isSidechain: false,
    userType: 'external',
    timestamp,
    message: {
      role: 'user',
      content: [
        {
          tool_use_id: id,
          type: 'tool_result',
          content,
          ...(content === REFUSED ? { is_error: true } : {}),
        },
      ],
    },
  });
}

function interruptLine(timestamp: string): string {
  return line({
    type: 'user',
    isSidechain: false,
    timestamp,
    message: {
      role: 'user',
      content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }],
    },
  });
}

const WAIT = { since: ASKED_AT, toolName: 'Bash' };

describe('how the person answered a permission, from the transcript', () => {
  it('the tool result of the asked tool, written after the prompt, is an approval', () => {
    const transcript =
      toolUse('toolu_017j', 'Bash') + toolResult('toolu_017j', 'ad00237 feat(web)');
    expect(permissionAnswerIn(transcript, WAIT)).toBe('allowed');
  });

  it('the rejection Claude Code writes is a refusal', () => {
    const transcript = toolUse('toolu_018B', 'Bash') + toolResult('toolu_018B', REFUSED);
    expect(permissionAnswerIn(transcript, WAIT)).toBe('refused');
  });

  it('an interrupt before any result means the person left the prompt', () => {
    expect(permissionAnswerIn(interruptLine('2026-11-30T10:00:01.000Z'), WAIT)).toBe('left');
  });

  it('results from before the prompt, from another tool or from a subagent decide nothing', () => {
    const before = toolResult('toolu_old', 'ok', '2026-11-30T09:59:40.000Z');
    const another = toolUse('toolu_read', 'Read') + toolResult('toolu_read', 'file text');
    const subagent = line({
      type: 'user',
      isSidechain: true,
      timestamp: '2026-11-30T09:59:58.000Z',
      message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: REFUSED }] },
    });
    expect(permissionAnswerIn(before + another + subagent + '{broken', WAIT)).toBeNull();
  });

  it('is read from the end of the transcript file, and is nothing when the file is gone', () => {
    const folder = mkdtempSync(join(tmpdir(), 'permission-answer-'));
    const path = join(folder, 'session.jsonl');
    writeFileSync(
      path,
      'x'.repeat(300 * 1024) + '\n' + toolUse('toolu_1', 'Bash') + toolResult('toolu_1', REFUSED),
    );
    expect(readPermissionAnswer(path, WAIT)).toBe('refused');
    expect(readPermissionAnswer(join(folder, 'gone.jsonl'), WAIT)).toBeNull();
  });
});
