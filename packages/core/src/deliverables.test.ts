import { describe, expect, it } from 'vitest';
import { HAND_OVER_TOOL } from '@crowd-control/protocol';
import {
  type Deliverable,
  deliverableFrom,
  type FinishedTool,
  withDeliverable,
} from './deliverables.ts';
import { FIXTURE_TIME } from './fixtures.ts';

function tool(parts: Partial<FinishedTool>): FinishedTool {
  return {
    toolUseId: 't1',
    name: 'Bash',
    input: {},
    output: '',
    structured: null,
    byMainAgent: true,
    isError: false,
    at: FIXTURE_TIME,
    ...parts,
  };
}

function handOver(input: Record<string, unknown>, parts: Partial<FinishedTool> = {}) {
  return deliverableFrom(tool({ name: HAND_OVER_TOOL, input, ...parts }));
}

describe('what counts as a deliverable', () => {
  it('a page the agent published', () => {
    const page = deliverableFrom(
      tool({ name: 'Artifact', structured: { url: 'https://pages.test/a1', title: 'Report' } }),
    );
    expect(page).toMatchObject({ kind: 'page', title: 'Report', url: 'https://pages.test/a1' });
  });

  it('a review the agent opened from the command line', () => {
    const review = deliverableFrom(
      tool({
        input: { command: 'gh pr create --base develop --fill' },
        output: 'https://github.test/shop/app/pull/12',
      }),
    );
    expect(review).toMatchObject({ kind: 'review', url: 'https://github.test/shop/app/pull/12' });
  });

  it('a file the agent hands over, served by the panel under the call that delivered it', () => {
    expect(
      handOver({ title: 'Monthly report', path: '/repos/shop/out/report.pdf', note: 'Final.' }),
    ).toMatchObject({
      kind: 'file',
      title: 'Monthly report',
      path: '/repos/shop/out/report.pdf',
      url: '/api/deliverables/t1',
      note: 'Final.',
    });
  });

  it('a link the agent hands over keeps the kind it declared, and is a page when it declared none', () => {
    expect(
      handOver({ title: 'Spec', url: 'https://docs.test/d1', kind: 'document' }),
    ).toMatchObject({
      kind: 'document',
      url: 'https://docs.test/d1',
      path: null,
    });
    expect(handOver({ title: 'Site', url: 'https://site.test' })?.kind).toBe('page');
    expect(handOver({ title: 'Site', url: 'https://site.test', kind: 'made-up' })?.kind).toBe(
      'page',
    );
  });

  it('a path is always a file, whatever kind was declared', () => {
    expect(handOver({ title: 'Sheet', path: 'out/sheet.xlsx', kind: 'page' })?.kind).toBe('file');
  });

  it('who delivered it is kept: the project agent or one it launched', () => {
    expect(handOver({ title: 'A', path: 'a.pdf' }, { byMainAgent: false })?.byMainAgent).toBe(
      false,
    );
  });

  it('a hand over with both a path and a link, or with neither, delivers nothing', () => {
    expect(handOver({ title: 'A', path: 'a.pdf', url: 'https://a.test' })).toBeNull();
    expect(handOver({ title: 'A' })).toBeNull();
    expect(handOver({ title: 'A', path: '   ' })).toBeNull();
  });

  it('a call that failed delivers nothing', () => {
    expect(handOver({ title: 'A', path: 'a.pdf' }, { isError: true })).toBeNull();
    expect(
      deliverableFrom(
        tool({ name: 'Artifact', structured: { url: 'https://pages.test/a1' }, isError: true }),
      ),
    ).toBeNull();
  });

  it('any other tool delivers nothing', () => {
    expect(deliverableFrom(tool({ name: 'Write', input: { file_path: 'notes.md' } }))).toBeNull();
    expect(deliverableFrom(tool({ input: { command: 'gh pr view 12' } }))).toBeNull();
  });
});

describe('the same thing delivered again', () => {
  const first: Deliverable = {
    id: 't1',
    kind: 'page',
    title: 'Report',
    url: 'https://pages.test/a1',
    path: null,
    note: '',
    toolUseId: 't1',
    byMainAgent: true,
    at: FIXTURE_TIME,
    updatedAt: null,
  };

  it('a page published again at the same address updates the entry instead of adding one', () => {
    const again = { ...first, id: 't2', toolUseId: 't2', title: 'Report, second cut', at: 'later' };
    const { deliverables, delivered, isUpdate } = withDeliverable([first], again);
    expect(isUpdate).toBe(true);
    expect(deliverables).toEqual([delivered]);
    expect(delivered).toMatchObject({
      id: 't1',
      title: 'Report, second cut',
      at: FIXTURE_TIME,
      updatedAt: 'later',
      toolUseId: 't2',
    });
  });

  it('a file handed over again is the same file when the path is the same', () => {
    const file = {
      ...first,
      kind: 'file' as const,
      path: 'out/a.pdf',
      url: '/api/deliverables/t1',
    };
    const again = { ...file, id: 't2', toolUseId: 't2', url: '/api/deliverables/t2', title: '' };
    const { deliverables, delivered, isUpdate } = withDeliverable([file], again);
    expect(isUpdate).toBe(true);
    expect(deliverables).toHaveLength(1);
    expect(delivered).toMatchObject({ title: 'Report', url: '/api/deliverables/t2' });
  });

  it('another address or another path is another deliverable', () => {
    const other = { ...first, id: 't2', toolUseId: 't2', url: 'https://pages.test/a2' };
    const { deliverables, isUpdate } = withDeliverable([first], other);
    expect(isUpdate).toBe(false);
    expect(deliverables.map((entry) => entry.id)).toEqual(['t1', 't2']);
  });

  it('an update says who made the update', () => {
    const again = { ...first, id: 't2', toolUseId: 't2', byMainAgent: false, at: 'later' };
    expect(withDeliverable([first], again).delivered.byMainAgent).toBe(false);
  });

  it('a file and a page never count as the same thing', () => {
    const file = { ...first, id: 't2', toolUseId: 't2', kind: 'file' as const, path: 'a.pdf' };
    expect(withDeliverable([first], file).isUpdate).toBe(false);
  });
});
