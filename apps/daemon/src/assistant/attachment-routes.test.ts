import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { manualClock } from '@crowd-control/assistant-runtime/testing';
import {
  type AssistantCommand,
  type AssistantSnapshot,
  type AttachedImage,
  LARGEST_ATTACHED_IMAGE_BYTES,
  MOST_ATTACHED_IMAGES,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { FROM_THE_PANEL, SIGNED_IN, startTestServer } from '../server-testing.ts';
import { counter, createTestBench } from '../testing.ts';
import { type AssistantHost, createAssistantHost } from './assistant-host.ts';
import { SENT_IMAGE_RETENTION_MS } from './attached-images.ts';

const DEFAULT_PERSONA = '---\nhonestidade: 90\nhumor: 75\n---\nVocê é {nome}.\n';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7]);
const SHOP = '/dev/shop';
const LONG = 1000 * 60; // 1 min

let running: { server: FastifyInstance; host: AssistantHost } | null = null;

afterEach(async () => {
  void running?.host.stop();
  await running?.server.close();
  running = null;
});

async function start() {
  const bench = createTestBench();
  const clock = manualClock();
  const nextId = counter();
  const built: AssistantHost[] = [];
  let folder = '';
  const { server } = await startTestServer(bench, {
    assistant: (owner, settings) => {
      folder = join(settings.dataDirectory, 'pasted-images');
      const host = createAssistantHost({
        mode: 'scripted',
        browseRoot: settings.browseRoot,
        manager: owner,
        store: bench.store,
        newId: () => `id-${String(nextId())}`,
        now: clock.now,
        clock,
        defaultPersona: DEFAULT_PERSONA,
        attachmentsDirectory: folder,
      });
      built.push(host);
      return host;
    },
  });
  const host = built[0];
  if (host === undefined) throw new Error('the host was not built');
  host.start();
  await server.ready();
  running = { server, host };
  const attach = (bytes: Buffer, { contentType = 'image/png', face = '' } = {}) =>
    server.inject({
      method: 'POST',
      url: '/api/assistant/attachments',
      query: face === '' ? {} : { folder: face },
      headers: { ...FROM_THE_PANEL, 'content-type': contentType },
      payload: bytes,
    });
  const remove = (imageId: string) =>
    server.inject({
      method: 'DELETE',
      url: `/api/assistant/attachments/${imageId}`,
      headers: FROM_THE_PANEL,
    });
  const post = (url: string, payload: object) =>
    server.inject({ method: 'POST', url, headers: FROM_THE_PANEL, payload });
  const snapshot = async () =>
    (
      await server.inject({ method: 'GET', url: '/api/assistant', headers: SIGNED_IN })
    ).json<AssistantSnapshot>();
  const typed = () =>
    bench.store
      .readAfter(0)
      .flatMap((event) =>
        event.type === 'assistant.command_requested' ? [event.payload.command] : [],
      )
      .filter(
        (command): command is Extract<AssistantCommand, { kind: 'type_into_session' }> =>
          command.kind === 'type_into_session',
      );
  return { host, clock, attach, remove, post, snapshot, typed, files: () => readdirSync(folder) };
}

