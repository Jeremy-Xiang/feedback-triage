import { parseCSV, analyze, THEME_OPTIONS } from '../engine/index.js';
import {
  HORIZONS, ruleText, buildRoadmap, fmt, toCSV, toMarkdown, isPlannable, toneOf, leadQuote, stepEffort,
} from './plan.js';
import { createField } from './field.js';

const SAMPLE_URL = new URL('../data/sample.csv', import.meta.url);
const SOURCES_URL = new URL('../data/SOURCES.md', import.meta.url);
const PAGE_SIZE = 25;
const MAX_MARKS = 60;
const EASE = 'cubic-bezier(.2,.7,.2,1)';
const ACCURACY = { meaning: '57%', keywords: '33%' };
const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');

const $ = (sel) => document.querySelector(sel);

const state = {
  rows: [], byId: new Map(), effort: {}, result: null, plan: null,
  capacity: 4, sourceName: '', isSample: false, syntheticNote: '',
  open: new Set(), shown: new Map(), load: 0, meaning: {}, overrides: Object.create(null), rendering: false,
};

// One grain per message, drawn on a canvas over the lanes. Dragging a grain onto another theme moves that row.
const field = createField({
  stage: $('#stage'), box: $('#roadmap'), canvas: $('#field'), still: stillness,
  onRead: (id, at) => { const row = state.byId.get(String(id)); if (row) readMark(row, at); },
  onDrop: (id, from, to) => { resetReader(); moveRow(id, from, to, null); },
});
if (field) $('#stage').classList.add('live');
window.triageField = field;

// Meaning-based grouping runs in a worker. Keyword results show first, so the page is never empty.
let worker;
const jobs = new Map();
let jobId = 0;

