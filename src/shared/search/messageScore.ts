import { fuzzWord, norm, textSignals, type FuzzMemo } from './fuzzy';

export interface TapeRow { id: string; tapeNo: string; title: string; date: string }
export interface QuoteRow { msgId: string; tapeNo: string; title: string; ord: number; label: string; text: string }
/** A candidate as the repo hands it to the scorer: with the index's normalised text. */
export type QuoteCandidate = QuoteRow & { ntext?: string }

// A tape's title and number, normalised once per row object: the search ranks every tape
// in the library on each keystroke, and the repo hands it the same rows until the library
// changes.
interface TapeText { words: string[]; noParts: string[]; no: string; title: string }
const tapeTexts = new WeakMap<object, TapeText>();
function tapeText(tape: { tapeNo: string; title: string }): TapeText {
  let t = tapeTexts.get(tape);
  if (!t) {
    const no = norm(tape.tapeNo);
    t = { words: norm(`${tape.title} ${tape.tapeNo}`).split(' ').filter(Boolean), noParts: no.split(' ').filter(Boolean), no, title: norm(tape.title) };
    tapeTexts.set(tape, t);
  }
  return t;
}

export function scoreTape(query: string, tape: { tapeNo: string; title: string }, memo?: FuzzMemo): number {
  const q = norm(query);
  if (!q) return 0;
  const qts = q.split(' ');
  const { words, noParts, no, title } = tapeText(tape);
  const { matched } = textSignals([words], qts, memo);
  if (matched < qts.length) return 0;
  // A typed tape number is a lookup, not a fuzzy search: every token holding a digit must
  // start one of the tape number's own parts ("65-1204" must not admit 64-1209), and a
  // query that IS the tape number outranks everything else.
  const digitTokens = qts.filter((t) => /[0-9]/.test(t));
  if (digitTokens.some((t) => !noParts.some((w) => w.startsWith(t)) && !words.includes(t))) return 0;
  if (no === q) return 1200;
  if (digitTokens.length === qts.length && no.startsWith(q)) return 1100 - (no.length - q.length);
  return title === q ? 1000 : title.includes(q) ? 800 - title.indexOf(q) : 400 + matched * 12;
}

