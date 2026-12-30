// Bitrun game-character asset build.
// usage: node build.mjs <model.json> <outDir>
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import * as G from './geom.mjs';
import { GLB, png, quatX, quatZ, quatMul } from './glb.mjs';

const [, , modelPath, outDir] = process.argv;
await MeshoptSimplifier.ready;
fs.mkdirSync(outDir, { recursive: true });

// ---------- mechanism constants measured from the CAD (mm) ----------
const SH = 37.8031;            // servo shaft height in the CAD rest layout
const ECC = 3.512105;          // cam eccentricity
const PIN = [33.2005, 11.553]; // fixed guide bar (y,z) relative to the shaft axis
const TRACK = 156.4;           // distance between left and right leg stacks
const COM = [7.3, 3.2];        // centre of mass (y,z) relative to the shaft axis: estimate from typical part weights

const LEGS = [
  { name: 'leg_L_0', src: 'foot.right.0', x: 75.4862, zc: -3.54371, sign: -1, side: 'L' },
  { name: 'leg_L_1', src: 'foot.right.1', x: 81.4862, zc: 3.4805, sign: 1, side: 'L' },
  { name: 'leg_R_0', src: 'foot.left.0', x: -74.8751, zc: -3.54371, sign: -1, side: 'R' },
  { name: 'leg_R_1', src: 'foot.left.1', x: -80.8751, zc: 3.4805, sign: 1, side: 'R' }
];
const METAL = new Set(['192,192,192', '220,220,220', '184,134,11', '165,173,169', '198,198,198', '198,208,240']);
const UNLIT_LED = [53, 16, 20];

// ---------- 1. decode + split into connected pieces ----------
const groups = G.decodeModel(JSON.parse(fs.readFileSync(modelPath, 'utf8')));
const source = { triangles: 0, hiddenThreadTriangles: 0, springTriangles: 0, lineSensorTriangles: 0, lineSensorPieces: 0, groups: groups.length, orient: { islands: 0, closed: 0, flippedFaces: 0, invertedClosed: 0 } };
const pieces = []; // {node, mat, color:[r,g,b] sRGB, P, T, box, tag}
const batteries = [];
for (const g of groups) {
  source.triangles += g.idx.length / 3;
  const c = g.color.join(','), w = G.weld(g.pos, g.idx);
  if (g.part === 'body' && c === '170,170,170') { source.hiddenThreadTriangles += g.idx.length / 3; continue; } // M3 threads hidden inside the stand-offs
  for (const comp of G.components(w.P, w.T)) {
    const st = G.orient(comp.P, comp.T);
    for (const k of Object.keys(st)) source.orient[k] += st[k];
    const b = comp.box, piece = { ...comp, color: g.color, tag: '', srcTris: comp.T.length / 3 };
    // the line-tracer module (PCB, IR pair, pins and its screw) is left out of the game character; its acrylic bracket stays
    if (g.part === 'body' && b.min[0] >= 26 && b.max[0] <= 43 && b.min[1] >= 7 && b.max[1] <= 32 && b.min[2] >= 40 && b.max[2] <= 80) { source.lineSensorTriangles += comp.T.length / 3; source.lineSensorPieces++; continue; }
    if (g.part.startsWith('foot.')) { piece.node = LEGS.find(l => l.src === g.part).name; piece.mat = piece.node; } // one colour slot per leg plate
    else if (g.part.startsWith('rotor.')) {
      piece.node = g.part.includes('right') ? 'cam_L' : 'cam_R';
      piece.mat = g.part.endsWith('.acrylic') ? 'acrylic' : c === '128,128,128' ? 'plastic' : 'metal';
    } else {
      const lo = Math.min(Math.abs(b.min[0]), Math.abs(b.max[0])), hi = Math.max(Math.abs(b.min[0]), Math.abs(b.max[0])), oneSide = b.min[0] * b.max[0] > 0;
      const side = b.center[0] > 0 ? 'cam_L' : 'cam_R';
      const decagon = oneSide && lo >= 68.8 && hi <= 86.1 && b.size[1] > 50 && b.min[1] >= 9.3 && b.max[1] <= 66.3 && Math.abs(b.min[2]) <= 30.1 && Math.abs(b.max[2]) <= 30.1;
      if (decagon) { piece.node = side; piece.mat = g.part === 'body.acrylic' ? 'acrylic' : 'body'; piece.tag = 'decagon'; } // pin holes fit the rotor pins: these plates turn with the cam
      else if (c === '220,220,220') { piece.node = side; piece.mat = 'metal'; }
      else if (c === '255,255,255' && oneSide && lo >= 67 && hi <= 72.5) { piece.node = side; piece.mat = 'plastic'; }
      else if (c === '255,255,255' && b.size[0] > 40 && b.size[1] < 11 && b.size[2] < 11) { piece.mat = 'battery'; batteries.push(piece); }
      else {
        piece.node = 'chassis';
        piece.mat = g.part === 'body.acrylic' ? 'acrylic' : c === '0,153,153' ? 'body' : METAL.has(c) ? 'metal' : 'plastic';
        if (c === '215,217,220' && Math.max(...b.size) <= 17.2 && [...b.size].sort((x, y) => x - y)[1] <= 5.7) piece.mat = 'metal'; // screws and stand-offs
        if (c === '255,255,255' && Math.abs(b.center[0]) <= 8.6 && b.center[1] > 57 && b.center[1] < 75 && b.min[2] > 14.7 && b.max[2] < 15.6) { piece.color = UNLIT_LED; piece.tag = 'ledbox'; }
        if (c === '192,192,192' && comp.T.length / 3 >= 290) { piece.tag = 'spring'; source.springTriangles += comp.T.length / 3; }
      }
    }
    pieces.push(piece);
  }
}
batteries.sort((a, b) => b.box.center[1] - a.box.center[1]).forEach((p, i) => { p.node = 'battery_' + (i + 1); });

