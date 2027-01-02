// The opening. Two credit cards, then Bitrun is put together part by part on a wire-frame blueprint of itself,
// comes online, and walks into the bit world: 0 and 1 stream past, the light ahead grows until the screen is white,
// and the menu is there when the light fades. Enter, Esc, Space or the skip button go straight to the menu.
// While it plays it fills the whole window (a phone held upright, a laptop), and the camera stands back far enough for the robot to fit the width.
import { sound } from './sound.js';

const CREDITS = [['Create by', 'Learnmore'], ['Publish by', 'Boundary x']];
const CARD = 2.0, CARD_GAP = 0.25, TYPE = 0.5, FADE = 0.35;      // one credit card: typed out, held, faded (seconds)
const TRAVEL = 0.5, HOLD = 0.05, SNAP = 0.08, GAP = 0.012;       // a part flies in, stops 12 mm short, then snaps home
const BUILD = 4.85, ONLINE = 1.2, ENTER = 2.5, FLASH = 1.2;      // the later phases (seconds)
const HOME = [0, 0.56, 0.1];                                     // where the camera looks: the middle of the robot

// The parts in the order they are fitted: name, log label, the way the part comes in (chassis frame: +X robot-left, +Y up, +Z forward),
// how far away it starts (metres at real size; the scene is 10 times that), when it sets off (s), turns on the way in (rad)
const ORDER = [
  ['frame', 'FRAME', [0, 1, 0], 0.30, 0.00],
  ['acrylic', 'FRONT PLATE', [0, 0.25, 1], 0.32, 0.50],
  ['servoL', 'SERVO L', [1, 0, 0], 0.34, 0.95], ['servoR', 'SERVO R', [-1, 0, 0], 0.34, 0.95],
  ['holder', 'CELL HOLDER', [0, 0.2, -1], 0.32, 1.45],
  ['battery_3', 'CELL 1', [0, 0, -1], 0.30, 1.85], ['battery_2', 'CELL 2', [0, 0, -1], 0.30, 2.00], ['battery_1', 'CELL 3', [0, 0, -1], 0.30, 2.15],
  ['microbit', 'MICRO:BIT', [0, 0, 1], 0.34, 2.60],
  ['leg_L_0', 'LEG L1', [1, 0, 0], 0.36, 3.10, 0.7], ['leg_R_0', 'LEG R1', [-1, 0, 0], 0.36, 3.10, -0.7],
  ['cam_L', 'CAM L', [1, 0, 0], 0.36, 3.50, 7], ['cam_R', 'CAM R', [-1, 0, 0], 0.36, 3.50, -7],
  ['leg_L_1', 'LEG L2', [1, 0, 0], 0.36, 3.95, -0.7], ['leg_R_1', 'LEG R2', [-1, 0, 0], 0.36, 3.95, 0.7]
];
// The chassis is one mesh per material in the file. Its plastic and metal triangles are sorted into parts by where their centre lies (mm, chassis frame).
const region = (material, x, y, z) => material === 'M_Acrylic' ? 'acrylic' : material === 'M_Body' ? 'frame'
  : Math.abs(x) >= 39 && Math.abs(x) <= 72.5 && y >= -11.5 && y <= 22 && Math.abs(z) <= 7 ? (x > 0 ? 'servoL' : 'servoR')
  : Math.abs(x) <= 27.5 && y >= 5 && z >= 8 ? 'microbit'
  : Math.abs(x) <= 27.5 && y >= 6.5 && y <= 46.5 && z >= -9.6 && z < 2.6 ? 'holder' : 'frame';

const clamp01 = x => Math.min(1, Math.max(0, x)), smooth = x => x * x * (3 - 2 * x);

