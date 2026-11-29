const ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const INITIAL_HASH = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

const BLOCK_BYTES = 64;
const LENGTH_BYTES = 8;
const WORD_BYTES = 4;
const WORDS_PER_BLOCK = 16;
const SCHEDULE_WORDS = 64;
const HASH_WORDS = 8;
const BITS_PER_BYTE = 8;
const END_MARKER = 0x80;
const TWO_TO_THE_32 = 2 ** 32;

function wordsOf(values: readonly number[]): DataView {
  const view = new DataView(new ArrayBuffer(values.length * WORD_BYTES));
  values.forEach((value, index) => {
    view.setUint32(index * WORD_BYTES, value);
  });
  return view;
}

const ROUND_WORDS = wordsOf(ROUND_CONSTANTS);

function utf8(text: string): number[] {
  const bytes: number[] = [];
  for (const character of text) {
    const point = character.codePointAt(0) ?? 0;
    if (point < 0x80) bytes.push(point);
    else if (point < 0x800) bytes.push(0xc0 | (point >> 6), 0x80 | (point & 0x3f));
    else if (point < 0x10000) {
      bytes.push(0xe0 | (point >> 12), 0x80 | ((point >> 6) & 0x3f), 0x80 | (point & 0x3f));
    } else {
      bytes.push(
        0xf0 | (point >> 18),
        0x80 | ((point >> 12) & 0x3f),
        0x80 | ((point >> 6) & 0x3f),
        0x80 | (point & 0x3f),
      );
    }
  }
  return bytes;
}

function padded(bytes: number[]): DataView {
  const bitLength = bytes.length * BITS_PER_BYTE;
  const total = Math.ceil((bytes.length + 1 + LENGTH_BYTES) / BLOCK_BYTES) * BLOCK_BYTES;
  const view = new DataView(new ArrayBuffer(total));
  bytes.forEach((byte, index) => {
    view.setUint8(index, byte);
  });
  view.setUint8(bytes.length, END_MARKER);
  view.setUint32(total - LENGTH_BYTES, Math.floor(bitLength / TWO_TO_THE_32));
  view.setUint32(total - WORD_BYTES, bitLength >>> 0);
  return view;
}

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function word(view: DataView, index: number): number {
  return view.getUint32(index * WORD_BYTES);
}

interface MessageBlock {
  message: DataView;
  offset: number;
}

function compress(hash: DataView, { message, offset }: MessageBlock): void {
  const schedule = new DataView(new ArrayBuffer(SCHEDULE_WORDS * WORD_BYTES));
  for (let index = 0; index < WORDS_PER_BLOCK; index += 1) {
    schedule.setUint32(index * WORD_BYTES, message.getUint32(offset + index * WORD_BYTES));
  }
  for (let index = WORDS_PER_BLOCK; index < SCHEDULE_WORDS; index += 1) {
    const before15 = word(schedule, index - 15);
    const before2 = word(schedule, index - 2);
    const sigma0 = rotateRight(before15, 7) ^ rotateRight(before15, 18) ^ (before15 >>> 3);
    const sigma1 = rotateRight(before2, 17) ^ rotateRight(before2, 19) ^ (before2 >>> 10);
    schedule.setUint32(
      index * WORD_BYTES,
      (word(schedule, index - 16) + sigma0 + word(schedule, index - 7) + sigma1) >>> 0,
    );
  }
  const state = new DataView(hash.buffer.slice(0));
  for (let index = 0; index < SCHEDULE_WORDS; index += 1) {
    const a = word(state, 0);
    const b = word(state, 1);
    const c = word(state, 2);
    const d = word(state, 3);
    const e = word(state, 4);
    const f = word(state, 5);
    const g = word(state, 6);
    const h = word(state, 7);
    const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
    const choice = (e & f) ^ (~e & g);
    const first = (h + sum1 + choice + word(ROUND_WORDS, index) + word(schedule, index)) >>> 0;
    const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
    const majority = (a & b) ^ (a & c) ^ (b & c);
    const next = [(first + sum0 + majority) >>> 0, a, b, c, (d + first) >>> 0, e, f, g];
    next.forEach((value, at) => {
      state.setUint32(at * WORD_BYTES, value);
    });
  }
  for (let at = 0; at < HASH_WORDS; at += 1) {
    hash.setUint32(at * WORD_BYTES, (word(hash, at) + word(state, at)) >>> 0);
  }
}

export function sha256Hex(text: string): string {
  const message = padded(utf8(text));
  const hash = wordsOf(INITIAL_HASH);
  for (let offset = 0; offset < message.byteLength; offset += BLOCK_BYTES) {
    compress(hash, { message, offset });
  }
  return Array.from({ length: HASH_WORDS }, (_, at) =>
    word(hash, at).toString(16).padStart(8, '0'),
  ).join('');
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export function callDigest(toolName: string, payload: unknown): string {
  return sha256Hex(`${toolName}\u0000${canonicalJson(payload)}`);
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}
