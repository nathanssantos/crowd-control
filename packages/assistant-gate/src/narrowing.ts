import { canonicalJson } from './digest.ts';

function isNarrowerList(original: unknown[], altered: unknown[]): boolean {
  const allowed = new Set(original.map(canonicalJson));
  const chosen = altered.map(canonicalJson);
  return new Set(chosen).size === chosen.length && chosen.every((member) => allowed.has(member));
}

export function narrows(
  original: Readonly<Record<string, unknown>>,
  altered: Readonly<Record<string, unknown>>,
  shrinkableLists: readonly string[],
): boolean {
  const keys = new Set([...Object.keys(original), ...Object.keys(altered)]);
  return [...keys].every((key) =>
    shrinkableLists.includes(key)
      ? isNarrowerList(original[key] as unknown[], altered[key] as unknown[])
      : canonicalJson(original[key]) === canonicalJson(altered[key]),
  );
}
