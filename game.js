import * as THREE from 'three';
import { Elf, GLOW, drawRune } from './elf.js?v=5';
import { depth, depthAt, isBehind, occlude, resetDepth, setOcclusion, updateDepth } from './occlusion.js?v=5';
import {
  addObstacle, canWalk, clearLine, inSight, isSolid, nav, nearestSpot, pickSpot, planEscape,
  rebuildMap, resetMap, scanRoom, seeFloor, seeFloorLine, walkFromPlayer,
} from './nav.js?v=5';
import * as sfx from './sound.js?v=5';

// ---------- Tuning ----------
const HUNT_TIME = 120;      // seconds for all three catches
const REACH = 0.9;          // metres from phone to elf for a grab
const AIM = 0.36;           // radians off centre that still counts
const DODGE_COST = 1.3;     // stamina an elf spends slipping a grab
const MAX_HIDE = 10;        // seconds out of sight before it must show itself
const DECOY_PENALTY = 5;    // seconds lost for grabbing an illusion
const ROUNDS = [
  { speed: 1.0, stamina: 6, rest: 2.2, blink: 0, decoys: 0, intro: 'There! Chase it until it tires, then get close and tap to grab.' },
  { speed: 1.15, stamina: 7.5, rest: 1.9, blink: 4.5, decoys: 0, intro: 'Now it walks through mist. Corner it when it tires.' },
  { speed: 1.2, stamina: 8, rest: 1.9, blink: 0, decoys: 2, intro: 'Three elves, two illusions. Only the real one leaves glowing footprints.' },
];

const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = THREE.MathUtils.clamp;

// ---------- Scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.02, 60);
camera.rotation.order = 'YXZ';
scene.add(new THREE.HemisphereLight(0xdfeee8, 0x4a5a58, 1.7));

const arena = new THREE.Group(); // origin sits on the floor, at the circle's centre
scene.add(arena);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
sun.position.set(2.5, 6, 2);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 13 });
sun.shadow.bias = -0.002;
sun.shadow.normalBias = 0.02;
arena.add(sun, sun.target);

const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), occlude(new THREE.ShadowMaterial({ opacity: 0.42 }), 0.22));
shadowFloor.rotation.x = -Math.PI / 2;
shadowFloor.receiveShadow = true;
arena.add(shadowFloor);

function canvasTexture(size, paint) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Rune circle: marks the area the elf stays inside
const circle = new THREE.Mesh(
  new THREE.PlaneGeometry(2.16, 2.16),
  new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, opacity: 0.6, color: GLOW,
    map: canvasTexture(1024, (g, s) => {
      g.translate(s / 2, s / 2);
      g.strokeStyle = '#fff';
      g.lineWidth = 4;
      for (const r of [474, 432]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
      g.lineWidth = 3.5;
      const text = 'ALFRTOHALFTORHALFRTOHALFTORH';
      [...text].forEach((ch, i) => {
        g.save();
        g.rotate((i / text.length) * Math.PI * 2);
        drawRune(g, ch, -6, -466, 26);
        g.restore();
      });
    }),
  }),
);
circle.rotation.x = -Math.PI / 2;
circle.position.y = 0.004;
arena.add(circle);

occlude(circle.material, 0.22); // floor markings get extra slack, as floor readings are rough

// Practice world, used for the menu and when there is no AR
const world = new THREE.Group();
arena.add(world);
{
  const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x35514a, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.01;
  world.add(ground);
  const count = 110;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.16, 1.4, 6), new THREE.MeshStandardMaterial({ color: 0x2c2723 }), count);
  const cone = new THREE.ConeGeometry(1, 1, 8);
  const needles = new THREE.InstancedMesh(cone, new THREE.MeshStandardMaterial({ color: 0x23453f, flatShading: true }), count * 4);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 7.5 + Math.pow(Math.random(), 0.8) * 14;
    const h = rand(0.6, 1.25);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    trunks.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0.7, z), q, new THREE.Vector3(1, 1, 1)));
    for (let k = 0; k < 4; k++) {
      const w = (1.25 - k * 0.27) * h;
      needles.setMatrixAt(i * 4 + k, m.compose(new THREE.Vector3(x, (1.3 + k * 0.95) * h, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a + k), new THREE.Vector3(w, 1.7 * h, w)));
    }
    q.identity();
  }
  world.add(trunks, needles);
}
// Boulders to run around in practice, standing in for furniture
const rocks = new THREE.Group();
arena.add(rocks);
const rockGeo = new THREE.DodecahedronGeometry(1, 1);
const rockMat = new THREE.MeshStandardMaterial({ color: 0x66716c, roughness: 1, flatShading: true });
function layRocks() {
  rocks.clear();
  resetMap(0);
  seeFloor(0, 0, radius * 2);
  const n = radius > 2 ? 11 : 5;
  for (let i = 0; i < n; i++) {
    const a = ((i + rand(0.2, 0.8)) / n) * Math.PI * 2;
    const d = radius * 2 * rand(0.35, 0.68);
    const r = rand(0.35, 0.55);
    const h = rand(1.2, 1.7);
    const m = new THREE.Mesh(rockGeo, rockMat);
    m.position.set(Math.sin(a) * d, h * 0.35, Math.cos(a) * d);
    m.scale.set(r, h * 0.65, r);
    m.rotation.y = a * 3;
    m.castShadow = m.receiveShadow = true;
    rocks.add(m);
    addObstacle(m.position.x, m.position.z, r, h);
  }
  rebuildMap(0, 0);
}
const dusk = new THREE.Color(0x6f8f90);
const duskFog = new THREE.Fog(0x6f8f90, 5, 22);

