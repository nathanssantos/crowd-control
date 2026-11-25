import { chmodSync, cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { electronBinary, ROOT, run } from './electron.js';

const REPOSITORY = join(ROOT, '..', '..');
const STAGE = join(ROOT, 'stage');
const SERVICE = join(STAGE, 'service');
const WEB = join(REPOSITORY, 'apps', 'web', 'dist');
const ELECTRON_VERSION = '45.3.0';
const TRUSTED_BY_THE_MACHINE = { ...process.env, NODE_OPTIONS: '--use-system-ca' };
const ENTRY = "delete process.env.ELECTRON_RUN_AS_NODE;\nawait import('./main.js');\n";
const LEFT_OUT = ['@crowd-control', 'tsx', 'esbuild', '@esbuild', 'typescript'];
const LEFT_IN_THE_PACKAGE = [
  'src',
  'scripts',
  'fixtures',
  'coverage',
  'tsconfig.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
];
const EXECUTABLE = 0o755;

if (process.platform !== 'darwin') {
  process.stderr.write('The local build makes a macOS image, on macOS only.\n');
  process.exit(1);
}

electronBinary();
rmSync(STAGE, { recursive: true, force: true });
run('pnpm', ['--filter', '@crowd-control/web', 'build'], { cwd: REPOSITORY });
run('pnpm', ['bundle'], { cwd: ROOT });
run(
  'pnpm',
  [
    '--filter',
    '@crowd-control/daemon',
    'deploy',
    '--prod',
    '--config.inject-workspace-packages=true',
    '--config.node-linker=hoisted',
    SERVICE,
  ],
  { cwd: REPOSITORY },
);
for (const name of LEFT_OUT) {
  rmSync(join(SERVICE, 'node_modules', name), { recursive: true, force: true });
}
for (const left of LEFT_IN_THE_PACKAGE) {
  rmSync(join(SERVICE, left), { recursive: true, force: true });
}
for (const helper of ['darwin-arm64', 'darwin-x64']) {
  const path = join(SERVICE, 'node_modules', 'node-pty', 'prebuilds', helper, 'spawn-helper');
  if (existsSync(path)) chmodSync(path, EXECUTABLE);
}
run('pnpm', ['exec', 'vite', 'build', '--config', 'service.vite.config.ts'], {
  cwd: ROOT,
  env: { ...process.env, CROWD_CONTROL_STAGE: SERVICE },
});
writeFileSync(join(SERVICE, 'dist', 'entry.js'), ENTRY);
if (!existsSync(join(SERVICE, 'bridge'))) {
  cpSync(join(REPOSITORY, 'apps', 'daemon', 'bridge'), join(SERVICE, 'bridge'), {
    recursive: true,
  });
}

const configuration = {
  appId: 'local.crowdcontrol.panel',
  productName: 'Crowd Control',
  directories: { app: ROOT, output: join(ROOT, 'release') },
  files: ['dist/**', 'package.json', '!node_modules/**'],
  extraResources: [
    { from: WEB, to: 'web' },
    { from: join(ROOT, 'assets'), to: 'assets' },
  ],
  asar: true,
  afterPack: join(ROOT, 'scripts', 'after-pack.cjs'),
  npmRebuild: false,
  nodeGypRebuild: false,
  electronVersion: ELECTRON_VERSION,
  electronDist: join(electronBinary(), '..', '..', '..', '..'),
  mac: {
    target: ['dmg'],
    category: 'public.app-category.developer-tools',
    icon: join(ROOT, 'assets', 'icon.png'),
    identity: null,
    hardenedRuntime: false,
  },
};
writeFileSync(join(STAGE, 'builder.json'), JSON.stringify(configuration, null, 2));
run('pnpm', ['exec', 'electron-builder', '--mac', '--config', join(STAGE, 'builder.json')], {
  cwd: ROOT,
  env: TRUSTED_BY_THE_MACHINE,
});
