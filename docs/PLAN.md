# Feedback Triage: plan

Two lanes that edit different files. Do them in the order listed. P0 first.

## Shared contract (for A2 and B1)
- `analyze(rows, { overrides })`: `overrides` is `{ itemId: themeId }`.
- `engine/index.js` exports `THEME_OPTIONS`: `[{ id, label }]` for every fixed theme, plus `praise` and `other`.
- An overridden row goes to that theme, even if the theme was empty. Unknown row or theme ids are ignored.
- An overridden row counts as a full match (score 2) for confidence. This is a judgment call.

## Lane A: web
Owns `index.html`, `web/*`. Does not edit `engine/`, `tests/` or `README.md`.

**A1 (P0). Do not clobber the user when the model finishes.**
`upgrade()` re-renders the table, so a half-typed effort value or focus can be lost. (Found by reading code, not reproduced in a browser.)
- Text being typed in an effort box, focus and open themes survive the switch.
- If an effort was set on a `topic-` theme that disappears, the page says so.
- The status line says that ranks were updated.

**A2 (P0). Move a row to another theme.** Needs B1.
- Each row in an open theme has a labelled "Move to" select, usable by keyboard.
- Table, roadmap and exports update at once. Focus stays somewhere sensible.
- Moves survive the model finishing and effort edits. Loading new data clears them.

**A3 (P1). Exports that stand on their own.**
- Markdown and CSV record the grouping method: meaning or keywords. An export made while the model loads says keywords.
- Markdown lists up to 3 rows, verbatim and escaped, under each planned theme.
- Markdown records how many rows the user moved.
- New `toCSV` and `toMarkdown` arguments are optional, so old calls still work.

**A4 (P1). Stop stale model jobs.**
Loading a second file waits for the first file to finish embedding.
- A newer load stops the older job within 20 rows.
- The newer file's progress starts without waiting for all old rows.

**A5 (P2). Keep focus after "Show more".**
- Focus moves to the first newly shown row or the next "Show more" button.

## Lane B: engine, tests, docs
Owns `engine/*`, `tests/*`, `README.md`. Does not edit `web/` or `index.html`.

**B1 (P0). Overrides in the engine.** Meets the shared contract.
- Tests cover: move to existing theme, to empty theme, to `other`, to `praise`, unknown ids, both grouping modes.
- With no overrides, output is unchanged.

**B2 (P0). Fix stale docs.** README says grouping is rule-based and embeddings are "next". METHOD.md says there is no model.
- Both describe embeddings, the keyword fallback, threshold 0.35, keyword boost 0.2, praise filtering, and that topic discovery runs only in keyword mode.
- README table shows held-out 57% / 32% "other" (embeddings) and 33% / 72% (keywords), labelled synthetic.
- README links `docs/PRD.md`, names the third-party model and its license file, and lists the manual move only once A2 works.

**B3 (P1). Test what ships.** Current tests (15, all pass) do not cover the model path or `web/plan.js`.
- Tests cover: tokenizer on punctuation, accents and long input; one embedding grouping run with the vendored model; `buildRoadmap` capacity edges; CSV formula escaping; Markdown escaping.
- `npm test` passes offline.

## After both lanes
- `npm test` passes.
- Click through in a real browser: load sample, wait for the model, move a row, set effort, export both files, check a narrow screen, check the fallback by blocking `model.onnx`.

## Rules for builders
- No accounts, deploys or new downloads.
- Do not open or tune against `data/holdout.csv`. Use `data/eval.csv` for checks. `npm run eval` reads the held-out file, so use `node tests/evaluate.mjs data/eval.csv`.
