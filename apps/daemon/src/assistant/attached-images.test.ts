import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@crowd-control/assistant-runtime/testing';
import {
  type AttachedImage,
  LARGEST_ATTACHED_IMAGE_BYTES,
  MOST_ATTACHED_IMAGES,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { counter } from '../testing.ts';
import { createAttachedImages, imageTypeOf, SENT_IMAGE_RETENTION_MS } from './attached-images.ts';

const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIRECTORY = 0o700;
const PERMISSION_BITS = 0o777;
const FACE = 'face-1';
const OTHER_FACE = 'face-2';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const GIF = Buffer.from('GIF89a-the-rest', 'latin1');
const WEBP = Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1');
const PDF = Buffer.from('%PDF-1.7 not an image', 'latin1');

function bench() {
  const directory = join(mkdtempSync(join(tmpdir(), 'attached-images-')), 'pasted-images');
  const clock = manualClock();
  const nextId = counter();
  const changes: { faceId: string; attachments: AttachedImage[] }[] = [];
  const images = createAttachedImages({
    directory,
    newId: () => `image-${String(nextId())}`,
    after: clock.after,
    changed: (faceId, attachments) => {
      changes.push({ faceId, attachments });
    },
  });
  const files = () => readdirSync(directory).sort();
  return { directory, clock, images, changes, files };
}

function attachedId(outcome: ReturnType<ReturnType<typeof bench>['images']['attach']>): string {
  if (!('attached' in outcome)) throw new Error(`refused: ${outcome.refused}`);
  return outcome.attached.id;
}

describe('the images pasted on a face', () => {
  it('the kind of image is read from its first bytes, never from what the sender declares', () => {
    expect(imageTypeOf(PNG)).toBe('image/png');
    expect(imageTypeOf(JPEG)).toBe('image/jpeg');
    expect(imageTypeOf(GIF)).toBe('image/gif');
    expect(imageTypeOf(WEBP)).toBe('image/webp');
    expect(imageTypeOf(PDF)).toBeNull();
    expect(imageTypeOf(Buffer.alloc(0))).toBeNull();
  });

  it('an image is kept in a folder only its owner reads, with the extension of its kind', () => {
    const { images, files, directory } = bench();
    const outcome = images.attach(FACE, PNG);
    expect(outcome).toEqual({ attached: { id: 'image-1', mediaType: 'image/png', bytes: 11 } });
    expect(files()).toEqual(['image-1.png']);
    expect(statSync(join(directory, 'image-1.png')).mode & PERMISSION_BITS).toBe(OWNER_ONLY_FILE);
    expect(statSync(directory).mode & PERMISSION_BITS).toBe(OWNER_ONLY_DIRECTORY);
  });

  it('what is not an image, what is too large and one image too many are refused and not kept', () => {
    const { images, files } = bench();
    expect(images.attach(FACE, PDF)).toEqual({ refused: 'not_an_image' });
    const tooLarge = Buffer.concat([PNG, Buffer.alloc(LARGEST_ATTACHED_IMAGE_BYTES)]);
    expect(images.attach(FACE, tooLarge)).toEqual({ refused: 'too_large' });
    for (let each = 0; each < MOST_ATTACHED_IMAGES; each += 1) attachedId(images.attach(FACE, PNG));
    expect(images.attach(FACE, PNG)).toEqual({ refused: 'too_many' });
    expect(files()).toHaveLength(MOST_ATTACHED_IMAGES);
    expect(images.attach(OTHER_FACE, PNG)).toHaveProperty('attached');
  });

  it('each face has its own list, and every change of a list is told with the whole list', () => {
    const { images, changes } = bench();
    attachedId(images.attach(FACE, PNG));
    attachedId(images.attach(OTHER_FACE, JPEG));
    expect(images.list(FACE).map((image) => image.mediaType)).toEqual(['image/png']);
    expect(images.list(OTHER_FACE).map((image) => image.mediaType)).toEqual(['image/jpeg']);
    expect(changes.map((change) => [change.faceId, change.attachments.length])).toEqual([
      [FACE, 1],
      [OTHER_FACE, 1],
    ]);
  });

  it('removing an image deletes its file at once and tells the shorter list', () => {
    const { images, files, changes } = bench();
    const first = attachedId(images.attach(FACE, PNG));
    attachedId(images.attach(FACE, GIF));
    expect(images.remove(FACE, first)).toBe(true);
    expect(files()).toEqual(['image-2.gif']);
    expect(changes.at(-1)?.attachments.map((image) => image.id)).toEqual(['image-2']);
    expect(images.remove(FACE, first)).toBe(false);
    expect(images.remove(OTHER_FACE, 'image-2')).toBe(false);
  });

  it('sending takes the whole list once, empties it and keeps the files only for the retention', () => {
    const { images, files, changes, clock } = bench();
    attachedId(images.attach(FACE, PNG));
    attachedId(images.attach(FACE, WEBP));
    const taken = images.take(FACE);
    expect(taken.map((image) => [image.mediaType, existsSync(image.path)])).toEqual([
      ['image/png', true],
      ['image/webp', true],
    ]);
    expect(images.list(FACE)).toEqual([]);
    expect(changes.at(-1)).toEqual({ faceId: FACE, attachments: [] });
    expect(images.take(FACE)).toEqual([]);
    clock.advance(SENT_IMAGE_RETENTION_MS - 1);
    expect(files()).toHaveLength(2);
    clock.advance(1);
    expect(files()).toEqual([]);
  });

  it('a new start empties the folder, and clearing deletes what waits and what was sent', () => {
    const directory = join(mkdtempSync(join(tmpdir(), 'attached-images-')), 'pasted-images');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'left-from-before.png'), PNG);
    const clock = manualClock();
    const changes: string[] = [];
    const images = createAttachedImages({
      directory,
      newId: () => `image-${String(changes.length)}`,
      after: clock.after,
      changed: (faceId, attachments) => {
        changes.push(`${faceId}:${String(attachments.length)}`);
      },
    });
    expect(readdirSync(directory)).toEqual([]);
    attachedId(images.attach(FACE, PNG));
    images.take(FACE);
    attachedId(images.attach(OTHER_FACE, PNG));
    images.clear();
    expect(readdirSync(directory)).toEqual([]);
    expect(changes.at(-1)).toBe(`${OTHER_FACE}:0`);
  });
});
