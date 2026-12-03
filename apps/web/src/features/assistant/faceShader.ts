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
  vec4 column = columnAt(x, t);
  for (int k = 0; k < SEAMS; k++) {
    if (u_seams[k].w <= 0.0) break;
    float weight = columnSeamWeight(u_seams[k], x);
    if (weight > 0.0) column = mix(column, columnAt(x - seamShift(u_seams[k]), t), weight);
  }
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
const float STROKE_STEP = ${STROKE_STEP.toFixed(1)};

float strokeOf(float stored) {
  return floor(stored / STROKE_STEP + 0.5);
}

float inwardOf(float stored) {
  return stored - strokeOf(stored) * STROKE_STEP;
}

float nearestInward;
float nearestOvershoot;
float nearestStretch;
float nearestStroke;
float pixelInward;
float pixelOvershoot;
float pixelStretch;

float pathPixels;
float branchSlack;

float alongFrom(float coordinate, vec4 branch) {
  float along = abs(coordinate - branch.x);
  if (branch.y > 0.0) {
    along = min(along, min(abs(coordinate - branch.x - branch.y), abs(coordinate - branch.x + branch.y)));
  }
  return along * pathPixels;
}

bool onBranch(float coordinate, float gap, bool plain, float stroke, vec4 branch) {
  if (branch.x < -1.0) return false;
  if (abs(coordinate - branch.x) < 0.5 / float(LAST_POINT)) return true;
  if (!plain || branch.w < 0.0 || stroke != branch.z) return false;
  return alongFrom(coordinate, branch) <= gap + branch.w + branchSlack;
}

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

bool chunkOnBranch(vec4 chunk, int c, vec4 branch, float bound) {
  if (chunk.w < 0.0 || chunk.w != branch.z || branch.w < 0.0) return false;
  float from = alongFrom(float(c * CHUNK) / float(LAST_POINT), branch);
  float to = alongFrom(float(c * CHUNK + CHUNK) / float(LAST_POINT), branch);
  return max(from, to) <= max(bound, 0.0) + branch.w + branchSlack;
}

vec4 nearestOnPath(vec2 p, vec4 firstBranch, vec4 secondBranch, float within) {
  bool excluding = firstBranch.x > -1.0;
  float likeliest = 1e9;
  int first = 0;
  for (int c = 0; c < CHUNKS; c++) {
    float bound = chunkBound(p, u_chunks[c]);
    if (excluding && (chunkOnBranch(u_chunks[c], c, firstBranch, bound) || chunkOnBranch(u_chunks[c], c, secondBranch, bound))) continue;
    if (bound < likeliest) {
      likeliest = bound;
      first = c;
    }
  }
  vec4 nearest = vec4(1e9, 0.0, 0.0, 0.0);
  nearestInward = 0.0;
  nearestOvershoot = 0.0;
  nearestStretch = 1.0;
  if (likeliest > within) return nearest;
  float spacing = u_span / (DENSITY * float(LAST_POINT));
  float longSquared = LONG_SEGMENT_SHARE * spacing * LONG_SEGMENT_SHARE * spacing;
  for (int pass = 0; pass < 2; pass++) {
    for (int c = 0; c < CHUNKS; c++) {
      bool visit = pass == 0
        ? c == first
        : c != first && chunkBound(p, u_chunks[c]) <= min(nearest.x, within)
          && !(excluding && (chunkOnBranch(u_chunks[c], c, firstBranch, chunkBound(p, u_chunks[c]))
            || chunkOnBranch(u_chunks[c], c, secondBranch, chunkBound(p, u_chunks[c]))));
      if (!visit) continue;
      for (int j = 0; j < CHUNK; j++) {
        int i = c * CHUNK + j;
        if (i >= LAST_POINT) break;
        float middleOfSegment = (float(i) + 0.5) / float(LAST_POINT);
        vec4 a = u_path[c * CHUNK + j];
        vec4 b = u_path[c * CHUNK + j + 1];
        vec2 ab = b.xy - a.xy;
        vec2 ap = p - a.xy;
        float lengthSquared = dot(ab, ab);
        float h = lengthSquared > 0.0 ? clamp(dot(ap, ab) / lengthSquared, 0.0, 1.0) : 0.0;
        float gap = length(ap - ab * h);
        if (excluding) {
          bool plain = a.z >= 1.0 && lengthSquared <= longSquared;
          float stroke = strokeOf(a.w);
          if (onBranch(middleOfSegment, gap, plain, stroke, firstBranch)
            || onBranch(middleOfSegment, gap, plain, stroke, secondBranch)) continue;
        }
        float penalized = gap + (1.0 - a.z) * u_cutoff;
        if (penalized < nearest.x) {
          float across = ab.x * ap.y - ab.y * ap.x < 0.0 ? -gap : gap;
          nearestOvershoot = 0.0;
          if (h <= 0.0 || h >= 1.0) {
            vec4 previous = i > 0 ? u_path[c * CHUNK + j - 1] : vec4(a.xy, 0.0, 0.0);
            vec4 next = i + 2 <= LAST_POINT ? u_path[c * CHUNK + j + 2] : vec4(b.xy, 0.0, 0.0);
            bool startsHere = h <= 0.0 && previous.z <= 0.0;
            bool endsHere = h >= 1.0 && b.z <= 0.0;
            if (startsHere || endsHere) {
              vec2 end = endsHere ? b.xy : a.xy;
              across = dot(p - end, leftOf(ab));
              nearestOvershoot = dot(p - end, ab / max(length(ab), 1e-6));
            } else {
              across = sideAtJoint(previous, a, b, next, p, h) < 0.0 ? -gap : gap;
            }
          }
          nearest = vec4(penalized, (float(i) + h) / float(LAST_POINT), across, a.z);
          nearestInward = mix(inwardOf(a.w), inwardOf(b.w), h);
          nearestStroke = strokeOf(a.w);
          nearestStretch = min(1.0, LONG_SEGMENT_SHARE * spacing / max(sqrt(lengthSquared), 1e-6));
        }
      }
    }
  }
  return nearest;
}

