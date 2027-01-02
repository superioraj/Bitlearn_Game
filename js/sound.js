// Small synthesised beeps: the robot's voice for menus and the Architecture scan. No audio files.
// Browsers only let a page make sound after a key press, click or tap, so the audio context is opened on the first one.
let ctx = null, out = null;
export const sound = { enabled: true };

function unlock() {
  if (!sound.enabled) return;
  try {
    if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC(); out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination); }
    if (ctx.state === 'suspended') ctx.resume().catch(() => { /* stays silent */ });
  } catch (e) { ctx = null; /* no sound on this device */ }
}
for (const type of ['pointerdown', 'keydown']) addEventListener(type, unlock, { capture: true, passive: true });

// one note: a square or triangle blip that can slide in pitch
function note(freq, at, length, { type = 'square', gain = 0.05, to = 0, swell = false } = {}) { // swell: the note grows to its end instead of dying away
  if (!sound.enabled || !ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + at, osc = ctx.createOscillator(), env = ctx.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t); if (to) osc.frequency.exponentialRampToValueAtTime(to, t + length);
  env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(gain, t + (swell ? length * 0.94 : 0.004)); env.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(env).connect(out); osc.start(t); osc.stop(t + length + 0.02);
}

let lastTick = 0;
Object.assign(sound, {
  tick() { const now = performance.now(); if (now - lastTick < 28) return; lastTick = now; note(2100 + Math.random() * 500, 0, 0.018, { gain: 0.022 }); }, // text being typed out
  move() { note(880, 0, 0.035, { gain: 0.035 }); },                                                                        // menu cursor
  select() { note(660, 0, 0.05); note(990, 0.055, 0.05); note(1320, 0.11, 0.09); },                                        // entering a screen
  // a choice confirmed: one blip on each of the two blinks, then data chatter and a sweep while the screen is redrawn (falling when going back)
  confirm(back = false) { const f = back ? 1175 : 1480; note(f, 0.09, 0.05); note(f, 0.29, 0.05); for (let i = 0; i < 7; i++) note(1800 + Math.random() * 1400, 0.42 + i * 0.04, 0.02, { gain: 0.018 }); note(back ? 1568 : 1976, 0.44, 0.22, { gain: 0.03, to: back ? 784 : 3136 }); },
  // the opening: a part locks home, the run into the bit world, the arrival
  clamp() { note(196, 0, 0.07, { gain: 0.06, to: 98 }); note(2349, 0, 0.025, { gain: 0.03 }); note(1568, 0.03, 0.03, { gain: 0.02 }); },
  warp(seconds) { note(70, 0, seconds, { type: 'sawtooth', gain: 0.05, to: 1400, swell: true }); note(220, 0, seconds, { type: 'triangle', gain: 0.045, to: 3520, swell: true }); },
  arrive() { [523, 784, 1047, 1568].forEach((f, i) => note(f, i * 0.03, 1.1, { type: 'triangle', gain: 0.04 })); note(62, 0, 0.9, { type: 'sawtooth', gain: 0.06, to: 31 }); },
  toggle() { note(1480, 0.09, 0.04, { gain: 0.04 }); note(1480, 0.29, 0.04, { gain: 0.04 }); },                            // a choice that stays on its screen: the two blinks only
  back() { note(880, 0, 0.05); note(550, 0.06, 0.09); },
  scan() { note(1568, 0, 0.045); note(2093, 0.055, 0.04); note(1760, 0.105, 0.035); note(2637, 0.15, 0.09, { to: 1900 }); }, // "tti-di-rik": a part has been picked out
  boot() { [523, 659, 784, 1047, 1319].forEach((f, i) => note(f, i * 0.07, 0.06, { gain: 0.04 })); note(90, 0, 0.9, { type: 'sawtooth', gain: 0.02, to: 300 }); }, // scan sweep
  shot(level) { if (level === 2) { note(900, 0, 0.32, { type: 'sawtooth', gain: 0.07, to: 110 }); note(1800, 0, 0.12, { gain: 0.04, to: 400 }); } else if (level === 1) note(1500, 0, 0.14, { gain: 0.05, to: 380 }); else note(1900, 0, 0.07, { gain: 0.035, to: 700 }); }, // laser: tap, charged, fully charged
  hit() { note(520, 0, 0.03, { gain: 0.03 }); },                                                       // an invader loses a point
  convert() { note(784, 0, 0.04, { gain: 0.04 }); note(1175, 0.045, 0.07, { gain: 0.04 }); },         // an invader becomes a bit
  hurt() { note(160, 0, 0.22, { type: 'sawtooth', gain: 0.07, to: 70 }); },                            // the robot loses a cell
  crash() { note(220, 0, 0.5, { type: 'sawtooth', gain: 0.08, to: 40 }); [900, 700, 500, 320].forEach((f, i) => note(f, 0.05 + i * 0.09, 0.08, { gain: 0.04 })); }, // the robot breaks apart
  boost() { note(220, 0, 0.35, { type: 'sawtooth', gain: 0.05, to: 1100 }); },
  wave() { note(660, 0, 0.07, { gain: 0.04 }); note(880, 0.09, 0.12, { gain: 0.04 }); },
  servo() { note(300, 0, 0.09, { type: 'sawtooth', gain: 0.03, to: 520 }); note(520, 0.1, 0.08, { type: 'sawtooth', gain: 0.03, to: 280 }); }        // a small servo twitch
});
