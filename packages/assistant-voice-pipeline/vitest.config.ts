import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['src/**/*.integration.test.ts'],
    coverage: {
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/testing-fakes.ts',
        'src/integration-rig.ts',
        'src/factory.ts',
        'src/voiceProcess.ts',
        'src/live/main.ts',
        'src/live/service.ts',
        'src/live/session.ts',
      ],
      thresholds: { lines: 95, branches: 90, functions: 95, statements: 95 },
    },
  },
});
