// Single: a third-person shooter sketch. One Bitrun holds a small planet against waves of alien bugs.
// The robot stays on top of the planet and the planet turns under it, so the camera never has to chase it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBitrunCharacter } from './bitrun-character.js';

const R = 70;                                        // planet radius, metres
const MOVE = { forward: 4.4, back: 3, turn: 2.6 };   // m/s, m/s, rad/s
const BOLT_RADIUS = [0.14, 0.22, 0.34];              // how fat each bolt is for hit tests (normal, medium, strong)
const BOLT_HEIGHT = 0.42;                            // bolts settle at this height above the ground and follow the planet's curve
const KINDS = {
  runner: { hp: 1, speed: 3.0, scale: 1, radius: 0.55, tint: 0xffffff },
  brute: { hp: 4, speed: 2.3, scale: 1.8, radius: 0.95, tint: 0xd9a8ff }
};
const UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export function createSingleGame({ stage, loadModel, settings, strings, environment }) {
  const $ = s => stage.querySelector(s);
  const el = { wave: $('#gWave'), kills: $('#gKills'), cells: [...stage.querySelectorAll('#gCells i')], charge: $('#gCharge'), panel: $('#gPanel'), title: $('#gTitle'), text: $('#gText'), button: $('#gBtn'), hint: $('#gHint'), banner: $('#gBanner') };

  // ---- scene: space, a sun, the planet and what lies on it ----
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x10122b); scene.environment = environment; scene.environmentIntensity = 0.3;
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);
  scene.add(new THREE.HemisphereLight(0xd5dcff, 0x3b3652, 0.95));
  const sun = new THREE.DirectionalLight(0xfff1dc, 1.7); sun.position.set(-7, 11, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 0.5, far: 40 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03; scene.add(sun);

  const world = new THREE.Group(); world.position.y = -R; scene.add(world); // everything fixed to the planet lives here
  const planet = new THREE.Mesh(new THREE.SphereGeometry(R, 128, 80), new THREE.MeshLambertMaterial({ color: 0xb9bbcf })); planet.receiveShadow = true; world.add(planet);
  let seed = 20261230; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; // fixed layout every run
  const randomUnit = out => { const u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u); return out.set(s * Math.cos(a), u, s * Math.sin(a)); };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const craters = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 40), new THREE.MeshLambertMaterial({ color: 0x9c9eb6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 260);
  for (let i = 0; i < craters.count; i++) { do randomUnit(v); while (v.y > 0.996); q.setFromUnitVectors(Z, v); const r = 0.6 + rand() * 1.9; m4.compose(v.clone().multiplyScalar(R + 0.015), q, sc.set(r, r, 1)); craters.setMatrixAt(i, m4); }
  craters.receiveShadow = true; world.add(craters);
  const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0x80829a, flatShading: true }), 520);
  for (let i = 0; i < rocks.count; i++) {
    do randomUnit(v); while (v.y > 0.9985); // keep the landing spot clear
    const s = 0.18 + rand() * rand() * 1.1; q.setFromUnitVectors(UP, v).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rand() * 6.28));
    m4.compose(v.clone().multiplyScalar(R + s * 0.25), q, sc.set(s * (0.8 + rand() * 0.6), s * (0.6 + rand() * 0.5), s * (0.8 + rand() * 0.6))); rocks.setMatrixAt(i, m4);
  }
  rocks.castShadow = true; rocks.receiveShadow = true; world.add(rocks);
  const starPos = new Float32Array(700 * 3); for (let i = 0; i < 700; i++) { randomUnit(v).multiplyScalar(420); starPos.set([v.x, v.y, v.z], i * 3); }
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  world.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xe8ecff, size: 1.6, sizeAttenuation: false, depthWrite: false, fog: false })));
  const giant = new THREE.Group(); giant.position.set(210, 150, 330); giant.rotation.set(0.5, 0, 0.35);
  giant.add(new THREE.Mesh(new THREE.SphereGeometry(42, 40, 24), new THREE.MeshBasicMaterial({ color: 0xe6b07c })), new THREE.Mesh(new THREE.RingGeometry(56, 78, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf2dcb8, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })));
  world.add(giant);
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.34, 28), new THREE.MeshBasicMaterial({ color: 0xff3038, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); reticle.visible = false; scene.add(reticle);

  // ---- alien bug: an original six-legged critter built from a few primitives ----
  const tint = (g, hex) => { const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const SHELL = 0x9bd13b, DARK = 0x4f7a1c, EYE = 0xffe14a;
  const bugBody = mergeGeometries([
    tint(new THREE.SphereGeometry(0.34, 14, 10).scale(1, 0.62, 1.45).translate(0, 0.32, -0.05), SHELL),
    tint(new THREE.SphereGeometry(0.2, 12, 8).translate(0, 0.3, 0.5), SHELL),
    tint(new THREE.SphereGeometry(0.06, 8, 6).translate(0.1, 0.38, 0.65), EYE), tint(new THREE.SphereGeometry(0.06, 8, 6).translate(-0.1, 0.38, 0.65), EYE),
    ...[0.18, -0.08, -0.34].map((z, i) => tint(new THREE.ConeGeometry(0.075, 0.3 - i * 0.04, 6).rotateX(-0.5).translate(0, 0.58 - i * 0.03, z), DARK)),
    tint(new THREE.ConeGeometry(0.04, 0.22, 5).rotateX(1.9).translate(0.09, 0.2, 0.72), DARK), tint(new THREE.ConeGeometry(0.04, 0.22, 5).rotateX(1.9).translate(-0.09, 0.2, 0.72), DARK)
  ]);
  const leg = (side, z) => tint(new THREE.BoxGeometry(0.055, 0.36, 0.055).rotateZ(-side * 0.75).translate(side * 0.36, 0.15, z), DARK);
  const legsA = mergeGeometries([leg(1, 0.28), leg(-1, -0.02), leg(1, -0.32)]), legsB = mergeGeometries([leg(-1, 0.28), leg(1, -0.02), leg(-1, -0.32)]);
  const bugMats = {}; for (const [name, k] of Object.entries(KINDS)) bugMats[name] = new THREE.MeshLambertMaterial({ vertexColors: true, color: k.tint });
  const puffGeo = new THREE.SphereGeometry(1, 10, 8);

  // ---- state ----
  const game = { state: 'loading', wave: 0, kills: 0, health: 3, invuln: 0, time: 0, heading: 0, camHeading: 0, speed: 0, toSpawn: [], swarms: [0], spawnEvery: 0.45, spawnTimer: 0, between: 0, overTimer: 0, bannerTimer: 0 };
  const enemies = [], puffs = [], keys = new Set();
  const pointer = new THREE.Vector2(), raycaster = new THREE.Raycaster(), planetSphere = new THREE.Sphere(new THREE.Vector3(0, -R, 0), R), aimPoint = new THREE.Vector3();
  let bot = null, botLod = -1, hasMouse = false, nextId = 1, faceTimer = 0, fireId = null;
  const stick = { id: null, x: 0, y: 0, f: 0, turn: 0 }, coarse = matchMedia('(pointer: coarse)').matches; // touch drag pad
  const pole = new THREE.Vector3(), qInv = new THREE.Quaternion(), a1 = new THREE.Vector3(), a2 = new THREE.Vector3(), a3 = new THREE.Vector3(), basis = new THREE.Matrix4();
  const T = () => strings();

  function hud() {
    el.wave.textContent = T().wave(Math.max(1, game.wave)); el.kills.textContent = T().kills(game.kills);
    el.cells.forEach((c, i) => c.classList.toggle('on', i < game.health));
  }
  function panel() { // the one overlay: before the run, while paused and after it ends
    const s = T(), st = game.state; el.panel.hidden = st === 'playing';
    el.title.textContent = st === 'over' ? s.over : st === 'paused' ? s.paused : s.title;
    el.text.textContent = st === 'over' ? s.result(game.wave, game.kills) : st === 'loading' ? s.loading : s.intro;
    el.button.textContent = st === 'over' ? s.again : st === 'paused' ? s.resume : s.start; el.button.hidden = st === 'loading';
    el.hint.textContent = coarse ? s.hintTouch : s.hint; hud();
  }
  function banner(text, seconds = 2) { el.banner.textContent = text; el.banner.hidden = false; game.bannerTimer = seconds; }
  function setFace(name, seconds) { if (!bot) return; bot.setFace(name); faceTimer = seconds || 0; }

  async function ensureBot() {
    if (bot && botLod === settings.lod) return;
    const gltf = await loadModel(settings.lod);
    if (bot) { bot.dispose(); scene.remove(bot.root); }
    bot = createBitrunCharacter(THREE, gltf, { scale: 10, rootMotion: false, boltSpeed: 40, boltRange: 46, fireInterval: 0.2 }); botLod = settings.lod;
    scene.add(bot.root); bot.setColors(settings.colors); bot.setHealth(game.health);
  }
  function reset() {
    for (const e of enemies) world.remove(e.obj); enemies.length = 0; for (const p of puffs) scene.remove(p.m); puffs.length = 0;
    Object.assign(game, { wave: 0, kills: 0, health: 3, invuln: 0, heading: 0, camHeading: 0, speed: 0, toSpawn: [], between: 1.2, overTimer: 0 });
    world.quaternion.identity(); keys.clear(); releaseStick();
    if (bot) { bot.revive(); bot.dispose(); bot.setColors(settings.colors); bot.setHealth(3); bot.root.rotation.y = 0; bot.setDrive(0, 0); bot.cancelCharge(); bot.setFace('ANGRY'); }
  }
  async function start() {
    if (game.state === 'paused') { game.state = 'playing'; panel(); stage.focus({ preventScroll: true }); return; }
    game.state = 'loading'; panel();
    try { await ensureBot(); } catch (e) { el.text.textContent = e.message; return; }
    reset(); game.state = 'playing'; panel(); stage.focus({ preventScroll: true });
  }
  function pause() { if (game.state !== 'playing') return; game.state = 'paused'; keys.clear(); releaseStick(); if (bot) { bot.cancelCharge(); bot.setDrive(0, 0); } panel(); }
  async function enter() { panel(); if (game.state === 'loading') { try { await ensureBot(); game.state = 'ready'; bot.setFace('HAPPY'); } catch (e) { el.text.textContent = e.message; return; } panel(); } else if (bot) bot.setColors(settings.colors); }

  // ---- waves ----
  function nextWave() {
    game.wave += 1; const n = game.wave, list = [];
    for (let i = 0; i < Math.min(30, 4 + n * 2); i++) list.push('runner');
    for (let i = 0; i < (n >= 3 ? Math.min(6, Math.floor((n - 1) / 2)) : 0); i++) list.push('brute');
    game.toSpawn = list.sort(() => Math.random() - 0.5); game.spawnTimer = 0; banner(T().wave(n)); hud();
    // a wave rushes in from one side (the first two from straight ahead); from wave 4 from two sides and from wave 8 from three, and it arrives faster each time
    const sides = n >= 8 ? 3 : n >= 4 ? 2 : 1, first = game.heading + (Math.random() - 0.5) * (n <= 2 ? 0.6 : 6.28);
    game.swarms = Array.from({ length: sides }, (_, i) => first + i * 6.283 / sides + (Math.random() - 0.5) * 0.8);
    game.spawnEvery = Math.max(0.16, 0.48 - n * 0.035);
  }
  function spawn(kindName) {
    const k = KINDS[kindName], obj = new THREE.Group(), mat = bugMats[kindName];
    const body = new THREE.Mesh(bugBody, mat), la = new THREE.Mesh(legsA, mat), lb = new THREE.Mesh(legsB, mat); for (const m of [body, la, lb]) m.castShadow = true;
    obj.add(body, la, lb); obj.scale.setScalar(k.scale); world.add(obj);
    // just over the horizon, somewhere in this wave's swarm direction
    const az = game.swarms[Math.floor(Math.random() * game.swarms.length)] + (Math.random() - 0.5) * (game.wave <= 2 ? 0.5 : 0.9), phi = (30 + Math.random() * 10) / R;
    const e = new THREE.Vector3(Math.sin(az) * Math.sin(phi), Math.cos(phi), Math.cos(az) * Math.sin(phi)).applyQuaternion(qInv);
    enemies.push({ id: nextId++, kind: kindName, e, hp: k.hp, speed: k.speed + Math.min(2.6, game.wave * 0.17) * (kindName === 'runner' ? 1 : 0.45), scale: k.scale, radius: k.radius, stun: 0, phase: Math.random() * 6.28, obj, body, la, lb, pop: 0, dying: 0 });
  }
  function kill(en) { en.dying = 0.16; game.kills += 1; puff(center(en, a3), 0x9bd13b, 0.5 * en.scale); hud(); }
  function puff(at, color, size) { const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false })); m.position.copy(at); scene.add(m); puffs.push({ m, age: 0, size }); }
  const center = (en, out) => { out.copy(en.e).multiplyScalar(R + 0.32 * en.scale).applyQuaternion(world.quaternion); out.y -= R; return out; }; // world position of a bug's middle
  function damagePlayer() {
    if (game.invuln > 0 || game.state !== 'playing') return;
    game.health -= 1; game.invuln = 1.2; bot.hit(1); bot.setHealth(game.health); hud();
    if (game.health <= 0) { bot.cancelCharge(); bot.setDrive(0, 0); bot.die(); game.overTimer = 1.7; } else setFace('SURPRISED', 0.45);
  }
  function segmentDistanceSq(p0, p1, c) { a1.subVectors(p1, p0); const len = a1.lengthSq(), t = len > 1e-9 ? Math.max(0, Math.min(1, a2.subVectors(c, p0).dot(a1) / len)) : 0; return a2.copy(p0).addScaledVector(a1, t).distanceToSquared(c); }

  function updateEnemies(dt) {
    for (let i = enemies.length - 1; i >= 0; i--) {
      const en = enemies[i];
      if (en.dying > 0) { en.dying -= dt; en.obj.scale.setScalar(en.scale * Math.max(0.01, en.dying / 0.16)); if (en.dying <= 0) { world.remove(en.obj); enemies.splice(i, 1); } continue; }
      const cos = Math.max(-1, Math.min(1, en.e.dot(pole))), angle = Math.acos(cos), dist = angle * R, reach = 0.75 + en.radius;
      if (en.stun > 0) en.stun -= dt;
      else if (dist > reach && bot && !bot.state.dead) {
        a1.crossVectors(en.e, pole); if (a1.lengthSq() > 1e-10) en.e.applyAxisAngle(a1.normalize(), Math.min(en.speed * dt, dist - reach) / R); // run along the great circle to the player
        if (dist > 3) en.e.applyAxisAngle(pole, Math.sin(game.time * 1.3 + en.phase) * 0.9 * dt / (R * Math.max(0.05, Math.sin(angle)))); // weave a little
        en.e.normalize();
      } else if (dist <= reach + 0.05 && bot && !bot.state.dead) { // bite, then bounce back
        damagePlayer(); a1.crossVectors(en.e, pole); if (a1.lengthSq() > 1e-10) en.e.applyAxisAngle(a1.normalize(), -3 / R).normalize(); en.stun = 1;
      }
      // stand on the surface, facing the player
      a2.copy(pole).addScaledVector(en.e, -en.e.dot(pole)); if (a2.lengthSq() < 1e-10) a2.set(1, 0, 0); a2.normalize(); a3.crossVectors(en.e, a2);
      en.obj.position.copy(en.e).multiplyScalar(R); en.obj.quaternion.setFromRotationMatrix(basis.makeBasis(a3, en.e, a2));
      const step = game.time * en.speed * 4.2 + en.phase, moving = en.stun <= 0 ? 1 : 0.2;
      en.la.position.set(0, Math.max(0, Math.sin(step)) * 0.08 * moving, Math.cos(step) * 0.05 * moving); en.lb.position.set(0, Math.max(0, -Math.sin(step)) * 0.08 * moving, -Math.cos(step) * 0.05 * moving);
      en.body.position.y = Math.sin(step * 2) * 0.02; en.pop = Math.max(0, en.pop - dt * 6); en.obj.scale.setScalar(en.scale * (1 + 0.25 * en.pop));
    }
  }
  function updateBolts() {
    for (const b of bot.bolts) {
      if (!b.alive) continue;
      // the planet is small, so a straight shot would fly off into space (or into the ground) before it reaches what the camera sees:
      // bolts bend with the surface instead and keep their compass heading
      a1.subVectors(b.position, planetSphere.center); const height = a1.length() - R; a1.divideScalar(height + R);
      a2.copy(b.direction).addScaledVector(a1, -b.direction.dot(a1));
      if (a2.lengthSq() > 1e-6) {
        b.direction.copy(a2.normalize()).addScaledVector(a1, Math.max(-0.3, Math.min(0.3, (BOLT_HEIGHT - height) * 0.3))).normalize();
        a2.crossVectors(a1, b.direction).normalize(); b.object.quaternion.setFromRotationMatrix(basis.makeBasis(a2, a3.crossVectors(b.direction, a2), b.direction));
      }
      if (height < -0.05) { b.hit(); continue; } // went into the ground
      for (const en of enemies) {
        if (en.dying > 0 || (b.struck && b.struck.has(en.id))) continue;
        const r = en.radius + BOLT_RADIUS[b.level];
        if (segmentDistanceSq(b.previous, b.position, center(en, a3)) > r * r) continue;
        const dmg = Math.min(b.power, en.hp); en.hp -= dmg; b.power -= dmg; (b.struck || (b.struck = new Set())).add(en.id); en.pop = 1;
        if (en.hp <= 0) kill(en);
        if (b.power <= 0) { b.hit(a3.clone()); break; } // a strong bolt keeps going until its power is spent
      }
    }
  }

  // ---- input ----
  const KEYMAP = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
  stage.addEventListener('keydown', e => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (game.state === 'playing') pause(); return; }
    if (game.state !== 'playing') return;
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) bot.setTrigger(true); return; }
    const k = KEYMAP[e.code]; if (k) { e.preventDefault(); keys.add(k); }
  });
  stage.addEventListener('keyup', e => { if (e.code === 'Space') { if (game.state === 'playing' && bot) bot.setTrigger(false); return; } const k = KEYMAP[e.code]; if (k) keys.delete(k); });
  stage.addEventListener('blur', pause);
  // mouse: aim and click. touch: dragging on the left half moves and turns, pressing the right half fires
  const axis = d => { const a = Math.max(-1, Math.min(1, d / 48)); return Math.abs(a) < 0.22 ? 0 : a; };
  function releaseStick() { stick.id = null; stick.f = stick.turn = 0; fireId = null; }
  stage.addEventListener('pointermove', e => {
    if (e.pointerId === stick.id) { stick.f = axis(stick.y - e.clientY); stick.turn = axis(stick.x - e.clientX); return; }
    const r = stage.getBoundingClientRect(); pointer.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); hasMouse = e.pointerType === 'mouse';
  });
  stage.addEventListener('pointerdown', e => {
    if (game.state !== 'playing' || e.button !== 0 || e.target.closest('button')) return;
    stage.focus({ preventScroll: true }); try { stage.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
    const r = stage.getBoundingClientRect();
    if (e.pointerType !== 'mouse' && stick.id === null && e.clientX - r.left < r.width * 0.5) { hasMouse = false; Object.assign(stick, { id: e.pointerId, x: e.clientX, y: e.clientY, f: 0, turn: 0 }); return; }
    if (e.pointerType !== 'mouse') hasMouse = false;
    fireId = e.pointerId; bot.setTrigger(true);
  });
  for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, e => {
    if (e.pointerId === stick.id) { stick.id = null; stick.f = stick.turn = 0; return; }
    if (fireId !== null && e.pointerId !== fireId) return;
    fireId = null; if (game.state === 'playing' && bot) bot.setTrigger(false);
  });
  el.button.addEventListener('click', start);

  // ---- frame ----
  function update(dt) {
    if (!bot) return;
    sun.castShadow = settings.shadows;
    if (game.bannerTimer > 0 && (game.bannerTimer -= dt) <= 0) el.banner.hidden = true;
    if (faceTimer > 0 && (faceTimer -= dt) <= 0 && !bot.state.dead) bot.setFace('ANGRY');
    const playing = game.state === 'playing';
    if (playing) {
      game.time += dt; game.invuln = Math.max(0, game.invuln - dt);
      const alive = !bot.state.dead, clamp1 = x => Math.max(-1, Math.min(1, x));
      const f = alive ? clamp1((keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) + stick.f) : 0, turn = alive ? clamp1((keys.has('l') ? 1 : 0) - (keys.has('r') ? 1 : 0) + stick.turn) : 0;
      if (alive) bot.setDrive(f, turn * (f ? 0.45 : 1)); // the legs show the same differential drive the body follows
      game.speed += (f * (f > 0 ? MOVE.forward : MOVE.back) - game.speed) * Math.min(1, dt * 9);
      game.heading += turn * MOVE.turn * dt; bot.root.rotation.y = game.heading;
      // walking turns the planet under the robot
      const d = game.speed * dt; if (d) world.quaternion.premultiply(q.setFromAxisAngle(a1.set(-Math.cos(game.heading), 0, Math.sin(game.heading)), d / R)).normalize();
      pole.set(0, 1, 0).applyQuaternion(qInv.copy(world.quaternion).invert());
      // waves
      if (alive) {
        if (game.toSpawn.length) { if ((game.spawnTimer -= dt) <= 0) { spawn(game.toSpawn.pop()); game.spawnTimer = game.spawnEvery; } }
        else if (!enemies.length) { if (game.between <= 0) { game.between = 2.4; if (game.wave > 0 && game.health < 3) { game.health += 1; bot.setHealth(game.health); banner(T().clear, 2); } } if ((game.between -= dt) <= 0) nextWave(); }
      }
      updateEnemies(dt);
      // aim: the mouse points at the ground; without a mouse the nearest bug in front is picked
      if (alive) {
        let aimed = false;
        if (hasMouse) {
          raycaster.setFromCamera(pointer, camera); aimed = !!raycaster.ray.intersectSphere(planetSphere, aimPoint);
          if (aimed) aimPoint.addScaledVector(a1.subVectors(aimPoint, planetSphere.center).normalize(), 0.34); else { raycaster.ray.at(45, aimPoint); aimed = true; }
          let snap = 1.7 * 1.7, hit = null; for (const en of enemies) { if (en.dying > 0) continue; const dsq = center(en, a3).distanceToSquared(aimPoint); if (dsq < snap) { snap = dsq; hit = en; } } // a bug close to the cursor pulls the aim onto itself
          if (hit) center(hit, aimPoint);
        }
        else { let best = 24 * 24; for (const en of enemies) { if (en.dying > 0) continue; center(en, a3); const dsq = a3.lengthSq(), ang = Math.atan2(a3.x, a3.z) - game.heading; if (dsq < best && Math.cos(ang) > 0.76) { best = dsq; aimPoint.copy(a3); aimed = true; } } }
        if (aimed) bot.aimAt(aimPoint); else bot.aim(0, -0.04);
        reticle.visible = aimed && hasMouse; if (reticle.visible) { a1.subVectors(aimPoint, planetSphere.center).normalize(); reticle.position.copy(aimPoint).addScaledVector(a1, -0.3); reticle.quaternion.setFromUnitVectors(Z, a1); reticle.material.color.set(bot.state.aimInCone ? 0xff3038 : 0x8a8ea8); }
      } else reticle.visible = false;
    }
    bot.update(game.state === 'paused' ? 0 : dt);
    if (playing) {
      updateBolts();
      if (game.overTimer > 0 && (game.overTimer -= dt) <= 0) { game.state = 'over'; reticle.visible = false; panel(); }
    }
    for (let i = puffs.length - 1; i >= 0; i--) { const p = puffs[i]; p.age += dt; const k = p.age / 0.22; p.m.scale.setScalar(p.size * (0.4 + 1.6 * k)); p.m.material.opacity = Math.max(0, 0.85 * (1 - k)); if (k >= 1) { scene.remove(p.m); p.m.material.dispose(); puffs.splice(i, 1); } }
    el.charge.style.width = (bot.state.trigger ? Math.min(100, bot.state.hold / 3 * 100) : 0) + '%';
    // third-person camera: behind and above, looking over the robot at the ground ahead
    let dh = game.heading - game.camHeading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); game.camHeading += dh * Math.min(1, dt * 6 || 1);
    const sx = Math.sin(game.camHeading), cz = Math.cos(game.camHeading);
    camera.position.set(-sx * 6, 4.2, -cz * 6); camera.lookAt(sx * 2, 0.3, cz * 2);
  }
  function resize(w, h) { camera.aspect = w / h; camera.fov = Math.min(76, Math.max(50, 2 * Math.atan(0.4663 * 1.25 / camera.aspect) * 180 / Math.PI)); camera.updateProjectionMatrix(); } // a tall phone screen gets a wider lens

  panel();
  return { scene, camera, update, resize, enter, pause, relabel: panel, get state() { return game.state; }, get bot() { return bot; }, game, enemies };
}
