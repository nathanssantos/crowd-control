import { describe, expect, it } from 'vitest';
import {
  alreadyFixed,
  type Baseline,
  baselineVerdict,
  beyondTheBaseline,
  type Finding,
  findingsFrom,
  keyOf,
  shrunkBaseline,
} from './baseline.ts';

const ROOT = '/repo';
const LONG_FUNCTION: Finding = {
  rule: 'C901',
  file: 'voice/src/main.py',
  message: '`handle` is too complex (24 > 14)',
};
const MANY_ARGUMENTS: Finding = {
  rule: 'PLR0913',
  file: 'voice/src/engine.py',
  message: 'Too many arguments in function definition (10 > 5)',
};

function baselineOf(findings: Finding[], reasons: Record<string, string> = {}): Baseline {
  return { reasons, findings: findings.map(keyOf) };
}

describe('reading reports', () => {
  it('reads Ruff JSON with paths relative to the repository', () => {
    const text = JSON.stringify([
      { code: 'C901', filename: '/repo/voice/src/main.py', message: LONG_FUNCTION.message },
    ]);
    expect(findingsFrom('ruff', { text, root: ROOT, base: '/repo/voice' })).toEqual([
      LONG_FUNCTION,
    ]);
  });

  it('reads SwiftLint JSON and resolves paths against the folder it ran in', () => {
    const text = JSON.stringify([
      { rule_id: 'line_length', file: 'Sources/Helper.swift', reason: 'Line should be 120' },
    ]);
    expect(findingsFrom('swiftlint', { text, root: ROOT, base: '/repo/native/helper' })).toEqual([
      {
        rule: 'line_length',
        file: 'native/helper/Sources/Helper.swift',
        message: 'Line should be 120',
      },
    ]);
  });

  it('reads mypy errors without their line, and ignores notes and the summary', () => {
    const text = [
      'src/engine.py:12: error: Item "None" of "str | None" has no attribute "split"  [union-attr]',
      'src/engine.py:13:5: note: see the docs',
      'src/speech.py:40:9: error: Incompatible return value type  [return-value]',
      'Found 2 errors in 2 files (checked 50 source files)',
    ].join('\n');
    expect(findingsFrom('mypy', { text, root: ROOT, base: '/repo/voice' })).toEqual([
      {
        rule: 'union-attr',
        file: 'voice/src/engine.py',
        message: 'Item "None" of "str | None" has no attribute "split"',
      },
      {
        rule: 'return-value',
        file: 'voice/src/speech.py',
        message: 'Incompatible return value type',
      },
    ]);
  });
});

describe('reading knip and jscpd reports', () => {
  it('reads each knip issue by category, with the unused name as the message', () => {
    const text = JSON.stringify({
      issues: [
        {
          file: 'packages/core/src/accounts.ts',
          exports: [{ name: 'LIMIT', line: 3 }],
          binaries: [],
          duplicates: [[{ name: 'one' }, { name: 'two' }]],
          enumMembers: { Kind: [{ name: 'Old' }] },
          catalog: [{ line: 1 }],
        },
      ],
    });
    expect(findingsFrom('knip', { text, root: ROOT, base: ROOT })).toEqual([
      { rule: 'exports', file: 'packages/core/src/accounts.ts', message: 'LIMIT' },
      { rule: 'duplicates', file: 'packages/core/src/accounts.ts', message: 'one' },
      { rule: 'duplicates', file: 'packages/core/src/accounts.ts', message: 'two' },
      { rule: 'enumMembers', file: 'packages/core/src/accounts.ts', message: 'Old' },
    ]);
  });

  it('reads each jscpd clone from its first file, naming the second', () => {
    const text = JSON.stringify({
      duplicates: [
        {
          lines: 23,
          firstFile: { name: '/repo/e2e/a.spec.ts' },
          secondFile: { name: '/repo/e2e/b.spec.ts' },
        },
      ],
    });
    expect(findingsFrom('jscpd', { text, root: ROOT, base: ROOT })).toEqual([
      { rule: 'duplicate', file: 'e2e/a.spec.ts', message: '23 lines also in e2e/b.spec.ts' },
    ]);
  });
});

describe('comparing with the baseline', () => {
  it('a number in the message does not change the key, so a long function that grows stays the same finding', () => {
    expect(keyOf(LONG_FUNCTION)).toBe('C901|voice/src/main.py|`handle` is too complex (# > #)');
    expect(keyOf({ ...LONG_FUNCTION, message: '`handle` is too complex (31 > 14)' })).toBe(
      keyOf(LONG_FUNCTION),
    );
  });

  it('a finding already accepted passes, and the line it sits on does not matter', () => {
    expect(beyondTheBaseline(baselineOf([LONG_FUNCTION]), [LONG_FUNCTION])).toEqual([]);
  });

  it('a second copy of an accepted finding in the same file is new', () => {
    expect(beyondTheBaseline(baselineOf([LONG_FUNCTION]), [LONG_FUNCTION, LONG_FUNCTION])).toEqual([
      LONG_FUNCTION,
    ]);
  });

  it('an accepted finding that is gone counts as fixed', () => {
    expect(alreadyFixed(baselineOf([LONG_FUNCTION, MANY_ARGUMENTS]), [MANY_ARGUMENTS])).toEqual([
      keyOf(LONG_FUNCTION),
    ]);
  });

  it('the verdict names new findings, fixed ones and rules accepted without a reason', () => {
    const baseline = baselineOf([LONG_FUNCTION, MANY_ARGUMENTS], { C901: 'split later' });
    expect(
      baselineVerdict(baseline, [MANY_ARGUMENTS, { ...LONG_FUNCTION, file: 'other.py' }]),
    ).toEqual([
      'new: other.py C901 `handle` is too complex (24 > 14)',
      `fixed, remove it from the baseline: ${keyOf(LONG_FUNCTION)}`,
      'accepted without a reason: PLR0913',
    ]);
  });

  it('a reason for a rule that has nothing accepted fails, so reasons do not outlive findings', () => {
    expect(baselineVerdict({ reasons: { E501: 'old' }, findings: [] }, [])).toEqual([
      'reason for a rule with nothing accepted: E501',
    ]);
  });

  it('a baseline matching the findings, each rule with its reason, passes', () => {
    const baseline = baselineOf([LONG_FUNCTION], { C901: 'split later' });
    expect(baselineVerdict(baseline, [LONG_FUNCTION])).toEqual([]);
  });
});

describe('shrinking the baseline', () => {
  it('drops what was fixed and the reasons left without findings', () => {
    const baseline = baselineOf([LONG_FUNCTION, MANY_ARGUMENTS], {
      C901: 'split later',
      PLR0913: 'options object later',
    });
    expect(shrunkBaseline(baseline, [MANY_ARGUMENTS])).toEqual({
      reasons: { PLR0913: 'options object later' },
      findings: [keyOf(MANY_ARGUMENTS)],
    });
  });

  it('refuses to grow', () => {
    expect(() => shrunkBaseline(baselineOf([]), [LONG_FUNCTION])).toThrow(
      'the baseline only shrinks',
    );
  });
});
