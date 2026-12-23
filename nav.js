// A top-down map of the real room, built from the phone's depth readings.
// The elf may only walk on floor that has been seen, clear of obstacles, and reachable by the player.
// All coordinates are world metres on the floor plane (x, z).
import * as THREE from 'three';

const N = 200;          // cells per side
const C = 0.1;          // metres per cell
const HALF = (N * C) / 2;
const SIZE = N * N;
const BODY = 5;         // squared cells kept clear around the elf (about 0.22 m)
const BLOCK_AT = 3;     // readings before something counts as an obstacle
const CLEAR_AT = 1;

const solid = new Float32Array(SIZE);  // obstacle evidence
const top = new Float32Array(SIZE);    // obstacle height above the floor
const seen = new Uint8Array(SIZE);     // floor sightings
const blocked = new Uint8Array(SIZE);
const near = new Uint8Array(SIZE);     // blocked, or too close to something blocked
const walkable = new Uint8Array(SIZE);
const hitStamp = new Uint32Array(SIZE);
const carveStamp = new Uint32Array(SIZE);
const playerDist = new Float32Array(SIZE).fill(Infinity);
let stamp = 0;

export const nav = { floorY: 0, ox: 0, oz: 0, low: 0 }; // ox, oz: middle of the map; low: extra height ignored as uneven ground

const cell = (x, z) => {
  const i = Math.floor((x - nav.ox + HALF) / C);
  const j = Math.floor((z - nav.oz + HALF) / C);
  return i < 3 || j < 3 || i >= N - 3 || j >= N - 3 ? -1 : j * N + i;
};
const cx = (c) => ((c % N) + 0.5) * C - HALF + nav.ox;
const cz = (c) => (Math.floor(c / N) + 0.5) * C - HALF + nav.oz;

export function resetMap(floorY = 0, ox = 0, oz = 0) {
  Object.assign(nav, { ox, oz });
  for (const a of [solid, top, seen, blocked, near, walkable]) a.fill(0);
  playerDist.fill(Infinity);
  nav.floorY = floorY;
}

// Slide the map along so a long walk never leaves it
export function recentre(px, pz) {
  if (Math.hypot(px - nav.ox, pz - nav.oz) < 1.5) return;
  const di = Math.round((px - nav.ox) / C);
  const dj = Math.round((pz - nav.oz) / C);
  for (const a of [solid, top, seen, blocked]) {
    const old = a.slice();
    a.fill(0);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const u = i + di;
        const v = j + dj;
        if (u >= 0 && v >= 0 && u < N && v < N) a[j * N + i] = old[v * N + u];
      }
    }
  }
  nav.ox += di * C;
  nav.oz += dj * C;
}

export function seeFloor(x, z, r) {
  for (let a = -r; a <= r; a += C) {
    for (let b = -r; b <= r; b += C) {
      const c = a * a + b * b <= r * r ? cell(x + a, z + b) : -1;
      if (c >= 0) seen[c] = Math.max(seen[c], 2);
    }
  }
}

export function seeFloorLine(x0, z0, x1, z1) {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.1) || 1;
  for (let i = 0; i <= n; i++) seeFloor(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, 0.15);
}

export function addObstacle(x, z, r, height) {
  for (let a = -r; a <= r; a += C / 2) {
    for (let b = -r; b <= r; b += C / 2) {
      const c = a * a + b * b <= r * r ? cell(x + a, z + b) : -1;
      if (c >= 0) { solid[c] = 12; top[c] = height; }
    }
  }
}

