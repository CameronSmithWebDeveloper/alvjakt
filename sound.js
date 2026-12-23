// All sound is synthesised, so there is nothing to download.
let ctx;
let out;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    out = ctx.createGain();
    out.gain.value = 0.6;
    out.connect(ctx.destination);
  }
  ctx.resume();
}

function note(freq, { at = 0, len = 0.3, vol = 0.2, type = 'sine', to = freq, pan = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  const p = ctx.createStereoPanner();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  p.pan.value = Math.max(-1, Math.min(1, pan));
  o.connect(g).connect(p).connect(out);
  o.start(t);
  o.stop(t + len + 0.05);
}

// Each takes pan (-1..1) and vol (0..1) so you can hear where the elf is.
export const step = (pan, vol) => {
  note(150, { len: 0.07, vol: 0.32 * vol, to: 60, pan });
  note(2300 + Math.random() * 900, { len: 0.16, vol: 0.055 * vol, pan });
};
// A foot in snow. Behind you it sounds duller, so you can tell where the elf is without looking.
let snowNoise;
export function crunch(pan, vol, behind) {
  if (!ctx) return;
  if (!snowNoise) {
    snowNoise = ctx.createBuffer(1, ctx.sampleRate * 0.25, ctx.sampleRate);
    const d = snowNoise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.35 ? 1 : 0.25);
  }
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  const p = ctx.createStereoPanner();
  src.buffer = snowNoise;
  src.playbackRate.value = 0.8 + Math.random() * 0.3;
  f.type = 'bandpass';
  f.frequency.value = behind ? 900 : 2200;
  f.Q.value = 0.8;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5 * vol + 0.0002, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  p.pan.value = Math.max(-1, Math.min(1, pan));
  src.connect(f).connect(g).connect(p).connect(out);
  src.start(t);
}
export const chime = (pan = 0) => [587.3, 880].forEach((f, i) => note(f, { at: i * 0.12, len: 0.8, vol: 0.1, type: 'triangle', pan }));
export const laugh = (pan = 0) =>
  [0, 1, 2, 3].forEach((i) => note(760 - i * 70, { at: i * 0.1, len: 0.1, vol: 0.13, type: 'triangle', to: 560 - i * 60, pan }));
export const vanish = (pan = 0) =>
  [1, 1.5, 2.02, 2.99].forEach((m, i) => note(420 * m, { at: i * 0.03, len: 0.7, vol: 0.07, to: 900 * m, pan }));
export const miss = () => note(240, { len: 0.16, vol: 0.14, to: 120, type: 'triangle' });
export const caught = () =>
  [293.7, 349.2, 440, 587.3].forEach((f, i) => note(f, { at: i * 0.09, len: 1.1, vol: 0.15, type: 'triangle' }));
export const win = () =>
  [293.7, 440, 587.3, 523.3, 587.3, 698.5, 880].forEach((f, i) => note(f, { at: i * 0.17, len: 1.3, vol: 0.15, type: 'triangle' }));
export const lose = () =>
  [440, 415.3, 349.2, 293.7].forEach((f, i) => note(f, { at: i * 0.24, len: 0.9, vol: 0.14, type: 'triangle' }));
export const tick = () => note(1100, { len: 0.05, vol: 0.09 });

// ---- Zombies and the dog ----
let hiss;
function rasp(at, len, vol, freq, pan, flutter = 0, q = 1.2) {
  if (!ctx) return;
  if (!hiss) {
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  const p = ctx.createStereoPanner();
  src.buffer = hiss;
  src.loop = true;
  Object.assign(f, { type: 'bandpass' });
  f.frequency.value = freq;
  f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + Math.min(0.03, len / 3));
  if (flutter) for (let k = 0.04; k < len - 0.05; k += 1 / flutter) g.gain.linearRampToValueAtTime(vol * (0.35 + Math.random() * 0.65), t + k);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  p.pan.value = Math.max(-1, Math.min(1, pan));
  src.connect(f).connect(g).connect(p).connect(out);
  src.start(t);
  src.stop(t + len + 0.05);
}
export function groan(pan, vol) {
  const f = 62 + Math.random() * 30;
  note(f * 1.3, { len: 1.3, vol: 0.16 * vol, type: 'sawtooth', to: f * 0.8, pan });
  note(f * 1.33, { len: 1.2, vol: 0.12 * vol, type: 'sawtooth', to: f * 0.83, pan });
  rasp(0, 1.3, 0.3 * vol, 420, pan, 16);
}
export function bark(pan = 0, vol = 1) {
  for (const at of [0, 0.24]) {
    note(420, { at, len: 0.13, vol: 0.22 * vol, type: 'sawtooth', to: 170, pan });
    rasp(at, 0.12, 0.5 * vol, 900, pan);
  }
}
export function growl(pan, vol) {
  note(88, { len: 0.8, vol: 0.13 * vol, type: 'sawtooth', to: 74, pan });
  rasp(0, 0.8, 0.45 * vol, 260, pan, 26);
}
export function whine(pan, vol) { note(900, { len: 0.35, vol: 0.09 * vol, type: 'triangle', to: 520, pan }); }
export function dig(pan, vol) { for (let i = 0; i < 5; i++) rasp(i * 0.28 + Math.random() * 0.1, 0.22, 0.4 * vol, 300 + Math.random() * 300, pan, 0, 0.6); }
export function hurt() { note(120, { len: 0.5, vol: 0.45, type: 'square', to: 40 }); rasp(0, 0.3, 0.7, 700, 0); }
export function thud(pan, vol) { note(95, { len: 0.22, vol: 0.4 * vol, to: 38, pan }); rasp(0, 0.12, 0.3 * vol, 240, pan); }
