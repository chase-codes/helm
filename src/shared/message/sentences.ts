/** A run of whole sentences inside one paragraph, by sentence index, both ends inclusive.
 * What "show only this part of the quote" stores: indices survive a re-render and a trip
 * through the schedule's `ref_json`, where character offsets would silently drift if a
 * transcript were re-imported with different spacing. */
export interface QuotePart { from: number; to: number }

// Titles that end in a full stop without ending a sentence. Transcripts cite scripture as
// "St. John 3:16" and name people as "Bro. Neville"; splitting there would hand the
// operator a "sentence" that is half a name.
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'bro', 'sis', 'rev', 'sr', 'jr', 'vs', 'etc', 'no', 'vol', 'gen', 'col', 'capt'
]);

/** Split a paragraph into sentences. Each piece is a trimmed substring of `text`, in
 * order, and together they hold every non-space character: nothing is dropped or
 * rewritten, so joining a full range with single spaces reads as the paragraph did.
 *
 * A sentence ends at `.`, `!` or `?` (plus any closing quote or bracket) followed by
 * whitespace, unless the word before the full stop is a known abbreviation or a single
 * capital (an initial, "William M. Branham"). */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  const re = /[.!?]+["'”’)\]]*\s+/g;
  let start = 0;
  for (const m of text.matchAll(re)) {
    const end = (m.index ?? 0) + m[0].length;
    if (m[0].startsWith('.') && !m[0].startsWith('..')) {
      const before = text.slice(start, m.index ?? 0);
      const word = /([A-Za-z]+)$/.exec(before)?.[1] ?? '';
      if (ABBREVIATIONS.has(word.toLowerCase()) || /^[A-Z]$/.test(word)) continue;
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
 * names a real sub-range (missing, inverted, or covering the whole paragraph, which is the
 * same as no part at all). */
export function clampPart(part: QuotePart | null | undefined, count: number): QuotePart | null {
  if (!part || count <= 1) return null;
  const from = Math.max(0, Math.min(Math.trunc(part.from), count - 1));
  const to = Math.max(from, Math.min(Math.trunc(part.to), count - 1));
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  if (from === 0 && to === count - 1) return null;
  return { from, to };
}

/** The text a part puts on screen: its sentences, with an ellipsis on each side that was
 * cut so the congregation can see the quote is an excerpt. */
export function partText(text: string, part: QuotePart | null | undefined): string {
  const sentences = splitSentences(text);
  const p = clampPart(part, sentences.length);
  if (!p) return text;
  const body = sentences.slice(p.from, p.to + 1).join(' ');
  return `${p.from > 0 ? '… ' : ''}${body}${p.to < sentences.length - 1 ? ' …' : ''}`;
}

/** Shift-click's range: from the anchor sentence to the clicked one, in reading order. */
export function partBetween(anchor: number, clicked: number): QuotePart {
  return { from: Math.min(anchor, clicked), to: Math.max(anchor, clicked) };
}

export const samePart = (a: QuotePart | null | undefined, b: QuotePart | null | undefined): boolean =>
  (a?.from ?? -1) === (b?.from ?? -1) && (a?.to ?? -1) === (b?.to ?? -1);