const p = new THREE.Vector3();
const inv = new THREE.Matrix4();
// depthAt(x, y) gives metres for a normalised screen position, or 0 when unknown.
export function scanRoom(depthAt, projection, pose, weight = 1) {
  stamp++;
  inv.copy(projection).invert();
  const ox = pose.elements[12];
  const oy = pose.elements[13] - nav.floorY;
  const oz = pose.elements[14];
  for (let a = 0; a < 32; a++) {
    for (let b = 0; b < 56; b++) {
      const sx = (a + Math.random()) / 32;
      const sy = (b + Math.random()) / 56;
      const d = depthAt(sx, sy);
      if (d < 0.35 || d > 5) continue;
      p.set(sx * 2 - 1, 1 - sy * 2, 0.5).applyMatrix4(inv);
      p.multiplyScalar(-d / p.z).applyMatrix4(pose);
      const h = p.y - nav.floorY;
      const end = cell(p.x, p.z);

      // Anything this ray passed below the top of is no longer there (someone moved, or a bad reading)
      const len = Math.hypot(p.x - ox, p.z - oz);
      const stop = 1 - (0.25 + 0.05 * d) / (len || 1);
      for (let t = 0.3 / (len || 1); t < stop; t += C / len) {
        const c = cell(ox + (p.x - ox) * t, oz + (p.z - oz) * t);
        if (c < 0 || solid[c] <= 0 || carveStamp[c] === stamp) continue;
        if (oy + (h - oy) * t < top[c] - 0.12) {
          carveStamp[c] = stamp;
          solid[c] -= 0.25 * weight;
          if (solid[c] <= 0) solid[c] = top[c] = 0;
        }
      }
      if (end < 0) continue;
      if (h > 0.18 + nav.low + 0.04 * d && h < 1.7) {
        if (hitStamp[end] === stamp) { top[end] = Math.max(top[end], h); continue; }
        hitStamp[end] = stamp;
        solid[end] = Math.min(12, solid[end] + weight);
        top[end] = Math.max(top[end], h);
      } else if (h > -0.25 && h < 0.08 + 0.03 * d && seen[end] < 250) seen[end] += 1;
    }
  }
}

// openArea {x, z, r}: used when the phone cannot measure depth, so the elf still has somewhere to go.
export function rebuildMap(px, pz, openArea) {
  seeFloor(px, pz, 0.12); // only where they stand: furniture may be right beside them
  near.fill(0);
  for (let c = 0; c < SIZE; c++) {
    if (solid[c] >= BLOCK_AT) blocked[c] = 1;
    else if (solid[c] < CLEAR_AT) blocked[c] = 0;
    if (!blocked[c]) continue;
    for (let dj = -2; dj <= 2; dj++) {
      for (let di = -2; di <= 2; di++) {
        const n = c + dj * N + di;
        if (di * di + dj * dj <= BODY && n >= 0 && n < SIZE) near[n] = 1;
      }
    }
  }
  walkable.fill(0);
  for (let j = 3; j < N - 3; j++) {
    for (let i = 3; i < N - 3; i++) {
      const c = j * N + i;
      if (near[c]) continue;
      if (openArea?.soft) { // unseen floor may be crossed, but costs more (2) than floor that was seen (1)
        let k = 0;
        for (let dj = -N; dj <= N; dj += N) for (let di = -1; di <= 1; di++) k += seen[c + dj + di];
        walkable[c] = k >= 2 ? 1 : Math.hypot(cx(c) - openArea.x, cz(c) - openArea.z) < openArea.r ? 2 : 0;
        continue;
      }
      if (openArea) {
        walkable[c] = Math.hypot(cx(c) - openArea.x, cz(c) - openArea.z) < openArea.r ? 1 : 0;
        continue;
      }
      let n = 0;
      for (let dj = -N; dj <= N; dj += N) for (let di = -1; di <= 1; di++) n += seen[c + dj + di];
      walkable[c] = n >= 2 ? 1 : 0;
    }
  }
  // Everywhere the player could walk to
  playerDist.fill(Infinity);
  const seeds = [];
  for (let a = -0.6; a <= 0.6; a += C) {
    for (let b = -0.6; b <= 0.6; b += C) {
      const c = cell(px + a, pz + b);
      if (c >= 0 && walkable[c] && Math.hypot(a, b) <= 0.6) seeds.push([c, Math.hypot(a, b)]);
    }
  }
  spread(seeds, playerDist, null, null);
}

