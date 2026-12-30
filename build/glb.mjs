// Minimal glTF 2.0 binary writer (core spec only, no extensions).
import zlib from 'node:zlib';

export class GLB {
  constructor(generator) {
    this.json = { asset: { version: '2.0', generator }, scene: 0, scenes: [{ name: 'Scene', nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
    this.chunks = []; this.length = 0;
  }
  view(typed, target) {
    const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength), pad = (4 - buf.length % 4) % 4;
    const v = { buffer: 0, byteOffset: this.length, byteLength: buf.length }; if (target) v.target = target;
    this.chunks.push(buf); if (pad) this.chunks.push(Buffer.alloc(pad)); this.length += buf.length + pad;
    return this.json.bufferViews.push(v) - 1;
  }
  accessor(typed, type, { target, normalized = false, minmax = false } = {}) {
    const comp = { Float32Array: 5126, Uint16Array: 5123, Uint32Array: 5125, Uint8Array: 5121 }[typed.constructor.name];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type];
    const a = { bufferView: this.view(typed, target), componentType: comp, count: typed.length / n, type };
    if (normalized) a.normalized = true;
    if (minmax) {
      const min = Array(n).fill(Infinity), max = Array(n).fill(-Infinity);
      for (let i = 0; i < typed.length; i++) { const k = i % n; if (typed[i] < min[k]) min[k] = typed[i]; if (typed[i] > max[k]) max[k] = typed[i]; }
      a.min = min; a.max = max;
    }
    return this.json.accessors.push(a) - 1;
  }
  node(def) { return this.json.nodes.push(def) - 1; }
  finish() {
    this.json.buffers[0].byteLength = this.length;
    let j = Buffer.from(JSON.stringify(this.json), 'utf8'); const jp = (4 - j.length % 4) % 4; if (jp) j = Buffer.concat([j, Buffer.alloc(jp, 0x20)]);
    const bin = Buffer.concat(this.chunks);
    const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + bin.length, 8);
    const jh = Buffer.alloc(8); jh.writeUInt32LE(j.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
    const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
    return Buffer.concat([head, jh, j, bh, bin]);
  }
}

// Tiny RGB PNG encoder for the 5x5 LED face texture.
export function png(width, height, rgb) {
  const rows = [];
  for (let y = 0; y < height; y++) { rows.push(Buffer.from([0])); rows.push(Buffer.from(rgb.subarray(y * width * 3, (y + 1) * width * 3))); }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0); return Buffer.concat([len, body, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

export const quatX = a => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
export const quatY = a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
export const quatZ = a => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
export function quatMul(a, b) {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}
