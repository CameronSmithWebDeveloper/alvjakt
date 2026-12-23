// Vinteralv: an elf that follows you on a walk outdoors.
// It walks along the trail you leave, so it goes round every tree you went round,
// and it knows the ground height there because you have just stood on it.
import * as THREE from 'three';
import { Elf } from './elf.js?v=5';
import { depth, depthAt, hiding, isBehind, occlude, resetDepth, setOcclusion, setSlack, updateDepth } from './occlusion.js?v=5';
import * as sfx from './sound.js?v=5';

// ---------- Tuning ----------
const GAP_WALKING = 2.4;   // metres behind you on the move
const GAP_RESTING = 1.7;   // closer once you stop
const PERSONAL = 1.15;     // it steps aside inside this
const TOP_SPEED = 3.4;     // enough to catch up with a jogger
const LOST = 14;           // further than this, it takes a shortcut while you are not looking
const CRUMB = 0.25;        // spacing of the trail

const $ = (id) => document.getElementById(id);
const { clamp, lerp } = THREE.MathUtils;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

// ---------- Scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.02, 90);
camera.rotation.order = 'YXZ';
// Snow throws a lot of light back up
scene.add(new THREE.HemisphereLight(0xe8f2ff, 0xc9d6de, 2.6));
const sun = new THREE.DirectionalLight(0xfff1dc, 2);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 1, far: 12 });
sun.shadow.bias = -0.002;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const shadowPatch = new THREE.Mesh(
  new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2),
  occlude(new THREE.ShadowMaterial({ color: 0x14303f, opacity: 0.36 }), 0.3),
);
shadowPatch.receiveShadow = true;
scene.add(shadowPatch);

// Footprints pressed into the snow
const printTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.filter = 'blur(2px)';
  g.fillStyle = '#fff';
  g.beginPath(); g.ellipse(32, 22, 9, 15, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(32, 50, 6, 7, 0, 0, 7); g.fill();
  return new THREE.CanvasTexture(c);
})();
const printGeo = new THREE.PlaneGeometry(0.19, 0.23).rotateX(-Math.PI / 2);
const prints = Array.from({ length: 60 }, () => {
  const m = new THREE.Mesh(printGeo, occlude(new THREE.MeshBasicMaterial({
    map: printTex, color: 0x4f7488, transparent: true, opacity: 0, depthWrite: false,
  }), 0.3));
  m.visible = false;
  scene.add(m);
  return m;
});
let printI = 0;

// ---------- Practice world: snowy hills and spruces ----------
const world = new THREE.Group();
scene.add(world);
export const hill = (x, z) => 0.55 * Math.sin(x * 0.17) * Math.cos(z * 0.13) + 0.25 * Math.sin(z * 0.31 + 1) - 0.21;
export const trees = [];
{
  const g = new THREE.PlaneGeometry(160, 160, 160, 160).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, hill(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe9f1f5, roughness: 1 }));
  ground.receiveShadow = true;
  world.add(ground);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  while (trees.length < 420) {
    const x = (rnd() - 0.5) * 120;
    const z = (rnd() - 0.5) * 120;
    if (Math.hypot(x, z) < 5 || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.6)) continue;
    trees.push({ x, z, h: 0.9 + rnd() * 0.9 });
  }
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.2, 2.6, 7), new THREE.MeshStandardMaterial({ color: 0x4a3d35 }), trees.length);
  const green = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 8), new THREE.MeshStandardMaterial({ color: 0x31544d, flatShading: true }), trees.length * 3);
  const white = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 8), new THREE.MeshStandardMaterial({ color: 0xf2f7f9, flatShading: true }), trees.length * 3);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  trees.forEach((t, i) => {
    const y = hill(t.x, t.z);
    trunk.setMatrixAt(i, m.compose(v(t.x, y + 1.2, t.z), q, v(1, 1, 1)));
    for (let k = 0; k < 3; k++) {
      const w = (1.35 - k * 0.36) * t.h;
      const cy = y + 2.5 + k * 1.05 * t.h;
      green.setMatrixAt(i * 3 + k, m.compose(v(t.x, cy, t.z), q, v(w, 1.6 * t.h, w)));
      white.setMatrixAt(i * 3 + k, m.compose(v(t.x, cy + 0.3 * t.h, t.z), q, v(w * 0.72, 1.08 * t.h, w * 0.72)));
    }
  });
  for (const o of [trunk, green, white]) { o.frustumCulled = false; world.add(o); }
}
const sky = new THREE.Color(0xc3d4dc);
const haze = new THREE.Fog(0xc3d4dc, 9, 42);
function showWorld(on) {
  world.visible = on;
  shadowPatch.visible = !on; // the practice snow catches shadows itself
  scene.background = on ? sky : null;
  scene.fog = on ? haze : null;
}

