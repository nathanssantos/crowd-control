export const SECRET_MASK = '••••••';
const SHORTEST_PROTECTED = 4;
const MINIMUM_ENTROPY_BITS = 3;
const LONG_WORD = 20;
const LETTERS_ONLY = /^\p{L}+$/u;
const DIGITS_AND_SEPARATORS = /^[\d\s.:/-]+$/u;
export interface SecretMask {
  remember: (values: readonly string[]) => void;
  protect: (values: readonly string[]) => void;
  mask: (text: string) => string;
  maskDeep: <T>(value: T) => T;
  size: () => number;
}

export function entropyBits(value: string): number {
  const counts = new Map<string, number>();
  let total = 0;
  for (const character of value) {
    counts.set(character, (counts.get(character) ?? 0) + 1);
    total += 1;
  }
  let bits = 0;
  for (const count of counts.values()) {
    const share = count / total;
    bits -= share * Math.log2(share);
  }
  return bits;
}

export function isMaskable(value: string): boolean {
  const candidate = value.trim();
  if (DIGITS_AND_SEPARATORS.test(candidate)) return false;
  if (LETTERS_ONLY.test(candidate) && candidate.length < LONG_WORD) return false;
  return entropyBits(candidate) >= MINIMUM_ENTROPY_BITS;
}

export function createSecretMask(): SecretMask {
  let values: string[] = [];

  const mask = (text: string): string => {
    let masked = text;
    for (const value of values) masked = masked.split(value).join(SECRET_MASK);
    return masked;
  };

  const maskDeep = <T>(value: T): T => {
    if (typeof value === 'string') return mask(value) as T;
    if (Array.isArray(value)) return value.map(maskDeep) as T;
    if (typeof value === 'object' && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [key, maskDeep(inner)]),
      ) as T;
    }
    return value;
  };

  const keep = (found: readonly string[], accepts: (value: string) => boolean) => {
    const kept = new Set(values);
    for (const value of found) if (accepts(value)) kept.add(value.trim());
    values = [...kept].sort((a, b) => b.length - a.length);
  };

  return {
    remember: (found) => {
      keep(found, isMaskable);
    },
    protect: (found) => {
      keep(found, (value) => value.trim().length >= SHORTEST_PROTECTED);
    },
    mask,
    maskDeep,
    size: () => values.length,
  };
}
