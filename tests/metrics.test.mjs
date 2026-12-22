import test from 'node:test';
import assert from 'node:assert/strict';
import { score, assign } from './metrics.mjs';

test('perfect grouping scores 1 even with different names', () => {
  const m = score(['a', 'a', 'b', 'b'], ['x', 'x', 'y', 'y']);
  for (const k of ['f1', 'ari', 'bcubedF1', 'oneToOne', 'purity']) assert.equal(m[k], 1);
});

test('everything in one theme: full recall, low precision', () => {
  const m = score(['a', 'a', 'b', 'b'], ['x', 'x', 'x', 'x']);
  assert.equal(m.recall, 1);
  assert.equal(m.precision, 2 / 6);
  assert.equal(m.oneToOne, 0.5);
  assert.equal(m.ari, 0);
});

test('"other" pairs only with an other label', () => {
  assert.equal(score(['a', 'a'], ['other', 'other']).oneToOne, 0);
  assert.equal(score(['Other', 'Other'], ['other', 'other']).oneToOne, 1);
});

test('assignment is optimal where greedy is not', () => {
  assert.deepEqual(assign([[10, 9], [9, 0]]), [1, 0]);
});
