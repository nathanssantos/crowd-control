import {
  arc,
  arcSegments,
  circle,
  closedPolyline,
  polyline,
  type SignPath,
  type Stroke,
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
  return polyline(...points);
}

function face(): Stroke {
  return circle([0, 0], 0.86);
}

function smileMouth(): Stroke {
  return arc({ center: [0, 0.02], radius: 0.5, from: Math.PI * 1.18, to: Math.PI * 1.82 });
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
  thinking: sign(circle([-0.56, 0], 0.13), circle([0, 0], 0.13), circle([0.56, 0], 0.13)),
  lock: sign(
    {
      from: [-0.34, 0.04],
      segments: [
        { kind: 'line', to: [-0.34, 0.36] },
        ...arcSegments({ center: [0, 0.36], radius: 0.34, from: Math.PI, to: 0 }),
        { kind: 'line', to: [0.34, 0.04] },
      ],
    },
    closedPolyline([-0.56, 0.04], [0.56, 0.04], [0.56, -0.78], [-0.56, -0.78]),
    polyline([0, -0.26], [0, -0.5]),
  ),
  heart: sign({
    from: [0, -0.72],
    segments: [
      { kind: 'cubic', first: [-0.3, -0.42], second: [-0.84, -0.12], to: [-0.8, 0.26] },
      { kind: 'cubic', first: [-0.76, 0.7], second: [-0.16, 0.78], to: [0, 0.38] },
      { kind: 'cubic', first: [0.16, 0.78], second: [0.76, 0.7], to: [0.8, 0.26] },
      { kind: 'cubic', first: [0.84, -0.12], second: [0.3, -0.42], to: [0, -0.72] },
    ],
  }),
  smile: sign(
    face(),
    polyline([-0.3, 0.38], [-0.3, 0.16]),
    polyline([0.3, 0.38], [0.3, 0.16]),
    smileMouth(),
  ),
  wink: sign(
    face(),
    polyline([-0.44, 0.22], [-0.3, 0.3], [-0.16, 0.22]),
    polyline([0.3, 0.38], [0.3, 0.16]),
    smileMouth(),
  ),
  thumbsUp: sign(closedPolyline([-0.67, -0.6], [-0.37, -0.6], [-0.37, 0.12], [-0.67, 0.12]), {
    from: [-0.3, 0.11],
    segments: [
      { kind: 'line', to: [-0.08, 0.23] },
      { kind: 'cubic', first: [0.04, 0.36], second: [0.06, 0.55], to: [0.11, 0.74] },
      { kind: 'cubic', first: [0.28, 0.76], second: [0.32, 0.45], to: [0.23, 0.23] },
      { kind: 'line', to: [0.61, 0.23] },
      { kind: 'cubic', first: [0.78, 0.23], second: [0.78, 0.05], to: [0.64, 0.02] },
      { kind: 'cubic', first: [0.76, -0.03], second: [0.76, -0.19], to: [0.61, -0.2] },
      { kind: 'cubic', first: [0.71, -0.26], second: [0.69, -0.41], to: [0.56, -0.41] },
      { kind: 'cubic', first: [0.64, -0.48], second: [0.59, -0.62], to: [0.47, -0.62] },
      { kind: 'line', to: [-0.3, -0.6] },
    ],
  }),
  sleep: sign(
    polyline([-0.7, -0.16], [-0.26, -0.16], [-0.7, -0.66], [-0.26, -0.66]),
    polyline([-0.04, 0.72], [0.68, 0.72], [-0.04, -0.06], [0.68, -0.06]),
  ),
  magnifier: sign(circle([-0.16, 0.16], 0.5), polyline([0.2, -0.2], [0.68, -0.68])),
  envelope: sign(
    polyline(
      [-0.8, 0.52],
      [-0.8, -0.52],
      [0.8, -0.52],
      [0.8, 0.52],
      [-0.8, 0.52],
      [0, -0.06],
      [0.8, 0.52],
    ),
  ),
  clock: sign(circle([0, 0], 0.84), polyline([0, 0.54], [0, 0], [0.38, -0.16])),
  lightBulb: sign(
    {
      from: [-0.24, -0.4],
      segments: [
        { kind: 'cubic', first: [-0.26, -0.12], second: [-0.56, 0.02], to: [-0.56, 0.36] },
        ...arcSegments({ center: [0, 0.36], radius: 0.56, from: Math.PI, to: 0 }),
        { kind: 'cubic', first: [0.56, 0.02], second: [0.26, -0.12], to: [0.24, -0.4] },
      ],
    },
    polyline([-0.24, -0.56], [0.24, -0.56]),
    polyline([-0.14, -0.74], [0.14, -0.74]),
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
