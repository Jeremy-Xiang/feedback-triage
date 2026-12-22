// Scores theme grouping against hand labels. Usage: node tests/evaluate.mjs [file.csv]
// Label mapping is described in engine/METHOD.md.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseCSV, analyze } from '../engine/index.js';
import { score } from './metrics.mjs';
import { loadModel } from './model.mjs';

const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
const path = arg
  ? pathToFileURL(arg)
  : new URL('../data/eval.csv', import.meta.url);

let text;
try {
  text = readFileSync(path, 'utf8');
} catch (err) {
  console.error(`Cannot read ${path.pathname}: ${err.code}`);
  process.exit(1);
}

const all = parseCSV(text);
const rows = all.filter((r) => r.theme_label);
if (!rows.length) {
  console.error('No rows with a theme_label.');
  process.exit(1);
}
// --keywords scores the fallback that runs when the model cannot load.
const useModel = !process.argv.includes('--keywords');
const model = useModel ? await loadModel() : null;
const { themes } = analyze(rows, model
  ? { vectors: await model.vectorsFor(rows), prototypes: model.prototypes }
  : {});
console.log(`method                 ${useModel ? 'embeddings' : 'keywords'}`);
const themeById = new Map();
for (const t of themes) for (const id of t.itemIds) themeById.set(id, t.id);
const m = score(rows.map((r) => r.theme_label), rows.map((r) => themeById.get(r.id)));

const pct = (x) => `${(100 * x).toFixed(1)}%`;
console.log(`rows scored            ${rows.length} (skipped without label: ${all.length - rows.length})`);
console.log(`labels / themes        ${m.labelCount} / ${m.themeCount}`);
console.log(`items in "other"       ${pct(m.otherShare)}`);
console.log(`pairwise precision     ${pct(m.precision)}`);
console.log(`pairwise recall        ${pct(m.recall)}`);
console.log(`pairwise F1            ${m.f1.toFixed(3)}`);
console.log(`adjusted Rand index    ${m.ari.toFixed(3)}`);
console.log(`B-cubed F1             ${m.bcubedF1.toFixed(3)}`);
console.log(`one-to-one accuracy    ${pct(m.oneToOne)}`);
console.log(`majority accuracy      ${pct(m.purity)}`);
console.log(`baseline: always guess the biggest label  ${pct(m.baseline)}`);
console.log('\nlabel -> theme (one-to-one pairing)');
for (const p of m.pairs) console.log(`  ${p.label} -> ${p.theme ?? '(none)'}  ${p.matched}/${p.size}`);
