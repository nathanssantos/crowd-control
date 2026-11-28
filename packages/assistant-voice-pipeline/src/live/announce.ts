import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AssistantHelper } from '@crowd-control/assistant-helper-client';

export const ANNOUNCEMENT_SAMPLE_RATE = 24_000;
export const ANNOUNCEMENT_VOICE = 'Luciana (Português (Brasil))';
const PLAYED_TIMEOUT_MS = 1000 * 30; // 30 s
const RIFF_HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;

export function pcmOfWav(wav: Buffer): Buffer {
  let offset = RIFF_HEADER_BYTES;
  while (offset + CHUNK_HEADER_BYTES <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + CHUNK_HEADER_BYTES;
    if (id === 'data') return wav.subarray(start, Math.min(wav.length, start + size));
    offset = start + size + (size % 2);
  }
  throw new Error('the WAV has no data chunk');
}

function say(text: string, file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      'say',
      [
        '-v',
        ANNOUNCEMENT_VOICE,
        '-o',
        file,
        `--data-format=LEI16@${String(ANNOUNCEMENT_SAMPLE_RATE)}`,
        text,
      ],
      (error) => {
        if (error === null) resolve();
        else reject(new Error(error.message));
      },
    );
  });
}

export async function renderAnnouncement(text: string): Promise<Buffer> {
  const folder = mkdtempSync(join(tmpdir(), 'ccl-say-'));
  try {
    const file = join(folder, 'phrase.wav');
    await say(text, file);
    return pcmOfWav(readFileSync(file));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export async function playAnnouncement(
  helper: AssistantHelper,
  pcm: Buffer,
  speech: string,
  whilePlaying: () => Promise<void> = () => Promise.resolve(),
): Promise<number | null> {
  const finished = new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => {
      leave();
      resolve(null);
    }, PLAYED_TIMEOUT_MS);
    const leave = helper.on('play.finished', (data) => {
      if (data.speech !== speech) return;
      clearTimeout(timer);
      leave();
      resolve(data.playedMs);
    });
  });
  const stream = await helper.openPlayback({ sampleRate: ANNOUNCEMENT_SAMPLE_RATE, speech });
  await stream.write(pcm);
  await stream.end();
  await whilePlaying();
  return finished;
}