function showWorld(on) {
  world.visible = on;
  scene.background = on ? dusk : null;
  scene.fog = on ? duskFog : null;
}

// Placement reticle
const reticle = new THREE.Mesh(
  new THREE.RingGeometry(0.13, 0.16, 40).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: GLOW, side: THREE.DoubleSide }),
);
reticle.visible = false;
scene.add(reticle);

// ---------- Mist and footprints ----------
// Adds light but no opacity, so it never darkens the camera picture behind it
const GLOW_BLEND = {
  blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
};

const MIST = 260;
const mist = { i: 0, vel: new Float32Array(MIST * 3), life: new Float32Array(MIST) };
const mistGeo = new THREE.BufferGeometry();
mistGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MIST * 3).fill(-99), 3));
mistGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MIST * 3), 3));
const mistPoints = new THREE.Points(mistGeo, new THREE.PointsMaterial({
  size: 0.13, vertexColors: true, transparent: true, depthWrite: false, ...GLOW_BLEND, fog: false,
  map: canvasTexture(64, (g) => {
    const f = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    f.addColorStop(0, 'rgba(255,255,255,1)');
    f.addColorStop(0.3, 'rgba(255,255,255,.35)');
    f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f;
    g.fillRect(0, 0, 64, 64);
  }),
}));
mistPoints.frustumCulled = false;
occlude(mistPoints.material, 0.1);
arena.add(mistPoints);
const glowColor = new THREE.Color(GLOW);

function burst(x, z, n = 60) {
  const p = mistGeo.attributes.position;
  for (let k = 0; k < n; k++) {
    const i = (mist.i = (mist.i + 1) % MIST);
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 0.2;
    p.setXYZ(i, x + Math.cos(a) * r, Math.random() * 1.3, z + Math.sin(a) * r);
    mist.vel.set([Math.cos(a) * rand(0.1, 0.6), rand(0.05, 0.6), Math.sin(a) * rand(0.1, 0.6)], i * 3);
    mist.life[i] = rand(0.5, 1);
  }
}

function updateMist(dt) {
  const p = mistGeo.attributes.position;
  const c = mistGeo.attributes.color;
  const drag = Math.exp(-dt * 1.8);
  for (let i = 0; i < MIST; i++) {
    if (mist.life[i] <= 0) continue;
    mist.life[i] -= dt * 0.8;
    const v = mist.vel;
    p.setXYZ(i, p.getX(i) + v[i * 3] * dt, p.getY(i) + v[i * 3 + 1] * dt, p.getZ(i) + v[i * 3 + 2] * dt);
    for (let k = 0; k < 3; k++) v[i * 3 + k] *= drag;
    const b = Math.max(0, mist.life[i]) * 0.7;
    c.setXYZ(i, glowColor.r * b, glowColor.g * b, glowColor.b * b);
  }
  p.needsUpdate = c.needsUpdate = true;
}