export function createIntro({ THREE, el, camera, getBot, onLayout, onDone }) {
  const $ = s => el.querySelector(s);
  const ui = { root: $('#intro'), black: $('#iBlack'), warp: $('#iWarp'), credit: $('#iCredit'), hud: $('#iHud'), count: $('#iCount'), bar: $('#iBar'), log: $('#iLog'), marks: $('#iMarks'), status: $('#iStatus'), flash: $('#iFlash'), skip: $('#iSkip') };
  const [creditLabel, creditName] = [ui.credit.querySelector('small'), ui.credit.querySelector('b')];
  const pen = ui.warp.getContext('2d');
  const state = { active: false, holdsBot: false, phase: '', t: 0, typed: -1, locked: 0, cells: 0, shake: 0, angle: 0 };
  const X = new THREE.Vector3(1, 0, 0), v = new THREE.Vector3(), q = new THREE.Quaternion(), look = new THREE.Vector3();
  let kit = null, stream = [], doneTimer = 0, W = 1, H = 1;

  // ---- the robot taken apart: every part knows its place and the way it comes in ----
  function takeApart(bot) {
    const chassis = bot.root.getObjectByName('chassis'); bot.root.updateWorldMatrix(true, true);
    const ghost = new THREE.MeshBasicMaterial({ color: 0x3fae36, wireframe: true, transparent: true, opacity: 0, depthWrite: false });
    const made = [], hidden = [], geometries = [], byName = new Map(), centre = new Map();
    for (const src of chassis.children.filter(o => o.isMesh && /^M_(Body|Plastic|Metal|Acrylic)$/.test(o.material.name))) {
      const g = src.geometry, index = g.index, pos = g.attributes.position; if (!index) continue; // nothing to sort: the mesh stays as it is
      const lists = new Map();
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
        const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
        const name = region(src.material.name, x * 1000, y * 1000, z * 1000);
        if (!lists.has(name)) lists.set(name, []); lists.get(name).push(a, b, c);
        const sum = centre.get(name) || centre.set(name, { x: 0, y: 0, z: 0, n: 0 }).get(name); sum.x += x; sum.y += y; sum.z += z; sum.n += 1;
      }
      for (const [name, list] of lists) { // a mesh of just these triangles; the vertex data is shared with the original
        const part = new THREE.BufferGeometry(); for (const key of Object.keys(g.attributes)) part.setAttribute(key, g.attributes[key]); part.setIndex(list); geometries.push(part);
        const solid = new THREE.Mesh(part, src.material), wire = new THREE.Mesh(part, ghost);
        for (const m of [solid, wire]) { m.layers.mask = src.layers.mask; m.frustumCulled = false; chassis.add(m); made.push(m); }
        solid.castShadow = src.castShadow; solid.visible = false;
        if (!byName.has(name)) byName.set(name, { objs: [], wires: [] }); byName.get(name).objs.push(solid); byName.get(name).wires.push(wire);
      }
      src.visible = false; hidden.push(src);
    }
    const riders = ['face_led', 'socket_laser'].map(name => chassis.getObjectByName(name)).filter(Boolean); // the LED matrix and its glow ride on the board
    const parts = [];
    for (const [name, label, axis, dist, at, spin = 0] of ORDER) {
      let entry = byName.get(name), mid = null;
      if (!entry) { // a node of its own: a leg plate, a cam stack, a cell
        const node = chassis.getObjectByName(name); if (!node) continue;
        const wire = node.clone(true); wire.traverse(o => { if (o.isMesh) { o.material = ghost; o.castShadow = false; } }); chassis.add(wire); made.push(wire);
        entry = { objs: [node], wires: [wire] }; mid = node.position.clone();
      } else { const c = centre.get(name); mid = new THREE.Vector3(c.x / c.n, c.y / c.n, c.z / c.n); }
      if (name === 'microbit') entry.objs.push(...riders);
      parts.push({ name, label, axis: new THREE.Vector3(...axis).normalize(), dist, at, spin, mid, locked: false, wires: entry.wires,
        objs: entry.objs.map(o => ({ o, position: o.position.clone(), quaternion: o.quaternion.clone(), visible: o.visible })) });
      for (const item of entry.objs) item.visible = false;
    }
    return { bot, chassis, ghost, made, hidden, geometries, parts };
  }
  function putBack() { // everything exactly as the character module left it
    if (!kit) return;
    for (const p of kit.parts) for (const h of p.objs) { h.o.position.copy(h.position); h.o.quaternion.copy(h.quaternion); h.o.visible = h.visible; }
    for (const m of kit.made) m.removeFromParent();
    for (const m of kit.hidden) m.visible = true;
    for (const g of kit.geometries) { for (const key of Object.keys(g.attributes)) g.deleteAttribute(key); g.dispose(); } // the shared vertex data stays with the original
    kit.ghost.dispose(); kit = null;
  }
  function place(p, tau) { // tau: seconds since this part set off
    if (tau < 0) return false;
    let off = 0, turn = 0;
    if (tau < TRAVEL) { const e = 1 - Math.pow(1 - tau / TRAVEL, 3); off = p.dist * (1 - e) + GAP; turn = p.spin * (1 - e); }
    else if (tau < TRAVEL + HOLD) off = GAP;
    else if (tau < TRAVEL + HOLD + SNAP) { const k = (tau - TRAVEL - HOLD) / SNAP; off = GAP * (1 - k * k); }
    for (const h of p.objs) { h.o.visible = true; h.o.position.copy(h.position).addScaledVector(p.axis, off); h.o.quaternion.copy(h.quaternion); if (turn) h.o.quaternion.multiply(q.setFromAxisAngle(X, turn)); }
    return tau >= TRAVEL + HOLD + SNAP;
  }
  function lock(p) { // the part is home: a click, a mark on the part, a line in the log
    p.locked = true; state.locked += 1; state.shake = 0.12; for (const w of p.wires) w.visible = false;
    sound.clamp(); if (p.spin && Math.abs(p.spin) > 2) sound.servo();
    const mark = document.createElement('i'); v.copy(p.mid); kit.chassis.localToWorld(v).project(camera);
    mark.style.left = ((v.x + 1) / 2 * W) + 'px'; mark.style.top = ((1 - v.y) / 2 * H) + 'px'; ui.marks.append(mark); setTimeout(() => mark.remove(), 700);
    const line = document.createElement('li'); line.innerHTML = `${String(state.locked).padStart(2, '0')} <span></span> <b>LOCK</b>`; line.querySelector('span').textContent = p.label.padEnd(12, ' ');
    ui.log.append(line); while (ui.log.children.length > (H < 460 ? 3 : W < 560 ? 4 : 6)) ui.log.firstChild.remove();
    ui.count.textContent = `${String(state.locked).padStart(2, '0')} / ${kit.parts.length}`; ui.bar.style.width = (state.locked / kit.parts.length * 100) + '%';
  }

  // ---- the camera: it circles the robot, then swings round behind it for the walk in ----
  const radius = () => Math.max(5.4, 4.6 / camera.aspect); // close on a wide screen; far enough on a narrow, upright one for the robot and the parts beside it to fit
  function orbit(angle, r, height, ahead = 0) {
    const lift = camera.aspect < 1 ? 0.04 * r * (1 - ahead) : 0; // on an upright screen the robot stands a little above the middle, clear of the log
    look.set(HOME[0], HOME[1] - lift + ahead * 0.2, HOME[2] + ahead * 1.6);
    camera.position.set(HOME[0] + Math.sin(angle) * r, height, HOME[2] + Math.cos(angle) * r);
    if (state.shake > 0) camera.position.y += Math.sin(state.t * 90) * 0.012 * (state.shake / 0.12);
    camera.lookAt(look);
  }
  function fov(degrees) { if (Math.abs(camera.fov - degrees) > 0.01) { camera.fov = degrees; camera.updateProjectionMatrix(); } }

  // ---- 0 and 1 streaming out of the point the robot walks towards, and the light growing there ----
  function drawStream(dt, k) {
    if (ui.warp.width !== W || ui.warp.height !== H) { ui.warp.width = W; ui.warp.height = H; }
    const c = pen; c.clearRect(0, 0, W, H);
    v.set(0, 0.9, 60).project(camera); const ahead = v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; // the point the robot walks towards, once the camera is behind it
    const cx = ahead ? (v.x + 1) / 2 * W : W / 2, cy = ahead ? (1 - v.y) / 2 * H : H * 0.42, reach = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy));
    const want = Math.floor(30 + 230 * k); while (stream.length < want) stream.push({ a: Math.random() * 6.2832, r: 0.02 + Math.random() * 0.12, d: Math.random() < 0.5 ? '0' : '1', hot: Math.random() < 0.15 });
    const speed = 0.8 + 3.4 * k * k; c.textAlign = 'center'; c.textBaseline = 'middle'; let size = 0;
    for (const p of stream) {
      p.r *= 1 + speed * dt * 1.5; if (p.r > 1.2) { p.a = Math.random() * 6.2832; p.r = 0.02 + Math.random() * 0.06; }
      const s = p.r < 0.22 ? 12 : p.r < 0.55 ? 24 : 36; if (s !== size) { size = s; c.font = `700 ${s}px 'Galmuri11', monospace`; } // whole multiples of the pixel font's size
      c.globalAlpha = Math.min(1, p.r * 5) * (0.3 + 0.7 * k); c.fillStyle = p.hot ? '#c6ffa0' : '#7dff54';
      c.fillText(p.d, Math.round(cx + Math.cos(p.a) * p.r * reach), Math.round(cy + Math.sin(p.a) * p.r * reach));
    }
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, reach * (0.06 + 1.25 * k * k * k));
    glow.addColorStop(0, `rgba(241,255,230,${0.45 + 0.55 * k})`); glow.addColorStop(0.45, `rgba(198,255,160,${0.4 * k})`); glow.addColorStop(1, 'rgba(125,255,84,0)');
    c.globalAlpha = 1; c.globalCompositeOperation = 'lighter'; c.fillStyle = glow; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over';
  }

  // ---- phases ----
  function begin(phase) {
    state.phase = phase; state.t = 0; const bot = getBot();
    if (phase === 'credits') { state.typed = -1; ui.credit.hidden = false; ui.black.style.opacity = 1; }
    if (phase === 'wait') { ui.credit.hidden = true; ui.status.hidden = false; ui.status.classList.remove('corner', 'picked'); ui.status.textContent = 'LOADING UNIT'; }
    if (phase === 'build') {
      bot.root.rotation.y = 0; bot.setDrive(0, 0); bot.cancelCharge(); if (bot.state.dead) bot.revive(); bot.update(0);
      bot.setFace(['00000', '00000', '00000', '00000', '00000']); bot.setHealth(0);
      kit = takeApart(bot); state.holdsBot = true; state.locked = 0; state.angle = -1.05;
      ui.credit.hidden = true; ui.status.hidden = true; ui.hud.hidden = false; ui.log.textContent = ''; ui.marks.textContent = ''; ui.bar.style.width = '0'; ui.count.textContent = `00 / ${kit.parts.length}`;
      ui.black.style.opacity = 0; sound.scan();
    }
    if (phase === 'online') {
      putBack(); state.holdsBot = false; state.cells = 0; bot.setFace('HEART'); sound.boot();
      ui.status.hidden = false; ui.status.textContent = 'BITRUN ONLINE'; ui.status.classList.remove('picked', 'corner'); void ui.status.offsetWidth; ui.status.classList.add('picked');
    }
    if (phase === 'enter') { ui.hud.hidden = true; ui.log.textContent = ''; ui.status.classList.remove('picked'); ui.status.classList.add('corner'); ui.status.textContent = 'ENTERING BIT WORLD'; bot.setFace('HAPPY'); bot.setHealth(3); bot.setDrive(1, 0); stream = []; sound.warp(ENTER); }
    if (phase === 'flash') finish(false);
  }
  function finish(quick) { // the light is at its brightest: the menu takes over underneath and the light fades
    const bot = getBot(); putBack(); state.holdsBot = false; state.active = false; state.phase = 'flash';
    if (bot) bot.setDrive(0, 0);
    fov(30); pen.clearRect(0, 0, ui.warp.width, ui.warp.height);
    for (const part of [ui.black, ui.credit, ui.hud, ui.log, ui.marks, ui.status, ui.skip, ui.warp]) part.hidden = true;
    ui.flash.style.transition = 'none'; ui.flash.style.opacity = 1; el.classList.remove('intro-on'); document.documentElement.classList.remove('intro-lock'); scrollTo(0, 0); el.classList.add('arrive'); void ui.flash.offsetWidth;
    ui.flash.style.transition = `opacity ${quick ? 0.6 : FLASH}s ease-out`; ui.flash.style.opacity = 0;
    sound.arrive(); onLayout(); onDone();
    clearTimeout(doneTimer); doneTimer = setTimeout(() => { if (!state.active) { ui.root.hidden = true; el.classList.remove('arrive'); state.phase = ''; } }, (quick ? 0.6 : FLASH) * 1000 + 80);
  }
  function start() {
    if (state.active) return; clearTimeout(doneTimer);
    state.active = true; state.holdsBot = false; el.classList.remove('arrive'); el.classList.add('intro-on'); document.documentElement.classList.add('intro-lock'); ui.root.hidden = false; // the opening takes the whole window; the page behind does not scroll
    for (const part of [ui.black, ui.warp, ui.marks, ui.log, ui.skip]) part.hidden = false; for (const part of [ui.hud, ui.status, ui.credit]) part.hidden = true;
    ui.flash.style.transition = 'none'; ui.flash.style.opacity = 0; creditLabel.textContent = creditName.textContent = '';
    onLayout(); begin('credits');
  }
  function skip() { if (state.active) finish(true); }
  ui.skip.addEventListener('click', skip);

  function update(dt, w, h) {
    if (!state.active) return; W = w; H = h; state.t += dt; state.shake = Math.max(0, state.shake - dt);
    const t = state.t, bot = getBot(), r = radius();
    if (state.phase === 'credits') {
      const step = CARD + CARD_GAP, i = Math.floor(t / step), local = t - i * step;
      if (i >= CREDITS.length) { begin(bot ? 'build' : 'wait'); return; }
      const [label, name] = CREDITS[i], total = label.length + name.length, typed = Math.floor(clamp01(local / TYPE) * total);
      if (typed !== state.typed) { state.typed = typed; creditLabel.textContent = label.slice(0, typed); creditName.textContent = name.slice(0, Math.max(0, typed - label.length)); if (typed) sound.tick(); }
      ui.credit.style.opacity = local > CARD ? 0 : local > CARD - FADE ? (CARD - local) / FADE : 1;
    } else if (state.phase === 'wait') { if (bot) begin('build'); }
    else if (state.phase === 'build') {
      kit.ghost.opacity = 0.32 * clamp01(t / 0.5);
      for (const p of kit.parts) if (!p.locked && place(p, t - p.at)) lock(p);
      state.angle = -1.05 + 1.5 * smooth(clamp01(t / BUILD)); fov(30); orbit(state.angle, r * (0.86 + 0.14 * smooth(clamp01(t / BUILD))), 1.5 + 0.4 * clamp01(t / BUILD));
      if (t >= BUILD) begin('online');
    } else if (state.phase === 'online') {
      while (state.cells < 3 && t > 0.3 + state.cells * 0.16) { state.cells += 1; bot.setHealth(state.cells); sound.convert(); }
      if (t > 0.85 && bot.state.face !== 'HAPPY') bot.setFace('HAPPY');
      orbit(state.angle + 0.1 * smooth(clamp01(t / ONLINE)), r, 1.9);
      if (t >= ONLINE) { state.angle += 0.1; begin('enter'); }
    } else if (state.phase === 'enter') {
      const k = clamp01(t / ENTER), turn = smooth(clamp01(t / 1.1)); // first the camera swings round behind the robot
      fov(30 + 18 * k * k); orbit(state.angle + (Math.PI - state.angle) * turn, r * (1 - (camera.aspect < 1 ? 0.08 : 0.3) * turn), 1.9 + 0.3 * turn, turn); // on an upright screen it keeps its distance, so the robot stays inside the width
      if (t > 0.8) drawStream(dt, smooth(clamp01((t - 0.8) / (ENTER - 0.8))));
      if (t > ENTER - 0.7) ui.skip.hidden = true; // nothing left to skip once the light takes over
      ui.flash.style.opacity = smooth(clamp01((t - (ENTER - 0.6)) / 0.6));
      if (t >= ENTER) begin('flash');
    }
  }

  return { start, skip, update, state, get active() { return state.active; }, get holdsBot() { return state.active && state.holdsBot; } };
}
