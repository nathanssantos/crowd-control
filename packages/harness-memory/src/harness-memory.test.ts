import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkMemory,
  fileHash,
  MEMORY_FILE,
  pendingAttempts,
  readMemory,
  stampAttempt,
  writeMemory,
} from './harness-memory.ts';
import type { Attempt, HarnessMemory } from './schema.ts';

const PROMPT = 'packages/brain/prompt.ts';
const PERSONA = 'packages/runtime/persona.md';

function attempt(id: string, overrides: Partial<Attempt> = {}): Attempt {
  return {
    id,
    at: '2026-11-29',
    commit: 'abc1234',
    what: 'A rule that does something.',
    files: [PROMPT],
    domain: { model: 'claude-sonnet-5-5', setting: 'browser proof' },
    predicted: ['it stops doing the wrong thing'],
    fixed: null,
    missed: null,
    measured: null,
    accepted: true,
    ...overrides,
  };
}

function repository(memory: Partial<HarnessMemory> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'harness-memory-'));
  mkdirSync(join(root, 'packages/brain'), { recursive: true });
  mkdirSync(join(root, 'packages/runtime'), { recursive: true });
  mkdirSync(join(root, 'docs/assistente'), { recursive: true });
  writeFileSync(join(root, PROMPT), 'rules v1\n');
  writeFileSync(join(root, PERSONA), 'persona v1\n');
  const full: HarnessMemory = {
    version: 1,
    harness: [PROMPT, PERSONA],
    nextId: 3,
    aliases: {},
    covered: {},
    problems: [
      {
        id: 'P1',
        name: 'The model narrates what it was just asked.',
        openedAt: '2026-11-28',
        evidence: ['session B'],
        attempts: [attempt('P1.1')],
      },
      {
        id: 'P2',
        name: 'The persona jokes in every answer.',
        openedAt: '2026-11-28',
        evidence: ['session B'],
        attempts: [attempt('P2.1', { files: [PERSONA] })],
      },
    ],
    ...memory,
  };
  writeMemory(root, full);
  return { root, memory: full };
}

function stampedRepository() {
  const { root, memory } = repository();
  const stamped = stampAttempt(stampAttempt(memory, root, 'P1.1'), root, 'P2.1');
  writeMemory(root, stamped);
  return { root, memory: stamped };
}

describe('the harness memory check', () => {
  it('passes when every watched file has the hash an attempt recorded', () => {
    const { root, memory } = stampedRepository();
    expect(checkMemory(memory, root)).toEqual([]);
    expect(memory.covered[PROMPT]).toEqual({ sha256: fileHash(root, PROMPT), attempt: 'P1.1' });
  });

  it('fails when a watched file changed with no attempt, and says what to do', () => {
    const { root, memory } = stampedRepository();
    writeFileSync(join(root, PROMPT), 'rules v2\n');
    const errors = checkMemory(memory, root);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(`${PROMPT} changed since P1.1 recorded it`);
    expect(errors[0]).toContain('pnpm sim:stamp <attempt id>');
  });

  it('fails when a watched file was never recorded', () => {
    const { root, memory } = repository();
    expect(checkMemory(memory, root)).toEqual([
      expect.stringContaining(`${PROMPT} is not recorded yet`),
      expect.stringContaining(`${PERSONA} is not recorded yet`),
    ]);
  });

  it('fails when the stamp points to an attempt that does not list the file', () => {
    const { root, memory } = stampedRepository();
    const wrong = {
      ...memory,
      covered: { ...memory.covered, [PROMPT]: { sha256: fileHash(root, PROMPT), attempt: 'P2.1' } },
    };
    expect(checkMemory(wrong, root)).toEqual([
      `covered.${PROMPT} points to P2.1, which does not list ${PROMPT} in files.`,
    ]);
  });

  it('fails when the stamp points to an attempt that does not exist', () => {
    const { root, memory } = stampedRepository();
    const wrong = {
      ...memory,
      covered: { ...memory.covered, [PROMPT]: { sha256: fileHash(root, PROMPT), attempt: 'P9.1' } },
    };
    expect(checkMemory(wrong, root)).toEqual([
      `covered.${PROMPT} points to P9.1, which does not exist.`,
    ]);
  });

  it('fails when a watched file does not exist', () => {
    const { root, memory } = stampedRepository();
    const wrong = { ...memory, harness: [...memory.harness, 'gone.ts'] };
    expect(checkMemory(wrong, root)).toEqual([expect.stringContaining('gone.ts does not exist')]);
  });

  it('fails on repeated ids, ids out of order, a dangling replacement or alias, and a stale nextId', () => {
    const { root, memory } = stampedRepository();
    const [first, second] = memory.problems;
    if (first === undefined || second === undefined) throw new Error('fixture');
    const broken: HarnessMemory = {
      ...memory,
      nextId: 1,
      aliases: { P1: 'P2', P7: 'P8' },
      problems: [
        { ...first, attempts: [attempt('P1.2', { replacedBy: 'P5.1' })] },
        { ...second, id: 'P1', attempts: [attempt('P1.1', { files: [PERSONA] })] },
      ],
    };
    const errors = checkMemory(broken, root);
    expect(errors).toEqual(
      expect.arrayContaining([
        'The problem id P1 is used twice.',
        'nextId must be greater than P1.',
        'P1: attempt 1 must have the id P1.1, not P1.2.',
        'P1.2: replacedBy names P5.1, which does not exist.',
        'The alias P1 is still a problem id.',
        'The alias P7 points to P8, which does not exist.',
      ]),
    );
  });

  it('fails when only one of fixed and missed is filled, or a measurement does not say how', () => {
    const { root, memory } = stampedRepository();
    const [first] = memory.problems;
    if (first === undefined) throw new Error('fixture');
    const broken: HarnessMemory = {
      ...memory,
      problems: [
        {
          ...first,
          attempts: [attempt('P1.1', { fixed: ['x'], missed: null, measured: 'proof' })],
        },
        {
          ...first,
          id: 'P2',
          attempts: [attempt('P2.1', { fixed: [], missed: [], measured: null, files: [PERSONA] })],
        },
      ],
    };
    expect(checkMemory(broken, root)).toEqual([
      'P1.1: fixed and missed are both null (not measured) or both lists.',
      'P2.1: a measured attempt says how in measured.',
    ]);
  });
});

