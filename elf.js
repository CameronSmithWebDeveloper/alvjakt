// The alv: a procedural, animated model. No external assets.
import * as THREE from 'three';
import { addOcclusion } from './occlusion.js?v=3';

export const GLOW = 0xa8f0d0;

// Runes as line segments on a 2x4 grid, so they never depend on installed fonts.
export const RUNES = {
  A: [[0, 0, 0, 4], [0, 0, 2, 1.2], [0, 1.4, 2, 2.6]],
  L: [[0, 0, 0, 4], [0, 0, 2, 1.4]],
  F: [[0, 0, 0, 4], [0, 1.4, 2, 0], [0, 2.8, 2, 1.4]],
  R: [[0, 0, 0, 4], [0, 0, 1.8, 1], [1.8, 1, 0, 2], [0, 2, 2, 4]],
  T: [[1, 0, 1, 4], [1, 0, 0, 1.2], [1, 0, 2, 1.2]],
  O: [[1, 0, 2, 1.3], [2, 1.3, 0, 4], [1, 0, 0, 1.3], [0, 1.3, 2, 4]],
  H: [[0, 0, 0, 4], [2, 0, 2, 4], [0, 1.4, 2, 2.6]],
};

export function drawRune(ctx, name, x, y, size) {
  const u = size / 4;
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of RUNES[name]) {
    ctx.moveTo(x + x1 * u, y + y1 * u);
    ctx.lineTo(x + x2 * u, y + y2 * u);
  }
  ctx.stroke();
}

let cloakTextures;
function getCloakTextures() {
  if (cloakTextures) return cloakTextures;
  const make = (fill, paint) => {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = fill;
    g.fillRect(0, 0, 512, 512);
    paint(g);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const map = make('#234a50', (g) => {
    // Woven grain, then a gold hem either side of the rune band.
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.09)';
      g.fillRect(Math.random() * 512, Math.random() * 512, 2, 16);
    }
    g.fillStyle = '#c08a34';
    g.fillRect(0, 398, 512, 7);
    g.fillRect(0, 492, 512, 12);
  });
  const emissive = make('#000', (g) => {
    g.strokeStyle = '#a8f0d0';
    g.lineWidth = 7;
    g.lineCap = 'square';
    [...'ALFRTOHALF'].forEach((r, i) => drawRune(g, r, 16 + i * 50, 418, 60));
  });
  return (cloakTextures = { map, emissive });
}

const tube = (pts, r, seg = 10, rad = 5) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, rad);