// ---------- Player and trail ----------
const cam = new THREE.Vector3();
const camQ = new THREE.Quaternion();
const lastCam = new THREE.Vector3();
const lastView = { projection: new THREE.Matrix4(), pose: new THREE.Matrix4() };
const player = { speed: 0, still: 0, walked: 0, eyeY: 0, hold: 1.4, fresh: true };
const trail = []; // oldest first: {x, y, z}
let mode = 'menu'; // menu | start | walk
let xr = false;
let hideOn = true;

function facing() {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camQ);
  if (Math.hypot(f.x, f.z) < 0.25) f.set(0, 1, 0).applyQuaternion(camQ); // phone aimed straight down
  f.y = 0;
  return f.normalize();
}
const toView = (x, y, z) => new THREE.Vector3(x, y, z).sub(cam).applyQuaternion(camQ.clone().invert());

function shiftEverything(dx, dy, dz) {
  for (const t of trail) { t.x += dx; t.y += dy; t.z += dz; }
  elf.x += dx; elf.y += dy; elf.z += dz;
  if (elf.goal) { elf.goal.x += dx; elf.goal.z += dz; }
  for (const m of prints) { m.position.x += dx; m.position.y += dy; m.position.z += dz; }
  player.eyeY += dy;
}

function updatePlayer(dt) {
  camera.getWorldPosition(cam);
  camera.getWorldQuaternion(camQ);
  if (player.fresh) { lastCam.copy(cam); player.eyeY = cam.y; player.fresh = false; }
  const dx = cam.x - lastCam.x;
  const dz = cam.z - lastCam.z;
  const moved = Math.hypot(dx, dz);
  // The phone corrected its idea of where it is: move the whole scene along so nothing jumps
  if (moved > Math.max(0.35, dt * 6) || Math.abs(cam.y - lastCam.y) > 0.35) {
    shiftEverything(dx, cam.y - lastCam.y, dz);
  } else if (dt > 0) {
    player.speed += (moved / dt - player.speed) * ease(3, dt);
  }
  lastCam.copy(cam);
  player.still = player.speed < 0.3 ? player.still + dt : 0;
  player.eyeY += (cam.y - player.eyeY) * ease(3, dt); // smooths out the bounce of each step

  const end = trail.at(-1);
  const step = end ? Math.hypot(cam.x - end.x, cam.z - end.z) : Infinity;
  if (step > CRUMB) {
    if (end) player.walked += step;
    trail.push({ x: cam.x, y: player.eyeY - player.hold, z: cam.z });
    if (trail.length > 240) trail.shift();
  }
}

// A real ground reading: improves the trail height nearby, and how high you hold the phone
function noteGround(x, y, z, weight) {
  const d = Math.hypot(x - cam.x, z - cam.z);
  const drop = player.eyeY - y;
  if (d < 2 && drop > 0.9 && drop < 1.9) player.hold += (drop - player.hold) * weight * 0.25;
  for (const t of trail) {
    const n = Math.hypot(t.x - x, t.z - z);
    if (n < 0.6 && Math.abs(t.y - y) < 0.7) t.y += (y - t.y) * weight * (1 - n / 0.6);
  }
}