const printTex = canvasTexture(64, (g) => {
  g.filter = 'blur(2px)';
  g.fillStyle = '#fff';
  g.beginPath(); g.ellipse(32, 22, 9, 15, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(32, 50, 6, 7, 0, 0, 7); g.fill();
});
const printGeo = new THREE.PlaneGeometry(0.17, 0.2).rotateX(-Math.PI / 2);
const prints = Array.from({ length: 28 }, () => {
  const m = new THREE.Mesh(printGeo, new THREE.MeshBasicMaterial({
    map: printTex, color: GLOW, transparent: true, opacity: 0, depthWrite: false, ...GLOW_BLEND,
  }));
  m.visible = false;
  occlude(m.material, 0.22);
  arena.add(m);
  return m;
});
let printI = 0;
function footprint(a, side) {
  const m = prints[(printI = (printI + 1) % prints.length)];
  m.position.set(a.x + Math.cos(a.heading) * side * 0.055, 0.008, a.z - Math.sin(a.heading) * side * 0.055);
  m.rotation.y = a.heading + Math.PI;
  m.material.opacity = 1;
  m.visible = true;
}

// ---------- Elves ----------
class Runner {
  constructor(real) {
    this.real = real;
    this.elf = new Elf();
    arena.add(this.elf.root);
    this.active = false;
    this.elf.root.visible = false;
    this.x = this.z = this.heading = 0;
    this.dissolveTo = 1;
  }

  appear(x, z, cfg) {
    Object.assign(this, {
      x, z, cfg, active: true, state: 'taunt', stateT: 0, stamina: cfg.stamina, vel: 0, dash: 0,
      blinkCd: 2.5, thinkT: 0, stepAt: 0, side: 1, dir: Math.random() * 7, dissolveTo: 0, blinking: null, hold: 0.35,
      path: null, lostT: 0, rescueCd: 0, hideT: 0, show: false,
    });
    this.elf.dissolve.value = 1;
    burst(x, z, 50);
  }

  vanish() {
    this.active = false;
    this.dissolveTo = 1;
    burst(this.x, this.z, 80);
  }

  // Plan a route round the obstacles to somewhere far away or out of sight
  think(others) {
    const o = arena.position;
    const last = this.path?.at(-1);
    const path = planEscape(
      this.x + o.x, this.z + o.z, { x: camPos.x, z: camPos.z }, reachOfElf(),
      others.filter((r) => r !== this && r.active).map((r) => ({ x: r.x + o.x, z: r.z + o.z })),
      last && { x: last.x + o.x, z: last.z + o.z }, this.show,
    );
    this.path = path && path.map((q) => ({ x: q.x - o.x, z: q.z - o.z }));
  }

  // Head for the furthest point of the route that can be reached in a straight line
  follow() {
    const { path } = this;
    if (!path?.length) return false;
    const o = arena.position;
    let i = Math.min(path.length, 14) - 1;
    while (i > 0 && !clearLine(this.x + o.x, this.z + o.z, path[i].x + o.x, path[i].z + o.z)) i--;
    this.dir = Math.atan2(path[i].x - this.x, path[i].z - this.z);
    if (i > 0) path.splice(0, i);
    if (Math.hypot(path[0].x - this.x, path[0].z - this.z) < 0.09) path.shift();
    return path.length > 0;
  }

  blinkTo(spot) {
    this.blinking = spot;
    this.path = null;
    this.dissolveTo = 1;
    burst(this.x, this.z, 60);
    sfx.vanish(panOf(this));
  }

  // Never stay inside furniture or anywhere the player cannot walk to
  stayReachable(dt) {
    const o = arena.position;
    const ok = canWalk(this.x + o.x, this.z + o.z) && walkFromPlayer(this.x + o.x, this.z + o.z) < Infinity;
    this.lostT = ok ? 0 : this.lostT + dt;
    if (ok || this.state === 'tired') return ok;
    const s = nearestSpot(this.x + o.x, this.z + o.z, 0.5);
    this.stepOff = !!s;
    if (s && this.lostT < 1.5) { // the map just changed under it: step off
      this.dir = Math.atan2(s.x - o.x - this.x, s.z - o.z - this.z);
      this.path = null;
      return false;
    }
    this.stepOff = false;
    if (this.lostT > 3 && this.rescueCd <= 0) { this.lostT = 0; this.rescueCd = 8; this.blinkTo(freeSpot()); }
    return false;
  }

  // Slide along obstacles, never into them
  move(dx, dz) {
    const o = arena.position;
    const free = (x, z) => canWalk(x + o.x, z + o.z);
    if (free(this.x + dx, this.z + dz) || (!free(this.x, this.z) && !isSolid(this.x + dx + o.x, this.z + dz + o.z))) { this.x += dx; this.z += dz; }
    else if (free(this.x + dx, this.z)) this.x += dx;
    else if (free(this.x, this.z + dz)) this.z += dz;
    else if (!free(this.x, this.z)) { this.x += dx; this.z += dz; } // already inside something: let it out
    else { this.vel *= 0.5; this.thinkT = Math.min(this.thinkT, 0.05); }
  }
  update(dt, p, others) {
    const { elf } = this;
    const d = elf.dissolve;
    d.value += clamp(this.dissolveTo - d.value, -dt * 2.6, dt * 2.6);
    elf.root.visible = d.value < 0.99;
    if (!elf.root.visible && !this.active) return;

    const toPlayer = Math.atan2(p.x - this.x, p.z - this.z);
    const dist = Math.hypot(p.x - this.x, p.z - this.z);
    let want = 0;

    if (this.active) {
      this.stateT += dt;
      this.dash = Math.max(0, this.dash - dt);
      this.blinkCd -= dt;
      this.rescueCd -= dt;
      if (this.blinking) {
        if (d.value >= 0.99) {
          Object.assign(this, { x: this.blinking.x, z: this.blinking.z, blinking: null, state: 'taunt', stateT: 0 });
          burst(this.x, this.z, 50);
          this.dissolveTo = 0;
        }
      } else if (game.mode === 'hunt') {
        const ok = game.waiting || this.stayReachable(dt);
        const seen = !hidden(this);
        this.hideT = seen ? 0 : this.hideT + dt;
        if (seen) this.show = false;
        else if (this.hideT > MAX_HIDE && !this.show) { this.show = true; this.path = null; if (this.state === 'taunt') this.go('run'); }
        if (this.blinking) { /* leaving */ } else if (this.state === 'taunt') {
          this.stamina = Math.min(this.cfg.stamina, this.stamina + dt * 0.12);
          // Out of sight it waits until you come close; in the open it soon looks for cover
          if (!ok && !game.waiting) want = this.stepOff ? 0.6 : 0;
          else if (this.stateT > this.hold && (dist < (seen ? 1.7 : 1.2) || (seen && this.stateT > this.hold + 1.3))) this.go('run');
        } else if (this.state === 'run') {
          const { blink } = this.cfg;
          if (blink && dist < 1.3 && this.blinkCd <= 0) {
            this.blinkCd = blink;
            this.blinkTo(freeSpot());
          } else {
            const chased = dist < 2.1 || this.dash > 0;
            if (ok && (this.thinkT -= dt) <= 0) { this.thinkT = 0.35; this.think(others); }
            const going = ok ? this.follow() : this.stepOff;
            if (going) want = this.cfg.speed * speedScale() * (this.dash > 0 ? 1.7 : chased ? 1 : 0.6);
            this.stamina -= dt * (chased ? 1 : 0.35);
            if (this.stamina <= 0 && this.dash <= 0 && ok) {
              this.go('tired');
              if (this.real && game.round === 0) say('It is out of breath. Grab it now!', 1.8);
            } else if (!going && this.stateT > 0.3) this.go('taunt');
          }
        } else if (this.state === 'tired' && this.stateT > this.cfg.rest * (radius > 2 ? 1.6 : 1)) {
          this.stamina = this.cfg.stamina;
          this.dash = 0.4;
          this.go('run');
        }
      }
    }
    this.vel += (want - this.vel) * (1 - Math.exp(-dt * 9));
    const face = this.vel > 0.25 ? this.dir : toPlayer;
    const turn = Math.atan2(Math.sin(face - this.heading), Math.cos(face - this.heading));
    this.heading += turn * (1 - Math.exp(-dt * 11));
    if (this.vel > 0.02 && !this.blinking) {
      const v = this.vel * dt * Math.max(0.15, Math.cos(turn)); // slow down for sharp corners
      this.move(Math.sin(this.heading) * v, Math.cos(this.heading) * v);
    }

    if (this.active && this.vel > 0.3 && (this.stepAt += this.vel * dt) > 0.33) {
      this.stepAt = 0;
      this.side *= -1;
      if (this.real) footprint(this, this.side);
      sfx.step(panOf(this), clamp(1.3 - dist * 0.25, 0.2, 1));
    }

    elf.root.position.set(this.x, 0, this.z);
    elf.root.rotation.y = this.heading;
    // Runs while glancing back at you
    const look = clamp(Math.atan2(Math.sin(toPlayer - this.heading), Math.cos(toPlayer - this.heading)), -1.1, 1.1);
    elf.update(dt, this.vel, this.state === 'tired' ? 1 : 0, this.state === 'run' ? look * 0.6 : 0);
  }

  // Winded elves can be caught; fresh ones slip away
  get open() { return this.state === 'tired'; }

  dodge() {
    this.stamina -= DODGE_COST;
    this.dash = 0.55;
    this.thinkT = 0;
    this.path = null;
    if (this.state === 'taunt') this.go('run');
  }

  go(state) { this.state = state; this.stateT = 0; }
}

const real = new Runner(true);
const decoys = [new Runner(false), new Runner(false)];
const all = [real, ...decoys];

const speedScale = () => (radius > 2 ? 1.3 : 1);
const reachOfElf = () => radius * 2; // how far from you it will stray
// Somewhere open, reachable and not on top of the player
function freeSpot() {
  const o = arena.position;
  const others = all.filter((r) => r.active).map((r) => ({ x: r.x + o.x, z: r.z + o.z }));
  const f = facing();
  const s = pickSpot({ x: camPos.x, z: camPos.z }, reachOfElf(), others) ?? { x: camPos.x + f.x * 0.9, z: camPos.z + f.z * 0.9 };
  return { x: s.x - o.x, z: s.z - o.z };
}
// ---------- Player ----------
const camPos = new THREE.Vector3();
const camQuat = new THREE.Quaternion();
const tmp = new THREE.Vector3();
const player = { x: 0, z: 0 };

function readPlayer() {
  camera.getWorldPosition(camPos);
  camera.getWorldQuaternion(camQuat);
  tmp.copy(camPos);
  arena.worldToLocal(tmp);
  player.x = tmp.x;
  player.z = tmp.z;
}
// Position of a point above a runner, in camera space
const inView = (r, h) => arena.localToWorld(tmp.set(r.x, h, r.z)).sub(camPos).applyQuaternion(camQuat.clone().invert());
const panOf = (r) => { const v = inView(r, 0.8); return v.x / (v.length() || 1); };
function aimError(r) {
  let best = Math.PI;
  for (const h of [0.25, 0.65, 1.05]) {
    const v = inView(r, h);
    best = Math.min(best, Math.acos(clamp(-v.z / v.length(), -1, 1)));
  }
  return best;
}
const blockedShare = (r) => {
  const pts = [0.25, 0.5, 0.75, 1.0, 1.2].map((h) => isBehind(inView(r, h), camera.projectionMatrix)).filter((b) => b !== null);
  return pts.length ? pts.filter(Boolean).length / pts.length : 0;
};
// Level direction the player is facing
function facing() {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camQuat);
  if (Math.hypot(f.x, f.z) < 0.25) f.set(0, 1, 0).applyQuaternion(camQuat); // phone aimed straight down
  f.y = 0;
  return f.normalize();
}
// Fully behind real objects, going by three points up its body
function hidden(r) {
  if (!game.xr) return !inSight(camPos.x, camPos.z, r.x + arena.position.x, r.z + arena.position.z);
  const seen = [0.25, 0.65, 1.05].map((h) => isBehind(inView(r, h), camera.projectionMatrix)).filter((b) => b !== null);
  return seen.length > 0 && seen.every(Boolean);
}
const distTo = (r) => Math.hypot(r.x - player.x, r.z - player.z);
function target() {
  return all.filter((r) => r.active && !r.blinking && distTo(r) < REACH && aimError(r) < AIM && !hidden(r))
    .sort((a, b) => aimError(a) - aimError(b))[0];
}

