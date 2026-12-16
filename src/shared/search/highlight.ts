import { foldCompoundNames } from './verseScore';
import { matchDist, matchTol, norm } from './fuzzy';
import { modernWord } from './wording';

export interface HighlightSeg { text: string; hit: boolean }

// "Does this word count for any query token" — the same asymmetric `matchDist` the scorer
// uses (prefix anchored on the TOKEN), so what is bold is exactly what scored.
// Both sides go through `modernWord` first, as the verse scorer does: a query for "your
// neighbor" bolds "thy neighbour".
const isHit = (w: string, qts: string[], modern = true): boolean => {
  const m = modern ? modernWord(w) : w;
  return qts.some((t) => matchDist(t, m) <= matchTol(t.length));
};

const WORD_RE = /[A-Za-z0-9'’`]+(?:[–—-][A-Za-z0-9'’`]+)*/g;

export interface HighlightOpts {
  /** Fold archaic wording ("thy" for "your") on both sides, as the verse scorer does.
   * Off for Message quotes, whose scorer matches the words as written. */
  modern?: boolean;
}

/** Split `text` into runs, marking the words a query token matches (exact / anchored
 * prefix / within edit tolerance). Adjacent runs with the same flag are merged.
 *
 * The word regex treats a letter–dash–letter run as one word — the bundled KJV writes
 * some compound proper nouns with an en dash ("Beth–lehem") — and each candidate word is
 * folded through `foldCompoundNames` before matching, so "Beth–lehem" bolds as a whole for
 * the query "bethlehem" instead of splitting into two unmatchable halves. */
export function highlightTokens(text: string, qts: string[], { modern = true }: HighlightOpts = {}): HighlightSeg[] {
  if (!qts.length) return [{ text, hit: false }];
  if (modern) qts = qts.map(modernWord);
  const out: HighlightSeg[] = [];
  const push = (t: string, hit: boolean): void => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.hit === hit) last.text += t;
    else out.push({ text: t, hit });
  };
  let i = 0;
  for (const m of text.matchAll(WORD_RE)) {
    const start = m.index ?? 0;
    push(text.slice(i, start), false);
    const w = norm(foldCompoundNames(m[0]));
    push(m[0], w !== '' && isHit(w, qts, modern));
    i = start + m[0].length;
  }
  push(text.slice(i), false);
  return out;
}

/** A result row's preview of a long text: the text from a few words before its first
 * matching word, with a leading ellipsis when the start was cut. A sermon paragraph can run
 * to hundreds of words while a rail row shows two lines, so a preview that always starts at
 * the paragraph's first word usually hides the very words the operator searched for.
 *
 * Cuts only at a word boundary and never past `lead` characters before the hit; a hit
 * already inside the first `lead` characters leaves the text whole. */
export function snippetAround(text: string, qts: string[], lead = 36, opts: HighlightOpts = {}): string {
  if (!qts.length) return text;
  const modern = opts.modern ?? true;
  const tokens = modern ? qts.map(modernWord) : qts;
  // The first word that STARTS with a query token wins over an earlier near-miss: the
  // scorer's edit tolerance lets "trust" count for "trump", and a preview centred on the
  // near-miss would hide the word the operator actually typed further down.
  let fuzzyAt = -1;
  let at = -1;
  for (const m of text.matchAll(WORD_RE)) {
    const w = norm(foldCompoundNames(m[0]));
    if (w === '') continue;
    const word = modern ? modernWord(w) : w;
    if (tokens.some((t) => word.startsWith(t))) {
      at = m.index ?? 0;
      break;
    }
    if (fuzzyAt === -1 && isHit(w, tokens, modern)) fuzzyAt = m.index ?? 0;
  }
  if (at === -1) at = fuzzyAt;
  if (at <= lead) return text;
  const from = text.indexOf(' ', at - lead);
  const cut = from === -1 || from >= at ? at : from + 1;
  return `… ${text.slice(cut)}`;
}
