import { norm, textSignals } from './fuzzy';

export interface TapeRow { id: string; tapeNo: string; title: string; date: string }
export interface QuoteRow { msgId: string; tapeNo: string; title: string; ord: number; label: string; text: string }

export function scoreTape(query: string, tape: { tapeNo: string; title: string }): number {
  const q = norm(query);
  if (!q) return 0;
  const qts = q.split(' ');
  const words = norm(`${tape.title} ${tape.tapeNo}`).split(' ').filter(Boolean);
  const { matched } = textSignals([words], qts);
  if (matched < qts.length) return 0;
  // A typed tape number is a lookup, not a fuzzy search: every token holding a digit must
  // start one of the tape number's own parts ("65-1204" must not admit 64-1209), and a
  // query that IS the tape number outranks everything else.
  const noParts = norm(tape.tapeNo).split(' ').filter(Boolean);
  const digitTokens = qts.filter((t) => /[0-9]/.test(t));
  if (digitTokens.some((t) => !noParts.some((w) => w.startsWith(t)) && !words.includes(t))) return 0;
  const no = norm(tape.tapeNo);
  if (no === q) return 1200;
  if (digitTokens.length === qts.length && no.startsWith(q)) return 1100 - (no.length - q.length);
  const title = norm(tape.title);
  return title === q ? 1000 : title.includes(q) ? 800 - title.indexOf(q) : 400 + matched * 12;
}

// Order by score, then deterministically (shorter title, then title, then tape number)
// so a score plateau never falls through to insertion order (BUG-002 class).
export function rankTapes(query: string, tapes: TapeRow[]): TapeRow[] {
  if (!norm(query)) return [];
  return tapes
    .map((t) => ({ t, s: scoreTape(query, t) }))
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

export function scoreQuote(query: string, row: { title: string; tapeNo: string; text: string }, allowMiss = 0): QuoteScore {
  const q = norm(query);
  if (!q) return NO_SCORE;
  const qts = q.split(' ');
  const head = norm(`${row.title} ${row.tapeNo}`).split(' ').filter(Boolean);
  const body = norm(row.text).split(' ').filter(Boolean);
  const { matched, tf, phrase, dist, strongSolid } = textSignals([head, body], qts);
  if (matched < qts.length) {
    if (!allowMiss || qts.length < 3 || matched < qts.length - allowMiss || strongSolid < 2) return NO_SCORE;
  }
  return { score: 300 + matched * 12, phrase, tf, dist };
}

export const QUOTE_ROWS = 12;

export function rankQuotes(
  query: string,
  rows: QuoteRow[],
  rel?: Map<string, number>,
  { allowMiss = 0, limit = QUOTE_ROWS }: { allowMiss?: number; limit?: number } = {}
): QuoteRow[] {
  if (!norm(query)) return [];
  return rows
    .map((r) => ({ r, s: scoreQuote(query, r, allowMiss), rel: rel?.get(`${r.msgId}:${r.ord}`) ?? 0 }))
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
