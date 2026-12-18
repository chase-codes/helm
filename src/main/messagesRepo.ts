import type Database from 'better-sqlite3';
import { randomUUID } from 'crypto';
import { norm } from '../shared/search/fuzzy';
import { QUOTE_ROWS, rankQuotes, rankQuotesLoose, rankTapes, type QuoteRow, type TapeRow } from '../shared/search/messageScore';
import { parseTapeNo } from '../shared/message/tapeNo';
import type { Message, MessageMeta, TimingMap } from '../shared/types';
import type { MessageImportResult } from '../shared/message/parseImport';
import { andMatch, anyTwoOfMatch, phrasePrefixMatch, piecesMatch } from './ftsQuery';

/** Largest library an unscoped search will scan paragraph by paragraph for typo rescue. */
export const UNSCOPED_SCAN_MAX = 5000;
/** Candidates taken from each FTS tier. The tiers are narrow (a phrase, then every word),
 * so a short list holds the best paragraphs; scoring more only costs keystroke time. */
export const QUOTE_CANDIDATES = 200;
/** A gate with fewer hits than this is ordered by bm25: on the full 1,206-tape library that
 *  costs a few milliseconds. Past it bm25 grows to ~140ms ("the"), so the candidates are
 *  taken spread evenly across the library instead of the first ones in install order
 *  (which were all from the late 1940s). */
export const RANK_MAX_HITS = 4000;
/** Candidates taken from the pieces gate (see `search`). */
export const PIECE_CANDIDATES = 300;
const SPREAD_BUCKETS = 20;
const SPREAD_PER_BUCKET = 3;
const SPREAD_MIN_TOKEN = 4;
/** No quote search until one typed word is this long: "t" and "th" match most of a sermon
 * library, cost the most to rank, and return nothing an operator can use. */
export const QUOTE_MIN_TOKEN = 3;

export interface SermonIndexEntry {
  id: string; tapeNo: string; title: string; date: string; durationS: number;
  /** Where the source serves this tape's transcript and audio, when its index says. */
  pdfUrl?: string; audioUrl?: string;
}

export interface MessagesRepo {
  installIndex(entries: SermonIndexEntry[]): void;
  installSermon(id: string, paragraphs: { label: string; text: string }[], timing: TimingMap): void;
  /** Files one downloaded tape, its row and its paragraphs together or not at all. */
  installTape(entry: SermonIndexEntry, paragraphs: { label: string; text: string }[], timing: TimingMap): void;
  /** Ids of downloaded tapes whose text is in the library, so an install can skip them. */
  installedTapeIds(): string[];
  list(): MessageMeta[];
  get(id: string): Message | null;
  search(q: string, scope: string | null): { tapes: TapeRow[]; quotes: QuoteRow[] };
  addImported(r: MessageImportResult): MessageMeta[];
  setAudioPath(id: string, path: string): void;
  /** Where the source serves this tape's audio, when the install recorded it. */
  audioUrl(id: string): string | null;
  timings(id: string): TimingMap;
  count(): number;
}

interface MessageRow {
  id: string; tape_no: string; title: string; date: string; duration_s: number;
  audio_path: string | null; audio_url: string | null; source: string; installed_at: number;
}
interface ParagraphRow { message_id: string; ord: number; label: string; text: string }
interface TimingRow { ord: number; t_start: number; t_end: number }
const toMeta = (r: MessageRow): MessageMeta => ({
  id: r.id, tapeNo: r.tape_no, title: r.title, date: r.date, durationS: r.duration_s, hasAudio: r.audio_path != null,
});

