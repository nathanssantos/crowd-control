import { canonicalJson } from './digest.ts';

function isNarrowerList(original: unknown[], altered: unknown[]): boolean {
  const allowed = new Set(original.map(canonicalJson));
  const chosen = altered.map(canonicalJson);
  return new Set(chosen).size === chosen.length && chosen.every((member) => allowed.has(member));
}

interface Alteration {
  original: Readonly<Record<string, unknown>>;
  altered: Readonly<Record<string, unknown>>;
  shrinkableLists: readonly string[];
}

export function narrows({ original, altered, shrinkableLists }: Alteration): boolean {
  const keys = new Set([...Object.keys(original), ...Object.keys(altered)]);
  return [...keys].every((key) =>
    shrinkableLists.includes(key)
      ? isNarrowerList(original[key] as unknown[], altered[key] as unknown[])
      : canonicalJson(original[key]) === canonicalJson(altered[key]),
  );
}
