import { createConnection, type Socket } from 'node:net';
import { join } from 'node:path';
import { encodeRequest, LineDecoder } from '@crowd-control/assistant-helper-client';
import { parseVoiceLine } from '../voiceProtocol.ts';

export const VOICE_SOCKET = join('v', 'voice.sock');
const SPOKEN_TIMEOUT_MS = 1000 * 60; // 1 min

export interface AssistantSpeaker {
  speak: (text: string, whilePlaying?: () => Promise<void>) => Promise<boolean>;
  close: () => void;
}

export async function connectAssistantSpeaker(
  dataFolder: string,
  voice: string,
): Promise<AssistantSpeaker> {
  const socket: Socket = await new Promise((resolve, reject) => {
    const connection = createConnection({ path: join(dataFolder, VOICE_SOCKET) });
    connection.once('connect', () => {
      resolve(connection);
    });
    connection.once('error', reject);
  });
  const finished = new Map<string, (completed: boolean) => void>();
  const started = new Map<string, () => void>();
  const decoder = new LineDecoder();
  socket.on('data', (chunk: Buffer) => {
    for (const line of decoder.push(chunk)) {
      if (line.kind !== 'line') continue;
      const inbound = parseVoiceLine(line.text);
      if (inbound.kind !== 'event') continue;
      const { event } = inbound;
      if (event.name === 'speak.started') started.get(event.data.id)?.();
      if (event.name === 'speak.finished') {
        finished.get(event.data.id)?.(event.data.reason === 'done');
      }
    }
  });
  let next = 0;
  return {
    speak: async (text, whilePlaying) => {
      next += 1;
      const id = `live-${String(process.pid)}-${String(next)}`;
      const done = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          finished.delete(id);
          resolve(false);
        }, SPOKEN_TIMEOUT_MS);
        finished.set(id, (completed) => {
          clearTimeout(timer);
          finished.delete(id);
          resolve(completed);
        });
      });
      const playing = new Promise<void>((resolve) => {
        started.set(id, () => {
          started.delete(id);
          resolve();
        });
      });
      socket.write(encodeRequest(id, 'speak', { id, text, voice }));
      if (whilePlaying !== undefined) {
        await Promise.race([playing, done]);
        await whilePlaying();
      }
      return done;
    },
    close: () => {
      socket.destroy();
    },
  };
}
