// The grain field: every message on the board is one grain on a canvas laid over the lanes.
// The lanes still own the layout. Each grain has a slot in the page and is pulled to it by a spring,
// so any change to the plan (a new grouping, an effort step, a capacity change) shows as grains moving.

const TAU = Math.PI * 2;
const MAX_PIXELS = 4.5e6;
const LENS = 64;

// Stable pseudo-random number in 0..1 from an integer.
function hash(n) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function createField({ stage, box, canvas, still, onRead, onDrop }) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grains = new Map();
  let list = [];
  let palettes = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  let frame = 0;
  let last = 0;
  let clock = 0;
  let cards = 1;
  let hot = null;
  let held = null;
  let press = null;
  let dropCard = null;
  let claimedEvent = null;
  const pointer = { x: 0, y: 0, inside: false, touch: false };
  const stats = { frames: 0, work: 0, worst: 0 };

  function resize() {
    const rect = stage.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    const scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / Math.max(1, w * h)));
    if (w === width && h === height && scale === dpr) return;
    width = w;
    height = h;
    dpr = scale;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
  }

  function readPalettes(lanes) {
    palettes = lanes.map((lane) => {
      const css = getComputedStyle(lane);
      const pick = (name) => css.getPropertyValue(name).trim() || '#888';
      return { low: pick('--low'), mid: pick('--mid'), high: pick('--high'), none: pick('--none'), ink: css.color };
    });
  }

  // Read every slot from the page. Grains keep their place and fly to the new slot, unless snap is set.
  function sync({ snap = false } = {}) {
    resize();
    const origin = stage.getBoundingClientRect();
    const lanes = [...box.querySelectorAll('.horizon')];
    readPalettes(lanes);
    const seen = new Set();
    const jump = snap || still.matches;
    let order = 0;
    lanes.forEach((lane, laneIndex) => {
      for (const card of lane.querySelectorAll('.card')) {
        let nth = 0;
        for (const slot of card.querySelectorAll('.mark[data-item]')) {
          const rect = slot.getBoundingClientRect();
          const id = slot.dataset.item;
          const hx = rect.left - origin.left + rect.width / 2;
          const hy = rect.top - origin.top + rect.height / 2;
          let grain = grains.get(id);
          if (!grain) {
            grain = {
              id, x: hx, y: hy, vx: 0, vy: 0, rot: 0, spin: 0, grow: jump ? 1 : 0, born: clock,
              flash: 0, free: false, release: 0, pull: 95 + 80 * hash(grains.size * 7 + 3),
            };
            grains.set(id, grain);
          } else if (still.matches) {
            grain.x = hx; grain.y = hy; grain.vx = 0; grain.vy = 0; grain.rot = 0; grain.free = false; grain.grow = 1;
          } else if (snap) {
            // The page reflowed under a grain: carry it along so a resize is not a flight.
            grain.x += hx - grain.hx;
            grain.y += hy - grain.hy;
          }
          Object.assign(grain, {
            hx, hy, size: rect.width, tone: slot.dataset.tone, lane: laneIndex, theme: card.dataset.theme, order, nth,
          });
          seen.add(id);
          nth += 1;
        }
        order += 1;
      }
    });
    cards = Math.max(1, order);
    for (const id of [...grains.keys()]) if (!seen.has(id)) grains.delete(id);
    list = [...grains.values()];
    if (hot && !grains.has(hot.id)) hot = null;
    wake();
  }

  // Scatter every grain across the visible board, in file order, then let them go lane by lane.
  // Returns when each card's grains start to arrive, in milliseconds.
  function pile(orderOf, total) {
    if (still.matches || !list.length) return null;
    const rect = stage.getBoundingClientRect();
    const top = Math.max(0, -rect.top) + 12;
    const bottom = Math.max(top + 160, Math.min(height, window.innerHeight - rect.top) - 12);
    const pad = 14;
    const span = Math.max(1, total);
    for (const grain of list) {
      const i = orderOf(grain.id) ?? grain.order * 31 + grain.nth;
      grain.x = pad + hash(i * 2 + 1) * (width - 2 * pad);
      grain.y = top + hash(i * 2 + 2) * (bottom - top);
      grain.vx = 0;
      grain.vy = 0;
      grain.rot = (hash(i * 5 + 9) - 0.5) * 3;
      grain.spin = (hash(i * 3 + 4) - 0.5) * 2.4;
      grain.free = true;
      grain.grow = 0;
      grain.born = clock + (0.45 * i) / span;
      grain.release = clock + 1.15 + (1.25 * grain.order) / cards + 0.011 * grain.nth;
    }
    wake();
    return (order) => 1150 + (1250 * order) / cards;
  }

  // The model has read the file up to this row: those grains blink once.
  function scan(from, to, orderOf) {
    if (still.matches) return;
    for (const grain of list) {
      const i = orderOf(grain.id);
      if (i >= from && i < to) grain.flash = 1 + 0.5 * ((i - from) / Math.max(1, to - from));
    }
    wake();
  }

  function step(dt) {
    let moving = false;
    for (const grain of list) {
      if (grain.grow < 1 && clock >= grain.born) {
        grain.grow = Math.min(1, grain.grow + dt * 5);
        moving = true;
      } else if (grain.grow < 1) moving = true;
      if (grain.flash > 0) {
        grain.flash = Math.max(0, grain.flash - dt * 2.6);
        moving = true;
      }
      if (grain === held) {
        grain.x += (pointer.x - grain.x) * Math.min(1, dt * 28);
        grain.y += (pointer.y - grain.y) * Math.min(1, dt * 28);
        grain.vx = 0;
        grain.vy = 0;
        moving = true;
        continue;
      }
      if (grain.free) {
        if (clock >= grain.release) grain.free = false;
        // A slow drift, so the pile reads as noise and not as a pattern.
        const a = Math.sin(grain.x * 0.011 + clock * 0.9) + Math.cos(grain.y * 0.013 - clock * 0.7) + grain.pull;
        grain.vx += (Math.cos(a * 2) * 46 - grain.vx) * Math.min(1, dt * 3);
        grain.vy += (Math.sin(a * 2) * 46 - grain.vy) * Math.min(1, dt * 3);
        grain.x += grain.vx * dt;
        grain.y += grain.vy * dt;
        grain.rot += grain.spin * dt;
        moving = true;
        continue;
      }
      const dx = grain.hx - grain.x;
      const dy = grain.hy - grain.y;
      if (dx === 0 && dy === 0 && grain.vx === 0 && grain.vy === 0 && grain.rot === 0) continue;
      const drag = 2 * Math.sqrt(grain.pull) * 0.8;
      grain.vx += (grain.pull * dx - drag * grain.vx) * dt;
      grain.vy += (grain.pull * dy - drag * grain.vy) * dt;
      grain.x += grain.vx * dt;
      grain.y += grain.vy * dt;
      grain.rot *= Math.exp(-7 * dt);
      if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3 && Math.abs(grain.vx) < 4 && Math.abs(grain.vy) < 4) {
        grain.x = grain.hx; grain.y = grain.hy; grain.vx = 0; grain.vy = 0; grain.rot = 0;
      } else moving = true;
    }
    return moving;
  }

  function shape(grain, x, y, size, colors) {
    const color = colors[grain.tone] || colors.none;
    const half = size / 2;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (grain.tone === 'high') {
      ctx.lineWidth = Math.min(half, Math.max(1.5, size * 0.2));
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.01, half - ctx.lineWidth / 2), 0, TAU);
      ctx.stroke();
      return;
    }
    if (grain.tone === 'none') {
      ctx.beginPath();
      ctx.arc(x, y, size * 0.27, 0, TAU);
      ctx.fill();
      return;
    }
    const turned = grain.rot !== 0;
    if (turned) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(grain.rot);
      ctx.translate(-x, -y);
    }
    if (grain.tone === 'low') {
      ctx.beginPath();
      ctx.roundRect(x - half, y - half, size, size, size * 0.2);
      ctx.fill();
    } else {
      ctx.lineWidth = 1;
      ctx.strokeRect(x - half + 0.5, y - half + 0.5, size - 1, size - 1);
      ctx.fillRect(x - half, y, size, half);
    }
    if (turned) ctx.restore();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const lens = pointer.inside && !pointer.touch && !held && !still.matches;
    for (const grain of list) {
      if (grain.grow <= 0 || grain === held) continue;
      const colors = palettes[grain.lane] || palettes[0];
      if (!colors) continue;
      let x = grain.x;
      let y = grain.y;
      let size = grain.size * grain.grow;
      if (size < 0.5) continue;
      if (lens) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < LENS * LENS) {
          const d = Math.sqrt(d2);
          const near = (1 - d / LENS) ** 2;
          size *= 1 + 0.75 * near;
          if (d > 0.01) {
            x += (dx / d) * 9 * near * (d / LENS) * 4;
            y += (dy / d) * 9 * near * (d / LENS) * 4;
          }
        }
      }
      const speed = Math.hypot(grain.vx, grain.vy);
      if (!grain.free && speed > 160) {
        ctx.globalAlpha = Math.min(0.45, speed / 1600);
        ctx.strokeStyle = colors[grain.tone] || colors.none;
        ctx.lineWidth = Math.max(1, size * 0.45);
        ctx.lineCap = 'round';
        ctx.beginPath();
        const tail = Math.min(0.03, 26 / speed);
        ctx.moveTo(x - grain.vx * tail, y - grain.vy * tail);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (grain.flash > 0) {
        const f = Math.min(1, grain.flash);
        ctx.globalAlpha = f * 0.8;
        ctx.strokeStyle = colors.ink;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, size * (0.7 + 1.5 * (1 - f)), 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
        size *= 1 + 0.5 * f;
      }
      shape(grain, x, y, size, colors);
    }
    const marked = held || hot;
    if (marked && grains.has(marked.id)) {
      const colors = palettes[marked.lane] || palettes[0];
      const size = marked.size * (held ? 2 : 1.75);
      if (held) shape(marked, marked.x, marked.y, size, colors);
      ctx.strokeStyle = held ? getComputedStyle(stage).color : colors.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(marked.x - size / 2 - 4, marked.y - size / 2 - 4, size + 8, size + 8, 4);
      ctx.stroke();
    }
  }

  function tick(now) {
    frame = 0;
    const started = performance.now();
    const dt = Math.min(0.034, last ? (now - last) / 1000 : 0.016);
    last = now;
    clock += dt;
    const moving = step(dt);
    draw();
    const cost = performance.now() - started;
    stats.frames += 1;
    stats.work += cost;
    stats.worst = Math.max(stats.worst, cost);
    if (moving) frame = requestAnimationFrame(tick);
    else last = 0;
  }

  function wake() {
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function place(event) {
    const rect = stage.getBoundingClientRect();
    pointer.x = event.clientX - rect.left;
    pointer.y = event.clientY - rect.top;
    pointer.touch = event.pointerType === 'touch';
  }

  function nearest() {
    let best = null;
    let bestD = Infinity;
    for (const grain of list) {
      if (grain.free || grain.grow < 1) continue;
      const d = Math.hypot(grain.x - pointer.x, grain.y - pointer.y);
      const reach = Math.max(grain.size / 2 + (pointer.touch ? 9 : 5), pointer.touch ? 15 : 9);
      if (d < reach && d < bestD) [best, bestD] = [grain, d];
    }
    return best;
  }

  function point(pinned) {
    const next = nearest();
    if (next === hot && !pinned) return;
    hot = next;
    stage.classList.toggle('hot', Boolean(hot));
    if (hot) onRead(hot.id, { x: hot.hx, y: hot.hy, size: hot.size });
  }

  function setDrop(card) {
    if (card === dropCard) return;
    dropCard?.classList.remove('drop');
    dropCard = card;
    dropCard?.classList.add('drop');
  }

  function release(apply) {
    const grain = held;
    const target = dropCard;
    held = null;
    press = null;
    setDrop(null);
    stage.classList.remove('dragging');
    wake();
    if (grain && target && apply) onDrop(grain.id, grain.theme, target.dataset.theme);
  }

  stage.addEventListener('pointermove', (event) => {
    place(event);
    pointer.inside = true;
    if (press && !held && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5 && grains.has(press.grain.id)) {
      held = press.grain;
      stage.classList.add('dragging');
      try { stage.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
    }
    if (held) {
      const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('.card');
      setDrop(under && under.dataset.theme !== held.theme ? under : null);
    } else point(false);
    wake();
  });
  stage.addEventListener('pointerleave', () => {
    pointer.inside = false;
    if (!held) {
      hot = null;
      stage.classList.remove('hot');
    }
    wake();
  });
  stage.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button, input, select, a, #reader')) return;
    place(event);
    pointer.inside = true;
    point(true);
    if (!hot) return;
    claimedEvent = event;
    if (event.pointerType !== 'touch' && event.button === 0) {
      press = { grain: hot, x: event.clientX, y: event.clientY };
      event.preventDefault();
    }
    wake();
  });
  stage.addEventListener('pointerup', () => release(true));
  stage.addEventListener('pointercancel', () => release(false));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && held) release(false); });
  new ResizeObserver(() => { if (list.length) sync({ snap: true }); }).observe(stage);

  return {
    sync, pile, scan, stats,
    claimed: (event) => claimedEvent === event,
    clearHot() { hot = null; stage.classList.remove('hot'); wake(); },
    busy: () => Boolean(frame),
    count: () => list.length,
  };
}
