/** A run of whole sentences inside one paragraph, by sentence index, both ends inclusive.
 * What "show only this part of the quote" stores: indices survive a re-render and a trip
 * through the schedule's `ref_json`, where character offsets would silently drift if a
 * transcript were re-imported with different spacing. */
export interface QuotePart { from: number; to: number }

// Words that end in a full stop without ending a sentence. Transcripts cite scripture as
// "St. John 3:16" and name people as "Bro. Neville"; splitting there would hand the
// operator a "sentence" that is half a name. "Ed" is the transcriber's "[...—Ed.]".
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'bro', 'sis', 'rev', 'sr', 'jr', 'vs', 'vol', 'gen', 'col', 'capt', 'ed'
]);

/** Split a paragraph into sentences. Each piece is a trimmed substring of `text`, in
 * order, and together they hold every non-space character: nothing is dropped or
 * rewritten, so joining a full range with single spaces reads as the paragraph did.
 *
 * A sentence ends at `.`, `!`, `?` or `…` (plus any closing quote or bracket) followed by
 * whitespace and then something that can open a sentence: a capital, a quote mark or an
 * opening bracket. That one look ahead is what keeps "3 p.m. on Sunday", a trailing-off
 * "And I... well" and `"Are you sure?" he said.` whole. A full stop is also skipped after a
 * known abbreviation, an initial ("William M. Branham", but not the pronoun "I"), and a
 * bare list number ("1. Repent."). */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  const re = /[.!?…]+["'”’)\]]*\s+(?=["'“‘([]*[A-Z]|[0-9]+\.\s)/g;
  let start = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    const end = at + m[0].length;
    if (m[0].startsWith('.') && !m[0].startsWith('..')) {
      const before = text.slice(start, at);
      const word = /([A-Za-z]+)$/.exec(before)?.[1] ?? '';
      if (ABBREVIATIONS.has(word.toLowerCase()) || (/^[A-Z]$/.test(word) && word !== 'I')) continue;
      if (/^\s*[0-9]+$/.test(before)) continue;
    }
    const piece = text.slice(start, end).trim();
    if (piece) out.push(piece);
    start = end;
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

/** Clamp a stored part to the sentences the paragraph has now, or null when it no longer
 * names a real sub-range (missing, or covering the whole paragraph, which is the same as no
 * part at all). An inverted range collapses to its first sentence. */
export function clampPart(part: QuotePart | null | undefined, count: number): QuotePart | null {
  if (!part || count <= 1) return null;
  const from = Math.max(0, Math.min(Math.trunc(part.from), count - 1));
  const to = Math.max(from, Math.min(Math.trunc(part.to), count - 1));
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  if (from === 0 && to === count - 1) return null;
  return { from, to };
}

/** The text a part puts on screen: its sentences, as written. Whole sentences stand on
 * their own, so nothing is added to mark the cut; the slide's reference still names the
 * paragraph they came from. */
export function partText(text: string, part: QuotePart | null | undefined): string {
  const sentences = splitSentences(text);
  const p = clampPart(part, sentences.length);
  return p ? sentences.slice(p.from, p.to + 1).join(' ') : text;
}

/** Shift-click's range: from the anchor sentence to the clicked one, in reading order. */
export function partBetween(anchor: number, clicked: number): QuotePart {
  return { from: Math.min(anchor, clicked), to: Math.max(anchor, clicked) };
}

export const samePart = (a: QuotePart | null | undefined, b: QuotePart | null | undefined): boolean =>
  (a?.from ?? -1) === (b?.from ?? -1) && (a?.to ?? -1) === (b?.to ?? -1);
