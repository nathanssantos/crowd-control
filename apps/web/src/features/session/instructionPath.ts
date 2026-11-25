const HOME_FOLDER = /^\/(?:Users|home)\/[^/]+(?=\/)/;
const TRAILING_SLASHES = /\/+$/;

export function instructionPath(path: string, projectFolder: string | null): string {
  const folder = projectFolder?.replace(TRAILING_SLASHES, '') ?? '';
  if (folder !== '' && path.startsWith(`${folder}/`)) return path.slice(folder.length + 1);
  return path.replace(HOME_FOLDER, '~');
}
