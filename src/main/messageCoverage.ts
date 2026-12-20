import type Database from 'better-sqlite3';
import { MIN_STORY_WEIGHT, type StoryTerm } from './messageStory';
import { contextIds } from './messageContext';
import { messageRevision } from './messageRevision';
import { messageDistance } from '../shared/search/messageQuery';
import { matchTol, stemsPair } from '../shared/search/fuzzy';
import { ftsTerm, phrasePrefixMatch } from './ftsQuery';

/** A word in more than this share of the library's paragraphs says nothing about which one
 * is wanted ("the", "and", "god"): it is never looked up alone, only beside a neighbour. */
const COMMON_SHARE = 0.2;
/** A pair of neighbours is looked up only when one of them is in no more than this share:
 * walking "in the" or "the church" costs several milliseconds and says little. */
const PAIR_SHARE = 0.06;
/** The last word may still be being typed, so it is looked up as the start of a word once
 * it is this long (shorter, and it starts tens of thousands of words' worth of rows). */
const PREFIX_MIN = 4;
/** Other spellings of one typed word looked up beside it (its endings; for a word the
 * library does not hold, the nearest words it does). */
const MAX_VARIANTS = 6;
/** How far apart two typed neighbours may sit in the paragraph and still count as together. */
const NEAR_WORDS = 4;
const VARIANT_CACHE_MAX = 400;
/** Rows taken on the index's word of it, before their own text narrows them to `limit`. */
const WIDE = 900;

interface StoryCandidates {
  terms: Map<string, StoryTerm>;
  ids: number[];
  context: number[];
  possible: number;
}

export interface CoverageHit { rowid: number; weight: number }

/** The candidate gate for a remembered quote of three or more words (#quote-recall).
 *
 * The operator types what they heard: words dropped, swapped, one of them wrong. No single
 * FTS query describes that, and ranking a wide OR with bm25 was most of a search's time. So
 * this asks the index for plain row lists, which it answers in well under a millisecond
 * each, and adds them up itself:
 *   - each typed word that is not everywhere, weighed by how rare it is (and the other
 *     endings or nearest spellings of it, so "bringing" reaches "brings" and a typo reaches
 *     the word that was meant);
 *   - each pair of neighbours found side by side as typed, which is what lifts the quote
 *     itself over a paragraph that only mentions the same words;
 *   - each pair of the rarer words found near each other in either order, which is what a
 *     paraphrase still has when the small words between them were left out.
 * The paragraphs with the most weight come back, best first, for the scorer to order.
 *
 * Null when the words give it nothing to hold on to (every one of them common): the caller
 * falls back to the phrase-pieces gate. */
export interface Coverage {
  find(tokens: string[], limit: number): CoverageHit[] | null;
  /** The last typed word may still be growing ("manif"), so it is looked up as a word start:
   *  unless it is already one of the library's commonest words ("the", "that"), which as a
   *  word start is hundreds of index terms and up to half a second a keystroke. */
  openEnded(token: string): boolean;
  corrections(token: string): string[];
  story(tokens: string[], scan: boolean): StoryCandidates;
  /** One weight per token for the scorer: about 1 on average, more for a rarer word. */
  weights(tokens: string[]): number[];
  /** Number of paragraphs in the same revision as the word lists. */
  count(): number;
}

