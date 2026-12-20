import type Database from 'better-sqlite3';
import { randomUUID } from 'crypto';
import { alternateWording, paragraphLabel, tapeLookup } from '../shared/search/messageQuery';
import { norm } from '../shared/search/fuzzy';
import { QUOTE_ROWS, rankQuotes, rankQuotePassages, rankQuotesLoose, rankTapes, type QuoteCandidate, type QuoteRow, type TapeRow } from '../shared/search/messageScore';
import { parseTapeNo } from '../shared/message/tapeNo';
import type { Message, MessageMeta } from '../shared/types';
import type { MessageImportResult } from '../shared/message/parseImport';
import { ftsTerm, andMatch, anyTwoOfMatch, phrasePrefixMatch, piecesMatch } from './ftsQuery';
import { contextPassages } from './messageContext';
import { rankStories } from './messageStory';
import { createCoverage } from './messageCoverage';
import { messageRevision } from './messageRevision';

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
/** Candidates taken from the forgiving gate, best first: on the full library the wanted
 *  paragraph is inside the first hundred or so, and each one costs scoring time. */
export const COVER_CANDIDATES = 150;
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
  /** Where the source serves this tape's transcript, when its index says. */
  pdfUrl?: string;
}

export interface MessagesRepo {
  installIndex(entries: SermonIndexEntry[]): void;
  installSermon(id: string, paragraphs: { label: string; text: string }[]): void;
  /** Files one downloaded tape, its row and its paragraphs together or not at all. */
  installTape(entry: SermonIndexEntry, paragraphs: { label: string; text: string }[]): void;
  /** Ids of downloaded tapes whose text is in the library, so an install can skip them. */
  installedTapeIds(): string[];
  list(): MessageMeta[];
  get(id: string): Message | null;
  search(q: string, scope: string | null): { tapes: TapeRow[]; quotes: QuoteRow[] };
  addImported(r: MessageImportResult): MessageMeta[];
  count(): number;
}

