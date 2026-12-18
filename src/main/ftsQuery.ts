// FTS5 MATCH-string construction shared by the song, quote and verse searches, so the
// three repos cannot drift on quoting or the candidate cap. Tokens arrive from `norm()`
// ([a-z0-9] only) — and since the index itself stores norm()'d text (searchIndex.ts),
// vocabulary-expanded terms are equally tame; the quote escaping stays as defense.

/** Max FTS hits taken per query: keeps a common-token query's hit list under SQLite's
 * bound-variable cap for the `IN (...)` that follows — best-ranked hits survive. */
export const FTS_CANDIDATE_LIMIT = 1000;

/** One quoted FTS5 term; `prefix` appends the `*` type-ahead operator. */
export function ftsTerm(t: string, prefix: boolean): string {
  return `"${t.replace(/"/g, '""')}"${prefix ? '*' : ''}`;
}

/** The songs/quotes candidate gate: every token as a prefix, any of them (the JS scorer
 * applies the all-tokens gate afterwards). */
export function orPrefixMatch(tokens: string[]): string {
  return tokens.map((t) => ftsTerm(t, true)).join(' OR ');
}

/** The verse candidate gate: every group must match (AND); within a group, the first
 * alternative is the typed token as a prefix and the rest are exact vocabulary terms the
 * typo expansion added. */
export function andGroupsMatch(groups: string[][]): string {
  return groups
    .map((alts) => `(${alts.map((a, i) => ftsTerm(a, i === 0)).join(' OR ')})`)
    .join(' AND ');
}

/** The verse CLOSE-match gate. A verse one word short of an N-word query still holds at
 * least two of any three of its words, so the gate is the three pairs of the three most
 * selective groups (the caller picks them — longest words) rather than N clauses of N-1
 * prefix terms each: on a nine-word query that is the difference between a few
 * milliseconds and a stalled keystroke. Coarser than the rule it serves; the scorer
 * applies "all but one" to what comes back. */
export function anyTwoOfMatch(groups: string[][]): string {
  const pairs: string[] = [];
  for (let i = 0; i < groups.length; i++)
    for (let j = i + 1; j < groups.length; j++) pairs.push(`(${andGroupsMatch([groups[i], groups[j]])})`);
  return pairs.join(' OR ');
}

/** The quote search's first gate: the typed words as one consecutive phrase, the last one
 * a prefix because it may still be being typed (`prefix` false when the caller knows it is
 * a whole word: "the" as a word start is hundreds of index terms). */
export function phrasePrefixMatch(tokens: string[], prefix = true): string {
  return `"${tokens.map((t) => t.replace(/"/g, '""')).join(' ')}"${prefix ? '*' : ''}`;
}

/** Every token present (AND); only the last is a prefix, since it is the one still being
 * typed. Exact terms keep the match set small on a large corpus, where a prefix on every
 * word of "the lord is in the house" matches most of the library. */
export function andMatch(tokens: string[], prefix = true): string {
  return tokens.map((t, i) => ftsTerm(t, prefix && i === tokens.length - 1)).join(' AND ');
}

// Words too common to anchor a phrase piece on their own: "of the" or "and i" is in most
// paragraphs of a sermon library, so a piece made only of these would rank noise first.
const PIECE_STOP = new Set(
  'a an and are as at be but by for from had has have he her him his i if in is it its me my no not of on or our she so that the them then there they this to was we were what when with you your'.split(' ')
);

/** The forgiving quote gate (see scoreQuoteLoose): any piece of the typed phrase, each pair
 * of neighbouring words that is not two common words, and each run of three, as exact
 * phrases. A remembered quote with one word wrong still holds most of its pieces, where
 * the all-words gate holds none. Null when the phrase has no usable piece. */
export function piecesMatch(tokens: string[]): string | null {
  const pieces: string[] = [];
  const q = (ws: string[]): string => `"${ws.map((t) => t.replace(/"/g, '""')).join(' ')}"`;
  for (let i = 0; i + 1 < tokens.length; i++)
    if (!PIECE_STOP.has(tokens[i]) || !PIECE_STOP.has(tokens[i + 1])) pieces.push(q(tokens.slice(i, i + 2)));
  for (let i = 0; i + 2 < tokens.length; i++) pieces.push(q(tokens.slice(i, i + 3)));
  return pieces.length ? pieces.join(' OR ') : null;
}
