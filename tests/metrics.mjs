// Clustering metrics for tests/evaluate.mjs.
const choose2 = (n) => (n * (n - 1)) / 2;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const ratio = (a, b) => (b ? a / b : 0);

export function score(labels, themes) {
  const n = labels.length;
  const L = [...new Set(labels)].sort();
  const T = [...new Set(themes)].sort();
  const table = L.map(() => T.map(() => 0));
  labels.forEach((l, i) => table[L.indexOf(l)][T.indexOf(themes[i])]++);
  const labelSize = table.map(sum);
  const themeSize = T.map((_, j) => sum(table.map((r) => r[j])));

  const together = sum(table.flat().map(choose2));
  const samePred = sum(themeSize.map(choose2));
  const sameTrue = sum(labelSize.map(choose2));
  const precision = ratio(together, samePred);
  const recall = ratio(together, sameTrue);
  const f1 = ratio(2 * precision * recall, precision + recall);
  const expected = ratio(samePred * sameTrue, choose2(n));
  const max = (samePred + sameTrue) / 2;
  const ari = max === expected ? 1 : (together - expected) / (max - expected);

  let bp = 0;
  let br = 0;
  table.forEach((r, i) => r.forEach((c, j) => {
    if (c) { bp += (c * c) / themeSize[j]; br += (c * c) / labelSize[i]; }
  }));
  const bcubedF1 = ratio(2 * (bp / n) * (br / n), bp / n + br / n);

  const isOther = (s) => s.trim().toLowerCase() === 'other';
  const weights = table.map((r, i) => r.map((c, j) => (T[j] === 'other' && !isOther(L[i]) ? 0 : c)));
  const assigned = assign(weights);
  const pairs = L.map((label, i) => {
    const j = assigned[i];
    const matched = j === null ? 0 : weights[i][j];
    return { label, theme: matched ? T[j] : null, matched, size: labelSize[i] };
  });

  return {
    labelCount: L.length,
    themeCount: T.length,
    otherShare: ratio(themes.filter((t) => t === 'other').length, n),
    precision,
    recall,
    f1,
    ari,
    bcubedF1,
    oneToOne: ratio(sum(pairs.map((p) => p.matched)), n),
    purity: ratio(sum(T.map((_, j) => Math.max(...table.map((r) => r[j])))), n),
    baseline: ratio(Math.max(...labelSize), n),
    pairs,
  };
}

// Hungarian algorithm, maximum total weight. Returns the column for each row or null.
export function assign(weights) {
  const rows = weights.length;
  const cols = weights[0].length;
  const size = Math.max(rows, cols);
  const cost = (i, j) => -(weights[i]?.[j] ?? 0);
  const u = Array(size + 1).fill(0);
  const v = Array(size + 1).fill(0);
  const p = Array(size + 1).fill(0);
  const way = Array(size + 1).fill(0);
  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = Array(size + 1).fill(Infinity);
    const used = Array(size + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= size; j++) {
        if (used[j]) continue;
        const cur = cost(i0 - 1, j - 1) - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= size; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const result = Array(rows).fill(null);
  for (let j = 1; j <= cols; j++) if (p[j] >= 1 && p[j] <= rows) result[p[j] - 1] = j - 1;
  return result;
}
