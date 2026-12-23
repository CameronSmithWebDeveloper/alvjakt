// Varghund: zombies walk at you, your dog pins them down one at a time.
import * as THREE from 'three';
import { DogModel, ZombieModel } from './creatures.js?v=1';
import { depth, depthAt, isBehind, occlude, resetDepth, setOcclusion, updateDepth } from './occlusion.js?v=6';
import {
  addObstacle, canWalk, clearLine, isSolid, nav, nearestSpot, openLine, pathTo, pickSpot, rebuildMap, recentre, resetMap,
  scanRoom, seeFloor, seeFloorLine, towardPlayer, walkFromPlayer,
} from './nav.js?v=8';
import * as sfx from './sound.js?v=6';

// ---------- Tuning ----------
const LIVES = 3;
const NEW_EVERY = 10;       // seconds between zombies
const MOST = 12;            // so the phone keeps up
const TOUCH = 0.5;          // metres from phone to zombie
const GRACE = 6;            // seconds you cannot be touched again
const HOLD = 7;             // seconds the dog can keep one down
const TIRED = 2.5;          // seconds before the dog attacks again
const NEAREST = 1.8;        // metres: no zombie climbs out closer than this
const RISE = 1.6;             // seconds to climb out of the ground, harmless meanwhile
const INSIDE = { zombie: 0.42, dog: 1.9, far: 3.2, range: 5, guard: 6 };
const OUTSIDE = { zombie: 0.9, dog: 3.4, far: 5, range: 6, guard: 5.5 };

const $ = (id) => document.getElementById(id);
const { clamp } = THREE.MathUtils;
const rand = (a, b) => a + Math.random() * (b - a);
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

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
scene.add(new THREE.HemisphereLight(0xe9ecdf, 0x5f5a48, 2.1));
const sun = new THREE.DirectionalLight(0xffe6bd, 2.3);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 14 });
sun.shadow.bias = -0.002;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);
const shadowFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2),
  occlude(new THREE.ShadowMaterial({ opacity: 0.42 }), 0.25),
);
shadowFloor.receiveShadow = true;
scene.add(shadowFloor);

// Broken earth where a zombie climbs out
const earthTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.translate(128, 128);
  for (let i = 0; i < 420; i++) {
    const a = Math.random() * 7;
    const r = Math.pow(Math.random(), 0.7) * 104;
    const s = (1.15 - r / 104) * 17 + 2;
    g.fillStyle = `hsl(${26 + Math.random() * 12} ${20 + Math.random() * 16}% ${r < 46 ? 5 + Math.random() * 6 : 13 + Math.random() * 15}%)`;
    g.beginPath();
    g.ellipse(Math.cos(a) * r, Math.sin(a) * r, s, s * 0.7, a, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
const earthGeo = new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2);

// Clods thrown up while digging
const CLODS = 90;
const clods = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.028), occlude(new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1 }), 0.2), CLODS);
clods.frustumCulled = false;
scene.add(clods);
const clod = Array.from({ length: CLODS }, () => ({ p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3(), life: 0 }));
let clodI = 0;
function throwEarth(x, z, n) {
  for (let i = 0; i < n; i++) {
    const c = clod[(clodI = (clodI + 1) % CLODS)];
    const a = Math.random() * 7;
    c.p.set(x + Math.cos(a) * 0.16, floor.y, z + Math.sin(a) * 0.16);
    c.v.set(Math.cos(a) * rand(0.2, 0.9), rand(1, 2.4), Math.sin(a) * rand(0.2, 0.9));
    c.life = 1.4;
  }
}
const cm = new THREE.Matrix4();
function updateEarth(dt) {
  clod.forEach((c, i) => {
    if (c.life > 0) {
      c.life -= dt;
      c.v.y -= 6.5 * dt;
      c.p.addScaledVector(c.v, dt);
      if (c.p.y < floor.y + 0.015) { c.p.y = floor.y + 0.015; c.v.set(0, 0, 0); }
    }
    const s = clamp(c.life * 2, 0, 1);
    clods.setMatrixAt(i, cm.makeScale(s, s, s).setPosition(c.p));
  });
  clods.instanceMatrix.needsUpdate = true;
}

// ---------- Practice world: a moor with standing stones ----------
const world = new THREE.Group();
scene.add(world);
const stones = [];
{
  const ground = new THREE.Mesh(new THREE.CircleGeometry(45, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6d6b4c, roughness: 1 }));
  ground.position.y = -0.01;
  world.add(ground);
  const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.03, 0.26, 4), new THREE.MeshStandardMaterial({ color: 0x8b8453, roughness: 1 }), 1500);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (let i = 0; i < 1500; i++) {
    const a = Math.random() * 7;
    const r = 1.2 + Math.sqrt(Math.random()) * 17;
    q.setFromEuler(new THREE.Euler(rand(-0.4, 0.4), 0, rand(-0.4, 0.4)));
    grass.setMatrixAt(i, m.compose(new THREE.Vector3(Math.cos(a) * r, 0.07, Math.sin(a) * r), q, new THREE.Vector3(1, rand(0.5, 1.3), 1)));
  }
  world.add(grass);
  const mat = new THREE.MeshStandardMaterial({ color: 0x7c7f78, roughness: 1, flatShading: true });
  for (let i = 0; i < 26; i++) {
    const near = i < 9;
    const a = near ? (i / 9) * Math.PI * 2 + 0.35 : Math.random() * 7;
    const r = near ? 3 + (i % 3) * 1.1 : rand(10, 24);
    const h = near ? rand(1.3, 1.9) : rand(1.5, 4);
    const g = new THREE.BoxGeometry(0.62, h, 0.42, 2, 5, 2);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const t = p.getY(k) / h + 0.5;
      const n = Math.sin(p.getX(k) * 31 + p.getY(k) * 17 + p.getZ(k) * 23 + i) * 0.045;
      p.setXYZ(k, p.getX(k) * (1 - t * 0.38) + n, p.getY(k), p.getZ(k) * (1 - t * 0.3) + n);
    }
    g.computeVertexNormals();
    const s = new THREE.Mesh(g, mat);
    s.position.set(Math.sin(a) * r, h / 2 - 0.06, Math.cos(a) * r);
    s.rotation.set(rand(-0.07, 0.07), a, rand(-0.09, 0.09));
    s.castShadow = s.receiveShadow = true;
    world.add(s);
    if (near) stones.push({ x: s.position.x, z: s.position.z, h });
  }
}
const sky = new THREE.Color(0xa9aa97);
const haze = new THREE.Fog(0xa9aa97, 5, 24);
function showWorld(on) {
  world.visible = on;
  scene.background = on ? sky : null;
  scene.fog = on ? haze : null;
}

