import { expect, test } from 'vitest';
import { buildVerseIndex, searchVerseIndex, NEAR_ROWS, type VerseRow } from './verseIndex';
import { verseKey } from './verseScore';

const v = (book: string, chapter: number, verse: number, text: string): VerseRow => ({ book, chapter, verse, text });
const keys = (rows: VerseRow[], q: string, book?: string): string[] =>
  searchVerseIndex(buildVerseIndex(rows), q, { book }).hits.map((h) => verseKey(h) + (h.near ? '~' : ''));

test('every word must be there; another ending and a typo count', () => {
  const rows = [
    v('Luke', 19, 2, 'a man named Zaccheus, and he was rich'),
    v('Luke', 15, 13, 'the younger son went into a far country'),
  ];
  expect(keys(rows, 'zaccheus rich')).toEqual(['Luke:19:2']);
  expect(keys(rows, 'zacchaeus')).toEqual(['Luke:19:2']); // one letter out
  expect(keys(rows, 'sons country')).toEqual(['Luke:15:13']); // "sons" for "son"
  expect(keys(rows, 'prodigal son')).toEqual([]);
});

test('a quoted phrase needs the words in a row, in order', () => {
  const rows = [v('Genesis', 1, 1, 'In the beginning God created'), v('John', 9, 9, 'the beginning was in God')];
  expect(keys(rows, '"in the beginning"')).toEqual(['Genesis:1:1']);
  expect(keys(rows, '"beginning the"')).toEqual([]);
});

test('saying the phrase beats holding its words; then the order of the Bible', () => {
  const rows = [
    v('John', 1, 1, 'In the beginning was the Word'),
    v('Genesis', 1, 1, 'In the beginning God created the heaven'),
    v('Acts', 11, 15, 'as on us at the beginning in those days'),
  ];
  // Fed out of order on purpose: the index sorts, so the result never depends on it.
  expect(keys(rows, 'in the beginning')).toEqual(['Genesis:1:1', 'John:1:1', 'Acts:11:15']);
});

test('the word itself beats a longer word that starts with it', () => {
  const rows = [
    v('Isaiah', 65, 17, 'For, behold, I create new heavens and a new earth'),
    v('Revelation', 21, 1, 'And I saw a new heaven and a new earth'),
  ];
  expect(keys(rows, 'new heaven and a new earth')).toEqual(['Revelation:21:1', 'Isaiah:65:17']);
});

test('a small word is only ever itself: "if" is not "of"', () => {
  const rows = [
    v('Exodus', 22, 25, 'If thou lend money to any of my people that is poor'),
    v('2 Chronicles', 7, 14, 'If my people, which are called by my name, shall humble themselves'),
  ];
  expect(keys(rows, 'if my people')[0]).toBe('2 Chronicles:7:14');
});

test('a finished word is not the start of a longer one, the word being typed is', () => {
  const rows = [v('Joel', 2, 28, 'your young men shall see visions'), v('John', 8, 32, 'the truth shall make you free')];
  expect(keys(rows, 'you free')).toEqual(['John:8:32']);
  expect(keys(rows, 'men shall see vis')).toEqual(['Joel:2:28']);
  // A finished word the translation does not have at all is a word cut short.
  expect(keys(rows, 'visio men')).toEqual(['Joel:2:28']);
});

test('older and modern wording meet (wording.ts)', () => {
  const rows = [
    v('Leviticus', 19, 18, 'thou shalt love thy neighbour as thyself'),
    v('2 Corinthians', 9, 7, 'for God loveth a cheerful giver.'),
    v('Psalm', 119, 50, 'your word has given me life'),
  ];
  expect(keys(rows, 'love your neighbor as yourself')).toEqual(['Leviticus:19:18']);
  expect(keys(rows, 'god loves a cheerful giver')).toEqual(['2 Corinthians:9:7']);
  expect(keys(rows, 'thy word hath')).toEqual(['Psalm:119:50']);
});

test('close matches: most of it, flagged near, the one that says it in order first', () => {
  const rows = [
    v('John', 3, 16, 'For God so loved the world, that he gave his only begotten Son'),
    v('Psalm', 24, 1, 'The earth is the Lord\'s, and the fulness thereof; for God so made it'),
    v('John', 11, 35, 'Jesus wept.'),
  ];
  const r = searchVerseIndex(buildVerseIndex(rows), 'for god so loved the earth');
  expect(r.total).toBe(0);
  expect(r.hits.map((h) => [verseKey(h), h.near])).toEqual([['John:3:16', true], ['Psalm:24:1', true]]);
  // No close matches for two words, or for a quoted phrase.
  expect(keys(rows, 'jesus laughed')).toEqual([]);
  expect(keys(rows, '"god so loved earth"')).toEqual([]);
});

