// Bitrun game site: menu, Single (js/single.js), Simulation and Setting share one WebGL canvas.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createBitrunCharacter, FACE_NAMES } from './bitrun-character.js';
import { EN, STR } from './i18n.js';
import { createSingleGame } from './single.js';
import { createArchitecture } from './arch.js';
import { sound } from './sound.js';
import { fx } from './fx.js';
import { createIntro } from './intro.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const SCALE = 10, STORE = 'bitrun-settings';
const LOD_INFO = [{ tris: 20080, calls: 20 }, { tris: 7007, calls: 20 }, { tris: 4147, calls: 17 }];
const PARTS = ['body', 'leg_L_0', 'leg_L_1', 'leg_R_0', 'leg_R_1'], VIEW_NAMES = ['menu', 'single', 'simulation', 'architecture', 'options'];
const DEFAULTS = { lang: 'ko', lod: 0, ink: true, shadows: true, pixel: true, botPixel: false, crt: true, sound: true, intro: true }; // botPixel: draw Bitrun in the world's big pixels too (off: the robot stays a smooth 3D model)
const COLOR_LEVELS = 8; // pixel screen: steps per colour channel (an ordered dither fills in between)
const ui = { ...DEFAULTS, drive: 'stop', rev: 1.5, hit: false, sock: false, wire: false, part: 'all', colors: Object.fromEntries(PARTS.map(k => [k, '#009999'])), face: 'HAPPY', custom: null, health: 3, yaw: 0, pitch: 0 };
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- language: Korean is written in the page; English (js/i18n.js) replaces every element marked data-i18n ----
const KO = {};
let game = null, arch = null; // the Single game and the Architecture screen, made the first time they open
const t = () => STR[ui.lang] || STR.ko;
function applyLang() {
  document.documentElement.lang = ui.lang;
  for (const el of $$('[data-i18n]')) { const k = el.dataset.i18n; if (!(k in KO)) KO[k] = el.innerHTML; const html = ui.lang === 'en' && EN[k] != null ? EN[k] : KO[k]; if (el.innerHTML !== html) el.innerHTML = html; }
  $$('#langs .btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === ui.lang)));
  $$('#parts .part').forEach(b => { const label = b.querySelector('span') || b; label.textContent = t().parts[b.dataset.part]; });
  $$('#presets .btn').forEach(b => { b.textContent = t().presets[b.dataset.preset] || b.dataset.preset; });
  if (game) game.relabel(); if (arch) arch.relabel();
}

function start(saved) {
  try { Object.assign(ui, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) { /* storage can be missing; defaults are fine */ }
  if (saved && saved.ui) { const keep = ui.colors; Object.assign(ui, saved.ui); ui.colors = { ...keep, ...(saved.ui.colors || {}) }; }
  if (!STR[ui.lang]) ui.lang = 'ko'; if (![0, 1, 2].includes(ui.lod)) ui.lod = 0; for (const k of ['ink', 'shadows', 'pixel', 'botPixel', 'crt', 'sound']) ui[k] = !!ui[k];
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify({ lang: ui.lang, lod: ui.lod, ink: ui.ink, shadows: ui.shadows, pixel: ui.pixel, botPixel: ui.botPixel, crt: ui.crt, sound: ui.sound, intro: ui.intro })); } catch (e) { /* not saved this time */ } };
  window.claude?.hot?.snapshot?.(() => ({ ui: { ...ui, drive: 'stop' } }));
  const applyChrome = () => { // what the settings change outside the 3D view
    document.documentElement.classList.toggle('no-crt', !ui.crt); sound.enabled = ui.sound;
    $$('[data-setting]').forEach(row => row.querySelectorAll('.btn').forEach(b => b.setAttribute('aria-pressed', String(!!ui[row.dataset.setting] === (b.dataset.value === '1')))));
    $$('[data-setting=botPixel] .btn').forEach(b => { b.disabled = !ui.pixel; }); // without the pixel screen everything is smooth anyway
  };
  applyLang(); applyChrome();

  const viewport = $('#viewport'), menuStage = $('#menuStage'), gameStage = $('#gameStage'), archStage = $('#archStage'), canvas = $('#gl'), loadmsgs = $$('.loadmsg');
  const setLoadMsg = text => loadmsgs.forEach(el => { el.hidden = !text; if (text) { el.removeAttribute('data-i18n'); el.textContent = text; } });
  let view = 'menu', stageEl = menuStage;
  let renderer = null, camera = null, controls = null; // the text screens still work if WebGL is missing
  let intro = null; // the opening, played once when the page opens on the menu
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); } catch (e) { setLoadMsg(t().noWebgl); }

  // ---- views: menu, single, simulation, options (the hash keeps the current one) ----
  function show(name) {
    if (!VIEW_NAMES.includes(name)) name = 'menu';
    if (intro && intro.active && name !== 'menu') intro.skip(); // leaving by the address bar ends the opening
    if (renderer && view === 'simulation' && name !== 'simulation') { setDrive('stop'); trigger(false); pressed.clear(); }
    if (arch && view === 'architecture' && name !== 'architecture') { arch.leave(); controls.target.set(0, 0.56, 0.1); camTween = null; applyUI(); }
    if (game && view === 'single' && name !== 'single') game.pause();
    const from = view; view = name;
    for (const v of VIEW_NAMES) $('#view-' + v).hidden = v !== name;
    $('#bar').hidden = name === 'menu'; $('#barTitle').textContent = t().titles[name] || '';
    const target = { menu: menuStage, simulation: viewport, single: gameStage, architecture: archStage }[name];
    if (renderer && target) mount(target);
    if (renderer && name === 'single') { if (!game) game = createSingleGame({ stage: gameStage, loadModel: loadLOD, settings: ui, strings: () => t().game, environment: scene.environment }); game.resize(W, H); game.enter(); }
    if (controls) { controls.enabled = name === 'simulation' || name === 'architecture'; controls.autoRotate = false; } // these two views are orbited by hand
    if (name === 'simulation' && controls) { controls.target.set(0, 0.56, 0.1); camera.position.fromArray(VIEWS.q).add(controls.target); }
    if (renderer && name === 'architecture') { // the robot stands still and whole while it is being looked at
      setDrive('stop'); trigger(false); pressed.clear(); leaveClip();
      if (bot) { if (bot.state.dead) { bot.revive(); ui.health = 3; } bot.root.rotation.y = 0; bot.setFace('HAPPY'); bot.setHealth(3); }
      if (!arch) arch = createArchitecture({ THREE, stage: archStage, camera, controls, getBot: () => bot, strings: () => t().arch, sound, settings: ui, reduceMotion });
      arch.enter();
    }
    if (location.hash.slice(1) !== name && !(name === 'menu' && !location.hash)) { try { location.hash = name; } catch (e) { /* the hash is a convenience only */ } }
    window.scrollTo(0, 0);
    if (name === 'menu' && finePointer) focusMenu(Math.max(0, ['single', 'simulation', 'architecture', 'options'].indexOf(from))); // the cursor returns to the entry you came back from
  }
  // a chosen entry blinks twice, then the screen changes behind a dissolve of bits (js/fx.js)
  document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (!b) return; const to = b.dataset.go; if (to !== view && !(intro && intro.active)) fx.pick(b, () => show(to), { back: to === 'menu' }); });
  // the menu works like a terminal list: up and down move the cursor, Enter runs the entry
  const menuItems = $$('#menuList .menu-item'), finePointer = matchMedia('(pointer: fine)').matches;
  const focusMenu = i => menuItems[(i + menuItems.length) % menuItems.length].focus({ preventScroll: true });
  menuItems.forEach(b => {
    b.addEventListener('focus', () => { if (!b.classList.contains('on')) sound.move(); menuItems.forEach(o => o.classList.toggle('on', o === b)); }); // exactly one entry is lit
    b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && !fx.busy) b.focus({ preventScroll: true }); });
  });
  addEventListener('keydown', e => {
    if (intro && intro.active) { if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') { e.preventDefault(); intro.skip(); } return; } // any of these skips the opening
    if (e.key === 'Escape' && view === 'options') { fx.pick($('#bar [data-go=menu]'), () => show('menu'), { back: true }); return; }
    if (view !== 'menu' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault(); if (fx.busy) return; // the cursor stays on the chosen entry while it blinks
    const i = menuItems.indexOf(document.activeElement); focusMenu(i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1));
  });
  addEventListener('hashchange', () => { const name = location.hash.slice(1) || 'menu'; if (name !== view) show(name); });

  if (!renderer) { show(location.hash.slice(1) || 'menu'); wireSettings(); return; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), overlay = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.target.set(0, 0.56, 0.1); controls.minDistance = 2.2; controls.maxDistance = 16; controls.maxPolarAngle = Math.PI * 0.495; controls.enablePan = false;
  const VIEWS = { q: [3.1, 1.9, 3.6], tps: [0, 2.2, -4.6], front: [0, 0.9, 5.4], side: [5.4, 0.7, 0.2] };
  camera.position.fromArray(VIEWS.q);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.32;
  const skyLight = new THREE.HemisphereLight(0xffffff, 0x8d9894, 0.75); skyLight.layers.enableAll(); scene.add(skyLight);
  const sun = new THREE.DirectionalLight(0xffffff, 1.55); sun.layers.enableAll(); // the robot is on layer 1, the rest on layer 0; the lights shine on both sun.position.set(-2.6, 5.5, 3.4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 0.5, far: 14 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; scene.add(sun);

  // ground: a cutting-mat grid. One tile is 100 mm of the real robot, fine lines are 10 mm.
  const gridCanvas = document.createElement('canvas'); gridCanvas.width = gridCanvas.height = 512;
  const gridTex = new THREE.CanvasTexture(gridCanvas); gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping; gridTex.repeat.set(80, 80); gridTex.anisotropy = renderer.capabilities.getMaxAnisotropy(); gridTex.colorSpace = THREE.SRGBColorSpace;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshBasicMaterial({ map: gridTex })); ground.rotation.x = -Math.PI / 2; scene.add(ground); // unlit, so the mat keeps the page's own colours
  const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.6 })); shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.position.y = 0.002; shadowCatcher.receiveShadow = true; scene.add(shadowCatcher);
  const inkColor = new THREE.Color(0x010402);
  { // the mat takes the page's phosphor colours
    const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
    scene.background = new THREE.Color(0x020703); scene.fog = new THREE.Fog(scene.background, 8, 22);
    const g = gridCanvas.getContext('2d'); g.fillStyle = '#020703'; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = v('--line') || '#1c4a1d'; g.globalAlpha = 0.8; g.lineWidth = 2; g.beginPath(); for (let i = 1; i < 10; i++) { g.moveTo(i * 51.2, 0); g.lineTo(i * 51.2, 512); g.moveTo(0, i * 51.2); g.lineTo(512, i * 51.2); } g.stroke();
    g.globalAlpha = 0.9; g.strokeStyle = v('--crt-dim') || '#2f8a2a'; g.lineWidth = 4; g.strokeRect(0, 0, 512, 512); g.globalAlpha = 1; gridTex.needsUpdate = true;
  }

  // post pass. Outline: depth curvature marks part edges and the silhouette, flat slopes stay clean.
  // Pixel screen: the world is drawn small (rtPix), its colours are cut to a few steps with an ordered dither, and it is scaled up in big square pixels.
  // Bitrun does not belong to that world, so the robot and its bolts (render layer 1) are drawn at full resolution (rt) and laid over it.
  const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 }); rt.depthTexture = new THREE.DepthTexture(2, 2); rt.depthTexture.type = THREE.UnsignedIntType;
  const rtPix = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); rtPix.depthTexture = new THREE.DepthTexture(2, 2); rtPix.depthTexture.type = THREE.UnsignedIntType;
  const rtTiny = new THREE.WebGLRenderTarget(1, 1);
  // before the robot is drawn into rt, this quad copies the world's depth there, so anything standing in front of the robot still hides it
  const primeMat = new THREE.ShaderMaterial({
    colorWrite: false, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true,
    uniforms: { tDepth: { value: rtPix.depthTexture }, near: { value: 0.1 }, far: { value: 200 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform sampler2D tDepth;uniform float near,far;varying vec2 vUv;
      void main(){float z=texture2D(tDepth,vUv).r*2.-1.,d=2.*near*far/(far+near-z*(far-near));
        d=d*1.02+.08;                                            // a touch further back, so the coarse depth does not nibble at the robot's feet
        gl_FragDepth=clamp((far+near-2.*near*far/d)/(far-near)*.5+.5,0.,1.);}`
  });
  const primeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), primeMat); primeQuad.frustumCulled = false; primeQuad.renderOrder = -1e9; primeQuad.layers.set(1);
  const inkMat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture }, tColorR: { value: rt.texture }, tDepthR: { value: rt.depthTexture }, texel: { value: new THREE.Vector2() }, texelR: { value: new THREE.Vector2() },
      near: { value: 0.1 }, far: { value: 200 }, fade: { value: new THREE.Vector2(16, 30) }, edge: { value: new THREE.Vector2(0.006, 0.016) }, ink: { value: inkColor }, thick: { value: 1 }, thickR: { value: 1 }, inkOn: { value: 1 }, levels: { value: 0 }, mixed: { value: 0 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform sampler2D tColor,tDepth,tColorR,tDepthR;uniform vec2 texel,texelR,fade,edge;uniform float near,far,thick,thickR,inkOn,levels,mixed;uniform vec3 ink;varying vec2 vUv;
      float lin(float z){z=z*2.-1.;return 2.*near*far/(far+near-z*(far-near));}
      float bayer2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
      vec3 toS(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
      vec3 toL(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
      void main(){
        vec2 uv=levels>0.?(floor(vUv/texel)+.5)*texel:vUv;       // pixel screen: every fragment of one big pixel reads the same texel
        vec4 c=texture2D(tColor,uv);float d=lin(texture2D(tDepth,uv).r),e=0.;
        for(int i=0;i<4;i++){float a=float(i)*.7853982;vec2 o=vec2(cos(a),sin(a))*texel*thick;e=max(e,abs(lin(texture2D(tDepth,uv+o).r)+lin(texture2D(tDepth,uv-o).r)-2.*d));}
        float k=smoothstep(edge.x,edge.y,e/d)*(1.-smoothstep(fade.x,fade.y,d))*inkOn;
        vec3 col=toS(mix(c.rgb,ink,k*.85));
        if(levels>0.){vec2 p=floor(vUv/texel);float b=bayer2(.5*p)*.25+bayer2(p);vec3 q=clamp((col-.035)/.965,0.,1.);col=floor(q*levels+(b-.5)*.8+.5)/levels;} // near-black stays black, so the dither does not speckle the dark
        if(mixed>0.){vec4 r=texture2D(tColorR,vUv);               // the robot layer: colour already multiplied by its coverage
          if(r.a>.003){float dr=lin(texture2D(tDepthR,vUv).r),er=0.;
            for(int i=0;i<4;i++){float a=float(i)*.7853982;vec2 o=vec2(cos(a),sin(a))*texelR*thickR;er=max(er,abs(lin(texture2D(tDepthR,vUv+o).r)+lin(texture2D(tDepthR,vUv-o).r)-2.*dr));}
            float kr=smoothstep(.006,.016,er/dr)*inkOn*step(.6,r.a);
            col=toS(mix(r.rgb,ink*r.a,kr*.85)+toL(col)*(1.-min(r.a,1.)));}}
        gl_FragColor=vec4(col,1.);
      }`
  });
  const quadScene = new THREE.Scene(), quadCam = new THREE.Camera(); quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), inkMat));

  let W = 1, H = 1, ratio = 1, pixelApplied = null;
  function resize() {
    W = Math.max(1, stageEl.clientWidth); H = Math.max(1, stageEl.clientHeight); ratio = Math.min(2, window.devicePixelRatio || 1);
    camera.aspect = W / H;
    if (view === 'menu' && W > 700 && !(intro && intro.active)) camera.setViewOffset(W, H, 0, H * (H < 470 ? 0.2 : 0.13), W, H); else camera.clearViewOffset(); // on the title screen the robot stands between the logo and the menu
    camera.updateProjectionMatrix(); if (game) game.resize(W, H);
    const u = inkMat.uniforms, ss = Math.max(1.5, ratio), rw = Math.round(W * ss), rh = Math.round(H * ss);
    renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); rt.setSize(rw, rh); u.texelR.value.set(1 / rw, 1 / rh); u.thickR.value = ss * 0.9; pixelApplied = ui.pixel;
    if (ui.pixel) { // one world pixel covers 3 CSS pixels (2 on a narrow screen)
      const px = W >= 700 ? 3 : 2, pw = Math.max(1, Math.round(W / px)), ph = Math.max(1, Math.round(H / px));
      rtPix.setSize(pw, ph); u.texel.value.set(1 / pw, 1 / ph); u.thick.value = 1; u.edge.value.set(0.012, 0.03);
      document.documentElement.style.setProperty('--scan', px + 'px'); // the scanlines fall in step with the pixel rows
    } else { u.texel.value.set(1 / rw, 1 / rh); u.thick.value = ss * 0.9; u.edge.value.set(0.006, 0.016); document.documentElement.style.removeProperty('--scan'); }
  }
  function mount(container) { if (canvas.parentElement !== container) container.prepend(canvas); stageEl = container; resize(); }
  const ro = new ResizeObserver(resize); ro.observe(viewport); ro.observe(menuStage); ro.observe(gameStage); ro.observe(archStage);

  // ---- character ----
  const loader = new GLTFLoader(), buffers = new Map();
  async function loadLOD(i) {
    if (!buffers.has(i)) {
      // the repository serves the GLB itself; a host that only takes text files can ship it as base64 lines in a .json beside the page
      let res = await fetch(`./bitrun_LOD${i}.glb`).catch(() => null);
      if (res && res.ok) buffers.set(i, await res.arrayBuffer());
      else {
        res = await fetch(`./bitrun_LOD${i}.json`); if (!res.ok) throw new Error('HTTP ' + res.status);
        const bin = atob((await res.json()).join('')), bytes = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
        buffers.set(i, bytes.buffer);
      }
    }
    return loader.parseAsync(buffers.get(i).slice(0), '');
  }
  let bot = null, helpers = [], labelItems = [], loadToken = 0, faceTimer = 0, loadingLod = -1;
  const pressed = new Set();

  async function setLOD(i) {
    const token = ++loadToken; let gltf; loadingLod = i; hud();
    try { gltf = await loadLOD(i); } catch (e) { loadingLod = -1; setLoadMsg(t().loadFail(e.message)); return; }
    if (token !== loadToken) return;
    const prev = bot, next = createBitrunCharacter(THREE, gltf, { scale: SCALE, rootMotion: false, boltSpeed: 15, boltRange: 20, layer: 1 }); // slower bolts than a game would use, so they can be watched
    if (prev) { Object.assign(next.state, { psiL: prev.state.psiL, psiR: prev.state.psiR, yaw: prev.state.yaw, pitch: prev.state.pitch }); next.root.rotation.y = prev.root.rotation.y; prev.dispose(); scene.remove(prev.root); }
    if (prev && prev.state.dead) { ui.health = 3; ui.face = 'HAPPY'; }
    if (prev && (prev.state.dead || prev.state.clip)) clipState.name = '';
    bot = next; ui.lod = i; loadingLod = -1; scene.add(bot.root); persist();
    for (const h of helpers) overlay.remove(h.obj); helpers = []; labelItems = []; $('#labels').textContent = '';
    for (const h of bot.hitboxes) {
      const crit = h.multiplier > 1, geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(h.half.x * 2, h.half.y * 2, h.half.z * 2));
      const obj = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: crit ? 0xe02437 : h.multiplier < 1 ? 0x7c8a8c : 0xe09a1a, depthTest: false })); obj.matrixAutoUpdate = false; overlay.add(obj);
      helpers.push({ kind: 'hit', node: h.node, obj }); addLabel('hit', h.node, h.name.replace('hit_', '') + ' ×' + h.multiplier, crit, h.half.y);
    }
    for (const [name, node] of Object.entries(bot.sockets)) {
      const obj = new THREE.AxesHelper(0.014); obj.material.depthTest = false; obj.matrixAutoUpdate = false; overlay.add(obj);
      helpers.push({ kind: 'sock', node, obj }); addLabel('sock', node, name.replace('socket_', ''), false);
    }
    if (!$('#presets').children.length) for (const name of Object.keys(bot.meta.colorPresets)) { const b = document.createElement('button'); b.className = 'btn'; b.dataset.preset = name; $('#presets').append(b); }
    if (!$('#faces svg rect')) $$('#faces .face').forEach(b => { let d = ''; bot.meta.faces[b.dataset.face].forEach((row, r) => [...row].forEach((v, c) => { d += `<rect x="${c * 4 + 0.9}" y="${r * 4 + 0.4}" width="2.2" height="3.2" rx=".4" fill="${v === '1' ? '#ff3038' : '#3a1418'}"/>`; })); b.querySelector('svg').innerHTML = d; });
    setLoadMsg(''); applyLang(); applyUI();
  }
  function addLabel(kind, node, text, crit, lift = 0) { const el = document.createElement('span'); el.textContent = text; if (crit) el.className = 'crit'; el.hidden = true; $('#labels').append(el); labelItems.push({ kind, node, el, lift }); }
  function hud() { $('#hud').innerHTML = loadingLod >= 0 && bot ? t().loadingLod(loadingLod) : `<b>LOD${ui.lod}</b>\u2003${LOD_INFO[ui.lod].tris.toLocaleString(ui.lang === 'en' ? 'en-US' : 'ko-KR')} ${t().tris}\u2003${t().calls} ${LOD_INFO[ui.lod].calls}`; }
  const clipState = { name: '', loop: false };
  function clipRead() { $('#clipRead').textContent = clipState.name ? (clipState.loop ? t().looping : t().playing)(clipState.name) : t().runtime; $('#dieBtn').textContent = bot && bot.state.dead ? t().up : t().down; }

  function applyUI() {
    hud(); clipRead();
    $$('#lods .btn, #quality .btn').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.lod === ui.lod)));
    $$('[data-toggle]').forEach(b => b.setAttribute('aria-pressed', String(!!ui[b.dataset.toggle])));
    applyChrome();
    sun.castShadow = ui.shadows; shadowCatcher.visible = ui.shadows;
    if (pixelApplied !== ui.pixel) resize();
    const targets = ui.part === 'all' ? PARTS : [ui.part], current = targets.every(k => ui.colors[k].toLowerCase() === ui.colors[targets[0]].toLowerCase()) ? ui.colors[targets[0]].toLowerCase() : '';
    $$('#swatches .swatch[data-color]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.color.toLowerCase() === current)));
    $$('#parts .part').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.part === ui.part)); const dot = b.querySelector('i'); if (dot) dot.style.background = ui.colors[b.dataset.part]; });
    $('#partRead').textContent = t().parts[ui.part]; if (current) $('#customColor').value = current;
    $$('#cells .cell').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.cell <= ui.health)));
    $$('#faces .face').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.face === ui.face)));
    $('#faceRead').textContent = ui.face === 'CUSTOM' ? t().custom : ui.face;
    $('#rev').value = ui.rev; $('#aimYaw').value = ui.yaw; $('#aimPitch').value = ui.pitch;
    if (!bot) { readouts(); return; }
    bot.setColors(ui.colors); bot.setHealth(ui.health); bot.setFace(ui.face === 'CUSTOM' && ui.custom ? ui.custom : ui.face);
    for (const m of new Set(bot.materials.values())) m.wireframe = ui.wire;
    const rows = ui.face === 'CUSTOM' && ui.custom ? ui.custom : bot.meta.faces[ui.face];
    $$('#matrix button').forEach((b, k) => b.setAttribute('aria-pressed', String(rows[Math.floor(k / 5)][k % 5] === '1')));
    readouts(); setDrive(ui.drive);
  }
  function readouts() {
    const s = t(), side = ui.yaw ? (ui.yaw > 0 ? s.R : s.L) + ' ' + Math.abs(ui.yaw) + '°' : '0°', lift = ui.pitch ? (ui.pitch > 0 ? s.U : s.D) + ' ' + Math.abs(ui.pitch) + '°' : '0°';
    $('#revOut').textContent = Math.round(ui.rev * 60) + ' rpm'; $('#yawOut').textContent = side; $('#pitchOut').textContent = lift;
    $('#aimRead').textContent = !ui.yaw && !ui.pitch ? s.straight : `${side}, ${lift}`;
    const real = (bot ? bot.meta.gait.strideMmPerRev : 24.6) * ui.rev, moving = ui.drive === 'fwd' || ui.drive === 'back';
    $('#speedRead').textContent = moving ? s.speed(real.toFixed(0), (real * SCALE / 1000).toFixed(2)) : ui.drive === 'stop' ? s.stop : s.turn;
    if (bot) bot.aim(-ui.yaw * Math.PI / 180, ui.pitch * Math.PI / 180); // the runtime counts yaw to the left as positive
  }
  function leaveClip() { if (bot && bot.state.clip) { bot.stopClip(); bot.state.dead = false; } clipState.name = ''; clipRead(); }
  function setDrive(mode) {
    ui.drive = mode; $$('[data-drive]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.drive === mode)));
    if (!bot) return; const r = ui.rev;
    if (mode !== 'stop') leaveClip();
    const m = { stop: [0, 0], fwd: [r, r], back: [-r, -r], left: [-r, r], right: [r, -r] }[mode]; bot.setCamSpeed(m[0], m[1]); readouts();
  }
  function flashFace(name, seconds) { if (!bot) return; bot.setFace(name); clearTimeout(faceTimer); faceTimer = setTimeout(() => { if (bot && !bot.state.dead) bot.setFace(ui.face === 'CUSTOM' && ui.custom ? ui.custom : ui.face); }, seconds * 1000); }
  // trigger: a tap fires one bolt, holding gathers the laser (2 s medium, 3 s strong) and releasing fires it
  function trigger(down) { if (!bot) return; if (down && bot.state.clip) return; bot.setTrigger(down); }
  function paint(hex) { for (const k of ui.part === 'all' ? PARTS : [ui.part]) ui.colors[k] = hex; applyUI(); }

  // ---- simulation controls ----
  FACE_NAMES.forEach(name => { const b = document.createElement('button'); b.className = 'face'; b.dataset.face = name; b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', name); b.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"></svg><small>${name.slice(0, 6)}</small>`; $('#faces').append(b); });
  for (let k = 0; k < 25; k++) { const b = document.createElement('button'); b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', `LED ${Math.floor(k / 5) + 1}-${k % 5 + 1}`); b.dataset.k = k; $('#matrix').append(b); }
  $('#faces').addEventListener('click', e => { const b = e.target.closest('.face'); if (!b) return; ui.face = b.dataset.face; applyUI(); });
  $('#matrix').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !bot) return; const cur = (ui.face === 'CUSTOM' && ui.custom ? ui.custom : bot.meta.faces[ui.face]).map(r => [...r]); const k = +b.dataset.k; cur[Math.floor(k / 5)][k % 5] = cur[Math.floor(k / 5)][k % 5] === '1' ? '0' : '1'; ui.custom = cur.map(r => r.join('')); ui.face = 'CUSTOM'; applyUI(); });
  $$('[data-drive]').forEach(b => b.addEventListener('click', () => setDrive(b.dataset.drive)));
  $('#rev').addEventListener('input', e => { ui.rev = +e.target.value; setDrive(ui.drive); });
  $('#aimYaw').addEventListener('input', e => { ui.yaw = +e.target.value; readouts(); });
  $('#aimPitch').addEventListener('input', e => { ui.pitch = +e.target.value; readouts(); });
  const fireBtn = $('#fire');
  fireBtn.addEventListener('pointerdown', e => { fireBtn.setPointerCapture?.(e.pointerId); trigger(true); });
  for (const type of ['pointerup', 'pointercancel']) fireBtn.addEventListener(type, () => trigger(false));
  fireBtn.addEventListener('keydown', e => { if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) trigger(true); });
  fireBtn.addEventListener('keyup', e => { if (e.code === 'Space' || e.code === 'Enter') trigger(false); });
  fireBtn.addEventListener('blur', () => trigger(false));
  $('#hitBtn').addEventListener('click', () => { if (!bot || bot.state.clip || bot.state.dead) return; bot.hit(1); if (ui.health > 0) { ui.health -= 1; applyUI(); } if (ui.health === 0) $('#dieBtn').click(); else flashFace('SURPRISED', 0.5); });
  $('#dieBtn').addEventListener('click', () => {
    if (!bot) return;
    if (bot.state.dead) { bot.revive(); ui.health = 3; ui.face = 'HAPPY'; clipState.name = ''; applyUI(); }
    else { setDrive('stop'); leaveClip(); bot.die(); ui.health = 0; bot.setHealth(0); $$('#cells .cell').forEach(c => c.setAttribute('aria-pressed', 'false')); clipState.name = 'Death'; clipState.loop = false; clipRead(); }
  });
  $('#breakBtn').addEventListener('click', () => { // the robot breaks apart; the button beside it stands it up again
    if (!bot || bot.state.broken) return;
    setDrive('stop'); leaveClip(); if (bot.state.dead) bot.revive();
    bot.shatter(); ui.health = 0; bot.setHealth(0); $$('#cells .cell').forEach(c => c.setAttribute('aria-pressed', 'false')); clipState.name = ''; clipRead();
  });
  $('#cells').addEventListener('click', e => { const b = e.target.closest('.cell'); if (!b) return; const n = +b.dataset.cell; ui.health = ui.health === n ? n - 1 : n; applyUI(); });
  $('#parts').addEventListener('click', e => { const b = e.target.closest('.part'); if (!b) return; ui.part = b.dataset.part; applyUI(); });
  $('#swatches').addEventListener('click', e => { const b = e.target.closest('.swatch[data-color]'); if (b) paint(b.dataset.color); });
  $('#customColor').addEventListener('input', e => paint(e.target.value));
  $('#presets').addEventListener('click', e => { const b = e.target.closest('.btn'); if (!b || !bot) return; Object.assign(ui.colors, bot.meta.colorPresets[b.dataset.preset]); applyUI(); });
  $('#lods').addEventListener('click', e => { const b = e.target.closest('.btn'); if (b) setLOD(+b.dataset.lod); });
  $$('[data-toggle]').forEach(b => b.addEventListener('click', () => { ui[b.dataset.toggle] = !ui[b.dataset.toggle]; persist(); applyUI(); }));
  $('#clips').addEventListener('click', e => { const b = e.target.closest('.btn'); if (!b || !bot) return; setDrive('stop'); if (bot.state.broken) bot.revive(); bot.state.dead = false; const name = b.dataset.clip, loop = !['Fire', 'Hit', 'Death'].includes(name); bot.play(name, { loop }); clipState.name = name; clipState.loop = loop; clipRead(); });
  let camTween = null;
  $('#views').addEventListener('click', e => { const b = e.target.closest('.btn'); if (!b) return; const to = new THREE.Vector3().fromArray(VIEWS[b.dataset.view]).add(controls.target); if (reduceMotion) { camera.position.copy(to); return; } camTween = { from: camera.position.clone(), to, t: 0 }; });
  const KEYMAP = { KeyW: 'w', ArrowUp: 'w', KeyS: 's', ArrowDown: 's', KeyA: 'a', ArrowLeft: 'a', KeyD: 'd', ArrowRight: 'd' };
  function keyDrive() { if (!bot) return; const f = (pressed.has('w') ? 1 : 0) - (pressed.has('s') ? 1 : 0), turn = (pressed.has('a') ? 1 : 0) - (pressed.has('d') ? 1 : 0); if (f || turn) leaveClip(); const c = v => Math.max(-1, Math.min(1, v)); bot.setCamSpeed(c(f - turn) * ui.rev, c(f + turn) * ui.rev); ui.drive = !f && !turn ? 'stop' : f > 0 && !turn ? 'fwd' : f < 0 && !turn ? 'back' : turn > 0 ? 'left' : 'right'; $$('[data-drive]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.drive === ui.drive))); readouts(); }
  viewport.addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) trigger(true); return; } const k = KEYMAP[e.code]; if (!k) return; e.preventDefault(); if (!pressed.has(k)) { pressed.add(k); keyDrive(); } });
  viewport.addEventListener('keyup', e => { if (e.code === 'Space') { trigger(false); return; } const k = KEYMAP[e.code]; if (k && pressed.delete(k)) keyDrive(); });
  viewport.addEventListener('blur', () => { trigger(false); if (pressed.size) { pressed.clear(); keyDrive(); } });
  canvas.addEventListener('pointerdown', () => { if (view === 'simulation') viewport.focus({ preventScroll: true }); });

  // ---- settings ----
  function wireSettings() {
    $('#view-options').addEventListener('click', e => { const b = e.target.closest('.btn'); if (b && b.id !== 'introPlay') { fx.flash(b); sound.toggle(); } }); // every choice answers with the same two blinks
    $('#langs').addEventListener('click', e => { const b = e.target.closest('.btn'); if (!b) return; ui.lang = b.dataset.lang; persist(); applyLang(); $('#barTitle').textContent = t().titles[view] || ''; if (renderer) applyUI(); });
    $('#quality').addEventListener('click', e => { const b = e.target.closest('.btn'); if (!b) return; if (renderer) setLOD(+b.dataset.lod); });
    $$('[data-setting]').forEach(row => row.addEventListener('click', e => { const b = e.target.closest('.btn'); if (!b) return; ui[row.dataset.setting] = b.dataset.value === '1'; persist(); applyChrome(); if (renderer) applyUI(); }));
    $('#resetBtn').addEventListener('click', () => { const lodChanged = ui.lod !== DEFAULTS.lod; Object.assign(ui, DEFAULTS); try { localStorage.removeItem(STORE); } catch (e) { /* nothing was stored */ } applyLang(); applyChrome(); $('#barTitle').textContent = t().titles[view] || ''; if (renderer) { applyUI(); if (lodChanged) setLOD(DEFAULTS.lod); } });
  }
  wireSettings();

  // one frame of any scene, with the ink outline when it is switched on
  function draw(sc, cam, fadeFrom = 16, fadeTo = 30) { // the outline fades out between these distances (metres)
    const u = inkMat.uniforms; cam.layers.mask = 3;
    if (!ui.ink && !ui.pixel) { renderer.setRenderTarget(null); renderer.render(sc, cam); return; }
    u.near.value = cam.near; u.far.value = cam.far; u.fade.value.set(fadeFrom, fadeTo); u.inkOn.value = ui.ink ? 1 : 0;
    if (!ui.pixel) { // smooth screen: one pass, then the outline
      u.tColor.value = rt.texture; u.tDepth.value = rt.depthTexture; u.levels.value = 0; u.mixed.value = 0;
      renderer.setRenderTarget(rt); renderer.render(sc, cam); renderer.setRenderTarget(null); renderer.render(quadScene, quadCam); return;
    }
    if (ui.botPixel && !(view === 'menu' && intro && intro.active)) { // Bitrun in pixels too: everything goes through the small pass (never in the opening: there the robot is always the real 3D model)
      u.tColor.value = rtPix.texture; u.tDepth.value = rtPix.depthTexture; u.levels.value = COLOR_LEVELS; u.mixed.value = 0;
      renderer.setRenderTarget(rtPix); renderer.render(sc, cam); renderer.setRenderTarget(null); renderer.render(quadScene, quadCam); return;
    }
    // Bitrun as a real 3D model, three steps: (1) the world without the robot, small; (2) the robot and its bolts alone, full size; (3) both put together on the canvas
    const shadows = sc === scene && ui.shadows;
    if (shadows) { renderer.setRenderTarget(rtTiny); renderer.render(sc, cam); renderer.shadowMap.autoUpdate = false; } // one pass with everything in it, so the robot still casts its shadow on the pixel floor
    cam.layers.set(0); renderer.setRenderTarget(rtPix); renderer.render(sc, cam);
    const background = sc.background; sc.background = null; sc.add(primeQuad); primeMat.uniforms.near.value = cam.near; primeMat.uniforms.far.value = cam.far;
    cam.layers.set(1); renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rt); renderer.render(sc, cam);
    sc.remove(primeQuad); sc.background = background; cam.layers.mask = 3; renderer.shadowMap.autoUpdate = true;
    u.tColor.value = rtPix.texture; u.tDepth.value = rtPix.depthTexture; u.levels.value = COLOR_LEVELS; u.mixed.value = 1;
    renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
  }

  // ---- frame loop ----
  const clock = new THREE.Clock(), v3 = new THREE.Vector3(), chargeBar = $('#chargeBar'), chargeRead = $('#chargeRead');
  let orbit = 0.75;
  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(Math.max(clock.getDelta(), 0), 0.05); // never backwards, never a long jump
    if (view === 'single') { if (game) { game.update(dt); draw(game.scene, game.camera, 14, 26); } return; } // in the game only nearby things are outlined
    if (view !== 'menu' && view !== 'simulation' && view !== 'architecture') return; // nothing to draw on the text screens
    const opening = view === 'menu' && intro.active;
    if (bot && !intro.holdsBot) { // while the opening is putting the robot together, it moves the parts itself
      const mv = bot.update(dt); if (view !== 'architecture') bot.root.rotation.y += mv.yaw; // treadmill: the robot turns in place and the mat slides under it
      const s = t(), held = bot.state.hold, label = !bot.state.trigger ? s.ready : held >= 3 ? s.strong : held >= 2 ? s.medium(held.toFixed(1)) : s.charging(held.toFixed(1));
      if (chargeRead.textContent !== label) chargeRead.textContent = label; chargeBar.style.width = (bot.state.trigger ? Math.min(100, held / 3 * 100) : 0) + '%';
      gridTex.offset.x += Math.sin(bot.root.rotation.y) * mv.forward; gridTex.offset.y -= Math.cos(bot.root.rotation.y) * mv.forward;
      bot.root.updateWorldMatrix(true, true);
      const sim = view === 'simulation';
      for (const h of helpers) { h.obj.visible = sim && (h.kind === 'hit' ? ui.hit : ui.sock); if (h.obj.visible) h.obj.matrix.copy(h.node.matrixWorld); }
      for (const l of labelItems) { const on = sim && (l.kind === 'hit' ? ui.hit : ui.sock); l.el.hidden = !on; if (!on) continue; v3.set(0, l.lift, 0); l.node.localToWorld(v3).project(camera); l.el.style.left = ((v3.x + 1) / 2 * W) + 'px'; l.el.style.top = ((1 - v3.y) / 2 * H) + 'px'; }
    }
    if (opening) intro.update(dt, W, H);
    else if (view === 'menu') { // the camera drifts slowly across the front of the robot
      if (!reduceMotion) orbit = 0.55 + 0.45 * Math.sin(clock.elapsedTime * 0.22);
      const r = W <= 700 ? 5.2 : H < 470 ? 10 : 7.4; camera.position.set( // smaller on a low, wide screen (a phone on its side), where the menu needs the room
        controls.target.x + Math.sin(orbit) * r, 1.9, controls.target.z + Math.cos(orbit) * r); camera.lookAt(controls.target);
    } else {
      if (camTween) { camTween.t = Math.min(1, camTween.t + dt / 0.45); const k = camTween.t * camTween.t * (3 - 2 * camTween.t); camera.position.lerpVectors(camTween.from, camTween.to, k); if (camTween.t >= 1) camTween = null; }
      controls.update();
      if (view === 'architecture' && arch) arch.update(dt, W, H); // after the camera has moved, so the marks and brackets sit exactly on the parts
    }
    draw(scene, camera);
    if (view === 'simulation' && (ui.hit || ui.sock)) { renderer.autoClear = false; renderer.clearDepth(); renderer.render(overlay, camera); renderer.autoClear = true; }
  }
  if (new URLSearchParams(location.search).has('debug')) window.__bitrun = { ui, get game() { return game; }, get bot() { return bot; }, get arch() { return arch; }, camera, fx, get intro() { return intro; } }; // open the page with ?debug to inspect state from the console
  intro = createIntro({ THREE, el: $('#view-menu .menu'), camera, getBot: () => bot, onLayout: resize, onDone: () => { applyUI(); if (view === 'menu' && finePointer) focusMenu(0); } });
  $('#introPlay').addEventListener('click', e => fx.pick(e.currentTarget, () => { show('menu'); intro.start(); }, { back: true }));
  show(location.hash.slice(1) || 'menu');
  applyUI();
  setLOD(ui.lod);
  if (view === 'menu' && ui.intro && !reduceMotion && new URLSearchParams(location.search).get('intro') !== '0') intro.start(); // ?intro=0 opens straight on the menu
  frame();
}
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
