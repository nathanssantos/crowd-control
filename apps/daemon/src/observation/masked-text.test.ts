import { describe, expect, it } from 'vitest';
import { oneLine, withSecretsMasked } from './masked-text.ts';

const FAKE_KEY = ['sk', 'ant', 'x'.repeat(24)].join('-');

describe('text that came from a terminal', () => {
  it.each([
    ['an api key', `use ${FAKE_KEY} now`, FAKE_KEY],
    ['a github token', 'gh auth ghp_0123456789abcdefABCD', 'ghp_'],
    ['a fine grained github token', 'x github_pat_0123456789abcdefABCD', 'github_pat_'],
    ['a gitlab token', 'x glpat-0123456789abcdefABCD', 'glpat-'],
    ['a slack token', 'x xoxb-0123456789-abcdef', 'xoxb-'],
    ['an aws key', 'x AKIAABCDEFGHIJKLMNOP', 'AKIA'],
    ['a signed token', 'x eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl', 'eyJ'],
    ['an authorization header', 'curl -H "Authorization: Bearer abc123def456"', 'abc123def456'],
    ['a credential in an address', 'git clone https://me:hunter2hunter@host.test/x', 'hunter2'],
    ['a named secret', 'API_TOKEN=abc123 make', 'abc123'],
    ['a password in a file', 'password: "open sesame"', 'open'],
    ['a secret option', 'login --password hunter2', 'hunter2'],
  ])('%s is masked before it is recorded', (_what, text, secret) => {
    expect(withSecretsMasked(text)).not.toContain(secret);
    expect(withSecretsMasked(text)).toContain('•••');
  });

  it('a text with no secret stays as it is', () => {
    expect(withSecretsMasked('yarn ci && git push')).toBe('yarn ci && git push');
  });

  it('a long text becomes one short line', () => {
    expect(oneLine('Fix   the\n build', 60)).toBe('Fix the build');
    expect(oneLine('x'.repeat(80), 10)).toBe(`${'x'.repeat(9)}…`);
  });
});
