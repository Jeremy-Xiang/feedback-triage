import { parseCSV, analyze, THEME_OPTIONS } from '../engine/index.js';
import { HORIZONS, ruleText, buildRoadmap, fmt, toCSV, toMarkdown, isPlannable } from './plan.js';

const SAMPLE_URL = new URL('../data/sample.csv', import.meta.url);
const SOURCES_URL = new URL('../data/SOURCES.md', import.meta.url);
const PAGE_SIZE = 25;

const $ = (sel) => document.querySelector(sel);

const state = {
  rows: [], byId: new Map(), effort: {}, result: null, plan: null,
  capacity: 4, sourceName: '', isSample: false, syntheticNote: '',
  open: new Set(), shown: new Map(), load: 0, meaning: {}, overrides: Object.create(null), rendering: false,
};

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
  setEngine('loading', 'Keyword grouping shown. Loading the language model (about 37 MB)...');
  try {
    const data = await embedRows(rows, (done, total) => {
      if (current()) setEngine('loading', `Reading feedback by meaning: ${done} of ${total}`);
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
    render();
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
    const bar = el('span', { class: 'bar', 'aria-hidden': 'true' });
    bar.style.width = `${other ? 0 : (100 * theme.rice) / top}%`;
    return el('div', {}, el('span', { text: fmt(theme.rice) }), bar);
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
    const keywords = (theme.keywords || []).join(', ') + (other ? ' (not planned)' : '');
    const cell = (label, content, cls = '') => el('td', { 'data-label': label, class: cls }, content);
    const cells = [
      cell('Rank', other ? '' : String(i + 1), 'rank'),
      cell('Theme', el('div', {}, toggle, keywords ? el('span', { class: 'meta', text: keywords }) : null), 'name'),
      cell('Reach', fmt(theme.reach), 'num'),
      cell('Impact', fmt(theme.impact), 'num'),
      cell('Confidence', fmt(theme.confidence), 'num'),
      cell('Effort', other ? fmt(theme.effort) : keep ? null : effortInput(theme), 'num'),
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
      (kept ? after : before).push(el('tr', { class: 'detail' }, el('td', { colspan: '7' }, itemList(theme))));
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

function renderRoadmap() {
  state.plan = buildRoadmap(state.result.themes, state.capacity);
  $('#rule').textContent = ruleText(state.capacity);
  const box = $('#roadmap');
  box.replaceChildren();
  for (const horizon of HORIZONS) {
    const themes = state.plan[horizon];
    const used = themes.reduce((sum, t) => sum + t.effort, 0);
    const list = el('ol', {}, ...themes.map((t) => el('li', {},
      el('strong', { text: t.label }),
      el('span', { class: 'meta', text: `RICE ${fmt(t.rice)} · ${fmt(t.effort)} pw` +
        (t.effort > state.capacity ? ' · larger than one horizon, consider splitting' : '') }),
    )));
    box.append(el('div', { class: 'horizon', 'data-horizon': horizon },
      el('h3', { text: horizon }),
      el('p', { class: 'meta', text: `${fmt(used)} person-weeks` }),
      themes.length ? list : el('p', { class: 'meta', text: 'Nothing here.' }),
    ));
  }
}

function render() {
  $('#results').hidden = false;
  renderTable();
  renderRoadmap();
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
      state.syntheticNote = 'Synthetic data: the sample feedback was made up for this demo. It is not from real users.';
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
