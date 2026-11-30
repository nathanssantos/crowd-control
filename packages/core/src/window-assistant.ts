export interface FolderAssistant {
  id: string;
  name: string;
  folder: string;
}

function withoutTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

export function assistantOfWindow(
  assistants: readonly FolderAssistant[],
  window: { workspaceFolders: readonly string[]; rootId: string },
): FolderAssistant | null {
  const folders = window.workspaceFolders.map(withoutTrailingSlash);
  for (const folder of folders) {
    const own = assistants.find((each) => withoutTrailingSlash(each.folder) === folder);
    if (own !== undefined) return own;
  }
  return assistants.find((each) => each.id === window.rootId) ?? null;
}
