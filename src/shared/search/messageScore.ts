import { matchTol, norm, textSignals, type FuzzMemo, type WordFuzz } from './fuzzy';
import { alternateWording, messageDistance, rawWordStart, tapeLookup } from './messageQuery';

export interface TapeRow { id: string; tapeNo: string; title: string; date: string }
export interface QuoteRow { msgId: string; tapeNo: string; title: string; ord: number; label: string; text: string; matchStart?: number; matchWords?: string[] }
/** A candidate as the repo hands it to the scorer: with the index's normalised text. */
export type QuoteCandidate = QuoteRow & { ntext?: string }

// A tape's title and number, normalised once per row object: the search ranks every tape
// in the library on each keystroke, and the repo hands it the same rows until the library
// changes.
interface TapeText { words: string[]; no: string; title: string; date: string }
const tapeTexts = new WeakMap<object, TapeText>();
type Tape = { tapeNo: string; title: string; date?: string };
function tapeText(tape: Tape): TapeText {
  let t = tapeTexts.get(tape);
  if (!t) {
    const title = norm(tape.title);
    t = { words: title.split(' '), no: norm(tape.tapeNo).replaceAll(' ', ''), title, date: norm(tape.date ?? '') };
    tapeTexts.set(tape, t);
  }
  return t;
}

// Precompute the query once, then reuse word distances across the entire title list.
function tapeScorer(query: string): (tape: Tape) => number {
  const q = norm(query);
  const lookup = tapeLookup(query);
  const number = lookup?.number ?? (/^\d{1,2}(?: ?\d{1,4})?$/.test(q) ? q.replace(' ', '') : '');
  const tokens = (lookup ? norm(lookup.rest) : q).split(' ').filter(Boolean);
  const memo = new Map<string, number[]>();
  return (tape) => {
    const { title, words, no, date } = tapeText(tape);
    if (title === q) return 1000;
    if (number && no.startsWith(number) && !lookup?.rest) return no === number ? 1200 : 1100 - no.length;
    if (lookup && !no.startsWith(number)) return 0;
    if (number && !lookup && !title.includes(q) && !date.endsWith(' ' + q)) {
      return !q.includes(' ') && no.slice(2).startsWith(number) ? 500 : 0;
    }
    if (date && (date === q || (date.endsWith(' ' + q) && /^19\d\d$/.test(q)))) return 950;
    if (!tokens.length) return 0;
    const pos = (' ' + title).indexOf(' ' + q);
    if (pos >= 0) return 800 - Math.min(100, pos);
    if (tokens.length > words.length + 1) return 0;
    let cost = 0;
    let last = -1;
    for (let j = 0; j < tokens.length; j++) {
      const token = tokens[j];
      if (/\d/.test(token) && (no.startsWith(token) || no.slice(2).startsWith(token))) continue;
      let best = 99;
      let at = -1;
      for (let k = 0; k < words.length; k++) {
        const word = words[k];
        let distances = memo.get(word);
        if (!distances) {
          distances = tokens.map((t, i) => i === tokens.length - 1 && word.startsWith(t) ? (t === word ? 0 : 1) : messageDistance(t, word));
          memo.set(word, distances);
        }
        if (distances[j] < best) { best = distances[j]; at = k; }
        if (!best) break;
      }
      if (best > matchTol(token.length)) return 0;
      cost += best * 8 + (at <= last ? 4 : 0);
      last = at;
    }
    return Math.max(1, 500 - cost);
  };
}

export function scoreTape(query: string, tape: Tape): number {
  return norm(query) ? tapeScorer(query)(tape) : 0;
}

