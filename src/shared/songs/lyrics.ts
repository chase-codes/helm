import type { Song, SongSection } from '../types';

// The on-disk FTS index and import deduplication use the flattened lyrics.
// SongIndex reads the sections directly to preserve phrase and line boundaries.
export const lyricsOfSections = (sections: SongSection[]): string =>
  sections.map((sc) => sc.lines.join(' ')).join(' ');

export const lyricsOf = (s: Song): string => lyricsOfSections(s.sections);
