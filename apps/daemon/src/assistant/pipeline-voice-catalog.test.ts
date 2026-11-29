import type { AssistantVoice } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  createPipelineVoiceCatalog,
  type VoicePort,
  voiceRefusal,
} from './pipeline-voice-catalog.ts';

function voice(id: string, installed: boolean): AssistantVoice {
  return {
    id,
    label: id,
    language: id.startsWith('p') ? 'pt-BR' : 'en-US',
    accent: 'x',
    gender: 'female',
    grade: null,
    installed,
    sizeBytes: 1,
  };
}

function port(voices: AssistantVoice[], result: Awaited<ReturnType<VoicePort['installVoice']>>) {
  const installs: string[] = [];
  const fake: VoicePort = {
    voices: () => Promise.resolve(voices),
    installVoice: (id) => {
      installs.push(id);
      if (result.installed) {
        const index = voices.findIndex((each) => each.id === id);
        if (index >= 0) voices[index] = voice(id, true);
      }
      return Promise.resolve(result);
    },
  };
  return { fake, installs };
}

describe('the voices from the voice pipeline', () => {
  it('lists what the process reports once refreshed, and says when it changed', async () => {
    let changes = 0;
    const { fake } = port([voice('pm_alex', true)], { installed: true, sizeBytes: 1 });
    const catalog = createPipelineVoiceCatalog(fake, () => {
      changes += 1;
    });
    expect(catalog.list()).toEqual([]);
    await catalog.refresh();
    expect(catalog.list()).toEqual([voice('pm_alex', true)]);
    expect(changes).toBe(1);
  });

  it('installs a voice only when asked, and lists it installed', async () => {
    const { fake, installs } = port([voice('af_heart', false)], { installed: true, sizeBytes: 1 });
    const catalog = createPipelineVoiceCatalog(fake);
    await catalog.refresh();
    expect(installs).toEqual([]);
    expect(await catalog.install('af_heart')).toEqual({
      kind: 'installed',
      voice: voice('af_heart', true),
    });
    expect(installs).toEqual(['af_heart']);
    expect(catalog.list()[0]?.installed).toBe(true);
  });

  it.each(['tls', 'checksum', 'network', 'unknown_voice'] as const)(
    'a refused install says %s',
    async (reason) => {
      const { fake } = port([voice('af_heart', false)], { installed: false, reason });
      expect(await createPipelineVoiceCatalog(fake).install('af_heart')).toEqual({
        kind: 'refused',
        reason,
      });
    },
  );

  it('a voice is refused as the voice when it is not installed or not known, never blindly', () => {
    const voices = [voice('pm_alex', true), voice('af_heart', false)];
    expect(voiceRefusal(voices, 'pm_alex')).toBeNull();
    expect(voiceRefusal(voices, 'af_heart')).toContain('Install it first');
    expect(voiceRefusal(voices, 'nobody')).toContain('no voice nobody');
    expect(voiceRefusal([], 'af_heart')).toBeNull();
  });
});
