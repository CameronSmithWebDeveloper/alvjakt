// Hides virtual things behind real ones, using the phone's own depth measurements.
// Uses WebXR depth sensing in "cpu-optimized" mode: a small grid of distances per frame.
import * as THREE from 'three';

const FAR = 1000; // stands in for "no reading", so unknown areas never hide anything
const emptyTexture = () => {
  const t = new THREE.DataTexture(new Float32Array([FAR]), 1, 1, THREE.RedFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
};

const uniforms = {
  uOccDepth: { value: emptyTexture() },
  uOccMat: { value: new THREE.Matrix4() }, // screen position -> position in the depth grid
  uOccView: { value: new THREE.Vector2(1, 1) },
  uOccOn: { value: 0 },
  uOccSlack: { value: 1 }, // how much closer a reading must be before it hides anything
};

export const depth = { ready: false, w: 1, h: 1, data: null };

const GLSL = `
uniform highp sampler2D uOccDepth;
uniform mat4 uOccMat;
uniform vec2 uOccView;
uniform float uOccOn;
uniform float uOccBias;
uniform float uOccSlack;
// 1 = nothing in the way, 0 = behind something real. Averages 4x4 readings for a soft edge.
float occVisible() {
  if (uOccOn <= 0.0) return 1.0;
  vec2 s = gl_FragCoord.xy / uOccView;
  vec2 uv = (uOccMat * vec4(s.x, 1.0 - s.y, 0.0, 1.0)).xy;
  float z = 1.0 / gl_FragCoord.w;
  float near = z - (uOccBias + 0.03 * z) * uOccSlack;
  ivec2 size = textureSize(uOccDepth, 0);
  vec2 p = uv * vec2(size) - 0.5;
  vec2 base = floor(p);
  float sum = 0.0;
  float total = 0.0;
  for (int y = -1; y <= 2; y++) {
    for (int x = -1; x <= 2; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 w2 = max(vec2(0.0), 1.6 - abs(base + o - p));
      float w = w2.x * w2.y;
      float d = texelFetch(uOccDepth, clamp(ivec2(base + o), ivec2(0), size - 1), 0).r;
      if (d > 900.0) continue; // gap in the readings: go by its neighbours
      sum += w * smoothstep(near - 0.08, near, d);
      total += w;
    }
  }
  return total > 0.0 ? mix(1.0, sum / total, uOccOn) : 1.0;
}
`;

// Call from onBeforeCompile. Solid materials dissolve at the edge, see-through ones fade.
export function addOcclusion(shader, { bias = 0.1, solid = false, on } = {}) {
  Object.assign(shader.uniforms, uniforms, { uOccBias: { value: bias } }, on && { uOccOn: on });
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${GLSL}`)
    .replace('#include <fog_fragment>', `#include <fog_fragment>
      float occ = occVisible();
      ${solid
    ? 'if (occ < 0.02 || occ < fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;'
    : 'gl_FragColor.a *= occ;'}`);
}

export function occlude(material, bias) {
  material.onBeforeCompile = (s) => addOcclusion(s, { bias });
  material.customProgramCacheKey = () => 'occ-fade';
  return material;
}

// Hiding only switches on or off once the readings have agreed for a while, so bad ones cannot cause flicker
const gate = { on: false, t: 0 };
const GATE_TIME = 0.35;
const history = []; // the last two raw grids
export const hiding = () => uniforms.uOccOn.value; // 0..1, for tests
export const setSlack = (v) => { uniforms.uOccSlack.value = v; };

export function resetDepth() {
  depth.ready = false;
  Object.assign(gate, { on: false, t: 0 });
  history.length = 0;
  uniforms.uOccOn.value = 0;
}

// blocked: share of the elf's body points (0..1) that seem to be behind something real
export const setOcclusion = (allowed, dt, blocked) => runGate(gate, uniforms.uOccOn, allowed, dt, blocked);
// A separate switch for one creature, so one being hidden never affects the others
export function makeGate() {
  const g = { on: false, t: 0 };
  const u = { value: 0 };
  return { uniform: u, update: (allowed, dt, blocked) => runGate(g, u, allowed, dt, blocked), reset() { g.on = false; g.t = u.value = 0; } };
}
function runGate(gate, u, allowed, dt, blocked) {
  const want = gate.on ? blocked > 0 : blocked >= 0.2;
  gate.t = want === gate.on ? 0 : gate.t + dt;
  if (gate.t > GATE_TIME) Object.assign(gate, { on: want, t: 0 });
  const on = allowed && gate.on;
  u.value += THREE.MathUtils.clamp((on && depth.ready ? 1 : 0) - u.value, -dt * 3, dt * 3);
}

export function updateDepth(frame, view, viewW, viewH) {
  let info = null;
  try { info = view && frame.getDepthInformation?.(view); } catch { /* depth not enabled in this session */ }
  if (!info) return; // keep the last reading through short gaps
  const { width: w, height: h, rawValueToMeters: k } = info;
  const floats = info.data.byteLength >= w * h * 4;
  const raw = floats ? new Float32Array(info.data) : new Uint16Array(info.data);
  if (!depth.data || depth.w !== w || depth.h !== h) {
    uniforms.uOccDepth.value.dispose();
    depth.data = new Float32Array(w * h);
    uniforms.uOccDepth.value = new THREE.DataTexture(depth.data, w, h, THREE.RedFormat, THREE.FloatType);
    Object.assign(depth, { w, h });
    history.length = 0;
  }
  let good = 0;
  const now = new Float32Array(w * h);
  const [a, b] = history;
  for (let i = 0; i < w * h; i++) {
    const v = raw[i];
    const c = (now[i] = v > 0 ? v * k : FAR);
    // Middle value of three frames: one-frame glitches never reach the screen
    depth.data[i] = b ? Math.max(Math.min(a[i], b[i]), Math.min(Math.max(a[i], b[i]), c)) : c;
    if (v > 0) good++;
  }
  history.push(now);
  if (history.length > 2) history.shift();
  uniforms.uOccDepth.value.needsUpdate = true;
  uniforms.uOccMat.value.fromArray(info.normDepthBufferFromNormView.matrix);
  uniforms.uOccView.value.set(viewW, viewH);
  if (good > w * h * 0.05) depth.ready = true;
}

const v4 = new THREE.Vector4();
// Metres at a screen position (0..1, from the top left), or 0 when unknown
export function depthAt(x, y) {
  if (!depth.ready) return 0;
  v4.set(x, y, 0, 1).applyMatrix4(uniforms.uOccMat.value);
  const c = THREE.MathUtils.clamp(Math.floor(v4.x * depth.w), 0, depth.w - 1);
  const r = THREE.MathUtils.clamp(Math.floor(v4.y * depth.h), 0, depth.h - 1);
  const d = depth.data[r * depth.w + c];
  return d < 900 ? d : 0;
}
// Is a point (in camera space) behind something real? null when off screen or unknown.
export function isBehind(p, projection) {
  if (!depth.ready || p.z >= -0.05) return null;
  v4.set(p.x, p.y, p.z, 1).applyMatrix4(projection);
  const x = (v4.x / v4.w) * 0.5 + 0.5;
  const y = 0.5 - (v4.y / v4.w) * 0.5;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  v4.set(x, y, 0, 1).applyMatrix4(uniforms.uOccMat.value);
  const c = THREE.MathUtils.clamp(Math.floor(v4.x * depth.w), 0, depth.w - 1);
  const r = THREE.MathUtils.clamp(Math.floor(v4.y * depth.h), 0, depth.h - 1);
  const z = -p.z;
  return depth.data[r * depth.w + c] < z - (0.14 + 0.03 * z) * uniforms.uOccSlack.value;
}