// Shrinks a tube's cross-section toward its tip.
function taper(geo, points, seg, rad, tip = 0.12) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const c = curve.getPointAt(i / seg);
    const k = THREE.MathUtils.lerp(1, tip, Math.pow(i / seg, 1.4));
    for (let j = 0; j <= rad; j++) {
      const n = i * (rad + 1) + j;
      v.fromBufferAttribute(pos, n).sub(c).multiplyScalar(k).add(c);
      pos.setXYZ(n, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}
const tapered = (pts, r, seg = 10, rad = 5, tip) => taper(tube(pts, r, seg, rad), pts, seg, rad, tip);

const CLOAK_X = 14;
const CLOAK_Y = 12;

export class Elf {
  constructor({ shadows = true } = {}) {
    this.root = new THREE.Group();
    this.dissolve = { value: 1 }; // 0 = solid, 1 = gone
    this.rim = { value: 0.55 };
    this.phase = Math.random() * 6;
    this.time = Math.random() * 10;
    this.stride = 0;
    this.slump = 0;
    this.shadows = shadows;
    this.build();
  }

  mat(params) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85, ...params });
    m.onBeforeCompile = (s) => {
      s.uniforms.uDissolve = this.dissolve;
      s.uniforms.uRim = this.rim;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vObj;
          uniform float uDissolve;
          uniform float uRim;
          float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5453); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float grain = hash3(floor(vObj * 90.0));
          if (grain < uDissolve) discard;
          float edge = 1.0 - smoothstep(0.0, 0.18, grain - uDissolve);
          vec3 glow = vec3(0.40, 0.88, 0.66);
          totalEmissiveRadiance += glow * edge * step(0.001, uDissolve) * 1.6;
          float fres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
          totalEmissiveRadiance += glow * fres * uRim;`);
      addOcclusion(s, { bias: 0.1, solid: true });
    };
    m.customProgramCacheKey = () => 'alv';
    return m;
  }

  add(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = this.shadows;
    parent.add(m);
    return m;
  }

  group(parent, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  build() {
    const skin = this.mat({ color: 0xc3d0ca, roughness: 0.6 });
    const hair = this.mat({ color: 0xe9eeea, roughness: 0.5, side: THREE.DoubleSide });
    const tunic = this.mat({ color: 0x6d5a3c, side: THREE.DoubleSide });
    const leather = this.mat({ color: 0x3c2a1e });
    const gold = this.mat({ color: 0xd39a3c, metalness: 0.6, roughness: 0.35 });
    const antler = this.mat({ color: 0xb9a68a, roughness: 0.7 });
    const eye = this.mat({ color: 0x0c1f1a, emissive: GLOW, emissiveIntensity: 1.6 });
    const tex = getCloakTextures();
    const cloak = this.mat({
      map: tex.map, emissiveMap: tex.emissive, emissive: 0xffffff, emissiveIntensity: 1.3, side: THREE.DoubleSide,
    });

    const body = (this.body = this.group(this.root, 0, 0, 0));

    // Legs
    this.legs = [-1, 1].map((s) => {
      const hip = this.group(body, s * 0.055, 0.62, 0);
      this.add(hip, new THREE.CylinderGeometry(0.047, 0.034, 0.31, 8), tunic, 0, -0.155, 0);
      const knee = this.group(hip, 0, -0.31, 0);
      this.add(knee, new THREE.CylinderGeometry(0.036, 0.026, 0.28, 8), leather, 0, -0.14, 0);
      const foot = [[0, 0, -0.03], [0, -0.005, 0.05], [0, 0.0, 0.11], [0, 0.04, 0.145]];
      this.add(knee, tapered(foot, 0.032, 10, 6, 0.2), leather, 0, -0.28, 0);
      return { hip, knee };
    });

    // Torso leans as one piece from the hips
    const torso = (this.torso = this.group(body, 0, 0.6, 0));
    const profile = [[0.135, -0.2], [0.115, -0.08], [0.085, 0.03], [0.08, 0.08], [0.105, 0.24], [0.112, 0.33], [0.075, 0.39], [0.035, 0.42]];
    const trunk = this.add(torso, new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(...p)), 16), tunic);
    trunk.scale.z = 0.75;
    const belt = this.add(torso, new THREE.TorusGeometry(0.083, 0.012, 6, 20), leather, 0, 0.05, 0);
    belt.rotation.x = Math.PI / 2;
    belt.scale.y = 0.78;
    this.add(torso, new THREE.OctahedronGeometry(0.022), gold, 0, 0.05, 0.072);

    // Arms
    this.arms = [-1, 1].map((s) => {
      const shoulder = this.group(torso, s * 0.115, 0.35, 0);
      this.add(shoulder, new THREE.SphereGeometry(0.036, 10, 8), tunic);
      this.add(shoulder, new THREE.CylinderGeometry(0.034, 0.028, 0.22, 8), tunic, 0, -0.11, 0);
      const elbow = this.group(shoulder, 0, -0.22, 0);
      this.add(elbow, new THREE.CylinderGeometry(0.027, 0.02, 0.2, 8), leather, 0, -0.1, 0);
      const hand = this.add(elbow, new THREE.SphereGeometry(0.024, 8, 6), skin, 0, -0.225, 0);
      hand.scale.set(0.7, 1.5, 1);
      for (let f = -1; f <= 1; f++) {
        this.add(elbow, tapered([[0, 0, f * 0.012], [0, -0.03, f * 0.016], [0, -0.06, f * 0.016 + 0.01]], 0.006, 5, 4), skin, 0, -0.245, 0);
      }
      shoulder.rotation.z = s * 0.14;
      return { shoulder, elbow };
    });

    // Head
    this.add(torso, new THREE.CylinderGeometry(0.026, 0.032, 0.08, 8), skin, 0, 0.43, 0);
    const head = (this.head = this.group(torso, 0, 0.52, 0.008));
    const skull = new THREE.SphereGeometry(0.075, 20, 16);
    const sp = skull.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const y = sp.getY(i);
      const k = y < 0 ? 1 + y * 5.2 : 1; // narrow jaw
      sp.setXYZ(i, sp.getX(i) * k * 0.95, y * 1.28, sp.getZ(i) * (0.4 + 0.6 * k));
    }
    skull.computeVertexNormals();
    this.add(head, skull, skin);
    const nose = this.add(head, new THREE.ConeGeometry(0.011, 0.05, 6), skin, 0, -0.008, 0.075);
    nose.rotation.x = -0.35;
    for (const s of [-1, 1]) {
      const e = this.add(head, new THREE.SphereGeometry(0.013, 10, 8), eye, s * 0.028, 0.012, 0.062);
      e.scale.set(1.25, 0.6, 0.6);
      e.rotation.z = s * 0.28;
      const brow = this.add(head, tapered([[0, 0, 0], [s * 0.022, 0.009, 0], [s * 0.05, 0.026, -0.022]], 0.006, 6, 4), hair, s * 0.01, 0.026, 0.07);
      brow.castShadow = false;
      const ear = [[0, 0, 0], [s * 0.035, 0.015, -0.012], [s * 0.085, 0.05, -0.035], [s * 0.13, 0.1, -0.06]];
      this.add(head, tapered(ear, 0.019, 10, 6, 0.05), skin, s * 0.062, -0.002, 0).scale.z = 0.8;

      // Antlers
      const beam = [[0, 0, 0], [s * 0.045, 0.06, -0.03], [s * 0.1, 0.13, -0.035], [s * 0.1, 0.22, 0.0], [s * 0.07, 0.28, 0.03]];
      const a = this.group(head, s * 0.036, 0.072, 0);
      this.add(a, tapered(beam, 0.011, 16, 6, 0.2), antler);
      this.add(a, tapered([[s * 0.045, 0.06, -0.03], [s * 0.05, 0.1, 0.015], [s * 0.04, 0.14, 0.04]], 0.008, 8, 5), antler);
      this.add(a, tapered([[s * 0.095, 0.125, -0.035], [s * 0.14, 0.17, -0.04], [s * 0.165, 0.225, -0.025]], 0.008, 8, 5), antler);
      this.add(a, tapered([[s * 0.103, 0.18, -0.02], [s * 0.14, 0.23, -0.0], [s * 0.145, 0.27, 0.02]], 0.006, 8, 5), antler);
    }
    const circlet = this.add(head, new THREE.TorusGeometry(0.076, 0.005, 6, 28), gold, 0, 0.044, 0);
    circlet.rotation.x = Math.PI / 2 - 0.1;

    // Hair
    const cap = this.add(head, new THREE.SphereGeometry(0.081, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), hair, 0, 0.004, -0.008);
    cap.scale.set(1, 1.27, 1);
    cap.rotation.x = -0.35;
    this.hair = this.group(head, 0, 0.03, -0.03);
    for (let i = 0; i < 11; i++) {
      const a = ((i / 10) * 2 - 1) * 1.45;
      const x = Math.sin(a);
      const z = -Math.cos(a);
      const len = 0.36 + 0.09 * Math.cos(a) + (i % 3) * 0.02;
      this.add(this.hair, tapered([
        [x * 0.055, 0.04, z * 0.045], [x * 0.09, -0.05, z * 0.07 - 0.005],
        [x * 0.1, -len * 0.55, z * 0.08 - 0.02], [x * 0.085, -len, z * 0.075 - 0.03],
      ], 0.026, 12, 6, 0.1), hair);
    }
    // Long thin beard: this is an old one
    this.beard = this.group(head, 0, -0.066, 0.045);
    for (const [x, len] of [[0, 0.27], [-0.02, 0.2], [0.02, 0.2]]) {
      this.add(this.beard, tapered([[x, 0.014, 0], [x * 1.1, -0.06, 0.028], [x * 0.7, -len * 0.7, 0.03], [x * 0.3, -len, 0.018]], 0.02, 10, 6, 0.08), hair);
    }
    this.add(this.beard, new THREE.TorusGeometry(0.014, 0.005, 5, 12), gold, 0, -0.17, 0.027).rotation.x = Math.PI / 2;

    // Leaf mantle: two jagged layers over the shoulders
    [[0x4d6238, 0.165, 0.27, 0.1], [0x6f7a3f, 0.13, 0.32, 0.07]].forEach(([color, r, y, fall], layer) => {
      const n = 44;
      const g = new THREE.CylinderGeometry(0.06, r, 1, n, 1, true);
      const p = g.attributes.position;
      for (let i = 0; i <= n; i++) {
        p.setY(i, 0.405);
        p.setY(i + n + 1, y - ((i + layer) % 2 ? 0 : fall * 0.55));
      }
      g.computeVertexNormals();
      this.add(torso, g, this.mat({ color, side: THREE.DoubleSide, flatShading: true })).scale.z = 0.72;
    });

    // Cloak
    this.cloakGeo = new THREE.PlaneGeometry(1, 1, CLOAK_X, CLOAK_Y);
    this.cloak = this.add(torso, this.cloakGeo, cloak);
    this.cloak.frustumCulled = false;
    const collar = this.add(torso, new THREE.TorusGeometry(0.075, 0.022, 8, 20, Math.PI * 1.35), cloak, 0, 0.395, -0.005);
    collar.rotation.set(Math.PI / 2, 0, Math.PI * 0.825);
    this.add(torso, new THREE.OctahedronGeometry(0.017), gold, 0.065, 0.375, 0.05);

    this.root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
    this.update(0, 0);
  }

  // speed in m/s; tired 0..1 slumps the pose
  update(dt, speed, tired = 0, look = 0) {
    const L = THREE.MathUtils.lerp;
    this.time += dt;
    this.stride = L(this.stride, Math.min(speed / 1.6, 1.3), 1 - Math.exp(-dt * 10));
    this.slump = L(this.slump, tired, 1 - Math.exp(-dt * 8));
    this.phase += dt * (3 + speed * 6.5);
    const w = this.stride;
    const t = this.time;
    const p = this.phase;
    const breath = Math.sin(t * L(1.8, 8, this.slump)) * L(0.012, 0.05, this.slump);

    this.legs.forEach(({ hip, knee }, i) => {
      const q = p + i * Math.PI;
      hip.rotation.x = L(-this.slump * 0.35, -Math.sin(q) * 0.95 - 0.15, Math.min(w, 1));
      knee.rotation.x = this.slump * 0.55 * (1 - Math.min(w, 1)) + Math.max(0, Math.cos(q)) * 1.45 * w + 0.12 * w;
    });
    this.body.position.y = Math.abs(Math.cos(p)) * 0.055 * w - this.slump * 0.03;
    this.torso.rotation.x = 0.38 * w + this.slump * 0.62 + breath;
    this.torso.rotation.y = Math.sin(p) * 0.14 * w;
    this.arms.forEach(({ shoulder, elbow }, i) => {
      const q = p + i * Math.PI;
      shoulder.rotation.x = Math.sin(q) * 0.95 * w - this.slump * 0.75 + Math.sin(t * 1.3 + i) * 0.04;
      elbow.rotation.x = -1.25 * w - this.slump * 0.35 - 0.18;
    });
    this.head.rotation.x = -0.3 * w - this.slump * 0.35;
    this.head.rotation.y = L(this.head.rotation.y, look, 1 - Math.exp(-dt * 6));
    this.hair.rotation.x = 0.55 * w + Math.sin(t * 2.1) * 0.03 + Math.sin(p * 2) * 0.08 * w;
    this.beard.rotation.x = -this.slump * 0.4 + Math.sin(p * 2) * 0.12 * w - 0.05;
    this.updateCloak(t, w);
  }

  updateCloak(t, w) {
    const pos = this.cloakGeo.attributes.position;
    for (let iy = 0; iy <= CLOAK_Y; iy++) {
      const v = iy / CLOAK_Y;
      for (let ix = 0; ix <= CLOAK_X; ix++) {
        const u = (ix / CLOAK_X) * 2 - 1;
        const a = u * L2(1.95, 1.75, v);
        const fold = Math.sin(u * 13 + t * 1.2) * 0.013 * v;
        const flap = Math.sin(v * 5 - t * 9 + u * 2.2) * 0.055 * w * v;
        const r = L2(0.108, 0.235, Math.pow(v, 0.8)) + fold;
        const stream = w * v * v * 0.34;
        pos.setXYZ(
          iy * (CLOAK_X + 1) + ix,
          Math.sin(a) * r * 1.08,
          0.4 - v * 0.8 + stream * 0.62 + flap * 0.5,
          -Math.cos(a) * r * 0.85 - stream + flap,
        );
      }
    }
    pos.needsUpdate = true;
    this.cloakGeo.computeVertexNormals();
  }
}

const L2 = (a, b, t) => a + (b - a) * t;
