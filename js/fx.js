// How a choice is confirmed on every screen. The chosen entry blinks twice in inverse video while a data line
// locks on to it, then the old screen fades out under blocks of 0 and 1 and the new one fades in through them.
// pick() is for a choice that leads to another screen; flash() is the same two blinks for a choice that stays where it is.
import { sound } from './sound.js';

const CELL = 16;                    // size of one dissolve block, CSS pixels
const BLINK = 400;                  // the two blinks, ms
const LINE = 200;                   // the data line reaches both edges in this time
const COVER = [240, 470];           // the blocks fade in over the old screen, the chosen entry last
const OPEN = [500, 980];            // and fade out over the new one
const SOFT_IN = 0.3, SOFT_OUT = 0.55; // the share of each phase one block takes to fade (0 would be hard on and off)
const FREE = 0.4;                   // the new screen takes input again this far into the opening, while the last blocks are still fading
const BG = '#030a04', DIM = '#1c4a1d', LIT = '#7dff54', HOT = '#c6ffa0';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const smooth = x => x * x * (3 - 2 * x);

const canvas = document.createElement('canvas');
canvas.className = 'fx'; canvas.hidden = true; canvas.setAttribute('aria-hidden', 'true');
document.body.append(canvas);
const c = canvas.getContext('2d');

export const fx = { busy: false, pick, flash };
let current = null; // the transition being drawn; a new choice takes the canvas over from one that is still fading out

// two blinks on a button that stays on screen (a setting, a list entry)
function flash(el) {
  if (!el || reduceMotion) return;
  el.classList.remove('picked'); void el.offsetWidth; el.classList.add('picked'); // start the animation again if it was running
  clearTimeout(el._pickTimer); el._pickTimer = setTimeout(() => el.classList.remove('picked'), BLINK + 30);
}