interface MessageRow {
  id: string; tape_no: string; title: string; date: string; duration_s: number;
  source: string; installed_at: number;
}
interface ParagraphRow { message_id: string; ord: number; label: string; text: string }
const toMeta = (r: MessageRow): MessageMeta => ({
  id: r.id, tapeNo: r.tape_no, title: r.title, date: r.date, durationS: r.duration_s,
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
  const paragraphsRevision = messageRevision(db, 'paragraphs');
  const tapesRevision = messageRevision(db, 'tapes');
  const insertParagraph = db.prepare('INSERT INTO paragraphs (message_id, ord, label, text) VALUES (?,?,?,?)');
  const insertFts = db.prepare(`
    INSERT INTO paragraph_fts (rowid, text)
    VALUES ((SELECT rowid FROM paragraphs WHERE message_id = ? AND ord = ?), ?)
  `);
  const selectMessage = db.prepare('SELECT * FROM messages WHERE id = ?');
  const selectAllMessages = db.prepare('SELECT * FROM messages ORDER BY installed_at, title');
  const selectParagraphs = db.prepare('SELECT * FROM paragraphs WHERE message_id = ? ORDER BY ord');
  const selectInstalledTapeIds = db.prepare(`
    SELECT id FROM messages m
    WHERE source = 'vgr' AND EXISTS (SELECT 1 FROM paragraphs p WHERE p.message_id = m.id)
  `);
  const countMessages = db.prepare('SELECT COUNT(*) AS n FROM messages');
  // The tape rows the search ranks, kept between keystrokes (the scorer remembers each
  // row's normalised title by object) until the library changes.
  let tapeRowCache: { v: string; rows: TapeRow[] } | null = null;
  const tapeRows = (): TapeRow[] => {
    const v = tapesRevision.get();
    if (tapeRowCache?.v !== v) {
      tapeRowCache = {
        v,
        rows: (selectAllMessages.all() as MessageRow[]).map((r) => ({ id: r.id, tapeNo: r.tape_no, title: r.title, date: r.date })),
      };
    }
    return tapeRowCache.rows;
  };

  // Search statements are prepared once here, not per keystroke (P8, as songsRepo
  // does): better-sqlite3 does not cache prepared statements, and search re-runs
  // on every keystroke.
  const allParagraphsSql = (scoped: boolean): string => `
    SELECT p.message_id AS msgId, p.ord AS ord, p.label AS label, p.text AS text,
           m.tape_no AS tapeNo, m.title AS title, f.text AS ntext
    FROM paragraphs p JOIN messages m ON m.id = p.message_id LEFT JOIN paragraph_fts f ON f.rowid = p.rowid
    ${scoped ? 'WHERE p.message_id = ?' : ''}
  `;
  const byLabel = db.prepare(`
    SELECT p.message_id AS msgId, p.ord, p.label, p.text, m.tape_no AS tapeNo, m.title
    FROM paragraphs p JOIN messages m ON m.id = p.message_id
    WHERE p.message_id = ? AND p.label = ? COLLATE NOCASE ORDER BY p.ord LIMIT ${QUOTE_ROWS}
  `);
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
  // The forgiving gate for 3+ words (messageCoverage.ts) and the fetch of the rows it names.
  const coverage = createCoverage(db);
  const byRowids = db.prepare(`
    SELECT p.rowid AS rid, p.message_id AS msgId, p.ord AS ord, p.label AS label, p.text AS text,
           m.tape_no AS tapeNo, m.title AS title, f.text AS ntext
    FROM paragraphs p JOIN messages m ON m.id = p.message_id LEFT JOIN paragraph_fts f ON f.rowid = p.rowid
    WHERE p.rowid IN (SELECT value FROM json_each(?))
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
      tapesRevision.bump();
    });
    txn(entries);
  };

  const writeSermon = (id: string, paragraphs: { label: string; text: string }[]): void => {
    deleteOldFts.run(id);
    deleteParagraphs.run(id);
    paragraphs.forEach((p, ord) => {
      insertParagraph.run(id, ord, p.label, p.text);
      insertFts.run(id, ord, norm(p.text));
    });
    paragraphsRevision.bump();
  };

  const installSermon = (id: string, paragraphs: { label: string; text: string }[]): void => {
    db.transaction(() => writeSermon(id, paragraphs))();
  };

  const installTape = (entry: SermonIndexEntry, paragraphs: { label: string; text: string }[]): void => {
    db.transaction(() => {
      upsertMessage.run(entry.id, entry.tapeNo, entry.title, entry.date, entry.durationS, 'vgr', Date.now());
      tapesRevision.bump();
      writeSermon(entry.id, paragraphs);
    })();
  };

  const get = (id: string): Message | null => {
    const m = selectMessage.get(id) as MessageRow | undefined;
    if (!m) return null;
    const paragraphs = (selectParagraphs.all(id) as ParagraphRow[]).map((p) => ({ ord: p.ord, label: p.label, text: p.text }));
    return {
      id: m.id, tapeNo: m.tape_no, title: m.title, date: m.date, durationS: m.duration_s,
      source: m.source, paragraphs,
    };
  };

  // What crosses to the renderer: the row without the scorer's working columns.
  const plain = (r: QuoteRow): QuoteRow => ({ msgId: r.msgId, tapeNo: r.tapeNo, title: r.title, ord: r.ord, label: r.label, text: r.text, matchStart: r.matchStart, matchWords: r.matchWords });

  const allParagraphCandidates = (scope: string | null): QuoteRow[] =>
    (scope ? allParagraphsScoped.all(scope) : allParagraphsUnscoped.all()) as QuoteRow[];

  const search = (q: string, scope: string | null): { tapes: TapeRow[]; quotes: QuoteRow[] } => {
    const rows = tapeRows();
    const lookup = tapeLookup(q);
    const tapes = rankTapes(q, rows);
    let scopes = scope === null ? null : [scope];
    if (lookup) {
      if (!lookup.rest) return { tapes, quotes: [] };
      // A date without a session can identify several tapes. Search all of
      // those (including duplicate imports), never outside an active chip.
      scopes = rows.filter(t => (!scope || t.id === scope) && norm(t.tapeNo).replaceAll(' ', '').startsWith(lookup.number)).map(t => t.id);
      if (!scopes.length) return { tapes, quotes: [] };
      q = lookup.rest;
    }
    const label = paragraphLabel(q);
    if (label && scopes) {
      const quotes = scopes.flatMap(id => byLabel.all(id, label) as QuoteRow[])
        .slice(0, QUOTE_ROWS).map(p => plain({ ...p, matchStart: 0, matchWords: [] }));
      return { tapes: !lookup && /^\d+$/.test(q) ? tapes : [], quotes };
    }

    const typed = norm(q).split(' ', 30).filter(Boolean);
    // One or two letters after a space is a word just begun ("seven t"): it says nothing
    // yet, and as a word start it matches thousands of index terms, which cost up to half
    // a second per keystroke on the full library. The quote search waits for its third
    // letter; a short word the operator has finished (a space after it) counts as typed.
    const pending = typed.length > 1 && typed[typed.length - 1].length < QUOTE_MIN_TOKEN && !/\s$/.test(q);
    const tokens = pending ? typed.slice(0, -1) : typed;
    q = tokens.join(' ');
    if (!tokens.length) return { tapes, quotes: [] };

    const shortOnly = !tokens.some(t => t.length >= QUOTE_MIN_TOKEN);
    if (shortOnly && typed.length < 3) return { tapes, quotes: [] };

    // A short final word can be complete ("I am that I am"). Use its
    // literal spelling within the candidates, never as an FTS prefix.
    const preferComplete = (candidates: QuoteCandidate[], ranked: QuoteRow[]): QuoteRow[] => {
      if ((!pending && !shortOnly) || typed.length < 3) return ranked.map(plain);
      const full = typed.join(' ');
      const exact = candidates.filter(r => (' ' + (r.ntext ?? norm(r.text)) + ' ').includes(' ' + full + ' '));
      if (!exact.length) return ranked.map(plain);
      const first = rankQuotesLoose(full, exact);
      const seen = new Set(first.map(r => `${r.msgId}:${r.ord}`));
      return first.concat(ranked.filter(r => !seen.has(`${r.msgId}:${r.ord}`))).slice(0, QUOTE_ROWS).map(plain);
    };

    // Below 4.5 points per token the phrase itself is weak evidence.
    // Never displace a title-only lookup. An unrelated title outside a
    // selected tape must not suppress story matches inside that tape.
    const withStories = (quotes: QuoteRow[], strength: number, all?: QuoteCandidate[]): QuoteRow[] => {
      if (strength >= 4.5 || tokens.length < 3 || (!scopes && !quotes.length && tapes.length)) return quotes;
      const { terms, ids, context, possible } = coverage.story(tokens, !!all);
      if (terms.size < 2 || (!all && !ids.length && !context.length)) return quotes;
      const candidates = all ?? byRowids.all(JSON.stringify(ids)) as QuoteCandidate[];
      const neighbors = all ?? (context.length ? byRowids.all(JSON.stringify(context)) as QuoteCandidate[] : []);
      return rankStories(quotes, candidates, terms, contextPassages(neighbors, terms), possible);
    };

    // Inside a tape, or in a library small enough, score every paragraph in reach: a tape
    // is a few hundred paragraphs, the scan beats any index query, and the scorer's typo
    // tolerance comes with it. The close-match tier fills in when nothing matches outright.
    if (scopes || coverage.count() <= UNSCOPED_SCAN_MAX) {
      const all = scopes ? scopes.flatMap(id => allParagraphCandidates(id)) : allParagraphCandidates(null);
      if (shortOnly) return { tapes, quotes: preferComplete(all, []) };
      // Three or more words: the forgiving ranking, which puts the word-perfect phrase first
      // and still finds the quote with a word or two off (see scoreQuoteLoose).
      if (tokens.length >= 3) {
        const { quotes, strength } = rankQuotePassages(q, all, undefined, QUOTE_ROWS, coverage.weights(tokens));
        return { tapes, quotes: preferComplete(all, withStories(quotes, strength, all)) };
      }
      return { tapes, quotes: preferComplete(all, rankQuotes(q, all)) };
    }

    // The whole library: scoring it per keystroke would stall the search, so the index
    // narrows it first.
    //   One or two words: the words as a phrase, then every word present when the phrase
    //   did not fill the list, ranked by bm25. A phrase or single word too common to rank
    //   in a keystroke (`gate`) is sampled evenly across the library instead.
    //   Three or more words: the forgiving gate (messageCoverage.ts), which adds up plain
    //   row lists and so holds the word-perfect paragraph at the top of its list as well as
    //   the half-remembered one. The phrase gate runs for them only when that list was cut
    //   through a tie (a phrase said word for word in hundreds of paragraphs), and when the
    //   words are all too common for it to weigh, where the bm25-ranked pieces gate stands
    //   in.
    // There is deliberately no any-word (OR) gate: bm25 over "the OR lord OR ..." walks
    // most of the library, which measured at over a second a keystroke on a full corpus.
    type Hit = QuoteCandidate & { rel: number };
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
    // Probe complete short words literally. A longer phrase can be
    // unique even when its shorter stem occurs thousands of times.
    const completed = typed.length >= 3 && (pending || shortOnly) ? run(ftsFirst, phrasePrefixMatch(typed, false)) : [];
    if (shortOnly || completed.length >= QUOTE_ROWS) return { tapes, quotes: preferComplete(completed, []) };

    // Ranked when the gate is narrow enough to rank in a keystroke, else spread across the
    // library, so a common word or phrase never means "the earliest tapes only".
    // The last word is a word start ("manif") unless it is already a very common whole word.
    // A short word start ("god*") expands to hundreds of index terms, which makes every
    // slice of a spread slow: those keep the first hits.
    const open = coverage.openEnded(tokens[tokens.length - 1]);
    const spreadable = !open || tokens[tokens.length - 1].length >= SPREAD_MIN_TOKEN;
    const gate = (match: string, spread = spreadable): Hit[] => {
      try {
        if ((ftsCappedCount.get(match) as { n: number }).n < RANK_MAX_HITS) return ftsRanked.all(match) as Hit[];
        if (!spread) return ftsFirst.all(match) as Hit[];
        const { lo, hi } = rowidRange.get() as { lo: number; hi: number };
        const per = SPREAD_PER_BUCKET;
        const out: Hit[] = [];
        for (let b = 0; b < SPREAD_BUCKETS; b++) out.push(...(ftsFrom.all(match, lo + Math.floor(((hi - lo + 1) * b) / SPREAD_BUCKETS), per) as Hit[]));
        return out;
      } catch {
        return []; // a MATCH string FTS5 rejects is no hits, never a failed search
      }
    };
    // Search both spellings of contractions as phrases only. Adding every
    // expanded stopword to the broad gate would walk most of the library.
    const alternate = alternateWording(tokens);
    if (alternate) take(run(ftsFirst, phrasePrefixMatch(alternate, false)));
    const cover = tokens.length >= 3 ? coverage.find(tokens, COVER_CANDIDATES) : null;
    if (cover) {
      const weight = new Map(cover.map((c) => [c.rowid, c.weight]));
      take((byRowids.all(JSON.stringify(cover.map((c) => c.rowid))) as (Hit & { rid: number })[]).map(({ rid, ...r }) => ({ ...r, rel: weight.get(rid) ?? 0 })));
    }
    const coverCut = !!cover && cover.length === COVER_CANDIDATES && cover[cover.length - 1].weight >= cover[0].weight - 1e-3;
    // Three letters need not be a full word. Coverage deliberately
    // avoids scanning all postings of a three-letter prefix, so probe
    // just the phrase when that prefix is missing from the candidate set.
    if (cover && !coverCut && open && tokens[tokens.length - 1].length === 3 &&
        ![...seen.values()].some(r => (' ' + (r.ntext ?? norm(r.text))).includes(' ' + q))) {
      take(run(ftsFirst, phrasePrefixMatch(tokens)));
    }
    if (!cover || coverCut) {
      const phraseHits = tokens.length > 1 ? gate(phrasePrefixMatch(tokens, open)) : [];
      take(phraseHits);
      if (phraseHits.length < QUOTE_ROWS && tokens.length < 3) {
        take(gate(andMatch(tokens, open)));
        // A missing term gets no FTS candidates, irrespective of how well
        // the scorer handles typos. Require *all* corrected terms together.
        if (!seen.size) {
          const groups = tokens.map(t => coverage.corrections(t));
          if (groups.some(g => g.length)) {
            const terms = groups.map((g, i) => g.length ? g : [tokens[i]]);
            const corrected = terms.map(g => '(' + g.map(t => ftsTerm(t, false)).join(' OR ') + ')').join(' AND ');
            take(gate(corrected));
          }
        }
      }
      if (tokens.length >= 3 && !phraseHits.length && !cover) {
        const pieces = piecesMatch(tokens);
        if (pieces) take(run(ftsPieces, pieces));
      }
    }
    const rank = (rows: Hit[]): { quotes: QuoteRow[]; strength: number } => {
      const rel = new Map(rows.map((h) => [`${h.msgId}:${h.ord}`, h.rel]));
      return tokens.length >= 3 ? rankQuotePassages(q, rows, rel, QUOTE_ROWS, coverage.weights(tokens)) : { quotes: rankQuotes(q, rows, rel), strength: 0 };
    };
    let ranked = rank([...seen.values()]);
    if (!ranked.quotes.length && tokens.length >= 3) {
      // Only words of 4+ letters gate it, and at least two of them: a pair like
      // "the AND her" matches most of the library.
      const longest = tokens.filter((t) => t.length >= 4).sort((a, b) => b.length - a.length).slice(0, 3);
      if (longest.length >= 2) {
        // A multi-prefix OR materializes its expansions on every seek.
        // Never repeat that work for each slice of a broad result set.
        // Already-scored rows had no match, and scoring a row does
        // not depend on the other candidates in the batch.
        const extra = gate(anyTwoOfMatch(longest.map((t) => [t])), false)
          .filter(r => !seen.has(`${r.msgId}:${r.ord}`));
        if (extra.length) ranked = rank(extra);
      }
    }
    return { tapes, quotes: preferComplete(completed, withStories(ranked.quotes, ranked.strength)) };
  };

  const addImported = (r: MessageImportResult): MessageMeta[] => {
    const id = randomUUID();
    const tapeNo = parseTapeNo(r.tapeNo) ?? r.tapeNo;
    const txn = db.transaction(() => {
      upsertMessage.run(id, tapeNo, r.title, r.date, 0, 'local', Date.now());
      tapesRevision.bump();
      writeSermon(id, r.paragraphs);
    });
    txn();
    return listMeta();
  };

  return {
    installIndex,
    installSermon,
    installTape,
    installedTapeIds: () => (selectInstalledTapeIds.all() as { id: string }[]).map((r) => r.id),
    list: listMeta,
    get,
    search,
    addImported,
    count: () => (countMessages.get() as { n: number }).n,
  };
}
