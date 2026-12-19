import { expect, test } from 'vitest';
import { foldCompoundNames, parseVerseQuery, verseKey } from './verseScore';

test('parseVerseQuery: tokens via norm; surrounding quotes mean phrase', () => {
  expect(parseVerseQuery('For God so loved')).toEqual({ tokens: ['for', 'god', 'so', 'loved'], phrase: false });
  expect(parseVerseQuery('"in the beginning"')).toEqual({ tokens: ['in', 'the', 'beginning'], phrase: true });
  expect(parseVerseQuery('"john')).toEqual({ tokens: ['john'], phrase: false });
  expect(parseVerseQuery('   ')).toEqual({ tokens: [], phrase: false });
});

test('foldCompoundNames joins a dashed proper noun and leaves other dashes alone', () => {
  expect(foldCompoundNames('Beth\u2013lehem of Judaea')).toBe('Bethlehem of Judaea');
  expect(foldCompoundNames('verses 3 - 5')).toBe('verses 3 - 5');
});

test('verseKey names one verse', () => {
  expect(verseKey({ book: 'John', chapter: 3, verse: 16 })).toBe('John:3:16');
});