function embedRows(rows, onProgress) {
  if (!worker) {
    worker = new Worker(new URL('./embed-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => jobs.get(data.job)?.(data);
    worker.onerror = () => {
      for (const done of jobs.values()) done({ error: 'the model worker failed to start' });
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const job = ++jobId;
    jobs.set(job, (data) => {
      if (data.total) return onProgress(data.done, data.total);
      jobs.delete(job);
      if (data.error) return reject(new Error(data.error));
      // A newer file replaced this one before it finished.
      return resolve(data.cancelled ? null : data);
    });
    worker.postMessage({ job, rows: rows.map(({ id, text }) => ({ id, text })) });
  });
}

function summary() {
  const n = state.result.themes.filter(isPlannable).length;
  const count = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
  return `${state.sourceName}: ${count(state.rows.length, 'item')}, ${count(n, 'theme')} to plan.`;
}

async function upgrade(rows) {
  const current = () => state.rows === rows;
  const order = fileOrder(rows);
  let read = 0;
  setEngine('loading', 'Keyword grouping shown. Loading the language model (about 37 MB)...');
  try {
    const data = await embedRows(rows, (done, total) => {
      if (!current()) return;
      setEngine('loading', `Reading feedback by meaning: ${done} of ${total}`);
      // Each grain blinks as the model reaches its row.
      field?.scan(read, done + 1, (id) => order.get(String(id)) ?? -1);
      read = done + 1;
    });
    if (!data || !current()) return;
    state.meaning = { vectors: data.vectors, prototypes: data.prototypes };
    rerank();
    $('#status').textContent = `${summary()} Ranks were updated.`;
    setEngine('ready', 'Grouped by meaning, in your browser.');
  } catch (err) {
    if (current()) setEngine('failed', `Grouped by keywords only. The language model did not load (${err.message}).`);
  }
}

function setEngine(kind, message) {
  const box = $('#engine');
  box.dataset.state = kind;
  box.textContent = message;
}

// All text goes through textContent / text nodes. Feedback is untrusted.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null));
  return node;
}

function showError(message) {
  const box = $('#error');
  box.textContent = message;
  box.hidden = !message;
}

function loadText(text, sourceName, isSample) {
  showError('');
  try {
    const parsed = parseCSV(text.replace(/^\uFEFF/, '')).filter((r) => String(r.text ?? '').trim());
    if (!parsed.length) {
      throw new Error('No feedback found. The first row should be: id,text,source,date,rating');
    }
    const rows = parsed;
    const result = analyze(rows, { effort: {} });
    Object.assign(state, {
      rows, result, sourceName, isSample, effort: {}, meaning: {}, overrides: Object.create(null),
      byId: new Map(rows.map((r) => [r.id, r])), open: new Set(), shown: new Map(),
    });
    // Nothing from the earlier file may be carried into the new table.
    state.rendering = true;
    $('#themes tbody').replaceChildren();
    state.rendering = false;
    $('#roadmap').replaceChildren();
    resetReader();
    render();
    sortPile();
    $('#status').textContent = summary();
    upgrade(rows);
  } catch (err) {
    showError(`Could not analyze ${sourceName}. ${err.message}`);
    // Keep any earlier results on screen.
    $('#status').textContent = state.result ? `Still showing ${state.sourceName}.` : '';
  }
  renderNotice();
}

const themeOf = (itemId) => state.result.themes.find((t) => t.itemIds.map(String).includes(String(itemId)));

// Re-analyze with the user's effort values and moves. Says so if an effort value lost its theme.
function rerank() {
  const before = state.result.themes;
  const active = document.activeElement;
  const typing = active?.matches('#themes input.effort') && active.value !== active.dataset.committed
    ? active.dataset.theme : null;
  state.result = analyze(state.rows, { effort: state.effort, overrides: state.overrides, ...state.meaning });
  const kept = new Set(state.result.themes.map((t) => t.id));
  const lost = before.filter((t) => !kept.has(t.id) && (Object.hasOwn(state.effort, t.id) || t.id === typing));
  render();
  if (lost.length) {
    showError(`Your effort value no longer applies to ${lost.map((t) => t.label).join(', ')}: ` +
      'that theme has no rows now.');
  }
}

function renderNotice() {
  const box = $('#synthetic');
  const show = state.isSample && state.syntheticNote;
  box.textContent = show ? state.syntheticNote : '';
  box.hidden = !show;
}

function effortInput(theme) {
  const input = el('input', {
    type: 'number', min: '0.1', step: '0.5', inputmode: 'decimal', class: 'effort',
    'aria-label': `Effort in person-weeks for ${theme.label}`, 'data-theme': theme.id,
  });
  input.value = fmt(theme.effort);
  input.dataset.committed = input.value;
  input.addEventListener('change', () => {
    if (state.rendering) return;
    const value = Number(input.value);
    if (!(value >= 0.1) || !Number.isFinite(value)) {
      input.value = input.dataset.committed;
      showError('Effort must be a number, 0.1 or more.');
      return;
    }
    showError('');
    input.dataset.committed = input.value;
    state.effort[theme.id] = value;
    // Wait for focus to settle so a Tab or click is not lost by the re-render.
    const { rows } = state;
    setTimeout(() => { if (state.rows === rows) rerank(); });
  });
  return input;
}

// Arrow keys change a closed select one step at a time, so a keyboard choice
// is only applied on Enter or when focus leaves.
function moveSelect(itemId, theme) {
  const select = el('select', { class: 'move', 'data-theme': theme.id, 'data-item': itemId, 'aria-label': `Move to, item ${itemId}` });
  const listed = THEME_OPTIONS.some((o) => o.id === theme.id);
  if (!listed) select.append(el('option', { value: '', text: 'Choose a theme' }));
  select.append(...THEME_OPTIONS.map((o) => el('option', { value: o.id, text: o.label })));
  const current = listed ? theme.id : '';
  select.value = current;

  let browsing = false;
  const commit = () => {
    browsing = false;
    delete select.dataset.pending;
    const target = select.value;
    if (state.rendering || !target || target === current) return;
    const { rows } = state;
    setTimeout(() => { if (state.rows === rows) moveRow(itemId, theme.id, target, select); });
  };
  select.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
    else if (event.key === 'Escape') {
      select.value = current;
      browsing = false;
      delete select.dataset.pending;
    } else if (event.key === ' ' || event.altKey) browsing = false;
    else if (event.key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(event.key) || event.key.length === 1) {
      browsing = true;
    }
  });
  select.addEventListener('pointerdown', () => { browsing = false; });
  select.addEventListener('change', () => {
    if (browsing) select.dataset.pending = 'true';
    else commit();
  });
  select.addEventListener('blur', () => { if (select.dataset.pending) commit(); });
  return select;
}