describe('the routes of the images pasted on the face', () => {
  it('a pasted image is kept, shows on the face and is removed with its file', async () => {
    const { attach, remove, snapshot, files } = await start();
    const attached = await attach(PNG);
    expect(attached.statusCode).toBe(201);
    const { attachment } = attached.json<{ attachment: AttachedImage }>();
    expect(attachment).toEqual({ id: 'id-1', mediaType: 'image/png', bytes: PNG.length });
    expect((await snapshot()).view.attachments).toEqual([attachment]);
    expect(files()).toEqual(['id-1.png']);
    expect((await remove(attachment.id)).statusCode).toBe(204);
    expect((await snapshot()).view.attachments).toEqual([]);
    expect(files()).toEqual([]);
    expect((await remove(attachment.id)).json()).toMatchObject({ error: 'not_found' });
  });

  it('what is not an image, an image over the limit and one image too many are refused', async () => {
    const { attach, files } = await start();
    const notAnImage = await attach(Buffer.from('%PDF-1.7'), { contentType: 'image/png' });
    expect(notAnImage.statusCode).toBe(415);
    expect(notAnImage.json()).toMatchObject({ error: 'not_an_image' });
    const declaredOtherwise = await attach(Buffer.from('%PDF-1.7'), { contentType: 'image/tiff' });
    expect(declaredOtherwise.json()).toMatchObject({ error: 'not_an_image' });
    const tooLarge = await attach(Buffer.concat([PNG, Buffer.alloc(LARGEST_ATTACHED_IMAGE_BYTES)]));
    expect(tooLarge.statusCode).toBe(413);
    expect(tooLarge.json()).toMatchObject({ error: 'too_large' });
    for (let each = 0; each < MOST_ATTACHED_IMAGES; each += 1) {
      expect((await attach(PNG)).statusCode).toBe(201);
    }
    const tooMany = await attach(PNG);
    expect(tooMany.statusCode).toBe(409);
    expect(tooMany.json()).toMatchObject({ error: 'too_many' });
    expect(files()).toHaveLength(MOST_ATTACHED_IMAGES);
  });

  it('a face of a window that does not exist takes no image', async () => {
    const { attach } = await start();
    const refused = await attach(PNG, { face: '/dev/nowhere' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'not_here' });
  });

  it('a conversation the face cannot type into takes no image', async () => {
    const { attach, post } = await start();
    await post('/api/assistant/conversation', { project: { sessionId: 'scripted-elsewhere' } });
    expect((await attach(PNG)).json()).toMatchObject({ error: 'not_here' });
  });

  it('the request sent next is typed with the path of each image, the list empties and the file goes after the retention', async () => {
    const { attach, post, snapshot, typed, files, clock } = await start();
    await post('/api/assistant/conversation', { project: { sessionId: 'scripted-vscode' } });
    await attach(PNG);
    await attach(PNG);
    await post('/api/assistant/simulate', { kind: 'pending_request', text: 'termina isso aqui' });
    await post('/api/assistant/pending-request', { action: 'send' });
    const [first, second] = files().map((name) => name);
    expect(typed().at(-1)?.text).toMatch(
      new RegExp(`^termina isso aqui /\\S+/${String(first)} /\\S+/${String(second)}$`, 'u'),
    );
    const paths = typed().at(-1)?.text.split(' ').slice(-2) ?? [];
    expect(paths.every((path) => existsSync(path))).toBe(true);
    expect((await snapshot()).view.attachments).toEqual([]);
    await post('/api/assistant/simulate', { kind: 'pending_request', text: 'e o resto' });
    await post('/api/assistant/pending-request', { action: 'send' });
    expect(typed().at(-1)?.text).toBe('e o resto');
    clock.advance(SENT_IMAGE_RETENTION_MS + LONG);
    expect(files()).toEqual([]);
  });

  it('with review before sending, a spoken request is left in the box with the image paths and the list empties', async () => {
    const { attach, post, snapshot, typed, files, clock } = await start();
    await post('/api/settings', { assistant: { reviewBeforeSending: true } });
    await post('/api/assistant/conversation', { project: { sessionId: 'scripted-vscode' } });
    await attach(PNG);
    const typedBefore = typed().length;
    await post('/api/assistant/talk', { action: 'tap' });
    await post('/api/assistant/simulate', {
      kind: 'say',
      text: 'termina isso aqui',
      durationMs: 300,
    });
    clock.advance(LONG);
    const [image] = files();
    const left = typed().slice(typedBefore);
    expect(left).toEqual([
      expect.objectContaining({ sessionId: 'scripted-vscode', submit: false }),
    ]);
    expect(left[0]?.text).toMatch(new RegExp(`^termina isso aqui /\\S+/${String(image)}$`, 'u'));
    const { view } = await snapshot();
    expect(view.attachments).toEqual([]);
    expect(view.status).toMatchObject({ state: 'idle', pendingRequest: null });
  });

  it('a face with a window keeps its own list, apart from the face in front', async () => {
    const { attach, host, snapshot } = await start();
    host.placeWindowFace(SHOP);
    expect((await attach(PNG, { face: SHOP })).statusCode).toBe(201);
    const { view } = await snapshot();
    expect(view.windows[SHOP]?.attachments).toHaveLength(1);
    expect(view.attachments).toEqual([]);
  });
});
