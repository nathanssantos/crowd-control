import {
  arc,
  arcSegments,
  circle,
  closedPolyline,
  looped,
  polyline,
  type SignPath,
  type Stroke,
  bobbing,
  sign,
} from './signPath.ts';

const DOT = 0.07;
const TURN = Math.PI * 2;
const INFINITY_POINTS = 64;

function infinity(): Stroke {
  const points = Array.from({ length: INFINITY_POINTS + 1 }, (_, index) => {
    const angle = (index / INFINITY_POINTS) * TURN;
    const spread = 1 + Math.sin(angle) ** 2;
    return [
      (0.86 * Math.cos(angle)) / spread,
      (0.86 * Math.sin(angle) * Math.cos(angle)) / spread,
    ] as const;
  });
  return looped(polyline(...points));
}

function face(): Stroke {
  return circle([0, 0], 0.86);
}

function smileMouth(): Stroke {
  return arc({ center: [0, 0.02], radius: 0.5, from: Math.PI * 1.18, to: Math.PI * 1.82 });
}

function padlock({ lift, rightLegEnd }: { lift: number; rightLegEnd: number }) {
  const top = 0.36 + lift;
  return sign(
    {
      from: [-0.34, 0.04 + lift],
      segments: [
        { kind: 'line', to: [-0.34, top] },
        ...arcSegments({ center: [0, top], radius: 0.34, from: Math.PI, to: 0 }),
        { kind: 'line', to: [0.34, rightLegEnd] },
      ],
    },
    closedPolyline([-0.56, 0.04], [0.56, 0.04], [0.56, -0.78], [-0.56, -0.78]),
    polyline([0, -0.26], [0, -0.5]),
  );
}

export const SIGNS = {
  done: sign(polyline([-0.62, 0.02], [-0.2, -0.44], [0.66, 0.5])),
  refused: sign(polyline([-0.5, 0.5], [0.5, -0.5]), polyline([0.5, 0.5], [-0.5, -0.5])),
  doubt: sign(
    {
      from: [-0.44, 0.38],
      segments: [
        { kind: 'cubic', first: [-0.44, 0.82], second: [0.46, 0.86], to: [0.44, 0.4] },
        { kind: 'cubic', first: [0.42, 0.06], second: [0, 0.08], to: [0, -0.3] },
      ],
    },
    circle([0, -0.66], DOT),
  ),
  attention: sign(polyline([0, 0.8], [0, -0.36]), circle([0, -0.68], DOT)),
  thinking: bobbing(sign(circle([-0.56, 0], 0.13), circle([0, 0], 0.13), circle([0.56, 0], 0.13))),
  lock: padlock({ lift: 0, rightLegEnd: 0.04 }),
  unlocked: padlock({ lift: 0.26, rightLegEnd: 0.5 }),
  heart: sign(
    looped({
      from: [0, -0.72],
      segments: [
        { kind: 'cubic', first: [-0.3, -0.42], second: [-0.84, -0.12], to: [-0.8, 0.26] },
        { kind: 'cubic', first: [-0.76, 0.7], second: [-0.16, 0.78], to: [0, 0.38] },
        { kind: 'cubic', first: [0.16, 0.78], second: [0.76, 0.7], to: [0.8, 0.26] },
        { kind: 'cubic', first: [0.84, -0.12], second: [0.3, -0.42], to: [0, -0.72] },
      ],
    }),
  ),
  smile: sign(
    face(),
    polyline([-0.3, 0.38], [-0.3, 0.16]),
    polyline([0.3, 0.38], [0.3, 0.16]),
    smileMouth(),
  ),
  wink: sign(
    face(),
    arc({ center: [-0.3, 0.42], radius: 0.18, from: Math.PI * 1.08, to: Math.PI * 1.92 }),
    circle([0.3, 0.3], 0.09),
    smileMouth(),
  ),
  thumbsUp: sign(
    closedPolyline([-0.8, -0.56], [-0.56, -0.56], [-0.56, 0.12], [-0.8, 0.12]),
    looped({
      from: [-0.46, 0.1],
      segments: [
        { kind: 'line', to: [-0.24, 0.22] },
        { kind: 'cubic', first: [-0.12, 0.42], second: [-0.12, 0.64], to: [-0.06, 0.8] },
        { kind: 'cubic', first: [0.02, 0.9], second: [0.26, 0.88], to: [0.22, 0.6] },
        { kind: 'line', to: [0.16, 0.26] },
        { kind: 'line', to: [0.56, 0.26] },
        { kind: 'cubic', first: [0.76, 0.26], second: [0.76, 0.02], to: [0.56, 0.0] },
        { kind: 'cubic', first: [0.74, -0.02], second: [0.74, -0.28], to: [0.54, -0.3] },
        { kind: 'cubic', first: [0.7, -0.34], second: [0.68, -0.6], to: [0.48, -0.6] },
        { kind: 'line', to: [-0.46, -0.6] },
        { kind: 'line', to: [-0.46, 0.1] },
      ],
    }),
  ),
  sleep: sign(
    polyline([-0.7, -0.16], [-0.26, -0.16], [-0.7, -0.66], [-0.26, -0.66]),
    polyline([-0.04, 0.72], [0.68, 0.72], [-0.04, -0.06], [0.68, -0.06]),
  ),
  magnifier: sign(circle([-0.16, 0.16], 0.5), polyline([0.2, -0.2], [0.68, -0.68])),
  envelope: sign({
    ...polyline(
      [-0.8, 0.52],
      [-0.8, -0.52],
      [0.8, -0.52],
      [0.8, 0.52],
      [-0.8, 0.52],
      [0, -0.06],
      [0.8, 0.52],
    ),
    loop: { leavesAfter: 0, returnsAfter: 4 },
  }),
  clock: sign(circle([0, 0], 0.84), polyline([0, 0.54], [0, 0], [0.38, -0.16])),
  lightBulb: sign(
    {
      from: [-0.24, -0.36],
      segments: [
        { kind: 'cubic', first: [-0.26, -0.1], second: [-0.58, 0.04], to: [-0.58, 0.36] },
        ...arcSegments({ center: [0, 0.36], radius: 0.58, from: Math.PI, to: 0 }),
        { kind: 'cubic', first: [0.58, 0.04], second: [0.26, -0.1], to: [0.24, -0.36] },
      ],
    },
    polyline(
      [-0.12, -0.36],
      [-0.12, 0.06],
      [-0.24, 0.3],
      [-0.08, 0.16],
      [0, 0.34],
      [0.08, 0.16],
      [0.24, 0.3],
      [0.12, 0.06],
      [0.12, -0.36],
    ),
    polyline([-0.26, -0.54], [0.26, -0.54]),
    polyline([-0.16, -0.72], [0.16, -0.72]),
  ),
  musicalNote: sign(circle([-0.28, -0.52], 0.22), {
    from: [-0.06, -0.52],
    segments: [
      { kind: 'line', to: [-0.06, 0.78] },
      { kind: 'cubic', first: [0.1, 0.5], second: [0.58, 0.46], to: [0.42, 0.02] },
    ],
  }),
  arrowUp: sign(polyline([0, -0.78], [0, 0.78]), polyline([-0.46, 0.32], [0, 0.78], [0.46, 0.32])),
  infinity: sign(infinity()),
} satisfies Record<string, SignPath>;

export type SignId = keyof typeof SIGNS;

export const SIGN_IDS = Object.keys(SIGNS) as SignId[];

export function isSignId(value: string): value is SignId {
  return Object.hasOwn(SIGNS, value);
}