function moveRow(itemId, fromId, toId, select) {
  const hadFocus = document.activeElement === select;
  const ids = (state.result.themes.find((t) => t.id === fromId)?.itemIds || []).map(String);
  const at = ids.indexOf(String(itemId));
  state.overrides[itemId] = toId;
  showError('');
  rerank();
  const label = THEME_OPTIONS.find((o) => o.id === toId)?.label ?? toId;
  $('#status').textContent = `Moved row ${itemId} to ${label}. ${summary()}`;
  if (!hadFocus) return;
  // Next row in the same theme, else the one before, else the theme it went to.
  const selects = [...document.querySelectorAll('#themes select.move')].filter((n) => n.dataset.theme === fromId);
  const near = [...ids.slice(at + 1), ...ids.slice(0, at).reverse()]
    .map((id) => selects.find((n) => n.dataset.item === id))
    .find(Boolean);
  (near || findControl('theme', themeOf(itemId)?.id))?.focus();
}

function findControl(cls, themeId) {
  return [...document.querySelectorAll('#themes [data-theme]')]
    .find((n) => n.dataset.theme === themeId && n.classList.contains(cls));
}

function itemList(theme) {
  const limit = state.shown.get(theme.id) || PAGE_SIZE;
  const ids = theme.itemIds || [];
  const list = el('ul', { class: 'items' });
  for (const id of ids.slice(0, limit)) {
    const row = state.byId.get(String(id));
    if (!row) continue;
    const meta = [
      row.id, row.source, row.date,
      row.rating === null || row.rating === undefined || row.rating === '' ? 'no rating' : `${row.rating}/5`,
    ].filter(Boolean).join(' · ');
    list.append(el('li', {},
      el('p', { text: row.text }),
      el('div', { class: 'foot' },
        el('span', { class: 'meta', text: meta }),
        el('label', { class: 'meta move-label' }, 'Move to ', moveSelect(row.id, theme)),
      ),
    ));
  }
  const wrap = el('div', {}, list);
  if (ids.length > limit) {
    const more = el('button', { type: 'button', class: 'quiet more', 'data-theme': theme.id, text: `Show more (${ids.length - limit} left)` });
    more.addEventListener('click', () => {
      state.shown.set(theme.id, limit + PAGE_SIZE);
      renderTable();
      const first = String(ids[limit]);
      [...document.querySelectorAll('#themes select.move')].find((n) => n.dataset.item === first)?.focus();
    });
    wrap.append(more);
  }
  return wrap;
}

