export const FACE_VERTEX_SHADER = `
attribute vec2 a_corner;
void main() {
  gl_Position = vec4(a_corner, 0.0, 1.0);
}
`;

export const FACE_FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_size;
uniform float u_time;
uniform float u_dpr;
uniform vec3 u_lookA;
uniform vec3 u_lookB;
uniform float u_input;
uniform float u_output;
uniform float u_echo;
uniform float u_glitches;
uniform vec3 u_line;
uniform vec3 u_ghost;
uniform vec3 u_wait;
uniform float u_halo;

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

float listenWave(float x, float t) {
  float reach = 0.05 + 0.62 * u_input;
  float w = 0.55 * sin(x * 11.0 + t * 3.2)
    + 0.3 * sin(x * 23.0 - t * 4.6 + 1.3)
    + 0.15 * sin(x * 43.0 + t * 7.4);
  return envelope(x) * reach * w;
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
  float shaped = softClip(w * drive) / softClip(drive);
  float jitter = (noise(vec2(x * 55.0 + phase * 5.0, t * 16.0)) - 0.5) * 0.22 * level * u_glitches;
  return envelope(x) * (0.06 + 0.66 * level) * (shaped + jitter);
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

float echoDistance(float x, float py, float middle) {
  float pixel = 1.0 / u_size.x;
  float near = abs(py - echoCurve(x, u_time) * middle);
  for (int k = -2; k <= 2; k++) {
    float dx = float(k) * 3.0 * u_dpr;
    near = min(near, length(vec2(dx, py - echoCurve(x + dx * pixel, u_time) * middle)));
  }
  return near;
}

vec2 lineOf(float x, float py, float t, float phase, float share, float middle, float width) {
  float pixel = 1.0 / u_size.x;
  float y = strand(x, t, phase, share);
  float slope = (strand(x + pixel, t, phase, share) - strand(x - pixel, t, phase, share)) * middle * 0.5;
  float d = abs(py - y * middle) * inversesqrt(1.0 + min(slope * slope, 9.0));
  float near = abs(py - y * middle);
  for (int k = -2; k <= 2; k++) {
    float dx = float(k) * 4.5 * u_dpr;
    float sy = strand(x + dx * pixel, t, phase, share) * middle;
    near = min(near, length(vec2(dx, py - sy)));
  }
  float core = 1.0 - smoothstep(width * 0.5, width * 1.6, d);
  float glow = (exp(-near / (7.0 * u_dpr)) * 0.4 + exp(-near / (22.0 * u_dpr)) * 0.1) * u_halo;
  return vec2(core, glow);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  float middle = u_size.y * 0.5;
  float py = (uv.y - 0.5) * u_size.y;
  float t = u_time;
  float width = 1.15 * u_dpr;
  float active = u_lookA.y + u_lookA.z + u_lookB.x;

  vec2 main1 = lineOf(uv.x, py, t, 0.0, 1.0, middle, width);
  vec2 side1 = lineOf(uv.x, py, t, 2.1, 0.62, middle, width * 0.8);
  vec2 side2 = lineOf(uv.x, py, t, 4.4, -0.38, middle, width * 0.7);

  float ed = echoDistance(uv.x, py, middle);
  float echo = u_lookB.x * ((1.0 - smoothstep(width, width * 3.0, ed)) * 0.3 + exp(-ed / (12.0 * u_dpr)) * 0.1 * u_halo);

  float scan = u_lookA.z * scanLight(uv.x, t);
  float flicker = 1.0 - u_lookA.z * 0.3 * step(0.86, hash(floor(t * 17.0))) * u_glitches;
  float breathe = 1.0 - u_lookB.y * 0.35 * (0.5 - 0.5 * sin(t * 3.4));
  float dim = 1.0 - 0.72 * u_lookB.z;
  float glowShare = 1.0 - 0.65 * u_lookB.z;

  float mainLine = (main1.x + main1.y * glowShare) * (1.0 - 0.25 * u_lookA.z + 0.6 * scan);
  float sideLines = active * ((side1.x * 0.38 + side1.y * 0.25) + (side2.x * 0.24 + side2.y * 0.15));
  float strength = (mainLine + sideLines) * dim * flicker * breathe;

  float baseline = (1.0 - smoothstep(0.0, u_dpr, abs(py))) * 0.08 * (1.0 - u_lookB.z * 0.5);

  vec3 color = mix(u_line, u_wait, u_lookB.y);
  float alpha = clamp(strength + baseline, 0.0, 1.0);
  float echoAlpha = clamp(echo, 0.0, 1.0) * (1.0 - alpha);
  gl_FragColor = vec4(color * alpha + u_ghost * echoAlpha, alpha + echoAlpha);
}
`;