function groundAt(x, z) {
  let sum = 0;
  let total = 0;
  for (const t of trail) {
    const d = (t.x - x) ** 2 + (t.z - z) ** 2;
    const w = 1 / (d * d + 0.02);
    sum += t.y * w;
    total += w;
  }
  return total ? sum / total : player.eyeY - player.hold;
}

// ---------- The elf ----------
const model = new Elf();
model.root.scale.setScalar(1.12);
scene.add(model.root);
export const elf = {
  x: 0, y: 0, z: 0, heading: 0, vel: 0, state: 'follow', goal: null, t: 0, wave: 0, side: 1, stepAt: 0, shown: false, idle: 0,
};
const distance = () => Math.hypot(elf.x - cam.x, elf.z - cam.z);
function onScreen() {
  const v = toView(elf.x, elf.y + 0.8, elf.z);
  return v.z < 0 && Math.acos(clamp(-v.z / v.length(), -1, 1)) < 0.75;
}

// A clear place in front of you
function spotAhead() {
  const f = facing();
  for (const r of [2.1, 1.6]) {
    for (const a of [0, 0.4, -0.4, 0.8, -0.8]) {
      const x = cam.x + (f.x * Math.cos(a) - f.z * Math.sin(a)) * r;
      const z = cam.z + (f.z * Math.cos(a) + f.x * Math.sin(a)) * r;
      const y = groundAt(x, z);
      const blocked = xr
        ? [0.5, 1].some((h) => isBehind(toView(x, y + h, z), lastView.projection))
        : trees.some((t) => Math.hypot(t.x - x, t.z - z) < 0.6);
      if (!blocked) return { x, z };
    }
  }
  return { x: cam.x + f.x * 1.4, z: cam.z + f.z * 1.4 };
}

function callElf() {
  if (mode !== 'walk') return;
  elf.goal = spotAhead();
  elf.state = 'come';
  elf.t = 0;
  sfx.chime();
  say('It heard you.', 2);
}

// Next point to walk to while following
function followPoint() {
  const gap = player.still > 1.2 ? GAP_RESTING : GAP_WALKING;
  if (distance() <= gap || !trail.length) return null;
  // Latest part of the trail within reach of the elf; this also skips loops you walked
  let at = -1;
  let nearest = 0;
  let nd = Infinity;
  for (let i = trail.length - 1; i >= 0; i--) {
    const d = Math.hypot(trail[i].x - elf.x, trail[i].z - elf.z);
    if (at < 0 && d < 0.7) at = i;
    if (d < nd) { nd = d; nearest = i; }
  }
  if (at < 0) return trail[nearest];
  let i = Math.min(at + 2, trail.length - 1);
  // Never walk into the player
  while (i > at && Math.hypot(trail[i].x - cam.x, trail[i].z - cam.z) < PERSONAL) i--;
  return trail[i];
}