float softClip(float v) {
  float e = exp(2.0 * clamp(v, -8.0, 8.0));
  return (e - 1.0) / (e + 1.0);
}

float liftOf(float value, float reach) {
  float lift = value * reach;
  if (pixelInward == 0.0 || lift * pixelInward <= 0.0) return lift;
  float limit = 1.0 / abs(pixelInward);
  float knee = limit * INWARD_KNEE;
  float size = abs(lift);
  if (size <= knee) return lift;
  return sign(lift) * (knee + (limit - knee) * softClip((size - knee) / (limit - knee)));
}

vec2 lineOf(vec4 mask, vec4 here, vec4 ahead, vec4 behind, vec4 n0, vec4 n1, vec4 n3, vec4 n4, float py, float middle, float width) {
  float y = liftOf(dot(here, mask), middle);
  float slope = (liftOf(dot(ahead, mask), middle) - liftOf(dot(behind, mask), middle)) * 0.5;
  float d = length(vec2(pixelOvershoot, (py - y) * inversesqrt(1.0 + min(slope * slope, 9.0))));
  float near = length(vec2(pixelOvershoot, py - y));
  near = min(near, length(vec2(float(-2) * 4.5 * u_lineUnit - pixelOvershoot, py - liftOf(dot(n0, mask), middle))));
  near = min(near, length(vec2(float(-1) * 4.5 * u_lineUnit - pixelOvershoot, py - liftOf(dot(n1, mask), middle))));
  near = min(near, length(vec2(float(1) * 4.5 * u_lineUnit - pixelOvershoot, py - liftOf(dot(n3, mask), middle))));
  near = min(near, length(vec2(float(2) * 4.5 * u_lineUnit - pixelOvershoot, py - liftOf(dot(n4, mask), middle))));
  float core = 1.0 - smoothstep(width * 0.5, width * 1.6, d);
  float glow = (exp(-near / (7.0 * u_lineUnit)) * 0.4 + exp(-near / (22.0 * u_lineUnit)) * 0.1) * u_halo;
  return vec2(core, glow);
}

float echoDistance(float along, float echo, float py, float middle) {
  float near = length(vec2(pixelOvershoot, py - echo * middle));
  for (int k = -2; k <= 2; k++) {
    float dx = float(k) * 3.0 * u_lineUnit;
    near = min(near, length(vec2(dx - pixelOvershoot, py - columnsAt(along + dx * DENSITY * pixelStretch).w * middle)));
  }
  return near;
}

