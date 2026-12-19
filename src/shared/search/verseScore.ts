import { norm } from './fuzzy';

export interface VerseHit {
  book: string; chapter: number; verse: number; text: string;
  /** Set on a CLOSE match: the verse holds most of the query, not every word of it. Never
   * counted in `total`. See verseIndex.ts. */
  near?: boolean;
}

export const verseKey = (v: { book: string; chapter: number; verse: number }): string => `${v.book}:${v.chapter}:${v.verse}`;

// The bundled KJV writes some compound proper nouns with an en dash — "Beth–lehem",
// "Beer–sheba" — and the shared word tokenizer (norm) treats any dash as a word
// boundary, splitting them into two unmatchable halves. Joining the dash away before
// indexing/scoring fixes search without touching the DISPLAY text (callers pass the
// original verse.text to getChapter/insertVerse; only the FTS/scoring copy is folded).
export function foldCompoundNames(text: string): string {
  return text.replace(/(?<=[A-Za-z])[–—-](?=[A-Za-z])/g, '');
}

/** Tokens via the shared normaliser; a query wrapped in double quotes is a phrase query
 * (the words must appear in order). A lone leading quote — the entry's "force text search"
 * escape — is just stripped. */
export function parseVerseQuery(q: string): { tokens: string[]; phrase: boolean } {
  const raw = (q || '').trim();
  const phrase = raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"');
  const tokens = norm(raw).split(' ').filter(Boolean);
  return { tokens, phrase };
}
