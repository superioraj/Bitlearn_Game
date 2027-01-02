// Single: a third-person shooter sketch. Bitrun has entered the bit world, a flat land made of 0 and 1.
// Other numbers and symbols break in; the LED laser turns them back into bits.
// Everything the player fights is a 5 x 7 pixel glyph built from small boxes, so the world is a pixel game in 3D.
// Bitrun comes from outside that world: the robot and its bolts sit on render layer 1 and are drawn at full resolution over the pixel screen.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBitrunCharacter } from './bitrun-character.js';
import { sound } from './sound.js';
import { fx } from './fx.js';

const MOVE = { forward: 4.6, back: 3.2, turn: 2.6 }; // m/s, m/s, rad/s
const DAMAGE = [1, 4, 12];                           // what a bolt takes off: tap, charged 2 s, charged 3 s. It passes through enemies until it is spent
const BOLT_RADIUS = [0.2, 0.32, 0.5];                // how fat each bolt is for hit tests
const AIM = 18;                                      // the laser is aimed at the point this far ahead on the sight line (m)
const BOLT_HEIGHT = 0.7;                             // bolts level out at this height; hits are tested on the ground plane only
const SPAWN = [26, 34], FOG = [18, 46];              // enemies appear out of the dark between these distances (m)
const RADAR_RANGE = 38;                               // metres from the robot to the rim of the radar; invaders appear at 26 to 34 m
const BOOST = { seconds: 0.9, cooldown: 3.2, speed: 2.1 }; // booster: a burst straight ahead at this multiple of walking speed, then a wait
const BEST_KEY = 'bitrun-best';
const GREEN = 0x7dff54, AMBER = 0xffb000, AMBER_BRIGHT = 0xffd27f;

// 5 x 7 pixel font: what the invaders (and the bits they turn into) are made of
const FONT = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], 1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'], 3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], 5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'], 7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], 9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'], '?': ['01110', '10001', '00001', '00010', '00100', '00000', '00100'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010']
};
const UNIT = 0.2; // one font pixel is a 0.2 m box: a glyph stands 1.0 m wide and 1.4 m tall
// enemies other than digits. A digit's hit points are its value minus one, and it gets faster as it shrinks.
const SYMBOLS = {
  '!': { hp: 1, speed: 2.4, radius: 0.45, scale: 1.0, score: 40 },   // stops, then charges in a straight line
  '?': { hp: 2, speed: 2.7, radius: 0.55, scale: 1.0, score: 60 },   // blinks away and comes back somewhere else
  '#': { hp: 6, speed: 1.5, radius: 0.9, scale: 1.5, score: 120 }    // slow wall: a bolt that hits it stops there
};
const digitSpeed = v => 3.3 - v * 0.17;

