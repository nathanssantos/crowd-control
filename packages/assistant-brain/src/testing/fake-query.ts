import type { Options, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { InputQueue } from '../input-queue.ts';

const UUID = '00000000-0000-4000-8000-000000000001';

export interface FakeRun {
  output: InputQueue<SDKMessage>;
  prompt: string | AsyncIterable<SDKUserMessage>;
  options: Options;
  interrupts: number;
  models: (string | undefined)[];
  closes: number;
  failWith: Error | null;
  statuses: unknown[][];
  effortChanges: unknown[];
}

export function sdk(message: Record<string, unknown>): SDKMessage {
  return { uuid: UUID, session_id: 'claude-1', ...message } as unknown as SDKMessage;
}

export function createFakeTransport(preset: { statuses?: unknown[][]; models?: unknown[] } = {}) {
  const runs: FakeRun[] = [];
  const next = { statuses: preset.statuses ?? [], models: preset.models ?? [] };
  const startQuery = (parameters: {
    prompt: string | AsyncIterable<SDKUserMessage>;
    options?: Options;
  }) => {
    const run: FakeRun = {
      output: new InputQueue<SDKMessage>(),
      prompt: parameters.prompt,
      options: parameters.options ?? {},
      interrupts: 0,
      models: [],
      closes: 0,
      failWith: null,
      statuses: [...next.statuses],
      effortChanges: [],
    };
    runs.push(run);
    const messages = run.output[Symbol.asyncIterator]();
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      async next() {
        const result = await messages.next();
        if (result.done && run.failWith) throw run.failWith;
        return result;
      },
      interrupt() {
        run.interrupts += 1;
        return Promise.resolve(undefined);
      },
      supportedModels() {
        return Promise.resolve(next.models);
      },
      applyFlagSettings(settings: { effortLevel?: unknown }) {
        run.effortChanges.push(settings.effortLevel);
        return Promise.resolve();
      },
      setModel(model?: string) {
        run.models.push(model);
        return Promise.resolve();
      },
      getContextUsage() {
        return Promise.resolve({
          totalTokens: 4200,
          categories: [
            { name: 'System prompt', tokens: 900, kind: 'used', color: 'x' },
            { name: 'MCP tools', tokens: 2100, kind: 'used', color: 'x' },
          ],
          mcpTools: [
            {
              name: 'mcp__assistant__merge',
              serverName: 'assistant',
              tokens: 120,
              isLoaded: false,
            },
            { name: 'mcp__assistant__read_situation', serverName: 'assistant', tokens: 90 },
          ],
        });
      },
      mcpServerStatus() {
        return Promise.resolve(
          run.statuses.length > 1 ? run.statuses.shift() : (run.statuses[0] ?? []),
        );
      },
      close() {
        run.closes += 1;
        run.output.end();
      },
    } as unknown as Query;
  };

  return {
    startQuery,
    runs,
    next,
    last(): FakeRun {
      const run = runs.at(-1);
      if (!run) throw new Error('no run started');
      return run;
    },
  };
}

export async function sentTexts(run: FakeRun, count: number): Promise<string[]> {
  if (typeof run.prompt === 'string') return [run.prompt];
  const texts: string[] = [];
  const iterator = run.prompt[Symbol.asyncIterator]();
  while (texts.length < count) {
    const next = await iterator.next();
    if (next.done) break;
    const content = next.value.message.content;
    texts.push(
      typeof content === 'string'
        ? content
        : content.map((block) => (block.type === 'text' ? block.text : '')).join(''),
    );
  }
  return texts;
}

export function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}
