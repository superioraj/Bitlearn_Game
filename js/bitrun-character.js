// Bitrun TPS character runtime for Three.js (tested with three@0.170.0).
// Drives the rig in bitrun_LOD*.glb without a physics engine: the cam, slot and
// stance geometry are solved in closed form from the values stored in the GLB.
// The weapon is the micro:bit itself: laser bolts leave the 5x5 LED matrix as long, thin lines of light.
//
//   import { createBitrunCharacter } from './js/bitrun-character.js';
//   const gltf = await new GLTFLoader().loadAsync('bitrun_LOD1.glb');
//   const bot = createBitrunCharacter(THREE, gltf, { scale: 10 });
//   scene.add(bot.root);
//   bot.setDrive(1, 0);            // forward, turn  (-1..1)
//   bot.aimAt(targetWorldPoint);   // steers the shot inside its cone
//   bot.setTrigger(true);          // key down: starts gathering the laser on the LEDs
//   bot.setTrigger(false);         // key up: tap = normal bolt, 2 s = medium, 3 s or more = strong
//   const move = bot.update(dt);   // call every frame; walks the robot and flies the bolts
//   for (const b of bot.bolts) { /* test the segment b.previous -> b.position, then b.hit(point) */ }

export const FACE_NAMES = ['HAPPY', 'ANGRY', 'SAD', 'SURPRISED', 'TARGET', 'HEART', 'SKULL', 'ASLEEP', 'YES', 'NO'];
const TAU = Math.PI * 2, RAD = Math.PI / 180, FULL = ['11111', '11111', '11111', '11111', '11111'], MUZZLE = ['00000', '01110', '01110', '01110', '00000'];
// charge meter order on the LEDs: the outer ring first (16 LEDs), then the inner ring, the centre last
const SPIRAL = [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [4, 1], [4, 0], [3, 0], [2, 0], [1, 0], [1, 1], [1, 2], [1, 3], [2, 3], [3, 3], [3, 2], [3, 1], [2, 1], [2, 2]];