// ---------- Game flow ----------
// mode: menu | place | hunt | pause | end
const game = { mode: 'menu', xr: false, round: 0, time: HUNT_TIME, pauseT: 0, next: null, cd: 0, second: 0 };
let radius = 1.5;
let msgT = 0;

function say(text, secs = 2.6) { $('msg').textContent = text; msgT = secs; }
function setMode(mode) {
  game.mode = mode;
  $('menu').hidden = mode !== 'menu';
  $('end').hidden = mode !== 'end';
  $('hud').hidden = mode === 'menu' || mode === 'end';
  $('walk').hidden = game.xr;
  $('bring').hidden = !game.xr || mode !== 'hunt';
  const playing = mode === 'hunt' || mode === 'pause';
  $('time').style.visibility = $('runes').style.visibility = $('reach').style.visibility = playing ? '' : 'hidden';
  $('arrow').hidden = true;
}
function lightRunes(n) {
  [...$('runes').children].forEach((s, i) => s.classList.toggle('lit', i < n));
  $('runes').setAttribute('aria-label', `${n} of 3 catches`);
}

function clearElves() {
  for (const r of all) { r.active = false; r.dissolveTo = 1; r.elf.dissolve.value = 1; r.elf.root.visible = false; }
  for (const m of prints) m.visible = false;
}

