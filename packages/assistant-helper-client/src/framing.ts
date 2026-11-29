export const MAXIMUM_LINE_BYTES = 1 << 20;

export type FramedLine = { kind: 'line'; text: string } | { kind: 'overflow' };

export class LineDecoder {
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private discardingUntilNewline = false;

  constructor(private readonly maximumLineBytes = MAXIMUM_LINE_BYTES) {}

  push(chunk: Buffer): FramedLine[] {
    const lines: FramedLine[] = [];
    let rest = chunk;
    for (let newline = rest.indexOf(0x0a); newline !== -1; newline = rest.indexOf(0x0a)) {
      const piece = rest.subarray(0, newline);
      rest = rest.subarray(newline + 1);
      if (this.discardingUntilNewline) {
        this.discardingUntilNewline = false;
        this.reset();
        continue;
      }
      if (this.pendingBytes + piece.length > this.maximumLineBytes) {
        this.reset();
        lines.push({ kind: 'overflow' });
        continue;
      }
      const text = Buffer.concat([...this.pending, piece])
        .toString('utf8')
        .replace(/\r$/, '');
      this.reset();
      if (text.length > 0) lines.push({ kind: 'line', text });
    }
    if (this.discardingUntilNewline || rest.length === 0) return lines;
    this.pending.push(rest);
    this.pendingBytes += rest.length;
    if (this.pendingBytes > this.maximumLineBytes) {
      this.reset();
      this.discardingUntilNewline = true;
      lines.push({ kind: 'overflow' });
    }
    return lines;
  }

  private reset(): void {
    this.pending = [];
    this.pendingBytes = 0;
  }
}

export interface HelperRequest {
  id: string;
  command: string;
  params: object;
}

export function encodeRequest({ id, command, params }: HelperRequest): string {
  return `${JSON.stringify({ id, command, params })}\n`;
}