// ---------- 1b. gait: where the body settles for every cam angle (no physics engine) ----------
// Both plates of one side follow the cam; the body rests where its centre of mass is lowest
// without any point below the floor. Left and right are in phase here.
function hull2(pts) { // convex hull of [y,z] pairs (monotone chain)
  pts = [...pts].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (const p of pts.reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
function solveGait() {
  const yz = (piece, zc) => { const out = []; for (let i = 0; i < piece.P.length; i += 3) out.push([piece.P[i + 1] - SH, piece.P[i + 2] - zc]); return out; };
  const plates = LEGS.slice(0, 2).map(l => hull2(pieces.filter(p => p.node === l.name).flatMap(p => yz(p, l.zc))));
  const body = hull2(pieces.filter(p => p.node === 'chassis' || p.node.startsWith('battery_')).flatMap(p => yz(p, 0)));
  const pose = (k, psi) => { const s = LEGS[k].sign, cy = -s * ECC * Math.sin(psi), cz = s * ECC * Math.cos(psi), phi = Math.atan2(PIN[1] - cz, PIN[0] - cy); return { cy, cz, c: Math.cos(phi), s: Math.sin(phi) }; };
  const N = 720, A = 3001, pitch = new Float64Array(N), height = new Float64Array(N), stance = new Int8Array(N), refZ = [new Float64Array(N), new Float64Array(N)];
  for (let i = 0; i < N; i++) {
    const psi = i / N * 2 * Math.PI, sets = [body, ...[0, 1].map(k => { const q = pose(k, psi); return plates[k].map(([y, z]) => [q.cy + y * q.c - z * q.s, q.cz + y * q.s + z * q.c]); })];
    let bestCom = Infinity, bestA = 0, bestH = 0;
    for (let j = 0; j < A; j++) {
      const a = (-30 + j * 0.01) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a); let min = Infinity;
      for (const set of sets) for (const [y, z] of set) { const w = y * ca - z * sa; if (w < min) min = w; }
      const com = -min + COM[0] * ca - COM[1] * sa; if (com < bestCom) { bestCom = com; bestA = a; bestH = -min; }
    }
    pitch[i] = bestA; height[i] = bestH;
    const ca = Math.cos(bestA), sa = Math.sin(bestA), low = [1, 2].map(k => Math.min(...sets[k].map(([y, z]) => y * ca - z * sa)));
    stance[i] = low[0] <= low[1] ? 0 : 1;
    for (const k of [0, 1]) { const q = pose(k, psi), y = q.cy - SH * q.c, z = q.cz - SH * q.s; refZ[k][i] = y * sa + z * ca; } // bottom centre of plate k, world z relative to the shaft
  }
  const adv = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) { const j = (i + 1) % N, k = stance[i]; adv[i + 1] = adv[i] - (refZ[k][j] - refZ[k][i]); } // the standing plate does not slip
  const M = 72, step = N / M, pick = arr => Array.from({ length: M }, (_, m) => +arr[m * step].toFixed(6));
  return { footHull: plates.map(h => h.map(([y, z]) => [+y.toFixed(3), +z.toFixed(3)])), samples: M, strideMm: adv[N], pitchRad: pick(pitch), shaftHeightMm: pick(height).map(v => +v.toFixed(3)), advanceMm: pick(adv).map(v => +v.toFixed(3)), comEstimateMm: { y: COM[0], z: COM[1] },
    range: { pitchDeg: [Math.min(...pitch) * 180 / Math.PI, Math.max(...pitch) * 180 / Math.PI], shaftHeightMm: [Math.min(...height), Math.max(...height)] } };
}
const gait = solveGait();
const MEAN_PITCH = gait.pitchRad.reduce((a, b) => a + b, 0) / gait.pitchRad.length;