// ---------- Player ----------
const cam = new THREE.Vector3();
const camQ = new THREE.Quaternion();
const lastCam = new THREE.Vector3();
const eye = { y: 0, hold: 1.35, fresh: true };
const lastView = { projection: new THREE.Matrix4(), pose: new THREE.Matrix4() };
const floor = { y: 0, known: false, wait: 0, steady: 0 };
const game = { mode: 'menu', xr: false, out: false, time: 0, lives: LIVES, next: 0, grace: 0, meetT: 0, seenT: 0, cfg: INSIDE };

function facing() {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camQ);
  if (Math.hypot(f.x, f.z) < 0.25) f.set(0, 1, 0).applyQuaternion(camQ); // phone aimed straight down
  f.y = 0;
  return f.normalize();
}
const toView = (x, y, z) => new THREE.Vector3(x, y, z).sub(cam).applyQuaternion(camQ.clone().invert());
const distTo = (e) => Math.hypot(e.x - cam.x, e.z - cam.z);
const panOf = (e) => { const v = toView(e.x, floor.y + 0.8, e.z); return v.x / (v.length() || 1); };
const volOf = (e) => clamp(1.25 - distTo(e) * 0.17, 0.12, 1);
const offAxis = (e, h = 1) => { const v = toView(e.x, floor.y + h, e.z); return Math.acos(clamp(-v.z / v.length(), -1, 1)); };

function readPlayer(dt) {
  camera.getWorldPosition(cam);
  camera.getWorldQuaternion(camQ);
  if (eye.fresh) { lastCam.copy(cam); eye.y = cam.y; eye.fresh = false; }
  const dx = cam.x - lastCam.x;
  const dy = cam.y - lastCam.y;
  const dz = cam.z - lastCam.z;
  // The phone corrected its own position: bring everything along so nothing jumps
  if (game.xr && (Math.hypot(dx, dz) > Math.max(0.35, dt * 6) || Math.abs(dy) > 0.45)) {
    for (const e of [dog, ...zombies]) { e.x += dx; e.z += dz; e.path = null; if (e.earth) { e.earth.position.x += dx; e.earth.position.z += dz; } }
    nav.ox += dx;
    nav.oz += dz;
    floor.y += dy;
    nav.floorY += dy;
    eye.y += dy;
  }
  lastCam.copy(cam);
  eye.y += (cam.y - eye.y) * ease(2, dt);
}

// ---------- Shared movement ----------
// Slides along obstacles, never into them
// e.free: crossing floor the phone has not measured, so only known obstacles stop it
function move(e, dx, dz) {
  const { x, z } = e;
  if (e.push > 0) { e.x += dx; e.z += dz; return; } // see steer()
  const can = (a, b) => canWalk(a, b) || (e.free && !isSolid(a, b));
  if (can(x + dx, z + dz) || (!canWalk(x, z) && !isSolid(x + dx, z + dz))) { e.x += dx; e.z += dz; }
  else if (can(x + dx, z)) e.x += dx;
  else if (can(x, z + dz)) e.z += dz;
  else if (!canWalk(x, z)) { e.x += dx; e.z += dz; } // already inside something: let it out
  else { e.vel *= 0.5; e.thinkT = Math.min(e.thinkT ?? 0, 0.05); }
}
// Heads for someone when there is no measured way: straight at them, bending round known obstacles.
// The phone often sees obstacles that are not there, so after getting nowhere for a while it walks on regardless.
function steer(e, to, dt) {
  const d = Math.hypot(to.x - e.x, to.z - e.z);
  e.push = Math.max(0, (e.push ?? 0) - dt);
  if (!e.mark || (e.markT += dt) > 3) {
    if (e.mark && d > 0.8 && e.mark.d - d < 0.25 && Math.hypot(e.x - e.mark.x, e.z - e.mark.z) < 0.35) e.push = 1.6;
    e.mark = { x: e.x, z: e.z, d };
    e.markT = 0;
  }
  if (e.push > 0) return to;
  if (isSolid(e.x, e.z)) { // furniture was just noticed here: out by the nearest side
    const s = nearestSpot(e.x, e.z, 0.7);
    if (s) return s;
    e.push = 0.3;
    return to;
  }
  const a = Math.atan2(to.x - e.x, to.z - e.z);
  const reach = Math.min(0.5, d);
  e.bend ??= Math.random() < 0.5 ? 1 : -1;
  for (const off of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
    const b = a + off * e.bend;
    const x = e.x + Math.sin(b) * reach;
    const z = e.z + Math.cos(b) * reach;
    if (openLine(e.x, e.z, x, z)) { if (off < 0) e.bend *= -1; return { x, z }; }
  }
  return to;
}
// Turn toward a point (or away, or at the player) and walk
function walk(e, aim, speed, dt, turnRate = 7) {
  e.vel += ((aim ? speed : 0) - e.vel) * ease(8, dt);
  const to = aim ?? cam;
  const turn = wrap(Math.atan2(to.x - e.x, to.z - e.z) - e.heading);
  e.heading += turn * ease(turnRate, dt);
  if (e.vel > 0.02 && aim) {
    const v = e.vel * dt * Math.max(0.15, Math.cos(turn));
    move(e, Math.sin(e.heading) * v, Math.cos(e.heading) * v);
  }
}