// Rebuilds the table around whatever the user is doing. The row holding a focused
// effort box stays in the page, so half-typed text and the caret are untouched.
function renderTable() {
  const top = Math.max(...state.result.themes.filter(isPlannable).map((t) => t.rice), 0) || 1;
  const riceCell = (theme, other) => {
    if (other) return el('div', {}, el('span', { text: 'Not planned' }));
    const bar = el('span', { class: 'bar', 'aria-hidden': 'true' });
    bar.style.width = `${(100 * theme.rice) / top}%`;
    return el('div', {}, el('span', { text: theme.rice.toFixed(2) }), bar);
  };
  const body = $('#themes tbody');
  const active = body.contains(document.activeElement) ? document.activeElement : null;
  const focus = active && {
    cls: ['effort', 'move', 'more', 'theme'].find((c) => active.classList.contains(c)),
    theme: active.dataset.theme,
    item: active.dataset.item,
    pending: active.dataset.pending ? active.value : null,
  };
  let kept = null;
  const before = [];
  const after = [];
  state.result.themes.forEach((theme, i) => {
    const other = !isPlannable(theme);
    const open = state.open.has(theme.id);
    const keep = !other && focus?.cls === 'effort' && focus.theme === theme.id;
    const toggle = el('button', {
      type: 'button', class: 'theme', 'aria-expanded': String(open), 'data-theme': theme.id, text: theme.label,
    });
    toggle.addEventListener('click', () => {
      if (open) state.open.delete(theme.id); else state.open.add(theme.id);
      renderTable();
      findControl('theme', theme.id)?.focus();
    });
    const keywords = (theme.keywords || []).join(', ');
    const quote = leadQuote(theme.itemIds, state.byId);
    const cell = (label, content, cls = '') => el('td', { 'data-label': label, class: cls }, content);
    const cells = [
      cell('Rank', other ? '' : String(i + 1), 'rank'),
      cell('Theme', el('div', {}, toggle, quote ? el('span', { class: 'quote', text: `"${quote}"` }) : null), 'name'),
      cell('Reach', fmt(theme.reach), 'num'),
      cell('Impact', theme.impact.toFixed(2), 'num'),
      cell('Confidence', theme.confidence.toFixed(2), 'num'),
      cell('Effort', other ? '\u2013' : keep ? null : effortInput(theme), 'num'),
      cell('RICE', riceCell(theme, other), 'num rice'),
    ];
    let row;
    if (keep) {
      kept = active.closest('tr');
      cells.forEach((td, n) => { if (n !== 5) kept.children[n].replaceWith(td); });
    } else {
      row = el('tr', { class: other ? 'theme-row other' : 'theme-row' }, ...cells);
      (kept ? after : before).push(row);
    }
    if (open) {
      const words = keywords ? el('p', { class: 'meta keywords', text: `Keywords: ${keywords}` }) : null;
      (kept ? after : before).push(el('tr', { class: 'detail' }, el('td', { colspan: '7' }, words, itemList(theme))));
    }
  });

  state.rendering = true;
  for (const node of [...body.children]) if (node !== kept) node.remove();
  if (kept) {
    kept.before(...before);
    kept.after(...after);
  } else body.append(...before);
  state.rendering = false;

  if (!focus || kept) return;
  let next;
  if (focus.cls === 'move') {
    next = [...body.querySelectorAll('select.move')].find((n) => n.dataset.item === focus.item);
    if (next && focus.pending !== null) {
      next.value = focus.pending;
      next.dataset.pending = 'true';
    }
    next ||= findControl('theme', themeOf(focus.item)?.id);
  } else {
    next = findControl(focus.cls, focus.theme) || findControl('theme', focus.theme);
  }
  (next || $('#themes-h')).focus({ preventScroll: true });
}

const count = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;

const fileOrder = (rows) => new Map(rows.map((row, i) => [String(row.id), i]));
const floats = window.matchMedia('(hover: hover) and (min-width: 921px)');

function resetReader() {
  $('#reader').hidden = true;
  $('#reader').replaceChildren();
  field?.clearHot();
}

// The message appears beside its grain. On a phone it sits at the bottom of the screen instead.
function readMark(row, at) {
  const reader = $('#reader');
  const meta = [row.id, row.source, row.date, toneOf(row.rating) === 'none' ? 'no rating' : `${row.rating}/5`];
  reader.replaceChildren(
    el('span', { class: 'reader-text', text: row.text }),
    el('span', { class: 'reader-meta', text: meta.filter(Boolean).join(' · ') }),
  );
  reader.hidden = false;
  const float = Boolean(at) && floats.matches;
  reader.classList.toggle('floating', float);
  if (!float) {
    reader.style.left = '';
    reader.style.top = '';
    return;
  }
  const stage = $('#stage');
  const gap = at.size + 10;
  const left = Math.max(0, Math.min(stage.clientWidth - reader.offsetWidth, at.x - reader.offsetWidth / 2));
  const above = at.y - gap - reader.offsetHeight;
  const roomAbove = stage.getBoundingClientRect().top + above > 8;
  reader.style.left = `${left}px`;
  reader.style.top = `${roomAbove ? above : at.y + gap}px`;
}

