import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join, resolve, sep } from 'node:path';

export interface DeliveredFile {
  path: string;
  name: string;
  mediaType: string;
  inline: boolean;
  sandboxed: boolean;
  size: number;
}

interface FileType {
  mediaType: string;
  sandboxed?: true;
}

const TEXT = 'text/plain; charset=utf-8';
const SHOWN_IN_THE_BROWSER: Record<string, FileType> = {
  '.png': { mediaType: 'image/png' },
  '.jpg': { mediaType: 'image/jpeg' },
  '.jpeg': { mediaType: 'image/jpeg' },
  '.gif': { mediaType: 'image/gif' },
  '.webp': { mediaType: 'image/webp' },
  '.pdf': { mediaType: 'application/pdf' },
  '.mp4': { mediaType: 'video/mp4' },
  '.webm': { mediaType: 'video/webm' },
  '.txt': { mediaType: TEXT },
  '.md': { mediaType: TEXT },
  '.log': { mediaType: TEXT },
  '.csv': { mediaType: TEXT },
  '.json': { mediaType: TEXT },
  '.html': { mediaType: 'text/html; charset=utf-8', sandboxed: true },
  '.htm': { mediaType: 'text/html; charset=utf-8', sandboxed: true },
  '.svg': { mediaType: 'image/svg+xml', sandboxed: true },
};
const DOWNLOADED = 'application/octet-stream';
const NEVER_SERVED_UNDER_HOME = ['.ssh', '.gnupg', '.aws', '.kube', '.docker', '.netrc', '.npmrc'];

export const SANDBOX_POLICY =
  "sandbox; default-src 'none'; img-src data: 'self'; style-src 'unsafe-inline'";

function isInside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(folder + sep);
}

export function deliveredFileAt(
  projectPath: string,
  handedPath: string,
  neverServed: string[],
): DeliveredFile | null {
  const path = resolve(projectPath, handedPath);
  const refused = [
    ...neverServed.map((folder) => resolve(folder)),
    ...NEVER_SERVED_UNDER_HOME.map((name) => join(homedir(), name)),
  ];
  if (refused.some((folder) => isInside(path, folder))) return null;
  const file = statSync(path, { throwIfNoEntry: false });
  if (!file?.isFile()) return null;
  const type = SHOWN_IN_THE_BROWSER[extname(path).toLowerCase()];
  return {
    path,
    name: basename(path),
    mediaType: type?.mediaType ?? DOWNLOADED,
    inline: type !== undefined,
    sandboxed: type?.sandboxed === true,
    size: file.size,
  };
}

export function dispositionOf(file: DeliveredFile): string {
  const kind = file.inline ? 'inline' : 'attachment';
  return `${kind}; filename*=UTF-8''${encodeURIComponent(file.name)}`;
}
