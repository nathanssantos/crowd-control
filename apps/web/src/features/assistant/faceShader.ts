import {
  CHUNK_POINTS,
  COLUMNS_PER_PIXEL,
  LONG_SEGMENT_SHARE,
  PATH_CHUNKS,
  STROKE_STEP,
} from './signs/pathUniforms.ts';
import { SPECTRUM_BANDS } from './faceMotion.ts';
import { INWARD_KNEE_SHARE, MOST_SEAMS, SEAM_RISE_SHARE_OF_LOOP } from './signs/pathSeams.ts';
import { PATH_POINTS } from './signs/signResample.ts';

export const FACE_VERTEX_SHADER = `
attribute vec2 a_corner;
void main() {
  gl_Position = vec4(a_corner, 0.0, 1.0);
}
`;

const SAME_BRANCH_PX = 8;
const VISIBLE_GLOW_PX = 60;
const BRIGHTEST_PART = 3.5;
const GLOW_BOUND = 2;
const OUTSHINE_MARGIN_PX = 6;

const SEAMS_COMMON = `
uniform vec4 u_seams[${String(MOST_SEAMS)}];

const int SEAMS = ${String(MOST_SEAMS)};
const float SEAM_RISE = ${SEAM_RISE_SHARE_OF_LOOP.toFixed(2)};

float seamShift(vec4 seam) {
  return seam.y - seam.x;
}

float seamWeight(vec4 seam, float x) {
  if (seam.w <= 0.0) return 0.0;
  if (x <= seam.y) return seam.w * smoothstep(seam.y - seamShift(seam) * SEAM_RISE, seam.y, x);
  if (x >= seam.z) return 0.0;
  return seam.w * (1.0 - smoothstep(seam.y, seam.z, x));
}
`;

interface Variant {
  drawing: boolean;
}

const COMMON = `
precision highp float;

uniform float u_time;
uniform vec3 u_lookA;
uniform vec3 u_lookB;
uniform float u_glitches;
uniform float u_margin;
uniform float u_span;
`;

const PLAIN_COLUMN_MAIN = `void main() {
  float x = (gl_FragCoord.x - 0.5 - u_margin) / u_span;
  float t = u_time;
  gl_FragColor = vec4(
    strand(x, t, 0.0, 1.0),
    strand(x, t, 2.1, 0.62),
    strand(x, t, 4.4, -0.38),
    echoCurve(x, u_time)
  );
}
`;

const SEAMED_COLUMN_MAIN = `const float TEXELS_HELD_PAST_A_CLOSED_LOOP = 2.0;
const float LAST_POINT = ${(PATH_POINTS - 1).toFixed(1)};

vec4 columnAt(float x, float t) {
  return vec4(
    strand(x, t, 0.0, 1.0),
    strand(x, t, 2.1, 0.62),
    strand(x, t, 4.4, -0.38),
    echoCurve(x, t)
  );
}

float columnSeamWeight(vec4 seam, float x) {
  bool strokeEndsThere = seam.z <= seam.y;
  float heldPast = strokeEndsThere ? min(TEXELS_HELD_PAST_A_CLOSED_LOOP / u_span, 0.5 / LAST_POINT) : 0.0;
  return seamWeight(seam, x > seam.y && x <= seam.y + heldPast ? seam.y : x);
}

void main() {
  float x = (gl_FragCoord.x - 0.5 - u_margin) / u_span;
  float t = u_time;
  float strongest = 0.0;
  float shift = 0.0;
  for (int k = 0; k < SEAMS; k++) {
    if (u_seams[k].w <= 0.0) break;
    float weight = columnSeamWeight(u_seams[k], x);
    if (weight > strongest) {
      strongest = weight;
      shift = seamShift(u_seams[k]);
    }
  }
  vec4 column = columnAt(x, t);
  if (strongest > 0.0) column = mix(column, columnAt(x - shift, t), strongest);
  gl_FragColor = column;
}
`;

function commonOf({ drawing }: Variant): string {
  return drawing ? `${COMMON}${SEAMS_COMMON}` : COMMON;
}

