// Geometry helpers for the Bitrun game-asset build. Units: millimetres until export.
import zlib from 'node:zlib';

export function decodeModel(model) {
  const raw = zlib.gunzipSync(Buffer.from(model.bytes, 'base64'));
  function decode(state, count, stride, positions) {
    const out = positions ? new Float64Array(count) : new Uint32Array(count), last = new Int32Array(stride);
    for (let k = 0; k < count; k++) {
      let u = 0, shift = 0, b;
      do { if (state.offset >= raw.length) throw new Error('Truncated model'); b = raw[state.offset++]; u |= (b & 127) << shift; shift += 7; } while (b & 128);
      last[k % stride] += (u >>> 1) ^ -(u & 1);
      out[k] = positions ? last[k % stride] / 50 : last[k % stride];
    }
    return out;
  }
  const groups = [];
  for (const part of model.meta.parts) for (const m of part.meshes) {
    const state = { offset: m.offset };
    const pos = decode(state, m.p, 3, true), idx = decode(state, m.i, 1, false);
    groups.push({ part: part.name, color: m.color, pos, idx });
  }
  return groups;
}

// Merge identical positions (source grid is 0.02 mm) and drop degenerate triangles.
export function weld(pos, idx) {
  const map = new Map(), P = [], remap = new Uint32Array(pos.length / 3);
  for (let i = 0; i < pos.length / 3; i++) {
    const key = Math.round(pos[3 * i] * 50) + ',' + Math.round(pos[3 * i + 1] * 50) + ',' + Math.round(pos[3 * i + 2] * 50);
    let id = map.get(key);
    if (id === undefined) { id = P.length / 3; map.set(key, id); P.push(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]); }
    remap[i] = id;
  }
  const T = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = remap[idx[i]], b = remap[idx[i + 1]], c = remap[idx[i + 2]];
    if (a !== b && b !== c && a !== c) T.push(a, b, c);
  }
  return { P: Float64Array.from(P), T: Uint32Array.from(T) };
}

export function bbox(P) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { const v = P[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] };
}

function compact(P, T) {
  const remap = new Int32Array(P.length / 3).fill(-1), NP = [], NT = new Uint32Array(T.length);
  for (let i = 0; i < T.length; i++) {
    const v = T[i];
    if (remap[v] < 0) { remap[v] = NP.length / 3; NP.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]); }
    NT[i] = remap[v];
  }
  return { P: Float64Array.from(NP), T: NT };
}
export { compact };

// Vertex-connected components.
export function components(P, T) {
  const n = P.length / 3, parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  for (let i = 0; i < T.length; i += 3) {
    const a = find(T[i]), b = find(T[i + 1]); if (a !== b) parent[b] = a;
    const a2 = find(T[i]), c = find(T[i + 2]); if (a2 !== c) parent[c] = a2;
  }
  const buckets = new Map();
  for (let i = 0; i < T.length; i += 3) {
    const r = find(T[i]); let arr = buckets.get(r); if (!arr) buckets.set(r, arr = []); arr.push(T[i], T[i + 1], T[i + 2]);
  }
  return [...buckets.values()].map(t => { const c = compact(P, Uint32Array.from(t)); return { ...c, box: bbox(c.P) }; });
}

// Make winding consistent inside each face-connected island, then point closed islands outward.
// Returns statistics so the report can say how much of the source needed fixing.
export function orient(P, T) {
  const nt = T.length / 3, edgeFaces = new Map();
  const ekey = (a, b) => a < b ? a * 4294967296 + b : b * 4294967296 + a;
  for (let f = 0; f < nt; f++) for (let k = 0; k < 3; k++) {
    const a = T[3 * f + k], b = T[3 * f + (k + 1) % 3], key = ekey(a, b);
    let arr = edgeFaces.get(key); if (!arr) edgeFaces.set(key, arr = []); arr.push(f);
  }
  const hasDir = (f, a, b) => { for (let k = 0; k < 3; k++) if (T[3 * f + k] === a && T[3 * f + (k + 1) % 3] === b) return true; return false; };
  const island = new Int32Array(nt).fill(-1); let islands = 0, flippedFaces = 0, closedFlipped = 0;
  const stats = { islands: 0, closed: 0, flippedFaces: 0, invertedClosed: 0 };
  for (let s = 0; s < nt; s++) {
    if (island[s] >= 0) continue;
    const id = islands++, members = [s], stack = [s]; island[s] = id; let boundary = 0;
    while (stack.length) {
      const f = stack.pop();
      for (let k = 0; k < 3; k++) {
        const a = T[3 * f + k], b = T[3 * f + (k + 1) % 3], fs = edgeFaces.get(ekey(a, b));
        if (fs.length !== 2) { if (fs.length === 1) boundary++; continue; }
        const g = fs[0] === f ? fs[1] : fs[0];
        if (island[g] >= 0) continue;
        if (hasDir(g, a, b)) { const t = T[3 * g + 1]; T[3 * g + 1] = T[3 * g + 2]; T[3 * g + 2] = t; flippedFaces++; }
        island[g] = id; members.push(g); stack.push(g);
      }
    }
    // signed volume and centroid heuristic
    let vol = 0, cx = 0, cy = 0, cz = 0;
    for (const f of members) for (let k = 0; k < 3; k++) { const v = T[3 * f + k]; cx += P[3 * v]; cy += P[3 * v + 1]; cz += P[3 * v + 2]; }
    const m3 = members.length * 3; cx /= m3; cy /= m3; cz /= m3;
    let out = 0;
    for (const f of members) {
      const a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2];
      const ax = P[3 * a] - cx, ay = P[3 * a + 1] - cy, az = P[3 * a + 2] - cz, bx = P[3 * b] - cx, by = P[3 * b + 1] - cy, bz = P[3 * b + 2] - cz, cx2 = P[3 * c] - cx, cy2 = P[3 * c + 1] - cy, cz2 = P[3 * c + 2] - cz;
      const nx = (by - ay) * (cz2 - az) - (bz - az) * (cy2 - ay), ny = (bz - az) * (cx2 - ax) - (bx - ax) * (cz2 - az), nz = (bx - ax) * (cy2 - ay) - (by - ay) * (cx2 - ax);
      vol += ax * (by * cz2 - bz * cy2) + ay * (bz * cx2 - bx * cz2) + az * (bx * cy2 - by * cx2);
      out += nx * (ax + bx + cx2) + ny * (ay + by + cy2) + nz * (az + bz + cz2);
    }
    const closed = boundary === 0;
    const flip = closed ? vol < 0 : out < -1e-6 * Math.abs(vol || 1) && out < -1e-3;
    if (closed) stats.closed++;
    if (flip) { if (closed) closedFlipped++; for (const f of members) { const t = T[3 * f + 1]; T[3 * f + 1] = T[3 * f + 2]; T[3 * f + 2] = t; } }
  }
  stats.islands = islands; stats.flippedFaces = flippedFaces; stats.invertedClosed = closedFlipped;
  return stats;
}

