# Method

Everything runs in the browser. There is no API call. Grouping uses a small
sentence embedding model (all-MiniLM-L6-v2, shipped in `vendor/model/`). If the
model cannot load, grouping falls back to keyword rules. Scoring is plain
arithmetic in both cases.

## CSV

`parseCSV` needs a header row with a `text` column. Column order is free and extra
columns are kept. Quoted fields may hold commas, newlines and doubled quotes.
Rows with empty text are skipped. A missing id becomes `row-N`, a repeated id gets
a `-2`, `-3` suffix. A rating outside 1 to 5 becomes null. It throws on a missing
`text` column or an unclosed quote.

## Grouping

Each item goes into exactly one theme. Text is lowercased, apostrophes are removed
and punctuation becomes spaces for the praise, keyword and severity rules. The
model reads the original text.

**Praise comes first, in both modes.** Positive wording, no complaint or request
wording, and a rating of 4, 5 or none. Goes to `praise` and is not matched further.

### Meaning mode (embeddings)

1. The text is tokenized (cut at 128 tokens), run through the model, mean pooled and
   scaled to length 1. See `embed.js`.
2. `prototypes.js` holds a few example sentences for each fixed theme. A theme's
   similarity is the highest cosine similarity between the item and its examples.
3. **Keyword boost 0.2** is added to the one theme that the keyword dictionary
   would pick for the item, if any.
4. The closest theme wins if its similarity, with the boost, is at least the
   **threshold, 0.35**. Otherwise the item goes to `other`.

Topic discovery does not run in this mode, so themes are limited to the fixed list.

### Keyword mode (fallback)

1. **Dictionary.** `lexicon.js` lists common software themes. Each pattern has a
   weight. The theme with the highest total wins. Ties go to the theme listed first.
2. **Discovered topics.** For items the dictionary missed, take the two-word phrase
   found in the most of them (at least 3 items). Those items become
   `topic-<word>-<word>`. Repeat. Single words are not used: they made vague themes.
3. **Other.** Whatever is left goes to `other`.

`other` is always listed last. Dictionary ids are fixed (`crashes`, `login`, ...).
Topic ids come from the phrase. The same set of rows gives the same ids in any
order. Adding or removing rows can change which `topic-` themes exist, so an effort
value set on one may stop applying.

`keywords` are the dictionary phrases that matched most often. In meaning mode, an
item with no dictionary match for its theme contributes its content words instead.
For `praise` and `other` they are the most common words.

### Moving rows

`analyze(rows, { overrides: { itemId: themeId } })` moves rows after grouping, so a
move never regroups other rows. The target can be any id in `THEME_OPTIONS` (the
fixed themes, `praise`, `other`), including a theme that was empty. Unknown row or
theme ids are ignored. `topic-` themes are not move targets. A moved row counts as a
full match (score 2) for confidence, which is a judgment call.

## Scoring

`rice = reach * impact * confidence / effort`

**Reach** is the number of items in the theme.

**Effort** is your estimate in person-weeks. Default 1. Zero, negative and
non-numeric values count as 1.

**Severity** of one item, from 0 (happy) to 1 (severe):

- With a rating: `(5 - rating) / 4`. If the text has a severe phrase (crash,
  refund, locked out, lost my...) and the rating is below 4, it is at least 0.85.
- Without a rating: severe phrase 1, complaint 0.75, request 0.5, positive only
  0.1, none of these 0.5.

**Impact** = `0.25 + 2.75 * mean severity`, so 0.25 to 3 (the usual RICE scale).
`praise` is set to 0 because it is not work to schedule.

**Confidence**, 0 to 1:

`0.4 * volume + 0.2 * sources + 0.2 * agreement + 0.2 * match`

- volume = `reach / (reach + 3)`
- sources = distinct non-empty sources, capped at 3, divided by 3
- agreement = `1 - min(1, 2 * standard deviation of severity)`
- match = mean of `min(match weight, 2) / 2` per item. In meaning mode this is the
  similarity including any boost, capped at 1. Praise and moved rows count 1,
  topics 0.5, `other` 0.

Impact and confidence are rounded to 2 decimals before RICE is computed.

The weights and cut-offs above are judgment calls. They were not fitted to data.

Themes also carry `actionable` (false for `praise` and `other`) so the UI can keep
them out of a roadmap.

## Evaluation

`node tests/evaluate.mjs [file]` reads `data/eval.csv` by default and compares the
grouping with the `theme_label` column. It uses the model; add `--keywords` to score
the fallback. Labels do not need to use the engine's ids.

- **Pairwise precision, recall, F1, adjusted Rand index, B-cubed F1** compare which
  items are grouped together. No label mapping is needed.
- **One-to-one accuracy** pairs each label with at most one theme id, choosing the
  pairing with the most matching items (Hungarian algorithm). `other` may only pair
  with a label named `other`. Items in unpaired themes count as wrong.
- **Majority accuracy (purity)** maps each theme to its most common label. Several
  themes may share a label, so splitting raises this number. Read it with recall.

Both accuracies pick the mapping after seeing the labels, so they are a best case
for naming themes. The printed table shows the pairing used.

## Limits

- The keyword dictionary was widened using `data/sample.csv`, so the share of sample
  rows it leaves in `other` is lower than you should expect on new data.
  `sample.csv` and `eval.csv` have the same author, so eval scores are likely
  optimistic too.
- `calendar`, `sharing` and `widgets` suit productivity apps more than other products.
- English only. Built for software products.
- In meaning mode, a new kind of topic lands in a nearby fixed theme or in `other`.
- One theme per item. "Slow and too expensive" counts once.
- No sarcasm detection and weak negation: in keyword mode, "never crashes" without
  praise words reads as a crash.
- Duplicate feedback counts twice toward reach.
- Dates are not used, so old and new feedback weigh the same.
