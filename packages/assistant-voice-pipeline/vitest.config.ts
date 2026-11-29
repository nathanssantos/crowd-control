import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['src/**/*.integration.test.ts'],
    coverage: {
      include: [
        'src/core.ts',
        'src/capture.ts',
        'src/helperEvents.ts',
        'src/pipelineContext.ts',
        'src/pipelineTypes.ts',
        'src/talk.ts',
        'src/voiceCommands.ts',
        'src/voiceEvents.ts',
        'src/voiceInstall.ts',
        'src/desktop.ts',
        'src/mapping.ts',
        'src/voiceProtocol.ts',
        'src/wakeDiagnostics.ts',
        'src/live/options.ts',
        'src/live/liveLog.ts',
        'src/live/permission.ts',
        'src/live/echoBrain.ts',
        'src/live/serviceLog.ts',
      ],
      thresholds: { lines: 95, branches: 90, functions: 95, statements: 95 },
    },
  },
});