function markList(theme) {
  const ids = theme.itemIds || [];
  const box = el('div', { class: 'marks', 'aria-hidden': 'true' });
  for (const id of ids.slice(0, MAX_MARKS)) {
    const row = state.byId.get(String(id));
    if (!row) continue;
    const mark = el('span', { class: 'mark', 'data-tone': toneOf(row.rating), 'data-item': row.id });
    // Without a canvas the squares in the page are the marks, and answer the pointer themselves.
    mark.addEventListener('pointerenter', () => { if (!field) readMark(row); });
    mark.addEventListener('click', () => { if (!field) readMark(row); });
    box.append(mark);
  }
  if (ids.length > MAX_MARKS) box.append(el('span', { class: 'marks-more', text: `+${ids.length - MAX_MARKS}` }));
  return box;
}

function openTheme(themeId) {
  state.open.add(themeId);
  renderTable();
  const toggle = findControl('theme', themeId);
  if (!toggle) return;
  toggle.scrollIntoView({ block: 'center', behavior: stillness.matches ? 'auto' : 'smooth' });
  toggle.focus({ preventScroll: true });
}

function stepButton(theme, dir) {
  const button = el('button', {
    type: 'button', class: 'step', 'data-step': String(dir), 'data-theme': theme.id,
    'aria-label': `${dir < 0 ? 'Less' : 'More'} effort for ${theme.label}`, text: dir < 0 ? '\u2212' : '+',
  });
  button.disabled = dir < 0 && theme.effort <= 0.5;
  button.addEventListener('click', () => {
    showError('');
    state.effort[theme.id] = stepEffort(theme.effort, dir);
    rerank();
  });
  return button;
}

function card(theme, rank) {
  const title = el('button', { type: 'button', class: 'card-title theme-link', 'data-theme': theme.id, text: theme.label });
  title.addEventListener('click', () => openTheme(theme.id));
  return el('li', { class: 'card', 'data-theme': theme.id },
    el('div', { class: 'card-head' },
      el('span', { class: 'card-rank', text: String(rank) }),
      title,
      el('span', { class: 'card-rice', title: 'RICE score', text: theme.rice.toFixed(2) }),
    ),
    markList(theme),
    el('div', { class: 'card-foot' },
      el('span', { class: 'card-reach', text: count(theme.reach, 'item') }),
      el('div', { class: 'stepper' },
        stepButton(theme, -1),
        el('span', { class: 'effort-value', text: `${fmt(theme.effort)} pw` }),
        stepButton(theme, 1),
      ),
    ),
    theme.effort > state.capacity
      ? el('p', { class: 'card-warn', text: 'Larger than one horizon. Consider splitting.' }) : null,
  );
}

// Where each card and mark is drawn now, measured from the board so page scroll does not matter.
function positions(box) {
  const origin = box.getBoundingClientRect();
  const read = (selector, key) => new Map([...box.querySelectorAll(selector)].map((node) => {
    const rect = node.getBoundingClientRect();
    return [node.dataset[key], { x: rect.left - origin.left, y: rect.top - origin.top }];
  }));
  return { cards: read('.card', 'theme'), marks: read('.mark', 'item') };
}

function stopMotion() {
  for (const animation of $('#roadmap').getAnimations({ subtree: true })) animation.cancel();
}

