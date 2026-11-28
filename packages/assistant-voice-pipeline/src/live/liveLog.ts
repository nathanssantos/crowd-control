export interface LevelSecond {
  inputMean: number;
  inputMax: number;
  outputMean: number;
  outputMax: number;
}

const SECOND_MS = 1000;
const OVERLAP_REACTIONS = new Set(['duck', 'stop_speaking']);

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
}

export class LiveLog {
  private readonly write: (line: string) => void;
  private readonly now: () => number;
  private readonly counts = new Map<string, number>();
  private readonly answerDelays: number[] = [];
  private window: { start: number; input: number[]; output: number[] } | null = null;
  private overlap: { at: number; reacted: Set<string> } | null = null;

  constructor(write: (line: string) => void, now: () => number) {
    this.write = write;
    this.now = now;
  }

  entry(kind: string, fields: Record<string, unknown> = {}): void {
    this.counts.set(kind, (this.counts.get(kind) ?? 0) + 1);
    this.line(kind, fields);
  }

  levels(input: number, output: number): void {
    const now = this.now();
    if (this.window !== null && now - this.window.start >= SECOND_MS) this.flushLevels();
    this.window ??= { start: now, input: [], output: [] };
    this.window.input.push(input);
    this.window.output.push(output);
  }

  overAssistant(fields: Record<string, unknown>): void {
    this.overlap = { at: this.now(), reacted: new Set() };
    this.entry('speech.overAssistant', fields);
  }

  command(kind: string, fields: Record<string, unknown> = {}): void {
    if (kind === 'speak') this.entry('spoke', fields);
    const overlap = this.overlap;
    if (overlap === null || !OVERLAP_REACTIONS.has(kind) || overlap.reacted.has(kind)) return;
    overlap.reacted.add(kind);
    this.entry('overlap.reaction', { command: kind, afterMs: this.now() - overlap.at });
  }

  answerDelay(milliseconds: number, fields: Record<string, unknown> = {}): void {
    this.answerDelays.push(milliseconds);
    this.entry('answer.delay', { ms: milliseconds, ...fields });
  }

  summary(fields: Record<string, unknown> = {}): void {
    this.flushLevels();
    this.line('summary', {
      counts: Object.fromEntries(
        [...this.counts].sort(([left], [right]) => left.localeCompare(right)),
      ),
      answers: this.answerDelays.length,
      medianSpeechEndToAnswerMs: median(this.answerDelays),
      ...fields,
    });
  }

  private flushLevels(): void {
    const window = this.window;
    this.window = null;
    if (window === null || window.input.length === 0) return;
    const mean = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const second: LevelSecond = {
      inputMean: mean(window.input),
      inputMax: Math.max(...window.input),
      outputMean: mean(window.output),
      outputMax: Math.max(...window.output),
    };
    this.line('levels', { ...second });
  }

  private line(kind: string, fields: Record<string, unknown>): void {
    this.write(JSON.stringify({ at: new Date(this.now()).toISOString(), kind, ...fields }));
  }
}