vec2 litAt(vec4 nearest, float inward, float overshoot, float stretch) {
  float t = u_time;
  float width = 1.15 * u_lineUnit;
  float active = u_lookA.y + u_lookA.z + u_lookB.x;
  float x = nearest.y;
  float across = nearest.z;
  float alongPath = u_margin + x * u_span;
  float reach = u_amplitude;
  float ink = nearest.w * u_presence;
  pixelInward = inward;
  pixelOvershoot = overshoot;
  pixelStretch = stretch;
${DRAWING_LOOKUPS}

  vec2 main1 = lineOf(vec4(1.0, 0.0, 0.0, 0.0), here, ahead, behind, n0, n1, n3, n4, across, reach, width);
  vec2 side1 = lineOf(vec4(0.0, 1.0, 0.0, 0.0), here, ahead, behind, n0, n1, n3, n4, across, reach, width * 0.8);
  vec2 side2 = lineOf(vec4(0.0, 0.0, 1.0, 0.0), here, ahead, behind, n0, n1, n3, n4, across, reach, width * 0.7);

  float ed = echoDistance(alongPath, here.w, across, reach);
  float echo = u_lookB.x * ((1.0 - smoothstep(width, width * 3.0, ed)) * 0.3 + exp(-ed / (12.0 * u_lineUnit)) * 0.1 * u_halo) * ink;

  float scan = u_lookA.z * seamedScanLight(x, t);
  float flicker = 1.0 - u_lookA.z * 0.3 * step(0.86, hash(floor(t * 17.0))) * u_glitches;
  float breathe = 1.0 - u_lookB.y * 0.35 * (0.5 - 0.5 * sin(t * 3.4));
  float dim = 1.0 - 0.72 * u_lookB.z;
  float glowShare = 1.0 - 0.65 * u_lookB.z;

  float mainLine = (main1.x + main1.y * glowShare) * (1.0 - 0.25 * u_lookA.z + 0.6 * scan);
  float sideLines = active * ((side1.x * 0.38 + side1.y * 0.25) + (side2.x * 0.24 + side2.y * 0.15));
  return vec2((mainLine + sideLines) * dim * flicker * breathe * ink, echo);
}

float closedLoopShiftAt(float x) {
  for (int k = 0; k < SEAMS; k++) {
    vec4 seam = u_seams[k];
    if (seam.w <= 0.0) break;
    if (seam.z <= seam.y && x >= seam.x && x <= seam.y) return seamShift(seam);
  }
  return 0.0;
}

vec4 branchOf(vec4 nearest, float stretch, float stroke) {
  bool plain = stretch >= 1.0 && nearest.w >= 1.0;
  return vec4(nearest.y, closedLoopShiftAt(nearest.y), stroke, plain ? nearest.x : -1.0);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  float py = (uv.y - 0.5) * u_size.y;
  float baseline = (1.0 - smoothstep(0.0, u_lineUnit, abs(py))) * 0.08 * (1.0 - u_lookB.z * 0.5) * (1.0 - u_fold);
  vec3 color = mix(u_line, u_wait, u_lookB.y);
  vec4 nowhere = vec4(-9.0, 0.0, 1.0, -1.0);
  pathPixels = u_span / DENSITY;
  branchSlack = SAME_BRANCH_PX * u_lineUnit;

  vec4 first = nearestOnPath(gl_FragCoord.xy, nowhere, nowhere, u_cutoff);
  if (first.x > u_cutoff) {
    float alone = clamp(baseline, 0.0, 1.0);
    gl_FragColor = vec4(color * alone, alone);
    return;
  }
  vec4 firstBranch = branchOf(first, nearestStretch, nearestStroke);
  vec2 lit = litAt(first, nearestInward, nearestOvershoot, nearestStretch);

  float within = min(u_cutoff, min(first.x, VISIBLE_GLOW_PX * u_lineUnit) + 2.0 * u_amplitude + SAME_BRANCH_PX * u_lineUnit);
  vec4 second = nearestOnPath(gl_FragCoord.xy, firstBranch, nowhere, within);
  if (second.x <= within) {
    vec4 secondBranch = branchOf(second, nearestStretch, nearestStroke);
    lit = max(lit, litAt(second, nearestInward, nearestOvershoot, nearestStretch));
    vec4 third = nearestOnPath(gl_FragCoord.xy, firstBranch, secondBranch, within);
    if (third.x <= within) lit = max(lit, litAt(third, nearestInward, nearestOvershoot, nearestStretch));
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
