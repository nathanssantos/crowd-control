import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type AttachedImage,
  type AttachedImageType,
  type AttachmentRefusal,
  LARGEST_ATTACHED_IMAGE_BYTES,
  MOST_ATTACHED_IMAGES,
} from '@crowd-control/protocol';

export const SENT_IMAGE_RETENTION_MS = 1000 * 60 * 30; // 30 min
const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;

export interface StoredImage extends AttachedImage {
  path: string;
}

export type AttachOutcome = { attached: AttachedImage } | { refused: AttachmentRefusal };

export interface AttachedImagesOptions {
  directory: string;
  newId: () => string;
  after: (delayMs: number, task: () => void) => () => void;
  changed: (faceId: string, attachments: AttachedImage[]) => void;
}

export interface AttachedImages {
  attach: (faceId: string, bytes: Buffer) => AttachOutcome;
  remove: (faceId: string, imageId: string) => boolean;
  take: (faceId: string) => StoredImage[];
  list: (faceId: string) => AttachedImage[];
  clear: () => void;
}

const EXTENSIONS: Record<AttachedImageType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const GIF_SIGNATURES = ['GIF87a', 'GIF89a'];
const RIFF = 'RIFF';
const WEBP = 'WEBP';
const WEBP_MARK_AT = 8;

function startsWithBytes(bytes: Buffer, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

function asciiAt(bytes: Buffer, { at, text }: { at: number; text: string }): boolean {
  return bytes.subarray(at, at + text.length).toString('latin1') === text;
}

export function imageTypeOf(bytes: Buffer): AttachedImageType | null {
  if (startsWithBytes(bytes, PNG_SIGNATURE)) return 'image/png';
  if (startsWithBytes(bytes, JPEG_SIGNATURE)) return 'image/jpeg';
  if (GIF_SIGNATURES.some((text) => asciiAt(bytes, { at: 0, text }))) return 'image/gif';
  if (asciiAt(bytes, { at: 0, text: RIFF }) && asciiAt(bytes, { at: WEBP_MARK_AT, text: WEBP })) {
    return 'image/webp';
  }
  return null;
}

function shownOf({ id, mediaType, bytes }: StoredImage): AttachedImage {
  return { id, mediaType, bytes };
}

function deleteFile(path: string): void {
  rmSync(path, { force: true });
}

function emptyFolder(directory: string): void {
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
}

function roomRefusalOf({
  bytes,
  attachedNow,
}: {
  bytes: Buffer;
  attachedNow: number;
}): AttachmentRefusal | null {
  if (bytes.length > LARGEST_ATTACHED_IMAGE_BYTES) return 'too_large';
  if (attachedNow >= MOST_ATTACHED_IMAGES) return 'too_many';
  return null;
}

interface Kept {
  options: AttachedImagesOptions;
  byFace: Map<string, StoredImage[]>;
  sent: Map<string, () => void>;
}

function listOf(kept: Kept, faceId: string): StoredImage[] {
  return kept.byFace.get(faceId) ?? [];
}

function announce(kept: Kept, faceId: string): void {
  kept.options.changed(faceId, listOf(kept, faceId).map(shownOf));
}

function attach(kept: Kept, { faceId, bytes }: { faceId: string; bytes: Buffer }): AttachOutcome {
  const type = imageTypeOf(bytes);
  if (type === null) return { refused: 'not_an_image' };
  const refusal = roomRefusalOf({ bytes, attachedNow: listOf(kept, faceId).length });
  if (refusal !== null) return { refused: refusal };
  const id = kept.options.newId();
  const path = join(kept.options.directory, `${id}.${EXTENSIONS[type]}`);
  writeFileSync(path, bytes, { mode: OWNER_ONLY_FILE });
  const image: StoredImage = { id, mediaType: type, bytes: bytes.length, path };
  kept.byFace.set(faceId, [...listOf(kept, faceId), image]);
  announce(kept, faceId);
  return { attached: shownOf(image) };
}

function remove(kept: Kept, { faceId, imageId }: { faceId: string; imageId: string }): boolean {
  const found = listOf(kept, faceId).find((image) => image.id === imageId);
  if (found === undefined) return false;
  kept.byFace.set(
    faceId,
    listOf(kept, faceId).filter((image) => image !== found),
  );
  deleteFile(found.path);
  announce(kept, faceId);
  return true;
}

function take(kept: Kept, faceId: string): StoredImage[] {
  const taken = listOf(kept, faceId);
  if (taken.length === 0) return [];
  kept.byFace.delete(faceId);
  for (const image of taken) {
    const deleteLater = kept.options.after(SENT_IMAGE_RETENTION_MS, () => {
      kept.sent.delete(image.path);
      deleteFile(image.path);
    });
    kept.sent.set(image.path, deleteLater);
  }
  announce(kept, faceId);
  return taken;
}

function clear(kept: Kept): void {
  for (const [path, cancel] of [...kept.sent]) {
    cancel();
    deleteFile(path);
  }
  kept.sent.clear();
  const faces = [...kept.byFace.keys()];
  kept.byFace.clear();
  emptyFolder(kept.options.directory);
  for (const faceId of faces) announce(kept, faceId);
}

export function createAttachedImages(options: AttachedImagesOptions): AttachedImages {
  const kept: Kept = { options, byFace: new Map(), sent: new Map() };
  emptyFolder(options.directory);
  return {
    attach: (faceId, bytes) => attach(kept, { faceId, bytes }),
    remove: (faceId, imageId) => remove(kept, { faceId, imageId }),
    take: (faceId) => take(kept, faceId),
    list: (faceId) => listOf(kept, faceId).map(shownOf),
    clear: () => {
      clear(kept);
    },
  };
}
