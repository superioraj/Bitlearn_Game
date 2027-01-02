// Architecture: the robot on an analysis screen, the way a film shows a machine being scanned.
// Drag to look around it; rest the pointer on a part (or pick it from the list) and the camera closes in,
// brackets lock onto the part, a leader line runs to a read-out that types itself, and the robot answers with a beep and a twitch.
// Positions are in millimetres in the chassis frame of the asset (origin on the servo shaft axis, +X robot-left, +Y up, +Z forward).
import { fx } from './fx.js';

const RIVETS = [ // heads of the ten 17 mm rivets: [frame node, x, y, z]
  ['chassis', 36, -0.9, 21.8], ['chassis', -36, -0.9, 21.8],                                                       // front frame
  ['chassis', 68.2, 23.6, 0], ['chassis', 68.2, -13.2, 0], ['chassis', -68.2, 23.6, 0], ['chassis', -68.2, -13.2, 0], // servo mounts
  ['camL', 12, 0, 8.75], ['camL', 12, 0, -8.75], ['camR', -12, 0, 8.75], ['camR', -12, 0, -8.75]                  // through the cam stacks, turning with them
];
const FEATURES = [
  { id: 'cam', node: 'camL', box: [[-8, -30, -31], [12, 30, 31]], dir: [1, 0.28, 0.62], dist: 2.5, spin: 0.3 },
  { id: 'servo', node: 'chassis', box: [[39.4, -10.8, -6.2], [71.9, 21.2, 6.2]], dir: [-0.3, 0.95, -0.85], dist: 2.5 },
  { id: 'rivet', node: 'chassis', box: [[32, -5, 16], [40, 3.2, 24]], dir: [0.55, 0.3, 1], dist: 1.8, dots: RIVETS },
  { id: 'microbit', node: 'chassis', box: [[-26, 7.5, 8.5], [26, 50.6, 19.4]], dir: [0.12, 0.1, 1], dist: 2.3,
    tags: [['led', 0, 28.5, 16], ['a', -20.5, 28.5, 17], ['b', 20.5, 28.5, 17], ['pins', 0, 11.5, 15.5]] },
  { id: 'battery', node: 'chassis', box: [[-26.5, 7.4, -7.8], [26.5, 45, 2.2]], dir: [-0.25, 0.5, -1], dist: 2.5 }
];
const HOME = { target: [0, 0.5, 0.05], offset: [2.9, 2.0, 3.9] }; // overview: camera offset from the target, metres