// How much of a creature is behind real things, from points up (or along) its body
function blockedShare(points) {
  const r = points.map((p) => isBehind(toView(...p), lastView.projection)).filter((b) => b !== null);
  return r.length ? r.filter(Boolean).length / r.length : 0;
}

// ---------- Zombies ----------
class Zombie {
  constructor(i) {
    this.model = new ZombieModel(i);
    this.earth = new THREE.Mesh(earthGeo, occlude(new THREE.MeshBasicMaterial({ map: earthTex, transparent: true, opacity: 0, depthWrite: false }), 0.25));
    this.quick = [1, 0.85, 1.15, 0.95, 1.25][i % 5];
    this.x = this.z = this.heading = this.vel = 0;
    this.fall = 0;
    this.groanT = rand(1, 3);
    scene.add(this.model.root, this.earth);
    this.go('gone');
  }

  go(state) { this.state = state; this.t = 0; }
  get standing() { return this.state === 'walk' || this.state === 'stun' || this.state === 'lunge'; }
  caught() { if (game.mode === 'play' && game.grace <= 0) touched(this); }

  // Climbs out once, when it arrives, and never goes back down
  rise(spot) {
    Object.assign(this, spot, { vel: 0, fall: 0, push: 0, mark: null, lungeCd: 0 });
    this.heading = Math.atan2(cam.x - this.x, cam.z - this.z);
    this.model.gate.reset();
    this.earth.position.set(this.x, floor.y + 0.008, this.z);
    this.earth.rotation.y = Math.random() * 7;
    this.go('rise');
    sfx.dig(panOf(this), volOf(this));
  }

  // Knocked onto its back, in whichever direction there is room to lie
  knock() {
    if (this.standing) {
      let best = this.heading;
      for (let k = 0; k < 8; k++) {
        const a = this.heading + [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, Math.PI][k];
        const sx = Math.sin(a) * 0.8;
        const sz = Math.cos(a) * 0.8;
        if (clearLine(this.x, this.z, this.x + sx, this.z + sz) && clearLine(this.x, this.z, this.x - sx, this.z - sz)) { best = a; break; }
      }
      this.lie = best;
    }
    this.vel = 0;
    this.go('down');
    sfx.thud(panOf(this), volOf(this));
  }

  update(dt) {
    this.t += dt;
    const m = this.model;
    const d = distTo(this);
    let depthDown = 0;
    let flail = 0;
    let reach = 0;
    if (this.state === 'gone') { m.root.visible = false; this.earth.visible = false; return; }

    if (this.state === 'rise') {
      depthDown = 1 - clamp(this.t / RISE, 0, 1);
      if (Math.random() < dt * 9) throwEarth(this.x, this.z, 3);
      reach = 1;
      if (this.t > RISE) this.go('walk');
    } else if (this.state === 'down') {
      this.heading += wrap(this.lie - this.heading) * ease(12, dt);
      flail = 1;
      if (dog.prey !== this && this.t > 3.5) this.go('up');
    } else if (this.state === 'up') {
      if (this.t > 1.5) this.go('walk');
    } else if (this.state === 'stun') {
      walk(this, null, 0, dt);
      if (this.t > 5) this.go('walk'); // time for you to get past it
    } else if (this.state === 'lunge') {
      // Rears back for a moment, then throws itself where you were standing: step aside and it misses
      reach = 1;
      const wind = 0.45;
      if (this.t < wind) {
        this.vel = 0;
        this.heading += wrap(Math.atan2(cam.x - this.x, cam.z - this.z) - this.heading) * ease(8, dt);
      } else if (this.t < wind + 0.55) {
        this.vel = game.out ? 2.2 : 1.6;
        move(this, Math.sin(this.heading) * this.vel * dt, Math.cos(this.heading) * this.vel * dt);
      } else {
        this.vel = 0;
        reach = 0.3;
        if (this.t > wind + 1.5) { this.lungeCd = 1.2; this.go('walk'); }
      }
      if (d < TOUCH) this.caught();
    } else {
      // Always coming for you: the shortest measured way if there is one, otherwise straight at you
      const way = d < 0.9 || this.push > 0 ? null : towardPlayer(this.x, this.z);
      let aim = way ?? steer(this, cam, dt);
      this.free = !way;
      if (way) this.mark = null;
      if (d < 0.3) aim = null;
      const hurry = 1 + clamp((d - 3) / 3, 0, 1) * 1.1; // breaks into a run when you get far ahead
      walk(this, aim, game.cfg.zombie * this.quick * hurry * (game.out ? 1 + zombies.length * 0.04 : 1), dt, 5);
      if ((this.lungeCd -= dt) <= 0 && d < 1.15 && game.mode === 'play' && game.grace <= 0) {
        this.go('lunge');
        m.gape = 1.4;
        sfx.groan(panOf(this), 1);
      }
      // Shoulder each other aside
      for (const o of zombies) {
        const gap = Math.hypot(o.x - this.x, o.z - this.z);
        if (o !== this && o.state !== 'gone' && gap < 0.55 && gap > 0.001) move(this, ((this.x - o.x) / gap) * dt * 0.35, ((this.z - o.z) / gap) * dt * 0.35);
      }
      reach = clamp(2.4 - d, 0.25, 1);
      if ((this.groanT -= dt) <= 0) { this.groanT = rand(3.5, 8); m.gape = 1.1; sfx.groan(panOf(this), volOf(this)); }
      if (d < TOUCH) this.caught();
    }

    const lying = this.state === 'down';
    this.fall += clamp((lying ? 1 : 0) - this.fall, -dt / 1.4, dt * 4);
    const f = this.fall * this.fall * (3 - 2 * this.fall);
    const sx = Math.sin(this.heading);
    const sz = Math.cos(this.heading);
    m.root.visible = true;
    m.root.position.set(this.x + sx * 0.8 * f, floor.y + 0.14 * f - depthDown * 1.85, this.z + sz * 0.8 * f);
    m.root.rotation.set(-f * Math.PI / 2, this.heading, depthDown > 0 ? Math.sin(this.t * 7) * 0.05 : 0);
    m.ground.value = depthDown > 0 ? floor.y : -1e3;
    m.update(dt, this.vel, reach, flail * f);

    const e = this.earth;
    const digging = this.state === 'rise';
    e.material.opacity += clamp((digging ? 0.95 : 0) - e.material.opacity, -dt * 0.25, dt * 2);
    e.visible = e.material.opacity > 0.01;

    if (game.xr) {
      const y = floor.y;
      const pts = f > 0.5
        ? [-0.7, -0.35, 0, 0.35, 0.7].map((k) => [this.x + sx * k, y + 0.3, this.z + sz * k])
        : [0.45, 0.8, 1.1, 1.4, 1.65].filter((h) => h > depthDown * 1.85).map((h) => [this.x, y + h - depthDown * 1.85, this.z]);
      this.blocked = blockedShare(pts);
      m.gate.update(true, dt, this.blocked);
    } else m.gate.update(false, dt, 0);
  }
}
const pool = Array.from({ length: MOST }, (_, i) => new Zombie(i));
const zombies = []; // the ones in play