function startHunt() {
  clearElves();
  circle.visible = false;
  shadowFloor.visible = true;
  Object.assign(game, { round: 0, waiting: false, lost: 0, told: false, time: HUNT_TIME, cd: 0, second: Math.ceil(HUNT_TIME) });
  lightRunes(0);
  startRound();
}

// The elf stands still and the clock stops until it has been seen
function waitForSight() {
  game.waiting = true;
  say('Raise your phone slowly. The elf is right in front of you.', 1e9);
}
function checkSight() {
  real.stateT = 0;
  const v = inView(real, 0.8);
  if (Math.acos(clamp(-v.z / v.length(), -1, 1)) > 0.42 || real.elf.dissolve.value > 0.3) return;
  game.waiting = false;
  say(ROUNDS[game.round].intro, 4.5);
}

function startRound() {
  const cfg = ROUNDS[game.round];
  setMode('hunt');
  const group = [real, ...decoys.slice(0, cfg.decoys)].sort(() => Math.random() - 0.5);
  for (const r of group) {
    const front = game.xr && game.round === 0;
    const p = front ? { x: 0, z: 0 } : freeSpot();
    r.appear(p.x, p.z, cfg);
    if (front) r.hold = 1.5;
  }
  if (game.xr && game.round === 0) waitForSight();
  else say(cfg.intro, 4.5);
  sfx.laugh(panOf(real));
}

function grab() {
  if (game.mode !== 'hunt' || game.waiting || game.cd > 0) return;
  const t = target();
  if (!t) {
    game.cd = 0.45;
    $('reach').classList.add('miss');
    sfx.miss();
    for (const r of all) if (r.active && distTo(r) < 1.7 && r.state !== 'tired') { r.dash = 0.5; if (r.state === 'taunt') r.go('run'); }
    return;
  }
  if (!t.open) {
    game.cd = 0.6;
    t.dodge();
    burst(t.x, t.z, 14);
    navigator.vibrate?.(15);
    sfx.miss();
    if (msgT <= 0) say('Too quick! Every dodge tires it.', 1.4);
    return;
  }
  navigator.vibrate?.(t.real ? [40, 40, 90] : 25);
  if (!t.real) {
    t.vanish();
    game.time -= DECOY_PENALTY;
    sfx.vanish();
    sfx.laugh();
    say(`An illusion. ${DECOY_PENALTY} seconds lost.`);
    return;
  }
  for (const r of all) if (r.active) r.vanish();
  lightRunes(++game.round);
  setMode('pause');
  if (game.round === ROUNDS.length) {
    sfx.win();
    say('Caught!');
    game.pauseT = 1.4;
    game.next = () => finish(true);
  } else {
    sfx.caught();
    say(game.round === 1 ? 'Caught once! It slips through your fingers…' : 'Twice! It is getting angry…');
    game.pauseT = 2.6;
    game.next = startRound;
  }
}

function finish(won) {
  setMode('end');
  if (won) {
    const used = HUNT_TIME - game.time;
    let best = Infinity;
    try { best = +(localStorage.getItem('alvjakt4-' + radius) || Infinity); } catch { /* storage blocked */ }
    const record = used < best;
    if (record) try { localStorage.setItem('alvjakt4-' + radius, used); } catch { /* storage blocked */ }
    $('endTitle').textContent = 'The elf yields';
    $('endText').textContent = `“I am Alfrothul, and you are quick for a mortal.” Caught three times in ${used.toFixed(1)} s. `
      + (record ? 'Your best hunt yet.' : `Your best is ${best.toFixed(1)} s.`);
    if (game.xr) {
      const p = freeSpot();
      real.appear(p.x, p.z, ROUNDS[0]);
    } else {
      rocks.visible = false;
      real.appear(0, 0, ROUNDS[0]);
      camera.position.set(0, 1.2, 2.1);
      camera.lookAt(0, 0.45, 0);
    }
  } else {
    for (const r of all) if (r.active) r.vanish();
    sfx.lose();
    $('endTitle').textContent = 'The light has faded';
    $('endText').textContent = `You caught it ${['zero times', 'once', 'twice'][game.round]}. Let it tire itself out, then close in while it catches its breath.`;
  }
}