const COLUMN_BODY = `
uniform float u_input;
uniform float u_output;
uniform float u_echo;
uniform float u_inputBands[${String(SPECTRUM_BANDS)}];
uniform float u_outputBands[${String(SPECTRUM_BANDS)}];
uniform float u_inputSpectrum;
uniform float u_outputSpectrum;
const int BANDS = ${String(SPECTRUM_BANDS)};

const float PI = 3.14159265;

float hash(float n) {
  return fract(sin(n) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash(i.x + i.y * 57.0);
  float b = hash(i.x + 1.0 + i.y * 57.0);
  float c = hash(i.x + (i.y + 1.0) * 57.0);
  float d = hash(i.x + 1.0 + (i.y + 1.0) * 57.0);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float softClip(float v) {
  float e = exp(2.0 * clamp(v, -8.0, 8.0));
  return (e - 1.0) / (e + 1.0);
}

float envelope(float x) {
  return pow(max(sin(PI * clamp(x, 0.0, 1.0)), 0.0), 1.5);
}

float idleWave(float x, float t) {
  float breath = 0.55 + 0.45 * sin(t * 0.8);
  return envelope(x) * (0.05 * breath * sin(x * 7.0 + t * 0.6) + 0.016 * sin(x * 19.0 - t * 0.9));
}

float bandShape(float x, float t, float phase, float bands[BANDS]) {
  float sum = 0.0;
  for (int k = 0; k < BANDS; k++) {
    float position = float(k) / float(BANDS - 1);
    float frequency = 5.0 * pow(14.0, position);
    float offset = hash(float(k) * 1.7) * 6.2831853;
    sum += bands[k] * sin(x * frequency + t * (1.5 + 0.22 * frequency) + offset + phase * (1.0 + position));
  }
  return softClip(sum / 3.2);
}

float listenWave(float x, float t) {
  float reach = 0.05 + 0.62 * u_input;
  float w = 0.55 * sin(x * 11.0 + t * 3.2)
    + 0.3 * sin(x * 23.0 - t * 4.6 + 1.3)
    + 0.15 * sin(x * 43.0 + t * 7.4);
  float heard = mix(w, bandShape(x, t, 0.0, u_inputBands), u_inputSpectrum);
  return envelope(x) * reach * heard;
}

float thinkWave(float x, float t, float phase) {
  float lead = fract(t * 0.3 + phase * 0.17);
  float trail = 1.0 - fract(t * 0.23 + 0.45 + phase * 0.11);
  float first = sin(x * 30.0 - t * 9.0 + phase) * exp(-pow((x - lead) * 6.0, 2.0));
  float second = sin(x * 48.0 + t * 12.0 - phase) * exp(-pow((x - trail) * 8.0, 2.0));
  float grain = (noise(vec2(x * 42.0 + phase * 9.0, t * 10.0)) - 0.5) * u_glitches;
  float carrier = 0.03 * sin(x * 15.0 - t * 2.6 + phase);
  return envelope(x) * (0.42 * first + 0.3 * second + 0.1 * grain + carrier);
}

float scanLight(float x, float t) {
  float lead = fract(t * 0.3);
  float trail = 1.0 - fract(t * 0.23 + 0.45);
  return exp(-pow((x - lead) * 5.0, 2.0)) + 0.7 * exp(-pow((x - trail) * 6.0, 2.0));
}

float cutShift(float x, float t) {
  float band = floor(x * 22.0);
  float inside = fract(x * 22.0);
  float frame = floor(t * 9.0);
  float on = step(0.92, hash(band * 7.13 + frame * 1.37)) * u_glitches;
  float edges = smoothstep(0.0, 0.2, inside) * smoothstep(1.0, 0.8, inside);
  return envelope(x) * on * edges * (hash(band + frame * 3.1) - 0.5) * 0.34;
}

float speakWave(float x, float t, float level, float phase) {
  float drive = 1.0 + 2.2 * level;
  float w = 0.55 * sin(x * 13.0 + t * 5.4 + phase)
    + 0.3 * sin(x * 29.0 - t * 8.1 + phase * 1.7)
    + 0.15 * sin(x * 61.0 + t * 12.7 - phase);
  float carried = softClip(w * drive) / softClip(drive);
  float shaped = mix(carried, bandShape(x, t, phase, u_outputBands) + 0.3 * (1.0 - level) * carried, u_outputSpectrum);
  float jitter = (noise(vec2(x * 55.0 + phase * 5.0, t * 16.0)) - 0.5) * 0.22 * level * u_glitches;
  return envelope(x) * (0.16 + 0.56 * level) * (shaped + jitter);
}

float waitWave(float x, float t) {
  float pulse = 0.5 + 0.5 * sin(t * 3.4);
  float ring = fract(t * 0.5);
  float far = abs(x - 0.5) * 2.0;
  float ripple = sin((far - ring) * 22.0) * exp(-pow((far - ring) * 4.0, 2.0)) * (1.0 - ring);
  return envelope(x) * (0.025 * (0.4 + pulse) * sin(x * 8.0 + t * 1.4) + 0.16 * ripple);
}

float strand(float x, float t, float phase, float share) {
  float y = u_lookA.x * idleWave(x, t + phase * 1.3)
    + u_lookA.y * listenWave(x, t + phase * 0.9)
    + u_lookA.z * (thinkWave(x, t, phase) + cutShift(x, t))
    + u_lookB.x * speakWave(x, t, u_output, phase)
    + u_lookB.y * waitWave(x, t);
  return y * share;
}

float echoCurve(float x, float t) {
  return 1.25 * speakWave(x + 0.012, t - 0.22, u_echo * 0.7, 0.0);
}

`;