// Somewhere it can walk from, well away from you and the others. Always finds one: the game must never wait for the phone
function spawnSpot(self) {
  const { far, range } = game.cfg;
  const others = zombies.filter((z) => z !== self && z.state !== 'gone');
  const known = pickSpot(cam, range, others, far, 0.35, NEAREST) || pickSpot(cam, range, others, far, 0.2, 1.4);
  if (known) return known;
  // Little floor measured so far: take a line from you that nothing is known to block, on screen first
  const f = facing();
  for (const strict of [true, false]) {
    for (const r of [2.4, 2, 1.6, 1.3]) {
      for (const a of [0, 0.35, -0.35, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, 3.1]) {
        const x = cam.x + (f.x * Math.cos(a) - f.z * Math.sin(a)) * r;
        const z = cam.z + (f.z * Math.cos(a) + f.x * Math.sin(a)) * r;
        if (!openLine(cam.x, cam.z, x, z) || others.some((o) => Math.hypot(o.x - x, o.z - z) < 0.6)) continue;
        if (game.xr && [0.4, 1].some((h) => { const b = isBehind(toView(x, floor.y + h, z), lastView.projection); return b || (strict && b === null); })) continue;
        return { x, z };
      }
    }
  }
  return nearestSpot(cam.x + f.x * 1.6, cam.z + f.z * 1.6, 2) ?? { x: cam.x + f.x * 1.6, z: cam.z + f.z * 1.6 };
}
function addZombie() {
  if (zombies.length >= MOST) return;
  const z = pool[zombies.length];
  z.rise(spawnSpot(z));
  zombies.push(z);
  say(zombies.length === 1 ? 'A zombie! When it lunges, step aside. Tap it to send your dog.' : `Another one. ${zombies.length} zombies now.`, zombies.length === 1 ? 6 : 2.5);
}

// ---------- The dog ----------
const dog = {
  model: new DogModel(), x: 0, z: 0, heading: 0, vel: 0, state: 'guard', t: 0, thinkT: 0, path: null, prey: null, order: null, lostT: 0, soundT: 0, side: 1, shown: false,
};
scene.add(dog.model.root);
const dogGo = (state) => { dog.state = state; dog.t = 0; dog.path = null; dog.thinkT = 0; };

function pickPrey() {
  if (dog.order && !dog.order.standing) { if (dog.order.state !== 'rise' && dog.order.state !== 'up') dog.order = null; }
  if (dog.order?.standing) return dog.order;
  const near = (z) => Math.min(walkFromPlayer(z.x, z.z), 50 + distTo(z));
  return zombies.filter((z) => (z.state === 'walk' || z.state === 'lunge') && distTo(z) < game.cfg.guard).sort((a, b) => near(a) - near(b))[0] ?? null;
}

// Follow the planned way, cutting corners only where the line is clear
function followPath(e) {
  const { path } = e;
  if (!path?.length) return null;
  let i = Math.min(path.length, 14) - 1;
  while (i > 0 && !clearLine(e.x, e.z, path[i].x, path[i].z)) i--;
  if (i > 0) path.splice(0, i);
  if (Math.hypot(path[0].x - e.x, path[0].z - e.z) < 0.1) path.shift();
  return path[0] ?? null;
}

function letGo() { dog.prey = null; }

