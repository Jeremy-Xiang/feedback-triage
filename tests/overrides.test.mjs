import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, THEME_OPTIONS } from '../engine/index.js';
import { PROTOTYPES } from '../engine/prototypes.js';

const row = (id, text, rating = null) => ({ id, text, rating, source: 's' });
const themeOf = (result, id) => result.themes.find((t) => t.itemIds.includes(id))?.id;
const rows = [
  row('1', 'The app crashes on startup', 1),
  row('2', 'Crashed twice today', 1),
  row('3', 'Please add dark mode', 4),
  row('4', 'Great, love it', 5),
  row('5', 'qwerty zzz', 2),
];

// Hand-made vectors, so both modes can be tested without the model.
const axis = (i) => Array.from({ length: 4 }, (_, j) => (i === j ? 1 : 0));
const meaning = {
  vectors: new Map([['1', axis(0)], ['2', axis(0)], ['3', axis(1)], ['4', axis(2)], ['5', axis(3)]]),
  prototypes: { crashes: [axis(0)], 'dark-mode': [axis(1)] },
};

test('THEME_OPTIONS lists every fixed theme, praise and other once', () => {
  const ids = THEME_OPTIONS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...ids].sort(), [...Object.keys(PROTOTYPES), 'praise', 'other'].sort());
  for (const t of THEME_OPTIONS) assert.ok(t.label);
});

for (const [mode, options] of [['keywords', {}], ['meaning', meaning]]) {
  const run = (overrides) => analyze(rows, { ...options, overrides });

  test(`${mode}: move to an existing theme`, () => {
    const r = run({ 3: 'crashes' });
    const crashes = r.themes.find((t) => t.id === 'crashes');
    assert.deepEqual(crashes.itemIds, ['1', '2', '3']);
    assert.equal(crashes.reach, 3);
    assert.ok(!r.themes.some((t) => t.id === 'dark-mode'), 'emptied theme is dropped');
    assert.equal(r.total, rows.length);
  });

  test(`${mode}: move to an empty theme`, () => {
    const t = run({ 1: 'billing' }).themes.find((x) => x.id === 'billing');
    assert.deepEqual(t.itemIds, ['1']);
    assert.equal(t.label, 'Pricing and billing');
    assert.equal(t.actionable, true);
    // volume 1/4, one source of 3, full agreement, full match
    assert.equal(t.confidence, 0.57);
  });

  test(`${mode}: move to other and to praise`, () => {
    const r = run({ 1: 'other', 2: 'praise' });
    assert.equal(themeOf(r, '1'), 'other');
    assert.equal(themeOf(r, '2'), 'praise');
    assert.equal(r.themes.at(-1).id, 'other');
    const praise = r.themes.find((t) => t.id === 'praise');
    assert.equal(praise.rice, 0);
    assert.equal(praise.actionable, false);
  });

  test(`${mode}: a praise row can be moved into work`, () => {
    assert.equal(themeOf(run({ 4: 'usability' }), '4'), 'usability');
  });

  test(`${mode}: unknown ids are ignored, no overrides changes nothing`, () => {
    const base = analyze(rows, options);
    assert.deepEqual(run({ 99: 'crashes', 1: 'nope', 2: 'topic-x-y', 3: undefined, 5: 'toString' }), base);
    assert.deepEqual(run({}), base);
    assert.deepEqual(run(undefined), base);
  });
}

test('moving a row never regroups the others', () => {
  const scans = ['a', 'b', 'c'].map((id) => row(id, 'barcode scanner is off', 2));
  const r = analyze(scans, { overrides: { a: 'usability' } });
  assert.equal(themeOf(r, 'a'), 'usability');
  assert.equal(themeOf(r, 'b'), 'topic-barcode-scanner');
  assert.equal(themeOf(r, 'c'), 'topic-barcode-scanner');
});
