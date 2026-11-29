import { z } from 'zod';

export const ratchetsSchema = z.record(
  z.string(),
  z.strictObject({
    count: z.number().int().nonnegative(),
    accepts: z.string().min(1),
    why: z.string().min(1),
  }),
);

export type Ratchets = z.infer<typeof ratchetsSchema>;

export interface Measurement {
  name: string;
  count: number;
}

export function ratchetVerdict(ratchets: Ratchets, measured: Measurement): string[] {
  const recorded = ratchets[measured.name];
  if (recorded === undefined) {
    return [`${measured.name} has no recorded ratchet.`];
  }
  if (measured.count > recorded.count) {
    return [
      `${measured.name} grew from ${recorded.count} to ${measured.count}: fix the new findings.`,
    ];
  }
  if (measured.count < recorded.count) {
    return [
      `${measured.name} dropped from ${recorded.count} to ${measured.count}: record it with pnpm quality:record ${measured.name} ${measured.count}.`,
    ];
  }
  return [];
}

export function recordedLower(ratchets: Ratchets, measured: Measurement): Ratchets {
  const recorded = ratchets[measured.name];
  if (recorded === undefined) {
    throw new Error(`${measured.name} has no recorded ratchet.`);
  }
  if (measured.count > recorded.count) {
    throw new Error(
      `${measured.name} only goes down: ${measured.count} is above the recorded ${recorded.count}.`,
    );
  }
  return { ...ratchets, [measured.name]: { ...recorded, count: measured.count } };
}
