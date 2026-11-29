import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const DAEMON_ORIGIN = 'http://127.0.0.1:4317';
const PROOF_BUILD_MODE = 'proofs';
const PROOF_BUILD_DIRECTORY = fileURLToPath(new URL('../../.local/web-proofs', import.meta.url));

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    proxy: {
      '/api': { target: DAEMON_ORIGIN, ws: true },
      '/auth': { target: DAEMON_ORIGIN },
    },
  },
  build: mode === PROOF_BUILD_MODE ? { outDir: PROOF_BUILD_DIRECTORY, emptyOutDir: true } : {},
}));