function goMenu() {
  rocks.visible = false;
  resetDepth();
  game.xr = false;
  reticle.visible = false;
  clearElves();
  arena.position.set(0, 0, 0);
  arena.rotation.set(0, 0, 0);
  showWorld(true);
  circle.scale.setScalar(1.5);
  circle.visible = shadowFloor.visible = true;
  real.appear(0, 0, ROUNDS[0]);
  $('msg').textContent = '';
  setMode('menu');
  resize();
}

function startPractice() {
  sfx.unlock();
  game.xr = false;
  camera.position.set(0, 1.55, 0);
  look.yaw = 0;
  look.pitch = -0.3;
  applyLook();
  readPlayer();
  layRocks();
  rocks.visible = true;
  startHunt();
}

// ---------- WebXR ----------
let hitSource = null;
let floorSpace = null;
async function startAR() {
  sfx.unlock();
  $('ar').disabled = true;
  let session;
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      optionalFeatures: ['hit-test', 'local-floor', 'dom-overlay', 'depth-sensing'],
      depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
      domOverlay: { root: $('ui') },
    });
    session.addEventListener('end', () => {
      hitSource = floorSpace = null;
      setTimeout(goMenu); // after three.js has restored its own camera and size
    });
    session.addEventListener('select', () => { if (game.mode === 'hunt') grab(); });
    game.xr = true;
    clearElves();
    showWorld(false);
    circle.visible = shadowFloor.visible = false;
    // three.js only understands GPU depth and would throw every frame on ours, so hide the feature from it
    const features = [...(session.enabledFeatures ?? [])].filter((f) => f !== 'depth-sensing');
    Object.defineProperty(session, 'enabledFeatures', { value: features });
    resetDepth();
    await renderer.xr.setSession(session);
    Object.assign(floor, { wait: 0, steady: 0, known: false });
    setMode('place');
    say('Point at the floor and move the phone slowly. The elf is coming…', 1e9);
    // Both are helpers: without them the floor height is estimated instead.
    try {
      const viewer = await session.requestReferenceSpace('viewer');
      hitSource = await session.requestHitTestSource({ space: viewer });
    } catch (err) { console.warn('No hit test', err); }
    try { floorSpace = await session.requestReferenceSpace('local-floor'); } catch (err) { console.warn('No local-floor', err); }
  } catch (err) {
    console.error(err);
    if (session) await session.end().catch(() => {});
    else goMenu();
    $('arnote').textContent = `AR could not start (${err.message}). Check camera permission and that Google Play Services for AR is installed.`;
  } finally {
    $('ar').disabled = false;
  }
}

const FLOOR_WAIT = 3.5;     // seconds before settling for an estimated floor
const PHONE_HEIGHT = 1.35;  // metres, the last-resort guess
const floor = { wait: 0, steady: 0, known: false, y: 0 };
const hitMat = new THREE.Matrix4();
const up = new THREE.Vector3();
const hitPos = new THREE.Vector3();

// Lowest level surface under the middle of the screen, or null
function findFloor(frame) {
  if (!hitSource) return null;
  let best = null;
  for (const hit of frame.getHitTestResults(hitSource)) {
    const pose = hit.getPose(renderer.xr.getReferenceSpace());
    if (!pose) continue;
    hitMat.fromArray(pose.transform.matrix);
    up.setFromMatrixColumn(hitMat, 1);
    tmp.setFromMatrixPosition(hitMat);
    const drop = camPos.y - tmp.y;
    if (up.y > 0.8 && drop > 0.4 && drop < 2.5 && (!best || tmp.y < best.y)) best = hitPos.copy(tmp);
  }
  return best;
}

// Floor height when no surface was found: the phone's own estimate, else a typical holding height
function guessFloor(frame) {
  const pose = floorSpace && frame?.getPose(floorSpace, renderer.xr.getReferenceSpace());
  const y = pose?.transform.position.y;
  return y !== undefined && camPos.y - y > 0.7 && camPos.y - y < 2.2 ? y : camPos.y - PHONE_HEIGHT;
}

const lastView = { projection: new THREE.Matrix4(), pose: new THREE.Matrix4() };
const map = { scanT: 0, buildT: 0 };
// Without depth readings, all the elf can be given is an open patch around the start
const openArea = () => (!game.xr || depth.ready ? null : { x: arena.position.x, z: arena.position.z, r: radius });
const redrawMap = () => rebuildMap(camPos.x, camPos.z, openArea());

function updateMap(dt) {
  // A corrected floor height makes every earlier reading wrong
  if (Math.abs(floor.y - nav.floorY) > 0.1) {
    resetMap(floor.y);
    seeFloorLine(camPos.x, camPos.z, real.x + arena.position.x, real.z + arena.position.z);
  }
  if ((map.scanT -= dt) <= 0) { map.scanT = 0.12; scanRoom(depthAt, lastView.projection, lastView.pose); }
  if ((map.buildT -= dt) <= 0) { map.buildT = 0.3; redrawMap(); }
}

