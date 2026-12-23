// The dead and the dog: procedural, animated models. No external assets.
// Each limb is one merged mesh with painted vertices, so a dozen zombies stay cheap on a phone.
import * as THREE from 'three';
import { addOcclusion, makeGate } from './occlusion.js?v=6';

const { lerp } = THREE.MathUtils;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

// ---- Building blocks ----
const ball = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
const pill = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 9);
const cone = (r, h, n = 6) => new THREE.ConeGeometry(r, h, n);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const drum = (a, b, h, n = 10) => new THREE.CylinderGeometry(a, b, h, n);

// parts: [geometry, colour, [x,y,z], [rx,ry,rz], [sx,sy,sz], glow]
function bake(parts, grime = 0.3) {
  const pos = [];
  const nor = [];
  const col = [];
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  for (const [geo, color, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], glow = 0] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    m.compose(new THREE.Vector3(...p), q.setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s));
    g.applyMatrix4(m);
    const c = new THREE.Color(color);
    const a = g.attributes.position.array;
    for (let i = 0; i < a.length; i += 3) {
      // Same shade wherever two triangles meet, so it reads as dirt and not as facets
      const n = Math.sin(Math.round(a[i] * 60) * 12.9 + Math.round(a[i + 1] * 60) * 78.2 + Math.round(a[i + 2] * 60) * 37.7) * 43758.5;
      const k = glow || 1 - grime * (n - Math.floor(n));
      col.push(c.r * k, c.g * k, c.b * k);
    }
    for (const v of a) pos.push(v);
    for (const v of g.attributes.normal.array) nor.push(v);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

// Cloth tube with a torn lower edge
function ragged(r0, r1, h, n, tear) {
  const g = new THREE.CylinderGeometry(r0, r1, h, n, 2, true);
  const p = g.attributes.position;
  for (let i = 0; i <= n; i++) p.setY(2 * (n + 1) + i, -h / 2 + ((i % n) * 7 % 5) / 5 * tear);
  g.computeVertexNormals();
  return g;
}