function updateElf(dt) {
  const d = distance();
  const toYou = Math.atan2(cam.x - elf.x, cam.z - elf.z);
  let aim = null;
  let want = 0;
  elf.t += dt;

  // Hopelessly behind: rejoin the trail behind you, but only where you cannot see it happen
  if (d > LOST && !onScreen() && trail.length > 12) {
    const f = facing();
    for (let i = trail.length - 1; i >= 0; i--) {
      const t = trail[i];
      const bx = t.x - cam.x;
      const bz = t.z - cam.z;
      if (Math.hypot(bx, bz) > 5 && bx * f.x + bz * f.z < 0) { Object.assign(elf, { x: t.x, y: t.y, z: t.z, state: 'follow' }); break; }
    }
  }

  if (elf.state === 'come') {
    aim = elf.goal;
    const left = Math.hypot(aim.x - elf.x, aim.z - elf.z);
    want = clamp(left * 1.8, 0.5, TOP_SPEED);
    if (left < 0.15) { elf.state = 'here'; elf.t = 0; elf.wave = 2.2; sfx.laugh(); aim = null; want = 0; }
    else if (elf.t > 12 || Math.hypot(aim.x - cam.x, aim.z - cam.z) > 4) elf.state = 'follow';
    // Curve round you rather than through you
    if (aim && d < PERSONAL + 0.25) {
      const side = Math.sin(Math.atan2(aim.x - elf.x, aim.z - elf.z) - toYou) >= 0 ? 1 : -1;
      const a = toYou + side * (d < PERSONAL ? 1.9 : 1.45);
      aim = { x: elf.x + Math.sin(a), z: elf.z + Math.cos(a) };
    }
  } else {
    if (elf.state === 'here' && d > 3) elf.state = 'follow';
    if (elf.state === 'follow') {
      aim = followPoint();
      if (aim) want = clamp((d - GAP_RESTING) * 1.3, 0.35, TOP_SPEED);
    }
    if (d < PERSONAL - 0.15 && player.speed > 0.25) { // you are walking at it: step off your line
      const f = facing();
      const s = (elf.x - cam.x) * f.z - (elf.z - cam.z) * f.x >= 0 ? 1 : -1;
      aim = { x: elf.x + f.z * s, z: elf.z - f.x * s };
      want = 1.4;
    }
  }

  elf.vel += (want - elf.vel) * ease(5, dt);
  const face = aim && elf.vel > 0.15 ? Math.atan2(aim.x - elf.x, aim.z - elf.z) : toYou;
  const turn = Math.atan2(Math.sin(face - elf.heading), Math.cos(face - elf.heading));
  elf.heading += turn * ease(aim ? 9 : 4, dt);
  if (aim && elf.vel > 0.02) {
    const v = elf.vel * dt * Math.max(0.2, Math.cos(turn));
    elf.x += Math.sin(elf.heading) * v;
    elf.z += Math.cos(elf.heading) * v;
  }
  if (!aim) elf.vel *= 1 - ease(6, dt);
  elf.y += (groundAt(elf.x, elf.z) - elf.y) * ease(6, dt);

  if (aim && elf.vel > 0.25 && (elf.stepAt += elf.vel * dt) > 0.4) {
    elf.stepAt = 0;
    elf.side *= -1;
    const m = prints[(printI = (printI + 1) % prints.length)];
    const s = elf.side * 0.065;
    m.position.set(elf.x + Math.cos(elf.heading) * s, elf.y + 0.012, elf.z - Math.sin(elf.heading) * s);
    m.rotation.y = elf.heading + Math.PI;
    m.material.opacity = 0.75;
    m.visible = true;
    const v = toView(elf.x, elf.y, elf.z);
    sfx.crunch(v.x / (v.length() || 1), clamp(1.25 - d * 0.14, 0.15, 1), v.z > 0);
  }

  // Now and then it waves when you stop and look at it
  elf.idle = !aim && onScreen() ? elf.idle + dt : 0;
  if (elf.idle > 7) { elf.idle = 0; elf.wave = 2; }
  elf.wave = Math.max(0, elf.wave - dt);

  const dis = model.dissolve;
  dis.value += clamp((elf.shown ? 0 : 1) - dis.value, -dt * 1.2, dt * 2);
  model.root.visible = dis.value < 0.99;
  model.root.position.set(elf.x, elf.y, elf.z);
  model.root.rotation.y = elf.heading;
  const look = clamp(Math.atan2(Math.sin(toYou - elf.heading), Math.cos(toYou - elf.heading)), -1, 1);
  model.update(dt, aim ? elf.vel * 0.7 : 0, 0, look * 0.7);
  if (elf.wave > 0) {
    const k = Math.min(1, elf.wave * 3, (2.2 - elf.wave) * 4 + 0.1);
    const { shoulder, elbow } = model.arms[1];
    shoulder.rotation.x = lerp(shoulder.rotation.x, -2.75, k);
    elbow.rotation.x = lerp(elbow.rotation.x, -0.35, k);
    shoulder.rotation.z = 0.14 + k * (0.25 + Math.sin(elf.wave * 11) * 0.28);
  } else model.arms[1].shoulder.rotation.z = 0.14;

  shadowPatch.position.set(elf.x, elf.y + 0.006, elf.z);
  sun.target.position.set(elf.x, elf.y, elf.z);
  sun.position.set(elf.x + 2.4, elf.y + 5.5, elf.z + 2);
  for (const m of prints) if (m.visible && (m.material.opacity -= dt * 0.03) <= 0) m.visible = false;
}