export const canWalk = (x, z) => { const c = cell(x, z); return c >= 0 && walkable[c] > 0; };
export const isSolid = (x, z) => { const c = cell(x, z); return c >= 0 && near[c] === 1; };
export const walkFromPlayer = (x, z) => { const c = cell(x, z); return c < 0 ? Infinity : playerDist[c]; };

// Nearest spot the player can also reach
export function nearestSpot(x, z, max) {
  let best = null;
  let bd = max;
  for (let a = -max; a <= max; a += C) {
    for (let b = -max; b <= max; b += C) {
      const d = Math.hypot(a, b);
      if (d >= bd) continue;
      const c = cell(x + a, z + b);
      if (c >= 0 && walkable[c] && playerDist[c] < Infinity) { bd = d; best = { x: cx(c), z: cz(c) }; }
    }
  }
  return best;
}

// Can someone standing at a see someone at b, over the obstacles between?
export function inSight(ax, az, bx, bz) {
  const len = Math.hypot(bx - ax, bz - az);
  for (let d = 0.2; d < len - 0.1; d += C / 2) {
    const c = cell(ax + ((bx - ax) * d) / len, az + ((bz - az) * d) / len);
    if (c >= 0 && blocked[c] && top[c] > 0.75) return false;
  }
  return true;
}