// ---------- 2. laser: fired from the micro:bit LED matrix (no extra weapon geometry) ----------
// The beam leaves the 25 LEDs and can be steered inside a cone around the robot's level forward axis.
const LASER = { socket: 'socket_laser', coneYawDeg: 40, conePitchDeg: [-25, 35], ledColumnsMm: [-8, -4, 0, 4, 8], ledSizeMm: [1.2, 2.1] };

// ---------- 3. rig ----------
const table = name => gait[name];
function sample(arr, psi) { const n = arr.length, u = ((psi / (2 * Math.PI)) % 1 + 1) % 1 * n, i = Math.floor(u) % n, f = u - Math.floor(u); return arr[i] * (1 - f) + arr[(i + 1) % n] * f; }
function legPose(sign, psi) { const cy = -sign * ECC * Math.sin(psi), cz = sign * ECC * Math.cos(psi); return { cy, cz, phi: Math.atan2(PIN[1] - cz, PIN[0] - cy) }; }
// Shaft height one side needs so that its lower plate just touches the floor at the given body pitch.
function sideHeight(psi, pitch) {
  const c = Math.cos(pitch), s = Math.sin(pitch); let min = Infinity;
  for (const k of [0, 1]) { const q = legPose(LEGS[k].sign, psi), cp = Math.cos(q.phi), sp = Math.sin(q.phi); for (const [y, z] of gait.footHull[k]) { const w = (q.cy + y * cp - z * sp) * c - (q.cz + y * sp + z * cp) * s; if (w < min) min = w; } }
  return -min;
}
function chassisPose(psiL, psiR, extraPitch = 0) { // pitch: mean of the two sides' settled pitch; height and roll: exact contact on both sides
  const pitch = (sample(table('pitchRad'), psiL) + sample(table('pitchRad'), psiR)) / 2 + extraPitch, hL = sideHeight(psiL, pitch), hR = sideHeight(psiR, pitch);
  return { h: (hL + hR) / 2, pitch, roll: Math.atan2(hL - hR, TRACK) };
}
// rest pose: double support, pitch closest to the mean
let PSI0 = 0, best = Infinity;
for (let i = 0; i < 720; i++) { const psi = i / 720 * 2 * Math.PI, d = Math.abs(sample(table('pitchRad'), psi) - MEAN_PITCH); if (psi < 0.8 && d < best) { best = d; PSI0 = psi; } }
const REST = chassisPose(PSI0, PSI0);

const NODE_ORIGIN = { chassis: [0, SH, 0], cam_L: [77, SH, 0], cam_R: [-77, SH, 0], face_led: [0, 66.3, 15.5] };
for (const l of LEGS) NODE_ORIGIN[l.name] = [l.x, SH, l.zc];
batteries.forEach(p => { NODE_ORIGIN[p.node] = p.box.center.slice(); });

const MATERIALS = {
  body: { name: 'M_Body', pbrMetallicRoughness: { baseColorFactor: [G.srgbToLinear(0), G.srgbToLinear(153), G.srgbToLinear(153), 1], metallicFactor: 0, roughnessFactor: 0.55 }, doubleSided: true },
  plastic: { name: 'M_Plastic', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.6 }, doubleSided: true },
  metal: { name: 'M_Metal', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.85, roughnessFactor: 0.35 }, doubleSided: true },
  acrylic: { name: 'M_Acrylic', pbrMetallicRoughness: { baseColorFactor: [0.92, 0.96, 0.95, 0.42], metallicFactor: 0, roughnessFactor: 0.1 }, alphaMode: 'BLEND' },
  battery: { name: 'M_Battery', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.1, roughnessFactor: 0.4 }, doubleSided: true },
  led: { name: 'M_LED', pbrMetallicRoughness: { baseColorFactor: [0.05, 0.012, 0.016, 1], metallicFactor: 0, roughnessFactor: 0.5 }, emissiveFactor: [1, 0.19, 0.22], emissiveTexture: { index: 0 }, doubleSided: true }
};
for (const l of LEGS) MATERIALS[l.name] = { ...MATERIALS.body, name: 'M_' + l.name[0].toUpperCase() + l.name.slice(1) }; // M_Leg_L_0 ... M_Leg_R_1
const MAT_ORDER = ['body', ...LEGS.map(l => l.name), 'plastic', 'metal', 'battery', 'led', 'acrylic'];
const COLOR_PRESETS = {
  '원본 청록': { body: '#009999', leg_L_0: '#009999', leg_L_1: '#009999', leg_R_0: '#009999', leg_R_1: '#009999' },
  '주황 경고': { body: '#F08A24', leg_L_0: '#2B2F36', leg_L_1: '#2B2F36', leg_R_0: '#2B2F36', leg_R_1: '#2B2F36' },
  '빨강 돌격': { body: '#D9363E', leg_L_0: '#D9363E', leg_L_1: '#F2F2EE', leg_R_0: '#D9363E', leg_R_1: '#F2F2EE' },
  '보라 야간': { body: '#7A5BD6', leg_L_0: '#2B2F36', leg_L_1: '#B7A6F2', leg_R_0: '#2B2F36', leg_R_1: '#B7A6F2' },
  '라임 정찰': { body: '#7DB928', leg_L_0: '#55606B', leg_L_1: '#55606B', leg_R_0: '#55606B', leg_R_1: '#55606B' },
  '짝짝이': { body: '#009999', leg_L_0: '#F08A24', leg_L_1: '#D9363E', leg_R_0: '#7A5BD6', leg_R_1: '#7DB928' }
};
const USES_VERTEX_COLOR = new Set(['plastic', 'metal', 'battery']);