class Creature {
  constructor(tint) {
    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    this.ground = { value: -1e3 };  // nothing is drawn below this height, so bodies can rise out of the floor
    this.gone = { value: 0 };       // 0 solid, 1 invisible
    this.gate = makeGate();
    this.time = Math.random() * 10;
    this.phase = Math.random() * 6;
    this.stride = 0;
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, color: tint, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (s) => {
      s.uniforms.uGround = this.ground;
      s.uniforms.uGone = this.gone;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWorldY;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorldY = (modelMatrix * vec4(position, 1.0)).y;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWorldY;\nuniform float uGround;\nuniform float uGone;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (vWorldY < uGround) discard;
          if (uGone > 0.0 && fract(52.98 * fract(dot(floor(gl_FragCoord.xy), vec2(0.0671, 0.00584)))) < uGone) discard;
          totalEmissiveRadiance += max(vColor - 1.0, 0.0);
          totalEmissiveRadiance += diffuseColor.rgb * 0.35 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.5);`);
      addOcclusion(s, { bias: 0.16, solid: true, on: this.gate.uniform });
    };
    this.material.customProgramCacheKey = () => 'creature';
  }

  bone(parent, x, y, z, geo) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    if (geo) {
      const m = new THREE.Mesh(geo, this.material);
      m.castShadow = true;
      m.frustumCulled = false;
      g.add(m);
    }
    return g;
  }
}

// ---- The dead ----
let Z;
function zombieParts() {
  if (Z) return Z;
  const skin = 0x8fa08c;
  const rot = 0x55604f;
  const cloth = 0x5a4a3c;
  const wool = 0x3b3f42;
  const bone = 0xd8cfb4;
  const iron = 0x6d7074;
  const ribs = [];
  for (let i = 0; i < 4; i++) ribs.push([new THREE.TorusGeometry(0.1 - i * 0.006, 0.0105, 5, 12, 2.3), bone, [0.045, 0.4 - i * 0.052, 0.035], [Math.PI / 2 - 0.12, 0, -0.55], [1, 1.02, 1]]);
  const teeth = (y, n) => Array.from({ length: n }, (_, i) => [cone(0.008, 0.024, 4), bone, [(i - (n - 1) / 2) * 0.017, y, 0.092 - Math.abs(i - (n - 1) / 2) * 0.006], [y > -0.04 ? Math.PI : 0, 0, 0]]);
  Z = {
    torso: bake([
      [pill(0.135, 0.24), cloth, [0, 0.29, 0], [0, 0, 0], [1.22, 1, 0.74]],
      [pill(0.05, 0.29), cloth, [0, 0.46, -0.005], [0, 0, Math.PI / 2], [1, 1, 1]],
      [ball(0.112), rot, [0.05, 0.33, 0.028], [0, 0, 0], [0.95, 1.05, 0.72]],
      ...ribs,
      [ragged(0.16, 0.235, 0.44, 22, 0.17), cloth, [0, -0.06, 0], [0, 0, 0], [1, 1, 0.78]],
      [new THREE.TorusGeometry(0.155, 0.017, 6, 20), 0x2a1c14, [0, 0.1, 0], [Math.PI / 2, 0, 0], [1, 0.76, 1]],
      [ragged(0.12, 0.235, 0.2, 18, 0.1), wool, [0, 0.45, -0.01], [0, 0, 0.12], [1, 1, 0.75]],
      [pill(0.045, 0.06), skin, [0, 0.55, 0.012], [0.25, 0, 0]],
    ]),
    head: bake([
      [ball(0.102, 18, 14), skin, [0, 0.055, -0.008], [0, 0, 0], [0.9, 1.12, 1]],
      [ball(0.05), skin, [-0.045, 0.005, 0.045], [0, 0, 0], [0.7, 0.8, 0.8]],
      [ball(0.05), skin, [0.045, 0.005, 0.045], [0, 0, 0], [0.7, 0.8, 0.8]],
      [ball(0.03), 0x1a1c18, [-0.037, 0.05, 0.076], [0, 0, 0], [1, 0.85, 0.6]],
      [ball(0.03), 0x1a1c18, [0.037, 0.05, 0.076], [0, 0, 0], [1, 0.85, 0.6]],
      [ball(0.0125, 8, 6), 0xf4c25a, [-0.037, 0.05, 0.091], [0, 0, 0], [1, 1, 0.7], 4],
      [ball(0.0125, 8, 6), 0xf4c25a, [0.037, 0.05, 0.091], [0, 0, 0], [1, 1, 0.7], 4],
      [cone(0.014, 0.03, 4), 0x23251f, [0, 0.012, 0.09]],
      [pill(0.016, 0.075), rot, [0, 0.084, 0.082], [0, 0, Math.PI / 2], [1, 1, 0.7]],
      ...teeth(-0.03, 6),
      // Lank hair, thicker on one side
      ...Array.from({ length: 11 }, (_, i) => {
        const a = 0.95 + i * 0.44;
        return [cone(0.021, 0.2 + ((i * 5) % 4) * 0.045, 5), 0x37332c, [Math.sin(a) * 0.086, 0.02 - ((i * 5) % 4) * 0.018, Math.cos(a) * 0.088 - 0.008], [Math.PI, 0, Math.sin(a) * 0.1]];
      }),
      [new THREE.SphereGeometry(0.106, 16, 8, 0, 7, 0, 1.25), 0x37332c, [0, 0.062, -0.016], [-0.3, 0, 0], [0.92, 1.1, 1]],
    ]),
    helmet: bake([
      [new THREE.SphereGeometry(0.116, 16, 8, 0, 7, 0, 1.5), iron, [0, 0.082, -0.008], [-0.06, 0, 0], [0.95, 1.12, 1.02]],
      [new THREE.TorusGeometry(0.113, 0.011, 6, 22), 0x8a6a34, [0, 0.09, -0.008], [Math.PI / 2 - 0.06, 0, 0], [0.96, 1.03, 1]],
      [box(0.022, 0.085, 0.012), 0x8a6a34, [0, 0.055, 0.112], [-0.06, 0, 0]],
    ]),
    jaw: bake([
      [ball(0.062), skin, [0, -0.018, 0.036], [0, 0, 0], [0.86, 0.5, 0.92]],
      ...teeth(-0.002, 5).map((t) => { t[2] = [t[2][0], 0.008, t[2][2] - 0.008]; t[3] = [0, 0, 0]; return t; }),
    ]),
    arm: bake([[pill(0.043, 0.2), cloth, [0, -0.13, 0]], [ragged(0.05, 0.068, 0.16, 12, 0.08), cloth, [0, -0.2, 0]]]),
    hand: bake([
      [pill(0.03, 0.2), skin, [0, -0.13, 0]],
      [new THREE.TorusGeometry(0.031, 0.009, 5, 12), bone, [0, -0.09, 0], [Math.PI / 2, 0, 0]],
      [box(0.032, 0.08, 0.07), skin, [0, -0.285, 0.004]],
      ...[-1.5, -0.5, 0.5, 1.5].flatMap((f) => [
        [pill(0.0095, 0.05), skin, [0, -0.35, f * 0.019], [f * -0.1, 0, 0]],
        [cone(0.0085, 0.045, 5), 0x2b2a24, [0, -0.402, f * 0.0225], [Math.PI, 0, 0]],
      ]),
      [pill(0.0105, 0.04), skin, [0, -0.29, 0.052], [-0.8, 0, 0]],
    ]),
    thigh: bake([[pill(0.066, 0.3), wool, [0, -0.2, 0]]]),
    shin: bake([
      [pill(0.044, 0.28), rot, [0, -0.19, 0]],
      ...[0, 1, 2, 3, 4].map((i) => [new THREE.TorusGeometry(0.046, 0.011, 5, 12), 0x7a6a50, [0, -0.1 - i * 0.055, 0], [Math.PI / 2 + (i % 2 ? 0.25 : -0.25), 0, 0]]),
      [pill(0.044, 0.12), 0x2a1c14, [0, -0.385, 0.05], [Math.PI / 2, 0, 0], [1, 1, 0.8]],
    ]),
  };
  return Z;
}

export class ZombieModel extends Creature {
  constructor(i = 0) {
    super([0xffffff, 0xd6e4ee, 0xf0dfc2, 0xd9e6c8][i % 4]);
    const g = zombieParts();
    this.body = this.bone(this.root, 0, 0.85, 0);
    this.legs = [-1, 1].map((s) => {
      const hip = this.bone(this.body, s * 0.085, 0, 0, g.thigh);
      return { hip, knee: this.bone(hip, 0, -0.42, 0, g.shin) };
    });
    this.torso = this.bone(this.body, 0, 0, 0, g.torso);
    this.arms = [-1, 1].map((s) => {
      const shoulder = this.bone(this.torso, s * 0.2, 0.46, 0, g.arm);
      return { s, shoulder, elbow: this.bone(shoulder, 0, -0.29, 0, g.hand) };
    });
    this.head = this.bone(this.torso, 0, 0.64, 0.035, g.head);
    this.jaw = this.bone(this.head, 0, -0.038, 0.012, g.jaw);
    if (i % 3 === 1) this.bone(this.head, 0, 0, 0, g.helmet);
    this.root.scale.setScalar(0.96 + ((i * 37) % 10) / 100);
    this.reach = 0;
    this.gape = 0;
  }

  // reach 0..1 lifts the arms at you; flail 0..1 thrashes on the ground
  update(dt, speed, reach = 0, flail = 0) {
    this.time += dt;
    const t = this.time;
    this.stride += (Math.min(speed / 0.45, 1.2) - this.stride) * ease(6, dt);
    this.reach += (reach - this.reach) * ease(3, dt);
    this.phase += dt * (1 + speed * 7) * Math.min(1, this.stride * 4);
    const w = this.stride;
    const p = this.phase;
    this.legs.forEach(({ hip, knee }, i) => {
      const q = p + i * Math.PI;
      const drag = i ? 0.55 : 1; // one bad leg
      hip.rotation.x = -Math.sin(q) * 0.42 * w * drag - 0.06 - flail * (0.35 + Math.sin(t * 9 + i * 2.6) * 0.35);
      knee.rotation.x = 0.1 + Math.max(0, Math.cos(q)) * 0.75 * w * drag + flail * (0.7 + Math.cos(t * 9 + i * 2.6) * 0.5);
    });
    this.body.position.y = 0.835 + Math.abs(Math.cos(p)) * 0.02 * w;
    this.body.rotation.z = Math.sin(p) * 0.07 * w;
    this.torso.rotation.x = lerp(0.24 + 0.08 * w, 0.02, flail) + Math.sin(t * 1.1) * 0.03;
    this.torso.rotation.y = Math.sin(p) * 0.16 * w + flail * Math.sin(t * 11) * 0.12;
    this.arms.forEach(({ s, shoulder, elbow }, i) => {
      const sway = Math.sin(t * 1.7 + i * 2) * 0.09;
      const up = -0.35 - this.reach * (i ? 1.25 : 0.95) + sway + Math.sin(p + i * 3) * 0.1 * w;
      shoulder.rotation.x = lerp(up, -1.7 + Math.sin(t * 10 + i * 2) * 0.6, flail);
      shoulder.rotation.z = s * (0.12 - this.reach * 0.16 + flail * 0.5);
      elbow.rotation.x = lerp(-0.45 + this.reach * 0.25 + sway, -0.9 + Math.cos(t * 12 + i) * 0.5, flail);
    });
    this.head.rotation.x = -0.22 - 0.08 * w;
    this.head.rotation.z = 0.2 + Math.sin(t * 0.9) * 0.1;
    this.head.rotation.y = Math.sin(t * 0.7) * 0.12 + flail * Math.sin(t * 13) * 0.4;
    this.gape = Math.max(0, this.gape - dt);
    this.jaw.rotation.x = 0.12 + this.reach * 0.15 + Math.min(1, this.gape * 3) * 0.45 + flail * 0.3;
  }
}

// ---- The dog: a grey spitz with a curled tail ----
let G;
function dogParts() {
  if (G) return G;
  const grey = 0x6b7074;
  const dark = 0x3a3d40;
  const pale = 0xd9d3c4;
  const lime = 0xe8a53a;
  const tuft = (n, r, z, y, len, color, tilt) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [cone(0.034, len, 5), Math.cos(a) < -0.2 ? pale : color, [Math.sin(a) * r, y + Math.cos(a) * r * 1.12, z], [-Math.PI / 2 - tilt * Math.cos(a), 0, -Math.sin(a) * tilt], [1, 1, 1]];
  });
  const curl = new THREE.CatmullRomCurve3([[0, 0, 0], [0, 0.09, -0.07], [0, 0.2, -0.04], [0.02, 0.23, 0.07], [0.04, 0.16, 0.12], [0.05, 0.1, 0.07]].map((p) => new THREE.Vector3(...p)));
  const tail = [];
  for (let i = 0; i <= 15; i++) {
    const c = curl.getPoint(i / 15);
    const r = 0.03 + Math.sin((i / 15) * Math.PI) * 0.026;
    tail.push([ball(r, 9, 7), i > 10 ? pale : i % 2 ? grey : dark, c.toArray()]);
  }
  const leg = (color, hind) => ({
    up: bake([[pill(hind ? 0.052 : 0.04, 0.13), color, [0, -0.09, hind ? -0.005 : 0], [0, 0, 0], [0.8, 1, 1.15]]], 0.2),
    low: bake([
      [pill(0.024, 0.17), pale, [0, -0.1, 0]],
      [pill(0.027, 0.035), pale, [0, -0.205, 0.02], [Math.PI / 2, 0, 0], [1.1, 1, 0.8]],
      ...[-1, 0, 1].map((k) => [cone(0.006, 0.02, 4), dark, [k * 0.015, -0.21, 0.066], [Math.PI / 2, 0, 0]]),
    ], 0.2),
  });
  G = {
    body: bake([
      [ball(1), grey, [0, 0.01, 0.1], [0, 0, 0], [0.125, 0.15, 0.2]],
      [ball(1), grey, [0, 0.02, -0.12], [0, 0, 0], [0.108, 0.122, 0.2]],
      [ball(1), dark, [0, 0.055, -0.02], [0, 0, 0], [0.085, 0.108, 0.29]],
      [ball(1), pale, [0, -0.05, 0.02], [0, 0, 0], [0.088, 0.09, 0.24]],
      [ball(1), pale, [0, -0.01, 0.23], [0, 0, 0], [0.095, 0.125, 0.09]],
      ...tuft(13, 0.095, 0.17, 0.035, 0.15, grey, 0.35),
      ...tuft(11, 0.085, -0.24, 0.02, 0.12, grey, 0.3),
    ], 0.28),
    neck: bake([
      [pill(0.076, 0.1), grey, [0, 0.055, 0.03], [0.6, 0, 0], [1, 1, 1.1]],
      [ball(0.075), pale, [0, 0.02, 0.075], [0, 0, 0], [0.85, 1.2, 0.7]],
      [new THREE.TorusGeometry(0.088, 0.014, 7, 20), lime, [0, 0.055, 0.035], [Math.PI / 2 + 0.6, 0, 0], [1, 1.08, 1.5]],
      [ball(0.017), 0xd9d9d0, [0, 0.0, 0.118]],
    ], 0.22),
    head: bake([
      [ball(1), grey, [0, 0.02, 0], [0, 0, 0], [0.078, 0.07, 0.088]],
      [ball(1), pale, [-0.045, -0.008, 0.035], [0, 0, 0], [0.034, 0.04, 0.05]],
      [ball(1), pale, [0.045, -0.008, 0.035], [0, 0, 0], [0.034, 0.04, 0.05]],
      [drum(0.024, 0.045, 0.12), dark, [0, 0.0, 0.115], [Math.PI / 2, 0, 0], [1, 1, 0.75]],
      [ball(0.019), 0x0c0c0c, [0, 0.011, 0.177], [0, 0, 0], [1.1, 0.8, 0.8]],
      [cone(0.036, 0.105, 7), dark, [-0.05, 0.105, -0.018], [-0.08, 0, 0.16], [1, 1, 0.6]],
      [cone(0.036, 0.105, 7), dark, [0.05, 0.105, -0.018], [-0.08, 0, -0.16], [1, 1, 0.6]],
      [cone(0.021, 0.07, 6), 0xc49a88, [-0.049, 0.096, -0.003], [-0.08, 0, 0.16], [1, 1, 0.4]],
      [cone(0.021, 0.07, 6), 0xc49a88, [0.049, 0.096, -0.003], [-0.08, 0, -0.16], [1, 1, 0.4]],
      [ball(0.0125, 9, 7), 0x1c0f06, [-0.034, 0.032, 0.071]],
      [ball(0.0125, 9, 7), 0x1c0f06, [0.034, 0.032, 0.071]],
      [ball(0.004, 6, 5), 0xffffff, [-0.031, 0.037, 0.083]],
      [ball(0.004, 6, 5), 0xffffff, [0.037, 0.037, 0.083]],
      ...[-1, 1].map((s) => [cone(0.006, 0.024, 4), 0xf2eee0, [s * 0.017, -0.024, 0.155], [Math.PI, 0, 0]]),
    ], 0.2),
    jaw: bake([[drum(0.017, 0.032, 0.105), pale, [0, -0.006, 0.055], [Math.PI / 2, 0, 0], [1, 1, 0.42]], [box(0.026, 0.006, 0.08), 0xb4545a, [0, 0.008, 0.055]]], 0.15),
    tail: bake(tail, 0.2),
    front: leg(grey, false),
    hind: leg(grey, true),
  };
  return G;
}

export class DogModel extends Creature {
  constructor() {
    super(0xffffff);
    const g = dogParts();
    this.body = this.bone(this.root, 0, 0.46, 0, g.body);
    this.legs = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([s, end]) => {
      const kit = end > 0 ? g.front : g.hind;
      const hip = this.bone(this.body, s * 0.068, -0.045, end > 0 ? 0.17 : -0.2, kit.up);
      return { end, s, hip, knee: this.bone(hip, 0, -0.185, 0, kit.low) };
    });
    this.neck = this.bone(this.body, 0, 0.075, 0.23, g.neck);
    this.head = this.bone(this.neck, 0, 0.15, 0.085, g.head);
    this.jaw = this.bone(this.head, 0, -0.026, 0.058, g.jaw);
    this.tail = this.bone(this.body, 0, 0.075, -0.29, g.tail);
    this.root.scale.setScalar(1.12);
    this.sit = 0;
    this.hold = 0;
    this.leap = 0;
    this.bite = 0;
  }

  // pose: 'stand' | 'sit' | 'hold'
  update(dt, speed, pose = 'stand', look = 0) {
    this.time += dt;
    const t = this.time;
    this.stride += (Math.min(speed / 1.5, 1.25) - this.stride) * ease(9, dt);
    this.sit += ((pose === 'sit' ? 1 : 0) - this.sit) * ease(6, dt);
    this.hold += ((pose === 'hold' ? 1 : 0) - this.hold) * ease(10, dt);
    this.leap = Math.max(0, this.leap - dt * 2.6);
    this.bite = Math.max(0, this.bite - dt);
    this.phase += dt * (3 + speed * 6.5) * Math.min(1, this.stride * 5);
    const w = this.stride;
    const p = this.phase;
    const { sit, hold } = this;
    const air = Math.sin(this.leap * Math.PI);
    const tug = hold * Math.sin(t * 17);
    this.body.position.y = 0.46 + Math.abs(Math.sin(p)) * 0.035 * w - sit * 0.085 + hold * 0.07 + air * 0.32;
    this.body.position.z = -sit * 0.02;
    this.body.rotation.x = Math.sin(p) * 0.09 * w - sit * 0.62 - hold * 0.32 - air * 0.3;
    this.body.rotation.y = tug * 0.05;
    this.legs.forEach(({ end, s, hip, knee }) => {
      const q = p + (end > 0 ? 0 : 2.2) + (s > 0 ? 0.55 : 0); // loose gallop
      const swing = -Math.sin(q) * 0.75 * w;
      const bend = Math.max(0, Math.cos(q)) * 1.0 * w;
      if (end > 0) {
        hip.rotation.x = swing + sit * 0.56 - hold * 0.45 - air * 0.9;
        knee.rotation.x = -bend * 0.9 - hold * 0.25;
      } else {
        hip.rotation.x = swing - 0.12 - sit * 0.75 + hold * 0.42 + air * 0.9;
        knee.rotation.x = 0.16 + bend + sit * 1.5 + hold * 0.1;
      }
      hip.rotation.z = s * (sit * (end < 0 ? 0.22 : 0) + hold * 0.12);
    });
    this.neck.rotation.x = 0.12 * w + sit * 0.42 + hold * 1.0;
    this.neck.rotation.y += (look * 0.5 - this.neck.rotation.y) * ease(7, dt);
    this.head.rotation.x = 0.05 + sit * 0.12 + hold * 0.25 + Math.sin(t * 1.9) * 0.02;
    this.head.rotation.y = look * 0.4 * (1 - hold) + tug * 0.3;
    this.head.rotation.z = tug * 0.12;
    const pant = 0.16 + Math.sin(t * 13) * 0.05;
    this.jaw.rotation.x = this.bite > 0 ? 0.5 * Math.abs(Math.sin(t * 14)) : hold * 0.16 + (1 - hold) * pant;
    this.tail.rotation.z = Math.sin(t * (hold > 0.5 ? 4 : 9)) * (0.16 + sit * 0.16);
    this.tail.rotation.x = -w * 0.25 + sit * 0.35;
  }
}