export function clearLine(ax, az, bx, bz) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (C / 2)) || 1;
  for (let i = 1; i <= n; i++) if (!canWalk(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
  return true;
}

// No known obstacle between two places, even if the floor there has not been seen
export function openLine(ax, az, bx, bz) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (C / 2)) || 1;
  for (let i = 1; i <= n; i++) if (isSolid(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
  return true;
}

// ---- Shortest paths ----
const heapC = [];
const heapD = [];
function push(c, d) {
  let i = heapC.length;
  while (i > 0) {
    const q = (i - 1) >> 1;
    if (heapD[q] <= d) break;
    heapC[i] = heapC[q]; heapD[i] = heapD[q]; i = q;
  }
  heapC[i] = c; heapD[i] = d;
}
function pop() {
  const c = heapC[0];
  const lc = heapC.pop();
  const ld = heapD.pop();
  const n = heapC.length;
  let i = 0;
  while (n) {
    let k = i * 2 + 1;
    if (k >= n) break;
    if (k + 1 < n && heapD[k + 1] < heapD[k]) k++;
    if (heapD[k] >= ld) break;
    heapC[i] = heapC[k]; heapD[i] = heapD[k]; i = k;
  }
  if (n) { heapC[i] = lc; heapD[i] = ld; }
  return c;
}
const STEPS = [[1, 1], [-1, 1], [N, 1], [-N, 1], [N + 1, 1.414], [N - 1, 1.414], [-N + 1, 1.414], [-N - 1, 1.414]];
function spread(seeds, dist, from, avoid, goal = -1) {
  heapC.length = heapD.length = 0;
  const order = [];
  const done = new Uint8Array(SIZE);
  for (const [c, d] of seeds) { dist[c] = d; push(c, d); }
  while (heapC.length) {
    const c = pop();
    if (done[c]) continue;
    done[c] = 1;
    order.push(c);
    if (c === goal) break;
    for (const [o, len] of STEPS) {
      const n = c + o;
      if (!walkable[n] || done[n]) continue;
      let cost = len * C * (walkable[n] === 2 ? 2 : 1);
      if (avoid) cost += Math.max(0, 1.1 - Math.hypot(cx(n) - avoid.x, cz(n) - avoid.z)) * 0.9;
      if (dist[c] + cost < dist[n]) { dist[n] = dist[c] + cost; if (from) from[n] = c; push(n, dist[n]); }
    }
  }
  return order;
}

const elfDist = new Float32Array(SIZE);
const elfFrom = new Int32Array(SIZE);
// Picks where to run: far from the player, preferably out of sight, by a path that avoids them.
// With show set it does the opposite and heads somewhere the player can see.
export function planEscape(x, z, player, range, others, goal, show) {
  const start = cell(x, z);
  if (start < 0 || !walkable[start]) return null;
  elfDist.fill(Infinity);
  const cells = spread([[start, 0]], elfDist, elfFrom, player);
  const score = (c) => {
    const gx = cx(c);
    const gz = cz(c);
    const away = Math.hypot(gx - player.x, gz - player.z);
    if (away > range || playerDist[c] === Infinity) return -Infinity;
    let s = Math.min(playerDist[c], 4) - elfDist[c] * 0.3;
    if (elfDist[c] > playerDist[c] * 1.2) s -= 1.5; // the player would get there first
    if (away > 0.9 && !inSight(player.x, player.z, gx, gz)) s += show ? -4 : 1.8;
    for (const o of others) s -= Math.max(0, 0.9 - Math.hypot(gx - o.x, gz - o.z)) * 2;
    return s;
  };
  let best = -1;
  let bs = -Infinity;
  if (goal) { // stick with the current plan unless something is clearly better
    const c = cell(goal.x, goal.z);
    if (c >= 0 && elfDist[c] < Infinity) { best = c; bs = score(c) + 0.6; }
  }
  for (let i = 0; i < 90; i++) {
    const c = cells[Math.floor(Math.random() * cells.length)];
    const s = score(c);
    if (s > bs) { bs = s; best = c; }
  }
  if (best < 0 || bs === -Infinity) return null;
  const path = [];
  for (let c = best; c !== start; c = elfFrom[c]) path.push({ x: cx(c), z: cz(c) });
  return path.reverse();
}

// A place to appear: reachable, not too near, away from the other elves
// roomy: metres of clear floor wanted all round it. least: never nearer to the player than this
export function pickSpot(player, range, others, far = 2.5, roomy = 0, least = 0) {
  const cells = [];
  for (let c = 0; c < SIZE; c++) if (playerDist[c] < Infinity) cells.push(c);
  let best = null;
  let bs = -Infinity;
  for (let i = 0; i < 80 && cells.length; i++) {
    const c = cells[Math.floor(Math.random() * cells.length)];
    const x = cx(c);
    const z = cz(c);
    const d = Math.hypot(x - player.x, z - player.z);
    if (d < least) continue;
    if (roomy) {
      if (walkable[c] !== 1) continue;
      let open = 0;
      for (let k = 0; k < 8; k++) if (canWalk(x + Math.sin(k * 0.785) * roomy, z + Math.cos(k * 0.785) * roomy)) open++;
      if (open < 8) continue;
    }
    let s = Math.min(d, far) + Math.random() * 0.6 - (d > range ? 5 : 0);
    for (const o of others) s -= Math.max(0, 1 - Math.hypot(x - o.x, z - o.z)) * 3;
    if (s > bs) { bs = s; best = { x, z }; }
  }
  return best;
}

// Next point on the shortest way to the player, or null when there is none
export function towardPlayer(x, z) {
  let c = cell(x, z);
  if (c < 0 || playerDist[c] === Infinity) return null;
  let best = null;
  for (let k = 0; k < 14; k++) {
    let n = c;
    for (const [o] of STEPS) if (playerDist[c + o] < playerDist[n]) n = c + o;
    if (n === c) break;
    c = n;
    if (best && !clearLine(x, z, cx(c), cz(c))) break;
    best = { x: cx(c), z: cz(c) };
  }
  return best;
}

// Shortest way between two places, as a list of points
export function pathTo(x, z, tx, tz) {
  const start = cell(x, z);
  let goal = cell(tx, tz);
  if (goal < 0 || !walkable[goal]) { const s = nearestSpot(tx, tz, 0.6); goal = s ? cell(s.x, s.z) : -1; }
  if (start < 0 || goal < 0 || !walkable[start]) return null;
  elfDist.fill(Infinity);
  spread([[start, 0]], elfDist, elfFrom, null, goal);
  if (elfDist[goal] === Infinity) return null;
  const path = [];
  for (let c = goal; c !== start; c = elfFrom[c]) path.push({ x: cx(c), z: cz(c) });
  return path.reverse();
}