// Order by score, then deterministically (shorter title, then title, then tape number)
// so a score plateau never falls through to insertion order (BUG-002 class).
export function rankTapes(query: string, tapes: TapeRow[]): TapeRow[] {
  if (!norm(query)) return [];
  const memo: FuzzMemo = new Map();
  return tapes
    .map((t) => ({ t, s: scoreTape(query, t, memo) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => {
      if (b.s !== a.s) return b.s - a.s;
      if (a.t.title.length !== b.t.title.length) return a.t.title.length - b.t.title.length;
      if (a.t.title !== b.t.title) return a.t.title < b.t.title ? -1 : 1;
      return a.t.tapeNo < b.t.tapeNo ? -1 : a.t.tapeNo > b.t.tapeNo ? 1 : 0;
    })
    .map((x) => x.t);
}

// Flat primary score (a quote either matches every query token or is out) plus the
// relevance sub-signals that order the plateau (#53): phrase adjacency, how exact the
// matches are, bm25 from paragraph_fts when the repo provides it, then exact term
// frequency. The title/tapeNo head is a separate segment so a phrase run never bridges it
// into the paragraph text.
//
// `allowMiss` is the CLOSE-match tier for a half-remembered quote: on a query of three or
// more words, a paragraph may miss that many of them, as long as two solid words of 3+
// letters still hold it up (the rule the verse search uses, so "the eagle stirreth her
// bed" with one word wrong still finds the paragraph instead of nothing).
export interface QuoteScore { score: number; phrase: number; tf: number; dist: number }
const NO_SCORE: QuoteScore = { score: 0, phrase: 0, tf: 0, dist: 0 };

export function scoreQuote(query: string, row: { title: string; tapeNo: string; text: string }, allowMiss = 0, memo?: FuzzMemo): QuoteScore {
  const q = norm(query);
  if (!q) return NO_SCORE;
  const qts = q.split(' ');
  const head = norm(`${row.title} ${row.tapeNo}`).split(' ').filter(Boolean);
  const body = norm(row.text).split(' ').filter(Boolean);
  const { matched, tf, phrase, dist, strongSolid } = textSignals([head, body], qts, memo);
  if (matched < qts.length) {
    if (!allowMiss || qts.length < 3 || matched < qts.length - allowMiss || strongSolid < 2) return NO_SCORE;
  }
  return { score: 300 + matched * 12, phrase, tf, dist };
}

export const QUOTE_ROWS = 12;

// The FORGIVING tier for a remembered quote of three or more words (#quote-recall,
// 2026-12-18). The operator types what they heard, and it is rarely word-perfect: one word
// with the wrong ending, a typo, a word swapped or dropped, the small words left out.
// All-or-nothing scoring buried those (one wrong word found the paragraph 44% of the time
// on the full library). Here a paragraph is scored on its BEST STRETCH: the run of words,
// about twice the typed phrase long, that holds the most of it. Inside that stretch:
//   - cover: the typed words found, each weighed by how rare it is in the library (the
//     repo passes `weights`; "manifestation" says more than "the") and a little less when
//     it is only a close match (another ending, a typo);
//   - pairs: neighbouring typed words found within two words of each other, in order
//     (a dropped "the" between them still counts);
//   - bridges: words two apart found two apart, which spans one wrong word in the middle
//     (only as many as there are pairs missing, so a whole chain never gains from them);
//   - phrase: the longest run of typed words found one after another, weighed most.
// A word-perfect phrase scores highest, so exact quotes still come first. Scoring one
// stretch, not the whole paragraph, is what keeps a tape transcribed as a single
// 4,000-word paragraph (it holds every word somewhere) from topping every search.
export interface LooseScore { score: number; matched: number; pairs: number; dist: number; words: number }
const NO_LOOSE: LooseScore = { score: 0, matched: 0, pairs: 0, dist: 0, words: 0 };
/** Tokens beyond this take no part in the stretch (bitmask width, as in textSignals). */
const LOOSE_MAX_TOKENS = 30;
/** Credit for a typed word found only as a close match, against 1 for the word itself:
 *  another ending or the start of a longer word, then a word two letters off. */
const NEAR_CREDIT = 0.7;
const FAR_CREDIT = 0.4;

/** Neighbouring query tokens found close together, in order, in `masks[from, to)`. */
export function pieceSignals(masks: number[], n: number, from = 0, to = masks.length): { pairs: number; bridges: number; phrase: number } {
  const bit = (k: number, j: number): boolean => k < to && ((masks[k] >> j) & 1) === 1;
  const m = Math.min(n, LOOSE_MAX_TOKENS);
  let pairs = 0;
  let bridges = 0;
  let phrase = 0;
  for (let i = 0; i + 1 < m; i++) {
    for (let k = from; k < to; k++) {
      if (bit(k, i) && (bit(k + 1, i + 1) || bit(k + 2, i + 1))) {
        pairs++;
        break;
      }
    }
  }
  for (let i = 0; i + 2 < m; i++) {
    for (let k = from; k < to; k++) {
      if (bit(k, i) && bit(k + 2, i + 2) && !bit(k + 1, i + 1)) {
        bridges++;
        break;
      }
    }
  }
  // Longest run of typed words one after another: from each word that could start one.
  for (let k = from; k < to; k++) {
    if (!masks[k]) continue;
    for (let j = 0; j < m; j++) {
      if (!((masks[k] >> j) & 1)) continue;
      let run = 1;
      while (j + run < m && bit(k + run, j + run)) run++;
      if (run > phrase) phrase = run;
    }
  }
  return { pairs, bridges, phrase };
}

export function scoreQuoteLoose(
  query: string,
  row: { title: string; tapeNo: string; text: string; ntext?: string },
  memo: FuzzMemo = new Map(),
  weights?: number[]
): LooseScore {
  const qts = norm(query).split(' ').filter(Boolean);
  const n = qts.length;
  if (n < 3) return NO_LOOSE;
  // `ntext` is the paragraph already normalised (the search index stores it that way):
  // normalising a few hundred paragraphs again was a third of a search's scoring time.
  const body = (row.ntext ?? norm(row.text)).split(' ').filter(Boolean);
  const m = Math.min(n, LOOSE_MAX_TOKENS);
  const w = (j: number): number => weights?.[j] ?? 1;
  // Per word of the paragraph: which typed words it is (exactly, within one step, at all).
  const any: number[] = new Array(body.length);
  const exact: number[] = new Array(body.length);
  const near: number[] = new Array(body.length);
  let seenAny = 0;
  let seenExact = 0;
  let seenNear = 0;
  let seenSolid = 0;
  for (let k = 0; k < body.length; k++) {
    let f = memo.get(body[k]);
    if (f === undefined) {
      f = fuzzWord(body[k], qts);
      memo.set(body[k], f);
    }
    any[k] = f?.mask ?? 0;
    exact[k] = f?.exact ?? 0;
    near[k] = f?.near ?? 0;
    seenAny |= any[k];
    seenExact |= exact[k];
    seenNear |= near[k];
    seenSolid |= f?.solid ?? 0;
  }
  // Two real words (3+ letters, solidly matched) must hold the paragraph up: a 1-2 letter
  // word fuzzes into nearly anything (the rule the other scorers use).
  let solid = 0;
  let dist = 0;
  for (let j = 0; j < m; j++) {
    if (qts[j].length >= 3 && (seenSolid >> j) & 1) solid++;
    if ((seenAny >> j) & 1) dist += (seenExact >> j) & 1 ? 0 : (seenNear >> j) & 1 ? 1 : 2;
  }
  if (solid < 2) return NO_LOOSE;
  // A word that follows the typed word before it: counted into a stretch's worth, so that
  // of two stretches holding the same words, the one holding them in order is the one
  // scored (a long paragraph often has the words scattered early and the quote later).
  const follows = (k: number): number => (k > 0 && any[k] & (any[k - 1] << 1) ? 0.5 : 0);
  // The best stretch: slide a window over the paragraph, keeping how many words in it
  // match each token (exactly, and at all); its worth is the weight of the tokens it holds.
  const span = Math.min(body.length, 2 * n + 4);
  const cAny = new Array<number>(m).fill(0);
  const cExact = new Array<number>(m).fill(0);
  const cNear = new Array<number>(m).fill(0);
  let cover = 0;
  const credit = (j: number): number => w(j) * (cExact[j] ? 1 : cNear[j] ? NEAR_CREDIT : cAny[j] ? FAR_CREDIT : 0);
  const shift = (k: number, by: 1 | -1): void => {
    const a = any[k];
    if (!a) return;
    for (let j = 0; j < m; j++) {
      if (!((a >> j) & 1)) continue;
      cover -= credit(j);
      cAny[j] += by;
      if ((exact[k] >> j) & 1) cExact[j] += by;
      if ((near[k] >> j) & 1) cNear[j] += by;
      cover += credit(j);
    }
  };
  let best = -1;
  let bestWorth = -1;
  let bestAt = 0;
  let inOrder = 0;
  for (let k = 0; k < body.length; k++) {
    shift(k, 1);
    inOrder += follows(k);
    if (k >= span) {
      shift(k - span, -1);
      inOrder -= follows(k - span + 1); // its partner just left the stretch
    }
    if (cover + inOrder > bestWorth + 1e-9) {
      bestWorth = cover + inOrder;
      best = cover;
      bestAt = Math.max(0, k - span + 1);
    }
  }
  const to = Math.min(body.length, bestAt + span);
  let held = 0;
  let seen = 0;
  for (let k = bestAt; k < to; k++) seen |= any[k];
  for (let j = 0; j < m; j++) if ((seen >> j) & 1) held++;
  const { pairs, bridges, phrase } = pieceSignals(any, n, bestAt, to);
  // Most of the phrase must be there, close together, and some of it in order (or nearly
  // all of it, for the small words dropped and the rest shuffled): a paragraph that merely
  // mentions the same words is not the quote.
  const total = qts.reduce((sum, _, j) => sum + (j < m ? w(j) : 0), 0);
  if (held < Math.max(2, Math.ceil(m * 0.6)) && best < total * 0.6) return NO_LOOSE;
  if (pairs + bridges < 1 && best < total * 0.75) return NO_LOOSE;
  // The longest unbroken run weighs most, so the words as typed, in a row, always beat the
  // same words spread out with others between them.
  return { score: best + 2 * pairs + Math.min(bridges, n - 1 - pairs) + 3 * phrase, matched: held, pairs, dist, words: body.length };
}

/** The forgiving ranking for a query of three or more words (see scoreQuoteLoose).
 *  `weights` is one number per query token, about 1 on average, more for a rarer word. */
export function rankQuotesLoose(query: string, rows: QuoteCandidate[], rel?: Map<string, number>, limit = QUOTE_ROWS, weights?: number[]): QuoteRow[] {
  const memo: FuzzMemo = new Map();
  return rows
    .map((r) => ({ r, s: scoreQuoteLoose(query, r, memo, weights), rel: rel?.get(`${r.msgId}:${r.ord}`) ?? 0 }))
    .filter((x) => x.s.score > 0)
    .sort((a, b) => {
      if (Math.abs(b.s.score - a.s.score) > 1e-6) return b.s.score - a.s.score;
      if (a.s.dist !== b.s.dist) return a.s.dist - b.s.dist;
      // Equal on the words: the shorter paragraph is more nearly just the quote.
      if (a.s.words !== b.s.words) return a.s.words - b.s.words;
      if (b.rel !== a.rel) return b.rel - a.rel;
      if (a.r.tapeNo !== b.r.tapeNo) return a.r.tapeNo < b.r.tapeNo ? -1 : 1;
      return a.r.ord - b.r.ord;
    })
    .slice(0, limit)
    .map((x) => x.r);
}

export function rankQuotes(
  query: string,
  rows: QuoteRow[],
  rel?: Map<string, number>,
  { allowMiss = 0, limit = QUOTE_ROWS }: { allowMiss?: number; limit?: number } = {}
): QuoteRow[] {
  if (!norm(query)) return [];
  const memo: FuzzMemo = new Map();
  return rows
    .map((r) => ({ r, s: scoreQuote(query, r, allowMiss, memo), rel: rel?.get(`${r.msgId}:${r.ord}`) ?? 0 }))
    .filter((x) => x.s.score > 0)
    .sort((a, b) => {
      if (b.s.score !== a.s.score) return b.s.score - a.s.score;
      if (b.s.phrase !== a.s.phrase) return b.s.phrase - a.s.phrase;
      // Exact words before prefixes before typo matches: "trump" finds the trump before
      // the trumpets, and neither is buried under "trust".
      if (a.s.dist !== b.s.dist) return a.s.dist - b.s.dist;
      if (b.rel !== a.rel) return b.rel - a.rel;
      if (b.s.tf !== a.s.tf) return b.s.tf - a.s.tf;
      if (a.r.tapeNo !== b.r.tapeNo) return a.r.tapeNo < b.r.tapeNo ? -1 : 1;
      return a.r.ord - b.r.ord;
    })
    .slice(0, limit)
    .map((x) => x.r);
}