// Split vertices at creases so flat CAD faces shade flat and curved ones shade smooth.
export function shade(P, T, creaseDeg = 32) {
  const nt = T.length / 3, cosT = Math.cos(creaseDeg * Math.PI / 180);
  const fn = new Float64Array(nt * 3), fu = new Float64Array(nt * 3);
  for (let f = 0; f < nt; f++) {
    const a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2];
    const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2], vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    fn[3 * f] = nx; fn[3 * f + 1] = ny; fn[3 * f + 2] = nz; fu[3 * f] = nx / l; fu[3 * f + 1] = ny / l; fu[3 * f + 2] = nz / l;
  }
  const clusters = new Map(); // vertex -> [{rep:[x,y,z], sum:[x,y,z], out:index}]
  const pos = [], nor = [], idx = [];
  for (let f = 0; f < nt; f++) {
    if (Math.hypot(fn[3 * f], fn[3 * f + 1], fn[3 * f + 2]) < 1e-7) continue; // zero-area sliver
    for (let k = 0; k < 3; k++) {
      const v = T[3 * f + k]; let list = clusters.get(v); if (!list) clusters.set(v, list = []);
      let hit = null;
      for (const c of list) if (c.rep[0] * fu[3 * f] + c.rep[1] * fu[3 * f + 1] + c.rep[2] * fu[3 * f + 2] > cosT) { hit = c; break; }
      if (!hit) { hit = { rep: [fu[3 * f], fu[3 * f + 1], fu[3 * f + 2]], sum: [0, 0, 0], out: pos.length / 3 }; list.push(hit); pos.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]); nor.push(0, 0, 0); }
      hit.sum[0] += fn[3 * f]; hit.sum[1] += fn[3 * f + 1]; hit.sum[2] += fn[3 * f + 2];
      idx.push(hit.out);
    }
  }
  for (const list of clusters.values()) for (const c of list) {
    let l = Math.hypot(...c.sum); const n = l > 1e-9 ? c.sum : c.rep; l = Math.hypot(...n);
    nor[3 * c.out] = n[0] / l; nor[3 * c.out + 1] = n[1] / l; nor[3 * c.out + 2] = n[2] / l;
  }
  return { pos, nor, idx };
}

// ---- primitive builders (already oriented outward) ----
export function box(min, max) {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const P = [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1];
  const T = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5];
  return { P: Float64Array.from(P), T: Uint32Array.from(T) };
}
// Cylinder along axis (0=x,1=y,2=z) from a to b (coordinates on that axis), centred at (u,v) on the other two axes.
export function cylinder(axis, a, b, u, v, r, seg, { r2 = r } = {}) {
  const P = [], T = [], put = (t, c, s) => { const p = [0, 0, 0]; p[axis] = t; p[(axis + 1) % 3] = u + c; p[(axis + 2) % 3] = v + s; P.push(...p); };
  for (let i = 0; i < seg; i++) { const an = i / seg * Math.PI * 2; put(a, Math.cos(an) * r, Math.sin(an) * r); put(b, Math.cos(an) * r2, Math.sin(an) * r2); }
  const ca = P.length / 3; put(a, 0, 0); const cb = P.length / 3; put(b, 0, 0);
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg, a0 = 2 * i, b0 = 2 * i + 1, a1 = 2 * j, b1 = 2 * j + 1;
    T.push(a0, a1, b1, a0, b1, b0, ca, a1, a0, cb, b0, b1);
  }
  return { P: Float64Array.from(P), T: Uint32Array.from(T) };
}
export function quad(p0, p1, p2, p3) { return { P: Float64Array.from([...p0, ...p1, ...p2, ...p3]), T: Uint32Array.from([0, 1, 2, 0, 2, 3]) }; }

export const srgbToLinear = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
