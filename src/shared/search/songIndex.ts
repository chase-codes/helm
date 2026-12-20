// A library is a few thousand songs, but hundreds of thousands of word occurrences.
// Intern the words once. A keystroke resolves against the vocabulary, then the scorer
// walks integer ids. There is no candidate cutoff before title and phrase ranking.
import type { SearchField, Song } from '../types';
import { normalizeCcli } from '../songs/musicKey';
import { levWithin, matchDist, matchTol, norm, stemsPair } from './fuzzy';

const TITLE = 1, AUTHOR = 2, LYRIC = 4;
const scopeOf = (field: SearchField): number =>
  field === 'title' ? TITLE : field === 'lyric' ? LYRIC : TITLE | AUTHOR | LYRIC;

export interface IndexedSong {
  song: Song;
  title: string;
  titleWords: string[];
  compact: string;
  initials: string;
  // [title, 0, author, 0, section, 0, section, 0, ...]. Zero breaks phrase runs.
  words: Uint32Array;
  titleEnd: number;
  lyricStart: number;
  // Exclusive word offset of each lyric line, in section order.
  lineEnds: Uint32Array;
  length: number;
}

interface Match {
  id: number;
  distance: number;
  solid: boolean;
  stemOnly: boolean;
  prefix: boolean;
}

// A swap costs two Levenshtein edits. Count it as one typing slip for short
// words too ("lvoe"), without widening their tolerance to arbitrary two edits.
function swapped(t: string, w: string): boolean {
  if (t.length !== w.length || t === w) return false;
  let i = 0;
  while (t[i] === w[i]) i++;
  return t[i] === w[i + 1] && t[i + 1] === w[i] && t.slice(i + 2) === w.slice(i + 2);
}

// A typo can itself be a real library word ("amazing grave"). Try one
// correction when the rest of a title lines up, even if the vocabulary
// found a different spelling elsewhere. A short word alone is no anchor.
export function closeTitle(tokens: string[], title: string[]): boolean {
  if (tokens.length < 2) return false;
  for (let start = 0; start <= title.length - tokens.length; start++) {
    let miss = -1, anchor = false, exact = 0;
    for (let j = 0; j < tokens.length; j++) {
      const t = tokens[j], w = title[start + j];
      if (w === t || (j === tokens.length - 1 && w.startsWith(t))) {
        if (w === t) exact++;
        if (t.length >= 3) anchor = true;
      } else if (miss === -1) miss = j;
      else { miss = -1; break; }
    }
    if (miss === -1) continue;
    const t = tokens[miss], w = title[start + miss];
    // With only short words, require two complete matches and one real
    // spelling slip. "be till my" can find "be still my", "be till" cannot.
    if (!anchor) {
      if (exact >= 2 && t.length >= 3 && w.length >= 3 && (swapped(t, w) || levWithin(t, w, 1) === 1)) return true;
      continue;
    }
    if (miss === tokens.length - 1 && t.length < 3) continue;
    if (swapped(t, w) || matchDist(t, w) <= matchTol(t.length)) return true;
  }
  return false;
}

// The first 30 positions fit a phrase mask. Longer pastes still get coverage
// and frequency credit for the remaining words without wrapping a bit shift.
export const PHRASE_WORDS = 30;
export interface WordMatch {
  tail?: number[];
  mask: number;
  exact: number;
  prefix: number;
  near: number;
  plain: number;
  solid: number;
}

export interface SongQuery {
  q: string;
  kind: 'browse' | 'empty' | 'ccli' | 'text';
  tokens: string[];
  field: SearchField;
  matches: WordMatch[];
  vocabulary: readonly string[];
}

export interface LyricSpan { start: number; end: number }

// Allow one typing error (even a real word like "ten" for "then"), or
// one omitted word inside a longer line. Everything else must line up.
// A section break has id zero and can neither match nor be skipped.
export function correctedLine(query: SongQuery, doc: IndexedSong): LyricSpan | null {
  const { tokens, vocabulary } = query;
  const { words } = doc;
  const n = tokens.length;
  for (let i = doc.lyricStart; i <= words.length - n; i++) {
    let miss = 0;
    while (miss < n && vocabulary[words[i + miss]] === tokens[miss]) miss++;
    if (miss === n || !words[i + miss]) continue;
    if (miss > 0 && n >= 4) {
      let j = miss;
      while (j < n && vocabulary[words[i + j + 1]] === tokens[j]) j++;
      if (j === n) return { start: i, end: i + n + 1 };
    }
    const t = tokens[miss], w = vocabulary[words[i + miss]];
    if (t.length < 3 || w.length < 3) continue;
    let j = miss + 1;
    while (j < n && vocabulary[words[i + j]] === tokens[j]) j++;
    // While finishing the next word, keep the two exact words that
    // supported the correction before the operator typed that prefix.
    const partial = n >= 4 && j === n - 1 && vocabulary[words[i + j]].startsWith(tokens[j]);
    if ((j === n || partial) && (swapped(t, w) || levWithin(t, w, 1) === 1)) return { start: i, end: i + n };
  }
  return null;
}

export class SongIndex {
  private ids = new Map<string, number>();
  private scope: number[] = [0];
  private vocabulary: string[] = [''];
  private docs = new WeakMap<Song, IndexedSong>();
  private cache = new Map<string, Match[]>();
  private songs: Song[] = [];
  private rows: IndexedSong[] = [];