export function createCoverage(db: Database.Database): Coverage {
  // Transfer one JSON array instead of allocating a JS object per row.
  const ids = db.prepare('SELECT json_group_array(rowid) AS rows FROM paragraph_fts WHERE paragraph_fts MATCH ?');
  const allTerms = db.prepare('SELECT term, doc FROM paragraph_vocab');
  const firstRows = db.prepare(`
    SELECT json_group_array(p.rowid) AS rows FROM messages m
    CROSS JOIN paragraphs p WHERE p.message_id=m.id AND p.ord=0
  `);
  const maxRowid = db.prepare('SELECT max(rowid) AS n FROM paragraphs');
  const total = db.prepare('SELECT count(*) AS n FROM paragraphs');
  const texts = db.prepare('SELECT rowid AS rid, text AS ntext FROM paragraph_fts WHERE rowid IN (SELECT value FROM json_each(?))');

  // The library's words and how many paragraphs hold each, read on the first search (about
  // a fifth of a second for 32,000 words, which is why main warms it up after launch) and
  // dropped only when the paragraph index changes. Older installs start at revision zero.
  const revision = messageRevision(db, 'paragraphs');
  let seenVersion: string | null = null;
  let vocab: { term: string; doc: number }[] | null = null;
  let docs = new Map<string, number>();
  const initials = new Map<string, { term: string; doc: number }[]>();
  const words = (): { term: string; doc: number }[] => {
    if (!vocab) {
      vocab = allTerms.all() as { term: string; doc: number }[];
      docs = new Map();
      initials.clear();
      for (const v of vocab) {
        docs.set(v.term, v.doc);
        const group = initials.get(v.term[0]) ?? [];
        group.push(v);
        initials.set(v.term[0], group);
      }
    }
    return vocab;
  };
  let size = { rows: 0, hi: 0 };
  const variantCache = new Map<string, { term: string; doc: number }[]>();
  let acc = new Float32Array(0);
  let mark = new Int32Array(0);
  let stamp = 0;
  let starts: number[] | null = null;
  let masks = new Uint32Array(0);

  // Reuse posting lists as a query grows. Bound both total rows and
  // entries so repeated searches cannot retain an entire second index.
  const listsCache = new Map<string, number[]>();
  let cachedRows = 0;
  const refresh = (): void => {
    const v = revision.get();
    if (v === seenVersion) return;
    vocab = null;
    starts = null;
    variantCache.clear();
    listsCache.clear();
    cachedRows = 0;
    size = { rows: (total.get() as { n: number }).n, hi: (maxRowid.get() as { n: number | null }).n ?? 0 };
    seenVersion = v;
  };

  const variants = (tok: string, df: number): { term: string; doc: number }[] => {
    if (tok.length < 4) return [];
    const key = `${df > 0 ? 1 : 0}:${tok}`;
    const hit = variantCache.get(key);
    if (hit) return hit;
    const tol = matchTol(tok.length);
    const stems: { term: string; doc: number }[] = [];
    let near: { term: string; doc: number }[] = [];
    let best = tol + 1;
    // Endings keep their first letter. Include a swapped initial pair for
    // misspellings, without scanning the vocabulary for each typed word.
    const groups = [initials.get(tok[0]) ?? []];
    if (!df && tok[1] !== tok[0]) groups.push(initials.get(tok[1]) ?? []);
    for (const group of groups) for (const v of group) {
      if (v.term === tok || Math.abs(v.term.length - tok.length) > 3) continue;
      if (stemsPair(tok, v.term)) stems.push(v);
      // A word the library does not hold at all is a likely typo: its nearest words stand
      // in for it. Only the nearest tier, as the verse search does ("wepts" is "wept", not
      // "went"). A word that IS in the library is taken as meant.
      else if (df === 0) {
        const d = messageDistance(tok, v.term);
        if (d > tol || d > best) continue;
        if (d < best) {
          best = d;
          near = [];
        }
        near.push(v);
      }
    }
    const out = [...stems, ...near].sort((a, b) => b.doc - a.doc).slice(0, MAX_VARIANTS);
    if (variantCache.size >= VARIANT_CACHE_MAX) variantCache.clear();
    variantCache.set(key, out);
    return out;
  };

  const list = (match: string): number[] => {
    try {
      const prior = listsCache.get(match);
      if (prior) return prior;
      const out = JSON.parse((ids.get(match) as { rows: string }).rows) as number[];
      if (out.length > 400_000) return out;
      if (cachedRows + out.length > 400_000 || listsCache.size >= 512) {
        listsCache.clear();
        cachedRows = 0;
      }
      listsCache.set(match, out);
      cachedRows += out.length;
      return out;
    } catch {
      return []; // a MATCH string FTS5 rejects is no rows, never a failed search
    }
  };

  const openEnded = (token: string): boolean => {
    refresh();
    words();
    return token.length >= 3 && (docs.get(token) ?? 0) <= size.rows * COMMON_SHARE;
  };

  const corrections = (token: string): string[] => {
    refresh();
    words();
    return docs.has(token) ? [] : variants(token, 0).map(v => v.term);
  };

  const clearScores = (): void => {
    if (acc.length <= size.hi) {
      acc = new Float32Array(size.hi + 1);
      mark = new Int32Array(size.hi + 1);
    } else acc.fill(0);
  };

  const find = (tokens: string[], limit: number): CoverageHit[] | null => {
    refresh();
    const n = size.rows;
    if (!n || tokens.length < 3) return null;
    clearScores();
    const last = tokens.length - 1;
    const prefixLast = tokens[last].length >= PREFIX_MIN && openEnded(tokens[last]);
    const exact: number[] = tokens.map(() => 0);
    // Each token's rows: the word itself (the last one as a prefix, since it may still be
    // being typed) and its other spellings, a row counted once however many of them it holds.
    words();
    const lists: number[][][] = tokens.map((t, i) => {
      const df = docs.get(t) ?? 0;
      exact[i] = df;
      if (df > n * COMMON_SHARE) return [];
      if (i === last) {
        const lastRows = prefixLast ? list(ftsTerm(t, true)) : df ? list(ftsTerm(t, false)) : [];
        if (lastRows.length) return [lastRows];
      }
      return [df ? list(ftsTerm(t, false)) : [], ...variants(t, df).map((v) => list(ftsTerm(v.term, false)))];
    });
    const dfs = lists.map((ls, i) => Math.max(exact[i], ls.reduce((s, l) => s + l.length, 0)));
    const idf = dfs.map((df) => (df ? Math.log(1 + n / df) : 0));
    const rare = tokens.map((_, i) => dfs[i] > 0 && dfs[i] <= n * COMMON_SHARE);
    // The words exactly as typed, one after another (the last as a word start): always
    // looked up, and always kept, however common the words are.
    // No word to hold on to: only the words exactly as typed, one after another, can be
    // looked up (slowly, which is why it is not done for every search).
    if (!rare.some(Boolean)) {
      const asTyped = list(phrasePrefixMatch(tokens, openEnded(tokens[last])));
      return asTyped.length ? asTyped.slice(0, limit).map((rowid) => ({ rowid, weight: tokens.length })) : null;
    }

    let possible = 0;
    const add = (rows: number[], w: number, next = true): void => {
      if (next) stamp++;
      for (const r of rows) {
        if (mark[r] === stamp) continue;
        mark[r] = stamp;
        acc[r] += w;
      }
    };
    tokens.forEach((_, i) => {
      if (!rare[i]) return;
      possible += idf[i];
      stamp++;
      for (const rows of lists[i]) add(rows, idf[i], false);
    });
    // Neighbours side by side, as typed.
    for (let i = 0; i < last; i++) {
      if (!dfs[i] || !dfs[i + 1] || Math.min(dfs[i], dfs[i + 1]) > n * PAIR_SHARE) continue;
      const phrase = `"${tokens[i]} ${tokens[i + 1]}"${i + 1 === last && prefixLast ? '*' : ''}`;
      add(list(phrase), 0.5 + 0.5 * (idf[i] + idf[i + 1]));
    }
    // The rarer words near each other, in either order: what is left of the phrase when
    // the small words were dropped or two words were swapped.
    const rareIdx = tokens.map((_, i) => i).filter((i) => rare[i] && lists[i][0]?.length > 0);
    for (let k = 0; k + 1 < rareIdx.length; k++) {
      const [a, b] = [rareIdx[k], rareIdx[k + 1]];
      if (tokens[a] === tokens[b]) continue;
      add(list(`NEAR(${ftsTerm(tokens[a], false)} ${ftsTerm(tokens[b], b === last && prefixLast)}, ${NEAR_WORDS})`), 0.3 * (idf[a] + idf[b]));
    }

    // The best WIDE rows by that sum: bucket the weights, find the bucket that fills the
    // list, sort only what is above it. A row must hold a fair share of the rarer words to
    // count at all.
    const wide = topRows(possible * 0.3, possible * 4 + tokens.length * 2, WIDE);
    // A full list whose last row weighs what its first does was cut through rows the index
    // could not tell apart (two middling words and nothing else to go on). The paragraphs
    // holding the words exactly as typed are among those, and must not be lost to the cut,
    // so they are looked up outright (slow for common words, hence only here).
    if (wide.length === WIDE && wide[WIDE - 1].weight >= wide[0].weight - 1e-3) {
      const have = new Set(wide.map((h) => h.rowid));
      for (const rowid of list(phrasePrefixMatch(tokens, openEnded(tokens[last]))).slice(0, WIDE)) if (!have.has(rowid)) wide.push({ rowid, weight: acc[rowid] });
    }
    // Then the words too common to look up are weighed by reading those rows' own text:
    // each common word present, and each pair of neighbours side by side that the index
    // was not asked for. "would have said if i could have only" is nearly all common
    // words, and this is what tells its paragraph from the hundreds that share its two
    // rarer ones.
    const common = tokens.map((t, i) => (!rare[i] && dfs[i] > 0 ? { needle: ` ${t} `, w: idf[i] } : null)).filter((x) => x !== null);
    const pairs: { needle: string; w: number }[] = [];
    for (let i = 0; i < last; i++) {
      if (!dfs[i] || !dfs[i + 1]) continue;
      const asked = Math.min(dfs[i], dfs[i + 1]) <= n * PAIR_SHARE;
      if (!asked) pairs.push({ needle: ` ${tokens[i]} ${tokens[i + 1]}${i + 1 === last && prefixLast ? '' : ' '}`, w: 0.5 + 0.5 * (idf[i] + idf[i + 1]) });
      // Three in a row is worth a little more again, whoever found the pairs.
      if (i + 2 <= last && dfs[i + 2]) pairs.push({ needle: ` ${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}${i + 2 === last && prefixLast ? '' : ' '}`, w: 1 });
    }
    // The words exactly as typed, one after another, come first whatever else a row holds.
    const asTyped = ` ${tokens.join(' ')}${prefixLast ? '' : ' '}`;
    const weightOf = new Map(wide.map((h) => [h.rowid, h.weight]));
    const out: CoverageHit[] = (texts.all(JSON.stringify(wide.map((h) => h.rowid))) as { rid: number; ntext: string }[]).map((r) => {
      const text = ` ${r.ntext} `;
      let weight = weightOf.get(r.rid) ?? 0;
      if (text.includes(asTyped)) weight += possible * 4 + tokens.length * 2;
      for (const c of common) if (text.includes(c.needle)) weight += c.w;
      for (const p of pairs) if (text.includes(p.needle)) weight += p.w;
      return { rowid: r.rid, weight };
    });
    out.sort((x, y) => y.weight - x.weight || x.rowid - y.rowid);
    return out.slice(0, limit);
  };

  const topRows = (floor: number, top: number, limit: number): CoverageHit[] => {
    const BUCKETS = 256;
    const counts = new Int32Array(BUCKETS);
    const bucket = (w: number): number => Math.min(BUCKETS - 1, Math.floor((w / top) * BUCKETS));
    for (let r = 0; r < acc.length; r++) if (acc[r] >= floor) counts[bucket(acc[r])]++;
    let cut = BUCKETS - 1;
    for (let seen = 0; cut > 0; cut--) {
      seen += counts[cut];
      if (seen >= limit) break;
    }
    const out: CoverageHit[] = [];
    for (let r = 0; r < acc.length; r++) if (acc[r] >= floor && bucket(acc[r]) >= cut) out.push({ rowid: r, weight: acc[r] });
    out.sort((x, y) => y.weight - x.weight || x.rowid - y.rowid);
    return out.slice(0, limit);
  };
  const weights = (tokens: string[]): number[] => {
    refresh();
    words();
    const n = Math.max(1, size.rows);
    // A word the library does not hold is a typo of some word, more likely a rare one.
    const raw = tokens.map((t) => Math.log(1 + n / (docs.get(t) ?? Math.max(1, n / 2000))));
    const mean = raw.reduce((a, b) => a + b, 0) / Math.max(1, raw.length) || 1;
    return raw.map((x) => Math.min(2.5, Math.max(0.3, x / mean)));
  };

  // A paraphrase can miss the normal coverage floor when several
  // remembered words differ. Combine only the rarer posting lists.
  // Never broaden a story clue to arbitrary edits or an open prefix.
  const story = (tokens: string[], scan: boolean): StoryCandidates => {
    refresh();
    words();
    const terms = new Map<string, StoryTerm>();
    const n = size.rows;
    // A single word cannot reach the passage threshold by itself.
    // Terms appearing in over ~5% of the collection are too common.
    const rarity = (word: string): number => Math.min(9, Math.log(1 + n / (docs.get(word) ?? 1))) - 1;
    const clues: string[] = [];
    for (const token of new Set(tokens)) {
      if (token.length < 3 || rarity(token) < 2 || clues.some(t => stemsPair(token, t))) continue;
      clues.push(token);
      const forms = [token, ...variants(token, docs.get(token) ?? 0).map(v => v.term).filter(t => stemsPair(token, t))];
      for (const word of forms) {
        if (!docs.has(word) || rarity(word) < 2) continue;
        const weight = Math.min(rarity(token), rarity(word)) * (word === token ? 1 : 0.9);
        if (weight > (terms.get(word)?.weight ?? 0)) terms.set(word, { token, weight, order: clues.length });
      }
    }
    const strongest = new Map<string, number>();
    for (const { token, weight } of terms.values()) {
      strongest.set(token, Math.max(weight, strongest.get(token) ?? 0));
    }
    const possible = [...strongest.values()].reduce((sum, w) => sum + w, 0);
    if (strongest.size < 2 || possible < MIN_STORY_WEIGHT) {
      return { terms: new Map(), ids: [], context: [], possible };
    }
    if (scan) return { terms, ids: [], context: [], possible };
    // The first gate has finished. Reuse its arrays and cached lists.
    // Group forms together and count the best spelling of a term once.
    clearScores();
    // One bit per distinct clue (at most 30 query tokens). Multiple endings
    // share a bit. Only revisit rows touched by one of these short lists.
    if (masks.length !== acc.length) masks = new Uint32Array(acc.length);
    else masks.fill(0);
    const touched: number[] = [];
    const weights: number[] = [];
    let previous = '';
    const ids: number[] = [];
    const ordered = [...terms].sort(([,a], [,b]) => (a.token < b.token ? -1 : a.token > b.token ? 1 : b.weight - a.weight));
    for (const [word, { token, weight }] of ordered) {
      if (token !== previous) { stamp++; weights.push(weight); }
      previous = token;
      for (const id of list(ftsTerm(word, false))) {
        if (mark[id] === stamp) continue;
        mark[id] = stamp;
        if (!masks[id]) touched.push(id);
        masks[id] |= 1 << (weights.length - 1);
        const before = acc[id];
        acc[id] += weight;
        if (before < MIN_STORY_WEIGHT && acc[id] >= MIN_STORY_WEIGHT) ids.push(id);
      }
    }
    ids.sort((a,b) => acc[b] - acc[a] || a - b);
    // Bound the second text fetch. The remaining ties after 40 rows
    // stay in rowid order, as in the initial coverage gate.
    starts ??= JSON.parse((firstRows.get() as { rows: string }).rows) as number[];
    return { terms, possible, ids: ids.slice(0, 40), context: contextIds(touched, masks, weights, starts) };
  };

  return { find, story, weights, corrections, openEnded, count: () => { refresh(); return size.rows; } };
}
