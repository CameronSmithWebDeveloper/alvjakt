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
};

export const depth = { ready: false, w: 1, h: 1, data: null };

const GLSL = `
uniform highp sampler2D uOccDepth;
uniform mat4 uOccMat;
uniform vec2 uOccView;
uniform float uOccOn;
uniform float uOccBias;
// 1 = nothing in the way, 0 = behind something real. Averages 4x4 readings for a soft edge.
float occVisible() {
  if (uOccOn <= 0.0) return 1.0;
  vec2 s = gl_FragCoord.xy / uOccView;
  vec2 uv = (uOccMat * vec4(s.x, 1.0 - s.y, 0.0, 1.0)).xy;
  float z = 1.0 / gl_FragCoord.w;
  float near = z - uOccBias - 0.03 * z;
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
export function addOcclusion(shader, { bias = 0.1, solid = false } = {}) {
  Object.assign(shader.uniforms, uniforms, { uOccBias: { value: bias } });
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

export function resetDepth() {
  depth.ready = false;
  uniforms.uOccOn.value = 0;
}

// Fades hiding in or out so nothing pops
export function setOcclusion(on, dt) {
  const u = uniforms.uOccOn;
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
  }
  let good = 0;
  for (let i = 0; i < w * h; i++) {
    const v = raw[i];
    depth.data[i] = v > 0 ? v * k : FAR;
    if (v > 0) good++;
  }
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
  return depth.data[r * depth.w + c] < z - 0.14 - 0.03 * z;
}
