import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/vscode/**', 'src/testing/**'],
      thresholds: { lines: 95, branches: 90, functions: 95, statements: 95 },
    },
  },
});
