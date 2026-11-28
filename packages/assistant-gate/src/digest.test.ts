import { describe, expect, it } from 'vitest';
import { callDigest, canonicalJson, deepFreeze, sha256Hex } from './digest.ts';

describe('payload digest', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    [
      'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    ],
    ['é€😀 ação', 'ecc26ee1db9c2d219c023c057d6a3076df09b2fd8994c3a03614fb89b0f55d82'],
  ])('sha-256 of %j matches the standard digest', (text, digest) => {
    expect(sha256Hex(text)).toBe(digest);
  });

  it('the same payload with keys in another order has the same digest', () => {
    expect(callDigest('tool', { b: 1, a: [1, { d: 2, c: 3 }] })).toBe(
      callDigest('tool', { a: [1, { c: 3, d: 2 }], b: 1 }),
    );
  });

  it('a different tool or a different value changes the digest', () => {
    const digest = callDigest('tool', { a: 1 });
    expect(callDigest('other', { a: 1 })).not.toBe(digest);
    expect(callDigest('tool', { a: 2 })).not.toBe(digest);
  });

  it('a missing field and an undefined field read the same', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe(canonicalJson({ a: 1 }));
  });

  it('a frozen payload cannot be changed, even deep inside', () => {
    const payload = deepFreeze({ recipients: ['#deploys'], nested: { text: 'oi' } });
    expect(() => {
      payload.recipients.push('#outro');
    }).toThrow(TypeError);
    expect(() => {
      payload.nested.text = 'outro';
    }).toThrow(TypeError);
  });
});
