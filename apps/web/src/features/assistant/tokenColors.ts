export type Rgb = readonly [number, number, number];

export interface FaceColors {
  line: Rgb;
  ghost: Rgb;
  wait: Rgb;
  halo: number;
}

const FACE_TOKENS = {
  line: '--color-accent',
  ghost: '--color-accent-ink',
  wait: '--color-attention',
} as const;

const WHITE: Rgb = [1, 1, 1];
const DARK_HALO = 1;
const LIGHT_HALO = 0.4;
const CHANNEL = 255;

function rgbOfCss(color: string, painter: CanvasRenderingContext2D | null): Rgb {
  if (painter === null) return WHITE;
  painter.clearRect(0, 0, 1, 1);
  painter.fillStyle = color;
  painter.fillRect(0, 0, 1, 1);
  const [red = CHANNEL, green = CHANNEL, blue = CHANNEL] = painter.getImageData(0, 0, 1, 1).data;
  return [red / CHANNEL, green / CHANNEL, blue / CHANNEL];
}

export function faceColorsFrom(host: HTMLElement): FaceColors {
  const probe = document.createElement('span');
  probe.hidden = true;
  host.append(probe);
  const painter = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const read = (token: string) => {
    probe.style.color = `var(${token})`;
    return rgbOfCss(getComputedStyle(probe).color, painter);
  };
  const colors = {
    line: read(FACE_TOKENS.line),
    ghost: read(FACE_TOKENS.ghost),
    wait: read(FACE_TOKENS.wait),
    halo: document.documentElement.dataset.theme === 'light' ? LIGHT_HALO : DARK_HALO,
  };
  probe.remove();
  return colors;
}