function updateDog(dt) {
  const m = dog.model;
  dog.t += dt;
  dog.thinkT -= dt;
  let pose = 'stand';
  let look = 0;

  if (dog.state === 'hold') {
    const z = dog.prey;
    // Front paws on its chest, standing at its side
    const cx = z.x - Math.sin(z.lie) * 0.36;
    const cz = z.z - Math.cos(z.lie) * 0.36;
    const px = Math.cos(z.lie) * dog.side;
    const pz = -Math.sin(z.lie) * dog.side;
    dog.x += (cx + px * 0.42 - dog.x) * ease(9, dt);
    dog.z += (cz + pz * 0.42 - dog.z) * ease(9, dt);
    dog.heading += wrap(Math.atan2(-px, -pz) - dog.heading) * ease(12, dt);
    dog.vel = 0;
    pose = 'hold';
    if ((dog.soundT -= dt) <= 0) { dog.soundT = rand(1.1, 2.2); sfx.growl(panOf(dog), volOf(dog)); }
    const called = dog.order && dog.order !== z && dog.order.standing;
    const left = distTo(z) > game.cfg.guard + 1; // you walked off: protecting you matters more
    if (dog.t > HOLD || called || left || z.state !== 'down') {
      z.t = 2.6; // it needs a moment to get up
      letGo();
      if (called) dogGo('chase');
      else if (left) dogGo('guard');
      else { sfx.whine(panOf(dog), volOf(dog)); dogGo('tired'); }
    }
  } else {
    // Left far behind: come back to your side
    dog.lostT = distTo(dog) > 7 ? dog.lostT + dt : 0;
    let target = null;
    let speed = game.cfg.dog;
    if (dog.state !== 'tired' && game.mode === 'play') {
      const prey = pickPrey();
      if (prey && dog.state !== 'chase') { dogGo('chase'); sfx.bark(panOf(dog), volOf(dog)); m.bite = 0.45; }
      if (!prey && dog.state === 'chase') dogGo('guard');
      target = prey;
    } else if (dog.state === 'tired' && dog.t > TIRED) dogGo('guard');

    if (target) {
      const gap = Math.hypot(target.x - dog.x, target.z - dog.z);
      if (gap < 0.6 || (gap < 1 && openLine(dog.x, dog.z, target.x, target.z))) {
        target.knock();
        const px = Math.cos(target.lie);
        const pz = -Math.sin(target.lie);
        dog.side = (dog.x - target.x) * px + (dog.z - target.z) * pz >= 0 ? 1 : -1;
        const bx = target.x + px * dog.side * 0.42;
        const bz = target.z + pz * dog.side * 0.42;
        if (!canWalk(bx, bz) && canWalk(target.x - px * dog.side * 0.42, target.z - pz * dog.side * 0.42)) dog.side *= -1;
        dog.prey = target;
        if (dog.order === target) dog.order = null;
        dogGo('hold');
        m.leap = 1;
        dog.soundT = 0;
        navigator.vibrate?.(25);
      }
    } else { // wait a little ahead of you, off to one side
      const f = facing();
      target = { x: cam.x + f.x * 1.1 - f.z * 0.55, z: cam.z + f.z * 1.1 + f.x * 0.55 };
      if (Math.hypot(target.x - dog.x, target.z - dog.z) < (dog.vel > 0.1 ? 0.25 : 1)) target = null;
      speed = distTo(dog) > 3 ? game.cfg.dog : dog.state === 'tired' ? 0.8 : game.cfg.dog * 0.6;
    }
    if (dog.state !== 'hold') {
      let aim = null;
      if (target) {
        if (dog.thinkT <= 0) { dog.thinkT = 0.3; dog.path = pathTo(dog.x, dog.z, target.x, target.z); }
        aim = dog.push > 0 ? null : followPath(dog);
        dog.free = !aim;
        if (aim) dog.mark = null;
        else aim = steer(dog, target, dt);
      }
      walk(dog, aim, speed, dt, 10);
      if (!aim && dog.vel < 0.15) pose = dog.state === 'guard' ? 'sit' : 'stand';
      if (dog.lostT > 2) dog.shown = false;
      if (!dog.shown && m.gone.value > 0.98) {
        const f = facing();
        const s = nearestSpot(cam.x + f.x * 1.2, cam.z + f.z * 1.2, 1.5) ?? { x: cam.x + f.x * 1.2, z: cam.z + f.z * 1.2 };
        Object.assign(dog, s, { shown: true, lostT: 0, path: null });
      }
      // Never stand on your feet
      const d = distTo(dog);
      if (d < 0.5 && d > 0.01) move(dog, ((dog.x - cam.x) / d) * dt * 1.2, ((dog.z - cam.z) / d) * dt * 1.2);
      look = clamp(wrap(Math.atan2(cam.x - dog.x, cam.z - dog.z) - dog.heading), -1.1, 1.1) * (aim ? 0 : 1);
    }
  }
  m.gone.value += clamp((dog.shown ? 0 : 1) - m.gone.value, -dt * 2, dt * 2);
  m.root.visible = m.gone.value < 0.99;
  m.root.position.set(dog.x, floor.y, dog.z);
  m.root.rotation.y = dog.heading;
  m.update(dt, dog.vel, pose, look);
  if (game.xr) {
    dog.blocked = blockedShare([[0, 0.3], [0, 0.5], [0.2, 0.55], [-0.2, 0.45], [0.3, 0.7]].map(([k, h]) => [dog.x + Math.sin(dog.heading) * k, floor.y + h, dog.z + Math.cos(dog.heading) * k]));
    m.gate.update(game.mode !== 'meet', dt, dog.blocked);
  } else m.gate.update(false, dt, 0);
}

// Tap a zombie to send the dog. dir: the tapped direction in the world
function sendDog(dir) {
  if (game.mode !== 'play') return null;
  let best = null;
  let err = 0.32;
  for (const z of zombies) {
    if (z.state === 'gone' || z === dog.prey) continue;
    for (const h of [0.3, 0.8, 1.3, 1.6]) {
      const a = new THREE.Vector3(z.x, floor.y + h, z.z).sub(cam).normalize().angleTo(dir);
      if (a < err) { err = a; best = z; }
    }
  }
  if (!best) return null;
  dog.order = best;
  sfx.bark(panOf(dog), 0.7);
  dog.model.bite = 0.45;
  navigator.vibrate?.(15);
  say(dog.state === 'tired' ? 'Your dog is catching its breath, then it will go.' : 'Get it!', 1.4);
  return best;
}

// ---------- Game flow ----------
let msgT = 0;
function say(text, secs = 2.5) { $('msg').textContent = text; msgT = secs; }
function setMode(m) {
  game.mode = m;
  $('menu').hidden = m !== 'menu';
  $('end').hidden = m !== 'end';
  $('hud').hidden = m === 'menu' || m === 'end';
  $('walk').hidden = game.xr;
  $('next').hidden = m !== 'play';
  $('arrow').hidden = true;
}
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 21C5 15 2.500 11.500 2.500 7.800A5 5 0 0 1 12 5.600a5 5 0 0 1 9.500 2.200C21.500 11.500 19 15 12 21z"/></svg>';
$('lives').innerHTML = HEART.repeat(LIVES);
function showLives() {
  [...$('lives').children].forEach((s, i) => s.classList.toggle('gone', i >= game.lives));
  $('lives').setAttribute('aria-label', `${game.lives} lives left`);
}
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function clearAll() {
  for (const z of pool) { z.go('gone'); z.earth.material.opacity = 0; z.update(0); }
  zombies.length = 0;
  Object.assign(dog, { prey: null, order: null, lostT: 0, vel: 0 });
  dogGo('guard');
  $('hurt').style.opacity = 0;
}

