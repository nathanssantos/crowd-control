import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkMemory,
  fileHash,
  MEMORY_FILE,
  pendingRecords,
  readMemory,
  stampRecord,
  writeMemory,
} from './harness-memory.ts';
import type { Cause, HarnessMemory, SimRecord } from './schema.ts';
import { runSim } from './sim-command.ts';

const PROMPT = 'packages/brain/prompt.ts';
const PERSONA = 'packages/runtime/persona.md';
const SONNET = 'claude-sonnet-5-5';

function record(id: string, overrides: Partial<SimRecord> = {}): SimRecord {
  return {
    id,
    rationale: 'Do what was asked; do not announce',
    predicted: 'narration in 0/20 answers',
    observed: null,
    model: SONNET,
    domain: 'conversation',
    files: ['brain:prompt.ts'],
    commit: 'abc1234',
    kept: true,
    ...overrides,
  };
}

function cause(
  id: string,
  records: SimRecord[],
  rootCause = 'It narrates what it was asked',
): Cause {
  return { id, rootCause, records };
}

function repository(memory: Partial<HarnessMemory> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'harness-memory-'));
  mkdirSync(join(root, 'packages/brain'), { recursive: true });
  mkdirSync(join(root, 'packages/runtime'), { recursive: true });
  mkdirSync(join(root, 'docs/assistant'), { recursive: true });
  writeFileSync(join(root, PROMPT), 'rules v1\n');
  writeFileSync(join(root, PERSONA), 'persona v1\n');
  const full: HarnessMemory = {
    version: 3,
    harness: [PROMPT, PERSONA],
    sessions: { C: 'sessao-c' },
    models: [SONNET],
    domains: ['conversation', 'voice'],
    paths: { brain: 'packages/brain', runtime: 'packages/runtime' },
    nextId: 3,
    aliases: {},
    covered: {},
    causes: [
      cause('P1', [record('P1.1')]),
      cause('P2', [record('P2.1', { files: ['runtime:persona.md'] })], 'It jokes in every answer'),
    ],
    ...memory,
  };
  writeMemory(root, full);
  return { root, memory: full };
}

function stampedRepository() {
  const { root, memory } = repository();
  const stamped = stampRecord(stampRecord(memory, { root, recordId: 'P1.1' }), {
    root,
    recordId: 'P2.1',
  });
  writeMemory(root, stamped);
  return { root, memory: stamped };
}

function withCauses(memory: HarnessMemory, causes: Cause[]): HarnessMemory {
  return { ...memory, causes };
}

describe('the harness memory check', () => {
  it('passes when every watched file has the hash a record recorded, through the path legend', () => {
    const { root, memory } = stampedRepository();
    expect(checkMemory(memory, root)).toEqual([]);
    expect(memory.covered[PROMPT]).toEqual({ sha256: fileHash(root, PROMPT), record: 'P1.1' });
  });

  it('fails when a watched file changed with no record, and says what to do', () => {
    const { root, memory } = stampedRepository();
    writeFileSync(join(root, PROMPT), 'rules v2\n');
    expect(checkMemory(memory, root)).toEqual([
      expect.stringMatching(
        /^packages\/brain\/prompt\.ts changed since P1\.1 recorded it\..*pnpm sim:stamp <record id>\.$/u,
      ),
    ]);
  });

  it('fails when a watched file was never recorded', () => {
    const { root, memory } = repository();
    expect(checkMemory(memory, root)).toEqual([
      expect.stringContaining(`${PROMPT} is not recorded yet`),
      expect.stringContaining(`${PERSONA} is not recorded yet`),
    ]);
  });

  it('fails when the stamp points to a record that does not list the file, or does not exist', () => {
    const { root, memory } = stampedRepository();
    const hash = fileHash(root, PROMPT);
    expect(
      checkMemory(
        { ...memory, covered: { ...memory.covered, [PROMPT]: { sha256: hash, record: 'P2.1' } } },
        root,
      ),
    ).toEqual([`covered.${PROMPT} points to P2.1, which does not list ${PROMPT} in files.`]);
    expect(
      checkMemory(
        { ...memory, covered: { ...memory.covered, [PROMPT]: { sha256: hash, record: 'P9.1' } } },
        root,
      ),
    ).toEqual([`covered.${PROMPT} points to P9.1, which does not exist.`]);
  });

  it('fails when a watched file does not exist', () => {
    const { root, memory } = stampedRepository();
    expect(checkMemory({ ...memory, harness: [...memory.harness, 'gone.ts'] }, root)).toEqual([
      expect.stringContaining('gone.ts does not exist'),
    ]);
  });

  it('fails on repeated ids, ids out of order, a dangling kept or alias, and a stale nextId', () => {
    const { root, memory } = stampedRepository();
    const broken = {
      ...withCauses(memory, [
        cause('P1', [record('P1.2', { kept: 'P5.1' })]),
        cause('P1', [record('P1.1', { files: ['runtime:persona.md'] })]),
      ]),
      nextId: 1,
      aliases: { P1: 'P2', P7: 'P8' },
    };
    expect(checkMemory(broken, root)).toEqual(
      expect.arrayContaining([
        'The cause id P1 is used twice.',
        'nextId must be greater than P1.',
        'P1: record 1 must have the id P1.1, not P1.2.',
        'P1.2 kept: names P5.1, which does not exist.',
        'The alias P1 is still a cause id.',
        'The alias P7 points to P8, which does not exist.',
      ]),
    );
  });

  it('a model or a domain outside the vocabulary fails', () => {
    const { root, memory } = stampedRepository();
    const broken = withCauses(memory, [
      cause('P1', [record('P1.1', { model: 'some model', domain: 'coding stuff' })]),
      cause('P2', [record('P2.1', { files: ['runtime:persona.md'] })]),
    ]);
    expect(checkMemory(broken, root)).toEqual([
      'P1.1 model: some model is not one of models.',
      'P1.1 domain: coding stuff is not one of domains.',
    ]);
  });
});