describe('reading the memory', () => {
  it('a malformed entry fails with the field named', () => {
    const { root, memory } = stampedRepository();
    const [first] = memory.problems;
    if (first === undefined) throw new Error('fixture');
    writeFileSync(
      join(root, MEMORY_FILE),
      JSON.stringify({
        ...memory,
        problems: [{ ...first, attempts: [{ ...first.attempts[0], predicted: 'x' }] }],
      }),
    );
    expect(readMemory(root).errors).toEqual([
      expect.stringContaining('problems.0.attempts.0.predicted'),
    ]);
  });

  it('an unknown field and a bad date are refused', () => {
    const { root, memory } = stampedRepository();
    writeFileSync(join(root, MEMORY_FILE), JSON.stringify({ ...memory, extra: 1, version: 1 }));
    expect(readMemory(root).errors[0]).toContain('extra');
    const [first] = memory.problems;
    if (first === undefined) throw new Error('fixture');
    writeFileSync(
      join(root, MEMORY_FILE),
      JSON.stringify({ ...memory, problems: [{ ...first, openedAt: 'ontem' }] }),
    );
    expect(readMemory(root).errors).toEqual([expect.stringContaining('problems.0.openedAt')]);
  });

  it('a file that is not JSON, or no file, says so', () => {
    const { root } = stampedRepository();
    writeFileSync(join(root, MEMORY_FILE), '{');
    expect(readMemory(root).errors[0]).toContain('is not valid JSON');
    expect(readMemory(mkdtempSync(join(tmpdir(), 'empty-'))).errors[0]).toContain('does not exist');
  });

  it('what is written reads back the same', () => {
    const { root, memory } = stampedRepository();
    expect(readMemory(root).memory).toEqual(memory);
  });
});

describe('stamping and pending', () => {
  it('stamping an unknown attempt or one with no watched file is refused', () => {
    const { root, memory } = repository();
    expect(() => stampAttempt(memory, root, 'P9.1')).toThrow('There is no attempt P9.1');
    const [first] = memory.problems;
    if (first === undefined) throw new Error('fixture');
    const elsewhere = {
      ...memory,
      problems: [{ ...first, attempts: [attempt('P1.1', { files: ['other.ts'] })] }],
    };
    expect(() => stampAttempt(elsewhere, root, 'P1.1')).toThrow('lists no watched file');
  });

  it('stamping writes only the watched files of that attempt', () => {
    const { root, memory } = repository();
    const [first] = memory.problems;
    if (first === undefined) throw new Error('fixture');
    const mixed = {
      ...memory,
      problems: [{ ...first, attempts: [attempt('P1.1', { files: [PROMPT, 'other.ts'] })] }],
    };
    expect(Object.keys(stampAttempt(mixed, root, 'P1.1').covered)).toEqual([PROMPT]);
  });

  it('pending lists the attempts not measured yet', () => {
    const { memory } = stampedRepository();
    const [first, second] = memory.problems;
    if (first === undefined || second === undefined) throw new Error('fixture');
    const measured = {
      ...memory,
      problems: [
        { ...first, attempts: [attempt('P1.1', { fixed: [], missed: ['x'], measured: 'proof' })] },
        second,
      ],
    };
    expect(pendingAttempts(measured).map((pending) => pending.id)).toEqual(['P2.1']);
  });
});