export function createBitrunCharacter(THREE, gltf, options = {}) {
  const { scale = 10, maxRevPerSec = 3, strideGain = 1, rootMotion = true, ledColor = 0xff3038, boltSpeed = 26, boltRange = 60, fireInterval = 0.22, chargeMid = 2, chargeFull = 3, chargeLight = true, projectileParent = null, layer = 0 } = options; // ledColor: the micro:bit LED red. layer: render layer for the robot and its bolts (0 = the default layer)
  const root = gltf.scene.getObjectByName('Bitrun') || gltf.scene;
  const meta = root.userData, gait = meta.gait, laser = meta.laser;
  root.scale.setScalar(scale);
  const node = name => root.getObjectByName(name);
  const chassis = node('chassis'), camL = node('cam_L'), camR = node('cam_R'), laserSocket = node(laser.socket);
  const legs = ['leg_L_0', 'leg_L_1', 'leg_R_0', 'leg_R_1'].map(name => { const o = node(name); return { o, sign: o.userData.phaseSign, left: o.userData.cam === 'cam_L', x: o.position.x }; });

  // ---- mechanism (millimetres, as measured from the CAD) ----
  const ECC = gait.eccentricityMm, PIN = gait.guidePinYZMm, TRACK = gait.trackMm, N = gait.samples, STRIDE = gait.strideMmPerRev;
  const lerpTable = (arr, psi) => { const u = ((psi / TAU) % 1 + 1) % 1 * N, i = Math.floor(u) % N, f = u - Math.floor(u); return arr[i] * (1 - f) + arr[(i + 1) % N] * f; };
  const advance = psi => { const u = psi / TAU, k = Math.floor(u), f = (u - k) * N, i = Math.min(N - 1, Math.floor(f)), a0 = gait.advanceMm[i], a1 = i + 1 < N ? gait.advanceMm[i + 1] : STRIDE; return k * STRIDE + a0 + (a1 - a0) * (f - i); };
  function legPose(sign, psi) { const cy = -sign * ECC * Math.sin(psi), cz = sign * ECC * Math.cos(psi); return { cy, cz, phi: Math.atan2(PIN[1] - cz, PIN[0] - cy) }; }

  // ---- materials the game changes at run time ----
  const materials = new Map();
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; materials.set(o.material.name, o.material); } });
  const ledMat = materials.get('M_LED'), bodyMat = materials.get('M_Body');
  const colorSlots = {}; for (const [slot, name] of Object.entries(meta.colorSlots)) colorSlots[slot] = materials.get(name); // body, leg_L_0, leg_L_1, leg_R_0, leg_R_1
  const ledData = new Uint8Array(8 * 8 * 4), ledTex = new THREE.DataTexture(ledData, 8, 8, THREE.RGBAFormat);
  ledTex.magFilter = ledTex.minFilter = THREE.NearestFilter; ledTex.generateMipmaps = false; ledTex.flipY = false; ledTex.colorSpace = THREE.SRGBColorSpace;
  ledMat.emissiveMap = ledTex; ledMat.emissive.set(ledColor); ledMat.emissiveIntensity = 1.6; ledMat.needsUpdate = true;
  const batteries = [1, 2, 3].map(i => { const o = node('battery_' + i); o.material = o.material.clone(); o.material.name = 'M_Battery_' + i; o.material.vertexColors = false; return o; });

  const state = {
    psiL: gait.restCamAngleRad, psiR: gait.restCamAngleRad, revL: 0, revR: 0, tgtL: 0, tgtR: 0,
    aimMode: 'local', aimYaw: 0, aimPitch: 0, aimPoint: new THREE.Vector3(), yaw: 0, pitch: 0, aimInCone: true,
    trigger: false, hold: 0, charge: 0, level: 0, cooldown: 0, flash: 0, flashLevel: 0,
    joltPitch: 0, joltVel: 0, joltRoll: 0, time: 0, health: 3, face: 'HAPPY', faceRows: meta.faces.HAPPY, dead: false, broken: false, clip: null
  };
  const cone = { yaw: laser.coneYawDeg * RAD, down: laser.conePitchDeg[0] * RAD, up: laser.conePitchDeg[1] * RAD, slew: 14 };
  const qPitch = new THREE.Quaternion(), qRoll = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);

  // ---- baked clips (Death, and the rest for engines without this runtime) ----
  const mixer = new THREE.AnimationMixer(root), actions = {};
  for (const clip of gltf.animations) { const a = mixer.clipAction(clip); a.clampWhenFinished = true; actions[clip.name] = a; }

  // ---- laser bolts: a long, thin, white-hot line in a sheath of the LED colour, with a flare at its tip.
  //      Seen from behind, a bolt flying away is strongly foreshortened, so it has to be metres long to read as a beam and not as a missile. ----
  const SHOTS = [ // sizes in metres at real scale; speed is a multiplier. len: the line; core, sheath: their radii; trail: the faint tail behind
    { name: 'normal', len: 0.38, core: 0.0022, sheath: 0.0056, trail: 0.16, flare: 0.05, spark: 1, speed: 1, power: 1, recoil: 0.55, flash: 1 },
    { name: 'medium', len: 0.50, core: 0.0036, sheath: 0.0092, trail: 0.22, flare: 0.095, spark: 1.5, speed: 1.1, power: 2, recoil: 1.3, flash: 1.3 },
    { name: 'strong', len: 0.66, core: 0.0058, sheath: 0.0142, trail: 0.30, flare: 0.16, spark: 2.6, speed: 1.25, power: 4, recoil: 2.8, flash: 1.8 }
  ];
  // soft flare: a round glow with a faint horizontal streak, tinted with the LED colour
  function flareTexture() {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    let grad = g.createRadialGradient(64, 64, 0, 64, 64, 64); grad.addColorStop(0, 'rgba(255,255,255,0.85)'); grad.addColorStop(0.22, 'rgba(255,255,255,0.32)'); grad.addColorStop(0.55, 'rgba(255,255,255,0.08)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    g.save(); g.translate(64, 64); g.scale(1, 0.05); grad = g.createRadialGradient(0, 0, 0, 0, 0, 64); grad.addColorStop(0, 'rgba(255,255,255,0.5)'); grad.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = grad; g.beginPath(); g.arc(0, 0, 64, 0, TAU); g.fill(); g.restore();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const flareMap = flareTexture(), flareMat = opacity => new THREE.SpriteMaterial({ map: flareMap, color: ledColor, transparent: true, opacity, depthWrite: false, toneMapped: false });
  // light is not inked: none of these write depth, so the outline pass of a cel-shaded game leaves the beam alone
  const light = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });
  const WHITE = new THREE.Color(0xffffff), coreColor = hex => new THREE.Color(hex).lerp(WHITE, 0.82);
  const boltMat = light(ledColor, 0.55), haloMat = light(ledColor, 0.15), coreMat = light(coreColor(ledColor), 1), trailMat = light(ledColor, 0.26); trailMat.side = THREE.DoubleSide;
  const boltFlareMats = [flareMat(0.5), flareMat(0.6), flareMat(0.72)], tinted = [boltMat, haloMat, trailMat, ...boltFlareMats];
  const lineGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false); lineGeo.rotateX(Math.PI / 2); lineGeo.translate(0, 0, -0.5);       // radius 1, from the tip (z = 0) back to z = -1
  const trailGeo = new THREE.CylinderGeometry(1, 0, 1, 8, 1, true); trailGeo.rotateX(Math.PI / 2); trailGeo.translate(0, 0, -0.5);        // a tail that tapers to a point behind the line
  const sphereGeo = new THREE.SphereGeometry(1, 14, 10), bolts = [], sparks = [];
  function spawnBolt(shot, level) {
    const parent = projectileParent || root.parent; if (!parent) return null; // bolts fly in world space, beside the robot in the scene
    const kind = SHOTS[level], object = new THREE.Group(), core = new THREE.Mesh(lineGeo, coreMat), sheath = new THREE.Mesh(lineGeo, boltMat), halo = new THREE.Mesh(lineGeo, haloMat), trail = new THREE.Mesh(trailGeo, trailMat);
    object.name = 'laser_bolt_' + kind.name; core.renderOrder = 3; sheath.renderOrder = 2; halo.renderOrder = 1; object.add(halo, sheath, core, trail);
    if (flareMap) { const flare = new THREE.Sprite(boltFlareMats[level]); flare.scale.setScalar(kind.flare); flare.renderOrder = 4; object.add(flare); }
    object.traverse(o => { o.frustumCulled = false; if (layer) o.layers.set(layer); });
    tmp.crossVectors(UP, shot.direction); if (tmp.lengthSq() < 1e-6) tmp.set(1, 0, 0); tmp.normalize(); tmp2.crossVectors(shot.direction, tmp);
    object.quaternion.setFromRotationMatrix(tmpM.makeBasis(tmp, tmp2, shot.direction)); object.scale.setScalar(scale);
    object.position.copy(shot.origin); parent.add(object); // the tip starts at the LED matrix and the line grows out of it
    const top = boltSpeed * kind.speed, bolt = { object, position: object.position, previous: object.position.clone(), direction: shot.direction.clone(), level, kind: kind.name, power: kind.power, top, speed: top * 0.7, age: 0, run: 0, life: boltRange / top, alive: true, inCone: shot.inCone,
      stretch() { // the line is as long as the way it has come, up to its full length; the faint tail follows
        const len = Math.max(0.002, Math.min(kind.len, bolt.run / scale)), tail = Math.max(0.0001, Math.min(kind.trail, bolt.run / scale - len));
        core.scale.set(kind.core, kind.core, len); sheath.scale.set(kind.sheath, kind.sheath, len); halo.scale.set(kind.sheath * 1.8, kind.sheath * 1.8, len * 1.03);
        trail.position.z = -len; trail.scale.set(kind.sheath, kind.sheath, tail); trail.visible = tail > 0.001;
      },
      hit(point) { if (!bolt.alive) return; if (point) object.position.copy(point); bolt.alive = false; spark(object.position, kind.spark); } };
    bolt.stretch(); bolts.push(bolt); return bolt;
  }
  function spark(at, size) { // small flash where a bolt ends
    const parent = projectileParent || root.parent; if (!parent) return;
    const m = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: boltMat.color, transparent: true, depthWrite: false, toneMapped: false })); m.position.copy(at); parent.add(m); sparks.push({ m, age: 0, size: 0.014 * scale * size });
  }
  function updateBolts(dt) {
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      if (b.alive) {
        b.age += dt; b.speed = b.top * (0.7 + 0.3 * Math.min(1, b.age / 0.08)); // leaves a little slower, then is at full speed almost at once
        b.previous.copy(b.position); b.position.addScaledVector(b.direction, b.speed * dt); b.run += b.speed * dt; b.stretch();
        if (b.age >= b.life) b.alive = false;
      }
      if (!b.alive) { b.object.removeFromParent(); bolts.splice(i, 1); }
    }
    for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.age += dt; const k = s.age / 0.16; s.m.scale.setScalar(s.size * (1 + 5 * k)); s.m.material.opacity = Math.max(0, 1 - k); if (k >= 1) { s.m.removeFromParent(); s.m.material.dispose(); sparks.splice(i, 1); } }
  }
  // gathering effect on the LED face: a small ball of light, its flare and (optionally) a red light on the robot's own parts
  const orb = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: ledColor, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false })); orb.position.z = 0.005; orb.visible = false; laserSocket.add(orb);
  const faceFlare = flareMap ? new THREE.Sprite(flareMat(0)) : null; if (faceFlare) { faceFlare.position.z = 0.006; faceFlare.visible = false; laserSocket.add(faceFlare); tinted.push(faceFlare.material); }
  const glow = chargeLight ? new THREE.PointLight(ledColor, 0, 0.4 * scale, 2) : null; if (glow) { glow.position.z = 0.02; laserSocket.add(glow); }
  tinted.push(orb.material);
  // glare: long thin rays through a bright centre, the look of a light too strong for the lens. It grows with the charge and shows round the robot's outline from behind.
  function glareTexture() {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.translate(128, 128);
    for (const [angle, reach, thin, alpha] of [[0, 128, 0.016, 0.95], [Math.PI / 2, 128, 0.016, 0.95], [Math.PI / 4, 84, 0.02, 0.55], [-Math.PI / 4, 84, 0.02, 0.55]]) {
      g.save(); g.rotate(angle); g.scale(1, thin); const ray = g.createRadialGradient(0, 0, 0, 0, 0, reach); ray.addColorStop(0, `rgba(255,255,255,${alpha})`); ray.addColorStop(0.5, `rgba(255,255,255,${alpha * 0.35})`); ray.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = ray; g.beginPath(); g.arc(0, 0, reach, 0, TAU); g.fill(); g.restore();
    }
    const core = g.createRadialGradient(0, 0, 0, 0, 0, 30); core.addColorStop(0, 'rgba(255,255,255,1)'); core.addColorStop(0.35, 'rgba(255,255,255,0.5)'); core.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = core; g.beginPath(); g.arc(0, 0, 30, 0, TAU); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function ringTexture() { // a thin circle: it runs outward each time the charge reaches the next strength
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.shadowColor = '#fff'; g.shadowBlur = 8; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 4; g.beginPath(); g.arc(64, 64, 50, 0, TAU); g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const glareColor = hex => new THREE.Color(hex).lerp(WHITE, 0.35);
  const fxSprite = (map, color) => { if (!map) return null; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })); sp.position.z = 0.008; sp.visible = false; laserSocket.add(sp); return sp; };
  const glare = fxSprite(glareTexture(), glareColor(ledColor)), ring = fxSprite(ringTexture(), glareColor(ledColor));
  // motes: small lights drawn in towards the LED matrix while the laser gathers, faster and thicker the longer it is held
  const motes = flareMap ? Array.from({ length: 12 }, () => { const sp = new THREE.Sprite(flareMat(0)); sp.visible = false; laserSocket.add(sp); tinted.push(sp.material); return { sp, t: 1, dir: new THREE.Vector3(), reach: 0, life: 0.4, size: 0.01 }; }) : [];
  let ringT = -1, ringLevel = 0;

  function drawFace(rows) {
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) { const o = (r * 8 + c) * 4, on = rows[r][c] === '1' ? 255 : 0; ledData[o] = ledData[o + 1] = ledData[o + 2] = on; ledData[o + 3] = 255; }
    ledTex.needsUpdate = true;
  }
  function setFace(face) {
    const rows = typeof face === 'string' ? meta.faces[face] : face; if (!rows) return;
    state.face = typeof face === 'string' ? face : 'CUSTOM'; state.faceRows = rows;
    if (ledKey === 'face') drawFace(rows);
  }
  function setHealth(cells) {
    state.health = Math.max(0, Math.min(3, cells));
    batteries.forEach((b, i) => { // battery_1 is the top cell and drains first
      const fill = Math.max(0, Math.min(1, state.health - (2 - i)));
      b.material.color.setRGB(0.1 + 0.9 * fill, 0.1 + 0.9 * fill, 0.1 + 0.9 * fill);
      b.material.emissive.copy(bodyMat.color).multiplyScalar(0.55 * fill); b.userData.fill = fill;
    });
  }
  // colour customising: part is 'body', one of the four leg slots, 'legs' (all four) or 'all'
  function setColor(part, hex) {
    const slots = part === 'all' ? Object.keys(colorSlots) : part === 'legs' ? Object.keys(colorSlots).filter(k => k !== 'body') : [part];
    for (const k of slots) if (colorSlots[k]) colorSlots[k].color.set(hex);
    setHealth(state.health); // the battery cells glow in the body colour
  }
  function setColors(map) { for (const [part, hex] of Object.entries(map)) if (colorSlots[part]) colorSlots[part].color.set(hex); setHealth(state.health); }
  function getColors() { const out = {}; for (const [k, m] of Object.entries(colorSlots)) out[k] = '#' + m.color.getHexString(); return out; }
  function setTeamColor(hex) { setColor('all', hex); }
  function setLedColor(hex) { ledMat.emissive.set(hex); for (const m of tinted) m.color.set(hex); coreMat.color.copy(coreColor(hex)); if (glow) glow.color.set(hex); for (const sp of [glare, ring]) if (sp) sp.material.color.copy(glareColor(hex)); }
  function setDrive(forward, turn = 0) { // differential drive: turn > 0 steers left
    const l = Math.max(-1, Math.min(1, forward - turn)), r = Math.max(-1, Math.min(1, forward + turn));
    state.tgtL = l * maxRevPerSec; state.tgtR = r * maxRevPerSec;
  }
  function setCamSpeed(revLeft, revRight = revLeft) { state.tgtL = revLeft; state.tgtR = revRight; }

  // ---- aiming: angles are relative to the robot's level forward axis; yaw > 0 is left, pitch > 0 is up ----
  function aim(yaw, pitch) { state.aimMode = 'local'; state.aimYaw = yaw; state.aimPitch = pitch; }
  function aimAt(worldPoint) { state.aimMode = 'world'; state.aimPoint.copy(worldPoint); }
  function emitterLocal(out) { root.updateWorldMatrix(true, true); laserSocket.getWorldPosition(out); return root.worldToLocal(out); } // LED matrix centre in root space
  function steer(dt) {
    let ty = state.aimYaw, tp = state.aimPitch;
    if (state.aimMode === 'world') {
      emitterLocal(tmp); tmp2.copy(state.aimPoint); root.worldToLocal(tmp2).sub(tmp);
      ty = Math.atan2(tmp2.x, tmp2.z); tp = Math.atan2(tmp2.y, Math.hypot(tmp2.x, tmp2.z));
    }
    const cy = Math.max(-cone.yaw, Math.min(cone.yaw, ty)), cp = Math.max(cone.down, Math.min(cone.up, tp));
    state.aimInCone = Math.abs(cy - ty) < 1e-4 && Math.abs(cp - tp) < 1e-4; // false: the body has to turn before a shot can reach the target
    const step = cone.slew * dt; state.yaw += Math.max(-step, Math.min(step, cy - state.yaw)); state.pitch += Math.max(-step, Math.min(step, cp - state.pitch));
  }
  const localDir = out => out.set(Math.sin(state.yaw) * Math.cos(state.pitch), Math.sin(state.pitch), Math.cos(state.yaw) * Math.cos(state.pitch));
  function laserRay() { // where the next bolt will leave and which way, in world space
    const origin = new THREE.Vector3(), direction = new THREE.Vector3();
    root.updateWorldMatrix(true, true); laserSocket.getWorldPosition(origin);
    localDir(direction).applyQuaternion(root.getWorldQuaternion(tmpQ)).normalize();
    return { origin, direction, inCone: state.aimInCone };
  }
  // ---- trigger: tap = normal bolt; held chargeMid s = medium; held chargeFull s or more = strong, kept until release ----
  const levelNow = () => state.hold >= chargeFull ? 2 : state.hold >= chargeMid ? 1 : 0;
  function shoot(level) {
    if (state.dead || state.clip || (level === 0 && state.cooldown > 0)) return null;
    const kind = SHOTS[level]; steer(1); state.cooldown = fireInterval; state.flash = kind.flash; state.flashLevel = level; state.joltVel -= kind.recoil;
    return spawnBolt(laserRay(), level);
  }
  function setTrigger(down) { // returns the bolt on release (null on press, while cooling down or dead)
    if (down) { if (!state.trigger && !state.dead && !state.clip) { state.trigger = true; state.hold = 0; } return null; }
    if (!state.trigger) return null;
    const level = levelNow(); state.trigger = false; state.hold = 0; state.charge = 0; state.level = 0;
    return shoot(level);
  }
  function fire(level = 0) { return shoot(level); } // immediate shot: 0 normal, 1 medium, 2 strong
  function cancelCharge() { state.trigger = false; state.hold = 0; state.charge = 0; state.level = 0; } // lets go of the trigger without shooting (pause, menu)
  function hit(strength = 1) { state.joltVel -= 2.4 * strength; state.joltRoll = 0.06 * strength * (Math.random() < 0.5 ? -1 : 1); }
  function play(name, { loop = false, fade = 0.12 } = {}) {
    const a = actions[name]; if (!a) return null;
    if (state.clip && state.clip !== a) state.clip.fadeOut(fade);
    a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.fadeIn(fade).play(); state.clip = a; return a;
  }
  function stopClip() { if (state.clip) { state.clip.stop(); state.clip = null; } }
  function die() { if (state.dead) return; state.dead = true; state.trigger = false; state.hold = state.charge = state.flash = 0; state.tgtL = state.tgtR = 0; play('Death'); setFace('SKULL'); }
  function revive() { if (state.broken) mend(); state.dead = false; stopClip(); state.joltPitch = state.joltVel = 0; setFace('HAPPY'); setHealth(3); }

  // ---- breaking apart: leg plates, cam stacks and batteries fly off and the body drops. Each piece is a box that falls,
  //      bounces and is tipped towards lying flat, all in the robot's own space (so it looks the same at any scale). revive() puts everything back. ----
  const wreck = [], tmpQ2 = new THREE.Quaternion(), rnd = (a, b) => a + Math.random() * (b - a), GRAVITY = 1.6, TIP = 0.15, AXES = [X, UP, Z];
  function boxOf(node) { // bounds of a node's meshes in the node's own frame
    const box = new THREE.Box3(), part = new THREE.Box3(), inv = new THREE.Matrix4().copy(node.matrixWorld).invert(), m = new THREE.Matrix4();
    node.traverse(o => { if (!o.isMesh || !o.visible) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); box.union(part.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld))); });
    return box;
  }
  function launch(node, speed, lift, spin, temp = false) {
    const home = { parent: node.parent, position: node.position.clone(), quaternion: node.quaternion.clone() };
    if (node.parent !== root) root.attach(node); // same place, but now it moves in the root's space
    node.updateWorldMatrix(true, true);
    const box = boxOf(node), mid = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5), c = mid.clone().applyQuaternion(node.quaternion).add(node.position);
    const out = new THREE.Vector3(c.x + rnd(-0.01, 0.01), 0, c.z + rnd(-0.01, 0.01)); if (out.lengthSq() < 1e-8) out.set(1, 0, 0); out.normalize().multiplyScalar(speed).setY(lift);
    wreck.push({ node, home, temp, mid, half, thin: half.x <= half.y && half.x <= half.z ? 0 : half.y <= half.z ? 1 : 2, c, v: out, w: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(spin), rest: 0, asleep: false });
  }
  function shatter() {
    if (state.broken) return;
    stopClip(); state.dead = true; state.broken = true; state.trigger = false; state.hold = state.charge = state.flash = 0; state.tgtL = state.tgtR = state.revL = state.revR = 0; state.joltPitch = state.joltVel = state.joltRoll = 0;
    setFace(['00000', '00000', '00000', '00000', '00000']); applyPose(); root.updateWorldMatrix(true, true);
    for (const l of legs) launch(l.o, rnd(0.14, 0.3), rnd(0.42, 0.66), rnd(5, 10));
    for (const cam of [camL, camR]) launch(cam, rnd(0.18, 0.34), rnd(0.32, 0.52), rnd(6, 12));
    for (const b of batteries) launch(b, rnd(0.06, 0.22), rnd(0.55, 0.8), rnd(6, 12));
    launch(chassis, rnd(0.02, 0.06), 0.3, rnd(1.5, 3)); // last, so its bounds no longer hold the pieces that left
    const skins = [...materials.values()].filter(m => /^M_(Body|Leg)/.test(m.name)); // splinters in the robot's own colours
    for (let i = 0; i < 14 && skins.length; i++) {
      const size = rnd(0.004, 0.009), m = new THREE.Mesh(new THREE.BoxGeometry(size, size * rnd(0.3, 1), size * rnd(0.5, 1.4)), skins[i % skins.length]);
      m.position.set(rnd(-0.06, 0.06), chassis.position.y + rnd(-0.012, 0.02), rnd(-0.03, 0.03)); m.castShadow = true; if (layer) m.layers.set(layer); root.add(m);
      launch(m, rnd(0.18, 0.55), rnd(0.35, 0.85), rnd(10, 22), true);
    }
    spark(chassis.getWorldPosition(tmp), 2.4);
  }
  function mend() {
    for (const p of wreck) {
      if (p.temp) { p.node.removeFromParent(); p.node.geometry.dispose(); continue; }
      p.home.parent.add(p.node); p.node.position.copy(p.home.position); p.node.quaternion.copy(p.home.quaternion);
    }
    wreck.length = 0; state.broken = false; applyPose();
  }
  // how far a piece's box reaches above its centre when turned by q. Leaving out the thinnest side (skip) gives the height a piece "wants" to lose:
  // it is lowest when the piece lies flat, so following it down tips every piece over instead of leaving it balanced on an edge.
  function reach(p, q, skip) { let h = 0; for (let i = 0; i < 3; i++) if (i !== skip) h += Math.abs(tmp2.copy(AXES[i]).applyQuaternion(q).y) * p.half.getComponent(i); return h; }
  function stepWreck(dt) {
    for (const p of wreck) {
      if (p.asleep) continue;
      const q = p.node.quaternion, spin = p.w.length();
      p.v.y -= GRAVITY * dt; p.c.addScaledVector(p.v, dt);
      if (spin > 1e-5) q.premultiply(tmpQ.setFromAxisAngle(tmp.copy(p.w).divideScalar(spin), spin * dt)).normalize();
      const floor = reach(p, q, -1);
      if (p.c.y <= floor) {
        p.c.y = floor; if (p.v.y < 0) p.v.y = p.v.y < -0.12 ? -p.v.y * 0.32 : 0;       // bounce, then stay down
        const drag = Math.max(0, 1 - 6 * dt); p.v.x *= drag; p.v.z *= drag; p.w.multiplyScalar(drag);
        const size = p.half.x + p.half.y + p.half.z || 1, here = reach(p, q, p.thin); let settled = true;
        for (const axis of [X, Z]) { // tip about each level axis, towards whichever side is lower
          const a = reach(p, tmpQ2.setFromAxisAngle(axis, TIP).multiply(q), p.thin), b = reach(p, tmpQ2.setFromAxisAngle(axis, -TIP).multiply(q), p.thin);
          let slope = (a - b) / (2 * TIP) / size;
          if (a < here - 1e-6 && b < here - 1e-6) slope = (p.w.dot(axis) >= 0 ? -1 : 1) * (here - Math.min(a, b)) / TIP / size; // balanced on an edge: it goes the way it is already turning
          if (Math.abs(slope) > 0.04) settled = false;
          p.w.addScaledVector(axis, -slope * 40 * dt);
        }
        p.rest = settled && p.v.lengthSq() < 0.0004 && p.w.lengthSq() < 0.09 ? p.rest + dt : 0; if (p.rest > 0.3) p.asleep = true;
      } else p.rest = 0;
      p.node.position.copy(p.c).sub(tmp.copy(p.mid).applyQuaternion(q));
    }
  }

  // shaft height one side needs so that its lower plate just touches the floor at the given body pitch
  function sideHeight(psi, pitch) {
    const c = Math.cos(pitch), s = Math.sin(pitch); let min = Infinity;
    for (let k = 0; k < 2; k++) {
      const q = legPose(gait.legPhaseSigns[k], psi), cp = Math.cos(q.phi), sp = Math.sin(q.phi), hull = gait.footHullMm[k];
      for (let i = 0; i < hull.length; i++) { const y = hull[i][0], z = hull[i][1], w = (q.cy + y * cp - z * sp) * c - (q.cz + y * sp + z * cp) * s; if (w < min) min = w; }
    }
    return -min;
  }
  function applyPose() {
    const shake = state.charge * state.charge * (state.level === 2 ? 1.6 : 1); // the body trembles a little while the laser gathers
    const pitch = (lerpTable(gait.pitchRad, state.psiL) + lerpTable(gait.pitchRad, state.psiR)) / 2 + state.joltPitch + 0.0035 * shake * Math.sin(state.time * 53);
    const hL = sideHeight(state.psiL, pitch), hR = sideHeight(state.psiR, pitch); // both sides stay on the floor whatever their phases
    chassis.position.set(0, (hL + hR) / 2000, 0);
    qPitch.setFromAxisAngle(X, pitch); qRoll.setFromAxisAngle(Z, Math.atan2(hL - hR, TRACK) + state.joltRoll + 0.004 * shake * Math.sin(state.time * 67)); chassis.quaternion.copy(qRoll).multiply(qPitch);
    camL.rotation.x = state.psiL; camR.rotation.x = state.psiR;
    for (const l of legs) { const p = legPose(l.sign, l.left ? state.psiL : state.psiR); l.o.position.set(l.x, p.cy / 1000, p.cz / 1000); l.o.rotation.x = p.phi; }
  }
  let ledKey = 'face';
  function applyLaserFx(dt) { // LED meter, muzzle flash, gathering ball and flare
    state.cooldown = Math.max(0, state.cooldown - dt); state.flash = Math.max(0, state.flash - dt * 7);
    if (state.trigger) state.hold = Math.min(chargeFull + 0.001, state.hold + dt);
    state.charge = state.trigger ? Math.min(1, state.hold / chargeFull) : 0; state.level = state.trigger ? levelNow() : 0;
    const gathering = state.trigger && state.hold > 0.18, full = state.level === 2, pulse = 0.5 + 0.5 * Math.sin(state.time * (full ? 15 : 9));
    // LEDs: flash after a shot, else the charge meter (outer ring by chargeMid, everything by chargeFull), else the face
    let key = 'face', rows = state.faceRows;
    if (state.flash > 0.3) { key = 'flash' + state.flashLevel; rows = state.flashLevel ? FULL : MUZZLE; }
    else if (gathering) {
      const n = state.hold < chargeMid ? Math.floor(state.hold / chargeMid * 16) : 16 + Math.floor(Math.min(1, (state.hold - chargeMid) / (chargeFull - chargeMid)) * 9);
      key = 'charge' + n;
      if (key !== ledKey) { const grid = [0, 1, 2, 3, 4].map(() => ['0', '0', '0', '0', '0']); for (let i = 0; i < n; i++) grid[SPIRAL[i][0]][SPIRAL[i][1]] = '1'; rows = grid.map(r => r.join('')); }
    }
    if (key !== ledKey) { ledKey = key; drawFace(rows); }
    ledMat.emissiveIntensity = 1.6 + 2.6 * Math.min(1, state.flash) + (gathering ? 0.9 * state.charge + (full ? 1.3 * pulse : 0) : 0);
    // gathering ball and flare on the LED face
    const c = gathering ? state.charge : 0, f = Math.min(1, state.flash);
    orb.visible = c > 0; if (orb.visible) orb.scale.setScalar((0.0014 + 0.0052 * c) * (full ? 1 + 0.2 * pulse : 1));
    if (faceFlare) { faceFlare.visible = c > 0 || f > 0.02; faceFlare.scale.setScalar(0.03 + 0.19 * c + 0.07 * f + (full ? 0.03 * pulse : 0)); faceFlare.material.opacity = Math.min(0.9, 0.18 + 0.5 * c + 0.45 * f + (full ? 0.12 * pulse : 0)); }
    if (glare) { // the rays: short at first, long at full strength, turning; they leap once more as the shot leaves
      glare.visible = c > 0.04 || f > 0.05; const size = 0.04 + 0.36 * c * c + 0.14 * f + (full ? 0.06 * pulse : 0);
      glare.scale.set(size, size, 1); glare.material.rotation = state.time * (full ? 1.7 : 0.5); glare.material.opacity = Math.min(1, 0.15 + 0.75 * c + 0.6 * f);
    }
    if (ring) { // a ring runs out when the charge reaches medium, and a wider one at full
      if (!gathering) ringLevel = 0; else if (state.level > ringLevel) { ringLevel = state.level; ringT = 0; }
      if (ringT >= 0) { ringT += dt / 0.34; if (ringT >= 1) ringT = -1; }
      ring.visible = ringT >= 0; if (ring.visible) { ring.scale.setScalar(0.03 + (ringLevel === 2 ? 0.46 : 0.3) * ringT); ring.material.opacity = 0.9 * (1 - ringT); }
    }
    for (const m of motes) {
      if (m.t >= 1) { // waiting: the fuller the charge, the sooner the next one sets off
        if (c < 0.05 || Math.random() > (0.2 + 0.8 * c) * dt * 34) { m.sp.visible = false; continue; }
        m.t = 0; m.dir.set(Math.random() * 2 - 1, Math.random() * 1.6 - 0.6, Math.random() * 1.3 - 0.3).normalize(); m.reach = 0.05 + 0.08 * Math.random(); m.life = 0.5 - 0.26 * c; m.size = 0.007 + 0.011 * Math.random();
      }
      m.t = Math.min(1, m.t + dt / m.life); const left = 1 - m.t;
      m.sp.visible = true; m.sp.position.copy(m.dir).multiplyScalar(m.reach * left * left + 0.004); m.sp.scale.setScalar(m.size * (0.45 + 0.55 * left)); m.sp.material.opacity = Math.min(1, m.t * 5) * (0.4 + 0.6 * c); // falls in faster and faster, shrinking
    }
    if (glow) glow.intensity = 0.9 * c * c + (full ? 0.45 * pulse : 0) + 0.9 * f;
  }

  const move = { forward: 0, yaw: 0, speed: 0 };
  function update(dt) {
    dt = Math.min(dt, 0.05); state.time += dt;
    if (state.health > 0 && state.health <= 1 && !state.dead) batteries[2].material.emissive.copy(bodyMat.color).multiplyScalar(0.25 + 0.45 * (0.5 + 0.5 * Math.sin(state.time * 9)));
    move.forward = move.yaw = move.speed = 0;
    applyLaserFx(dt); updateBolts(dt);
    if (state.broken) { stepWreck(dt); return move; }
    if (state.clip) { mixer.update(dt); return move; }
    const k = Math.min(1, dt * 9); state.revL += (state.tgtL - state.revL) * k; state.revR += (state.tgtR - state.revR) * k;
    const a0L = advance(state.psiL), a0R = advance(state.psiR);
    state.psiL += state.revL * TAU * dt; state.psiR += state.revR * TAU * dt;
    const dL = advance(state.psiL) - a0L, dR = advance(state.psiR) - a0R;
    state.joltVel += (-90 * state.joltPitch - 11 * state.joltVel) * dt; state.joltPitch += state.joltVel * dt; state.joltRoll += -state.joltRoll * Math.min(1, dt * 6);
    applyPose(); steer(dt);
    move.forward = (dL + dR) / 2000 * scale * strideGain; move.yaw = (dR - dL) / TRACK * strideGain; move.speed = move.forward / dt;
    if (rootMotion) { root.rotation.y += move.yaw; tmp.set(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y)); root.position.addScaledVector(tmp, move.forward); }
    return move;
  }

  // ---- hit boxes and sockets ----
  const hitboxes = [], sockets = {};
  root.traverse(o => {
    if (o.userData.hitbox) hitboxes.push({ name: o.name, node: o, half: new THREE.Vector3().fromArray(o.userData.hitbox.halfExtents), multiplier: o.userData.hitbox.multiplier, label: o.userData.hitbox.label });
    if (o.userData.socket) sockets[o.name] = o;
  });
  const inv = new THREE.Matrix4(), ray = new THREE.Ray(), box = new THREE.Box3(), hitPoint = new THREE.Vector3();
  function raycast(raycaster) { // nearest hit box along the ray: { name, multiplier, point, distance }
    root.updateWorldMatrix(true, true); let best = null;
    for (const h of hitboxes) {
      inv.copy(h.node.matrixWorld).invert(); ray.copy(raycaster.ray).applyMatrix4(inv); box.min.copy(h.half).negate(); box.max.copy(h.half);
      if (!ray.intersectBox(box, hitPoint)) continue;
      const point = hitPoint.clone().applyMatrix4(h.node.matrixWorld), distance = point.distanceTo(raycaster.ray.origin);
      if (!best || distance < best.distance) best = { name: h.name, multiplier: h.multiplier, label: h.label, point, distance };
    }
    return best;
  }

  setFace('HAPPY'); setHealth(3); applyPose();
  if (layer) root.traverse(o => { if (o.isLight) o.layers.enableAll(); else o.layers.set(layer); }); // lets a game draw the robot in a pass of its own; its lights still reach everything
  return {
    root, meta, state, cone, hitboxes, sockets, materials, colorSlots, batteries, mixer, actions, bolts, shots: SHOTS.map(k => ({ name: k.name, power: k.power })), nodes: { chassis, camL, camR, laser: laserSocket, legs: legs.map(l => l.o) },
    update, setDrive, setCamSpeed, aim, aimAt, fire, setTrigger, cancelCharge, laserRay, hit, die, shatter, revive, play, stopClip, setFace, setHealth, setColor, setColors, getColors, setTeamColor, setLedColor, raycast,
    dispose() { for (const b of bolts) b.object.removeFromParent(); bolts.length = 0; for (const s of sparks) s.m.removeFromParent(); sparks.length = 0; },
    get strideMetres() { return STRIDE / 1000 * scale * strideGain; }
  };
}
