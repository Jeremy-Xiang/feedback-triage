// Helpers behind the roadmap cards and table rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toneOf, leadQuote, stepEffort } from '../web/plan.js';

test('toneOf: stars to mark style', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(toneOf), ['low', 'low', 'mid', 'high', 'high']);
  assert.equal(toneOf('2'), 'low');
  for (const none of [null, undefined, '', 'x']) assert.equal(toneOf(none), 'none');
});

test('leadQuote: first of the lowest-rated items', () => {
  const byId = new Map([
    ['1', { text: 'unrated', rating: null }],
    ['2', { text: 'fine', rating: 4 }],
    ['3', { text: 'bad\n  first', rating: 1 }],
    ['4', { text: 'bad second', rating: 1 }],
  ]);
  assert.equal(leadQuote(['1', '2', '3', '4'], byId), 'bad first');
  assert.equal(leadQuote(['1', '2'], byId), 'fine');
  assert.equal(leadQuote(['1'], byId), 'unrated');
  assert.equal(leadQuote(['9'], byId), '');
  assert.equal(leadQuote(undefined, byId), '');
});

test('stepEffort: half steps with a floor of 0.5', () => {
  assert.equal(stepEffort(1, 1), 1.5);
  assert.equal(stepEffort(1, -1), 0.5);
  assert.equal(stepEffort(0.7, -1), 0.5);
  assert.equal(stepEffort(0.5, -1), 0.5);
  assert.equal(stepEffort(0.2, -1), 0.2);
  assert.equal(stepEffort(0.1, 1), 0.6);
});
