import { useEffect, useMemo, useState } from 'react';
import { formatRef, type ParsedRef } from '../../shared/scripture/refs';
import { looseRefs, looseToParsed, type LooseRef } from '../../shared/scripture/looseRef';
import { PASSAGE_ROWS, matchPassages, type Passage } from '../../shared/scripture/passages';
import { parseVerseQuery } from '../../shared/search/verseScore';
import type { VerseHit, VerseSearchResult } from '../../shared/types';
import { SEARCH_VERSE_ROWS, type SearchResultItem } from './ScriptureSearchResults';
import { useDebouncedSearch } from './useDebouncedSearch';

/** Verse search answers in about a millisecond (an in-memory index, see verseIndex.ts), so
 * the pause is only there to fold a burst of keys into one round trip. */
export const VERSE_DEBOUNCE_MS = 60;

export interface VerseSearchOptions {
  /** The chapter on the rail. With it "verse 16" and "chapter 4" mean this chapter and
   * this book. */
  here?: { book: string; ch: number };
  /** The book the search began in and the words after it (refBuilder `searchScope`): those
   * words are looked for in that book first. */
  scope?: { book: string; words: string } | null;
}

export interface VerseSearch {
  /** True once every reply for THIS query in THIS translation has landed (see below). */
  settled: boolean;
  /** The result rows, in the order the rail draws them and the arrows walk them. */
  items: SearchResultItem[];
  /** Verses that hold every word, deliberately not capped to the rows shown. */
  total: number;
  /** Set when `total` counts one book's verses. */
  scopeBook: string | null;
  resultCount: number;
  /** The highlighted row, clamped to the list. */
  hi: number;
  setHighlighted: (i: number) => void;
  /** The reference row `i` stands for, or null past the end of the list. */
  resultRef: (i: number) => ParsedRef | null;
}

/** How many story rows to look through for the ones told in a named book. */
const STORY_POOL = 60;

interface Row extends SearchResultItem { ref: ParsedRef }
interface Replies { q: string; versionId: string; all: VerseSearchResult; inBook: VerseSearchResult | null }
interface RefRows { q: string; versionId: string | null; rows: { ref: ParsedRef; whole: boolean; text: string }[] }

const verseRef = (v: VerseHit): ParsedRef => ({ book: v.book, ch: v.chapter, from: v.verse, to: v.verse });
const sameVerse = (a: VerseHit, b: VerseHit): boolean => a.book === b.book && a.chapter === b.chapter && a.verse === b.verse;

/** One list of verse hits as rows. `heading` goes on its first row; the close matches that
 * trail it get their own. A close match that outranks a verse holding every word (it says
 * the words in order, the other merely contains them) is not set apart: it is the answer. */
function verseRows(hits: VerseHit[], tag: string, heading: string | undefined, tokens: string[]): Row[] {
  let firstTrailingNear = hits.length;
  while (firstTrailingNear > 0 && hits[firstTrailingNear - 1].near) firstTrailingNear--;
  return hits.map((v, j) => ({
    key: `${tag}:${v.book}:${v.chapter}:${v.verse}`,
    kind: 'verse',
    heading: j === firstTrailingNear ? 'CLOSE MATCHES' : j === 0 ? heading : undefined,
    title: formatRef(verseRef(v)),
    text: v.text,
    tokens,
    ref: verseRef(v)
  }));
}

/**
 * The scripture entry's text search. One hook so every scripture entry searches the same
 * way: the Scripture track (SermonMode) and the pre-service card editor both call it, which
 * is what keeps a word typed in either place finding the same things in the same order.
 *
 * Three sources, one list:
 *  - REFERENCE: what was typed, read forgivingly as a reference (`looseRefs`): a misspelt
 *    book, "first john 4 8", "john chapter 3 verse 16". Always first: it is what the
 *    operator meant, and the strict entry only gave up on it.
 *  - PASSAGES: stories and well-known passages by name, matched locally.
 *  - VERSES: verse text, through main. When the search began after a book ("john love one
 *    another") the words are looked for in that book too, and those lead.
 * A verse that says the typed words outright goes above a passage that was only matched by
 * a line quoted from it; a passage NAMED by the query still leads.
 *
 * `query` is null whenever the entry is not a text search (refBuilder `search` stage).
 */