describe('the limits of a record', () => {
  it.each([
    ['rationale', 91],
    ['predicted', 91],
    ['observed', 92],
  ] as const)(
    '%s over 90 characters fails with the entry, the field and the excess',
    (field, length) => {
      const { root, memory } = stampedRepository();
      const broken = withCauses(memory, [
        cause('P1', [record('P1.1', { [field]: 'x'.repeat(length) })]),
        cause('P2', [record('P2.1', { files: ['runtime:persona.md'] })]),
      ]);
      expect(checkMemory(broken, root)).toEqual([
        `P1.1 ${field}: ${String(length)} characters, ${String(length - 90)} over the limit of 90.`,
      ]);
    },
  );

  it('a root cause over 80 characters fails', () => {
    const { root, memory } = stampedRepository();
    const broken = withCauses(memory, [
      cause('P1', [record('P1.1')], 'y'.repeat(81)),
      cause('P2', [record('P2.1', { files: ['runtime:persona.md'] })]),
    ]);
    expect(checkMemory(broken, root)).toEqual([
      'P1 rootCause: 81 characters, 1 over the limit of 80.',
    ]);
  });

  it('a path to a session log fails: entries cite the session label', () => {
    const { root, memory } = stampedRepository();
    const broken = withCauses(memory, [
      cause('P1', [record('P1.1', { observed: 'see .local/assistant-live/sessao-c.jsonl' })]),
      cause('P2', [record('P2.1', { files: ['runtime:persona.md'] })]),
    ]);
    expect(checkMemory(broken, root)).toEqual([
      'P1.1: cite a session by its label in sessions, never by its path.',
    ]);
  });
});

describe('reading and writing the memory', () => {
  it('a malformed entry fails with the field named', () => {
    const { root, memory } = stampedRepository();
    writeFileSync(
      join(root, MEMORY_FILE),
      JSON.stringify(
        withCauses(memory, [
          cause('P1', [{ ...record('P1.1'), predicted: ['a list'] } as unknown as SimRecord]),
        ]),
      ),
    );
    expect(readMemory(root).errors).toEqual([
      expect.stringContaining('causes.0.records.0.predicted'),
    ]);
  });

  it('an unknown field is refused', () => {
    const { root, memory } = stampedRepository();
    writeFileSync(join(root, MEMORY_FILE), JSON.stringify({ ...memory, extra: 1 }));
    expect(readMemory(root).errors[0]).toContain('extra');
  });

  it('a file that is not JSON, or no file, says so', () => {
    const { root } = stampedRepository();
    writeFileSync(join(root, MEMORY_FILE), '{');
    expect(readMemory(root).errors[0]).toContain('is not valid JSON');
    expect(readMemory(mkdtempSync(join(tmpdir(), 'empty-'))).errors[0]).toContain('does not exist');
  });

  it('what is written reads back the same, with short lists on one line', () => {
    const { root, memory } = stampedRepository();
    expect(readMemory(root).memory).toEqual(memory);
  });
});

