import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createDeliveryReader,
  DeliveriesFailed,
  type DeliveryReaderOptions,
  deliveryReaderOptions,
} from './deliveries.ts';
import type { RunPython } from './skill-files.ts';
import { createWorkProject, type WorkProject } from './work-fixtures.ts';

const MEASURED_AT = '2026-11-25T12:30:00.000Z';

function readerOptions(project: WorkProject): DeliveryReaderOptions {
  return deliveryReaderOptions(
    {
      python: 'python3',
      personalSkillsDirectory: project.personalSkillsDirectory,
      dataDirectory: project.dataDirectory,
    },
    () => new Date(MEASURED_AT),
  );
}

describe('the deliveries in flight of a project', () => {
  it('before the first measurement there is nothing to show, and nothing is measured by looking', () => {
    const project = createWorkProject();
    const run = vi.fn<RunPython>();
    const reader = createDeliveryReader({ ...readerOptions(project), run });
    expect(reader.latest(project.path)).toEqual({ available: true, snapshot: null });
    expect(run).not.toHaveBeenCalled();
  });

  it('a project without the registry script has no deliveries', async () => {
    const project = createWorkProject();
    rmSync(join(project.path, '.claude', 'skills', 'queue', 'deliveries.py'));
    const reader = createDeliveryReader(readerOptions(project));
    expect(reader.latest(project.path)).toEqual({ available: false, snapshot: null });
    expect(await reader.measure(project.path)).toEqual({ available: false, snapshot: null });
  });

  it('a measurement brings the stage, what is missing and whose turn it is', async () => {
    const project = createWorkProject();
    const reader = createDeliveryReader(readerOptions(project));
    const { snapshot } = await reader.measure(project.path);
    expect(snapshot?.measuredAt).toBe(MEASURED_AT);
    expect(snapshot?.warnings).toEqual(['delivery.nag_after_hours ausente no projeto.json']);
    expect(snapshot?.deliveries[0]).toEqual({
      review: '12',
      title: 'feat: supplier form',
      url: 'https://example.test/shop/pull/12',
      branch: 'feat/supplier-form',
      target: 'main',
      stage: 'review_draft',
      turnOf: 'mim',
      missing: 'motivo do rascunho nao registrado',
      actions: ['update_base', 'log_hours'],
      pipeline: 'success',
      behindBase: 3,
      tag: null,
      card: 'SHOP-3',
      cardStatus: null,
      cardShouldBe: null,
      hoursLogged: 1.5,
      problem: null,
    });
    expect(snapshot?.deliveries[1]).toMatchObject({
      stage: 'merged',
      cardStatus: 'development',
      cardShouldBe: 'review',
    });
    expect(snapshot?.deliveries[2]).toMatchObject({
      review: '5',
      problem: 'nao consegui ler a revisao',
    });
    expect(reader.latest(project.path).snapshot).toEqual(snapshot);
  });

  it('the last measurement survives a restart of the service', async () => {
    const project = createWorkProject();
    const { snapshot } = await createDeliveryReader(readerOptions(project)).measure(project.path);
    expect(createDeliveryReader(readerOptions(project)).latest(project.path).snapshot).toEqual(
      snapshot,
    );
  });

  it('a script that fails keeps the last good measurement', async () => {
    const project = createWorkProject();
    const reader = createDeliveryReader(readerOptions(project));
    const first = await reader.measure(project.path);
    project.mark('deliveries-broken');
    await expect(reader.measure(project.path)).rejects.toBeInstanceOf(DeliveriesFailed);
    expect(reader.latest(project.path)).toEqual(first);
  });

  it('two measurements asked together run the script once', async () => {
    const project = createWorkProject();
    const run = vi.fn<RunPython>(() => Promise.resolve('{"deliveries":[]}'));
    const reader = createDeliveryReader({ ...readerOptions(project), run });
    await Promise.all([reader.measure(project.path), reader.measure(project.path)]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('a stage the script did not say is shown as unknown, not dropped', async () => {
    const project = createWorkProject();
    const run = vi.fn<RunPython>(() => Promise.resolve('{"deliveries":[{"review":"7"}]}'));
    const { snapshot } = await createDeliveryReader({ ...readerOptions(project), run }).measure(
      project.path,
    );
    expect(snapshot?.deliveries[0]).toMatchObject({ review: '7', stage: '?' });
  });
});