function begin() {
  Object.assign(game, { time: 0, lives: LIVES, next: NEW_EVERY, grace: 0 });
  showLives();
  setMode('play');
  addZombie();
}

// The dog comes first, so you know where the floor is before anything attacks
function meetDog() {
  clearAll();
  const f = facing();
  const s = [1.6, 1.3, 1, 2].map((d) => ({ x: cam.x + f.x * d, z: cam.z + f.z * d })).find((p) => openLine(cam.x, cam.z, p.x, p.z)
    && !(game.xr && [0.15, 0.5].some((h) => isBehind(toView(p.x, floor.y + h, p.z), lastView.projection))))
    ?? nearestSpot(cam.x + f.x, cam.z + f.z, 2) ?? { x: cam.x + f.x * 1.2, z: cam.z + f.z * 1.2 };
  if (game.xr) seeFloorLine(cam.x, cam.z, s.x, s.z);
  redrawMap();
  Object.assign(dog, s, { shown: true, heading: Math.atan2(cam.x - s.x, cam.z - s.z) });
  dog.model.gone.value = 1;
  Object.assign(game, { meetT: 0, seenT: 0 });
  setMode('meet');
  showLives();
  say(game.xr ? 'Raise your phone slowly and find your dog.' : 'This is your dog. It will protect you.', 1e9);
  sfx.bark();
}

function touched(z) {
  game.lives--;
  game.grace = GRACE;
  showLives();
  sfx.hurt();
  navigator.vibrate?.([120, 60, 200]);
  $('hurt').style.opacity = 1;
  z.knock();
  z.t = -2.5; // the one that got you stays down longest
  for (const o of zombies) if (o !== z && (o.state === 'walk' || o.state === 'lunge') && distTo(o) < 2.5) o.go('stun');
  if (game.lives <= 0) return finish();
  say(game.lives === 1 ? 'Touched! Last life. Get away!' : `Touched! ${game.lives} lives left. Get away!`, 3);
}

function finish() {
  sfx.lose();
  const key = `varghund-${game.out ? 'out' : 'in'}`;
  let best = 0;
  try { best = +(localStorage.getItem(key) || 0); if (game.time > best) localStorage.setItem(key, game.time); } catch { /* storage blocked */ }
  $('endText').textContent = `You lasted ${clock(game.time)} against ${zombies.length} zombie${zombies.length > 1 ? 's' : ''}. `
    + (game.time > best ? 'That is your best yet.' : `Your best is ${clock(best)}.`);
  setMode('end');
}

function goMenu() {
  Object.assign(game, { xr: false, cfg: INSIDE });
  Object.assign(eye, { fresh: true });
  resetDepth();
  showWorld(true);
  clearAll();
  Object.assign(floor, { y: 0, known: false });
  layMoor();
  // A still scene behind the menu
  Object.assign(dog, { x: -0.34, z: 0.55, heading: 0.35, shown: true });
  dog.model.gone.value = 0;
  $('msg').textContent = '';
  setMode('menu');
  resize();
}

function layMoor() {
  nav.low = 0;
  resetMap(0);
  seeFloor(0, 0, 8.5);
  for (const s of stones) addObstacle(s.x, s.z, 0.36, s.h);
  rebuildMap(0, 0);
}

