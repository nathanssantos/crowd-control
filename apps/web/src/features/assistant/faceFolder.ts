import { FACE_FOLDER_PARAMETER } from '@crowd-control/protocol';

export function faceFolderOf(search: string): string | null {
  const folder = new URLSearchParams(search).get(FACE_FOLDER_PARAMETER);
  return folder === null || folder === '' ? null : folder;
}