test('a close match needs two real words: small words alone admit nothing', () => {
  const rows = [v('Psalm', 23, 1, 'The Lord is my shepherd; I shall not want.')];
  expect(keys(rows, 'the is my xyzzy')).toEqual([]);
  expect(keys(rows, 'lord is my shepherd xyzzy')).toEqual(['Psalm:23:1~']);
});

test('a small word wrong or extra still finds the verse', () => {
  const rows = [
    v('Romans', 8, 31, 'If God be for us, who can be against us?'),
    v('Romans', 12, 1, 'that ye present your bodies a living sacrifice, holy, acceptable unto God'),
  ];
  expect(keys(rows, 'if god is for us who can be against us')).toEqual(['Romans:8:31~']);
  expect(keys(rows, 'present your bodies as a living sacrifice')).toEqual(['Romans:12:1~']);
});

test('a verse that says the whole phrase leaves no room for close matches', () => {
  const rows = [
    v('John', 11, 35, 'Jesus wept.'),
    v('Luke', 19, 41, 'he beheld the city, and wept over it'),
    v('John', 3, 16, 'For God so loved the world'),
    v('1 John', 4, 9, 'God sent his only begotten Son into the world'),
  ];
  expect(keys(rows, 'for god so loved the world')).toEqual(['John:3:16']);
});

test('at most a handful of close matches', () => {
  const rows = Array.from({ length: 20 }, (_, i) => v('Psalm', 1, i + 1, `the lord is my rock number ${i}`));
  const r = searchVerseIndex(buildVerseIndex(rows), 'the lord is my shepherd');
  expect(r.total).toBe(0);
  expect(r.hits).toHaveLength(NEAR_ROWS);
});

test('among verses that match alike, the well-known one leads', () => {
  const rows = [
    v('2 Kings', 18, 22, 'We trust in the Lord our God'),
    v('Psalm', 37, 3, 'Trust in the Lord, and do good'),
    v('Proverbs', 3, 5, 'Trust in the Lord with all thine heart'),
    v('Psalm', 4, 5, 'put your trust in the Lord.'),
  ];
  expect(keys(rows, 'trust in the lord')).toEqual(['Proverbs:3:5', 'Psalm:37:3', '2 Kings:18:22', 'Psalm:4:5']);
});

test('among the rest, the verse that opens with the words leads', () => {
  const rows = [
    v('Judges', 4, 14, 'Up; for this is the day in which the Lord hath delivered'),
    v('Ezekiel', 39, 8, 'This is the day whereof I have spoken'),
  ];
  expect(keys(rows, 'this is the day')).toEqual(['Ezekiel:39:8', 'Judges:4:14']);
});

test('one book only', () => {
  const rows = [v('Acts', 2, 38, 'Repent, and be baptized every one of you'), v('Mark', 1, 15, 'repent ye, and believe the gospel')];
  expect(keys(rows, 'repent ye')).toEqual(['Mark:1:15', 'Acts:2:38']); // "ye" is "you": both hold it
  expect(keys(rows, 'repent', 'Acts')).toEqual(['Acts:2:38']);
  expect(keys(rows, 'repent', 'Jude')).toEqual([]);
});

test('limit pages the hits; total is every verse that holds the words', () => {
  const rows = Array.from({ length: 30 }, (_, i) => v('Psalm', 119, i + 1, 'thy word is truth'));
  const r = searchVerseIndex(buildVerseIndex(rows), 'word', { limit: 10 });
  expect(r.hits).toHaveLength(10);
  expect(r.total).toBe(30);
});

test('nothing to search: no words, or only a letter or two', () => {
  const ix = buildVerseIndex([v('John', 11, 35, 'Jesus wept.')]);
  expect(searchVerseIndex(ix, '')).toEqual({ hits: [], total: 0, phrase: false });
  expect(searchVerseIndex(ix, '"')).toEqual({ hits: [], total: 0, phrase: false });
  expect(searchVerseIndex(ix, 'je')).toEqual({ hits: [], total: 0, phrase: false });
});

test('one search leaves nothing behind for the next', () => {
  const ix = buildVerseIndex([v('John', 11, 35, 'Jesus wept.'), v('John', 3, 16, 'For God so loved the world')]);
  expect(searchVerseIndex(ix, 'jesus wept').total).toBe(1);
  expect(searchVerseIndex(ix, 'loved').hits.map(verseKey)).toEqual(['John:3:16']);
  expect(searchVerseIndex(ix, 'jesus wept').hits.map(verseKey)).toEqual(['John:11:35']);
});
