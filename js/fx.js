// How a choice is confirmed on every screen. The chosen entry blinks twice in inverse video while a data line
// locks on to it, then the screen is cleared and redrawn through a dissolve of 0 and 1 blocks.
// pick() is for a choice that leads to another screen; flash() is the same two blinks for a choice that stays where it is.
import { sound } from './sound.js';

const CELL = 16;                    // size of one dissolve block, CSS pixels
const BLINK = 400;                  // the two blinks, ms
const LINE = 200;                   // the data line reaches both edges in this time
const COVER = [240, 450];           // the blocks close over the old screen, the chosen entry last
const OPEN = [490, 750];            // and open on the new one
const BG = '#030a04', DIM = '#1c4a1d', LIT = '#7dff54', HOT = '#c6ffa0';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.createElement('canvas');
canvas.className = 'fx'; canvas.hidden = true; canvas.setAttribute('aria-hidden', 'true');
document.body.append(canvas);
const c = canvas.getContext('2d');

export const fx = { busy: false, pick, flash };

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
  // and to open (top to bottom, like a screen being redrawn)
  const n = cols * rows, close = new Float32Array(n), open = new Float32Array(n), bit = new Uint8Array(n);
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
    const own = seen && (x + 1) * CELL > ex0 - 12 && x * CELL < ex1 + 12 && (y + 1) * CELL > ey0 - 12 && y * CELL < ey1 + 12; // a block over the entry itself
    close[i] = own ? 0.93 + 0.07 * Math.random() : 0.55 * (1 - Math.abs(y + 0.5 - row0) / far) + 0.36 * Math.random();
    open[i] = 0.55 * y / rows + 0.45 * Math.random();
    bit[i] = Math.random() < 0.5 ? 0 : 1; if (Math.random() < 0.1) bit[i] += 2; // 2: a faint digit stays visible in the closed block
  }

  const t0 = performance.now(); let switched = false, done = false;
  const change = () => { if (switched) return; switched = true; if (el) el.classList.remove('picked'); try { then(); } catch (e) { console.error(e); } };
  const finish = () => { if (done) return; done = true; change(); canvas.hidden = true; fx.busy = false; document.documentElement.classList.remove('picking'); };
  setTimeout(change, COVER[1] + 400); setTimeout(finish, OPEN[1] + 800); // the choice still goes through if the tab stops drawing

  const digit = (i, x, y, colour) => { c.fillStyle = colour; c.fillText(bit[i] & 1 ? '1' : '0', x * CELL + CELL / 2, y * CELL + CELL / 2 + 1); };
  function frame(now) {
    if (done) return;
    const t = now - t0, pc = Math.min(1, Math.max(0, (t - COVER[0]) / (COVER[1] - COVER[0]))), po = (t - OPEN[0]) / (OPEN[1] - OPEN[0]);
    if (pc >= 1 && !switched) change();
    if (po >= 1) { finish(); return; }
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
      const edge = switched ? open[i] - po : pc - close[i]; // how long this block has been closed, or has left before it opens
      if (switched ? edge <= 0 : edge < 0 || pc <= 0) continue;
      c.fillStyle = BG; c.fillRect(x * CELL, y * CELL, CELL, CELL);
      if (edge < 0.05) digit(i, x, y, HOT); else if (edge < 0.16) digit(i, x, y, LIT); else if (bit[i] > 1) digit(i, x, y, DIM);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return true;
}
