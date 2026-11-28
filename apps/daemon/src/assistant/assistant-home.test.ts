import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { assistantHomeOf, ensureAssistantHome } from './assistant-home.ts';

describe('the home of the assistant', () => {
  it('is a folder named after no one inside the folder of the projects', () => {
    expect(assistantHomeOf({ alertsEnabled: true, projectsFolder: '/dev' }, '/home')).toBe(
      '/dev/assistant',
    );
  });

  it('without a folder of the projects chosen, it goes under the folder the browser starts in', () => {
    expect(assistantHomeOf({ alertsEnabled: true }, '/home')).toBe('/home/assistant');
  });

  it('the setting wins', () => {
    expect(
      assistantHomeOf(
        { alertsEnabled: true, assistant: { ...DEFAULT_ASSISTANT_SETTINGS, home: '/elsewhere' } },
        '/home',
      ),
    ).toBe('/elsewhere');
  });

  it('is created when missing', () => {
    const home = join(mkdtempSync(join(tmpdir(), 'home-')), 'assistant');
    expect(ensureAssistantHome(home)).toBe(home);
    expect(existsSync(home)).toBe(true);
  });
});