// ---------- Ground readings from the phone ----------
let hitSource = null;
const hm = new THREE.Matrix4();
const up = new THREE.Vector3();
const pt = new THREE.Vector3();
const inv = new THREE.Matrix4();
let senseT = 0;
function senseGround(dt, frame) {
  if ((senseT -= dt) > 0) return;
  senseT = 0.1;
  if (hitSource) {
    let best = null;
    for (const hit of frame.getHitTestResults(hitSource)) {
      const pose = hit.getPose(renderer.xr.getReferenceSpace());
      if (!pose) continue;
      hm.fromArray(pose.transform.matrix);
      up.setFromMatrixColumn(hm, 1);
      pt.setFromMatrixPosition(hm);
      if (up.y > 0.75 && (!best || pt.y < best.y)) best = pt.clone();
    }
    if (best && best.distanceTo(cam) < 6) noteGround(best.x, best.y, best.z, 0.3);
  }
  if (!depth.ready || !onScreen()) return;
  // Snow just beside its feet, as measured by the phone
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
  for (const s of [-0.4, 0.4]) {
    const x = elf.x + right.x * s;
    const z = elf.z + right.z * s;
    pt.copy(toView(x, elf.y, z)).applyMatrix4(lastView.projection);
    const sx = pt.x * 0.5 + 0.5;
    const sy = 0.5 - pt.y * 0.5;
    if (sx < 0 || sx > 1 || sy < 0 || sy > 1) continue;
    const d = depthAt(sx, sy);
    if (d < 0.6 || d > 5) continue;
    pt.set(sx * 2 - 1, 1 - sy * 2, 0.5).applyMatrix4(inv.copy(lastView.projection).invert());
    pt.multiplyScalar(-d / pt.z).applyMatrix4(lastView.pose);
    if (Math.hypot(pt.x - x, pt.z - z) < 0.7) noteGround(pt.x, pt.y, pt.z, 0.12);
  }
}

// ---------- Flow ----------
let msgT = 0;
function say(text, secs = 3) { $('msg').textContent = text; msgT = secs; }
function setMode(m) {
  mode = m;
  $('menu').hidden = m !== 'menu';
  $('hud').hidden = m === 'menu';
  $('walk').hidden = xr;
  $('hide').hidden = !xr;
  $('call').disabled = m !== 'walk';
}

function clearWalk() {
  trail.length = 0;
  Object.assign(player, { speed: 0, still: 0, walked: 0, hold: 1.4, fresh: true });
  Object.assign(elf, { state: 'follow', goal: null, t: 0, vel: 0, wave: 0, idle: 0, shown: false });
  model.dissolve.value = 1;
  for (const m of prints) m.visible = false;
}

let startT = 0;
function meetElf() {
  const s = spotAhead();
  Object.assign(elf, { x: s.x, z: s.z, y: groundAt(s.x, s.z), state: 'here', shown: true, wave: 2.2, t: 0 });
  elf.heading = Math.atan2(cam.x - elf.x, cam.z - elf.z);
  setMode('walk');
  say('There it is! Walk on and it will follow you. Turn round to see it.', 7);
  sfx.chime();
}

function goMenu() {
  xr = false;
  resetDepth();
  clearWalk();
  showWorld(true);
  Object.assign(elf, { x: 0, z: 0, y: hill(0, 0), heading: 0, shown: true, state: 'here' });
  $('msg').textContent = '';
  setMode('menu');
  resize();
}

