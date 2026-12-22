// Feedback triage engine. No dependencies, no DOM. See METHOD.md.
import { THEMES, PRAISE } from './lexicon.js';

export const DEFAULTS = { threshold: 0.35, keywordBoost: 0.2 };

const OTHER = { id: 'other', label: 'Other' };

// Every theme a user can move a row to.
export const THEME_OPTIONS = [...THEMES, PRAISE, OTHER].map(({ id, label }) => ({ id, label }));
const OPTION_BY_ID = new Map(THEME_OPTIONS.map((t) => [t.id, t]));

export function parseCSV(string) {
  const records = readRecords(String(string ?? '').replace(/^\uFEFF/, ''));
  if (!records.length) return [];
  const header = records[0].map((h) => h.trim().toLowerCase());
  if (!header.includes('text')) {
    throw new Error('CSV needs a header row with a "text" column (id,text,source,date,rating).');
  }
  const rows = [];
  const seen = new Set();
  records.slice(1).forEach((rec, i) => {
    const row = {};
    header.forEach((h, j) => {
      if (h && h !== '__proto__') row[h] = (rec[j] ?? '').trim();
    });
    if (!row.text) return;
    const base = row.id || `row-${i + 1}`;
    let id = base;
    for (let n = 2; seen.has(id); n++) id = `${base}-${n}`;
    seen.add(id);
    row.id = id;
    row.source = row.source ?? '';
    row.date = row.date ?? '';
    row.rating = toRating(row.rating);
    rows.push(row);
  });
  return rows;
}

// RFC 4180 style: quoted fields, "" escapes, commas and newlines inside quotes.
function readRecords(s) {
  const records = [];
  let record = [];
  let field = '';
  let quoted = false;
  let wasQuoted = false;
  const endField = () => { record.push(field); field = ''; wasQuoted = false; };
  const endRecord = () => {
    const blank = record.length === 0 && !wasQuoted && field.trim() === '';
    endField();
    if (!blank) records.push(record);
    record = [];
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && field.trim() === '' && !wasQuoted) {
      quoted = true; wasQuoted = true; field = '';
    } else if (c === ',') endField();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      endRecord();
    } else field += c;
  }
  if (quoted) throw new Error('CSV has a quoted field that is never closed.');
  if (field !== '' || record.length || wasQuoted) endRecord();
  return records;
}

function toRating(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Number(value);
  return n >= 1 && n <= 5 ? n : null;
}

const STRONG = /\b(crash(es|ed|ing)?|unusable|useless|lost (all|my|everything)|data loss|refund|scam|uninstall(ed|ing)?|cancel(led|ling)?|cant (log ?in|sign ?in|open|access)|locked out|charged twice|worst)\b/;
const NEGATIVE = /\b(crash\w*|bugs?|buggy|broken|slow\w*|lag\w*|freez\w*|froze\w*|fail\w*|errors?|annoy\w*|frustrat\w*|hate[sd]?|terrible|awful|horrible|bad|worse|worst|problems?|issues?|cant|cannot|couldnt|wont|doesnt|didnt|isnt|unable|missing|lost|gone|confusing|expensive|overpriced|useless|unusable|disappoint\w*|difficult|hard to|stopped|never|too (many|much|long|slow|bright|small)|refund|cancel\w*|uninstall\w*|drains?)\b/;
const REQUEST = /\b(please|pls|add|wish|would (be|love|like|make|help)|let (me|us|some\w*)|gripe|could (you|we|use)|need(s|ed)?|want(s|ed)?|should|if (only|there)|feature request|missing|support for|but)\b/;
const POSITIVE = /\b(love[sd]?|great|awesome|amazing|excellent|fantastic|perfect|good|nice|best|helpful|useful|easy|enjoy\w*|like[sd]?|thanks?|thank you|recommend|works (well|great)|fast|smooth)\b/;
const NEGATED_POSITIVE = /\b(not|no longer|never|isnt|wasnt|dont|doesnt)( \w+)? (good|great|easy|useful|helpful|like|love|recommend|fast|smooth|nice)\b/;