export function createSingleGame({ stage, loadModel, settings, strings, environment }) {
  const $ = s => stage.querySelector(s);
  const el = { wave: $('#gWave'), score: $('#gScore'), cells: [...stage.querySelectorAll('#gCells i')], charge: $('#gCharge'), panel: $('#gPanel'), title: $('#gTitle'), text: $('#gText'), legend: $('#gLegend'), button: $('#gBtn'), keys: $('#gKeys'), hint: $('#gHint'), banner: $('#gBanner'), pad: $('#gPad'), buttons: $('#gBtns'), a: $('#gA'), b: $('#gB'), boost: $('#gBoost'), aim: $('#gAim'), boostBar: $('#gBoostBar'), radar: $('#gRadar') };

  // ---- scene: darkness, the ground of bits, and a night sky of bits ----
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x020703); scene.fog = new THREE.Fog(0x020703, FOG[0], FOG[1]);
  scene.environment = environment; scene.environmentIntensity = 0.35;
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  const sky = new THREE.HemisphereLight(0xe4ffd8, 0x123a18, 1.5), sun = new THREE.DirectionalLight(0xffffff, 2.0); sun.position.set(-5, 9, -4);
  sky.layers.enableAll(); sun.layers.enableAll(); scene.add(sky, sun); // the robot is drawn on layer 1 (see draw() in main.js), so the lights shine on both layers

  // ground: every square metre holds a 0 or a 1 that flips now and then; a heavier line marks every eighth cell (a byte)
  const groundMat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, player: { value: new THREE.Vector2() }, lit: { value: new THREE.Color(GREEN) }, fogRange: { value: new THREE.Vector2(FOG[0], FOG[1]) }, ripples: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -99, 0)) } },
    vertexShader: 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: `uniform float time;uniform vec2 player,fogRange;uniform vec3 lit;uniform vec4 ripples[6];varying vec3 vW;
      float hash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
      float digit(vec2 uv,float bit){vec2 g=floor(uv*vec2(5.,7.));if(g.x<1.||g.x>3.||g.y<1.||g.y>5.)return 0.;float cx=g.x-1.,cy=g.y-1.;
        float zero=(cx==1.&&cy>0.&&cy<4.)?0.:1.;float one=(cx==1.||cy==0.||(cx==0.&&cy==3.))?1.:0.;return mix(zero,one,bit);}
      void main(){
        vec2 p=vec2(-vW.x,vW.z),cell=floor(p),uv=fract(p);                // the digits read upright when you look along +Z
        float h=hash(cell),clock=time*(.12+.45*h)+h*10.;
        float bit=step(.5,hash(cell+floor(clock)*17.)),fresh=pow(1.-fract(clock),8.);
        float w=fwidth(p.x)+fwidth(p.y),detail=1.-smoothstep(.1,.32,w);   // far away the digits melt into an even glow
        float g=digit(uv,bit);
        float level=g*detail*(.07+.07*step(.8,h)+.3*fresh*step(.5,h))+(1.-detail)*.02;
        vec2 byteLine=abs(fract(p/8.)-.5)*8.;                               // lines at 4, 12, 20 ... so the start point is clear of them
        level=max(level,(1.-smoothstep(.03,.05+w,min(byteLine.x,byteLine.y)))*.07*(1.-smoothstep(10.,30.,distance(vW.xz,player))));
        level*=1.+.7*(1.-smoothstep(1.5,7.,distance(vW.xz,player)));      // the ground glows a little around the robot
        for(int i=0;i<6;i++){vec4 r=ripples[i];float age=time-r.z;if(age<0.||age>1.4)continue;
          float ring=abs(distance(vW.xz,r.xy)-age*9.);level+=r.w*(1.-smoothstep(0.,1.3,ring))*(1.-age/1.4)*(.2+.8*g);}
        float fog=1.-smoothstep(fogRange.x,fogRange.y,distance(vW,cameraPosition));
        gl_FragColor=vec4(lit*clamp(level,0.,1.)*fog,1.);
        #include <colorspace_fragment>
      }`
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220).rotateX(-Math.PI / 2), groundMat); ground.frustumCulled = false; scene.add(ground);

  // glyph meshes: one box per run of lit pixels in a row. The glyph stands on y = 0, centred, facing +Z.
  const GEO = {};
  for (const [ch, rows] of Object.entries(FONT)) {
    const boxes = [];
    rows.forEach((row, r) => { for (let c = 0; c < 5; c++) { if (row[c] !== '1') continue; let n = 1; while (c + n < 5 && row[c + n] === '1') n++; boxes.push(new THREE.BoxGeometry(n * UNIT, UNIT, UNIT * 1.2).translate((c + n / 2 - 2.5) * UNIT, (6.5 - r) * UNIT, 0)); c += n; } });
    GEO[ch] = mergeGeometries(boxes);
  }
  const lit = color => new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.55 });
  const MAT = { digit: lit(AMBER), symbol: lit(AMBER_BRIGHT), flash: new THREE.MeshBasicMaterial({ color: 0xffffff }), bit: new THREE.MeshBasicMaterial({ color: GREEN }), shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.7, depthWrite: false }) };
  const blobGeo = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);

  // ---- sky: the 0s and 1s of the bit world as a night sky. Small digits and single-pixel points stand all round at one distance, like stars:
  //      each breathes at its own pace and glints now and then, a denser band crosses the sky, and sometimes a bit falls across it.
  //      Every one is drawn on the pixel grid (a digit is 5 x 7 pixels), so the digits keep their shape while the view turns. ----
  let seed = 20270102; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const FAR = 170, TINTS = [0x4fd636, 0x7dff54, 0xc6ffa0, 0xf1ffe6].map(hex => new THREE.Color(hex)), DEG = Math.PI / 180;
  const skyUniforms = { time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) }, px: { value: 1 } };
  const rowBits = [0, 1].map(d => `if (kind ${d ? '>' : '<'} .5) { ${FONT[d].map((row, i) => `if (row < ${i}.5) return ${parseInt(row, 2)}.;`).join(' ')} }`).join(' ');
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms, depthWrite: false, fog: false,
    vertexShader: `
      attribute vec4 look; // size in world pixels; kind (0 or 1: that digit, 2: a point); brightness; phase
      attribute float pace; attribute vec3 tint; uniform vec2 res; uniform float px;
      varying vec4 vLook; varying float vPace; varying vec3 vTint;
      void main() {
        vLook = look; vPace = pace; vTint = tint;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        vec2 at = floor((p.xy / p.w * .5 + .5) * res) + .5 * mod(look.x, 2.); // onto the pixel grid
        p.xy = (at / res * 2. - 1.) * p.w; gl_Position = p; gl_PointSize = look.x * px;
      }`,
    fragmentShader: `
      uniform float time; varying vec4 vLook; varying float vPace; varying vec3 vTint;
      float rowBits(float kind, float row) { ${rowBits} return 0.; }
      void main() {
        float breathe = .6 + .4 * sin(time * vPace + vLook.w);                            // a slow rise and fall
        float glint = pow(max(0., sin(time * vPace * .31 + vLook.w * 1.7)), 70.);         // now and then a sparkle
        float on;
        if (vLook.y > 1.5) { vec2 d = abs(floor(gl_PointCoord * 3.) - 1.); float m = d.x + d.y; on = m < .5 ? 1. : m < 1.5 ? glint * .75 : 0.; } // one pixel; a small cross while it sparkles
        else { vec2 c = floor(gl_PointCoord * 8.); if (c.x < 1. || c.x > 5. || c.y > 6.) discard; on = mod(floor(rowBits(vLook.y, c.y) / exp2(5. - c.x)), 2.); }
        float v = on * (vLook.z * breathe + glint * (.45 + vLook.z));
        if (v < .035) discard;
        gl_FragColor = vec4(vTint * min(v, 1.25), 1.);
      }`
  });
  function skyPoints(list) { // list: [azimuth, elevation (radians), size, kind, brightness, tint, pace]
    const n = list.length, position = new Float32Array(n * 3), look = new Float32Array(n * 4), pace = new Float32Array(n), tint = new Float32Array(n * 3);
    list.forEach(([az, el, size, kind, bright, t, speed], i) => {
      position.set([Math.cos(el) * Math.sin(az) * FAR, Math.sin(el) * FAR, Math.cos(el) * Math.cos(az) * FAR], i * 3);
      look.set([size, kind, bright, rand() * 6.2832], i * 4); pace[i] = speed; tint.set([TINTS[t].r, TINTS[t].g, TINTS[t].b], i * 3);
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('look', new THREE.BufferAttribute(look, 4)); g.setAttribute('pace', new THREE.BufferAttribute(pace, 1)); g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    const points = new THREE.Points(g, skyMat); points.frustumCulled = false; return points;
  }
  const starList = [], shade = bright => bright > 0.62 ? (rand() < 0.35 ? 3 : 2) : bright > 0.34 ? (rand() < 0.3 ? 2 : 1) : rand() < 0.55 ? 1 : 0; // the brighter, the paler; faint ones stay deep green
  for (let i = 0; i < 192; i++) { const bright = 0.14 + 0.7 * rand() * rand(); starList.push([rand() * 6.2832, (0.8 + 40 * Math.pow(rand(), 1.5)) * DEG, 8, rand() < 0.5 ? 0 : 1, bright, shade(bright), 0.5 + rand() * 1.9]); } // the digits, 5 x 7 pixels each
  for (let i = 0; i < 372; i++) { const bright = 0.1 + 0.8 * Math.pow(rand(), 2.2); starList.push([rand() * 6.2832, (0.5 + 44 * Math.pow(rand(), 1.3)) * DEG, 3, 2, bright, shade(bright), 0.6 + rand() * 2.4]); }                                                            // single points
  for (let i = 0; i < 300; i++) { // the band: points gathered along a tilted circle round the sky
    const u = rand() * 6.2832, off = (rand() + rand() + rand() - 1.5) * 9 * DEG, tilt = 27 * DEG, x = Math.cos(off) * Math.cos(u), y0 = Math.sin(off), z0 = Math.cos(off) * Math.sin(u), y = y0 * Math.cos(tilt) + z0 * Math.sin(tilt), z = z0 * Math.cos(tilt) - y0 * Math.sin(tilt);
    if (y > 0.01) starList.push([Math.atan2(x, z), Math.asin(y), 3, 2, 0.08 + 0.3 * rand() * rand(), rand() < 0.5 ? 1 : 0, 0.4 + rand() * 1.6]);
  }
  const skyField = new THREE.Group(), stars = skyPoints(starList); skyField.add(stars); scene.add(skyField);
  // a falling bit: a bright digit with a dotted tail, every few seconds somewhere in the sky
  const TAIL = 14, fall = { points: skyPoints(Array.from({ length: TAIL }, (_, i) => [0, 0, i ? 3 : 8, i ? 2 : 1, 0, i ? 2 : 3, 0])), t: -1, wait: 2.5, az: 0, el: 0, daz: 0, del: 0 };
  { const look = fall.points.geometry.attributes.look; for (let i = 0; i < TAIL; i++) look.setW(i, Math.PI / 2); } // no breathing, no sparkle: its brightness is set by hand
  skyField.add(fall.points);
  function updateFall(dt) {
    const g = fall.points.geometry, pos = g.attributes.position, look = g.attributes.look, LIFE = 0.95, GAP = 0.028;
    if (fall.t < 0) { if ((fall.wait -= dt) > 0) return; Object.assign(fall, { t: 0, az: Math.random() * 6.2832, el: (9 + Math.random() * 20) * DEG, daz: (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.25), del: -(0.08 + Math.random() * 0.12) }); look.setY(0, Math.random() < 0.5 ? 0 : 1); }
    fall.t += dt;
    for (let i = 0; i < TAIL; i++) {
      const t = fall.t - i * GAP, k = t / LIFE, az = fall.az + fall.daz * t, el = Math.max(0.01, fall.el + fall.del * t);
      pos.setXYZ(i, Math.cos(el) * Math.sin(az) * FAR, Math.sin(el) * FAR, Math.cos(el) * Math.cos(az) * FAR);
      look.setZ(i, t < 0 || k > 1 ? 0 : (i ? 0.75 * (1 - i / TAIL) : 1.15) * Math.sqrt(Math.sin(Math.PI * k))); // fades in, burns, fades out; the tail thins towards its end
    }
    pos.needsUpdate = look.needsUpdate = true;
    if (fall.t > LIFE + TAIL * GAP) { fall.t = -1; fall.wait = 4 + Math.random() * 7; }
  }

  // bits that fly out of a converted invader and sink into the ground
  const BITS = 320, bitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(UNIT * 0.8, UNIT * 0.8, UNIT * 0.8), MAT.bit, BITS), bits = [];
  bitMesh.frustumCulled = false; bitMesh.count = 0; scene.add(bitMesh);
  const botShadow = new THREE.Mesh(blobGeo, MAT.shadow); botShadow.scale.set(1.25, 1, 0.8); botShadow.position.y = 0.012; scene.add(botShadow);

  // ---- state ----
  const game = { state: 'loading', wave: 0, kills: 0, score: 0, best: 0, health: 3, invuln: 0, time: 0, x: 0, z: 0, heading: 0, camHeading: 0, speed: 0, toSpawn: [], swarms: [0], spawnEvery: 0.5, spawnTimer: 0, between: 0, overTimer: 0, bannerTimer: 0, ripple: 0, shake: 0, knock: -1, skyTime: 0, turnRate: 0, boost: 0, boostWait: 0 }; // knock: seconds into the small shake of a hit (-1: none)
  try { game.best = +localStorage.getItem(BEST_KEY) || 0; } catch (e) { /* no storage: the best score lasts for this visit only */ }
  const enemies = [], keys = new Set();
  const aimPoint = new THREE.Vector3(), sight = { shown: false, top: -1, lock: false, locked: false }; // the sight in the middle of the screen: the laser goes there
  let bot = null, botLod = -1, faceTimer = 0, fireId = null, hurtTimer = 0, shownScore = -1;
  const stick = { id: null, f: 0, turn: 0 }, coarse = matchMedia('(pointer: coarse)').matches; let touchMode = coarse; // touch: a direction pad at the lower left, A (laser) and B (booster) at the lower right
  const a1 = new THREE.Vector3(), a2 = new THREE.Vector3(), a3 = new THREE.Vector3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), basis = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
  const T = () => strings();

  function hud() {
    el.wave.textContent = T().wave(Math.max(1, game.wave)); if (shownScore !== game.score) { shownScore = game.score; el.score.textContent = T().score(game.score); }
    el.cells.forEach((c, i) => c.classList.toggle('on', i < game.health));
  }
  function panel() { // the one overlay: before the run, while paused and after it ends
    const s = T(), st = game.state; el.panel.hidden = st === 'playing';
    el.title.textContent = st === 'over' ? s.over : st === 'paused' ? s.paused : s.title;
    el.text.textContent = st === 'over' ? s.result(game.wave, game.score, game.best) : st === 'loading' ? s.loading : s.intro;
    el.legend.hidden = st === 'over' || st === 'loading';
    el.button.textContent = st === 'over' ? s.again : st === 'paused' ? s.resume : s.start; el.button.hidden = st === 'loading';
    el.keys.replaceChildren(...(touchMode ? s.keysTouch : s.keys).map(([key, does]) => { const cell = document.createElement('span'), k = document.createElement('b'); k.textContent = key; cell.append(k, does); return cell; })); // the controls as a small table: key, what it does
    el.keys.hidden = el.hint.hidden = st === 'loading'; el.hint.textContent = touchMode ? s.noteTouch : s.note; shownScore = -1; hud();
    el.pad.hidden = el.buttons.hidden = !(touchMode && st === 'playing'); stage.classList.toggle('touch', touchMode);
  }
  function banner(text, seconds = 2) { el.banner.textContent = text; el.banner.hidden = false; game.bannerTimer = seconds; }
  function setFace(name, seconds) { if (!bot) return; bot.setFace(name); faceTimer = seconds || 0; }

  async function ensureBot() {
    if (bot && botLod === settings.lod) return;
    const gltf = await loadModel(settings.lod);
    if (bot) { bot.dispose(); scene.remove(bot.root); }
    bot = createBitrunCharacter(THREE, gltf, { scale: 10, rootMotion: false, boltSpeed: 40, boltRange: 46, fireInterval: 0.2, layer: 1 }); botLod = settings.lod;
    scene.add(bot.root); bot.setColors(settings.colors); bot.setHealth(game.health);
  }
  function reset() {
    for (const e of enemies) scene.remove(e.obj); enemies.length = 0; bits.length = 0; bitMesh.count = 0;
    Object.assign(game, { wave: 0, kills: 0, score: 0, health: 3, invuln: 0, x: 0, z: 0, heading: 0, camHeading: 0, speed: 0, toSpawn: [], between: 1.2, overTimer: 0, shake: 0, knock: -1, turnRate: 0, boost: 0, boostWait: 0 }); camera.clearViewOffset();
    for (const r of groundMat.uniforms.ripples.value) r.z = -99;
    keys.clear(); releaseStick();
    if (bot) { bot.revive(); bot.dispose(); bot.setColors(settings.colors); bot.setHealth(3); bot.root.position.set(0, 0, 0); bot.root.rotation.y = 0; bot.setDrive(0, 0); bot.cancelCharge(); bot.setFace('ANGRY'); }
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
    // digits are bought from a budget that grows each wave; bigger digits join as the waves go on, then the symbols
    let budget = 9 + n * 7; const top = Math.min(9, 2 + n);
    while (budget > 0) { const v = 2 + Math.floor(Math.random() * (top - 1)); list.push(String(v)); budget -= v; }
    for (let i = 0; i < (n >= 2 ? Math.min(6, Math.floor(n / 2)) : 0); i++) list.push('!');
    for (let i = 0; i < (n >= 4 ? Math.min(5, Math.floor((n - 2) / 2)) : 0); i++) list.push('?');
    for (let i = 0; i < (n >= 5 ? Math.min(4, Math.floor((n - 3) / 2)) : 0); i++) list.push('#');
    game.toSpawn = list.sort(() => Math.random() - 0.5); game.spawnTimer = 0; banner(T().banner(n)); hud(); sound.wave();
    // a wave comes from one side (the first two from straight ahead); from wave 4 from two sides and from wave 8 from three, and it arrives faster each time
    const sides = n >= 8 ? 3 : n >= 4 ? 2 : 1, first = game.heading + (Math.random() - 0.5) * (n <= 2 ? 0.6 : 6.28);
    game.swarms = Array.from({ length: sides }, (_, i) => first + i * 6.283 / sides + (Math.random() - 0.5) * 0.8);
    game.spawnEvery = Math.max(0.2, 0.55 - n * 0.035);
  }
  function setGlyph(en, ch) { en.ch = ch; en.glyph.geometry = GEO[ch]; }
  function spawn(ch) {
    const sym = SYMBOLS[ch], value = sym ? 0 : +ch, obj = new THREE.Group(), tilt = new THREE.Group(), glyph = new THREE.Mesh(GEO[ch], sym ? MAT.symbol : MAT.digit), shadow = new THREE.Mesh(blobGeo, MAT.shadow);
    const scale = sym ? sym.scale : 0.92 + value * 0.035, radius = sym ? sym.radius : 0.5 + value * 0.012;
    tilt.add(glyph); tilt.scale.setScalar(scale); shadow.scale.set(0.62 * scale, 1, 0.3 * scale); shadow.position.y = 0.012; obj.add(tilt, shadow); scene.add(obj);
    const az = game.swarms[Math.floor(Math.random() * game.swarms.length)] + (Math.random() - 0.5) * (game.wave <= 2 ? 0.5 : 0.9), d = SPAWN[0] + Math.random() * (SPAWN[1] - SPAWN[0]);
    const en = { kind: sym ? 'symbol' : 'digit', ch, value, hp: sym ? sym.hp : value - 1, maxHp: sym ? sym.hp : value - 1, score: sym ? sym.score : 0, x: game.x + Math.sin(az) * d, z: game.z + Math.cos(az) * d,
      speed: (sym ? sym.speed : digitSpeed(value)), boost: Math.min(1.6, game.wave * 0.1), scale, radius, stun: 0, phase: Math.random() * 6.28, obj, tilt, glyph, shadow, pop: 0, flash: 0, dying: 0, mode: 'walk', timer: 1 + Math.random(), blink: 0, jumped: false, dirX: 0, dirZ: 1 };
    enemies.push(en); return en;
  }
  function ripple(x, z, strength) { const r = groundMat.uniforms.ripples.value[game.ripple++ % 6]; r.set(x, z, game.time, strength); }
  function burst(en) { // every lit pixel of the glyph becomes a loose bit
    const rows = FONT[en.ch], sin = Math.sin(en.obj.rotation.y), cos = Math.cos(en.obj.rotation.y);
    rows.forEach((row, r) => [...row].forEach((v, c) => {
      if (v !== '1' || bits.length >= BITS) return;
      const lx = (c - 2) * UNIT * en.scale, y = (6.5 - r) * UNIT * en.scale, push = 1.5 + Math.random() * 2.5, ang = Math.random() * 6.28;
      bits.push({ x: en.x + cos * lx, y, z: en.z - sin * lx, vx: Math.cos(ang) * push + cos * lx * 2, vy: 2 + Math.random() * 3.5, vz: Math.sin(ang) * push - sin * lx * 2, age: 0, life: 0.7 + Math.random() * 0.5, spin: Math.random() * 6.28 });
    }));
  }
  function convert(en) { // the invader is a bit now: it turns green, sinks into the ground and sends a ripple through it
    game.kills += 1; game.score += en.kind === 'digit' ? 20 : en.score; burst(en); ripple(en.x, en.z, 0.9); sound.convert();
    setGlyph(en, Math.random() < 0.5 ? '0' : '1'); en.glyph.material = MAT.bit; en.shadow.visible = false; en.dying = 0.45; hud();
  }
  function hurt(en, bolt) {
    const dmg = Math.min(bolt.power, en.hp); en.hp -= dmg; bolt.power -= dmg; en.pop = 1; en.flash = 0.09;
    if (en.ch === '#') bolt.power = 0; // a hash is a wall: the bolt ends there
    if (en.kind === 'digit') { game.score += dmg * 10; if (en.hp > 0) { en.value = en.hp + 1; setGlyph(en, String(en.value)); en.speed = digitSpeed(en.value); } }
    if (en.hp <= 0) convert(en); else { hud(); sound.hit(); }
  }
  function damagePlayer() {
    if (game.invuln > 0 || game.state !== 'playing') return;
    game.health -= 1; game.invuln = 1.2; bot.hit(1); bot.setHealth(game.health); hud(); ripple(game.x, game.z, 0.6);
    stage.classList.add('hurt'); hurtTimer = 0.12; game.knock = 0; // the picture jumps two pixels and settles
    if (game.health <= 0) { // the last cell is gone: the robot breaks apart
      bot.cancelCharge(); bot.setDrive(0, 0); bot.shatter(); game.overTimer = 2.6; game.shake = 0.5; game.boost = 0; ripple(game.x, game.z, 1.5); sound.crash();
      if (game.score > game.best) { game.best = game.score; try { localStorage.setItem(BEST_KEY, String(game.best)); } catch (e) { /* not kept this time */ } }
    } else { setFace('SURPRISED', 0.45); sound.hurt(); }
  }
  function segmentDistanceSq(ax, az, bx, bz, cx, cz) { const dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz, t = len > 1e-9 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / len)) : 0; const ex = ax + dx * t - cx, ez = az + dz * t - cz; return ex * ex + ez * ez; }

  function updateEnemies(dt, alive) {
    for (let i = enemies.length - 1; i >= 0; i--) {
      const en = enemies[i];
      if (en.dying > 0) { // sinking into the ground as a bit
        en.dying -= dt; const k = Math.max(0, en.dying / 0.45); en.tilt.position.y = -(1 - k) * 1.5 * en.scale; en.tilt.rotation.z = 0;
        if (en.dying <= 0) { scene.remove(en.obj); enemies.splice(i, 1); } continue;
      }
      let dx = game.x - en.x, dz = game.z - en.z, dist = Math.hypot(dx, dz) || 1e-6; const ux = dx / dist, uz = dz / dist, reach = 0.8 + en.radius, pace = en.speed + en.boost * (en.kind === 'digit' ? 1 : 0.5);
      const walk = amount => { const d = Math.max(0, Math.min(amount, dist - reach)); en.x += ux * d; en.z += uz * d; };
      let moving = 1; en.flash = Math.max(0, en.flash - dt); en.pop = Math.max(0, en.pop - dt * 6); en.timer -= dt;
      if (en.stun > 0) { en.stun -= dt; moving = 0.2; }
      else if (!alive) moving = 0.2;
      else if (en.ch === '!') {
        if (en.mode === 'walk') { walk(pace * dt); if (dist < 12 && en.timer <= 0) { en.mode = 'aim'; en.timer = 0.6; } }
        else if (en.mode === 'aim') { moving = 0; en.dirX = ux; en.dirZ = uz; if (en.timer <= 0) { en.mode = 'dash'; en.timer = 0.7; } } // the flashing tells you it is about to go
        else { en.x += en.dirX * 14 * dt; en.z += en.dirZ * 14 * dt; moving = 2; if (en.timer <= 0) { en.mode = 'walk'; en.timer = 1.1; } }
      } else if (en.ch === '?') {
        if (en.blink > 0) {
          en.blink -= dt; moving = 0;
          if (en.blink <= 0.16 && !en.jumped) { // reappear on another bearing, a little closer
            const bearing = Math.atan2(-dx, -dz) + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.7), d = Math.max(4, dist - 1 - Math.random() * 2.5);
            en.x = game.x + Math.sin(bearing) * d; en.z = game.z + Math.cos(bearing) * d; en.jumped = true;
          }
        } else { walk(pace * dt); if (en.timer <= 0 && dist > 6.5) { en.blink = 0.32; en.jumped = false; en.timer = 1.4 + Math.random() * 1.1; } }
      } else { walk(pace * dt); if (dist > 3) { const sway = Math.sin(game.time * 1.3 + en.phase) * 0.9 * dt; en.x += -uz * sway; en.z += ux * sway; } } // digits weave a little
      dx = game.x - en.x; dz = game.z - en.z; dist = Math.hypot(dx, dz) || 1e-6;
      if (alive && en.stun <= 0 && en.blink <= 0 && dist <= reach + 0.05) { // touch: the robot loses a cell and the invader is thrown back
        damagePlayer(); en.x -= dx / dist * 3; en.z -= dz / dist * 3; en.stun = 1; if (en.ch === '!') { en.mode = 'walk'; en.timer = 1.4; }
      }
      // pose: face the robot, hop along
      en.obj.position.set(en.x, 0, en.z); en.obj.rotation.y = Math.atan2(dx, dz);
      const step = game.time * (4 + pace * 1.6) + en.phase, hop = Math.abs(Math.sin(step)) * 0.22 * Math.min(1, moving);
      const squash = en.blink > 0 ? Math.max(0.04, Math.abs(en.blink - 0.16) / 0.16) : 1, grow = en.scale * (1 + 0.22 * en.pop) * (en.ch === '#' ? 0.82 + 0.18 * en.hp / en.maxHp : 1);
      en.tilt.position.y = hop; en.tilt.rotation.z = Math.sin(step) * 0.09 * Math.min(1, moving) + (en.mode === 'aim' ? Math.sin(game.time * 60) * 0.06 : 0);
      en.tilt.scale.set(grow * squash, grow, grow); en.shadow.visible = settings.shadows; en.shadow.scale.set(0.62 * en.scale * (1 - hop), 1, 0.3 * en.scale * (1 - hop));
      const warn = en.mode === 'aim' && Math.sin(game.time * 40) > 0;
      en.glyph.material = en.flash > 0 || warn ? MAT.flash : en.kind === 'digit' ? MAT.digit : MAT.symbol;
    }
    for (let i = 0; i < enemies.length; i++) { // keep glyphs from standing inside each other
      const a = enemies[i]; if (a.dying > 0 || a.mode === 'dash') continue;
      for (let j = i + 1; j < enemies.length; j++) {
        const b = enemies[j]; if (b.dying > 0 || b.mode === 'dash') continue;
        const dx = b.x - a.x, dz = b.z - a.z, min = (a.radius + b.radius) * 0.95, dsq = dx * dx + dz * dz; if (dsq >= min * min || dsq < 1e-8) continue;
        const d = Math.sqrt(dsq), push = (min - d) / 2 / d; a.x -= dx * push; a.z -= dz * push; b.x += dx * push; b.z += dz * push;
      }
    }
  }
  function updateBolts() {
    for (const b of bot.bolts) {
      if (!b.alive) continue;
      if (!b.armed) { b.armed = true; b.power = DAMAGE[b.level]; }
      // bolts skim the ground at one height, so aiming is a matter of direction only
      b.direction.y = Math.max(-0.35, Math.min(0.35, (BOLT_HEIGHT - b.position.y) * 0.6)); b.direction.normalize();
      a1.crossVectors(UP, b.direction).normalize(); b.object.quaternion.setFromRotationMatrix(basis.makeBasis(a1, a2.crossVectors(b.direction, a1), b.direction));
      for (const en of enemies) {
        if (en.dying > 0 || en.blink > 0 || (b.struck && b.struck.has(en))) continue;
        const r = en.radius + BOLT_RADIUS[b.level];
        if (segmentDistanceSq(b.previous.x, b.previous.z, b.position.x, b.position.z, en.x, en.z) > r * r) continue;
        (b.struck || (b.struck = new Set())).add(en); hurt(en, b);
        if (b.power <= 0) { b.hit(a3.set(en.x, b.position.y, en.z)); break; }
      }
    }
  }
  function updateBits(dt) {
    let n = 0;
    for (let i = bits.length - 1; i >= 0; i--) {
      const p = bits[i]; p.age += dt; if (p.age >= p.life) { bits.splice(i, 1); continue; }
      if (p.y > 0.08) { p.vy -= 14 * dt; p.x += p.vx * dt; p.y = Math.max(0.08, p.y + p.vy * dt); p.z += p.vz * dt; p.spin += dt * 9; }
      const s = Math.min(1, (p.life - p.age) / 0.3); m4.compose(a1.set(p.x, p.y, p.z), q.setFromAxisAngle(UP, p.spin), a2.setScalar(s)); bitMesh.setMatrixAt(n++, m4);
    }
    bitMesh.count = n; bitMesh.instanceMatrix.needsUpdate = true;
  }

  // ---- radar: a small round screen at the top right. Up is the way the camera looks; one dot is one invader ----
  const radar = el.radar.getContext('2d'); let radarTick = 0;
  function drawRadar() {
    const c = radar, S = el.radar.width, h = S / 2, rim = h - 2, k = rim / RADAR_RANGE, sin = Math.sin(game.camHeading), cos = Math.cos(game.camHeading);
    c.clearRect(0, 0, S, S); c.lineWidth = 1;
    const arc = -Math.PI / 2 - (game.heading - game.camHeading); // the robot's nose on the radar, and the 40 degrees either side that the laser can reach
    c.fillStyle = 'rgba(255,48,56,.2)'; c.beginPath(); c.moveTo(h, h); c.arc(h, h, rim, arc - 0.698, arc + 0.698); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(125,255,84,.3)'; for (const r of [1 / 3, 2 / 3, 1]) { c.beginPath(); c.arc(h, h, rim * r, 0, 6.2832); c.stroke(); }
    c.beginPath(); c.moveTo(h, 2); c.lineTo(h, S - 2); c.moveTo(2, h); c.lineTo(S - 2, h); c.stroke();
    const sweep = game.time * 2.4; for (let i = 0; i < 6; i++) { c.fillStyle = `rgba(125,255,84,${0.13 - i * 0.02})`; c.beginPath(); c.moveTo(h, h); c.arc(h, h, rim, sweep - (i + 1) * 0.13, sweep - i * 0.13); c.closePath(); c.fill(); } // the turning beam
    for (const en of enemies) {
      if (en.dying > 0) continue;
      const dx = en.x - game.x, dz = en.z - game.z; let f = dx * sin + dz * cos, l = dx * cos - dz * sin; const d = Math.hypot(f, l); if (d > RADAR_RANGE) { f *= RADAR_RANGE / d; l *= RADAR_RANGE / d; }
      const size = en.ch === '#' ? 3 : 2, x = Math.round(h - l * k - size / 2), y = Math.round(h - f * k - size / 2);
      c.fillStyle = en.mode === 'aim' || en.mode === 'dash' ? '#ff3038' : en.blink > 0 ? 'rgba(255,210,127,.35)' : en.kind === 'digit' ? '#ffb000' : '#ffe2a8'; // red: a '!' about to charge
      c.fillRect(x, y, size, size);
    }
    c.fillStyle = '#c6ffa0'; c.fillRect(Math.round(h) - 1, Math.round(h) - 1, 2, 2); // the robot
  }

  // ---- input ----
  const KEYMAP = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
  const release = () => { if (game.state !== 'playing' || !bot) return; const bolt = bot.setTrigger(false); if (bolt) sound.shot(bolt.level); };
  function boost() { // a burst straight ahead; it has to recharge before the next one
    if (game.state !== 'playing' || !bot || bot.state.dead || game.boost > 0 || game.boostWait > 0) return;
    game.boost = BOOST.seconds; game.boostWait = BOOST.cooldown; ripple(game.x, game.z, 0.5); sound.boost();
  }
  stage.addEventListener('keydown', e => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (game.state === 'playing') pause(); return; }
    if (game.state !== 'playing') return;
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) bot.setTrigger(true); return; }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { if (!e.repeat) boost(); return; }
    const k = KEYMAP[e.code]; if (k) { e.preventDefault(); keys.add(k); }
  });
  stage.addEventListener('keyup', e => { if (e.code === 'Space') { release(); return; } const k = KEYMAP[e.code]; if (k) keys.delete(k); });
  stage.addEventListener('blur', pause);
  // mouse: aim and click
  function releaseStick() { stick.id = null; stick.f = stick.turn = 0; fireId = null; for (const i of el.pad.querySelectorAll('i')) i.classList.remove('on'); el.pad.lastElementChild.style.transform = ''; el.a.classList.remove('on'); }
  stage.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse') { if (!touchMode) { touchMode = true; panel(); } return; } // a finger on the screen brings up the pad and the buttons
    if (game.state !== 'playing' || e.button !== 0 || e.target.closest('button')) return;
    stage.focus({ preventScroll: true }); try { stage.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
    fireId = e.pointerId; bot.setTrigger(true);
  });
  for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, e => { if (e.pointerType !== 'mouse' || fireId !== e.pointerId) return; fireId = null; release(); });
  // touch pad: where the thumb is from the centre gives forward/back and the turn, so sliding between directions works
  function padMove(e) {
    const r = el.pad.getBoundingClientRect(), dx = (e.clientX - r.left - r.width / 2) / (r.width / 2), dy = (e.clientY - r.top - r.height / 2) / (r.height / 2), len = Math.hypot(dx, dy) || 1, k = Math.min(1, len) / len;
    const axis = d => Math.abs(d) < 0.28 ? 0 : Math.max(-1, Math.min(1, d * 1.35));
    stick.f = axis(-dy); stick.turn = axis(-dx);
    el.pad.querySelector('.u').classList.toggle('on', stick.f > 0); el.pad.querySelector('.d').classList.toggle('on', stick.f < 0); el.pad.querySelector('.l').classList.toggle('on', stick.turn > 0); el.pad.querySelector('.r').classList.toggle('on', stick.turn < 0);
    el.pad.lastElementChild.style.transform = `translate(${dx * k * r.width * 0.3}px,${dy * k * r.height * 0.3}px)`;
  }
  el.pad.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (game.state !== 'playing') return; stick.id = e.pointerId; try { el.pad.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ } padMove(e); });
  el.pad.addEventListener('pointermove', e => { if (e.pointerId === stick.id) padMove(e); });
  for (const type of ['pointerup', 'pointercancel']) el.pad.addEventListener(type, e => { if (e.pointerId !== stick.id) return; const fire = fireId; releaseStick(); fireId = fire; if (fire !== null) el.a.classList.add('on'); });
  el.a.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (game.state !== 'playing') return; fireId = e.pointerId; el.a.classList.add('on'); try { el.a.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ } bot.setTrigger(true); }); // A: laser, hold to charge
  for (const type of ['pointerup', 'pointercancel']) el.a.addEventListener(type, e => { if (e.pointerId !== fireId) return; fireId = null; el.a.classList.remove('on'); release(); });
  el.b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); el.b.classList.add('on'); boost(); });                                                                          // B: booster
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) el.b.addEventListener(type, () => el.b.classList.remove('on'));
  for (const b of [el.a, el.b]) b.addEventListener('contextmenu', e => e.preventDefault());
  el.button.addEventListener('click', () => fx.pick(el.button, start, { area: stage })); // two blinks, then the panel dissolves into the bit world

  // ---- frame ----
  function update(dt) {
    if (!bot) return;
    if (game.bannerTimer > 0 && (game.bannerTimer -= dt) <= 0) el.banner.hidden = true;
    if (hurtTimer > 0 && (hurtTimer -= dt) <= 0) stage.classList.remove('hurt');
    if (faceTimer > 0 && (faceTimer -= dt) <= 0 && !bot.state.dead) bot.setFace('ANGRY');
    const playing = game.state === 'playing';
    if (game.state !== 'paused') game.time += dt;
    if (playing) {
      game.invuln = Math.max(0, game.invuln - dt);
      const alive = !bot.state.dead, clamp1 = x => Math.max(-1, Math.min(1, x));
      const f = alive ? clamp1((keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) + stick.f) : 0, turn = alive ? clamp1((keys.has('l') ? 1 : 0) - (keys.has('r') ? 1 : 0) + stick.turn) : 0;
      if (alive) bot.setDrive(game.boost > 0 ? 1 : f, turn * (f || game.boost > 0 ? 0.45 : 1)); // the legs show the same differential drive the body follows
      game.boostWait = Math.max(0, game.boostWait - dt);
      const boosting = alive && game.boost > 0; if (boosting) game.boost = Math.max(0, game.boost - dt);
      game.speed += ((boosting ? MOVE.forward * BOOST.speed : f * (f > 0 ? MOVE.forward : MOVE.back)) - game.speed) * Math.min(1, dt * (boosting ? 14 : 9));
      if (boosting && bits.length < BITS - 2) for (let i = 0; i < 2; i++) { // sparks of the bit world trail behind
        const side = (Math.random() - 0.5) * 1.5, bx = -Math.sin(game.heading), bz = -Math.cos(game.heading);
        bits.push({ x: game.x + bx * 0.5 + Math.cos(game.heading) * side, y: 0.15 + Math.random() * 0.4, z: game.z + bz * 0.5 - Math.sin(game.heading) * side, vx: bx * 2, vy: 1 + Math.random() * 1.5, vz: bz * 2, age: 0, life: 0.35 + Math.random() * 0.25, spin: Math.random() * 6.28 });
      }
      game.turnRate = Math.abs(turn) > Math.abs(game.turnRate) && turn * game.turnRate >= 0 ? game.turnRate + (turn - game.turnRate) * Math.min(1, dt * 7) : turn; // a turn builds up over a moment and stops dead: a tap nudges the sight, a held key swings it
      game.heading += game.turnRate * MOVE.turn * dt;
      game.x += Math.sin(game.heading) * game.speed * dt; game.z += Math.cos(game.heading) * game.speed * dt;
      bot.root.position.set(game.x, 0, game.z); bot.root.rotation.y = game.heading;
      if (alive) {
        if (game.toSpawn.length) { if ((game.spawnTimer -= dt) <= 0) { spawn(game.toSpawn.pop()); game.spawnTimer = game.spawnEvery; } }
        else if (!enemies.length) { if (game.between <= 0) { game.between = 2.4; if (game.wave > 0 && game.health < 3) { game.health += 1; bot.setHealth(game.health); banner(T().clear, 2); hud(); } } if ((game.between -= dt) <= 0) nextWave(); }
      }
      updateEnemies(dt, alive);
      // aim: one sight in the middle of the screen. The laser goes where the camera looks past the robot, so a shot lands where the sight is.
      // Nothing is aimed for the player; the sight only lights up when something stands on the line.
      sight.lock = false;
      if (alive) {
        const ax = Math.sin(game.camHeading), az = Math.cos(game.camHeading);
        aimPoint.set(game.x + ax * AIM, BOLT_HEIGHT, game.z + az * AIM); bot.aimAt(aimPoint);
        for (const en of enemies) { if (en.dying > 0 || en.blink > 0) continue; const ex = en.x - game.x, ez = en.z - game.z, along = ex * ax + ez * az; if (along > 0.6 && along < 44 && Math.abs(ex * az - ez * ax) < en.radius + BOLT_RADIUS[0]) { sight.lock = true; break; } }
      }
    }
    bot.update(game.state === 'paused' ? 0 : dt);
    if (playing) {
      updateBolts();
      if (game.overTimer > 0 && (game.overTimer -= dt) <= 0) { game.state = 'over'; panel(); }
      if (shownScore !== game.score) hud();
    }
    if (game.state !== 'paused') updateBits(dt);
    el.charge.style.width = (bot.state.trigger ? Math.min(100, bot.state.hold / 3 * 100) : 0) + '%';
    if (radarTick++ % 2 === 0) drawRadar();
    el.boost.style.width = (1 - game.boostWait / BOOST.cooldown) * 100 + '%'; el.boostBar.classList.toggle('busy', game.boostWait > 0);
    // the world follows the robot: the ground plane, its shadow and the repeating sky
    groundMat.uniforms.time.value = game.time; groundMat.uniforms.player.value.set(game.x, game.z); ground.position.set(Math.round(game.x), 0, Math.round(game.z));
    botShadow.visible = settings.shadows && !bot.state.broken; botShadow.position.set(game.x, 0.012, game.z); botShadow.rotation.y = game.heading;
    if (game.state !== 'paused') { game.skyTime += dt; updateFall(dt); }
    skyUniforms.time.value = game.skyTime; skyField.position.set(game.x, 0, game.z); skyField.rotation.y = game.skyTime * 0.004; // the sky stays with the robot and turns very slowly
    // third-person camera: behind and above, looking over the robot at the ground ahead
    game.camHeading = game.heading; // the camera stays square behind the robot, so the sight in the middle is exactly where the laser goes
    const sx = Math.sin(game.camHeading), cz = Math.cos(game.camHeading);
    camera.position.set(game.x - sx * 5.6, 3.3, game.z - cz * 5.6);
    if (game.shake > 0 && game.state !== 'paused') { game.shake = Math.max(0, game.shake - dt); const k = 0.22 * game.shake / 0.5; camera.position.x += (Math.random() - 0.5) * k; camera.position.y += (Math.random() - 0.5) * k; camera.position.z += (Math.random() - 0.5) * k; } // the screen shakes when the robot breaks
    camera.lookAt(game.x + sx * 6, 0.9, game.z + cz * 6);
    if (game.knock >= 0 && game.state !== 'paused') { // a hit: the whole picture jumps by whole pixels, two at first, then one, then rests
      const step = KNOCK[Math.floor(game.knock / 0.03)]; game.knock += dt;
      if (step) camera.setViewOffset(view.w, view.h, step[0] * view.cell, step[1] * view.cell, view.w, view.h); else { camera.clearViewOffset(); game.knock = -1; }
    }
    // the sight sits where the aim line meets the screen a little way ahead; across, that is always the middle
    const showSight = game.state === 'playing' && !!bot && !bot.state.dead;
    if (showSight) { a3.set(game.x + sx * 16, BOLT_HEIGHT, game.z + cz * 16).project(camera); const top = Math.round((1 - a3.y) / 2 * view.h); if (Math.abs(top - sight.top) > 1) { sight.top = top; el.aim.style.top = top + 'px'; } }
    if (!showSight) sight.lock = false;
    if (showSight !== sight.shown) { sight.shown = showSight; el.aim.hidden = !showSight; }
    if (sight.lock !== sight.locked) { sight.locked = sight.lock; el.aim.classList.toggle('lock', sight.lock); }
    const fov = baseFov + (game.boost > 0 ? 7 : 0); if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 8 || 1); camera.updateProjectionMatrix(); } // the view widens while the booster burns
  }
  let baseFov = 50; const view = { w: 1, h: 1, cell: 3 }, KNOCK = [[2, 1], [-2, -1], [2, 0], [-1, 1], [1, -1], [-1, 0]]; // the hit shake, in world pixels, one entry per 30 ms
  function resize(w, h) { const side = Math.max(30, Math.round((el.radar.clientWidth || 120) / 2)); if (el.radar.width !== side) el.radar.width = el.radar.height = side; // two screen pixels to one radar pixel
    camera.aspect = w / h; baseFov = camera.fov = Math.min(76, Math.max(50, 2 * Math.atan(0.4663 * 1.25 / camera.aspect) * 180 / Math.PI)); camera.updateProjectionMatrix(); // a tall phone screen gets a wider lens
    // the sky and the hit shake work in the pixels the world is drawn in (see resize() in main.js): one world pixel is 3 screen pixels, 2 on a narrow screen
    const cell = w >= 700 ? 3 : 2, ratio = Math.min(2, window.devicePixelRatio || 1), fine = settings.ink ? Math.max(1.5, ratio) : ratio;
    Object.assign(view, { w, h, cell: settings.pixel ? cell : 2 });
    if (settings.pixel) { skyUniforms.res.value.set(Math.max(1, Math.round(w / cell)), Math.max(1, Math.round(h / cell))); skyUniforms.px.value = 1; }
    else { skyUniforms.res.value.set(Math.round(w * fine), Math.round(h * fine)); skyUniforms.px.value = cell * fine; } // on the smooth screen a digit covers the same area, drawn finer
  }

  panel();
  return { scene, camera, update, resize, enter, pause, relabel: panel, get state() { return game.state; }, get bot() { return bot; }, game, enemies };
}