function startPractice() {
  sfx.unlock();
  clearWalk();
  xr = false;
  Object.assign(look, { yaw: 0, pitch: -0.25 });
  camera.position.set(0, hill(0, 0) + 1.45, 0);
  startT = 0;
  setMode('start');
}

async function startAR() {
  sfx.unlock();
  $('ar').disabled = true;
  let session;
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      optionalFeatures: ['hit-test', 'dom-overlay', 'depth-sensing'],
      depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
      domOverlay: { root: $('ui') },
    });
    session.addEventListener('end', () => { hitSource = null; setTimeout(goMenu); });
    clearWalk();
    resetDepth();
    setSlack(2.2); // snow is hard to measure, so only clear cases such as tree trunks may hide the elf
    xr = true;
    showWorld(false);
    // three.js only understands GPU depth and would throw every frame on ours, so hide the feature from it
    const features = [...(session.enabledFeatures ?? [])].filter((f) => f !== 'depth-sensing');
    Object.defineProperty(session, 'enabledFeatures', { value: features });
    await renderer.xr.setSession(session);
    startT = 0;
    setMode('start');
    say('Hold the phone up and move it slowly. The elf is coming…', 1e9);
    try {
      hitSource = await session.requestHitTestSource({ space: await session.requestReferenceSpace('viewer') });
    } catch (err) { console.warn('No hit test', err); }
  } catch (err) {
    console.error(err);
    if (session) await session.end().catch(() => {});
    else goMenu();
    $('arnote').textContent = `AR could not start (${err.message}). Check camera permission and that Google Play Services for AR is installed.`;
  } finally {
    $('ar').disabled = false;
  }
}

(async () => {
  const ok = navigator.xr && await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  $('ar').disabled = !ok;
  $('ar').textContent = ok ? 'Start the walk' : 'AR not available here';
  if (!ok) $('arnote').textContent = 'AR needs Chrome on an ARCore Android phone. You can still practise here.';
})();

// ---------- Controls ----------
const leave = () => { const s = renderer.xr.getSession(); if (s) s.end(); else goMenu(); };
$('ar').addEventListener('click', startAR);
$('practice').addEventListener('click', startPractice);
$('quit').addEventListener('click', leave);
$('call').addEventListener('click', callElf);
$('hide').addEventListener('click', () => {
  hideOn = !hideOn;
  $('hide').textContent = `Trees hide it: ${hideOn ? 'on' : 'off'}`;
  $('hide').setAttribute('aria-pressed', hideOn);
});

// For snow the phone cannot measure: nudge the elf up or down by hand
function nudge(dy) {
  player.hold -= dy;
  for (const t of trail) t.y += dy;
}
$('raise').addEventListener('click', () => nudge(0.06));
$('lower').addEventListener('click', () => nudge(-0.06));

const look = { yaw: 0, pitch: -0.25 };
const keys = new Set();
let walking = false;
let drag = null;
$('ui').addEventListener('pointerdown', (e) => { if (!xr && mode !== 'menu' && !e.target.closest('button')) drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  look.yaw += (e.clientX - drag.x) * 0.006;
  look.pitch = clamp(look.pitch + (e.clientY - drag.y) * 0.005, -1.3, 0.9);
  drag.x = e.clientX;
  drag.y = e.clientY;
});
addEventListener('pointerup', () => { drag = null; walking = false; });
addEventListener('pointercancel', () => { drag = null; walking = false; });
$('walk').addEventListener('pointerdown', () => { walking = true; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => { if (mode !== 'menu') keys.add(e.code); });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); walking = false; });