const FACES = {
  HAPPY: ['00000', '01010', '00000', '10001', '01110'], ANGRY: ['10001', '01010', '00000', '11111', '10101'], SAD: ['00000', '01010', '00000', '01110', '10001'],
  SURPRISED: ['01010', '00000', '00100', '01010', '00100'], TARGET: ['00100', '01110', '11011', '01110', '00100'], HEART: ['01010', '11111', '11111', '01110', '00100'],
  SKULL: ['01110', '10101', '11111', '01110', '01110'], ASLEEP: ['00000', '11011', '00000', '01110', '00000'], YES: ['00000', '00001', '00010', '10100', '01000'], NO: ['10001', '01010', '00100', '01010', '10001']
};
const LED_ROWS = [73.8, 69.91, 66.3, 62.3, 58.3];

const HITBOXES = [ // centre and half extents in mm, in the parent's CAD-based frame
  { name: 'hit_core', parent: 'chassis', center: [0, 70, 4], half: [28, 32, 15], multiplier: 1.5, label: '코어 (마이크로비트·배터리)' },
  { name: 'hit_frame', parent: 'chassis', center: [0, 38, 6], half: [70, 28, 12], multiplier: 1.0, label: '프레임·서보' },
  { name: 'hit_leg_L', parent: 'chassis', center: [80, 42, 0], half: [10, 45, 42], multiplier: 0.75, label: '왼쪽 다리 스택' },
  { name: 'hit_leg_R', parent: 'chassis', center: [-80, 42, 0], half: [10, 45, 42], multiplier: 0.75, label: '오른쪽 다리 스택' }
];
const SOCKETS = [ // CAD coordinates unless local
  { name: 'socket_laser', parent: 'chassis', at: [0, 66.3, 15.6], label: '레이저 발사점 (LED 매트릭스 중심, +Z가 LED 면 방향)' },
  { name: 'socket_battery', parent: 'chassis', at: [0, 64.2, -7.8], label: '배터리 팩 (체력 표시)' },
  { name: 'socket_fx_servo_L', parent: 'chassis', at: [55.63, 43, 0], label: '왼쪽 서보 이펙트' },
  { name: 'socket_fx_servo_R', parent: 'chassis', at: [-55.63, 43, 0], label: '오른쪽 서보 이펙트' }
];

// ---------- 4. per-LOD mesh processing ----------
const LODS = [
  { id: 0, name: 'LOD0', error: 0.02, dropBelow: 0, seg: 16, detail: 2, use: '근접·메뉴·컷신' },
  { id: 1, name: 'LOD1', error: 0.5, dropBelow: 6.5, seg: 10, detail: 1, use: '플레이 기본' },
  { id: 2, name: 'LOD2', error: 1.4, dropBelow: 20, seg: 6, detail: 0, use: '원거리·다수 적' }
];
const KEEP_SMALL = new Set(['184,134,11']); // gold edge connector keeps the micro:bit recognisable

function simplify(P, T, error) {
  if (T.length < 36) return { P, T };
  const [res] = MeshoptSimplifier.simplify(T, Float32Array.from(P), 3, 0, error, ['ErrorAbsolute']);
  return res.length >= 3 ? G.compact(P, res) : { P, T };
}

