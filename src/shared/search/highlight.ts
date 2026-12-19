import { foldCompoundNames } from './verseScore';
import { matchDist, matchTol, norm, stemsPair } from './fuzzy';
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

// What a reader expects to see bold: the word they typed, a longer word that starts with
// it, or another form of it. Not a neighbour within edit distance ("trust" for "trump").
const isWholeHit = (w: string, t: string): boolean => w === t || stemsPair(t, w);
const isPlainHit = (w: string, t: string): boolean =>
  isWholeHit(w, t) || (w.length > t.length && w.startsWith(t) && (t.length >= 3 || /^[0-9]+$/.test(t)));

export interface HighlightOpts {
  /** Bold only plain hits (the word, a word starting with it, an inflection). A typo match
   * is bolded only for a token with no plain hit anywhere in the text, so a misspelt query
   * still shows what it found. */
  strict?: boolean;
  /** Fold archaic wording ("thy" for "your") on both sides, as the verse scorer does.
   * Off for Message quotes, whose scorer matches the words as written. */
  modern?: boolean;
  /** With `strict`: a token the text holds as a whole word bolds only that word and its
   * other endings, not every longer word that starts with it ("the" leaves "there" and
   * "them" alone). A token cut short ("lov") still bolds the word it starts. This is the
   * verse search's own rule for a finished word, so the bold is what was found. */
  whole?: boolean;
}

/** Split `text` into runs, marking the words a query token matches (exact / anchored
 * prefix / within edit tolerance). Adjacent runs with the same flag are merged.
 *
 * The word regex treats a letter–dash–letter run as one word — the bundled KJV writes
 * some compound proper nouns with an en dash ("Beth–lehem") — and each candidate word is
 * folded through `foldCompoundNames` before matching, so "Beth–lehem" bolds as a whole for
 * the query "bethlehem" instead of splitting into two unmatchable halves. */
export function highlightTokens(text: string, qts: string[], { modern = true, strict = false, whole = false }: HighlightOpts = {}): HighlightSeg[] {
  if (!qts.length) return [{ text, hit: false }];
  if (modern) qts = qts.map(modernWord);
  if (strict) {
    const words = [...text.matchAll(WORD_RE)].map((m) => norm(foldCompoundNames(m[0]))).map((w) => (modern ? modernWord(w) : w));
    const plain = qts.filter((t) => words.some((w) => isPlainHit(w, t)));
    const fuzzy = qts.filter((t) => !plain.includes(t));
    const held = whole ? plain.filter((t) => words.some((w) => isWholeHit(w, t))) : [];
    const hit = (w: string): boolean => {
      const m = modern ? modernWord(w) : w;
      return plain.some((t) => (held.includes(t) ? isWholeHit(m, t) : isPlainHit(m, t))) || isHit(w, fuzzy, modern);
    };
    // In a query of several words the small ones ("of", "the") are in every sentence.
    // Bold one only beside another bold word, so the phrase reads as a phrase and the
    // rest of a long paragraph is not peppered with bold.
    const small = (w: string): boolean => qts.length > 1 && w.length <= 3 && !/^[0-9]+$/.test(w);
    return segments(text, hit, small);
  }
  return segments(text, (w) => isHit(w, qts, modern));
}

function segments(text: string, hit: (w: string) => boolean, needsNeighbour?: (w: string) => boolean): HighlightSeg[] {
  const words = [...text.matchAll(WORD_RE)].map((m) => {
    const w = norm(foldCompoundNames(m[0]));
    return { raw: m[0], start: m.index ?? 0, w, hit: w !== '' && hit(w) };
  });
  const keep = words.map((x, k) => x.hit && (!needsNeighbour?.(x.w) || !!words[k - 1]?.hit || !!words[k + 1]?.hit));
  const out: HighlightSeg[] = [];
  const push = (t: string, hit: boolean): void => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.hit === hit) last.text += t;
    else out.push({ text: t, hit });
  };
  let i = 0;
  words.forEach((x, k) => {
    push(text.slice(i, x.start), false);
    push(x.raw, keep[k]);
    i = x.start + x.raw.length;
  });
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
  // Centre on the place where the most query words sit together, counting a word that
  // STARTS with a token. A paragraph has "of" in its first line; the phrase the operator
  // typed is further down. A near-miss within edit tolerance ("trust" for "trump") is used
  // only when no word starts with any token.
  const hits: { at: number; k: number; t: number }[] = [];
  let fuzzyAt = -1;
  let k = 0;
  for (const m of text.matchAll(WORD_RE)) {
    const w = norm(foldCompoundNames(m[0]));
    if (w === '') continue;
    k++;
    const word = modern ? modernWord(w) : w;
    const t = tokens.findIndex((tok) => word.startsWith(tok));
    if (t !== -1) hits.push({ at: m.index ?? 0, k, t });
    else if (fuzzyAt === -1 && isHit(w, tokens, modern)) fuzzyAt = m.index ?? 0;
  }
  let at = fuzzyAt;
  let best = 0;
  const span = tokens.length + 3;
  hits.forEach((h, i) => {
    const seen = new Set<number>();
    for (let j = i; j < hits.length && hits[j].k - h.k < span; j++) seen.add(hits[j].t);
    if (seen.size > best) {
      best = seen.size;
      at = h.at;
    }
  });
  if (at <= lead) return text;
  const from = text.indexOf(' ', at - lead);
  const cut = from === -1 || from >= at ? at : from + 1;
  return `… ${text.slice(cut)}`;
}
