import { join } from 'node:path';
import { defineConfig } from 'vite';

const STAGE = process.env.CROWD_CONTROL_STAGE ?? join(import.meta.dirname, 'stage', 'service');

export default defineConfig({
  root: join(import.meta.dirname, '..', 'daemon'),
  ssr: { noExternal: [/^@crowd-control\//] },
  build: {
    target: 'node24',
    outDir: join(STAGE, 'dist'),
    emptyOutDir: true,
    ssr: join(import.meta.dirname, '..', 'daemon', 'src', 'main.ts'),
    rolldownOptions: { output: { entryFileNames: 'main.js', format: 'es' } },
  },
});