// Finds clear floor in front of the player for the elf to stand on
function placeArena(y, spot) {
  const f = facing();
  const far = spot ? clamp(Math.hypot(spot.x - camPos.x, spot.z - camPos.z), 1.4, 2.2) : 1.7;
  if (game.mode === 'place') resetMap(y);
  for (let i = 0; i < 3; i++) scanRoom(depthAt, lastView.projection, lastView.pose);
  redrawMap();
  let found = false;
  for (const d of [far, 1.4, 1.1, 0.9, 0.7]) {
    arena.position.set(camPos.x + f.x * d, y, camPos.z + f.z * d);
    arena.updateMatrixWorld(true);
    if ((found = !hidden({ x: 0, z: 0 }) && !isSolid(arena.position.x, arena.position.z))) break;
  }
  if (!found) {
    const s = nearestSpot(camPos.x + f.x, camPos.z + f.z, 2);
    if (s) arena.position.set(s.x, y, s.z);
    arena.updateMatrixWorld(true);
  }
  seeFloorLine(camPos.x, camPos.z, arena.position.x, arena.position.z);
  redrawMap();
  floor.y = y;
  reticle.visible = false;
  readPlayer();
}
function updatePlacement(dt, frame) {
  if (!frame.getViewerPose(renderer.xr.getReferenceSpace())) return; // tracking not started
  floor.wait += dt;
  const hit = findFloor(frame);
  reticle.visible = !!hit;
  if (hit) reticle.position.copy(hit);
  floor.steady = hit ? floor.steady + dt : 0;
  if (floor.steady > 0.5) {
    floor.known = true;
    placeArena(hit.y, hit);
    startHunt();
  } else if (floor.wait > FLOOR_WAIT) {
    placeArena(guessFloor(frame));
    startHunt();
  }
}

// Keep looking during the hunt, so a guessed floor gets corrected
function refineFloor(dt, frame) {
  const hit = findFloor(frame);
  if (hit) {
    const diff = hit.y - floor.y;
    if (!floor.known) {
      if (camPos.y - hit.y > 0.8) { floor.y = hit.y; floor.known = true; }
    } else if (diff < 0.06) floor.y += diff * Math.min(1, dt * 3); // follow drift and lower finds, ignore furniture
  }
  arena.position.y += (floor.y - arena.position.y) * (1 - Math.exp(-dt * 6));
}

function bringHere() {
  if (game.mode !== 'hunt') return;
  placeArena(floor.y);
  all.filter((r) => r.active).forEach((r, i) => { // the real one is first in the list
    const p = i ? freeSpot() : { x: 0, z: 0 };
    const { stamina } = r;
    r.appear(p.x, p.z, r.cfg);
    r.stamina = stamina;
    r.hold = 1;
  });
  for (const m of prints) m.visible = false;
  waitForSight();
}

// UI taps must not double as a grab
for (const b of document.querySelectorAll('button')) b.addEventListener('beforexrselect', (e) => e.preventDefault());

(async () => {
  const btn = $('ar');
  const ok = navigator.xr && await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  btn.disabled = !ok;
  btn.textContent = ok ? 'Start in AR' : 'AR not available here';
  if (!ok) $('arnote').textContent = window.isSecureContext
    ? 'AR needs Chrome on an ARCore Android phone. You can still practise here.'
    : 'AR needs a secure address (https or localhost).';
})();

// ---------- Practice controls ----------
const look = { yaw: 0, pitch: -0.3 };
const keys = new Set();
let walking = false;
let drag = null;
const applyLook = () => camera.rotation.set(look.pitch, look.yaw, 0);
const practising = () => !game.xr && game.mode !== 'menu' && game.mode !== 'end';

$('ui').addEventListener('pointerdown', (e) => {
  if (!practising() || e.target.closest('button')) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
});
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  drag.x = e.clientX;
  drag.y = e.clientY;
  look.yaw += dx * 0.005;
  look.pitch = clamp(look.pitch + dy * 0.005, -1.3, 0.9);
});
addEventListener('pointerup', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.moved < 12) grab();
  drag = null;
});
addEventListener('pointercancel', () => { drag = null; walking = false; });
$('walk').addEventListener('pointerdown', () => { walking = true; });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) $('walk').addEventListener(ev, () => { walking = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  if (!practising()) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) grab(); }
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); walking = false; });