function buildLOD(lod) {
  const buckets = new Map(); // node -> mat -> {pos, nor, col, idx}
  let tris = 0, dropped = 0;
  const push = (piece, P, T) => {
    if (!T.length) return;
    const o = NODE_ORIGIN[piece.node];
    const s = G.shade(P, T, 32);
    let nb = buckets.get(piece.node); if (!nb) buckets.set(piece.node, nb = new Map());
    let b = nb.get(piece.mat); if (!b) nb.set(piece.mat, b = { pos: [], nor: [], col: [], idx: [] });
    const base = b.pos.length / 3, lin = piece.color.map(G.srgbToLinear);
    for (let i = 0; i < s.pos.length; i += 3) { b.pos.push((s.pos[i] - o[0]) / 1000, (s.pos[i + 1] - o[1]) / 1000, (s.pos[i + 2] - o[2]) / 1000); b.col.push(lin[0], lin[1], lin[2]); }
    b.nor.push(...s.nor); for (const i of s.idx) b.idx.push(i + base);
    tris += s.idx.length / 3;
  };
  for (const piece of pieces) {
    const diag = Math.hypot(...piece.box.size);
    if (piece.tag === 'spring') { // battery springs become plain cylinders up close and disappear further away
      if (lod.id > 0) { dropped++; continue; }
      const b = piece.box, prim = G.cylinder(0, b.min[0], b.max[0], b.center[1], b.center[2], Math.min(b.size[1], b.size[2]) / 2, 8);
      G.orient(prim.P, prim.T); push(piece, prim.P, prim.T); continue;
    }
    if (piece.tag === 'ledbox' && lod.id > 0) { dropped++; continue; }
    if (diag < lod.dropBelow && !(lod.id < 2 && KEEP_SMALL.has(piece.color.join(',')))) { dropped++; continue; }
    const thin = Math.min(...piece.box.size) < 3.2; // laser-cut plates and PCBs fold over if pushed further
    const err = thin ? Math.min(lod.error, 0.6) : lod.error;
    const sres = simplify(piece.P, piece.T, err);
    push(piece, sres.P, sres.T);
  }
  // LED face: 25 quads, each mapped to one texel of a 5x5 emissive texture
  const led = { pos: [], nor: [], uv: [], idx: [] };
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
    const x = (c - 2) * 4, y = LED_ROWS[r] - NODE_ORIGIN.face_led[1], base = led.pos.length / 3;
    for (const [dx, dy] of [[-0.6, -1.05], [0.6, -1.05], [0.6, 1.05], [-0.6, 1.05]]) { led.pos.push((x + dx) / 1000, (y + dy) / 1000, 0.00005); led.nor.push(0, 0, 1); led.uv.push((c + 0.5) / 8, (r + 0.5) / 8); }
    led.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  tris += 50;
  return { buckets, led, tris, dropped };
}

// ---------- 5. animation sampling ----------
function rigPose(psiL, psiR, extra = {}) {
  const c = extra.chassis || chassisPose(psiL, psiR, extra.pitch || 0), out = {};
  out.chassis = { t: [0, (c.h + (extra.lift || 0)) / 1000, (extra.shift || 0) / 1000], r: quatMul(quatZ(c.roll + (extra.roll || 0)), quatX(c.pitch)) };
  out.cam_L = { r: quatX(psiL) }; out.cam_R = { r: quatX(psiR) };
  for (const l of LEGS) { const p = legPose(l.sign, l.side === 'L' ? psiL : psiR); out[l.name] = { t: [l.x / 1000, p.cy / 1000, p.cz / 1000], r: quatX(p.phi) }; }
  return out;
}
const restPose = rigPose(PSI0, PSI0);
const ease = t => t * t * (3 - 2 * t), bump = (t, a, b) => t <= a || t >= b ? 0 : Math.sin(Math.PI * (t - a) / (b - a)) ** 2;