// two blinks on the chosen entry, then `then()` runs behind the dissolve.
// area: the element the dissolve covers (the whole window when left out). back: the falling tone for going back.
function pick(el, then, { area = null, back = false } = {}) {
  if (fx.busy) return false;
  sound.confirm(back);
  if (reduceMotion) { then(); return true; }
  fx.busy = true; document.documentElement.classList.add('picking');
  if (el) el.classList.add('picked');

  const box = area ? area.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
  const w = Math.max(1, Math.round(box.width)), h = Math.max(1, Math.round(box.height));
  canvas.width = w; canvas.height = h;
  Object.assign(canvas.style, { left: Math.round(box.left) + 'px', top: Math.round(box.top) + 'px', width: w + 'px', height: h + 'px', borderRadius: area ? getComputedStyle(area).borderRadius : '0' });
  canvas.hidden = false;

  // where the chosen entry sits inside the covered area
  const r = el ? el.getBoundingClientRect() : null, seen = r && r.width > 0 && r.bottom > box.top && r.top < box.top + h;
  const ex0 = seen ? Math.round(r.left - box.left) : w / 2, ex1 = seen ? Math.round(r.right - box.left) : w / 2;
  const ey0 = seen ? Math.round(r.top - box.top) : h / 2, ey1 = seen ? Math.round(r.bottom - box.top) : h / 2;
  const lineY = Math.round((ey0 + ey1) / 2), cols = Math.ceil(w / CELL), rows = Math.ceil(h / CELL), row0 = lineY / CELL, far = Math.max(row0, rows - row0) || 1;

  // every block gets its moment to close (from the far edges in towards the data line, so the chosen entry is the last thing left)
  // and to open (all over at once, a little earlier towards the top)
  const n = cols * rows, close = new Float32Array(n), open = new Float32Array(n), bit = new Uint8Array(n);
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
    const own = seen && (x + 1) * CELL > ex0 - 12 && x * CELL < ex1 + 12 && (y + 1) * CELL > ey0 - 12 && y * CELL < ey1 + 12; // a block over the entry itself
    close[i] = own ? 0.93 + 0.07 * Math.random() : 0.55 * (1 - Math.abs(y + 0.5 - row0) / far) + 0.36 * Math.random();
    open[i] = 0.3 * y / rows + 0.7 * Math.random();
    bit[i] = (Math.random() < 0.5 ? 1 : 0) + (Math.random() < 0.1 ? 2 : 0) + (Math.random() < 0.4 ? 4 : 0); // 1: which digit, 2: a faint digit stays in the closed block, 4: the block glints as it fades
  }

  const t0 = performance.now(), me = current = {}; let switched = false, freed = false, done = false;
  const change = () => { if (switched) return; switched = true; if (el) el.classList.remove('picked'); try { then(); } catch (e) { console.error(e); } };
  const release = () => { if (freed) return; freed = true; change(); fx.busy = false; document.documentElement.classList.remove('picking'); };
  const finish = () => { if (done) return; done = true; release(); if (current === me) canvas.hidden = true; };
  setTimeout(change, COVER[1] + 400); setTimeout(finish, OPEN[1] + 800); // the choice still goes through if the tab stops drawing

  const digit = (i, x, y, colour) => { c.fillStyle = colour; c.fillText(bit[i] & 1 ? '1' : '0', x * CELL + CELL / 2, y * CELL + CELL / 2 + 1); };
  function frame(now) {
    if (done || current !== me) { finish(); return; }
    const t = now - t0, pc = Math.min(1, Math.max(0, (t - COVER[0]) / (COVER[1] - COVER[0]))), po = Math.min(1, Math.max(0, (t - OPEN[0]) / (OPEN[1] - OPEN[0])));
    if (pc >= 1 && !switched) change();
    if (po >= FREE) release();
    if (po >= 1) { finish(); return; }
    const pin = pc * (1 + SOFT_IN), pout = (1 - (1 - po) * (1 - po)) * (1 + SOFT_OUT); // the opening starts briskly and settles slowly
    c.clearRect(0, 0, w, h); c.font = "700 12px 'Galmuri11', monospace"; c.textAlign = 'center'; c.textBaseline = 'middle';

    if (!switched) { // lock-on: a line runs out from both sides of the entry, and corner marks close in on it
      const reach = Math.floor(Math.min(1, t / LINE) * Math.max(ex0, w - ex1) / CELL) * CELL;
      const xl = Math.max(0, ex0 - 8 - reach), xr = Math.min(w, ex1 + 8 + reach);
      c.fillStyle = 'rgba(125,255,84,.28)'; c.fillRect(xl, lineY - 2, ex0 - 8 - xl, 4); c.fillRect(ex1 + 8, lineY - 2, xr - ex1 - 8, 4);
      c.fillStyle = LIT; c.fillRect(xl, lineY - 1, ex0 - 8 - xl, 2); c.fillRect(ex1 + 8, lineY - 1, xr - ex1 - 8, 2);
      c.fillStyle = HOT; if (xl > 0) c.fillRect(xl, lineY - 3, 6, 6); if (xr < w) c.fillRect(xr - 6, lineY - 3, 6, 6);
      if (seen) {
        const g = 4 + Math.round(Math.max(0, 1 - t / 140) * 3) * 4, L = 10, a = ex0 - g, b = ex1 + g, u = ey0 - g, d = ey1 + g;
        c.fillStyle = HOT;
        for (const [x, y, sx, sy] of [[a, u, 1, 1], [b, u, -1, 1], [a, d, 1, -1], [b, d, -1, -1]]) { c.fillRect(sx > 0 ? x : x - L, sy > 0 ? y : y - 2, L, 2); c.fillRect(sx > 0 ? x : x - 2, sy > 0 ? y : y - L, 2, L); }
      }
    }
    for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
      const a = switched ? (open[i] + SOFT_OUT - pout) / SOFT_OUT : (pin - close[i]) / SOFT_IN; // 0: clear, 1: closed; in between the block is fading
      if (a <= 0) continue;
      const solid = a >= 1 ? 1 : smooth(a);
      c.globalAlpha = solid; c.fillStyle = BG; c.fillRect(x * CELL, y * CELL, CELL, CELL);
      if (bit[i] & 2) digit(i, x, y, DIM);
      else if (a < 1 && bit[i] & 4) { c.globalAlpha = 0.45 * Math.sin(Math.PI * a); digit(i, x, y, LIT); } // a soft glint of a digit halfway through the fade
    }
    c.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return true;
}