  // The repository replaces a Song on a write. Reuse every unaffected encoding,
  // but recompute which words are present: a deleted title cannot suppress a typo.
  reset(songs: Song[]): void {
    this.songs = songs;
    this.rows = [];
    this.scope.fill(0);
    this.cache.clear();
  }

  private encode(song: Song): IndexedSong {
    const words: number[] = [];
    const lineEnds: number[] = [];
    const append = (text: string): void => {
      if (!text) return;
      for (const w of text.split(' ')) {
        let id = this.ids.get(w);
        if (id === undefined) {
          id = this.scope.length;
          this.ids.set(w, id);
          this.vocabulary.push(w);
          this.scope.push(0);
        }
        words.push(id);
      }
    };
    const title = norm(song.title);
    append(title);
    const titleEnd = words.length;
    words.push(0);
    append(norm(song.author));
    words.push(0);
    const lyricStart = words.length;
    for (const section of song.sections) {
      for (const line of section.lines) {
        append(norm(line));
        lineEnds.push(words.length);
      }
      words.push(0);
    }
    const titleWords = title.split(' ');
    const doc = {
      song, title, titleWords, compact: titleWords.join(''), initials: titleWords.map((w) => w[0]).join(''),
      words: Uint32Array.from(words), titleEnd, lyricStart, lineEnds: Uint32Array.from(lineEnds),
      length: words.length - song.sections.length - 2, // Exclude the field and section separators.
    };
    this.docs.set(song, doc);
    return doc;
  }

  // The library load warms this in small batches between main-process events.
  // A search that gets here first finishes the outstanding batch synchronously.
  prepare(count = Infinity): boolean {
    const end = Math.min(this.songs.length, this.rows.length + count);
    while (this.rows.length < end) {
      const song = this.songs[this.rows.length];
      const doc = this.docs.get(song) ?? this.encode(song);
      this.rows.push(doc);
      for (let i = 0; i < doc.words.length; i++) {
        const id = doc.words[i];
        if (id) this.scope[id] |= i < doc.titleEnd ? TITLE : i < doc.lyricStart ? AUTHOR : LYRIC;
      }
    }
    return this.rows.length === this.songs.length;
  }

  // Look for written forms first. Guess a spelling only if the requested field
  // has none, and only at the nearest distance. Digits keep numeric neighbours
  // ("10000" also finds "1000"). Short words never fuzz into arbitrary words.
  private resolve(t: string, field: SearchField, last: boolean): Match[] {
    const key = field + (last ? ':' : ' ') + t;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const scope = scopeOf(field);
    const digits = /^\d+$/.test(t);
    const matches: Match[] = [];
    for (const [w, id] of this.ids) {
      if (!(this.scope[id] & scope)) continue;
      const exact = w === t;
      const prefix = !exact && (last || t.length >= 3 || digits) && w.startsWith(t);
      if (!exact && !prefix && !stemsPair(t, w)) continue;
      matches.push({ id, distance: exact ? 0 : 1, solid: w.length >= t.length || w.length >= 5, stemOnly: !exact && !prefix, prefix });
    }
    if ((!matches.length || digits) && t.length >= 3) {
      let best = matchTol(t.length);
      const guesses: Match[] = [];
      for (const [w, id] of this.ids) {
        if (!(this.scope[id] & scope) || Math.abs(w.length - t.length) > best) continue;
        if (digits && (!/^\d+$/.test(w) || w.startsWith(t))) continue;
        const d = swapped(t, w) ? 1 : matchDist(t, w);
        if (d > best) continue;
        if (d < best && !digits) { best = d; guesses.length = 0; }
        guesses.push({ id, distance: d, solid: w.length >= t.length || (w.length >= 5 && d === 1), stemOnly: false, prefix: false });
      }
      matches.push(...guesses);
    }
    if (this.cache.size >= 512) this.cache.clear();
    this.cache.set(key, matches);
    return matches;
  }

  query(raw: string, field: SearchField): { rows: IndexedSong[]; query: SongQuery } {
    this.prepare();
    // An explicitly labelled identifier must never expand to nearby
    // numbers or numeric titles. Bare numbers still use ordinary search.
    const labelled = field === 'all' && /^\s*ccli\b.*[#\d]/i.test(raw);
    const q = labelled ? normalizeCcli(raw) : norm(raw);
    const kind = q ? (labelled ? 'ccli' : 'text') : (raw.trim() ? 'empty' : 'browse');
    const tokens = kind === 'text' ? q.split(' ') : [];
    const matches: WordMatch[] = new Array(this.scope.length);
    tokens.forEach((t, j) => {
      const bit = 1 << j;
      for (const m of this.resolve(t, field, j === tokens.length - 1)) {
        const w = matches[m.id] ??= { mask: 0, exact: 0, prefix: 0, near: 0, solid: 0, plain: 0 };
        if (j >= PHRASE_WORDS) {
          (w.tail ??= []).push(j);
          continue;
        }
        w.mask |= bit;
        if (!m.distance) w.exact |= bit;
        if (m.prefix) w.prefix |= bit;
        if (m.distance <= 1) w.near |= bit;
        if (m.solid) w.solid |= bit;
        if (!m.stemOnly) w.plain |= bit;
      }
    });
    return { rows: this.rows, query: { q, kind, tokens, field, matches, vocabulary: this.vocabulary } };
  }
}
