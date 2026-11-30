import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

export function sameFolder(left: string, right: string): boolean {
  const real = (path: string) => (existsSync(path) ? realpathSync(path) : resolve(path));
  return real(left) === real(right);
}
