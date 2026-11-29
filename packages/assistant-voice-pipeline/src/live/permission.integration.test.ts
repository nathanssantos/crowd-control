import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { AssistantHelper } from '@crowd-control/assistant-helper-client';
import { describe, expect, it } from 'vitest';
import { helperBinary } from '../integration-rig.ts';
import { DENIED_LINE, ensureMicrophone } from './permission.ts';

describe('the microphone permission against the helper in test mode', () => {
  it('a denied microphone goes on without it and never asks', async () => {
    const folder = mkdtempSync('/tmp/ccm-');
    const helper = await AssistantHelper.start(
      {
        mode: 'test',
        binary: helperBinary,
        dataDirectory: join(folder, 'h'),
        denyAllPermissions: true,
      },
      { logger: { warn: () => undefined } },
    );
    try {
      const asked: string[] = [];
      const observed = {
        command: ((name: Parameters<typeof helper.command>[0], params?: object) => {
          asked.push(name);
          return helper.command(name, params);
        }) as typeof helper.command,
      };
      const printed: string[] = [];
      const decision = await ensureMicrophone(observed, {
        io: {
          print: (line) => printed.push(line),
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
          now: Date.now,
        },
      });
      expect(decision).toBe('denied');
      expect(printed).toEqual([DENIED_LINE]);
      expect(asked).toEqual(['permissions.status']);
    } finally {
      await helper.stop();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