const normalize = (text) => String(text ?? '')
  .toLowerCase()
  .replace(/['\u2019]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

// 0 = happy, 1 = severe. Rating is used when present, wording otherwise.
function severity(text, rating) {
  const strong = STRONG.test(text);
  if (rating !== null) {
    const fromRating = (5 - rating) / 4;
    return strong && rating < 4 ? Math.max(fromRating, 0.85) : fromRating;
  }
  if (strong) return 1;
  if (NEGATIVE.test(text) || NEGATED_POSITIVE.test(text)) return 0.75;
  if (REQUEST.test(text)) return 0.5;
  if (POSITIVE.test(text)) return 0.1;
  return 0.5;
}

function isPraiseOnly(text, rating) {
  if (NEGATIVE.test(text) || REQUEST.test(text) || NEGATED_POSITIVE.test(text)) return false;
  if (rating !== null && rating <= 3) return false;
  return POSITIVE.test(text);
}

function matchTheme(text, themes = THEMES) {
  let best = null;
  for (const theme of themes) {
    let score = 0;
    const hits = [];
    for (const [re, weight] of theme.patterns) {
      const m = text.match(re);
      if (m) { score += weight; hits.push(m[0]); }
    }
    if (score > 0 && (!best || score > best.score)) best = { theme, score, hits };
  }
  return best;
}

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);

// Closest theme by meaning. A keyword hit can add a small boost.
function matchMeaning(item, vector, prototypes, { threshold, keywordBoost }) {
  const hit = matchTheme(item.text);
  let best = null;
  for (const theme of THEMES) {
    const examples = prototypes[theme.id];
    if (!examples) continue;
    const similarity = Math.max(...examples.map((p) => dot(vector, p)))
      + (hit?.theme === theme ? keywordBoost : 0);
    if (!best || similarity > best.similarity) best = { theme, similarity };
  }
  if (!best || best.similarity < threshold) return null;
  const hits = hit?.theme === best.theme ? hit.hits : [...contentTerms(item.text)];
  // score / 2 is the similarity, which feeds the confidence formula.
  return { theme: best.theme, score: 2 * Math.min(best.similarity, 1), hits };
}

// A row the user moved counts as a full match.
function movedMember(item, themeId) {
  const theme = THEMES.find((t) => t.id === themeId);
  const found = theme && matchTheme(item.text, [theme]);
  const hits = found ? found.hits : theme ? [...contentTerms(item.text)] : [];
  return { ...item, score: 2, hits };
}

const STOPWORDS = new Set(`a about after again all also always am an and any app are as at be because been before
being but by can cant could couldnt did didnt do does doesnt dont even ever every for from get gets getting got had has
have having he her here him his how i if im in into is isnt it its ive just keep keeps know like love make makes me more
most much my need needs never new no not now of off on once one only or other our out over please really she should so
some still such than thank thanks that the their them then there these they thing things this those time times to too
try tried trying up us use used using very want was way we well were what when where which while who why will with
wish without wont work worked working works would you your great good bad nice awesome amazing best better worst
terrible awful application product software tool feature features update updated version day days week
month year lot bit many able cannot add option options hate issue issues problem problems anything something
everything nothing old say said look looked looking seem thought think actually maybe stuff way gets went going come came put take took`.split(/\s+/));

function stem(word) {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 4 && /(ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

const contentTerms = (text) => new Set(
  text.split(' ')
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
    .map(stem)
    .filter((w) => !STOPWORDS.has(w)),
);

const MIN_TOPIC = 3;

// Adjacent pairs of content words, e.g. "barcode scanner".
function phrases(text) {
  const words = text.split(' ').map((w) => {
    const s = stem(w);
    return w.length > 2 && !/^\d+$/.test(w) && !STOPWORDS.has(w) && !STOPWORDS.has(s) ? s : null;
  });
  return new Set(words.slice(1).flatMap((w, i) => (w && words[i] ? [`${words[i]} ${w}`] : [])));
}

// Items the dictionary missed: repeatedly take the phrase shared by the most of them.
// Single words are not used because they make vague themes.
function discoverTopics(items) {
  let pool = items.map((item) => ({ item, terms: phrases(item.text) }));
  const topics = [];
  for (;;) {
    const df = new Map();
    for (const { terms } of pool) for (const t of terms) df.set(t, (df.get(t) ?? 0) + 1);
    const [term, count] = [...df].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0] ?? [];
    if (!term || count < MIN_TOPIC) break;
    const members = pool.filter((p) => p.terms.has(term));
    topics.push({
      id: `topic-${term.replace(' ', '-')}`,
      label: `Mentions "${term}"`,
      members: members.map((p) => ({ ...p.item, score: 1, hits: [term] })),
    });
    pool = pool.filter((p) => !p.terms.has(term));
  }
  return { topics, rest: pool.map((p) => p.item) };
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round2 = (x) => Math.round(x * 100) / 100;

function topCounts(lists, limit) {
  const counts = new Map();
  for (const list of lists) for (const k of new Set(list)) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, limit)
    .map(([k]) => k);
}

function buildTheme({ id, label, members }, effortMap) {
  const reach = members.length;
  const sev = members.map((m) => m.severity);
  const avg = mean(sev);
  const actionable = id !== PRAISE.id && id !== 'other';

  const impact = id === PRAISE.id ? 0 : round2(0.25 + 2.75 * avg);

  const volume = reach / (reach + 3);
  const sources = Math.min(new Set(members.map((m) => m.source).filter(Boolean)).size, 3) / 3;
  const agreement = 1 - Math.min(1, 2 * Math.sqrt(mean(sev.map((s) => (s - avg) ** 2))));
  const match = mean(members.map((m) => Math.min(m.score, 2) / 2));
  const confidence = round2(0.4 * volume + 0.2 * sources + 0.2 * agreement + 0.2 * match);

  const given = effortMap && Object.hasOwn(effortMap, id) ? Number(effortMap[id]) : 1;
  const effort = Number.isFinite(given) && given > 0 ? given : 1;

  const keywords = id === 'other' || id === PRAISE.id
    ? topCounts(members.map((m) => [...contentTerms(m.text)]), 5)
    : topCounts(members.map((m) => m.hits), 5);

  return {
    id,
    label,
    keywords,
    itemIds: members.map((m) => m.id),
    reach,
    impact,
    confidence,
    effort,
    rice: (reach * impact * confidence) / effort,
    actionable,
  };
}

export function analyze(rows, options = {}) {
  const items = (rows ?? []).map((row, index) => {
    const text = normalize(row.text);
    const rating = toRating(row.rating);
    return {
      id: row.id ?? `row-${index + 1}`,
      source: row.source ?? '',
      text,
      rating,
      severity: severity(text, rating),
    };
  });
  // Fixed processing order, so shuffled input gives the same result.
  items.sort((a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true }));

  const groups = new Map();
  const add = (theme, member) => {
    if (!groups.has(theme.id)) groups.set(theme.id, { id: theme.id, label: theme.label, members: [] });
    groups.get(theme.id).members.push(member);
  };
  // options.vectors: Map of id -> embedding. options.prototypes: themeId -> embeddings.
  const byMeaning = Boolean(options.vectors && options.prototypes);
  const settings = { ...DEFAULTS, ...options.match };
  const unmatched = [];
  for (const item of items) {
    if (isPraiseOnly(item.text, item.rating)) {
      add(PRAISE, { ...item, score: 2, hits: [] });
      continue;
    }
    const vector = byMeaning ? options.vectors.get(item.id) : null;
    const found = vector
      ? matchMeaning(item, vector, options.prototypes, settings)
      : matchTheme(item.text);
    if (found) add(found.theme, { ...item, score: found.score, hits: found.hits });
    else unmatched.push(item);
  }

  const { topics, rest } = byMeaning ? { topics: [], rest: unmatched } : discoverTopics(unmatched);
  for (const topic of topics) groups.set(topic.id, topic);
  for (const item of rest) add(OTHER, { ...item, score: 0, hits: [] });

  // Moves are applied after grouping, so moving one row never regroups the others.
  const overrides = options.overrides ?? {};
  const moved = [];
  for (const group of groups.values()) {
    group.members = group.members.filter((member) => {
      const target = Object.hasOwn(overrides, member.id) ? OPTION_BY_ID.get(overrides[member.id]) : null;
      if (target) moved.push({ target, member });
      return !target;
    });
  }
  const order = new Map(items.map((item, i) => [item.id, i]));
  for (const { target, member } of moved) add(target, movedMember(member, target.id));
  for (const [id, group] of groups) {
    if (!group.members.length) groups.delete(id);
    else group.members.sort((a, b) => order.get(a.id) - order.get(b.id));
  }

  const themes = [...groups.values()]
    .map((g) => buildTheme(g, options.effort))
    .sort((a, b) => (a.id === 'other') - (b.id === 'other')
      || b.rice - a.rice
      || b.reach - a.reach
      || (a.id < b.id ? -1 : 1));

  return { themes, total: items.length };
}