function clipFrames(duration, fps, fn) { const n = Math.round(duration * fps), frames = []; for (let i = 0; i <= n; i++) { const t = i / n * duration; frames.push({ t, pose: fn(t, t / duration) }); } return frames; }
const TAU = Math.PI * 2;
function deathPose(u, allPoints) {
  const a = ease(Math.min(1, u / 0.62)), pitch = REST.pitch + (FINAL_PITCH - REST.pitch) * a;
  const spin = PSI0 + 2.4 * (1 - (1 - Math.min(1, u / 0.5)) ** 2);
  const c = { pitch, roll: 0.06 * Math.sin(u * 9) * (1 - a), h: 0 };
  c.h = groundHeight(pitch, spin, allPoints) + (REST.h - groundHeight(REST.pitch, PSI0, allPoints)) * (1 - a) + 9 * bump(u, 0.02, 0.3) + 2.2 * bump(u, 0.62, 0.8);
  return rigPose(spin, spin, { chassis: c, shift: -26 * a });
}
// lowest point of the whole robot for a given chassis pitch (used to keep the tipping body on the ground)
let HULL = null, FINAL_PITCH = -1.9;
function groundHeight(pitch, psi, pts) {
  let min = Infinity; const c = Math.cos(pitch), s = Math.sin(pitch);
  for (let i = 0; i < pts.body.length; i += 2) { const y = pts.body[i] * c - pts.body[i + 1] * s; if (y < min) min = y; }
  for (const l of LEGS.slice(0, 2)) { const p = legPose(l.sign, psi), cp = Math.cos(p.phi), sp = Math.sin(p.phi), arr = pts.leg; for (let i = 0; i < arr.length; i += 2) { const ly = p.cy + arr[i] * cp - arr[i + 1] * sp, lz = p.cz + arr[i] * sp + arr[i + 1] * cp, y = ly * c - lz * s; if (y < min) min = y; } }
  return -min;
}
function collectHull() {
  const body = [], leg = [];
  for (const p of pieces) {
    if (p.node.startsWith('leg_L_0')) for (let i = 0; i < p.P.length; i += 3) leg.push(p.P[i + 1] - SH, p.P[i + 2] - (-3.54371));
    else if (!p.node.startsWith('leg_')) for (let i = 0; i < p.P.length; i += 3) {
      if (p.node.startsWith('cam_')) continue; body.push(p.P[i + 1] - SH, p.P[i + 2]);
    }
  }
  for (let a = 0; a < 24; a++) body.push(30.1 * Math.cos(a / 24 * TAU), 30.1 * Math.sin(a / 24 * TAU)); // rotating decagon stack
  return { body, leg };
}

function buildClips() {
  HULL = collectHull();
  // stable pose on its back: lowest centre of mass over a pitch sweep
  let bestY = Infinity; const com = [gait.comEstimateMm.y, gait.comEstimateMm.z];
  for (let d = -80; d >= -170; d -= 0.5) { const a = d * Math.PI / 180, y = groundHeight(a, PSI0 + 2.4, HULL) + com[0] * Math.cos(a) - com[1] * Math.sin(a); if (y < bestY) { bestY = y; FINAL_PITCH = a; } }
  const clips = [];
  clips.push({ name: 'Idle', loop: true, duration: 3, frames: clipFrames(3, 30, (t, u) => rigPose(PSI0 + 0.09 * bump(u, 0.18, 0.3) - 0.07 * bump(u, 0.62, 0.72), PSI0 + 0.08 * bump(u, 0.24, 0.36) - 0.06 * bump(u, 0.66, 0.78))) });
  clips.push({ name: 'Walk', loop: true, duration: 1, frames: clipFrames(1, 48, (t, u) => rigPose(PSI0 + u * TAU, PSI0 + u * TAU)) });
  clips.push({ name: 'WalkBack', loop: true, duration: 1, frames: clipFrames(1, 48, (t, u) => rigPose(PSI0 - u * TAU, PSI0 - u * TAU)) });
  clips.push({ name: 'TurnLeft', loop: true, duration: 1, frames: clipFrames(1, 48, (t, u) => rigPose(PSI0 - u * TAU, PSI0 + u * TAU)) });
  clips.push({ name: 'TurnRight', loop: true, duration: 1, frames: clipFrames(1, 48, (t, u) => rigPose(PSI0 + u * TAU, PSI0 - u * TAU)) });
  clips.push({ name: 'Fire', loop: false, duration: 0.3, frames: clipFrames(0.3, 60, (t, u) => { const k = Math.exp(-u * 9) * Math.sin(Math.min(1, u * 12) * Math.PI / 2); return rigPose(PSI0, PSI0, { pitch: -0.05 * k, shift: -1.6 * k }); }) }); // recoil only: the LED flash and the beam are drawn by the engine
  clips.push({ name: 'Hit', loop: false, duration: 0.45, frames: clipFrames(0.45, 60, (t, u) => { const k = Math.exp(-u * 5) * Math.sin(u * 14); return rigPose(PSI0, PSI0, { pitch: -0.13 * k, roll: 0.05 * Math.exp(-u * 4) * Math.sin(u * 19), shift: -2.5 * Math.exp(-u * 4) * Math.sin(Math.min(1, u * 6) * Math.PI) }); }) });
  clips.push({ name: 'Death', loop: false, duration: 1.4, frames: clipFrames(1.4, 30, (t, u) => deathPose(u, HULL)) });
  return clips;
}
const CLIPS = buildClips();
const ANIMATED = ['chassis', 'cam_L', 'cam_R', ...LEGS.map(l => l.name)];