export function useVerseSearch(query: string | null, primaryVersion: string | null, opts: VerseSearchOptions = {}): VerseSearch {
  const { here, scope } = opts;
  const hereBook = here?.book;
  const hereCh = here?.ch;
  const scopeBook = scope?.book ?? null;
  const scopeWords = scope?.words ?? null;
  // Replies carry the query they were fetched for so a slow round-trip can't label stale
  // hits under a newer query.
  const [replies, setReplies] = useState<Replies | null>(null);
  const [refRows, setRefRows] = useState<RefRows | null>(null);
  // Highlight is keyed by the query it was set for, so a new query reads as 0 without a
  // reset effect (the repo's lint rejects set-state-in-effect) and a shrinking list is
  // clamped below on the same render.
  const [hiState, setHiState] = useState<{ q: string | null; i: number }>({ q: null, i: 0 });

  // Keystrokes are debounced (#15); a translation change re-searches at once.
  useDebouncedSearch(
    primaryVersion ? query : null,
    primaryVersion,
    (q, stillWanted) => {
      const versionId = primaryVersion as string;
      const empty: VerseSearchResult = { hits: [], total: 0, versionId };
      void Promise.all([
        window.helm.bibles.search(q, versionId),
        scopeBook !== null && scopeWords !== null ? window.helm.bibles.search(scopeWords, versionId, scopeBook) : null
      ])
        .then(([all, inBook]) => {
          if (stillWanted()) setReplies({ q, versionId, all, inBook });
        })
        .catch((err: unknown) => {
          console.error(err);
          if (stillWanted()) setReplies({ q, versionId, all: empty, inBook: null });
        });
    },
    VERSE_DEBOUNCE_MS
  );

  // The forgiving reading, and the chapter each candidate names: a reference is only
  // offered once its chapter is known to exist, with the verse's words under it.
  const loose: LooseRef[] = useMemo(
    () => (query !== null ? looseRefs(query, hereBook !== undefined && hereCh !== undefined ? { book: hereBook, ch: hereCh } : undefined) : []),
    [query, hereBook, hereCh]
  );
  useEffect(() => {
    if (query === null || !loose.length) return;
    let live = true;
    void Promise.all(loose.map((r) => window.helm.bibles.getChapter(r.book, r.ch)))
      .then((chapters) => {
        if (!live) return;
        const rows = loose.flatMap((r, k) => {
          const c = chapters[k];
          if (!c || c.verseCount < 1) return [];
          const p = looseToParsed(r);
          const from = Math.min(p.from, c.verseCount);
          const to = Math.min(Math.max(p.to, from), c.verseCount);
          const texts = c.verses[from] ?? {};
          const text = (primaryVersion ? texts[primaryVersion] : undefined) ?? Object.values(texts)[0] ?? '';
          return [{ ref: { book: r.book, ch: r.ch, from, to }, whole: r.from === null, text }];
        });
        setRefRows({ q: query, versionId: primaryVersion, rows });
      })
      .catch((err: unknown) => {
        console.error(err);
        if (live) setRefRows({ q: query, versionId: primaryVersion, rows: [] });
      });
    return () => {
      live = false;
    };
  }, [query, loose, primaryVersion]);

  const refsReady = !loose.length || (refRows !== null && refRows.q === query && refRows.versionId === primaryVersion);
  const versesReady =
    // Nothing to wait for: with no primary version the search effect never runs, so the
    // INSTALL_HINT empty state is the settled answer and should show at once.
    !primaryVersion || (replies !== null && replies.q === query && replies.versionId === primaryVersion);
  // `settled` = what is on screen answers THIS query in THIS translation. Until it does,
  // the rail is still waiting: the empty state must not render (see ScriptureSearchResults),
  // because between a keystroke and the IPC reply there is nothing to be empty ABOUT.
  const settled = query !== null && refsReady && versesReady;
  // What the rail SHOWS: the last reply for this translation, even when a newer query is
  // already in flight. Holding the previous query's hits for a frame reads as a list
  // catching up; blanking to "0 VERSES · No verses match" and refilling on every keystroke
  // reads as the search breaking (SongsMode holds its rows the same way). Still gated on
  // the translation: switching the primary version would otherwise sit the old
  // translation's hits under the new abbr in the header.
  const shown = query !== null && replies && replies.versionId === primaryVersion ? replies : null;

  // Memoised on the query: the host re-renders on every hover and cursor move while the
  // results are up, and the story table is several hundred entries to score.
  const passageHits: Passage[] = useMemo(() => {
    if (query === null) return [];
    const whole = matchPassages(query);
    if (scopeBook === null || scopeWords === null) return whole;
    // After a book, its name is not one of the story's words: "luke prodigal" is the
    // prodigal son where Luke tells it. The whole text still counts when it is a story's
    // own name ("john the baptist"); a chance likeness to it ("luke" for "like") does not.
    const named = whole.filter((p) => p.named);
    const told = matchPassages(scopeWords, STORY_POOL).filter(
      (p) => p.book === scopeBook && !named.some((n) => n.title === p.title && n.ch === p.ch && n.from === p.from && n.book === p.book)
    );
    return [...named, ...told].slice(0, PASSAGE_ROWS);
  }, [query, scopeBook, scopeWords]);

  const rows: Row[] = useMemo(() => {
    if (query === null) return [];
    const out: Row[] = [];
    // A reference row belongs to the exact text it was read from: unlike verse hits it is
    // never held over from the previous query, or Enter could take a stale reference.
    const refs = loose.length && refRows && refRows.q === query && refRows.versionId === primaryVersion ? refRows.rows : [];
    refs.forEach((r, k) =>
      out.push({
        key: `r:${r.ref.book}:${r.ref.ch}:${r.ref.from}:${r.ref.to}`,
        kind: 'reference',
        heading: k === 0 ? 'REFERENCE' : undefined,
        title: r.whole ? `${r.ref.book} ${r.ref.ch}` : formatRef(r.ref),
        text: r.text,
        ref: r.ref
      })
    );
    // What reads as a reference is one: its numbers would only match story titles by
    // accident ("phillipians 4 13" is not Psalm 136).
    const passages: Row[] = loose.length
      ? []
      : passageHits.map((p, k) => {
          const ref = { book: p.book, ch: p.ch, from: p.from, to: p.to };
          return {
            // Title AND reference: one story lists once per account (the resurrection is
            // four rows), and two stories can open on the same verse.
            key: `p:${p.title}:${p.book}:${p.ch}:${p.from}`,
            kind: 'passage',
            heading: k === 0 ? 'PASSAGES' : undefined,
            title: p.title,
            meta: formatRef(ref),
            ref
          };
        });
    // In the book, only verses that hold every word: a near-miss is offered once, from the
    // whole Bible, not twice.
    const inBook = (shown?.inBook?.hits ?? []).filter((v) => !v.near);
    // A near-miss is a guess at what the whole text meant. Once the text has a surer
    // reading (it is a reference, or its words were found in the book it names), a guess
    // that counts the book's name or the chapter number as a missing word is only noise.
    const sure = refs.length > 0 || (scopeBook !== null && inBook.length > 0);
    const all = (shown?.all.hits ?? []).filter((v) => !sure || !v.near);
    const answered = shown?.all.phrase === true;
    // Verses lead when one of them says the typed words outright, unless the words are a
    // story's own name ("lost sheep" is the parable before it is Matthew 10:6).
    const versesFirst = answered && !(passageHits[0]?.named ?? false);
    const tokens = parseVerseQuery(query).tokens;
    const scoped = scopeBook !== null && scopeWords !== null && inBook.length > 0;
    const rest = scoped ? all.filter((v) => !inBook.some((b) => sameVerse(b, v))) : all;
    const lists: { hits: VerseHit[]; tag: string; heading: string; tokens: string[] }[] = [];
    if (scoped) lists.push({ hits: inBook, tag: 'b', heading: `IN ${(scopeBook as string).toUpperCase()}`, tokens: parseVerseQuery(scopeWords as string).tokens });
    lists.push({ hits: rest, tag: 'v', heading: 'VERSES', tokens });
    // The whole text said outright somewhere ("john the baptist") outranks the book reading.
    if (scoped && answered) lists.reverse();
    let room = SEARCH_VERSE_ROWS;
    const verses: Row[] = [];
    for (const l of lists) {
      const hits = l.hits.slice(0, room);
      room -= hits.length;
      // "VERSES" only when something sits above to tell it from; a book's list always says.
      const above = out.length + verses.length + (versesFirst ? 0 : passages.length) > 0;
      verses.push(...verseRows(hits, l.tag, l.tag === 'b' || above ? l.heading : undefined, l.tokens));
    }
    return versesFirst ? [...out, ...verses, ...passages] : [...out, ...passages, ...verses];
  }, [query, loose, refRows, primaryVersion, passageHits, shown, scopeBook, scopeWords]);

  // The header counts the list that leads: the book's verses when the search is read as
  // "these words, in this book", every verse otherwise.
  const inBookLeads =
    scopeBook !== null && shown?.inBook != null && shown.inBook.hits.some((v) => !v.near) && shown.all.phrase !== true;
  const total = shown ? (inBookLeads ? (shown.inBook as VerseSearchResult).total : shown.all.total) : 0;
  const resultCount = rows.length;
  const highlighted = hiState.q === query ? hiState.i : 0;
  const hi = resultCount ? Math.min(highlighted, resultCount - 1) : 0;
  const setHighlighted = (i: number): void => setHiState({ q: query, i });
  const resultRef = (i: number): ParsedRef | null => rows[i]?.ref ?? null;

  return { settled, items: rows, total, scopeBook: inBookLeads ? scopeBook : null, resultCount, hi, setHighlighted, resultRef };
}