// Order by score, then deterministically (shorter title, then title, then tape number)
// so a score plateau never falls through to insertion order (BUG-002 class).
export function rankTapes(query: string, tapes: TapeRow[]): TapeRow[] {
  if (!norm(query)) return [];
  const score = tapeScorer(query);
  return tapes
    .map((t) => ({ t, s: score(t) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => {
      if (b.s !== a.s) return b.s - a.s;
      if (a.t.title.length !== b.t.title.length) return a.t.title.length - b.t.title.length;
      if (a.t.title !== b.t.title) return a.t.title < b.t.title ? -1 : 1;
      return a.t.tapeNo < b.t.tapeNo ? -1 : a.t.tapeNo > b.t.tapeNo ? 1 : 0;
    })
    .map((x) => x.t);
}

// Only the paragraph can match a quote. Including the title in a scoped
// search silently matched every paragraph of the selected tape.
function messageWord(word: string, tokens: string[]): WordFuzz | null {
  let f: WordFuzz | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    // A different initial rules out prefixes and common stems. Reject
    // impossible edit lengths before doing spelling work for every word.
    if (t[0] !== word[0] && (t.length < 3 || Math.abs(t.length - word.length) > matchTol(t.length))) continue;
    // Inside a longer phrase a dropped final letter ("it" for "its") can
    // bridge adjacent words, but never count as a solid anchor by itself.
    const d = t.length === 2 && word.length === 3 && word.startsWith(t) && tokens.length >= 3
      ? 1 : messageDistance(t, word);
    if (d > matchTol(t.length)) continue;
    f ??= { mask: 0, near: 0, exact: 0, solid: 0, plain: 0, dist: new Array(tokens.length).fill(99) };
    f.dist[i] = d;
    f.mask |= 1 << i;
    if (d === 0) f.exact |= 1 << i;
    if (d <= 1) f.near |= 1 << i;
    if (word.length >= t.length || (word.length >= 4 && d <= 1)) f.solid |= 1 << i;
  }
  return f;
}

interface WordPair {
  start: number
  end: number
  distance: number
}
export interface QuoteScore {
  score: number
  phrase: number
  tf: number
  dist: number
  pair?: WordPair
}
const NO_SCORE: QuoteScore = { score: 0, phrase: 0, tf: 0, dist: 0 };

// For two remembered words, BM25 cannot tell a missing word from a
// paragraph break. Compare only each term's best spelling, so a nearby
// sound-alike cannot stand in for a literal word elsewhere in the paragraph.
function closestPair(body: string[], memo: FuzzMemo, best: number[]): WordPair | undefined {
  let first = -Infinity
  let second = -Infinity
  let start = 0
  let end = 0
  let distance = 7
  for (let i = 0; i < body.length; i++) {
    const f = memo.get(body[i])
    if (!f) continue
    const a = f.dist[0] === best[0]
    const b = f.dist[1] === best[1]
    // Reversed words still count, at the cost of two intervening words.
    if (b && i - first < distance) {
      distance = i - first
      start = first
      end = i
    }
    if (a && i - second + 2 < distance) {
      distance = i - second + 2
      start = second
      end = i
    }
    if (a) first = i
    if (b) second = i
  }
  return end ? { start, end, distance } : undefined
}

// Let BM25 order the close matches. The exact size of a small gap
// is weak evidence when the operator omitted the intervening words.
function proximity(pair?: WordPair): number {
  return !pair ? 0 : pair.distance <= 5 ? 2 : 1
}

export function scoreQuote(query: string, row: { title: string; tapeNo: string; text: string; ntext?: string }, allowMiss = 0, memo?: FuzzMemo): QuoteScore {
  const q = norm(query);
  if (!q) return NO_SCORE;
  const qts = q.split(' ');
  const body = (row.ntext ?? norm(row.text)).split(' ');
  memo ??= new Map();
  for (const word of body) if (!memo.has(word)) memo.set(word, messageWord(word, qts));
  const { matched, tf, phrase, dist, strongSolid, bestDist } = textSignals([body], qts, memo);
  if (matched < qts.length) {
    if (!allowMiss || qts.length < 3 || matched < qts.length - allowMiss || strongSolid < 2) return NO_SCORE;
  }
  if (qts.length === 2 && qts.every(t => t.length >= 3)) {
    const pair = closestPair(body, memo, bestDist);
    // The fuzzy phrase may use a worse spelling elsewhere in the
    // paragraph. Only the best spellings can claim adjacency.
    return { score: 300 + matched * 12, phrase: pair?.distance === 1 ? 2 : 1, tf, dist, pair };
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
//   - alignment: a close run in order, allowing an interruption or transposition;
//   - phrase: the longest run of typed words found one after another.
// A word-perfect phrase scores highest, so exact quotes still come first. Scoring one
// stretch, not the whole paragraph, is what keeps a tape transcribed as a single
// 4,000-word paragraph (it holds every word somewhere) from topping every search.
export interface LooseScore { score: number; matched: number; pairs: number; dist: number; words: number; start?: number }
const NO_LOOSE: LooseScore = { score: 0, matched: 0, pairs: 0, dist: 0, words: 0 };
/** Tokens beyond this take no part in the stretch (bitmask width, as in textSignals). */
const LOOSE_MAX_TOKENS = 30;
const ALIGNMENT_MARGIN = 3;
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

function literalMatch(text: string, tokens: string[], alt = alternateWording(tokens)): { tier: number; start: number; words: string[] } | null {
  const padded = ' ' + text + ' ';
  for (const terms of [tokens, alt]) {
    if (!terms) continue;
    const needle = ' ' + terms.join(' ');
    let at = padded.indexOf(needle + ' ');
    const exact = at >= 0;
    if (!exact && terms[terms.length - 1].length >= 3) at = padded.indexOf(needle);
    if (at < 0) continue;
    const start = at ? text.slice(0, at).split(' ').length - 1 : 0;
    return { tier: terms === tokens ? (exact ? 3 : 2) : 1, start, words: text.slice(at).split(' ', terms.length) };
  }
  return null;
}

// Compute original offsets only for the dozen rows crossing IPC. For approximate
// matches choose the tightest group of best spellings inside the winning window.
function located(row: QuoteCandidate, tokens: string[], memo: FuzzMemo, start = 0, pair?: WordPair): QuoteRow {
  const text = row.ntext ?? norm(row.text);
  const literal = literalMatch(text, tokens);
  if (literal) return { ...row, matchStart: rawWordStart(row.text, literal.start), matchWords: literal.words };
  const words = text.split(' ');
  if (pair) return { ...row, matchStart: rawWordStart(row.text, pair.start), matchWords: [words[pair.start], words[pair.end]] };
  // Include a trailing clue just beyond the coverage window. Only
  // move back for a missing first word. An earlier repetition on a
  // different screen must not steal the cue from the winning window.
  const end = tokens.length < 3 ? words.length : Math.min(words.length, start + tokens.length * 2 + 4 + ALIGNMENT_MARGIN);
  if (start && !words.slice(start, end).includes(tokens[0])) {
    const from = Math.max(0, start - ALIGNMENT_MARGIN);
    const earlier = words.slice(from, start).lastIndexOf(tokens[0]);
    if (earlier >= 0) start = from + earlier;
  }
  const hits: number[] = [];
  const best = tokens.map(() => 99);
  for (let i = start; i < end; i++) {
    const f = memo.get(words[i]);
    if (f) for (let j = 0; j < tokens.length; j++) best[j] = Math.min(best[j], f.dist[j]);
  }
  for (let i = start; i < end; i++) {
    const f = memo.get(words[i]);
    if (!f) continue;
    let mask = 0;
    for (let j = 0; j < tokens.length; j++) if (best[j] < 99 && f.dist[j] === best[j]) mask |= 1 << j;
    if (mask) hits.push(i);
  }
  let high = -1;
  let at = start;
  for (const hit of hits) {
    let seen = 0;
    let score = 0;
    // Give an interrupted repetition the same three extra words as
    // the screen picker, so its final clue can break a tie.
    for (let i = hit; i < Math.min(end, hit + tokens.length + ALIGNMENT_MARGIN); i++) {
      const f = memo.get(words[i]);
      if (!f) continue;
      const fresh = f.mask & ~seen;
      if (fresh) score += (fresh & f.exact ? 2 : 1) / (1 + (i - hit) * 0.1);
      seen |= fresh;
    }
    if (score > high) { high = score; at = hit; }
  }
  return { ...row, matchStart: rawWordStart(row.text, at), matchWords: [...new Set(hits.map(h => words[h]))] };
}

// Weighted local alignment. A typed word can be missing or substituted
// without earning credit. Extra words in the passage cost more when the
// operator also remembers short connecting words. Sparse keywords can
// span gaps freely. Three rows suffice for an adjacent word swap.
function alignment(
  tokens: string[],
  weight: (j: number) => number,
  any: number[],
  exact: number[],
  near: number[],
  from: number,
  end: number
): number {
  const m = Math.min(tokens.length, LOOSE_MAX_TOKENS)
  const gap = Math.min(3, tokens.filter((t) => t.length < 4).length) * 0.1
  let older = new Float64Array(m + 1)
  let prev = new Float64Array(m + 1)
  let cur = new Float64Array(m + 1)
  let high = 0
  for (let k = from; k < end; k++) {
    for (let j = 0; j < m; j++) {
      const bit = 1 << j
      const credit =
        exact[k] & bit ? 1 : near[k] & bit ? NEAR_CREDIT : any[k] & bit ? FAR_CREDIT : 0
      let score = Math.max(cur[j], prev[j + 1] - gap, prev[j] + weight(j) * credit)
      if (k > from && j > 0 && exact[k - 1] & bit && exact[k] & (bit >> 1)) {
        score = Math.max(score, older[j - 1] + weight(j - 1) + weight(j) - 0.35)
      }
      cur[j + 1] = score
    }
    high = Math.max(high, cur[m])
    const spare = older
    older = prev
    prev = cur
    cur = spare
  }
  return high
}

export function scoreQuoteLoose(
  query: string,
  row: { title: string; tapeNo: string; text: string; ntext?: string },
  memo: FuzzMemo = new Map(),
  weights?: number[]
): LooseScore {
  const qts = norm(query).split(' ').filter(Boolean);
  return scorePassage(qts, alternateWording(qts), row, memo, weights);
}

function scorePassage(
  qts: string[], alternate: string[] | null,
  row: { text: string; ntext?: string }, memo: FuzzMemo, weights?: number[]
): LooseScore {
  const n = qts.length;
  if (n < 3) return NO_LOOSE;
  // `ntext` is the paragraph already normalised (the search index stores it that way):
  // normalising a few hundred paragraphs again was a third of a search's scoring time.
  const text = row.ntext ?? norm(row.text);
  const body = text.split(' ');
  // A verbatim match wins even if it contains only one substantial word
  // ("he is risen"). With weights capped at 2.5, even the lowest
  // literal tier must exceed (3 + 2) * 2.5 + 2 + 2 + 1 per token.
  const literal = literalMatch(text, qts, alternate);
  if (literal) return {
    score: literal.tier * 20 * n, matched: n, pairs: n - 1, dist: 0,
    words: body.length, start: literal.start
  };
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
      f = messageWord(body[k], qts);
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
  // Reward consecutive literal neighbours as well as fuzzy runs: with
  // otherwise similar phrasing, one more actual pair is evidence.
  const literalPairs = pieceSignals(exact, n, bestAt, to).pairs;
  // The coverage window can end just before the last keyword if that
  // word occurred earlier too. Include a few words either side, still
  // local even for a transcript imported as one very long paragraph.
  const from = Math.max(0, bestAt - ALIGNMENT_MARGIN);
  const end = Math.min(body.length, to + ALIGNMENT_MARGIN);
  const aligned = alignment(qts, w, any, exact, near, from, end);
  // Balance the longest fuzzy run against coverage. A familiar refrain
  // alone should not drown out a distinctive word just beyond it.
  const score = 3 * aligned + 2 * (best + pairs + phrase) + literalPairs + Math.min(bridges, n - 1 - pairs);
  return { start: bestAt, score, matched: held, pairs, dist, words: body.length };
}

/** The forgiving ranking for a query of three or more words (see scoreQuoteLoose).
 *  `weights` is one number per query token, about 1 on average, more for a rarer word. */
export function rankQuotesLoose(query: string, rows: QuoteCandidate[], rel?: Map<string, number>, limit = QUOTE_ROWS, weights?: number[]): QuoteRow[] {
  return rankQuotePassages(query, rows, rel, limit, weights).quotes;
}

export function rankQuotePassages(query: string, rows: QuoteCandidate[], rel?: Map<string, number>, limit = QUOTE_ROWS, weights?: number[]): { quotes: QuoteRow[]; strength: number } {
  const tokens = norm(query).split(' ');
  const memo: FuzzMemo = new Map();
  const alternate = alternateWording(tokens);
  const best = rows
    .map((r) => ({ r, s: scorePassage(tokens, alternate, r, memo, weights), rel: rel?.get(`${r.msgId}:${r.ord}`) ?? 0 }))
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
    .slice(0, limit);
  return {
    quotes: best.map(x => located(x.r, tokens, memo, x.s.start)),
    strength: (best[0]?.s.score ?? 0) / tokens.length
  };
}

export function rankQuotes(
  query: string,
  rows: QuoteCandidate[],
  rel?: Map<string, number>,
  { allowMiss = 0, limit = QUOTE_ROWS }: { allowMiss?: number; limit?: number } = {}
): QuoteRow[] {
  const q = norm(query);
  if (!q) return [];
  const tokens = q.split(' ');
  const alt = alternateWording(tokens);
  const memo: FuzzMemo = new Map();
  return rows
    .map((r) => ({
      r,
      s: scoreQuote(query, r, allowMiss, memo),
      literal: literalMatch(r.ntext ?? norm(r.text), tokens, alt)?.tier ?? 0,
      rel: rel?.get(`${r.msgId}:${r.ord}`) ?? 0
    }))
    .filter((x) => x.literal || x.s.score > 0)
    .sort((a, b) => {
      if (b.literal !== a.literal) return b.literal - a.literal;
      if (b.s.score !== a.s.score) return b.s.score - a.s.score;
      if (b.s.phrase !== a.s.phrase) return b.s.phrase - a.s.phrase;
      // Exact words before prefixes before typo matches: "trump" finds the trump before
      // the trumpets, and neither is buried under "trust".
      if (a.s.dist !== b.s.dist) return a.s.dist - b.s.dist;
      const difference = proximity(b.s.pair) - proximity(a.s.pair);
      if (difference) return difference;
      if (b.rel !== a.rel) return b.rel - a.rel;
      if (b.s.tf !== a.s.tf) return b.s.tf - a.s.tf;
      if (a.r.tapeNo !== b.r.tapeNo) return a.r.tapeNo < b.r.tapeNo ? -1 : 1;
      return a.r.ord - b.r.ord;
    })
    .slice(0, limit)
    .map((x) => located(x.r, tokens, memo, 0, x.s.pair));
}
