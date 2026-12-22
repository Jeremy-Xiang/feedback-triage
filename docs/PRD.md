# Feedback Triage: PRD

Status: draft. No user research has been done. Everything about users below is an assumption.

## Problem
Feedback arrives as a pile of short, messy text. Sorting it by hand is slow, and it is hard to show why one item was ranked above another. (Assumption.)

## Target user
A PM, founder or student team lead with a CSV of a few hundred English feedback rows, no analytics tool, and data they would rather not upload. (Assumption.)

Second audience: recruiters for PM and software internships, who will spend a few minutes on the demo and README.

## Goals
1. CSV to a ranked Now / Next / Later roadmap, all in the browser.
2. Every rank can be traced to its formula and its source rows.
3. The user can correct the tool, because grouping is often wrong.
4. State accuracy and limits honestly, in the app, the exports and the README.

## Non-goals
Accounts, servers, sync between people, integrations, non-English text, more than one theme per row, sentiment or sarcasm detection, LLM-written summaries, trends over time.

## Scope
In now: CSV upload and paste, sample data, meaning-based grouping (MiniLM) with keyword fallback, RICE with user effort, capacity-based roadmap, CSV and Markdown export, moving a row to another theme, evidence quotes in the Markdown export.

## Success measures
Measured now, on 100 held-out synthetic rows:

| Measure | Embeddings | Keywords |
|---|---|---|
| One-to-one grouping accuracy | 57% | 33% |
| Rows left in "other" | 32% | 72% |

- Do not let these get worse. Do not tune against the held-out file.
- The data is AI-written, so real feedback will likely score lower.
- Demo check (not yet run): a first-time visitor can find the top theme, read its rows and export without help.
- Correctness: tests pass, and no user edit is lost without the user being told.

## Tradeoffs
| Choice | Gain | Cost |
|---|---|---|
| Browser only | Private, free to run | About 37 MB model download, no sharing |
| Keyword results shown first | Page is never empty | Ranks can change when the model finishes |
| Fixed theme list in meaning mode | Stable names | New topics land in a near theme or "other" |
| RICE with judged weights | Explainable | Weights are not validated |
| Effort typed by the user | No false precision | Default of 1 makes early ranks rough |
| Manual correction instead of more model tuning | Works on any data | Costs the user time |

## To validate with real users
- Do target users have CSV feedback, and what columns does it use?
- Do the fixed themes fit products other than the planner sample?
- Is 57% accuracy useful with correction, or does it lose trust?
- Do Impact and Confidence match how they would rank by hand?
- Is RICE with person-weeks how they plan?
- Is the model download acceptable?
- Does local processing matter to them?
- What do they do with the export?
