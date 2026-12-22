import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, analyze } from '../engine/index.js';

const row = (id, text, rating = null, source = 's') => ({ id, text, rating, source, date: '2026-01-01' });
const themeOf = (result, id) => result.themes.find((t) => t.itemIds.includes(id))?.id;
const one = (text, rating = null) => analyze([row('1', text, rating)]).themes[0].id;

test('parseCSV: quotes, commas, newlines, CRLF, BOM', () => {
  const rows = parseCSV('\uFEFFid,text,source,date,rating\r\n1,"Slow, very ""slow""\nstill",store,2026-01-02,2\r\n\r\n');
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { id: '1', text: 'Slow, very "slow"\nstill', source: 'store', date: '2026-01-02', rating: 2 });
});

test('parseCSV: column order, extra columns, bad ratings, ids, empty text', () => {
  const rows = parseCSV('text,rating,theme_label\nhello,9,x\nbye,,y\n,3,z\nyo,abc,w');
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.rating), [null, null, null]);
  assert.deepEqual(rows.map((r) => r.id), ['row-1', 'row-2', 'row-4']);
  assert.equal(rows[0].theme_label, 'x');
  assert.deepEqual(parseCSV('id,text\n7,a\n7,b').map((r) => r.id), ['7', '7-2']);
});

test('parseCSV: empty input and errors', () => {
  assert.deepEqual(parseCSV(''), []);
  assert.deepEqual(parseCSV('id,text,source,date,rating\n'), []);
  assert.throws(() => parseCSV('a,b\n1,2'), /text/);
  assert.throws(() => parseCSV('id,text\n1,"open'), /never closed/);
});

test('dictionary themes', () => {
  assert.equal(one('The app crashes every time I open a photo'), 'crashes');
  assert.equal(one("I can't log in, password reset email never arrives"), 'login');
  assert.equal(one('Takes forever to load the dashboard'), 'performance');
  assert.equal(one('Subscription is way too expensive'), 'billing');
  assert.equal(one('Please add dark mode'), 'dark-mode');
  assert.equal(one('My notes disappeared after the update'), 'sync');
  assert.equal(one('Would love to export to CSV'), 'integrations');
  assert.equal(one('Need it to work offline on the train'), 'offline');
  assert.equal(one('Cannot invite my teammate to the project'), 'sharing');
  assert.equal(one('The week view is missing recurring events'), 'calendar');
  assert.equal(one('The home screen widget is stale'), 'widgets');
  assert.equal(one('sooo slowww'), 'performance');
  assert.equal(one('I keep getting logged out'), 'login');
});

test('praise is separated and never ranked as work', () => {
  assert.equal(one('Love this, great job', 5), 'praise');
  assert.equal(one('Great app but it crashes a lot', 4), 'crashes');
  const t = analyze([row('1', 'Love it', 5), row('2', 'Awesome', 5)]).themes[0];
  assert.equal(t.impact, 0);
  assert.equal(t.rice, 0);
  assert.equal(t.actionable, false);
});

test('unmatched items: topic discovery, then other listed last', () => {
  const rows = [
    row('1', 'The barcode scanner misreads labels', 2),
    row('2', 'My barcode scanner gives the wrong item', 2),
    row('3', 'barcode scanner is off', 1),
    row('4', 'qwerty zzz', 1),
    row('5', 'lorem ipsum', 1),
  ];
  const r = analyze(rows);
  assert.equal(themeOf(r, '1'), 'topic-barcode-scanner');
  assert.equal(themeOf(r, '4'), 'other');
  assert.equal(r.themes.at(-1).id, 'other');
});

test('one shared word is not enough to make a topic', () => {
  const r = analyze(['red widgetron', 'blue widgetron', 'old widgetron'].map((t, i) => row(String(i), t, 2)));
  assert.deepEqual(r.themes.map((t) => t.id), ['other']);
});

const mixed = [
  row('1', 'App crashes on startup', 1, 'a'), row('2', 'Crashed twice today', 1, 'b'),
  row('3', 'Crashes when uploading', 2, 'c'), row('4', 'Add dark mode please', 4, 'a'),
  row('5', 'Great app, love it', 5, 'a'), row('6', 'Search never finds anything', 2, 'b'),
  row('7', 'zzz', null, 'b'),
];

test('formulas and ranking', () => {
  const { themes, total } = analyze(mixed);
  assert.equal(total, 7);
  assert.equal(themes.reduce((n, t) => n + t.reach, 0), 7);
  const crash = themes.find((t) => t.id === 'crashes');
  // severities 1, 1, 0.85 (rating 2 plus severe phrase)
  assert.equal(crash.impact, 2.86);
  assert.equal(crash.reach, 3);
  assert.equal(themes[0].id, 'crashes');
  for (const t of themes) {
    assert.equal(t.reach, t.itemIds.length);
    assert.ok(t.confidence >= 0 && t.confidence <= 1);
    assert.ok(t.impact >= 0 && t.impact <= 3);
    assert.equal(t.effort, 1);
    assert.equal(t.rice, (t.reach * t.impact * t.confidence) / t.effort);
  }
  const ranked = themes.filter((t) => t.id !== 'other').map((t) => t.rice);
  assert.deepEqual(ranked, [...ranked].sort((a, b) => b - a));
});

test('effort changes rice and order; bad values become 1', () => {
  const base = analyze(mixed).themes.find((t) => t.id === 'crashes');
  const slow = analyze(mixed, { effort: { crashes: 100 } });
  const t = slow.themes.find((x) => x.id === 'crashes');
  assert.equal(t.effort, 100);
  assert.equal(t.rice, base.rice / 100);
  assert.notEqual(slow.themes[0].id, 'crashes');
  for (const bad of [0, -2, 'x', NaN, Infinity]) {
    assert.equal(analyze(mixed, { effort: { crashes: bad } }).themes.find((x) => x.id === 'crashes').effort, 1);
  }
});

test('stable across runs and input order; input not mutated', () => {
  const copy = structuredClone(mixed);
  const a = analyze(mixed);
  assert.deepEqual(analyze([...mixed].reverse()), a);
  assert.deepEqual(analyze(mixed), a);
  assert.deepEqual(mixed, copy);
});

test('empty and messy input', () => {
  assert.deepEqual(analyze([]), { themes: [], total: 0 });
  const r = analyze([{ id: 'a', text: '!!! 😡' }, { text: undefined }]);
  assert.equal(r.total, 2);
  assert.equal(r.themes[0].id, 'other');
});
