import type { Song, SongSearchResult, SearchField } from '../types';
import { closeTitle, correctedLine, PHRASE_WORDS, SongIndex, type IndexedSong, type LyricSpan, type SongQuery } from './songIndex';

export interface ScoredSong {
  score: number;
  snippet: string;
  titleCoverage: number;
  titleCloseness: number;
  phrase: number;          // Longest consecutive run, including guessed words.
  corrected: LyricSpan | null;
  phraseMatch: number;     // In order: 2 exact, 1 unfinished last word, 0 neither.
  coverage: number;
  covWeight: number;
  dist: number;
  idfWeight: number;
  rel: number;
  tf: number;
  titleStartsWith: boolean;
  titleLen: number;
  title: string;
}

interface ScoredInternal extends ScoredSong { exact: number; frequency: number[] }

// Direct title hits come first, then a literal phrase, then a corrected title.
// The full-match band below these starts at 380, the partial band at 360.
const TITLE_SHORTCUT = 850;
const CORRECTED_TITLE = 780;

function count(mask: number): number {
  let n = 0;
  while (mask) { mask &= mask - 1; n++; }
  return n;
}

// Read the same matches as the ranker. Prefer the actual phrase, then the most
// written words, then guesses. A second line must add something to earn its space.
function bestSnippet(query: SongQuery, doc: IndexedSong, corrected: LyricSpan | null): string {
  const { tokens, matches } = query;
  const last = tokens.length <= PHRASE_WORDS ? 1 << (tokens.length - 1) : 0;
  // Pack the four comparisons in order. Each count occupies five bits.
  const quality = (phraseMatch: number, exact: number, prefix: number, mask: number): number =>
    phraseMatch * 32768 + count(exact) * 1024 + count(prefix | exact) * 32 + count(mask);
  let best = 0, text = '', k = doc.lyricStart, line = 0, paired = false;
  for (const { lines } of doc.song.sections) {
    let prevStart = k;
    let before = 0, prevExact = 0, prevPrefix = 0, prevRun = 0;
    for (let i = 0; i < lines.length; i++) {
      let mask = 0, exact = 0, prefix = 0, run = 0, pairRun = prevRun;
      let singleMatch = 0, pairMatch = 0;
      const start = k, end = doc.lineEnds[line++];
      if (corrected && corrected.start >= prevStart && corrected.end <= end) {
        return corrected.start < start ? lines[i - 1] + ' / ' + lines[i] : lines[i];
      }
      prevStart = start;
      for (; k < end; k++) {
        const m = matches[doc.words[k]];
        if (!m) { run = pairRun = 0; continue; }
        if (!text && m.tail) text = lines[i];
        mask |= m.mask;
        exact |= m.exact;
        prefix |= m.prefix;
        const written = m.exact | (m.prefix & last);
        run = ((run << 1) | 1) & written;
        pairRun = ((pairRun << 1) | 1) & written;
        const strength = m.exact & last ? 2 : 1;
        if (run & last) singleMatch = Math.max(singleMatch, strength);
        if (pairRun & last) pairMatch = Math.max(pairMatch, strength);
      }
      const single = quality(singleMatch, exact, prefix, mask);
      if (single > best || (paired && single === best)) { best = single; text = lines[i]; paired = false; }
      const pair = quality(pairMatch, exact | prevExact, prefix | prevPrefix, mask | before);
      if (i > 0 && pair > best) { best = pair; paired = true; text = lines[i - 1] + ' / ' + lines[i]; }
      before = mask;
      prevExact = exact;
      prevPrefix = prefix;
      prevRun = run;
    }
    k++; // Section break.
  }
  return text;
}

