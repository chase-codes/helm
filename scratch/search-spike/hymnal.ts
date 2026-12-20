// Optional, offline search evaluation with Project Gutenberg #46041.
// The text stays outside Helm. See hymnal.test.ts for how to run it.
import { norm } from '../../src/shared/search/fuzzy';
import type { NewSongInput } from '../../src/shared/types';

export function readHymnal(text: string): NewSongInput[] {
  const book = text.replace(/\r/g, '');
  const index = book.split('INDEX OF FIRST LINES.')[1];
  if (!index) throw new Error('Expected Project Gutenberg #46041 in plain text');
  const authors = new Map<number, string>();
  for (const entry of index.matchAll(/_([^_\n]+)_ +(\d+) *$/gm)) authors.set(Number(entry[2]), entry[1]);
  // Each number and meter precede a topic and scripture references, then
  // one blank-line-separated block per verse. #203 omits the topic.
  const bodies = book.split('CONTENTS.')[0].split(/^\d+ +.*\n/gm).slice(1);
  return bodies.map((body, i) => {
    const verses = body.split(/\n{2,}/).slice(body.startsWith('\n') ? 0 : 1)
      .filter((b) => b.trim().includes('\n') && !/^ {16}/.test(b))
      .map((b) => b.trim().replace(/^\d+ +/, '').split('\n').map((l) => l.trim()).join('\n'));
    if (!verses.length) throw new Error('Missing text for hymn ' + (i + 1));
    return { title: verses[0].split('\n')[0], author: authors.get(i + 1) ?? '', text: verses.join('\n\n') };
  });
}

// One adjacent-letter transposition in the longest word.
function typo(words: string[]): string | undefined {
  const longest = words.reduce((a, b) => a.length >= b.length ? a : b);
  const swapped = longest.replace(/^(.)(.)(.)(.+)$/, '$1$3$2$4');
  if (swapped !== longest) return words.join(' ').replace(longest, swapped);
}

export function probes(song: NewSongInput, index: number): Record<string, string | undefined> {
  const title = norm(song.title).split(' ');
  const sections = song.text.split('\n\n');
  const words = norm(sections[Math.floor(sections.length / 2)]).split(' ');
  const start = Math.max(0, Math.floor((words.length - 5) / 2));
  const line = words.slice(start, start + 5);
  // Sample a different stanza and vary which internal word is missing.
  const last = norm(sections.at(-1)!).split(' ').slice(1, 7);
  return {
    title: title.join(' '),
    opening: title.slice(0, 3).join(' '),
    titleTypo: typo(title),
    lyric: line.join(' '),
    partial: [...line.slice(0, -1), line.at(-1)!.slice(0, 2)].join(' '),
    lyricTypo: typo(line),
    missingWord: line.filter((_, j) => j !== 2).join(' '),
    otherVerse: last.join(' '),
    otherGap: last.filter((_, j) => j !== (index % 2 === 0 ? 1 : 4)).join(' '),
  };
}

// The first letter may be dropped, leaving a real word such as "till"
// for "still". Use the longest word in a three-word opening, ties leftmost.
export function openingWithDeletion(song: NewSongInput): string | undefined {
  const words = norm(song.title).split(' ').slice(0, 3);
  if (words.length < 3) return;
  const i = words.reduce((best, word, j) => word.length > words[best].length ? j : best, 0);
  if (words[i].length < 4) return;
  words[i] = words[i].slice(1);
  return words.join(' ');
}