// Cards and marks start where they were and glide to where they are now.
function glide(box, from) {
  const to = positions(box);
  const shift = (before, after) => (before && after ? { x: before.x - after.x, y: before.y - after.y } : { x: 0, y: 0 });
  const move = (node, { x, y }) => {
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return;
    node.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 450, easing: EASE });
  };
  for (const node of box.querySelectorAll('.card')) {
    const id = node.dataset.theme;
    const outer = shift(from.cards.get(id), to.cards.get(id));
    move(node, outer);
    // A mark already rides along with its card, so it only needs the rest of the way.
    if (field) continue;
    for (const mark of node.querySelectorAll('.mark')) {
      const own = from.marks.get(mark.dataset.item);
      if (!own) continue;
      const total = shift(own, to.marks.get(mark.dataset.item));
      move(mark, { x: total.x - outer.x, y: total.y - outer.y });
    }
  }
}

// Every grain starts scattered over the board in file order, then flies to its theme. Now goes first.
function sortPile() {
  stopMotion();
  if (!field || !state.result) return;
  const order = fileOrder(state.rows);
  const arrival = field.pile((id) => order.get(String(id)), state.rows.length);
  if (!arrival) return;
  // Each theme's words wait for its grains.
  [...$('#roadmap').querySelectorAll('.card')].forEach((node, i) => {
    node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: arrival(i) - 150, easing: 'ease-out', fill: 'backwards' });
  });
}

function renderRoadmap() {
  state.plan = buildRoadmap(state.result.themes, state.capacity);
  $('#rule').textContent = ruleText(state.capacity);
  const box = $('#roadmap');
  const active = box.contains(document.activeElement) ? document.activeElement : null;
  const focus = active && { theme: active.dataset.theme, step: active.dataset.step };
  // Measured before the old cards go, so a move that is interrupted carries on from where it was.
  const from = !stillness.matches && box.childElementCount ? positions(box) : null;
  stopMotion();
  const ranks = new Map(state.result.themes.map((t, i) => [t.id, i + 1]));
  box.replaceChildren(...HORIZONS.map((horizon) => {
    const themes = state.plan[horizon];
    const used = themes.reduce((sum, t) => sum + t.effort, 0);
    const limited = horizon !== 'Later';
    const load = limited
      ? `${fmt(used)} of ${count(state.capacity, 'person-week')}`
      : count(used, 'person-week');
    // One segment per theme, as wide as its effort. What is left of the horizon stays empty.
    let meter = null;
    if (limited) {
      meter = el('div', { class: 'meter', 'aria-hidden': 'true' });
      for (const theme of themes) {
        const part = el('span', { class: 'part' });
        part.style.flexGrow = String(theme.effort);
        meter.append(part);
      }
      const spare = state.capacity - used;
      if (spare > 1e-9) {
        const part = el('span', { class: 'part spare' });
        part.style.flexGrow = String(spare);
        meter.append(part);
      }
    }
    // The fuller a horizon, the heavier its name is set.
    const name = el('h3', { text: horizon });
    const weight = limited ? Math.round(300 + 600 * Math.min(1, used / state.capacity)) : 300;
    name.style.fontWeight = String(state.weights?.[horizon] ?? weight);
    state.weights = { ...state.weights, [horizon]: weight };
    requestAnimationFrame(() => { name.style.fontWeight = String(weight); });
    return el('div', { class: 'horizon', 'data-horizon': horizon },
      el('header', { class: 'lane-head' }, name, el('p', { class: 'lane-load', text: load })),
      meter,
      themes.length
        ? el('ol', { class: 'cards' }, ...themes.map((t) => card(t, ranks.get(t.id))))
        : el('p', { class: 'lane-empty', text: 'Nothing here.' }),
    );
  }));
  renderVerdict();
  // Slots are measured before the cards start to glide, so the grains aim at where things end up.
  field?.sync();
  if (from) glide(box, from);
  if (!focus) return;
  const mine = [...box.querySelectorAll('button[data-theme]')].filter((n) => n.dataset.theme === focus.theme);
  const next = mine.find((n) => n.dataset.step === focus.step && !n.disabled)
    || mine.find((n) => n.classList.contains('theme-link'));
  if (next) next.focus();
  else {
    $('#road-h').setAttribute('tabindex', '-1');
    $('#road-h').focus({ preventScroll: true });
  }
}