export function faceColumnShaderOf({ drawing }: Variant): string {
  return `${commonOf({ drawing })}${COLUMN_BODY}${drawing ? SEAMED_COLUMN_MAIN : PLAIN_COLUMN_MAIN}`;
}

const SEAMED_SCAN_LIGHT = `float seamedScanLight(float x, float t) {
  float light = scanLight(x, t);
  for (int k = 0; k < SEAMS; k++) {
    if (u_seams[k].w <= 0.0) break;
    float weight = seamWeight(u_seams[k], x);
    if (weight > 0.0) light = mix(light, scanLight(x - seamShift(u_seams[k]), t), weight);
  }
  return light;
}

`;

const COLUMNS_ALONG_STROKE = `vec4 columnsAlongStroke(float along, float x) {
  vec4 straight = columnsAt(along);
  float sampled = (along - u_margin) / u_span;
  for (int k = 0; k < SEAMS; k++) {
    vec4 seam = u_seams[k];
    if (seam.w <= 0.0) break;
    bool strokeEndsThere = seam.z <= seam.y;
    if (seam.w <= 0.0 || !strokeEndsThere || x < seam.x || x > seam.y) continue;
    float wrap = sampled > seam.y ? -1.0 : (sampled < seam.x ? 1.0 : 0.0);
    if (wrap != 0.0) straight = mix(straight, columnsAt(along + wrap * seamShift(seam) * u_span), seam.w);
  }
  return straight;
}

`;

const FACE_UNTIL_COLUMNS = `
uniform vec2 u_size;
uniform float u_lineUnit;
uniform vec3 u_line;
uniform vec3 u_ghost;
uniform vec3 u_wait;
uniform float u_halo;
uniform sampler2D u_columns;
uniform float u_columnsWidth;
uniform float u_drawing;
uniform float u_amplitude;
uniform float u_cutoff;
uniform float u_fold;
uniform float u_presence;
uniform vec4 u_path[${String(PATH_POINTS)}];
uniform vec4 u_chunks[${String(PATH_CHUNKS)}];

const float PI = 3.14159265;
const int CHUNKS = ${String(PATH_CHUNKS)};
const int CHUNK = ${String(CHUNK_POINTS)};
const int LAST_POINT = ${String(PATH_POINTS - 1)};
const float DENSITY = ${COLUMNS_PER_PIXEL.toFixed(1)};

float hash(float n) {
  return fract(sin(n) * 43758.5453123);
}

float scanLight(float x, float t) {
  float lead = fract(t * 0.3);
  float trail = 1.0 - fract(t * 0.23 + 0.45);
  return exp(-pow((x - lead) * 5.0, 2.0)) + 0.7 * exp(-pow((x - trail) * 6.0, 2.0));
}

`;

const COLUMNS_AT = `vec4 columnsAt(float texel) {
  float index = floor(texel);
  float part = texel - index;
  vec4 left = texture2D(u_columns, vec2((index + 0.5) / u_columnsWidth, 0.5));
  vec4 right = texture2D(u_columns, vec2((index + 1.5) / u_columnsWidth, 0.5));
  return mix(left, right, part);
}

`;

