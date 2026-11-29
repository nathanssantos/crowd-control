import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isRunning } from '@crowd-control/assistant-helper-client';
import { LEVELS_BAND_COUNT } from '@crowd-control/protocol';
import { z } from 'zod';
import { Rig, spokenWav, TEST_NAME, uptimeNs, waitFor } from './integration-rig.ts';

const rig = new Rig();
const PLAYING_BEFORE_STOP_MS = 300;
const PHRASES = [`ei ${TEST_NAME}`, `ô ${TEST_NAME}`];
const LONG_TEXT =
  'O loop da loja está parado desde cedo. Eu já avisei o time e estou esperando a resposta. ';

beforeAll(async () => {
  await rig.start();
});

afterAll(async () => {
  await rig.close();
});

describe('the voice pipeline against the real helper and voice process, in test mode', () => {
  it('a wake phrase and a request in one breath give the port wake and utterance', async () => {
    const wav = spokenWav(rig.root, 'wake', [1.0, `Ei, ${TEST_NAME}, abre o loop da loja.`, 2.0]);
    rig.running.pipeline.send({ kind: 'wake_by_voice', enabled: true, phrases: PHRASES });
    const marker = uptimeNs();
    await rig.play(wav);
    const wake = await rig.next('wake', marker, 30_000);
    expect(wake.event.phrase).toBe(`ei ${TEST_NAME}`);
    const utterance = await rig.next('utterance', marker, 60_000);
    expect(utterance.event.utterance.text.toLowerCase()).toContain('loja');
    expect(utterance.event.utterance.overlapsAssistantSpeech).toBe(false);
    rig.running.pipeline.send({ kind: 'wake_by_voice', enabled: false, phrases: PHRASES });
  });

  it('push-to-talk on the global hotkey gives the utterance without a phrase', async () => {
    const wav = spokenWav(rig.root, 'ptt', [0.5, 'Pausa o loop do crowd control.', 2.0]);
    const { helper } = rig.running;
    await rig.stopCapture();
    await helper.command('test.setCaptureFile', { path: wav.path });
    const marker = uptimeNs();
    await helper.command('test.injectHotkey', { phase: 'pressed' });
    expect((await rig.next('push_to_talk', marker, 3_000)).event.pressed).toBe(true);
    await rig.next('speech_ended', marker, 20_000);
    await helper.command('test.injectHotkey', { phase: 'released' });
    expect(
      (await rig.next('push_to_talk', marker, 3_000, (event) => !event.pressed)).event.pressed,
    ).toBe(false);
    const utterance = await rig.next('utterance', marker, 60_000);
    expect(utterance.event.utterance.text.toLowerCase()).toContain('crowd control');
    expect(rig.received.some((each) => each.uptimeNs >= marker && each.event.kind === 'wake')).toBe(
      false,
    );
  });

  it('speak gives output levels and spoken(true)', async () => {
    const marker = uptimeNs();
    rig.running.pipeline.send({
      kind: 'speak',
      speechId: 'say-1',
      text: 'O build passou.',
      voice: 'pm_alex',
    });
    await rig.next('levels', marker, 30_000, (event) => event.output > 0.01);
    const spoken = await rig.next('spoken', marker, 30_000, (event) => event.speechId === 'say-1');
    expect(spoken.event.completed).toBe(true);
  });

  it('the spectrum reaches the port: the voice moves the output bands, a person moves the input bands', async () => {
    const lit = (bands: readonly number[] | undefined) =>
      (bands ?? []).filter((band) => band > 0).length;
    const marker = uptimeNs();
    rig.running.pipeline.send({
      kind: 'speak',
      speechId: 'bands-1',
      text: 'O deploy terminou e a loja voltou ao ar.',
      voice: 'pm_alex',
    });
    const spoken = await rig.next('levels', marker, 30_000, (event) => lit(event.outputBands) >= 8);
    expect(spoken.event.outputBands).toHaveLength(LEVELS_BAND_COUNT);
    await rig.next('spoken', marker, 30_000, (event) => event.speechId === 'bands-1');

    const heard = uptimeNs();
    await rig.play(spokenWav(rig.root, 'bands', [0.3, 'Abre o painel da loja, por favor.', 0.5]));
    const person = await rig.next('levels', heard, 30_000, (event) => lit(event.inputBands) >= 8);
    expect(person.event.inputBands).toHaveLength(LEVELS_BAND_COUNT);
  });

  it('stop_speaking gives spoken(false) quickly', async () => {
    const { pipeline, helper } = rig.running;
    const audibleFrom = new Promise<number>((resolve) => {
      const stop = helper.on('play.started', (data) => {
        if (data.speech !== 'long-1') return;
        stop();
        resolve(data.audibleFromUptimeNs);
      });
    });
    pipeline.send({ kind: 'speak', speechId: 'long-1', text: LONG_TEXT, voice: 'pm_alex' });
    await rig.audibleFor(await audibleFrom, PLAYING_BEFORE_STOP_MS);
    const sentAt = uptimeNs();
    pipeline.send({ kind: 'stop_speaking' });
    const spoken = await rig.next('spoken', sentAt, 5_000, (event) => event.speechId === 'long-1');
    expect(spoken.event.completed).toBe(false);
    expect((spoken.uptimeNs - sentAt) / 1e6).toBeLessThan(300);
  });

  it('mute releases the capture device', async () => {
    const { pipeline, helper } = rig.running;
    await rig.play(rig.silence(6));
    await waitFor(() => pipeline.diagnostics().capturing, 5_000, 'the capture');
    expect((await helper.command('capture.status')).capturing).toBe(true);
    pipeline.send({ kind: 'mute', muted: true });
    await waitFor(() => !pipeline.diagnostics().capturing, 5_000, 'the release');
    const status = await helper.command('capture.status');
    expect(status.capturing).toBe(false);
    expect(status.heldByThisProcess).toBe(false);
    pipeline.send({ kind: 'mute', muted: false });
    pipeline.send({ kind: 'close_microphone' });
  });

  it("a person's speech over the assistant gives speech_started with overlapsAssistant", async () => {
    const wav = spokenWav(rig.root, 'overlap', [0.3, `Ei, ${TEST_NAME}, para de falar.`, 1.0]);
    const { pipeline, helper } = rig.running;
    const started = new Promise<void>((resolve) => {
      const stop = helper.on('play.started', (data) => {
        if (data.speech !== 'long-2') return;
        stop();
        resolve();
      });
    });
    pipeline.send({
      kind: 'speak',
      speechId: 'long-2',
      text: LONG_TEXT + LONG_TEXT,
      voice: 'pm_alex',
    });
    await started;
    const marker = uptimeNs();
    await rig.play(wav);
    const speech = await rig.next('speech_started', marker, 20_000);
    expect(speech.event.overlapsAssistant).toBe(true);
    pipeline.send({ kind: 'stop_speaking' });
    await rig.next('spoken', marker, 5_000, (event) => event.speechId === 'long-2');
  });

  it('the voice process comes back after it is killed, and speaks again', async () => {
    const { pipeline, voice } = rig.running;
    const firstChild = voice.pid;
    const hello = z
      .object({ pid: z.number(), children: z.array(z.object({ pid: z.number() })) })
      .parse(await voice.command('voice.hello'));
    const whisperServers = hello.children.map((child) => child.pid);
    expect(whisperServers.length).toBeGreaterThan(0);
    process.kill(hello.pid, 'SIGKILL');
    await waitFor(() => voice.pid !== firstChild, 30_000, 'a new voice process');
    await rig.modelsReady();
    for (const server of whisperServers) expect(isRunning(server)).toBe(false);
    const marker = uptimeNs();
    pipeline.send({ kind: 'speak', speechId: 'after-voice', text: 'Voltei.', voice: 'pm_alex' });
    expect(
      (await rig.next('spoken', marker, 60_000, (event) => event.speechId === 'after-voice')).event
        .completed,
    ).toBe(true);
  });

  it('the helper comes back after it is killed, and speaks again', async () => {
    const { pipeline, helper } = rig.running;
    const firstPid = helper.pid;
    const reconnected = new Promise<void>((resolve) => {
      const leave = helper.onConnectionChange((state) => {
        if (state !== 'connected') return;
        leave();
        resolve();
      });
    });
    process.kill(firstPid, 'SIGKILL');
    await waitFor(() => helper.pid !== firstPid, 10_000, 'a new helper');
    await reconnected;
    const marker = uptimeNs();
    pipeline.send({
      kind: 'speak',
      speechId: 'after-helper',
      text: 'Voltei de novo.',
      voice: 'pm_alex',
    });
    expect(
      (await rig.next('spoken', marker, 60_000, (event) => event.speechId === 'after-helper')).event
        .completed,
    ).toBe(true);
  });
});
