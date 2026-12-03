export const MOST_SEAMS = 8;
export const SEAM_RISE_SHARE_OF_LOOP = 0.5;
const SEAM_FULL_BY_SHARE_OF_MORPH = 0.3;
export const SEAM_WHOLE_WITHIN_SHARE_OF_SIGN = 0.125;
export const SEAM_GONE_BEYOND_SHARE_OF_SIGN = 0.5;
const SEAM_FIELDS = 4;

export interface Seam {
  opens: number;
  closes: number;
  settles: number;
  strength: number;
}

function smoothstep({ from, to }: { from: number; to: number }, x: number): number {
  const at = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return at * at * (3 - 2 * at);
}

function seamShiftOf(seam: Seam): number {
  return seam.closes - seam.opens;
}

function strokeEndsAtSeam(seam: Seam): boolean {
  return seam.settles <= seam.closes;
}

export function neighborsAround(
  seams: readonly Seam[],
  { index, lastPoint }: { index: number; lastPoint: number },
): { before: number; after: number } {
  let before = Math.max(index - 1, 0);
  let after = Math.min(index + 1, lastPoint);
  for (const seam of seams) {
    if (seam.strength <= 0 || !strokeEndsAtSeam(seam)) continue;
    const opens = Math.round(seam.opens * lastPoint);
    const closes = Math.round(seam.closes * lastPoint);
    if (index === opens) before = closes - 1;
    if (index === closes) after = opens + 1;
  }
  return { before, after };
}

export function seamWeightAt(seam: Seam, x: number): number {
  if (x <= seam.closes) {
    const rises = seam.closes - seamShiftOf(seam) * SEAM_RISE_SHARE_OF_LOOP;
    return seam.strength * smoothstep({ from: rises, to: seam.closes }, x);
  }
  if (x >= seam.settles) return 0;
  return seam.strength * (1 - smoothstep({ from: seam.closes, to: seam.settles }, x));
}

export function seamedValue(
  valueAt: (x: number) => number,
  { seams, x }: { seams: readonly Seam[]; x: number },
): number {
  let value = valueAt(x);
  for (const seam of seams) {
    const weight = seamWeightAt(seam, x);
    if (weight > 0) value += (valueAt(x - seamShiftOf(seam)) - value) * weight;
  }
  return value;
}

function sameSeat(a: Seam, b: Seam): boolean {
  return a.opens === b.opens && a.closes === b.closes && a.settles === b.settles;
}

export function blendedSeams(
  from: readonly Seam[],
  { to, amount }: { to: readonly Seam[]; amount: number },
): Seam[] {
  const merged: Seam[] = [];
  const shareOf = (part: number) => Math.min(part / SEAM_FULL_BY_SHARE_OF_MORPH, 1);
  const shares = [
    ...from.map((seam) => ({ ...seam, strength: seam.strength * shareOf(1 - amount) })),
    ...to.map((seam) => ({ ...seam, strength: seam.strength * shareOf(amount) })),
  ];
  for (const seam of shares) {
    if (seam.strength <= 0) continue;
    const known = merged.find((other) => sameSeat(other, seam));
    if (known === undefined) merged.push(seam);
    else known.strength = Math.min(known.strength + seam.strength, 1);
  }
  return merged;
}

interface Placement {
  points: Float32Array;
  lastPoint: number;
  signBox: number;
}

function spotAt({ points, lastPoint }: Placement, coordinate: number): readonly [number, number] {
  const index = Math.min(Math.max(coordinate * lastPoint, 0), lastPoint);
  const first = Math.min(Math.floor(index), lastPoint - 1);
  const along = index - first;
  const at = (point: number, axis: number) => points[point * 2 + axis] ?? 0;
  return [
    at(first, 0) + (at(first + 1, 0) - at(first, 0)) * along,
    at(first, 1) + (at(first + 1, 1) - at(first, 1)) * along,
  ];
}

export function touchingSeams(seams: readonly Seam[], placement: Placement): Seam[] {
  const whole = {
    from: placement.signBox * SEAM_WHOLE_WITHIN_SHARE_OF_SIGN,
    to: placement.signBox * SEAM_GONE_BEYOND_SHARE_OF_SIGN,
  };
  return seams
    .map((seam) => {
      const [leftX, leftY] = spotAt(placement, seam.opens);
      const [backX, backY] = spotAt(placement, seam.closes);
      const apart = Math.hypot(backX - leftX, backY - leftY);
      return { ...seam, strength: seam.strength * (1 - smoothstep(whole, apart)) };
    })
    .filter((seam) => seam.strength > 0);
}

export function seamUniformsOf(seams: readonly Seam[]): Float32Array {
  const uniforms = new Float32Array(MOST_SEAMS * SEAM_FIELDS);
  const strongest = [...seams].sort((a, b) => b.strength - a.strength).slice(0, MOST_SEAMS);
  strongest.forEach((seam, index) => {
    uniforms.set([seam.opens, seam.closes, seam.settles, seam.strength], index * SEAM_FIELDS);
  });
  return uniforms;
}

export const INWARD_KNEE_SHARE = 0.5;

export function boundedLift(lift: number, inwardBound: number): number {
  if (inwardBound === 0 || lift * inwardBound <= 0) return lift;
  const limit = 1 / Math.abs(inwardBound);
  const knee = limit * INWARD_KNEE_SHARE;
  const size = Math.abs(lift);
  if (size <= knee) return lift;
  return Math.sign(lift) * (knee + (limit - knee) * Math.tanh((size - knee) / (limit - knee)));
}