const FACE_UNTIL_LOOKUPS = `float chunkBound(vec2 p, vec4 chunk) {
  return length(p - chunk.xy) - chunk.z;
}

vec4 nearestOnPath(vec2 p) {
  float likeliest = 1e9;
  int first = 0;
  for (int c = 0; c < CHUNKS; c++) {
    float bound = chunkBound(p, u_chunks[c]);
    if (bound < likeliest) {
      likeliest = bound;
      first = c;
    }
  }
  vec4 nearest = vec4(1e9, 0.0, 0.0, 0.0);
  if (likeliest > u_cutoff) return nearest;
  for (int pass = 0; pass < 2; pass++) {
    for (int c = 0; c < CHUNKS; c++) {
      bool visit = pass == 0
        ? c == first
        : c != first && chunkBound(p, u_chunks[c]) <= min(nearest.x, u_cutoff);
      if (!visit) continue;
      for (int j = 0; j < CHUNK; j++) {
        int i = c * CHUNK + j;
        if (i >= LAST_POINT) break;
        vec4 a = u_path[c * CHUNK + j];
        vec4 b = u_path[c * CHUNK + j + 1];
        vec2 ab = b.xy - a.xy;
        vec2 ap = p - a.xy;
        float lengthSquared = dot(ab, ab);
        float h = lengthSquared > 0.0 ? clamp(dot(ap, ab) / lengthSquared, 0.0, 1.0) : 0.0;
        float gap = length(ap - ab * h);
        float penalized = gap + (1.0 - a.z) * u_cutoff;
        if (penalized < nearest.x) {
          float across = ab.x * ap.y - ab.y * ap.x < 0.0 ? -gap : gap;
          nearest = vec4(penalized, (float(i) + h) / float(LAST_POINT), across, a.z);
        }
      }
    }
  }
  return nearest;
}

vec2 lineOf(vec4 mask, vec4 here, vec4 ahead, vec4 behind, vec4 n0, vec4 n1, vec4 n3, vec4 n4, float py, float middle, float width) {
  float y = dot(here, mask);
  float slope = (dot(ahead, mask) - dot(behind, mask)) * middle * 0.5;
  float d = abs(py - y * middle) * inversesqrt(1.0 + min(slope * slope, 9.0));
  float near = abs(py - y * middle);
  near = min(near, length(vec2(float(-2) * 4.5 * u_lineUnit, py - dot(n0, mask) * middle)));
  near = min(near, length(vec2(float(-1) * 4.5 * u_lineUnit, py - dot(n1, mask) * middle)));
  near = min(near, length(vec2(float(0) * 4.5 * u_lineUnit, py - y * middle)));
  near = min(near, length(vec2(float(1) * 4.5 * u_lineUnit, py - dot(n3, mask) * middle)));
  near = min(near, length(vec2(float(2) * 4.5 * u_lineUnit, py - dot(n4, mask) * middle)));
  float core = 1.0 - smoothstep(width * 0.5, width * 1.6, d);
  float glow = (exp(-near / (7.0 * u_lineUnit)) * 0.4 + exp(-near / (22.0 * u_lineUnit)) * 0.1) * u_halo;
  return vec2(core, glow);
}

float echoDistance(float along, float echo, float py, float middle) {
  float near = abs(py - echo * middle);
  for (int k = -2; k <= 2; k++) {
    float dx = float(k) * 3.0 * u_lineUnit;
    near = min(near, length(vec2(dx, py - columnsAt(along + dx * DENSITY).w * middle)));
  }
  return near;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  float middle = u_size.y * 0.5;
  float py = (uv.y - 0.5) * u_size.y;
  float t = u_time;
  float width = 1.15 * u_lineUnit;
  float active = u_lookA.y + u_lookA.z + u_lookB.x;
  float baseline = (1.0 - smoothstep(0.0, u_lineUnit, abs(py))) * 0.08 * (1.0 - u_lookB.z * 0.5) * (1.0 - u_fold);
  vec3 color = mix(u_line, u_wait, u_lookB.y);

  float x = uv.x;
  float across = py;
  float along = (gl_FragCoord.x - 0.5) * DENSITY + 1.0 + u_margin;
  float reach = middle;
  float ink = 1.0;
  if (u_drawing > 0.5) {
    vec4 nearest = nearestOnPath(gl_FragCoord.xy);
    if (nearest.x > u_cutoff) {
      float alone = clamp(baseline, 0.0, 1.0);
      gl_FragColor = vec4(color * alone, alone);
      return;
    }
    x = nearest.y;
    across = nearest.z;
    along = u_margin + x * u_span;
    reach = u_amplitude;
    ink = nearest.w * u_presence;
  }

`;

const FACE_UNTIL_SCAN_LIGHT = `

  vec2 main1 = lineOf(vec4(1.0, 0.0, 0.0, 0.0), here, ahead, behind, n0, n1, n3, n4, across, reach, width);
  vec2 side1 = lineOf(vec4(0.0, 1.0, 0.0, 0.0), here, ahead, behind, n0, n1, n3, n4, across, reach, width * 0.8);
  vec2 side2 = lineOf(vec4(0.0, 0.0, 1.0, 0.0), here, ahead, behind, n0, n1, n3, n4, across, reach, width * 0.7);

  float ed = echoDistance(along, here.w, across, reach);
  float echo = u_lookB.x * ((1.0 - smoothstep(width, width * 3.0, ed)) * 0.3 + exp(-ed / (12.0 * u_lineUnit)) * 0.1 * u_halo) * ink;

  float scan = u_lookA.z * `;

const FACE_AFTER_SCAN_LIGHT = `(x, t);
  float flicker = 1.0 - u_lookA.z * 0.3 * step(0.86, hash(floor(t * 17.0))) * u_glitches;
  float breathe = 1.0 - u_lookB.y * 0.35 * (0.5 - 0.5 * sin(t * 3.4));
  float dim = 1.0 - 0.72 * u_lookB.z;
  float glowShare = 1.0 - 0.65 * u_lookB.z;

  float mainLine = (main1.x + main1.y * glowShare) * (1.0 - 0.25 * u_lookA.z + 0.6 * scan);
  float sideLines = active * ((side1.x * 0.38 + side1.y * 0.25) + (side2.x * 0.24 + side2.y * 0.15));
  float strength = (mainLine + sideLines) * dim * flicker * breathe * ink;

  float alpha = clamp(strength + baseline, 0.0, 1.0);
  float echoAlpha = clamp(echo, 0.0, 1.0) * (1.0 - alpha);
  gl_FragColor = vec4(color * alpha + u_ghost * echoAlpha, alpha + echoAlpha);
}
`;