export function createArchitecture({ THREE, stage, camera, controls, getBot, strings, sound, settings, reduceMotion }) {
  const root = stage.closest('.arch'), $ = s => root.querySelector(s);
  const el = { svg: $('#aSvg'), marks: $('#aMarks'), status: $('#aStatus'), data: $('#aData'), hint: $('#aHint'), list: $('#aList'), card: $('#aCard'), code: $('#aCode'), name: $('#aName'), text: $('#aText'), specs: $('#aSpecs'), points: $('#aPoints'), reset: $('#aReset') };
  const v = new THREE.Vector3(), v2 = new THREE.Vector3(), qa = new THREE.Quaternion(), raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(); raycaster.layers.enableAll(); raycaster.camera = camera; // the robot is on layer 1; its flare sprites need the camera to be ray-tested
  const state = { active: false, focus: null, hover: null, hoverFrom: '', hoverTime: 0, markShown: 0, markTimer: 0, dragging: false, moved: 0, tween: null, scan: 0, reveal: 0, revealTimer: 0, typing: null, rows: [], twitch: 0, face: 0, idle: 0, pointerIn: false, touch: false, shift: 0, check: 0, data: '' };
  const T = () => strings();
  const frame = name => { const n = getBot().nodes; return name === 'camL' ? n.camL : name === 'camR' ? n.camR : n.chassis; };
  const toWorld = (name, x, y, z, out) => frame(name).localToWorld(out.set(x, y, z).multiplyScalar(0.001));
  const centre = (f, out) => toWorld(f.node, (f.box[0][0] + f.box[1][0]) / 2, (f.box[0][1] + f.box[1][1]) / 2, (f.box[0][2] + f.box[1][2]) / 2, out);
  const project = (p, W, H) => { p.project(camera); return p.z < 1 ? [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H] : null; };

  // ---- the fixed parts of the screen: list on the left, numbered marks on the model ----
  const marks = new Map(), items = new Map(), extras = [], path = el.svg.querySelector('path');
  FEATURES.forEach((f, i) => {
    const mark = document.createElement('button'); mark.className = 'a-mark'; mark.textContent = String(i + 1).padStart(2, '0'); mark.hidden = true; el.marks.append(mark); marks.set(f.id, mark);
    const item = document.createElement('button'); item.className = 'a-item'; item.innerHTML = `<i>${String(i + 1).padStart(2, '0')}</i><span></span>`; el.list.append(item); items.set(f.id, item);
    for (const b of [mark, item]) { b.addEventListener('click', () => { fx.flash(item); focus(f); }); b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && !state.dragging) { state.hover = f; state.hoverFrom = 'button'; state.hoverTime = 0.12; } }); b.addEventListener('pointerleave', () => { if (state.hoverFrom === 'button') { state.hover = null; state.hoverFrom = ''; } }); }
  });
  function relabel() {
    const s = T(); el.hint.textContent = matchMedia('(pointer: coarse)').matches ? s.hintTouch : s.hint;
    FEATURES.forEach(f => { const name = s.features[f.id].name; items.get(f.id).querySelector('span').textContent = name; marks.get(f.id).setAttribute('aria-label', name); });
    if (state.focus) fill(state.focus, true); else el.status.textContent = state.scan > 0 ? s.scanning : s.found(FEATURES.length);
  }

  // ---- read-out card: the text types itself, then the figures drop in one by one ----
  function fill(f, instant) {
    const s = T(), d = s.features[f.id], n = FEATURES.indexOf(f) + 1;
    el.card.hidden = false; el.code.textContent = `SYS-${String(n).padStart(2, '0')} // ${d.code}`; el.name.textContent = d.name; el.status.textContent = s.locked(d.name);
    el.specs.textContent = ''; el.points.textContent = ''; state.rows = [];
    for (const [k, val] of d.specs) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = val; el.specs.append(dt, dd); state.rows.push(dt, dd); }
    for (const [k, val] of d.points || []) { const li = document.createElement('li'); li.innerHTML = '<b></b><span></span>'; li.firstChild.textContent = k; li.lastChild.textContent = val; el.points.append(li); state.rows.push(li); }
    el.points.hidden = !(d.points && d.points.length);
    if (instant || reduceMotion) { el.text.textContent = d.text; state.typing = null; state.reveal = state.rows.length; for (const r of state.rows) r.style.visibility = ''; }
    else { el.text.textContent = ''; state.typing = { full: d.text, shown: 0 }; state.reveal = 0; state.revealTimer = 0; for (const r of state.rows) r.style.visibility = 'hidden'; }
  }
  function clearExtras() { for (const e of extras) e.el.remove(); extras.length = 0; }
  function addExtras(f) {
    clearExtras(); const s = T();
    for (const d of f.dots || []) { const e = document.createElement('i'); e.className = 'a-dot'; el.marks.append(e); extras.push({ el: e, at: d }); }
    for (const t of f.tags || []) { const e = document.createElement('span'); e.className = 'a-tag'; e.textContent = s.tags[t[0]]; el.marks.append(e); extras.push({ el: e, at: ['chassis', t[1], t[2], t[3]], key: t[0] }); }
  }

  // ---- camera: overview that turns slowly, or a close-up of one part ----
  function fly(target, position, seconds = 0.8) {
    if (reduceMotion) { controls.target.copy(target); camera.position.copy(position); controls.update(); state.tween = null; return; }
    // the camera swings round its target on an arc instead of cutting straight through the robot
    const from = camera.position.clone().sub(controls.target), to = position.clone().sub(target), d0 = from.length(), d1 = to.length();
    state.tween = { t: 0, seconds, fromT: controls.target.clone(), toT: target.clone(), dir: from.normalize(), turn: new THREE.Quaternion().setFromUnitVectors(from, to.normalize()), d0, d1 };
  }
  function focus(f) {
    const bot = getBot(); if (!bot || !state.active || state.focus === f) return;
    state.focus = f; state.hover = null; state.hoverFrom = ''; bot.root.updateWorldMatrix(true, true);
    const target = centre(f, new THREE.Vector3()), dir = new THREE.Vector3(...f.dir).normalize();
    fly(target, target.clone().addScaledVector(dir, f.dist));
    for (const [id, m] of marks) m.classList.toggle('on', id === f.id); for (const [id, m] of items) m.classList.toggle('on', id === f.id); el.marks.classList.add('focus');
    fill(f, false); addExtras(f); sweep();
    sound.scan(); state.face = 0.55; bot.setFace('TARGET'); // the robot notices: a look, a beep, a twitch of the servos
    if (f.spin) bot.setCamSpeed(f.spin, f.spin); else { state.twitch = 0.26; sound.servo(); }
  }
  function overview(quiet) {
    const bot = getBot(); state.focus = null; state.typing = null; el.card.hidden = true; clearExtras();
    for (const m of marks.values()) m.classList.remove('on'); for (const m of items.values()) m.classList.remove('on'); el.marks.classList.remove('focus');
    if (bot) bot.setCamSpeed(0, 0);
    fly(v.fromArray(HOME.target).clone(), v.fromArray(HOME.target).clone().add(v2.fromArray(HOME.offset)), 0.7);
    el.status.textContent = T().found(FEATURES.length); if (!quiet) sound.back();
  }
  function sweep() { if (reduceMotion) return; root.classList.remove('scan'); void root.offsetWidth; root.classList.add('scan'); }

  // ---- which part is under the pointer ----
  function pick() {
    const bot = getBot(); if (!bot) return null;
    raycaster.setFromCamera(pointer, camera); const hit = raycaster.intersectObject(bot.root, true).find(h => h.object.isMesh && h.object.visible); if (!hit) return null;
    for (const r of RIVETS) if (toWorld(r[0], r[1], r[2], r[3], v).distanceTo(hit.point) < 0.055 * bot.root.scale.x / 10) return FEATURES[2];
    const n = bot.nodes; for (let o = hit.object; o && o !== bot.root; o = o.parent) { if (o === n.camL || o === n.camR || n.legs.includes(o)) return FEATURES[0]; if (bot.batteries.includes(o)) return FEATURES[4]; }
    const p = n.chassis.worldToLocal(v.copy(hit.point)).multiplyScalar(1000), inside = (b, x) => x >= b[0][0] - 1 && x <= b[1][0] + 1 && p.y >= b[0][1] - 1 && p.y <= b[1][1] + 1 && p.z >= b[0][2] - 1 && p.z <= b[1][2] + 1;
    if (inside(FEATURES[3].box, p.x)) return FEATURES[3];
    if (inside(FEATURES[1].box, Math.abs(p.x))) return FEATURES[1]; // either servo
    if (inside(FEATURES[4].box, p.x)) return FEATURES[4];
    return null;
  }
  stage.addEventListener('pointermove', e => {
    const r = stage.getBoundingClientRect(); pointer.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); state.pointerIn = true; state.touch = e.pointerType !== 'mouse';
    if (state.dragging) state.moved += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
  });
  stage.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; state.dragging = true; state.moved = 0; state.hover = null; state.idle = 0; const r = stage.getBoundingClientRect(); pointer.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); });
  addEventListener('pointerup', () => { if (!state.dragging) return; state.dragging = false; if (state.active && state.moved < 6 && !state.tween) { const f = pick(); if (f) focus(f); } }); // a tap or click on a part picks it at once
  stage.addEventListener('pointerleave', () => { state.pointerIn = false; if (state.hoverFrom !== 'button') state.hover = null; });
  el.reset.addEventListener('click', () => { fx.flash(el.reset); overview(); });
  addEventListener('keydown', e => { if (state.active && e.key === 'Escape' && state.focus) { e.stopImmediatePropagation(); overview(); } }, true);

  function enter() {
    const bot = getBot(); state.active = true; state.focus = null; state.tween = null; el.card.hidden = true; clearExtras();
    camera.position.fromArray(HOME.target).add(v.fromArray(HOME.offset)); controls.target.fromArray(HOME.target); controls.minDistance = 1.1; controls.update();
    for (const m of marks.values()) { m.hidden = true; m.classList.remove('on', 'behind'); } for (const m of items.values()) m.classList.remove('on'); el.marks.classList.remove('focus'); state.shift = 0;
    state.scan = reduceMotion ? 0.01 : 1.15; state.reveal = 0; el.status.textContent = T().scanning; sweep(); sound.boot();
    if (bot && !reduceMotion) for (const m of new Set(bot.materials.values())) m.wireframe = true; // the model shows as a wire frame while the scan line passes
    relabel();
  }
  function leave() {
    const bot = getBot(); state.active = false; state.focus = null; state.tween = null; controls.autoRotate = false; controls.minDistance = 2.2; clearExtras(); root.classList.remove('scan'); camera.clearViewOffset(); camera.updateProjectionMatrix(); stage.style.cursor = '';
    if (bot) { bot.setCamSpeed(0, 0); for (const m of new Set(bot.materials.values())) m.wireframe = !!settings.wire; }
  }

  function update(dt, W, H) {
    const bot = getBot(); if (!state.active || !bot) return;
    // scan-in, then the marks appear one after another
    if (state.scan > 0) {
      state.scan -= dt;
      if (state.scan <= 0) { for (const m of new Set(bot.materials.values())) m.wireframe = !!settings.wire; el.status.textContent = T().found(FEATURES.length); state.markTimer = 0; state.markShown = 0; }
    } else if (state.markShown < FEATURES.length) {
      if ((state.markTimer -= dt) <= 0) { marks.get(FEATURES[state.markShown++].id).hidden = false; sound.tick(); state.markTimer = 0.11; }
    }
    // hover: the pointer has to rest on a part for a moment before the camera goes there
    if ((state.pointerIn || state.hoverFrom === 'button') && !state.touch && !state.dragging && !state.tween && state.scan <= 0) {
      const f = state.hoverFrom === 'button' ? state.hover : pick(); // a list entry or mark under the pointer counts as its part
      if (f !== state.hover) { state.hover = f; state.hoverTime = 0; } else if (f && f !== state.focus && (state.hoverTime += dt) > 0.3) focus(f);
      stage.style.cursor = f ? 'pointer' : '';
    }
    // camera
    if (state.tween) {
      const w = state.tween; w.t = Math.min(1, w.t + dt / w.seconds); const k = w.t * w.t * (3 - 2 * w.t);
      controls.target.lerpVectors(w.fromT, w.toT, k); camera.position.copy(w.dir).applyQuaternion(qa.identity().slerp(w.turn, k)).multiplyScalar(w.d0 + (w.d1 - w.d0) * k).add(controls.target); camera.lookAt(controls.target); if (w.t >= 1) state.tween = null;
    }
    // the overview turns by itself until the pointer comes in to look for a part (on a touch screen: until it is touched, then again after a rest)
    state.idle += dt; controls.autoRotate = !state.focus && !state.tween && !state.dragging && !reduceMotion && (state.touch ? state.idle > 4 : !state.pointerIn && state.hoverFrom !== 'button'); controls.autoRotateSpeed = 1.4;
    // with the card open on a wide screen the picture slides left, so the part sits in the middle of the free space
    const cardBeside = state.focus && !el.card.hidden && el.card.getBoundingClientRect().left > stage.getBoundingClientRect().left + W * 0.45, want = cardBeside ? (el.card.offsetWidth - 200) / 2 : 0;
    state.shift += (want - state.shift) * Math.min(1, dt * 6 || 1); if (Math.abs(state.shift) > 0.5) camera.setViewOffset(W, H, state.shift, 0, W, H); else camera.clearViewOffset(); camera.updateProjectionMatrix();
    // read-out of where the camera is, like the corner figures of a scanner
    v.subVectors(camera.position, controls.target); const range = v.length(), az = (Math.atan2(v.x, v.z) * 180 / Math.PI + 360) % 360, elv = Math.asin(v.y / range) * 180 / Math.PI;
    const data = `AZ ${String(Math.round(az)).padStart(3, '0')}°  EL ${String(Math.round(elv)).padStart(2, '0')}°  RANGE ${(range * 1000 / bot.root.scale.x).toFixed(0).padStart(3, '0')} mm`; if (data !== state.data) el.data.textContent = state.data = data;
    // the robot's own reactions
    if (state.face > 0 && (state.face -= dt) <= 0) bot.setFace('HAPPY');
    if (state.twitch > 0) { state.twitch -= dt; const s = state.twitch > 0.13 ? 1 : -1; if (state.twitch <= 0) bot.setCamSpeed(0, 0); else bot.setCamSpeed(0.8 * s, -0.8 * s); }
    // read-out
    if (state.typing) {
      const ty = state.typing, before = Math.floor(ty.shown); ty.shown = Math.min(ty.full.length, ty.shown + dt * 95); const now = Math.floor(ty.shown);
      if (now !== before) { el.text.textContent = ty.full.slice(0, now); if (now % 3 === 0) sound.tick(); }
      if (now >= ty.full.length) state.typing = null;
    } else if (state.focus && state.reveal < state.rows.length && (state.revealTimer -= dt) <= 0) {
      const row = state.rows[state.reveal++]; row.style.visibility = ''; if (row.tagName !== 'DT') { sound.tick(); state.revealTimer = 0.06; }
    }
    draw(bot, W, H);
  }

  // ---- overlay: marks, target brackets and the leader line, redrawn every frame ----
  function draw(bot, W, H) {
    camera.updateMatrixWorld(); bot.root.updateWorldMatrix(true, true);
    for (const f of FEATURES) { const m = marks.get(f.id), p = project(centre(f, v), W, H); if (m.hidden) continue; m.style.display = p ? '' : 'none'; if (p) { m.style.left = p[0] + 'px'; m.style.top = p[1] + 'px'; } }
    { // one mark a frame: is its part hidden behind the rest of the robot from here? Then the mark is shown faint
      const f = FEATURES[state.check++ % FEATURES.length], c = centre(f, v), dist = c.distanceTo(camera.position), thin = Math.min(f.box[1][0] - f.box[0][0], f.box[1][1] - f.box[0][1], f.box[1][2] - f.box[0][2]) / 2000 * bot.root.scale.x;
      raycaster.set(camera.position, v2.subVectors(c, camera.position).normalize()); raycaster.far = dist - thin - 0.04;
      marks.get(f.id).classList.toggle('behind', raycaster.far > 0 && raycaster.intersectObject(bot.root, true).some(h => h.object.isMesh && h.object.visible)); raycaster.far = Infinity;
    }
    for (const e of extras) { const p = project(toWorld(e.at[0], e.at[1], e.at[2], e.at[3], v), W, H); e.el.style.display = p ? '' : 'none'; if (p) { e.el.style.left = p[0] + 'px'; e.el.style.top = p[1] + (e.key ? (e.key === 'pins' ? 20 : -20) : 0) + 'px'; } }
    let d = '';
    const f = state.focus;
    if (f && !el.card.hidden) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, ok = true;
      for (let i = 0; i < 8; i++) { const p = project(toWorld(f.node, f.box[i & 1][0], f.box[i >> 1 & 1][1], f.box[i >> 2 & 1][2], v), W, H); if (!p) { ok = false; break; } x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      if (ok) {
        x0 -= 8; y0 -= 8; x1 += 8; y1 += 8; const c = Math.max(10, Math.min(26, (x1 - x0) / 4, (y1 - y0) / 4));
        d += `M${x0} ${y0 + c}V${y0}H${x0 + c}M${x1 - c} ${y0}H${x1}V${y0 + c}M${x1} ${y1 - c}V${y1}H${x1 - c}M${x0 + c} ${y1}H${x0}V${y1 - c}`; // four corner brackets
        const sr = stage.getBoundingClientRect(), cr = el.card.getBoundingClientRect();
        if (cr.left - sr.left > x1 + 20 && cr.top < sr.bottom) { const my = (y0 + y1) / 2, cx = cr.left - sr.left, cy = Math.min(Math.max(my, cr.top - sr.top + 14), cr.bottom - sr.top - 14); d += `M${x1} ${my}H${(x1 + cx) / 2}L${cx - 10} ${cy}H${cx}`; } // leader line to the card when it stands beside the model
      }
    }
    if (path.getAttribute('d') !== d) path.setAttribute('d', d);
  }

  return { enter, leave, update, relabel, overview, focus: id => focus(FEATURES.find(f => f.id === id)), state, features: FEATURES };
}
