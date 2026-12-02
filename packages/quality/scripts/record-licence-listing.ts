import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { productionLicencesFromPnpm } from '../src/cli.ts';

const REPOSITORY_ROOT = resolve(import.meta.dirname, '../../..');
const RECORDED_LISTING_FILE = resolve(import.meta.dirname, '../fixtures/pnpm-licenses-prod.json');
const INDENT = 2;

function withoutInstallPaths(key: string, value: unknown): unknown {
  return key === 'paths' ? undefined : value;
}

const listing: unknown = JSON.parse(productionLicencesFromPnpm(REPOSITORY_ROOT));
writeFileSync(RECORDED_LISTING_FILE, `${JSON.stringify(listing, withoutInstallPaths, INDENT)}\n`);
