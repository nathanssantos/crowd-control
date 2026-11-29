import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/testing/**',
        'src/vscode/account-moves.ts',
        'src/vscode/assistant-commands.ts',
        'src/vscode/assistant-face.ts',
        'src/vscode/dictation.ts',
        'src/vscode/extension-commands.ts',
        'src/vscode/extension-hub.ts',
        'src/vscode/extension.ts',
        'src/vscode/node-tree.ts',
        'src/vscode/screen-panels.ts',
        'src/vscode/terminal-focus.ts',
        'src/vscode/terminal-openings.ts',
        'src/vscode/window-alerts.ts',
        'src/vscode/window-presence.ts',
      ],
      thresholds: { lines: 95, branches: 90, functions: 95, statements: 95 },
    },
  },
});