// The result in one sentence. Every number is counted from the loaded file and the plan on screen.
function renderVerdict() {
  const themes = state.result.themes.filter(isPlannable).length;
  const now = state.plan.Now.length;
  const n = (value) => el('b', { text: fmt(value) });
  $('#verdict').replaceChildren(
    n(state.rows.length), ` message${state.rows.length === 1 ? '' : 's'}. `,
    n(themes), ` theme${themes === 1 ? '' : 's'} to plan. `,
    n(now), ` fit${now === 1 ? 's' : ''} in the first ${count(state.capacity, 'person-week')}.`,
  );
}

function renderAccuracy() {
  $('#accuracy').textContent =
    `Grouping is right about ${ACCURACY[method()]} of the time on held-out synthetic items. How it works`;
}

function render() {
  $('#results').hidden = false;
  renderTable();
  renderRoadmap();
  renderAccuracy();
}

// How the table on screen was grouped. Keywords until the model has finished.
const method = () => (state.meaning.vectors ? 'meaning' : 'keywords');

function download(name, type, content) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = el('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Each load gets a number so a slow one cannot overwrite a newer choice.
async function loadSample() {
  const load = ++state.load;
  try {
    const res = await fetch(SAMPLE_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (load === state.load) loadText(text, 'Sample data', true);
  } catch (err) {
    if (load !== state.load) return;
    showError(`Could not load the sample data (${err.message}). Upload or paste a CSV instead.`);
    $('#status').textContent = '';
  }
}

async function loadNotice() {
  try {
    const res = await fetch(SOURCES_URL);
    if (!res.ok) return;
    if (/synthetic/i.test(await res.text())) {
      state.syntheticNote = 'Synthetic data: this sample was made up for the demo and is not from real users.';
      renderNotice();
    }
  } catch { /* no notes file, no notice */ }
}

$('#load-sample').addEventListener('click', loadSample);
$('#file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const load = ++state.load;
  try {
    const text = await file.text();
    if (load === state.load) loadText(text, file.name, false);
  } catch (err) {
    showError(`Could not read ${file.name}. ${err.message}`);
  }
  event.target.value = '';
});
$('#analyze-paste').addEventListener('click', () => {
  state.load += 1;
  loadText($('#paste').value, 'Pasted CSV', false);
});
$('#capacity').addEventListener('change', (event) => {
  const value = Number(event.target.value);
  if (!(value > 0) || !Number.isFinite(value)) {
    event.target.value = state.capacity;
    showError('Capacity must be a number above 0.');
    return;
  }
  showError('');
  state.capacity = value;
  if (state.result) renderRoadmap();
});
$('#replay').addEventListener('click', sortPile);
// The message stays pinned on screen until Escape or a press anywhere else.
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') resetReader(); });
document.addEventListener('pointerdown', (event) => {
  if (!event.target.closest('.mark, #reader') && !field?.claimed(event)) resetReader();
});
$('#accuracy').addEventListener('click', () => { $('#how').open = true; });
stillness.addEventListener('change', () => {
  if (stillness.matches) stopMotion();
  field?.sync();
});
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => field?.sync());
document.fonts?.ready.then(() => field?.sync({ snap: true }));
$('#export-csv').addEventListener('click', () => {
  download('feedback-themes.csv', 'text/csv;charset=utf-8', toCSV(state.result.themes, state.plan, { method: method() }));
});
$('#export-md').addEventListener('click', () => {
  download('feedback-roadmap.md', 'text/markdown;charset=utf-8', toMarkdown({
    themes: state.result.themes, plan: state.plan, total: state.rows.length, capacity: state.capacity,
    sourceName: state.sourceName, notice: state.isSample ? state.syntheticNote : '',
    method: method(), rows: state.rows,
    moved: Object.keys(state.overrides).filter((id) => state.byId.has(id)).length,
  }));
});

loadNotice();
loadSample();