describe('stamping and pending', () => {
  it('stamping an unknown record or one with no watched file is refused', () => {
    const { root, memory } = repository();
    expect(() => stampRecord(memory, { root, recordId: 'P9.1' })).toThrow(
      'There is no record P9.1',
    );
    const decision = withCauses(memory, [cause('P1', [record('P1.1', { files: [] })])]);
    expect(() => stampRecord(decision, { root, recordId: 'P1.1' })).toThrow(
      'lists no watched file',
    );
  });

  it('stamping writes only the watched files of that record', () => {
    const { root, memory } = repository();
    const mixed = withCauses(memory, [
      cause('P1', [record('P1.1', { files: ['brain:prompt.ts', 'other.ts'] })]),
    ]);
    expect(Object.keys(stampRecord(mixed, { root, recordId: 'P1.1' }).covered)).toEqual([PROMPT]);
  });

  it('pending lists records not observed yet and observations that say untested', () => {
    const { memory } = stampedRepository();
    const mixed = withCauses(memory, [
      cause('P1', [
        record('P1.1', { observed: 'C: 19/20 no narration' }),
        record('P1.2', { observed: 'proof: allow in 1.2 s; conversation untested' }),
        record('P1.3'),
      ]),
    ]);
    expect(pendingRecords(mixed).map((pending) => pending.id)).toEqual(['P1.2', 'P1.3']);
  });
});

describe('the sim command', () => {
  it('check passes on a stamped memory and fails, on stderr, when a file changed', () => {
    const { root } = stampedRepository();
    expect(runSim({ args: ['check'], root })).toEqual({
      exitCode: 0,
      out: [`sim: ${MEMORY_FILE} covers every watched file.\n`],
      err: [],
    });
    writeFileSync(join(root, PROMPT), 'rules v2\n');
    const outcome = runSim({ args: ['check'], root });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.err[0]).toMatch(/^sim: packages\/brain\/prompt\.ts changed since P1\.1/u);
  });

  it('stamp records the files of a record, and refuses a missing or unknown id', () => {
    const { root } = repository();
    expect(runSim({ args: ['stamp', 'P1.1'], root })).toEqual({
      exitCode: 0,
      out: ['sim: stamped the files of P1.1.\n'],
      err: [],
    });
    expect(runSim({ args: ['stamp'], root })).toEqual({
      exitCode: 1,
      out: [],
      err: ['sim: Usage: pnpm sim:stamp <record id>\n'],
    });
    expect(runSim({ args: ['stamp', 'P9.9'], root }).exitCode).toBe(1);
  });

  it('pending lists the records still waiting for a measurement', () => {
    const { root } = repository();
    expect(runSim({ args: ['pending'], root }).out).toEqual([
      'P1.1 (not measured): Do what was asked; do not announce\n',
      'P2.1 (not measured): Do what was asked; do not announce\n',
    ]);
  });

  it('an unknown command prints the usage, and a missing memory is an error', () => {
    const { root } = repository();
    expect(runSim({ args: ['other'], root }).err).toEqual([
      'sim: Usage: sim check | sim stamp <record id> | sim pending\n',
    ]);
    const empty = mkdtempSync(join(tmpdir(), 'harness-memory-empty-'));
    expect(runSim({ args: ['check'], root: empty })).toEqual({
      exitCode: 1,
      out: [],
      err: [`sim: ${MEMORY_FILE} does not exist.\n`],
    });
  });

  it('check refuses a root cause that cites a session by its path', () => {
    const { root, memory } = stampedRepository();
    writeMemory(
      root,
      withCauses(memory, [
        cause('P1', [record('P1.1')], 'It narrates; see .local/session.jsonl'),
        ...memory.causes.slice(1),
      ]),
    );
    expect(runSim({ args: ['check'], root }).err).toContain(
      'sim: P1: cite a session by its label in sessions, never by its path.\n',
    );
  });
});
