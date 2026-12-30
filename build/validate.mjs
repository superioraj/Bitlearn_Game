import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const validator = require('gltf-validator');
for (const f of process.argv.slice(2)) {
  const data = new Uint8Array(fs.readFileSync(f));
  const r = await validator.validateBytes(data, { maxIssues: 20 });
  const i = r.issues;
  console.log(f.split('/').pop(), 'errors', i.numErrors, 'warnings', i.numWarnings, 'infos', i.numInfos, 'hints', i.numHints, '| nodes', r.info.nodeCount ?? '', 'anims', r.info.animationCount, 'tris', r.info.totalTriangleCount, 'verts', r.info.totalVertexCount, 'drawCalls', r.info.drawCallCount);
  const seen = new Set();
  for (const m of i.messages) { const k = m.code; if (seen.has(k)) continue; seen.add(k); console.log('   ', m.severity, m.code, m.message, m.pointer || ''); }
}
