type Rgb = readonly [number, number, number];

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const STORED_BLOCK_LIMIT = 65535;
const ADLER_MODULUS = 65521;
const BASE64_SLICE = 8190;

function bigEndian(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function crc32(bytes: number[]): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: number[]): number {
  let low = 1;
  let high = 0;
  for (const byte of bytes) {
    low = (low + byte) % ADLER_MODULUS;
    high = (high + low) % ADLER_MODULUS;
  }
  return ((high << 16) | low) >>> 0;
}

function chunk(type: string, data: number[]): number[] {
  const typed = [...new TextEncoder().encode(type), ...data];
  return [...bigEndian(data.length), ...typed, ...bigEndian(crc32(typed))];
}

function storedDeflate(raw: number[]): number[] {
  const stream = [0x78, 0x01];
  for (let start = 0; start < raw.length; start += STORED_BLOCK_LIMIT) {
    const block = raw.slice(start, start + STORED_BLOCK_LIMIT);
    const isLast = start + STORED_BLOCK_LIMIT >= raw.length;
    const length = block.length;
    const inverse = ~length & 0xffff;
    stream.push(isLast ? 1 : 0, length & 255, length >>> 8, inverse & 255, inverse >>> 8, ...block);
  }
  return [...stream, ...bigEndian(adler32(raw))];
}

function encodePng(
  width: number,
  height: number,
  pixelAt: (x: number, y: number) => Rgb,
): Uint8Array {
  const raw: number[] = [];
  for (let y = 0; y < height; y += 1) {
    raw.push(0);
    for (let x = 0; x < width; x += 1) raw.push(...pixelAt(x, y));
  }
  const header = [...bigEndian(width), ...bigEndian(height), 8, 2, 0, 0, 0];
  return Uint8Array.from([
    ...PNG_SIGNATURE,
    ...chunk('IHDR', header),
    ...chunk('IDAT', storedDeflate(raw)),
    ...chunk('IEND', []),
  ]);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += BASE64_SLICE) {
    binary += String.fromCharCode(...bytes.subarray(start, start + BASE64_SLICE));
  }
  return btoa(binary);
}

const WIDTH = 240;
const HEIGHT = 150;
const PAGE: Rgb = [236, 238, 243];
const BUBBLE: Rgb = [255, 255, 255];
const AVATAR: Rgb = [124, 138, 190];
const TEXT_LINE: Rgb = [96, 104, 122];
const TEXT_LINES = [
  { top: 34, right: 206 },
  { top: 50, right: 190 },
  { top: 66, right: 214 },
  { top: 82, right: 150 },
  { top: 98, right: 198 },
  { top: 114, right: 120 },
];

function chatScreenshotPixel(x: number, y: number): Rgb {
  const insideBubble = x >= 44 && x <= 226 && y >= 18 && y <= 134;
  if (!insideBubble) {
    const insideAvatar = (x - 24) ** 2 + (y - 32) ** 2 <= 12 ** 2;
    return insideAvatar ? AVATAR : PAGE;
  }
  const onTextLine = TEXT_LINES.some(
    (line) => y >= line.top && y < line.top + 6 && x >= 56 && x <= line.right,
  );
  return onTextLine ? TEXT_LINE : BUBBLE;
}

export interface PlaceholderImage {
  dataUrl: string;
  size: number;
}

export function placeholderScreenshot(): PlaceholderImage {
  const bytes = encodePng(WIDTH, HEIGHT, chatScreenshotPixel);
  return { dataUrl: `data:image/png;base64,${toBase64(bytes)}`, size: bytes.length };
}
