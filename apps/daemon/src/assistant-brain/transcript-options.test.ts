import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TerminalSeen } from './terminal-brain.ts';
import { optionsSeenIn, watchTranscriptOptions } from './transcript-options.ts';

const BIG_TOOL_RESULT_CHARACTERS = 300 * 1024; // 300 KB

const line = (entry: unknown) => JSON.stringify(entry);
const commandOutput = (text: string) => `<local-command-stdout>${text}</local-command-stdout>`;
const userOutput = (text: string) =>
  line({
    type: 'user',
    isSidechain: false,
    message: { role: 'user', content: commandOutput(text) },
  });
const systemOutput = (text: string) =>
  line({
    type: 'system',
    subtype: 'local_command',
    isSidechain: false,
    level: 'info',
    content: commandOutput(text),
  });
const answeredBy = (model: string, extra: object = {}) =>
  line({
    type: 'assistant',
    isSidechain: false,
    message: { model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'Pronto.' }] },
    ...extra,
  });

describe('the model and effort a transcript line shows', () => {
  it('a model chosen with /model, typed or picked, names the model', () => {
    expect(
      optionsSeenIn(
        userOutput('Set model to `Sonnet 5.5` and saved as your default for new sessions'),
      ),
    ).toEqual({ model: 'Sonnet 5.5' });
  });

  it('a model chosen with an effort names both', () => {
    expect(
      optionsSeenIn(
        userOutput(
          'Set model to `Fable 5.2` and saved as your default for new sessions with `high` effort',
        ),
      ),
    ).toEqual({ model: 'Fable 5.2', effort: 'high' });
  });

  it('a model kept in the picker, written as a local command entry, names the model', () => {
    expect(optionsSeenIn(systemOutput('Kept model as `Opus 5.5`'))).toEqual({ model: 'Opus 5.5' });
  });

  it('an effort chosen with /effort names the effort', () => {
    expect(
      optionsSeenIn(
        userOutput('Set effort level to xhigh (saved as your default for new sessions): Deeper'),
      ),
    ).toEqual({ effort: 'xhigh' });
  });

  it('an answer of the main thread names the model that wrote it', () => {
    expect(optionsSeenIn(answeredBy('claude-haiku-5-5'))).toEqual({ model: 'claude-haiku-5-5' });
  });

  it('a subagent answer, an answer no model wrote, an unknown effort and a prompt that quotes the output show nothing', () => {
    expect(optionsSeenIn(answeredBy('claude-haiku-5-5', { isSidechain: true }))).toBeNull();
    expect(optionsSeenIn(answeredBy('<synthetic>'))).toBeNull();
    expect(optionsSeenIn(userOutput('Set effort level to turbo (saved)'))).toBeNull();
    expect(
      optionsSeenIn(
        line({
          type: 'user',
          message: {
            role: 'user',
            content: `veja: ${commandOutput('Set model to `Haiku 5.5` and saved')}`,
          },
        }),
      ),
    ).toBeNull();
    expect(optionsSeenIn('{"type":"user"')).toBeNull();
  });
});

const modeEntry = (permissionMode: string) =>
  line({ type: 'permission-mode', permissionMode, sessionId: 'session-1' });
const typedPrompt = (permissionMode: string, extra: object = {}) =>
  line({
    type: 'user',
    isSidechain: false,
    permissionMode,
    message: { role: 'user', content: 'roda os testes' },
    ...extra,
  });

describe('the permission mode a transcript line shows', () => {
  it('the mode entry Claude Code writes, and a prompt typed in a mode, name the mode', () => {
    expect(optionsSeenIn(modeEntry('auto'))).toEqual({ permissionMode: 'auto' });
    expect(optionsSeenIn(typedPrompt('acceptEdits'))).toEqual({ permissionMode: 'acceptEdits' });
  });

  it('a subagent prompt, an empty mode and a mode on any other entry name nothing', () => {
    expect(optionsSeenIn(typedPrompt('plan', { isSidechain: true }))).toBeNull();
    expect(optionsSeenIn(modeEntry(''))).toBeNull();
    expect(
      optionsSeenIn(line({ type: 'mode', mode: 'normal', permissionMode: 'plan' })),
    ).toBeNull();
  });
});

function watched(initial: string) {
  const folder = mkdtempSync(join(tmpdir(), 'crowd-control-options-'));
  const first = join(folder, 'first.jsonl');
  const second = join(folder, 'second.jsonl');
  writeFileSync(first, initial);
  const reported: TerminalSeen[] = [];
  const ticks: (() => void)[] = [];
  let path: string | null = first;
  const stop = watchTranscriptOptions({
    path: () => path,
    seen: (seen) => reported.push(seen),
    every: (_delayMs, task) => {
      ticks.push(task);
      return () => {
        ticks.splice(ticks.indexOf(task), 1);
      };
    },
  });
  return {
    first,
    second,
    reported,
    stop,
    tick: () => {
      for (const task of [...ticks]) task();
    },
    follow: (next: string | null) => {
      path = next;
    },
  };
}

describe('watching the transcript of an attached conversation', () => {
  it('starts with the latest values in the tail of the transcript', () => {
    const { reported } = watched(
      [answeredBy('claude-opus-5-5'), userOutput('Set effort level to low (saved): x'), ''].join(
        '\n',
      ),
    );
    expect(reported).toEqual([{ model: 'claude-opus-5-5', effort: 'low' }]);
  });

  it('a tail that starts in the middle of a line skips that line', () => {
    const big = line({
      type: 'user',
      message: { content: 'x'.repeat(BIG_TOOL_RESULT_CHARACTERS) },
    });
    const { reported } = watched(`${answeredBy('claude-opus-5-5')}\n${big}\n`);
    expect(reported).toEqual([]);
  });

  it('reports what is appended after, even outside a turn and in pieces, and nothing when nothing new came', () => {
    const { first, reported, tick } = watched(`${answeredBy('claude-opus-5-5')}\n`);
    reported.splice(0);
    tick();
    expect(reported).toEqual([]);
    const typed = userOutput(
      'Set model to `Sonnet 5.5` and saved as your default for new sessions',
    );
    appendFileSync(first, typed.slice(0, 20));
    tick();
    expect(reported).toEqual([]);
    appendFileSync(first, `${typed.slice(20)}\n`);
    tick();
    expect(reported).toEqual([{ model: 'Sonnet 5.5' }]);
  });

  it('a new transcript path starts again at its tail, and no path reads nothing', () => {
    const { second, reported, tick, follow } = watched(`${answeredBy('claude-opus-5-5')}\n`);
    reported.splice(0);
    follow(null);
    tick();
    follow(second);
    tick();
    expect(reported).toEqual([]);
    writeFileSync(second, `${answeredBy('claude-haiku-5-5')}\n`);
    tick();
    expect(reported).toEqual([{ model: 'claude-haiku-5-5' }]);
  });

  it('a mode switched in the terminal is reported from the line appended for it', () => {
    const { first, reported, tick } = watched(`${modeEntry('auto')}\n`);
    expect(reported).toEqual([{ permissionMode: 'auto' }]);
    appendFileSync(first, `${modeEntry('plan')}\n`);
    tick();
    expect(reported).toEqual([{ permissionMode: 'auto' }, { permissionMode: 'plan' }]);
  });

  it('stopped, it reads no more', () => {
    const { first, reported, tick, stop } = watched('');
    stop();
    appendFileSync(first, `${answeredBy('claude-haiku-5-5')}\n`);
    tick();
    expect(reported).toEqual([]);
  });
});
