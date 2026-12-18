import { describe, expect, it, test } from 'vitest';
import { andGroupsMatch, anyTwoOfMatch, ftsTerm, orPrefixMatch, piecesMatch, FTS_CANDIDATE_LIMIT } from './ftsQuery';

test('ftsTerm quotes, escapes embedded quotes, and appends * for prefix', () => {
  expect(ftsTerm('love', true)).toBe('"love"*');
  expect(ftsTerm('love', false)).toBe('"love"');
  expect(ftsTerm('a"b', false)).toBe('"a""b"');
});

test('orPrefixMatch is the songs/quotes shape: prefix terms joined by OR', () => {
  expect(orPrefixMatch(['amaz', 'grace'])).toBe('"amaz"* OR "grace"*');
});

test('andGroupsMatch ANDs groups; the first alternative of each group is a prefix, the rest exact', () => {
  expect(andGroupsMatch([['zacch'], ['rich', 'riches']])).toBe('("zacch"*) AND ("rich"* OR "riches")');
});

test('candidate limit is shared', () => {
  expect(FTS_CANDIDATE_LIMIT).toBe(1000);
});

test('anyTwoOfMatch ORs every pair of groups', () => {
  expect(anyTwoOfMatch([['loved'], ['earth'], ['god']])).toBe(
    '(("loved"*) AND ("earth"*)) OR (("loved"*) AND ("god"*)) OR (("earth"*) AND ("god"*))'
  );
});

describe('piecesMatch', () => {
  it('makes a phrase of each neighbouring pair and run of three, skipping pairs of common words', () => {
    expect(piecesMatch(['the', 'seed', 'of', 'the', 'serpent'])).toBe(
      '"the seed" OR "seed of" OR "the serpent" OR "the seed of" OR "seed of the" OR "of the serpent"'
    )
  })
  it('has nothing to offer a single word', () => {
    expect(piecesMatch(['seed'])).toBeNull()
  })
})
