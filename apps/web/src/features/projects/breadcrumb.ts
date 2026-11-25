export interface Crumb {
  label: string;
  path: string;
}

const SEPARATOR = '/';

export function breadcrumbOf(path: string): Crumb[] {
  const names = path.split(SEPARATOR).filter((name) => name !== '');
  return names.map((label, index) => ({
    label,
    path: `${SEPARATOR}${names.slice(0, index + 1).join(SEPARATOR)}`,
  }));
}

export function folderNameOf(path: string): string {
  return breadcrumbOf(path).at(-1)?.label ?? '';
}