export function createMessagesRepo(db: Database.Database): MessagesRepo {
  const upsertMessage = db.prepare(`
    INSERT INTO messages (id, tape_no, title, date, duration_s, source, installed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET tape_no=excluded.tape_no, title=excluded.title, date=excluded.date, duration_s=excluded.duration_s
  `);
  const deleteOldFts = db.prepare(`
    DELETE FROM paragraph_fts WHERE rowid IN (SELECT rowid FROM paragraphs WHERE message_id = ?)
  `);
  const deleteParagraphs = db.prepare('DELETE FROM paragraphs WHERE message_id = ?');
  const deleteTimings = db.prepare('DELETE FROM paragraph_timings WHERE message_id = ?');
  const insertParagraph = db.prepare('INSERT INTO paragraphs (message_id, ord, label, text) VALUES (?,?,?,?)');
  const insertFts = db.prepare(`
    INSERT INTO paragraph_fts (rowid, text)
    VALUES ((SELECT rowid FROM paragraphs WHERE message_id = ? AND ord = ?), ?)
  `);
  const insertTiming = db.prepare('INSERT INTO paragraph_timings (message_id, ord, t_start, t_end) VALUES (?,?,?,?)');
  const selectMessage = db.prepare('SELECT * FROM messages WHERE id = ?');
  const selectAllMessages = db.prepare('SELECT * FROM messages ORDER BY installed_at, title');
  const selectParagraphs = db.prepare('SELECT * FROM paragraphs WHERE message_id = ? ORDER BY ord');
  const selectTimings = db.prepare('SELECT ord, t_start, t_end FROM paragraph_timings WHERE message_id = ? ORDER BY ord');
  const updateAudioPath = db.prepare('UPDATE messages SET audio_path = ? WHERE id = ?');
  const updateAudioUrl = db.prepare('UPDATE messages SET audio_url = ? WHERE id = ?');
  const selectAudioUrl = db.prepare('SELECT audio_url FROM messages WHERE id = ?');
  const selectInstalledTapeIds = db.prepare(`
    SELECT id FROM messages m
    WHERE source = 'vgr' AND EXISTS (SELECT 1 FROM paragraphs p WHERE p.message_id = m.id)
  `);
  const countMessages = db.prepare('SELECT COUNT(*) AS n FROM messages');
  const countParagraphs = db.prepare('SELECT COUNT(*) AS n FROM paragraphs');
  // Cached because search asks on every keystroke; every write below clears it, and so does
  // a write through ANOTHER connection (the search worker reads through its own), which
  // SQLite reports as a change of data_version.
  let paragraphTotal: number | null = null;
  let seenDataVersion = -1;
  const paragraphCount = (): number => {
    const v = db.pragma('data_version', { simple: true }) as number;
    if (v !== seenDataVersion) {
      seenDataVersion = v;
      paragraphTotal = null;
    }
    return (paragraphTotal ??= (countParagraphs.get() as { n: number }).n);
  };

  // Search statements are prepared once here, not per keystroke (P8, as songsRepo
  // does): better-sqlite3 does not cache prepared statements, and search re-runs
  // on every keystroke. Only the IN(...) candidate fetch, whose placeholder count
  // varies, is prepared per call.
  const allParagraphsSql = (scoped: boolean): string => `
    SELECT p.message_id AS msgId, p.ord AS ord, p.label AS label, p.text AS text,
           m.tape_no AS tapeNo, m.title AS title
    FROM paragraphs p JOIN messages m ON m.id = p.message_id
    ${scoped ? 'WHERE p.message_id = ?' : ''}
  `;
  const allParagraphsScoped = db.prepare(allParagraphsSql(true));
  const allParagraphsUnscoped = db.prepare(allParagraphsSql(false));
  // The unscoped candidate gates, narrowest first (see `search`). `ranked` orders by bm25,
  // negated so higher = better.
  const ftsSql = (ranked: boolean): string => `
    SELECT p.message_id AS msgId, p.ord AS ord, p.label AS label, p.text AS text,
           m.tape_no AS tapeNo, m.title AS title${ranked ? ', -bm25(paragraph_fts) AS rel' : ', 0 AS rel'}
    FROM paragraph_fts JOIN paragraphs p ON p.rowid = paragraph_fts.rowid
    JOIN messages m ON m.id = p.message_id
    WHERE paragraph_fts MATCH ?
    ${ranked ? 'ORDER BY rel DESC' : ''} LIMIT ${QUOTE_CANDIDATES}
  `;
  const ftsRanked = db.prepare(ftsSql(true));
  // The pieces gate reaches wider than the others (any piece of the phrase), so it takes
  // more candidates: the paragraph that holds most of the pieces is rarely bm25's first.
  const ftsPieces = db.prepare(ftsSql(true).replace(`LIMIT ${QUOTE_CANDIDATES}`, `LIMIT ${PIECE_CANDIDATES}`));
  const ftsFirst = db.prepare(ftsSql(false));
  // How many hits a gate has, counting no further than RANK_MAX_HITS (cheap: it stops early).
  const ftsCappedCount = db.prepare(`
    SELECT count(*) AS n FROM (SELECT 1 FROM paragraph_fts WHERE paragraph_fts MATCH ? LIMIT ${RANK_MAX_HITS})
  `);
  const rowidRange = db.prepare('SELECT min(rowid) AS lo, max(rowid) AS hi FROM paragraphs');
  // One slice of a spread: the first hits at or after a rowid, so a broad gate samples every
  // part of the library. FTS5 seeks straight to the rowid, so each slice is sub-millisecond.
  const ftsFrom = db.prepare(`
    SELECT p.message_id AS msgId, p.ord AS ord, p.label AS label, p.text AS text,
           m.tape_no AS tapeNo, m.title AS title, 0 AS rel
    FROM paragraph_fts JOIN paragraphs p ON p.rowid = paragraph_fts.rowid
    JOIN messages m ON m.id = p.message_id
    WHERE paragraph_fts MATCH ? AND paragraph_fts.rowid >= ?
    ORDER BY paragraph_fts.rowid LIMIT ?
  `);

  const listMeta = (): MessageMeta[] => (selectAllMessages.all() as MessageRow[]).map(toMeta);

  const installIndex = (entries: SermonIndexEntry[]): void => {
    const txn = db.transaction((rows: SermonIndexEntry[]) => {
      for (const e of rows) {
        upsertMessage.run(e.id, e.tapeNo, e.title, e.date, e.durationS, 'vgr', Date.now());
      }
    });
    txn(entries);
  };

  const writeSermon = (id: string, paragraphs: { label: string; text: string }[], timing: TimingMap): void => {
    deleteOldFts.run(id);
    deleteParagraphs.run(id);
    deleteTimings.run(id);
    paragraphs.forEach((p, ord) => {
      insertParagraph.run(id, ord, p.label, p.text);
      insertFts.run(id, ord, norm(p.text));
    });
    for (const t of timing) {
      insertTiming.run(id, t.ord, t.tStart, t.tEnd);
    }
  };

  const installSermon = (id: string, paragraphs: { label: string; text: string }[], timing: TimingMap): void => {
    db.transaction(() => writeSermon(id, paragraphs, timing))();
    paragraphTotal = null;
  };

  const installTape = (entry: SermonIndexEntry, paragraphs: { label: string; text: string }[], timing: TimingMap): void => {
    db.transaction(() => {
      upsertMessage.run(entry.id, entry.tapeNo, entry.title, entry.date, entry.durationS, 'vgr', Date.now());
      if (entry.audioUrl) updateAudioUrl.run(entry.audioUrl, entry.id);
      writeSermon(entry.id, paragraphs, timing);
    })();
    paragraphTotal = null;
  };

  const get = (id: string): Message | null => {
    const m = selectMessage.get(id) as MessageRow | undefined;
    if (!m) return null;
    const paragraphs = (selectParagraphs.all(id) as ParagraphRow[]).map((p) => ({ ord: p.ord, label: p.label, text: p.text }));
    return {
      id: m.id, tapeNo: m.tape_no, title: m.title, date: m.date, durationS: m.duration_s,
      audioPath: m.audio_path, source: m.source, paragraphs,
    };
  };

  const timings = (id: string): TimingMap =>
    (selectTimings.all(id) as TimingRow[]).map((t) => ({ ord: t.ord, tStart: t.t_start, tEnd: t.t_end }));

  const allParagraphCandidates = (scope: string | null): QuoteRow[] =>
    (scope ? allParagraphsScoped.all(scope) : allParagraphsUnscoped.all()) as QuoteRow[];

  const search = (q: string, scope: string | null): { tapes: TapeRow[]; quotes: QuoteRow[] } => {
    const tapeRows: TapeRow[] = (selectAllMessages.all() as MessageRow[]).map((r) => ({
      id: r.id, tapeNo: r.tape_no, title: r.title, date: r.date,
    }));
    const tapes = rankTapes(q, tapeRows);

    const tokens = norm(q).split(' ').filter(Boolean);
    if (!tokens.length) return { tapes, quotes: [] };

    if (!tokens.some((t) => t.length >= QUOTE_MIN_TOKEN)) return { tapes, quotes: [] };

    // Inside a tape, or in a library small enough, score every paragraph in reach: a tape
    // is a few hundred paragraphs, the scan beats any index query, and the scorer's typo
    // tolerance comes with it. The close-match tier fills in when nothing matches outright.
    if (scope !== null || paragraphCount() <= UNSCOPED_SCAN_MAX) {
      const all = allParagraphCandidates(scope);
      // Three or more words: the forgiving ranking, which puts the word-perfect phrase first
      // and still finds the quote with a word or two off (see scoreQuoteLoose).
      if (tokens.length >= 3) return { tapes, quotes: rankQuotesLoose(q, all) };
      const exact = rankQuotes(q, all);
      return { tapes, quotes: exact.length ? exact : rankQuotes(q, all, undefined, { allowMiss: 1 }) };
    }

    // The whole library: scoring it per keystroke would stall the main process, which also
    // runs Go live, so the index narrows it first. Gates run narrowest first and stop as
    // soon as the list is full:
    //   1. the words as a phrase: what a remembered quote usually is;
    //   2. every word present, when the phrase did not already fill the list, ranked by
    //      bm25. A phrase or single word too common to rank in a keystroke (`gate`) is
    //      sampled evenly across the library instead;
    //   3. close matches, when nothing matched outright: one word of a 3+ word query wrong,
    //      gated on pairs of its longest words.
    // There is deliberately no any-word (OR) gate: bm25 over "the OR lord OR ..." walks
    // most of the library, which measured at over a second a keystroke on a full corpus.
    type Hit = QuoteRow & { rel: number };
    const seen = new Map<string, Hit>();
    const take = (rows: Hit[]): void => {
      for (const r of rows) if (!seen.has(`${r.msgId}:${r.ord}`)) seen.set(`${r.msgId}:${r.ord}`, r);
    };
    const run = (stmt: typeof ftsRanked, match: string): Hit[] => {
      try {
        return stmt.all(match) as Hit[];
      } catch {
        return []; // a MATCH string FTS5 rejects is no hits, never a failed search
      }
    };
    // Ranked when the gate is narrow enough to rank in a keystroke, else spread across the
    // library, so a common word or phrase never means "the earliest tapes only".
    // A short word typed as a prefix ("the*", "god*") expands to hundreds of index terms,
    // which makes every slice of a spread slow (~1s for "the"): those keep the first hits.
    const spreadable = tokens.every((t) => t.length >= SPREAD_MIN_TOKEN);
    const gate = (match: string): Hit[] => {
      try {
        if ((ftsCappedCount.get(match) as { n: number }).n < RANK_MAX_HITS) return ftsRanked.all(match) as Hit[];
        if (!spreadable) return ftsFirst.all(match) as Hit[];
        const { lo, hi } = rowidRange.get() as { lo: number; hi: number };
        const per = SPREAD_PER_BUCKET;
        const out: Hit[] = [];
        for (let b = 0; b < SPREAD_BUCKETS; b++) out.push(...(ftsFrom.all(match, lo + Math.floor(((hi - lo + 1) * b) / SPREAD_BUCKETS), per) as Hit[]));
        return out;
      } catch {
        return []; // a MATCH string FTS5 rejects is no hits, never a failed search
      }
    };
    const phraseHits = tokens.length > 1 ? gate(phrasePrefixMatch(tokens)) : [];
    take(phraseHits);
    if (seen.size < QUOTE_ROWS) take(tokens.length > 1 ? run(ftsRanked, andMatch(tokens)) : gate(andMatch(tokens)));
    //   4. pieces of the phrase, when it was not found word for word: the half-remembered
    //      quote. Ranked by bm25, so the rarer pieces bring their paragraphs in first.
    const pieces = tokens.length >= 3 && !phraseHits.length ? piecesMatch(tokens) : null;
    if (pieces) take(run(ftsPieces, pieces));
    const rank = (opts?: { allowMiss: number }): QuoteRow[] => {
      const rows = [...seen.values()];
      const rel = new Map(rows.map((h) => [`${h.msgId}:${h.ord}`, h.rel]));
      return tokens.length >= 3 ? rankQuotesLoose(q, rows, rel) : rankQuotes(q, rows, rel, opts);
    };
    let quotes = rank();
    if (!quotes.length && tokens.length >= 3) {
      // Only words of 4+ letters gate it, and at least two of them: a pair like
      // "the AND her" matches most of the library.
      const longest = tokens.filter((t) => t.length >= 4).sort((a, b) => b.length - a.length).slice(0, 3);
      if (longest.length >= 2) {
        take(run(ftsRanked, anyTwoOfMatch(longest.map((t) => [t]))));
        quotes = rank({ allowMiss: 1 });
      }
    }
    return { tapes, quotes };
  };

  const addImported = (r: MessageImportResult): MessageMeta[] => {
    const id = randomUUID();
    const tapeNo = parseTapeNo(r.tapeNo) ?? r.tapeNo;
    const txn = db.transaction(() => {
      upsertMessage.run(id, tapeNo, r.title, r.date, 0, 'local', Date.now());
      deleteOldFts.run(id);
      deleteParagraphs.run(id);
      deleteTimings.run(id);
      r.paragraphs.forEach((p, ord) => {
        insertParagraph.run(id, ord, p.label, p.text);
        insertFts.run(id, ord, norm(p.text));
      });
    });
    txn();
    paragraphTotal = null;
    return listMeta();
  };

  return {
    installIndex,
    installSermon,
    installTape,
    installedTapeIds: () => (selectInstalledTapeIds.all() as { id: string }[]).map((r) => r.id),
    audioUrl: (id) => (selectAudioUrl.get(id) as { audio_url: string | null } | undefined)?.audio_url ?? null,
    list: listMeta,
    get,
    search,
    addImported,
    setAudioPath: (id, path) => { updateAudioPath.run(path, id); },
    timings,
    count: () => (countMessages.get() as { n: number }).n,
  };
}
