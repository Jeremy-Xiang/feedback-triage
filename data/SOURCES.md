# Data sources

## All three datasets are SYNTHETIC

`sample.csv`, `eval.csv` and `holdout.csv` were written by an AI model (Claude) for this project. No row is a real review, ticket or survey answer. There is no real app, company or user behind them. The `source`, `date` and `rating` values are invented too.

The UI must label this data as synthetic. Do not quote these rows as user research or use them as evidence about any product.

## License

No third-party data is included, so no third-party license or attribution applies. The repo owner can release these files under whatever license the project uses.

## Why not real data

- [Mendeley App Store reviews](https://data.mendeley.com/datasets/75g52mjmpf): the page lists CC BY 4.0 and 158,910 reviews. It could not be downloaded here (host blocked), and its collection script saves user names.
- GitHub review datasets: a short keyword search found mostly scraped reviews or no license. A repo license does not clearly cover text that app users wrote. This was not a full survey.

## Files

| File | Rows | Columns |
|---|---|---|
| sample.csv | 245 | id, text, source, date, rating |
| eval.csv | 100 | id, text, source, date, rating, theme_label |
| holdout.csv | 100 | id, text, source, date, rating, theme_label |

The made-up product is a student planner app. Dates fall between 2026-07-01 and 2026-12-19. Sources are app_store, play_store, support_email, in_app and survey. Rating is 1 to 5, or empty.

The rows include typos, slang, mixed topics, praise, spam and off-topic text. No exact text appears in more than one file.

## Labels (eval.csv and holdout.csv)

| theme_label | Meaning |
|---|---|
| login | sign in, sign up, passwords, verification |
| sync | data not matching across devices, lost or duplicated data |
| crash | crashes, freezes, will not open |
| speed | slow, laggy, battery drain |
| notifications | reminders and alerts: missing, late, too many, controls |
| billing | price, charges, refunds, paywall, upgrade prompts |
| calendar | calendar views, imports and integrations |
| offline | use without a connection |
| design | layout, readability, dark mode, colors, navigation |
| sharing | shared lists and group work |
| export | export, print, download your data |
| find_organize | search, sort, folders, tags |
| other | praise or complaints with no topic, spam, off-topic |

## How labels were assigned

Each eval and holdout row got one label from its meaning, chosen by the author as the row was written. No keyword rules were used. Rows with two topics got the label of the main complaint.

## Holdout set

`holdout.csv` is for a final check of grouping quality. It was written after `sample.csv` and `eval.csv`, without reading anything in `engine/`. Do not tune the engine against it. Once it has been used to change the engine, it is no longer a holdout.

It is not fully independent: the same AI wrote all three files, with the same product and label set in mind.

## Limitations

- The same AI wrote the text and the labels. There was no second labeler and no human review. Scores on this set are likely higher than on real feedback.
- Rows are short and English only. Most cover one clear topic.
- Theme sizes were chosen by hand. They say nothing about what real users complain about.
- Dates are random, so trends over time are meaningless.
- eval.csv and holdout.csv are small. Each theme has only a few rows, so per-theme scores will be noisy.
- Label names will not match engine theme ids. Score how rows are grouped, or map ids to labels first.