function startPractice() {
  sfx.unlock();
  Object.assign(game, { xr: false, cfg: game.out ? OUTSIDE : INSIDE });
  layMoor();
  Object.assign(look, { yaw: 0, pitch: -0.28 });
  camera.position.set(0, 1.5, 0);
  camera.rotation.set(look.pitch, look.yaw, 0);
  camera.updateMatrixWorld();
  eye.fresh = true;
  readPlayer(0);
  meetDog();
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
    session.addEventListener('end', () => { hitSource = floorSpace = null; setTimeout(goMenu); });
    session.addEventListener('select', (e) => {
      const pose = e.frame?.getPose(e.inputSource.targetRaySpace, renderer.xr.getReferenceSpace());
      const dir = new THREE.Vector3(0, 0, -1);
      if (pose) dir.transformDirection(new THREE.Matrix4().fromArray(pose.transform.matrix));
      else dir.applyQuaternion(camQ);
      sendDog(dir);
    });
    beginXR();
    // three.js only understands GPU depth and would throw every frame on ours, so hide the feature from it
    const features = [...(session.enabledFeatures ?? [])].filter((f) => f !== 'depth-sensing');
    Object.defineProperty(session, 'enabledFeatures', { value: features });
    await renderer.xr.setSession(session);
    try {
      hitSource = await session.requestHitTestSource({ space: await session.requestReferenceSpace('viewer') });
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
function beginXR() {
  Object.assign(game, { xr: true, cfg: game.out ? OUTSIDE : INSIDE });
  clearAll();
  dog.shown = false;
  dog.model.gone.value = 1;
  resetDepth();
  showWorld(false);
  eye.fresh = true;
  Object.assign(floor, { wait: 0, steady: 0, known: false });
  setMode('place');
  say('Point at the floor and move the phone slowly.', 1e9);
}

const hm = new THREE.Matrix4();
const up = new THREE.Vector3();
const pt = new THREE.Vector3();
// Lowest level surface under the middle of the screen, or null
function findFloor(frame) {
  if (!hitSource) return null;
  let best = null;
  for (const hit of frame.getHitTestResults(hitSource)) {
    const pose = hit.getPose(renderer.xr.getReferenceSpace());
    if (!pose) continue;
    hm.fromArray(pose.transform.matrix);
    up.setFromMatrixColumn(hm, 1);
    pt.setFromMatrixPosition(hm);
    const drop = cam.y - pt.y;
    if (up.y > 0.8 && drop > 0.4 && drop < 2.5 && (best === null || pt.y < best)) best = pt.y;
  }
  return best;
}
function guessFloor(frame) {
  const y = floorSpace && frame.getPose(floorSpace, renderer.xr.getReferenceSpace())?.transform.position.y;
  return typeof y === 'number' && cam.y - y > 0.7 && cam.y - y < 2.2 ? y : cam.y - 1.35;
}

const mapT = { scan: 0, build: 0 };
const start = { x: 0, z: 0 };
function openArea() {
  if (!game.xr) return null;
  if (game.out) return { x: cam.x, z: cam.z, r: 8 }; // everywhere, apart from obstacles it has seen
  return { x: cam.x, z: cam.z, r: depth.ready ? 5 : 3, soft: true };
}
function redrawMap() {
  seeFloor(cam.x, cam.z, 0.5); // the phone never sees the floor round your own feet; furniture it has seen still blocks
  rebuildMap(cam.x, cam.z, openArea());
}

function placeEverything(y) {
  floor.y = y;
  eye.hold = clamp(cam.y - y, 0.9, 1.8);
  nav.low = game.out ? 0.25 : 0.12;
  resetMap(y, cam.x, cam.z);
  for (let i = 0; i < 3; i++) scanRoom(depthAt, lastView.projection, lastView.pose);
  const f = facing();
  Object.assign(start, { x: cam.x + f.x * 1.2, z: cam.z + f.z * 1.2 });
  redrawMap();
  meetDog();
}

function updatePlacement(dt, frame) {
  floor.wait += dt;
  const y = findFloor(frame);
  floor.steady = y === null ? 0 : floor.steady + dt;
  if (floor.steady > 0.3) { floor.known = true; placeEverything(y); }
  else if (floor.wait > 2) placeEverything(guessFloor(frame));
}

// Keeps the floor height right: inside it is one level, outside it follows the ground you walk on
function refineFloor(dt, frame) {
  const y = findFloor(frame);
  if (game.out) {
    if (y !== null) eye.hold += clamp(cam.y - y - eye.hold, -0.4, 0.4) * ease(0.8, dt);
    eye.hold = clamp(eye.hold, 0.9, 1.8);
    floor.y += (eye.y - eye.hold - floor.y) * ease(2, dt);
    nav.floorY = floor.y;
    return;
  }
  if (y === null) return;
  const diff = y - floor.y;
  if (!floor.known) { if (cam.y - y > 0.8) floor.known = true; else return; floor.y = y; }
  else if (diff < 0.06) { floor.y += diff * ease(3, dt); floor.high = 0; } // follow drift and lower finds, ignore furniture
  else if (cam.y - y > 1.15 && (floor.high = (floor.high ?? 0) + dt) > 1.2) floor.y += diff * ease(3, dt); // it was set too low
}

function updateMap(dt) {
  if (game.unsure) {
    if ((mapT.build -= dt) <= 0) { mapT.build = 0.3; recentre(cam.x, cam.z); redrawMap(); }
    return;
  }
  if (!game.out && Math.abs(floor.y - nav.floorY) > 0.1) { // a corrected floor makes earlier readings wrong
    resetMap(floor.y, cam.x, cam.z);
    for (const e of [dog, ...zombies]) seeFloorLine(cam.x, cam.z, e.x, e.z);
  }
  if ((mapT.scan -= dt) <= 0) { mapT.scan = 0.12; scanRoom(depthAt, lastView.projection, lastView.pose); }
  if ((mapT.build -= dt) <= 0) { mapT.build = 0.3; recentre(cam.x, cam.z); redrawMap(); }
}

(async () => {
  const ok = navigator.xr && await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  $('ar').disabled = !ok;
  $('ar').textContent = ok ? 'Start in AR' : 'AR not available here';
  if (!ok) $('arnote').textContent = 'AR needs Chrome on an ARCore Android phone. You can still practise here.';
})();

// ---------- Controls ----------
for (const b of document.querySelectorAll('button')) b.addEventListener('beforexrselect', (e) => e.preventDefault());
for (const b of $('where').children) {
  b.addEventListener('click', () => {
    game.out = b.dataset.out === '1';
    for (const o of $('where').children) o.setAttribute('aria-pressed', o === b);
  });
}
const leave = () => { const s = renderer.xr.getSession(); if (s) s.end(); else goMenu(); };
$('ar').addEventListener('click', startAR);
$('practice').addEventListener('click', startPractice);
$('quit').addEventListener('click', leave);
$('home').addEventListener('click', leave);
$('again').addEventListener('click', () => { if (game.xr) meetDog(); else startPractice(); });

const look = { yaw: 0, pitch: -0.28 };
const keys = new Set();
let walking = false;
let drag = null;
const practising = () => !game.xr && (game.mode === 'play' || game.mode === 'meet');
$('ui').addEventListener('pointerdown', (e) => {
  if (practising() && !e.target.closest('button')) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
});
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  look.yaw += dx * 0.006;
  look.pitch = clamp(look.pitch + dy * 0.005, -1.3, 0.9);
  drag.x = e.clientX;
  drag.y = e.clientY;
});
const tapDir = (x, y) => new THREE.Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(camera).sub(cam).normalize();
addEventListener('pointerup', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.moved < 12) sendDog(tapDir(e.clientX, e.clientY));
  drag = null;
});
addEventListener('pointercancel', () => { drag = null; walking = false; });
$('walk').addEventListener('pointerdown', () => { walking = true; });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) $('walk').addEventListener(ev, () => { walking = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => { if (practising()) keys.add(e.code); });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); walking = false; });