function scoreSignals(query: SongQuery, doc: IndexedSong, rel: number): ScoredInternal {
  const { q, tokens, field, matches } = query;
  const { title, words } = doc;
  const n = tokens.length;
  const last = n <= PHRASE_WORDS ? 1 << (n - 1) : 0;
  const titleStartsWith = field !== 'lyric' && title.startsWith(q);
  let score = 0;
  if (query.kind === 'ccli') score = doc.song.ccli === q ? 1100 : 0;
  else if (!q) score = query.kind === 'browse' ? 1 : 0;
  else if (field !== 'lyric') {
    // Word starts only: "art" must never promote "Heart". A joined title and
    // initials are shortcuts below direct title hits, never lyric matches.
    if (title === q) score = 1200;
    else if (titleStartsWith) score = 1000;
    else {
      const i = title.indexOf(' ' + q);
      if (i >= 0) score = 1000 - (i + 1);
      else if (n === 1 && q.length >= 4 && doc.compact.startsWith(q)) score = 900;
      else if (n === 1 && q.length >= 4 && doc.initials === q) score = TITLE_SHORTCUT;
      // In All, an article and the last title word ("the cross") are
      // stronger than the same two common words in another song's lyrics.
      else if (n === 2 && /^(a|an|the)$/.test(tokens[0]) && tokens[1].length >= 3
        && doc.titleWords[0] === tokens[0] && doc.titleWords.at(-1) === tokens[1]) score = TITLE_SHORTCUT;
      else if (closeTitle(tokens, doc.titleWords)) score = CORRECTED_TITLE;
    }
    if (field === 'all' && doc.song.ccli === q) score = Math.max(score, 1100);
  }

  let have = 0, prefix = 0, plain = 0, solid = 0, near = 0, exact = 0, tf = 0;
  let inTitle = 0, titleExact = 0, titleNear = 0;
  let run = 0, phraseMatch = 0, phrase = 0;
  const runs = new Uint8Array(Math.min(n, PHRASE_WORDS));
  const frequency = tokens.map(() => 0);
  const end = field === 'title' ? doc.titleEnd : words.length;
  // Walk once. Each bit in a word mask is a query position. A break between
  // sections (or fields) has no mask, so only line breaks are transparent.
  for (let i = field === 'lyric' ? doc.lyricStart : 0; i < end; i++) {
    const m = matches[words[i]];
    if (!m) {
      run = 0;
      continue;
    }
    have |= m.mask;
    prefix |= m.prefix;
    plain |= m.plain;
    solid |= m.solid;
    near |= m.near;
    exact |= m.exact;
    tf += count(m.exact);
    if (i < doc.titleEnd) {
      inTitle |= m.solid;
      titleExact |= m.exact;
      titleNear |= m.near & m.solid;
    }
    run = ((run << 1) | 1) & (m.exact | (m.prefix & last));
    // An exact final word elsewhere in this song cannot complete the
    // phrase here ("the stars I" vs "the stars in" followed later by "I").
    if (n >= 2 && run & last) phraseMatch = Math.max(phraseMatch, m.exact & last ? 2 : 1);
    // Same field weights as the SQLite ranker. Each resolved word
    // contributes to the term the operator typed, including a corrected typo.
    const weight = field !== 'all' || i >= doc.lyricStart ? 1 : i < doc.titleEnd ? 8 : 2;
    if (m.tail) for (const j of m.tail) frequency[j] += weight;
    // Update only matched positions, right-to-left for repeated words.
    const prev = matches[words[i - 1]]?.mask ?? 0;
    for (let mask = m.mask; mask; ) {
      const j = 31 - Math.clz32(mask);
      frequency[j] += weight;
      runs[j] = j && (prev & (1 << (j - 1))) ? runs[j - 1] + 1 : 1;
      if (runs[j] > phrase) phrase = runs[j];
      mask ^= 1 << j;
    }
  }

  let strong = 0, covWeight = 0, extra = 0, strongExtra = false;
  for (let j = 0; j < n; j++) {
    if (!frequency[j]) continue;
    covWeight += tokens[j].length;
    if (j >= PHRASE_WORDS) {
      extra++;
      if (tokens[j].length >= 3) strongExtra = true;
    } else if (tokens[j].length >= 3) strong |= 1 << j;
  }
  // The first letter or two of the next word can complete a literal run
  // without changing the score of the words already typed.
  const trailing = n > 1 && tokens[n - 1].length < 3 && !(exact & last) ? last : 0;
  if (have && count(have | trailing) + extra === n) {
    const credit = Math.min(PHRASE_WORDS, count(plain & ~trailing) + extra);
    score = Math.max(score, 380 + credit * 12);
  } else if (field !== 'title' && (strongExtra || (strong & solid))) score = Math.max(score, 360);

  // Most rows fail this cheap count. Only revisit a lyric that could be
  // missing exactly one word, and leave direct titles and literal runs alone.
  const corrected = field !== 'title' && score < CORRECTED_TITLE && !phraseMatch
    && n >= 3 && n <= PHRASE_WORDS && count(exact | (prefix & last)) >= n - 1 ? correctedLine(query, doc) : null;
  // Two short words alone earn no partial score. An aligned, verified
  // correction gives them enough context to qualify.
  if (corrected && !score) score = 360;
  inTitle &= strong;
  return {
    score, snippet: '', titleCoverage: count(inTitle),
    titleCloseness: count(inTitle & ~titleExact) + count(inTitle & ~titleNear),
    phrase, phraseMatch, corrected, coverage: count(have) + extra, covWeight, dist: count(have & ~exact) + count(have & ~near),
    idfWeight: 0, rel, tf, titleStartsWith, titleLen: title.length, title, exact, frequency,
  };
}

