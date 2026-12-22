# Feedback Triage

Load a CSV of short user feedback. Get themes, a RICE ranking and a Now / Next / Later roadmap.
It runs in the browser: no backend, no API keys, and your rows are not uploaded.

The product thinking, including what is still an assumption, is in [docs/PRD.md](docs/PRD.md).

## Run it
    npm start      # then open http://localhost:8000
    npm test

The CSV needs a header row with a `text` column. `id`, `source`, `date` and `rating` (1 to 5) are optional.

## How it works
1. Pure praise is set aside.
2. A sentence embedding model puts each other row in the fixed theme whose example sentences are
   closest in meaning. A keyword match adds 0.2 to that theme's similarity. Rows below the
   threshold of 0.35 go to "other".
3. If the model cannot load, a keyword dictionary groups the rows instead. Only this fallback
   also discovers new topics from repeated two-word phrases.
4. Themes are ranked with RICE. Effort is your estimate. Impact and confidence come from the data,
   with weights I chose by judgment.

Full formulas and grouping steps are in [engine/METHOD.md](engine/METHOD.md).

If a row is in the wrong theme, open the theme and use "Move to". Ranks, roadmap and exports
update at once. Moves last until you load new data or reload the page.

## How well it groups
Measured on a held-out set of 100 synthetic rows.

| Measure | Embeddings | Keywords |
|---|---|---|
| One-to-one grouping accuracy (higher is better) | 57% | 33% |
| Rows left in "other" (lower is better) | 32% | 72% |

These rows are AI-written, not real feedback. Real feedback will likely score lower.
Grouping is often wrong, so check the rows under a theme before acting on its rank.

## Limits
- English only, one theme per row, no sarcasm detection.
- The fixed themes are meant for software products. New topics land in a nearby theme or in "other".
- The RICE weights have not been validated, and no user research has been done.

## Data
All data here is synthetic and AI-written. It is not real feedback, and rankings from it say
nothing about real users. See [data/SOURCES.md](data/SOURCES.md).

## Third-party
The model is all-MiniLM-L6-v2 from sentence-transformers (int8 ONNX export), Apache 2.0:
[vendor/model/LICENSE](vendor/model/LICENSE). Other bundled files are listed in
[vendor/README.md](vendor/README.md).