function practiceWalk(dt) {
  const has = (...c) => c.some((k) => keys.has(k));
  look.yaw += ((has('ArrowLeft') ? 1 : 0) - (has('ArrowRight') ? 1 : 0)) * dt * 2;
  const f = (has('KeyW', 'ArrowUp') || walking ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
  const s = (has('KeyD') ? 1 : 0) - (has('KeyA') ? 1 : 0);
  const v = (1.5 * dt) / (Math.hypot(f, s) || 1);
  const x = clamp(camera.position.x + (-Math.sin(look.yaw) * f + Math.cos(look.yaw) * s) * v, -55, 55);
  const z = clamp(camera.position.z + (-Math.cos(look.yaw) * f - Math.sin(look.yaw) * s) * v, -55, 55);
  if (!trees.some((t) => Math.hypot(t.x - x, t.z - z) < 0.5)) camera.position.set(x, 0, z);
  camera.position.y = hill(camera.position.x, camera.position.z) + 1.45;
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

let lostT = 0;
let unsure = false;
let fault = false;
function step(dt, frame) {
  if (mode === 'menu') {
    const t = performance.now() / 1000;
    camera.position.set(Math.sin(t * 0.2) * 0.6, elf.y + 1.1, innerHeight > innerWidth ? 2.3 : 1.9);
    camera.lookAt(0, elf.y + (innerHeight > innerWidth ? 0.5 : 0.6), 0);
    camera.getWorldPosition(cam);
    camera.getWorldQuaternion(camQ);
    trail.length = 0;
    trail.push({ x: 0, y: hill(0, 0), z: 0 });
    elf.state = 'here';
    updateElf(dt);
    return;
  }
  if (xr) {
    const pose = frame?.getViewerPose(renderer.xr.getReferenceSpace());
    if (!pose) return; // the camera has not started yet
    // Phones are often briefly unsure of their position. Carry on, just do not measure the ground meanwhile
    unsure = !!pose.emulatedPosition;
    lostT = unsure ? lostT + dt : 0;
    if (lostT > 4 && msgT <= 0) { say('Point the phone at trees or something with detail.', 2); lostT = 0; }
    const view = pose.views?.[0];
    lastView.projection.fromArray(view?.projectionMatrix ?? camera.projectionMatrix.elements);
    lastView.pose.fromArray(view?.transform?.matrix ?? camera.matrixWorld.elements);
    const vp = renderer.xr.getCamera().cameras[0]?.viewport;
    updateDepth(frame, view, vp?.z || renderer.domElement.width, vp?.w || renderer.domElement.height);
  } else practiceWalk(dt);

  updatePlayer(dt);
  if (xr && !unsure) senseGround(dt, frame);
  if (mode === 'start' && (startT += dt) > (xr ? 1.5 : 0.3)) meetElf();
  updateElf(dt);
  if (xr) {
    // Body points only: feet in snow give false readings
    const pts = [0.5, 0.75, 1.0, 1.25].map((h) => isBehind(toView(elf.x, elf.y + h, elf.z), lastView.projection)).filter((b) => b !== null);
    const share = pts.length ? pts.filter(Boolean).length / pts.length : 0;
    setOcclusion(hideOn && mode === 'walk' && elf.t > 1.5, dt, share);
  }
  $('dist').textContent = player.walked < 1000 ? `${Math.floor(player.walked)} m together` : `${(player.walked / 1000).toFixed(2)} km together`;
  if ((msgT -= dt) <= 0) $('msg').textContent = '';
}

let last = 0;
renderer.setAnimationLoop((now, frame) => {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  // One bad frame must never stop the game: an error here would otherwise end the loop for good
  try { step(dt, frame); } catch (err) {
    console.error(err);
    if (!fault) { fault = true; say(`Something went wrong: ${err.message}`, 6); }
  }
  renderer.render(scene, camera);
});

goMenu();
if (new URLSearchParams(location.search).has('debug')) {
  window.vin = {
    THREE, hiding, elf, player, trail, trees, hill, camera, scene, renderer, model, step, setMode, clearWalk, showWorld, callElf, look, setSlack,
    mode: () => mode, onScreen, distance, fakeAR: (hits) => { xr = true; hitSource = hits; startT = 0; },
  };
}