// Order by primary score, then by relevance sub-signals, then lexicographically by
// title. Insertion order can no longer decide a winner between two distinct titles.
function compareRelevance(a: ScoredSong, b: ScoredSong): number {
  // A remembered line beats incidental title words, even mid-word.
  if (a.score < TITLE_SHORTCUT && b.score < TITLE_SHORTCUT && a.phraseMatch !== b.phraseMatch) return b.phraseMatch - a.phraseMatch;
  if (a.score < CORRECTED_TITLE && b.score < CORRECTED_TITLE && !!a.corrected !== !!b.corrected) {
    return a.corrected ? -1 : 1;
  }
  if (b.score !== a.score) return b.score - a.score;
  // Partial band only (score 360): the candidates matched DIFFERENT token subsets,
  // and a rare EXACTLY-matched token outranks a common one wherever it matched (W6).
  // The guard is load-bearing: since only exact matches feed idfWeight, full-band
  // candidates can differ in idfWeight too (exact vs prefix/fuzzy matches of the same
  // tokens) — the score check is what keeps rarity from reordering any band but the
  // partial one. Compared in whole ln-units (rounded):
  // sub-unit rarity differences (e.g. a common token matched exactly by one candidate
  // vs a fuzzy/prefix guess by the other) are noise and fall through to the existing
  // chain below.
  if (a.score === 360) {
    const ia = Math.round(a.idfWeight);
    const ib = Math.round(b.idfWeight);
    if (ib !== ia) return ib - ia;
  }
  if (b.titleCoverage !== a.titleCoverage) return b.titleCoverage - a.titleCoverage;
  if (b.covWeight !== a.covWeight) return b.covWeight - a.covWeight; // more of the query matched (W1) — stopwords weigh less
  if (a.titleCloseness !== b.titleCloseness) return a.titleCloseness - b.titleCloseness;
  if (a.dist !== b.dist) return a.dist - b.dist;                     // closer/more exact matches win (W5)
  if (b.phrase !== a.phrase) return b.phrase - a.phrase;             // …then contiguity of what matched
  if (b.coverage !== a.coverage) return b.coverage - a.coverage;
  if (b.rel !== a.rel) return b.rel - a.rel;
  if (b.tf !== a.tf) return b.tf - a.tf;
  if (a.titleStartsWith !== b.titleStartsWith) return a.titleStartsWith ? -1 : 1;
  if (a.titleLen !== b.titleLen) return a.titleLen - b.titleLen;
  return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
}

export function searchSongs(index: SongIndex, raw: string, field: SearchField, limit = 50, rel?: Map<string, number>): SongSearchResult[] {
  const { query, rows } = index.query(raw, field);
  // A nonblank query stripped by normalization must never put an
  // arbitrary song under Shift+Enter. Only blank fields browse the library.
  if (query.kind === 'empty') return [];
  if (query.kind === 'browse') return rows.slice(0, limit).map(({ song }) => ({ song, score: 1, snippet: '' }));
  const scored: { doc: IndexedSong; s: ScoredInternal }[] = [];
  const df = query.tokens.map(() => 0);
  const libraryDf = query.tokens.map(() => 0);
  let totalLength = 0;
  for (const doc of rows) {
    if (query.kind === 'ccli' && doc.song.ccli !== query.q) continue;
    const s = scoreSignals(query, doc, rel?.get(doc.song.id) ?? 0);
    totalLength += doc.length;
    for (let j = 0; j < libraryDf.length; j++) if (s.frequency[j]) libraryDf[j]++;
    if (s.score <= 0) continue;
    scored.push({ doc, s });
    for (let j = 0; j < df.length; j++) if (s.frequency[j]) df[j]++;
  }
  // Only exact words earn rarity credit. A guessed ending that happens to
  // occur once must not pull the top result away in the middle of typing.
  const idf = df.map((freq) => Math.log((scored.length + 1) / (freq + 1)));
  // Keep BM25 as a late tie-breaker, with FTS5's length normalization and
  // saturation. A chorus repeated ten times should not be worth ten choruses.
  const avgLength = totalLength / rows.length || 1;
  const weights = libraryDf.map((n) => Math.max(1e-6, Math.log((rows.length - n + 0.5) / (n + 0.5))));
  for (const { doc, s } of scored) {
    if (!rel) {
      const length = doc.length;
      const k = 1.2 * (0.25 + 0.75 * length / avgLength);
      for (let j = 0; j < weights.length; j++) {
        const f = s.frequency[j];
        s.rel += weights[j] * 2.2 * f / (f + k);
      }
    }
    if (s.score !== 360) continue;
    for (let j = 0; j < Math.min(df.length, PHRASE_WORDS); j++) if (s.exact & (1 << j)) s.idfWeight = Math.max(s.idfWeight, idf[j]);
  }
  return scored
    .sort((a, b) => compareRelevance(a.s, b.s))
    .slice(0, limit)
    .map(({ doc, s }) => ({ song: doc.song, score: s.score, snippet: field === 'title' ? '' : bestSnippet(query, doc, s.corrected) }));
}

export function rankSongs(query: string, songs: Song[], field: SearchField, rel?: Map<string, number>, limit = Infinity): SongSearchResult[] {
  const index = new SongIndex();
  index.reset(songs);
  return searchSongs(index, query, field, limit, rel);
}

export function scoreSong(raw: string, song: Song, field: SearchField, rel = 0): ScoredSong {
  const index = new SongIndex();
  index.reset([song]);
  const { rows, query } = index.query(raw, field);
  const { exact: _exact, frequency: _frequency, ...s } = scoreSignals(query, rows[0], rel);
  if (s.score && query.q && field !== 'title') s.snippet = bestSnippet(query, rows[0], s.corrected);
  return s;
}