// ---------- 6. write GLB ----------
function ledTexture(face) { const px = new Uint8Array(8 * 8 * 3); FACES[face].forEach((row, r) => [...row].forEach((v, c) => { const o = (r * 8 + c) * 3, on = v === '1' ? 255 : 0; px[o] = px[o + 1] = px[o + 2] = on; })); return png(8, 8, px); }

function writeGLB(lod, built) {
  const glb = new GLB('Bitrun game asset build (from the bitrun-threejs CAD package)');
  const J = glb.json, matIndex = {};
  const used = new Set(['led']); for (const nb of built.buckets.values()) for (const m of nb.keys()) used.add(m);
  for (const m of MAT_ORDER) if (used.has(m)) matIndex[m] = J.materials.push(MATERIALS[m]) - 1;
  const imgView = glb.view(new Uint8Array(ledTexture('HAPPY')));
  J.images = [{ name: 'led_face_8x8', mimeType: 'image/png', bufferView: imgView }];
  J.samplers = [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33071 }];
  J.textures = [{ name: 'led_face_8x8', sampler: 0, source: 0 }];

  const meshFor = name => {
    const nb = built.buckets.get(name); if (!nb) return undefined;
    const prims = [];
    for (const m of MAT_ORDER) {
      const b = nb.get(m); if (!b) continue;
      const attributes = { POSITION: glb.accessor(Float32Array.from(b.pos), 'VEC3', { target: 34962, minmax: true }), NORMAL: glb.accessor(Float32Array.from(b.nor), 'VEC3', { target: 34962 }) };
      if (USES_VERTEX_COLOR.has(m)) { const c8 = new Uint8Array(b.col.length / 3 * 4); for (let i = 0, j = 0; i < b.col.length; i += 3, j += 4) { c8[j] = Math.round(b.col[i] * 255); c8[j + 1] = Math.round(b.col[i + 1] * 255); c8[j + 2] = Math.round(b.col[i + 2] * 255); c8[j + 3] = 255; } attributes.COLOR_0 = glb.accessor(c8, 'VEC4', { target: 34962, normalized: true }); }
      const n = b.pos.length / 3, indices = glb.accessor(n > 65535 ? Uint32Array.from(b.idx) : Uint16Array.from(b.idx), 'SCALAR', { target: 34963 });
      prims.push({ attributes, indices, material: matIndex[m], mode: 4 });
    }
    return J.meshes.push({ name: name + '_mesh', primitives: prims }) - 1;
  };
  const mm = v => v.map(x => x / 1000), rel = (a, o) => [(a[0] - o[0]) / 1000, (a[1] - o[1]) / 1000, (a[2] - o[2]) / 1000];
  const idx = {}, def = (name, d) => { const n = { name, ...d }; if (n.mesh === undefined) delete n.mesh; idx[name] = glb.node(n); return idx[name]; };
  const CH = NODE_ORIGIN.chassis;
  // leaves first
  const chassisKids = [];
  for (const side of ['L', 'R']) chassisKids.push(def('cam_' + side, { translation: rel(NODE_ORIGIN['cam_' + side], CH), rotation: restPose['cam_' + side].r, mesh: meshFor('cam_' + side), extras: { axis: 'X', drive: 'servo.' + (side === 'L' ? 'left' : 'right') } }));
  for (const l of LEGS) chassisKids.push(def(l.name, { translation: restPose[l.name].t, rotation: restPose[l.name].r, mesh: meshFor(l.name), extras: { cam: 'cam_' + l.side, phaseSign: l.sign } }));
  batteries.forEach((p, i) => chassisKids.push(def(p.node, { translation: rel(NODE_ORIGIN[p.node], CH), mesh: meshFor(p.node), extras: { healthCell: i + 1 } })));
  const ledMesh = J.meshes.push({ name: 'face_led_mesh', primitives: [{ attributes: { POSITION: glb.accessor(Float32Array.from(built.led.pos), 'VEC3', { target: 34962, minmax: true }), NORMAL: glb.accessor(Float32Array.from(built.led.nor), 'VEC3', { target: 34962 }), TEXCOORD_0: glb.accessor(Float32Array.from(built.led.uv), 'VEC2', { target: 34962 }) }, indices: glb.accessor(Uint16Array.from(built.led.idx), 'SCALAR', { target: 34963 }), material: matIndex.led, mode: 4 }] }) - 1;
  chassisKids.push(def('face_led', { translation: rel(NODE_ORIGIN.face_led, CH), mesh: ledMesh, extras: { ledMatrix: '5x5', texture: 'led_face_8x8 (좌상단 5x5 사용)' } }));
  for (const s of SOCKETS) chassisKids.push(def(s.name, { translation: rel(s.at, CH), extras: { socket: true, label: s.label } }));
  for (const h of HITBOXES) if (h.parent === 'chassis') chassisKids.push(def(h.name, { translation: rel(h.center, CH), extras: { hitbox: { shape: 'box', halfExtents: mm(h.half), multiplier: h.multiplier, label: h.label } } }));
  def('chassis', { translation: restPose.chassis.t, rotation: restPose.chassis.r, mesh: meshFor('chassis'), children: chassisKids });
  def('socket_camera_target', { translation: [0, 0.095, 0], extras: { socket: true, label: '3인칭 카메라 주시점' } });
  const root = def('Bitrun', { children: [idx.chassis, idx.socket_camera_target], extras: ROOT_EXTRAS(lod, built) });
  J.scenes[0].nodes = [root];

  // animations
  J.animations = [];
  for (const clip of CLIPS) {
    const times = glb.accessor(Float32Array.from(clip.frames.map(f => f.t)), 'SCALAR', { minmax: true }), anim = { name: clip.name, samplers: [], channels: [], extras: { loop: clip.loop } };
    for (const node of ANIMATED) for (const [key, pathName, type] of [['t', 'translation', 'VEC3'], ['r', 'rotation', 'VEC4']]) {
      if (clip.frames[0].pose[node][key] === undefined) continue;
      const flat = clip.frames.flatMap(f => f.pose[node][key]);
      let constant = true; for (let i = 0; i < flat.length && constant; i++) if (Math.abs(flat[i] - restPose[node][key][i % (type === 'VEC3' ? 3 : 4)]) > 1e-7) constant = false;
      if (constant) continue;
      anim.samplers.push({ input: times, output: glb.accessor(Float32Array.from(flat), type), interpolation: 'LINEAR' });
      anim.channels.push({ sampler: anim.samplers.length - 1, target: { node: idx[node], path: pathName } });
    }
    J.animations.push(anim);
  }
  return glb.finish();
}

