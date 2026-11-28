import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rig, spokenWav, TEST_SETTINGS, uptimeNs } from './integration-rig.ts';

const OTHER_NAME = 'Nina';
const rig = new Rig(() => ({
  ...TEST_SETTINGS,
  name: OTHER_NAME,
  wakePhrases: [...DEFAULT_ASSISTANT_SETTINGS.wakePhrases],
}));

beforeAll(async () => {
  await rig.start();
  rig.running.pipeline.send({ kind: 'wake_by_voice', enabled: true, phrases: [] });
});

afterAll(async () => {
  await rig.close();
});

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('an assistant with another name', () => {
  it('the voice process takes the default templates with the new name, and answers to it', async () => {
    const marker = uptimeNs();
    await rig.play(
      spokenWav(rig.root, 'rename-new', [1.0, `Oi, ${OTHER_NAME}, abre o loop da loja.`, 1.0]),
    );
    const wake = await rig.next('wake', marker, 60_000);
    expect(wake.event.phrase).toBe(`oi ${OTHER_NAME}`);
  });

  it('the default name no longer calls it', async () => {
    const marker = uptimeNs();
    await rig.play(
      spokenWav(rig.root, 'rename-old', [
        1.0,
        `Oi, ${DEFAULT_ASSISTANT_SETTINGS.name}, abre o loop da loja.`,
        1.0,
      ]),
    );
    await wait(8000);
    expect(
      rig.received.filter((each) => each.uptimeNs > marker && each.event.kind === 'wake'),
    ).toEqual([]);
  });
});
