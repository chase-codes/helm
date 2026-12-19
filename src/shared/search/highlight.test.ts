import { expect, test } from 'vitest';
import { highlightTokens, snippetAround } from './highlight';

test('marks whole words that match a token exactly or by prefix/fuzzy, keeps punctuation', () => {
  expect(highlightTokens('Jesus wept.', ['jesus'])).toEqual([
    { text: 'Jesus', hit: true },
    { text: ' wept.', hit: false }
  ]);
  expect(highlightTokens('a man named Zaccheus, which', ['zacchaeus'])).toEqual([
    { text: 'a man named ', hit: false },
    { text: 'Zaccheus', hit: true },
    { text: ', which', hit: false }
  ]);
});

test('no tokens → one unmarked segment; "son" does not mark "person"', () => {
  expect(highlightTokens('a person', [])).toEqual([{ text: 'a person', hit: false }]);
  expect(highlightTokens('a person', ['son'])).toEqual([{ text: 'a person', hit: false }]);
});

test('a hyphenated compound name bolds as one word', () => {
  expect(highlightTokens('born in Beth–lehem today', ['bethlehem'])).toEqual([
    { text: 'born in ', hit: false },
    { text: 'Beth–lehem', hit: true },
    { text: ' today', hit: false }
  ]);
});

const LONG =
  'Now we are going to turn in the Bible tonight to a very familiar passage, and then we shall speak for a little while on the subject of the Rapture of the church.';

test('snippetAround starts a long preview a few words before the first hit', () => {
  const s = snippetAround(LONG, ['rapture'], 36, { modern: false });
  expect(s.startsWith('… ')).toBe(true);
  expect(s).toContain('subject of the Rapture of the church.');
  expect(s.indexOf('Rapture')).toBeLessThanOrEqual(2 + 36);
  // Cut at a word boundary: the text after the ellipsis is a whole word of the original.
  expect(LONG).toContain(s.slice(2));
  expect(LONG[LONG.indexOf(s.slice(2)) - 1]).toBe(' ');
});

test('snippetAround leaves the text whole when the hit is near the start or absent', () => {
  expect(snippetAround(LONG, ['bible'], 36, { modern: false })).toBe(LONG);
  expect(snippetAround(LONG, ['zebra'], 36, { modern: false })).toBe(LONG);
  expect(snippetAround(LONG, [], 36)).toBe(LONG);
});

test('modern: false matches words as written, not through the KJV wording fold', () => {
  const on = highlightTokens('love thy neighbour', ['your']);
  const off = highlightTokens('love thy neighbour', ['your'], { modern: false });
  expect(on.some((x) => x.hit)).toBe(true);
  expect(off.some((x) => x.hit)).toBe(false);
});

test('snippetAround prefers the typed word over an earlier near-miss', () => {
  const text =
    'This is a subject that I trust the Lord will bless to our hearts as we wait upon Him, for He shall descend with the trump of God.';
  const s = snippetAround(text, ['trump'], 36, { modern: false });
  expect(s).toContain('trump of God.');
  expect(s).not.toContain('trust');
});

test('strict bolds the typed word and its forms, and a typo match only when nothing else hit', () => {
  const hits = (text: string, q: string[]): string[] =>
    highlightTokens(text, q, { modern: false, strict: true }).filter((x) => x.hit).map((x) => x.text);
  expect(hits('I trust the trump and the trumpets', ['trump'])).toEqual(['trump', 'trumpets']);
  expect(hits('I trust the Lord', ['trusy'])).toEqual(['trust']);
  expect(hits('his house is here', ['is'])).toEqual(['is']);
});

test('centres a preview on the phrase, not on the first small word', () => {
  const text = `${'This is one of the sentences he spoke that night. '.repeat(4)}For the trump of God shall sound.`;
  const snip = snippetAround(text, ['trump', 'of', 'god'], 36, { modern: false });
  expect(snip.startsWith('… ')).toBe(true);
  expect(snip.indexOf('trump')).toBeLessThan(40);
});

test('bolds a small word only beside another bold word', () => {
  const segs = highlightTokens('One of them heard the trump of God.', ['trump', 'of', 'god'], { strict: true, modern: false });
  expect(segs.filter((x) => x.hit).map((x) => x.text)).toEqual(['trump', 'of', 'God']);
});

test('whole: a word the text holds whole does not bold the longer words that start with it', () => {
  const hits = (text: string, q: string[]): string[] =>
    highlightTokens(text, q, { strict: true, whole: true }).filter((x) => x.hit).map((x) => x.text);
  expect(hits('The LORD is my shepherd; there is nothing for them to want.', ['the', 'lord'])).toEqual(['The', 'LORD']);
  // Another ending of the word is still the word.
  expect(hits('He loved them, and loveth them still, O lovely one', ['love'])).toEqual(['loved', 'loveth']);
  // A word cut short has nothing whole to prefer, so it bolds what it starts.
  expect(hits('For God so loved the world', ['lov'])).toEqual(['loved']);
});