const STATS = {};
function ROOT_EXTRAS(lod, built) {
  return {
    asset: 'Bitrun TPS character', lod: lod.name, triangles: built.tris, units: 'metre (실물 크기)', forward: '+Z', left: '+X', recommendedGameScale: 10,
    gait: { eccentricityMm: ECC, guidePinYZMm: PIN, trackMm: TRACK, restCamAngleRad: PSI0, meanPitchRad: MEAN_PITCH, strideMmPerRev: gait.strideMm, samples: gait.samples, pitchRad: gait.pitchRad, shaftHeightMm: gait.shaftHeightMm, advanceMm: gait.advanceMm, legPhaseSigns: [LEGS[0].sign, LEGS[1].sign], footHullMm: gait.footHull },
    laser: { ...LASER, ledRowsMm: LED_ROWS.map(y => +(y - NODE_ORIGIN.face_led[1]).toFixed(2)) }, faces: FACES, colorSlots: { body: 'M_Body', leg_L_0: 'M_Leg_L_0', leg_L_1: 'M_Leg_L_1', leg_R_0: 'M_Leg_R_0', leg_R_1: 'M_Leg_R_1' }, colorPresets: COLOR_PRESETS
  };
}

const summary = { source, lods: [], clips: CLIPS.map(c => ({ name: c.name, duration: c.duration, loop: c.loop, keys: c.frames.length })), rest: { psi0: PSI0, pitchDeg: REST.pitch * 180 / Math.PI, shaftHeightMm: REST.h, meanPitchDeg: MEAN_PITCH * 180 / Math.PI, finalDeathPitchDeg: FINAL_PITCH * 180 / Math.PI }, gait: { strideMmPerRev: gait.strideMm, range: gait.range, comEstimateMm: gait.comEstimateMm }, hitboxes: HITBOXES, sockets: SOCKETS, faces: FACES, laser: LASER };
for (const lod of LODS) {
  const built = buildLOD(lod), buf = writeGLB(lod, built);
  const file = `bitrun_${lod.name}.glb`; fs.writeFileSync(path.join(outDir, file), buf);
  let verts = 0, prims = 0; for (const nb of built.buckets.values()) for (const b of nb.values()) { verts += b.pos.length / 3; prims++; }
  summary.lods.push({ name: lod.name, file, bytes: buf.length, triangles: built.tris, vertices: verts + 100, drawCalls: prims + 1, droppedPieces: built.dropped, error: lod.error, use: lod.use });
  console.log(lod.name, 'tris', built.tris, 'verts', verts + 100, 'prims', prims + 1, 'bytes', buf.length, 'dropped pieces', built.dropped);
}
fs.writeFileSync(path.join(outDir, 'build-summary.json'), JSON.stringify(summary, null, 1));
console.log('source', JSON.stringify(source));
console.log('rest', JSON.stringify(summary.rest));
