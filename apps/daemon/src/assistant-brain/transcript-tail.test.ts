import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { transcriptPathOf, transcriptShowsTurnEnded } from './transcript-tail.ts';

const SESSION = '20669cb7-e359-434c-9e9d-6bd4595d8db6';
const BIG_TOOL_RESULT_CHARACTERS = 300 * 1024; // 300 KB

const prompt = { type: 'user', isSidechain: false, message: { role: 'user', content: 'Boa.' } };
const askingTool = {
  type: 'assistant',
  isSidechain: false,
  message: {
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', name: 'AskUserQuestion', input: {} }],
  },
};
const toolResult = {
  type: 'user',
  isSidechain: false,
  message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] },
};
const endTurn = {
  type: 'assistant',
  isSidechain: false,
  message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Pronto.' }] },
};
const stopHookSummary = { type: 'system', subtype: 'stop_hook_summary', isSidechain: false };
const attachment = {
  type: 'attachment',
  isSidechain: false,
  attachment: { type: 'queued_command' },
};
const apiRequest = { type: 'api-request', id: 'r1' };
const subagentEnded = { ...endTurn, isSidechain: true };

function transcript(entries: readonly unknown[], extra = ''): string {
  const folder = mkdtempSync(join(tmpdir(), 'crowd-control-tail-'));
  const path = join(folder, `${SESSION}.jsonl`);
  writeFileSync(path, `${extra}${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`);
  return path;
}

describe('whether a transcript shows the turn ended', () => {
  it('a final answer followed only by the stop hook and bookkeeping entries shows it ended', () => {
    const path = transcript([prompt, askingTool, toolResult, endTurn, stopHookSummary, apiRequest]);
    expect(transcriptShowsTurnEnded(path)).toBe(true);
  });

  it('a question still waiting for its result does not', () => {
    expect(transcriptShowsTurnEnded(transcript([prompt, askingTool]))).toBe(false);
  });

  it('a request that came after the final answer does not', () => {
    expect(transcriptShowsTurnEnded(transcript([endTurn, stopHookSummary, prompt]))).toBe(false);
  });

  it('a subagent that ended does not end the main turn', () => {
    expect(transcriptShowsTurnEnded(transcript([prompt, askingTool, subagentEnded]))).toBe(false);
  });

  it('a queued text delivered after the answer starts another turn, so it does not', () => {
    expect(transcriptShowsTurnEnded(transcript([endTurn, attachment]))).toBe(false);
  });

  it('another attachment after the answer is bookkeeping', () => {
    const fileAttachment = { ...attachment, attachment: { type: 'file' } };
    expect(transcriptShowsTurnEnded(transcript([endTurn, fileAttachment]))).toBe(true);
  });

  it('a final answer after a line longer than the tail still shows it ended', () => {
    const huge = JSON.stringify({
      ...toolResult,
      message: { role: 'user', content: 'x'.repeat(BIG_TOOL_RESULT_CHARACTERS) },
    });
    expect(transcriptShowsTurnEnded(transcript([endTurn], `${huge}\n`))).toBe(true);
  });

  it('a last request longer than the tail does not', () => {
    const huge = {
      ...prompt,
      message: { role: 'user', content: 'x'.repeat(BIG_TOOL_RESULT_CHARACTERS) },
    };
    expect(transcriptShowsTurnEnded(transcript([endTurn, huge]))).toBe(false);
  });

  it('no transcript, or an empty one, never shows it ended', () => {
    expect(transcriptShowsTurnEnded(join(tmpdir(), 'missing', `${SESSION}.jsonl`))).toBe(false);
    expect(transcriptShowsTurnEnded(transcript([]))).toBe(false);
  });

  it('is found in the folder of the session’s account and directory', () => {
    const home = mkdtempSync(join(tmpdir(), 'crowd-control-claude-'));
    const folder = join(home, 'projects', '-repos-web-port');
    mkdirSync(folder, { recursive: true });
    expect(
      transcriptPathOf({ id: SESSION, directory: '/repos/web-port', configDirectory: null }, home),
    ).toBe(join(folder, `${SESSION}.jsonl`));
    expect(
      transcriptPathOf(
        { id: SESSION, directory: '/repos/web-port', configDirectory: '/accounts/work' },
        home,
      ),
    ).toBe(join('/accounts/work', 'projects', '-repos-web-port', `${SESSION}.jsonl`));
  });
});