function practiceWalk(dt) {
  const has = (...c) => c.some((k) => keys.has(k));
  look.yaw += ((has('ArrowLeft') ? 1 : 0) - (has('ArrowRight') ? 1 : 0)) * dt * 2.2;
  const f = (has('KeyW', 'ArrowUp') || walking ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
  const s = (has('KeyD') ? 1 : 0) - (has('KeyA') ? 1 : 0);
  const v = ((game.out ? 1.5 : 0.9) * dt) / (Math.hypot(f, s) || 1);
  const x = camera.position.x + (-Math.sin(look.yaw) * f + Math.cos(look.yaw) * s) * v;
  const z = camera.position.z + (-Math.cos(look.yaw) * f - Math.sin(look.yaw) * s) * v;
  if (Math.hypot(x, z) < 7.5) {
    if (!isSolid(x, camera.position.z)) camera.position.x = x;
    if (!isSolid(camera.position.x, z)) camera.position.z = z;
  }
  camera.rotation.set(look.pitch, look.yaw, 0);
}

// ---------- Loop ----------
function resize() {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.fov = 62;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);

// Points toward something off the screen
function pointAt(e, h) {
  const show = !!e && offAxis(e, h) > 0.5;
  $('arrow').hidden = !show;
  if (!show) return;
  const v = toView(e.x, floor.y + h, e.z);
  $('arrow').style.transform = `rotate(${v.z > 0 ? (v.x >= 0 ? 0 : Math.PI) : Math.atan2(-v.y, v.x)}rad)`;
}
function updateHud() {
  $('time').textContent = clock(game.time);
  $('next').textContent = zombies.length >= MOST ? `${MOST} zombies` : `Next zombie in ${Math.max(0, Math.ceil(game.next))}`;
  // Red arrow: the nearest danger you are not looking at
  const danger = zombies.filter((z) => z.standing || z.state === 'rise').sort((a, b) => distTo(a) - distTo(b))[0];
  pointAt(danger, 1);
}

let lostT = 0;
function step(dt, frame) {
  const { mode } = game;
  if (mode === 'menu') {
    const t = performance.now() / 1000;
    const tall = innerHeight > innerWidth;
    camera.position.set(Math.sin(t * 0.2) * 0.35, 1.0, tall ? 2.9 : 2.5);
    camera.lookAt(0, tall ? 0.25 : 0.45, 0);
    camera.updateMatrixWorld();
    readPlayer(dt);
    const z = pool[0];
    Object.assign(z, { x: 0.36, z: -0.75, heading: -0.15, vel: 0, fall: 0 });
    z.model.root.visible = true;
    z.model.root.position.set(z.x, 0, z.z);
    z.model.root.rotation.set(0, z.heading, 0);
    z.model.ground.value = -1e3;
    z.model.update(dt, 0, 0.8, 0);
    dog.model.root.visible = true;
    dog.model.root.position.set(dog.x, 0, dog.z);
    dog.model.root.rotation.y = dog.heading;
    dog.model.update(dt, 0, 'sit', 0);
  } else {
    if (game.xr) {
      const pose = frame?.getViewerPose(renderer.xr.getReferenceSpace());
      if (!pose) return; // the camera has not started yet
      // Phones are often briefly unsure of their position. Play on, just do not measure the room meanwhile
      game.unsure = !!pose.emulatedPosition;
      lostT = game.unsure ? lostT + dt : 0;
      if (lostT > 4 && msgT <= 0) { say('Point the phone at something with more detail.', 2); lostT = 0; }
      const view = pose.views?.[0];
      lastView.projection.fromArray(view?.projectionMatrix ?? camera.projectionMatrix.elements);
      lastView.pose.fromArray(view?.transform?.matrix ?? camera.matrixWorld.elements);
      const vp = renderer.xr.getCamera().cameras[0]?.viewport;
      updateDepth(frame, view, vp?.z || renderer.domElement.width, vp?.w || renderer.domElement.height);
    } else if (mode !== 'end') practiceWalk(dt);
    camera.updateMatrixWorld();
    readPlayer(dt);
    if (mode === 'place') { updatePlacement(dt, frame); if (game.mode === 'place') return; }
    else if (game.xr) { if (!game.unsure) refineFloor(dt, frame); updateMap(dt); }
    else if ((mapT.build -= dt) <= 0) { mapT.build = 0.3; redrawMap(); }

    if (game.mode === 'meet') {
      game.meetT += dt;
      pointAt(dog, 0.5);
      if (offAxis(dog, 0.5) < 0.42 && dog.model.gone.value < 0.3) game.seenT += dt;
      if (game.seenT > 0.8 || game.meetT > 3) begin();
    } else if (game.mode === 'play') {
      game.time += dt;
      game.grace -= dt;
      if ((game.next -= dt) <= 0) { game.next += NEW_EVERY; addZombie(); }
    }
    if (game.mode !== 'end') {
      updateDog(dt);
      for (const z of zombies) z.update(dt);
    }
    if (game.mode === 'play') updateHud();
    setOcclusion(true, dt, Math.max(0, dog.blocked ?? 0, ...zombies.map((z) => z.blocked ?? 0)));
  }
  updateEarth(dt);
  shadowFloor.position.set(cam.x, floor.y + 0.004, cam.z);
  sun.target.position.set(cam.x, floor.y, cam.z);
  sun.position.set(cam.x + 3, floor.y + 7, cam.z + 2.5);
  const h = $('hurt').style;
  if (+h.opacity > 0) h.opacity = Math.max(0, h.opacity - dt * 0.8);
  if ((msgT -= dt) <= 0) $('msg').textContent = '';
}

let last = 0;
renderer.setAnimationLoop((now, frame) => {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  // One bad frame must never stop the game: an error here would otherwise end the loop for good
  try { step(dt, frame); } catch (err) {
    console.error(err);
    if (!game.fault) { game.fault = true; say(`Something went wrong: ${err.message}`, 6); }
  }
  renderer.render(scene, camera);
});

goMenu();
if (new URLSearchParams(location.search).has('debug')) {
  window.dead = {
    THREE, game, dog, zombies, pool, camera, cam, look, scene, renderer, step, floor, nav, stones, keys, sendDog, distTo, offAxis, begin, setMode, isSolid, canWalk,
    fakeAR: (hits) => { hitSource = hits; beginXR(); },
  };
}