function updatePractice(dt) {
  const has = (...c) => c.some((k) => keys.has(k));
  look.yaw += ((has('ArrowLeft') ? 1 : 0) - (has('ArrowRight') ? 1 : 0)) * dt * 2.2;
  const f = (has('KeyW', 'ArrowUp') || walking ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
  const s = (has('KeyD') ? 1 : 0) - (has('KeyA') ? 1 : 0);
  const n = Math.hypot(f, s) || 1;
  const v = (1.5 * speedScale() * dt) / n;
  const nx = camera.position.x + (-Math.sin(look.yaw) * f + Math.cos(look.yaw) * s) * v;
  const nz = camera.position.z + (-Math.cos(look.yaw) * f - Math.sin(look.yaw) * s) * v;
  if (!isSolid(nx, camera.position.z)) camera.position.x = nx;
  if (!isSolid(camera.position.x, nz)) camera.position.z = nz;
  const r = Math.hypot(camera.position.x, camera.position.z);
  const max = radius * 2;
  if (r > max) { camera.position.x *= max / r; camera.position.z *= max / r; }
  applyLook();
}

// ---------- Buttons ----------
for (const b of $('sizes').children) {
  b.addEventListener('click', () => {
    radius = +b.dataset.r;
    for (const o of $('sizes').children) o.setAttribute('aria-pressed', o === b);
  });
}
const leave = () => { const s = renderer.xr.getSession(); if (s) s.end(); else goMenu(); };
$('ar').addEventListener('click', startAR);
$('bring').addEventListener('click', bringHere);
$('practice').addEventListener('click', startPractice);
$('quit').addEventListener('click', leave);
$('home').addEventListener('click', leave);
$('again').addEventListener('click', () => { if (!game.xr) startPractice(); else { placeArena(floor.y); startHunt(); } });

// ---------- Loop ----------
function resize() {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.fov = 62;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);

function updateHud(dt) {
  const t = Math.max(0, Math.ceil(game.time));
  $('time').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  $('time').classList.toggle('low', t <= 15);
  if (t < game.second && t <= 10 && t > 0) sfx.tick();
  game.second = t;
  const t0 = target();
  $('reach').classList.toggle('near', !!t0);
  $('reach').classList.toggle('open', !!t0?.open);
  if (game.cd <= 0) $('reach').classList.remove('miss');

  // Hints about hiding
  if (game.xr) {
    game.lost = real.active && !real.blinking && hidden(real) ? game.lost + dt : 0;
    if (game.lost > 1.2 && msgT <= 0) { say('It is hiding behind something. Go around!', 2); game.lost = -4; }
    if (!depth.ready && !game.told && HUNT_TIME - game.time > 8) {
      game.told = true;
      say('This phone is not measuring distances, so the elf cannot hide behind things.', 5);
    }
  }

  // Arrow points toward the nearest elf when none are on screen
  const vis = all.filter((r) => r.active);
  const seen = vis.some((r) => aimError(r) < 0.45);
  const show = !seen && vis.length > 0;
  $('arrow').hidden = !show;
  if (show) {
    vis.sort((a, b) => distTo(a) - distTo(b));
    const v = inView(vis[0], 0.7);
    const behind = v.z > 0;
    const a = behind ? (v.x >= 0 ? 0 : Math.PI) : Math.atan2(-v.y, v.x);
    $('arrow').style.transform = `rotate(${a}rad)`;
  }
}

function step(dt, frame) {
  const { mode } = game;
  if (mode === 'menu') {
    const t = performance.now() / 1000;
    const portrait = innerHeight > innerWidth;
    camera.position.set(Math.sin(t * 0.22) * 0.55, 1.05, portrait ? 2.0 : 1.75);
    camera.lookAt(0, portrait ? 0.42 : 0.5, 0);
  } else if (!game.xr && mode !== 'end') updatePractice(dt);
  readPlayer();
  if (game.xr && frame) {
    const vp = renderer.xr.getCamera().cameras[0]?.viewport;
    const view = frame.getViewerPose(renderer.xr.getReferenceSpace())?.views?.[0];
    const c = renderer.domElement;
    lastView.projection.fromArray(view?.projectionMatrix ?? camera.projectionMatrix.elements);
    lastView.pose.fromArray(view?.transform?.matrix ?? camera.matrixWorld.elements);
    updateDepth(frame, view, vp?.z || c.width, vp?.w || c.height);
    setOcclusion(mode !== 'place' && !game.waiting, dt, Math.max(0, ...all.filter((r) => r.active).map(blockedShare))); // always show it until it has been seen once
  }
  if (mode === 'place' && frame) updatePlacement(dt, frame);
  else if (game.xr && frame) { refineFloor(dt, frame); updateMap(dt); }
  else if (!game.xr && mode === 'hunt' && (map.buildT -= dt) <= 0) { map.buildT = 0.3; redrawMap(); }
  // Light and shadow follow the player, as the elf is no longer tied to one place
  shadowFloor.position.set(player.x, 0, player.z);
  sun.target.position.set(player.x, 0, player.z);
  sun.position.set(player.x + 2.5, 6, player.z + 2);

  if (mode === 'hunt' && game.waiting) checkSight();
  else if (mode === 'hunt') {
    game.time -= dt;
    game.cd -= dt;
    if (game.time <= 0) finish(false);
  } else if (mode === 'pause' && (game.pauseT -= dt) <= 0) game.next();

  for (const r of all) {
    if (mode === 'menu' || mode === 'end') { r.state = 'taunt'; r.stateT = 0; }
    r.update(dt, player, all);
  }
  updateMist(dt);
  for (const m of prints) if (m.visible && (m.material.opacity -= dt * 0.4) <= 0) m.visible = false;
  if ((msgT -= dt) <= 0) $('msg').textContent = '';
  if (game.mode === 'hunt') updateHud(dt);
}

let last = 0;
renderer.setAnimationLoop((now, frame) => {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  step(dt, frame);
  renderer.render(scene, camera);
});

goMenu();
if (new URLSearchParams(location.search).has('debug')) {
  window.alv = { nav, rocks, canWalk, isSolid, walkFromPlayer, inSight, lastView, depth, hidden, floor, arena, setMode, showWorld, fakeAR: (f) => { hitSource = {}; floorSpace = f; game.xr = true; }, game, real, decoys, all, camera, look, player, keys, step, grab, target, distTo, aimError, renderer, scene, THREE };
}