const COLUMN_LOOKUPS = [
  ['here', 'along'],
  ['ahead', 'along + DENSITY'],
  ['behind', 'along - DENSITY'],
  ['n0', 'along + float(-2) * 4.5 * u_lineUnit * DENSITY'],
  ['n1', 'along + float(-1) * 4.5 * u_lineUnit * DENSITY'],
  ['n3', 'along + float(1) * 4.5 * u_lineUnit * DENSITY'],
  ['n4', 'along + float(2) * 4.5 * u_lineUnit * DENSITY'],
] as const;

const PLAIN_LOOKUPS = COLUMN_LOOKUPS.map(
  ([name, along]) => `  vec4 ${name} = columnsAt(${along});`,
).join('\n');

const DRAWING_LOOKUPS = COLUMN_LOOKUPS.map(
  ([name, along]) =>
    `  vec4 ${name} = columnsAlongStroke(${along.replaceAll('along', 'alongPath').replaceAll('DENSITY', 'DENSITY * pixelStretch')}, x);`,
).join('\n');

const DRAWING_BODY = `float chunkBound(vec2 p, vec4 chunk) {
  return length(p - chunk.xy) - chunk.z;
}

const float INWARD_KNEE = ${INWARD_KNEE_SHARE.toFixed(2)};
const float SAME_BRANCH_PX = ${SAME_BRANCH_PX.toFixed(1)};
const float LONG_SEGMENT_SHARE = ${LONG_SEGMENT_SHARE.toFixed(1)};
const float VISIBLE_GLOW_PX = ${VISIBLE_GLOW_PX.toFixed(1)};
const float BRIGHTEST_PART = ${BRIGHTEST_PART.toFixed(1)};
const float GLOW_BOUND = ${GLOW_BOUND.toFixed(1)};
const float OUTSHINE_MARGIN_PX = ${OUTSHINE_MARGIN_PX.toFixed(1)};
const float STROKE_STEP = ${STROKE_STEP.toFixed(1)};

float strokeOf(float stored) {
  return floor(stored / STROKE_STEP + 0.5);
}

float inwardOf(float stored) {
  return stored - strokeOf(stored) * STROKE_STEP;
}

float pixelStretch;
float pathPixels;
float branchSlack;

vec4 partA;
vec4 partB;
vec4 extraA;
vec4 extraB;

vec2 leftOf(vec2 along) {
  float size = length(along);
  return size > 0.0 ? vec2(-along.y, along.x) / size : vec2(0.0);
}

float sideAtJoint(vec4 previous, vec4 a, vec4 b, vec4 next, vec2 p, float h) {
  vec2 ab = b.xy - a.xy;
  if (h <= 0.0 && previous.z > 0.0) return dot(p - a.xy, leftOf(ab) + leftOf(a.xy - previous.xy));
  if (h >= 1.0 && b.z > 0.0) return dot(p - b.xy, leftOf(ab) + leftOf(next.xy - b.xy));
  return dot(p - a.xy, leftOf(ab));
}

float closedLoopShiftAt(float x) {
  for (int k = 0; k < SEAMS; k++) {
    vec4 seam = u_seams[k];
    if (seam.w <= 0.0) break;
    if (seam.z <= seam.y && x >= seam.x && x <= seam.y) return seamShift(seam);
  }
  return 0.0;
}

float alongLoop(float coordinate, float other, float loop) {
  float along = abs(coordinate - other);
  return loop > 0.0 ? min(along, min(abs(coordinate - other - loop), abs(coordinate - other + loop))) : along;
}

float mirroredGlowShare(vec4 a, vec4 b, vec4 part, float openEnd, vec2 p) {
  float gap = abs(part.z);
  if (openEnd <= 0.0 || gap <= 0.0 || closedLoopShiftAt(part.y) != 0.0) return 0.0;
  float facing = abs(dot(p - a.xy, leftOf(b.xy - a.xy))) / gap;
  return 1.0 - smoothstep(0.0, 1.0, facing);
}

vec4 segmentExtra(vec4 a, vec4 b, vec4 part, float index, float spacing, float openEnd, vec2 p) {
  float h = clamp(part.y * float(LAST_POINT) - index, 0.0, 1.0);
  float size = length(b.xy - a.xy);
  float stretch = size <= LONG_SEGMENT_SHARE * spacing ? 1.0 : LONG_SEGMENT_SHARE * spacing / size;
  return vec4(mix(inwardOf(a.w), inwardOf(b.w), h), stretch, strokeOf(a.w), mirroredGlowShare(a, b, part, openEnd, p));
}

void nearestParts(vec2 p, float margin) {
  partA = vec4(1e9, 0.0, 0.0, 0.0);
  partB = partA;
  extraA = vec4(0.0, 1.0, -1.0, 0.0);
  extraB = extraA;
  float likeliest = 1e9;
  int first = 0;
  float firstStroke = -1.0;
  for (int c = 0; c < CHUNKS; c++) {
    vec4 chunk = u_chunks[c];
    float bound = chunkBound(p, chunk);
    if (bound < likeliest) {
      likeliest = bound;
      first = c;
      firstStroke = chunk.w;
    }
  }
  if (likeliest > u_cutoff) return;
  float chunkPixels = float(CHUNK) / float(LAST_POINT) * pathPixels;
  float firstMiddle = float(first * CHUNK + CHUNK / 2) / float(LAST_POINT);
  float otherBound = 1e9;
  for (int c = 0; c < CHUNKS; c++) {
    vec4 chunk = u_chunks[c];
    float bound = chunkBound(p, chunk);
    float middle = float(c * CHUNK + CHUNK / 2) / float(LAST_POINT);
    bool straightOn = chunk.w >= 0.0 && chunk.w == firstStroke
      && abs(middle - firstMiddle) * pathPixels <= max(bound, 0.0) + max(likeliest, 0.0) + chunkPixels + branchSlack;
    if (c != first && !straightOn) otherBound = min(otherBound, bound);
  }
  if (otherBound > likeliest + margin) margin = 0.0;
  float spacing = u_span / (DENSITY * float(LAST_POINT));
  float longSquared = LONG_SEGMENT_SHARE * spacing * LONG_SEGMENT_SHARE * spacing;
  vec4 startA = vec4(0.0);
  vec4 endA = vec4(0.0);
  vec4 startB = vec4(0.0);
  vec4 endB = vec4(0.0);
  float indexA = 0.0;
  float indexB = 0.0;
  float openEndA = 0.0;
  float openEndB = 0.0;
  float strokeA = -1.0;
  float loopA = 0.0;
  bool plainA = false;
  for (int pass = 0; pass < 2; pass++) {
    for (int c = 0; c < CHUNKS; c++) {
      bool visit = pass == 0;
      if (pass == 0) visit = c == first;
      else if (c != first) {
        vec4 chunk = u_chunks[c];
        float bound = chunkBound(p, chunk);
        visit = bound <= min(u_cutoff, min(partA.x + margin, max(partA.x, partB.x)));
        if (visit && bound > partA.x && plainA && chunk.w == strokeA) {
          float from = alongLoop(float(c * CHUNK) / float(LAST_POINT), partA.y, loopA);
          float to = alongLoop(float(c * CHUNK + CHUNK) / float(LAST_POINT), partA.y, loopA);
          visit = max(from, to) * pathPixels > bound + abs(partA.z) + branchSlack;
        }
      }
      if (!visit) continue;
      for (int j = 0; j < CHUNK; j++) {
        int i = c * CHUNK + j;
        if (i >= LAST_POINT) break;
        vec4 a = u_path[c * CHUNK + j];
        vec4 b = u_path[c * CHUNK + j + 1];
        vec2 ab = b.xy - a.xy;
        vec2 ap = p - a.xy;
        float lengthSquared = dot(ab, ab);
        float h = lengthSquared > 0.0 ? clamp(dot(ap, ab) / lengthSquared, 0.0, 1.0) : 0.0;
        float gap = length(ap - ab * h);
        float penalized = gap + (1.0 - a.z) * u_cutoff;
        if (penalized >= partB.x || penalized > partA.x + margin) continue;
        float coordinate = (float(i) + h) / float(LAST_POINT);
        float stroke = strokeOf(a.w);
        bool plain = a.z >= 1.0 && lengthSquared <= longSquared;
        bool sameAsA = plain && plainA && stroke == strokeA
          && alongLoop(coordinate, partA.y, loopA) * pathPixels <= gap + abs(partA.z) + branchSlack;
        if (sameAsA && penalized >= partA.x) continue;
        float side = ab.x * ap.y - ab.y * ap.x;
        float openEnd = 0.0;
        if (h <= 0.0 || h >= 1.0) {
          vec4 previous = i > 0 ? u_path[c * CHUNK + j - 1] : vec4(a.xy, 0.0, 0.0);
          vec4 next = i + 2 <= LAST_POINT ? u_path[c * CHUNK + j + 2] : vec4(b.xy, 0.0, 0.0);
          side = sideAtJoint(previous, a, b, next, p, h);
          openEnd = (h <= 0.0 ? previous.z : b.z) <= 0.0 ? 1.0 : 0.0;
        }
        vec4 part = vec4(penalized, coordinate, side < 0.0 ? -gap : gap, a.z);
        if (penalized < partA.x) {
          if (!sameAsA) {
            partB = partA;
            startB = startA;
            endB = endA;
            indexB = indexA;
            openEndB = openEndA;
          }
          partA = part;
          startA = a;
          endA = b;
          indexA = float(i);
          openEndA = openEnd;
          strokeA = stroke;
          plainA = plain;
          loopA = closedLoopShiftAt(coordinate);
        } else {
          partB = part;
          startB = a;
          endB = b;
          indexB = float(i);
          openEndB = openEnd;
        }
      }
    }
  }
  extraA = segmentExtra(startA, endA, partA, indexA, spacing, openEndA, p);
  extraB = segmentExtra(startB, endB, partB, indexB, spacing, openEndB, p);
}

float softClip(float v) {
  float e = exp(2.0 * clamp(v, -8.0, 8.0));
  return (e - 1.0) / (e + 1.0);
}

vec4 boundedLifts(vec4 lift, float inward) {
  float limit = 1.0 / abs(inward);
  float knee = limit * INWARD_KNEE;
  vec4 size = abs(lift);
  vec4 over = max(size - knee, 0.0);
  vec4 e = exp(2.0 * clamp(over / (limit - knee), 0.0, 8.0));
  vec4 compressed = sign(lift) * (knee + (limit - knee) * (e - 1.0) / (e + 1.0));
  vec4 inward4 = step(0.0, lift * sign(inward)) * step(knee, size);
  return mix(lift, compressed, inward4);
}

vec4 liftsOf(vec4 column, float reach, float inward) {
  vec4 lift = vec4(column.xyz * reach, column.w);
  if (inward == 0.0) return lift;
  return vec4(boundedLifts(lift, inward).xyz, column.w);
}

vec2 lineOf(vec4 mask, vec4 here, vec4 ahead, vec4 behind, vec4 n0, vec4 n1, vec4 n3, vec4 n4, float py, float middle, float width) {
  float y = dot(here, mask);
  float slope = (dot(ahead, mask) - dot(behind, mask)) * middle * 0.5;
  float d = abs(py - y * middle) * inversesqrt(1.0 + min(slope * slope, 9.0));
  float near = abs(py - y * middle);
  near = min(near, length(vec2(float(-2) * 4.5 * u_lineUnit, py - dot(n0, mask) * middle)));
  near = min(near, length(vec2(float(-1) * 4.5 * u_lineUnit, py - dot(n1, mask) * middle)));
  near = min(near, length(vec2(float(1) * 4.5 * u_lineUnit, py - dot(n3, mask) * middle)));
  near = min(near, length(vec2(float(2) * 4.5 * u_lineUnit, py - dot(n4, mask) * middle)));
  float core = 1.0 - smoothstep(width * 0.5, width * 1.6, d);
  float glow = (exp(-near / (7.0 * u_lineUnit)) * 0.4 + exp(-near / (22.0 * u_lineUnit)) * 0.1) * u_halo;
  return vec2(core, glow);
}

vec3 mirroredGlowsOf(vec4 here, vec4 n0, vec4 n1, vec4 n3, vec4 n4, float py) {
  vec3 nearGap = vec3(4.5 * u_lineUnit);
  vec3 farGap = 2.0 * nearGap;
  vec3 near = abs(py + here.xyz);
  near = min(near, sqrt(farGap * farGap + (py + n0.xyz) * (py + n0.xyz)));
  near = min(near, sqrt(nearGap * nearGap + (py + n1.xyz) * (py + n1.xyz)));
  near = min(near, sqrt(nearGap * nearGap + (py + n3.xyz) * (py + n3.xyz)));
  near = min(near, sqrt(farGap * farGap + (py + n4.xyz) * (py + n4.xyz)));
  return (exp(-near / (7.0 * u_lineUnit)) * 0.4 + exp(-near / (22.0 * u_lineUnit)) * 0.1) * u_halo;
}

vec2 echoDistances(float along, float echo, float py, float middle) {
  vec2 near = abs(vec2(py, -py) - echo * middle);
  for (int k = -2; k <= 2; k++) {
    float dx = float(k) * 3.0 * u_lineUnit;
    float lift = columnsAt(along + dx * DENSITY * pixelStretch).w * middle;
    near = min(near, vec2(length(vec2(dx, py - lift)), length(vec2(dx, -py - lift))));
  }
  return near;
}

vec2 litAt(vec4 nearest, float inward, float stretch, float mirroredShare) {
  float t = u_time;
  float width = 1.15 * u_lineUnit;
  float active = u_lookA.y + u_lookA.z + u_lookB.x;
  float x = nearest.y;
  float across = nearest.z;
  float alongPath = u_margin + x * u_span;
  float reach = u_amplitude;
  float ink = nearest.w * u_presence;
  pixelStretch = stretch;
${DRAWING_LOOKUPS}
  here = liftsOf(here, reach, inward);
  ahead = liftsOf(ahead, reach, inward);
  behind = liftsOf(behind, reach, inward);
  n0 = liftsOf(n0, reach, inward);
  n1 = liftsOf(n1, reach, inward);
  n3 = liftsOf(n3, reach, inward);
  n4 = liftsOf(n4, reach, inward);

  vec2 main1 = lineOf(vec4(1.0, 0.0, 0.0, 0.0), here, ahead, behind, n0, n1, n3, n4, across, 1.0, width);
  vec2 side1 = lineOf(vec4(0.0, 1.0, 0.0, 0.0), here, ahead, behind, n0, n1, n3, n4, across, 1.0, width * 0.8);
  vec2 side2 = lineOf(vec4(0.0, 0.0, 1.0, 0.0), here, ahead, behind, n0, n1, n3, n4, across, 1.0, width * 0.7);

  vec2 echoNear = echoDistances(alongPath, here.w, across, reach);
  float ed = echoNear.x;
  float echoGlow = exp(-ed / (12.0 * u_lineUnit)) * 0.1 * u_halo;
  if (mirroredShare > 0.0) {
    vec3 mirrored = mirroredShare * mirroredGlowsOf(here, n0, n1, n3, n4, across);
    main1.y = max(main1.y, mirrored.x);
    side1.y = max(side1.y, mirrored.y);
    side2.y = max(side2.y, mirrored.z);
    echoGlow = max(echoGlow, mirroredShare * exp(-echoNear.y / (12.0 * u_lineUnit)) * 0.1 * u_halo);
  }
  float echo = u_lookB.x * ((1.0 - smoothstep(width, width * 3.0, ed)) * 0.3 + echoGlow) * ink;

  float scan = u_lookA.z * seamedScanLight(x, t);
  float flicker = 1.0 - u_lookA.z * 0.3 * step(0.86, hash(floor(t * 17.0))) * u_glitches;
  float breathe = 1.0 - u_lookB.y * 0.35 * (0.5 - 0.5 * sin(t * 3.4));
  float dim = 1.0 - 0.72 * u_lookB.z;
  float glowShare = 1.0 - 0.65 * u_lookB.z;

  float mainLine = (main1.x + main1.y * glowShare) * (1.0 - 0.25 * u_lookA.z + 0.6 * scan);
  float sideLines = active * ((side1.x * 0.38 + side1.y * 0.25) + (side2.x * 0.24 + side2.y * 0.15));
  return vec2((mainLine + sideLines) * dim * flicker * breathe * ink, echo);
}

float reachToOutshine(float lit) {
  if (lit >= BRIGHTEST_PART) return -1.0;
  float glowReach = 22.0 * u_lineUnit * log(max(GLOW_BOUND * u_halo / max(lit, 1e-4), 1.0));
  float reach = u_amplitude + max(2.0 * 1.15 * u_lineUnit, glowReach) + SAME_BRANCH_PX * u_lineUnit;
  return min(u_cutoff, min(reach, VISIBLE_GLOW_PX * u_lineUnit + 2.0 * u_amplitude));
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  float py = (uv.y - 0.5) * u_size.y;
  float baseline = (1.0 - smoothstep(0.0, u_lineUnit, abs(py))) * 0.08 * (1.0 - u_lookB.z * 0.5) * (1.0 - u_fold);
  vec3 color = mix(u_line, u_wait, u_lookB.y);
  pathPixels = u_span / DENSITY;
  branchSlack = SAME_BRANCH_PX * u_lineUnit;

  nearestParts(gl_FragCoord.xy, OUTSHINE_MARGIN_PX * u_lineUnit + 2.0 * u_amplitude);
  if (partA.x > u_cutoff) {
    float alone = clamp(baseline, 0.0, 1.0);
    gl_FragColor = vec4(color * alone, alone);
    return;
  }
  vec2 lit = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    bool second = k == 1;
    if (second && partB.x > min(reachToOutshine(lit.x), partA.x + OUTSHINE_MARGIN_PX * u_lineUnit + 2.0 * u_amplitude)) break;
    vec4 part = second ? partB : partA;
    vec4 extra = second ? extraB : extraA;
    lit = max(lit, litAt(part, extra.x, extra.y, extra.w));
  }

  float alpha = clamp(lit.x + baseline, 0.0, 1.0);
  float echoAlpha = clamp(lit.y, 0.0, 1.0) * (1.0 - alpha);
  gl_FragColor = vec4(color * alpha + u_ghost * echoAlpha, alpha + echoAlpha);
}
`;

const PLAIN_BODY = `${FACE_UNTIL_LOOKUPS}${PLAIN_LOOKUPS}${FACE_UNTIL_SCAN_LIGHT}scanLight${FACE_AFTER_SCAN_LIGHT}`;

export function faceShaderOf({ drawing }: Variant): string {
  return drawing
    ? [
        commonOf({ drawing }),
        FACE_UNTIL_COLUMNS,
        SEAMED_SCAN_LIGHT,
        COLUMNS_AT,
        COLUMNS_ALONG_STROKE,
        DRAWING_BODY,
      ].join('')
    : [commonOf({ drawing }), FACE_UNTIL_COLUMNS, COLUMNS_AT, PLAIN_BODY].join('');
}
