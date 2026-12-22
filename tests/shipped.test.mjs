// The model path and the pure helpers in web/plan.js. Offline: uses vendored files only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../engine/index.js';
import { makeTokenizer } from '../engine/embed.js';
import { buildRoadmap, toCSV, toMarkdown } from '../web/plan.js';
import { loadModel } from './model.mjs';

const vocab = readFileSync(new URL('../vendor/model/vocab.txt', import.meta.url), 'utf8');
const tokens = vocab.split('\n').map((t) => t.trimEnd());
const tokenize = makeTokenizer(vocab);
const words = (text) => tokenize(text).map((i) => tokens[i]);

test('tokenizer: punctuation and accents', () => {
  assert.deepEqual(words("Can't log-in!"), ['[CLS]', 'can', "'", 't', 'log', '-', 'in', '!', '[SEP]']);
  assert.deepEqual(words('Café RÉSUMÉ'), words('cafe resume'));
  assert.deepEqual(words(''), ['[CLS]', '[SEP]']);
});

test('tokenizer: long input is cut and keeps the end marker', () => {
  const long = words('crash '.repeat(1000));
  assert.equal(long.length, 128);
  assert.equal(long[0], '[CLS]');
  assert.equal(long.at(-1), '[SEP]');
  assert.deepEqual(words('a'.repeat(101)), ['[CLS]', '[UNK]', '[SEP]']);
});

test('embedding grouping with the vendored model', async () => {
  const model = await loadModel();
  const rows = [
    { id: '1', text: 'The application quits unexpectedly whenever I launch it', rating: 1 },
    { id: '2', text: 'I forgot my password and the reset link never arrives', rating: 2 },
    { id: '3', text: 'The monthly subscription costs far too much', rating: 2 },
    { id: '4', text: 'purple elephants in a quiet garden', rating: null },
  ];
  const vectors = await model.vectorsFor(rows);
  assert.ok(Math.abs(Math.hypot(...vectors.get('1')) - 1) < 1e-4);
  const { themes } = analyze(rows, { vectors, prototypes: model.prototypes });
  const themeOf = (id) => themes.find((t) => t.itemIds.includes(id)).id;
  assert.deepEqual(['1', '2', '3', '4'].map(themeOf), ['crashes', 'login', 'billing', 'other']);
});

const theme = (id, effort, extra = {}) => ({
  id, label: id, effort, actionable: true, reach: 1, impact: 1, confidence: 0.5, rice: 0.5,
  keywords: [], itemIds: [], ...extra,
});
const ids = (plan) => Object.fromEntries(Object.entries(plan).map(([h, list]) => [h, list.map((t) => t.id)]));

test('buildRoadmap: capacity edges', () => {
  // Exact fit, including a floating point sum.
  assert.deepEqual(ids(buildRoadmap([theme('a', 0.1), theme('b', 0.2), theme('c', 0.3), theme('d', 0.1)], 0.3)),
    { Now: ['a', 'b'], Next: ['c'], Later: ['d'] });
  // A smaller theme moves ahead of one that does not fit; an oversized one goes to Later.
  assert.deepEqual(ids(buildRoadmap([theme('big', 9), theme('small', 1)], 2)),
    { Now: ['small'], Next: [], Later: ['big'] });
  assert.deepEqual(ids(buildRoadmap([theme('a', 1)], 0)), { Now: [], Next: [], Later: ['a'] });
  assert.deepEqual(ids(buildRoadmap([theme('other', 1), theme('praise', 1, { actionable: false })], 5)),
    { Now: [], Next: [], Later: [] });
});

test('CSV export escapes spreadsheet formulas and quotes', () => {
  for (const start of ['=', '+', '-', '@']) {
    const t = theme('x', 1, { label: `${start}SUM(A1)` });
    const csv = toCSV([t], buildRoadmap([t], 5));
    assert.ok(csv.includes(`,'${start}SUM(A1),`), csv);
  }
  const t = theme('x', 1, { label: '=HYPERLINK("a","b")', keywords: ['@cmd'], itemIds: ['+1'] });
  const line = toCSV([t], buildRoadmap([t], 5)).split('\r\n')[1];
  assert.ok(line.includes(`"'=HYPERLINK(""a"",""b"")"`), line);
  assert.ok(line.includes("'@cmd") && line.includes("'+1"), line);
});

test('Markdown export escapes markup in user text', () => {
  const t = theme('x', 1, { label: 'a|b <img> [l](u) *c* `d`\n# e &amp;' });
  const out = toMarkdown({
    themes: [t], plan: buildRoadmap([t], 5), total: 1, capacity: 5,
    sourceName: '<script>x</script>.csv', notice: 'n\n## injected',
  });
  assert.ok(out.includes('a\\|b &lt;img&gt; \\[l\\](u) \\*c\\* \\`d\\` \\# e &amp;amp;'), out);
  assert.ok(out.includes('&lt;script&gt;'), out);
  assert.ok(!/<img|<script|^## injected/m.test(out), out);
});
