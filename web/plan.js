// Pure helpers: roadmap rule and exports. No DOM.

export const HORIZONS = ['Now', 'Next', 'Later'];

// Praise and unmatched items are not work to schedule.
export function isPlannable(theme) {
  return theme.id !== 'other' && theme.actionable !== false;
}

export function ruleText(capacity) {
  return `Rule: go down the themes in RICE order. Put each in Now if its effort still fits within ${capacity} person-weeks, ` +
    `otherwise in Next if it fits within another ${capacity}, otherwise in Later. ` +
    `A smaller theme can move ahead of a larger one that does not fit. Praise and "Other" are not planned.`;
}

export function buildRoadmap(themes, capacity) {
  const plan = { Now: [], Next: [], Later: [] };
  const left = { Now: capacity, Next: capacity };
  for (const theme of themes) {
    if (!isPlannable(theme)) continue;
    const slot = ['Now', 'Next'].find((h) => theme.effort <= left[h] + 1e-9) || 'Later';
    if (slot !== 'Later') left[slot] -= theme.effort;
    plan[slot].push(theme);
  }
  return plan;
}

export function fmt(n) {
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '';
}

// Star rating to mark style: 1-2 low, 3 mid, 4-5 high.
export function toneOf(rating) {
  if (rating === null || rating === undefined || rating === '') return 'none';
  const n = Number(rating);
  if (!Number.isFinite(n)) return 'none';
  return n < 3 ? 'low' : n < 4 ? 'mid' : 'high';
}

// The first of the lowest-rated items. Unrated items are used only when nothing is rated.
export function leadQuote(ids, byId) {
  let lead = null;
  let lowest = Infinity;
  for (const id of ids || []) {
    const row = byId.get(String(id));
    if (!row) continue;
    const rank = toneOf(row.rating) === 'none' ? Number.MAX_VALUE : Number(row.rating);
    if (rank < lowest) [lead, lowest] = [row, rank];
  }
  return String(lead?.text ?? '').replace(/\s+/g, ' ').trim();
}

// Half a person-week per press, never below 0.5. A smaller typed value is not raised by "less".
export function stepEffort(effort, dir) {
  if (dir < 0 && effort <= 0.5) return effort;
  return Math.max(0.5, Math.round((effort + 0.5 * dir) * 100) / 100);
}

function horizonMap(plan) {
  const map = new Map();
  for (const h of HORIZONS) for (const t of plan[h]) map.set(t.id, h);
  return map;
}

// Spreadsheet apps run cells that start with these characters as formulas.
function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(themes, plan, { method } = {}) {
  const where = horizonMap(plan);
  const head = ['rank', 'theme', 'horizon', 'reach', 'impact', 'confidence', 'effort', 'rice', 'keywords', 'item_ids'];
  const lines = themes.map((t, i) => [
    isPlannable(t) ? i + 1 : '', t.label, where.get(t.id) || '', t.reach,
    fmt(t.impact), fmt(t.confidence), fmt(t.effort), fmt(t.rice),
    (t.keywords || []).join('; '), (t.itemIds || []).join('; '),
  ]);
  if (method) {
    head.push('grouping');
    for (const line of lines) line.push(method);
  }
  return [head, ...lines].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function md(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[\\`*_[\]|#~]/g, '\\$&')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const METHODS = {
  meaning: 'Grouping: meaning (a small language model). On 100 held-out synthetic items, one-to-one accuracy was 57%.',
  keywords: 'Grouping: keywords. On 100 held-out synthetic items, one-to-one accuracy was 33%.',
};
const EXAMPLES = 3;

export function toMarkdown({ themes, plan, total, capacity, sourceName, notice, method, rows, moved }) {
  const out = ['# Feedback triage', '', `Source: ${md(sourceName)} (${total} ${total === 1 ? 'item' : 'items'})`, ''];
  if (METHODS[method]) out.push(`${METHODS[method]} Read the items before acting on a theme.`, '');
  if (moved !== undefined) out.push(`Rows moved by hand: ${moved}`, '');
  const byId = new Map((rows || []).map((r) => [String(r.id), r]));
  if (notice) out.push(`> ${md(notice)}`, '');
  out.push('## Ranked themes', '',
    '| # | Theme | Reach | Impact | Confidence | Effort | RICE |',
    '| --- | --- | --- | --- | --- | --- | --- |');
  themes.forEach((t, i) => {
    out.push(`| ${isPlannable(t) ? i + 1 : ''} | ${md(t.label)} | ${t.reach} | ${fmt(t.impact)} | ${fmt(t.confidence)} | ${fmt(t.effort)} | ${fmt(t.rice)} |`);
  });
  out.push('', '## Roadmap', '', ruleText(capacity), '');
  for (const h of HORIZONS) {
    out.push(`### ${h}`, '');
    if (!plan[h].length) out.push('Nothing here.');
    for (const t of plan[h]) {
      out.push(`- ${md(t.label)} (RICE ${fmt(t.rice)}, effort ${fmt(t.effort)})`);
      for (const id of (t.itemIds || []).slice(0, EXAMPLES)) {
        const row = byId.get(String(id));
        if (row) out.push(`  - "${md(row.text)}" (${md(row.id)})`);
      }
    }
    out.push('');
  }
  return out.join('\n');
}
