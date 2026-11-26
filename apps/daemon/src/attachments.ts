import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Attachment,
  type AttachmentUpload,
  MAX_ATTACHMENT_BYTES,
} from '@crowd-control/protocol';
import type { Database } from 'better-sqlite3';

const IMAGE_MEDIA_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export class AttachmentRefused extends Error {}

export interface StoredAttachment extends Attachment {
  dataBase64: string;
}

export interface AttachmentStore {
  save(upload: AttachmentUpload): StoredAttachment;
  read(attachmentId: string): { attachment: Attachment; bytes: Buffer } | null;
  stored: (attachmentId: string) => StoredAttachment | null;
}

interface AttachmentRow {
  id: string;
  name: string;
  media_type: string;
  size: number;
}

const BASE64 = /^[A-Z0-9+/]*={0,2}$/i;
const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;

export function createAttachmentStore(database: Database, directory: string): AttachmentStore {
  mkdirSync(directory, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  database.exec(`
    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      media_type TEXT NOT NULL,
      size INTEGER NOT NULL
    );
  `);
  const insert = database.prepare<[string, string, string, number]>(
    'INSERT INTO attachments (id, name, media_type, size) VALUES (?, ?, ?, ?)',
  );
  const select = database.prepare<[string], AttachmentRow>(
    'SELECT id, name, media_type, size FROM attachments WHERE id = ?',
  );

  function read(attachmentId: string): { attachment: Attachment; bytes: Buffer } | null {
    const row = select.get(attachmentId);
    if (!row) return null;
    return {
      attachment: { id: row.id, name: row.name, mediaType: row.media_type, size: row.size },
      bytes: readFileSync(join(directory, row.id)),
    };
  }

  return {
    save(upload) {
      if (!IMAGE_MEDIA_TYPES.has(upload.mediaType)) {
        throw new AttachmentRefused(`unsupported attachment type: ${upload.mediaType}`);
      }
      if (!BASE64.test(upload.dataBase64)) {
        throw new AttachmentRefused(`attachment is not valid base64: ${upload.name}`);
      }
      const bytes = Buffer.from(upload.dataBase64, 'base64');
      if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) {
        throw new AttachmentRefused(`attachment is empty or larger than the limit: ${upload.name}`);
      }
      const id = randomUUID();
      writeFileSync(join(directory, id), bytes, { mode: OWNER_ONLY_FILE });
      insert.run(id, upload.name, upload.mediaType, bytes.length);
      return {
        id,
        name: upload.name,
        mediaType: upload.mediaType,
        size: bytes.length,
        dataBase64: upload.dataBase64,
      };
    },
    read,
    stored(attachmentId) {
      try {
        const found = read(attachmentId);
        return found ? { ...found.attachment, dataBase64: found.bytes.toString('base64') } : null;
      } catch {
        return null;
      }
    },
  };
}
