import { describe, expect, it } from 'vitest';
import { clampPart, partBetween, partText, samePart, splitSentences } from './sentences';

const P = 'Now, the Rapture is made up of three things. A shout, a voice, and a trump! Do you believe it? I do.';

describe('splitSentences', () => {
  it('splits on sentence-ending punctuation and keeps every word', () => {
    const s = splitSentences(P);
    expect(s).toEqual([
      'Now, the Rapture is made up of three things.',
      'A shout, a voice, and a trump!',
      'Do you believe it?',
      'I do.'
    ]);
    expect(s.join(' ')).toBe(P);
  });
  it('does not split after a title, an initial, or inside a reference', () => {
    expect(splitSentences('Turn to St. John 3:16 with Bro. Neville. Amen.')).toEqual([
      'Turn to St. John 3:16 with Bro. Neville.',
      'Amen.'
    ]);
    expect(splitSentences('William M. Branham spoke.')).toEqual(['William M. Branham spoke.']);
  });
  it('keeps a closing quote or bracket with its sentence', () => {
    expect(splitSentences('He said, "Come." [Blank spot on tape.] Then he left.')).toEqual([
      'He said, "Come."',
      '[Blank spot on tape.]',
      'Then he left.'
    ]);
  });
  it('splits after "No." and the pronoun I, and at an ellipsis before a new sentence', () => {
    expect(splitSentences('He said, No. I will not go.')).toEqual(['He said, No.', 'I will not go.']);
    expect(splitSentences('So did I. And then he left.')).toEqual(['So did I.', 'And then he left.']);
    expect(splitSentences('Wait… Then he came.')).toEqual(['Wait…', 'Then he came.']);
  });
  it('does not split where the next word cannot start a sentence', () => {
    for (const whole of [
      'It was 3 p.m. on Sunday.',
      'And I... well, I went.',
      '"Are you sure?" he said.',
      'They said, [Congregation says, "Amen."—Ed.] like that.',
      'Then 1 Cor. 13 and Heb. 11:1 too.'
    ]) {
      expect(splitSentences(whole)).toEqual([whole]);
    }
  });
  it('keeps a list number with its sentence', () => {
    expect(splitSentences('1. Repent. 2. Believe.')).toEqual(['1. Repent.', '2. Believe.']);
  });
  it('returns one piece for text with no sentence break, none for blank text', () => {
    expect(splitSentences('Let us pray')).toEqual(['Let us pray']);
    expect(splitSentences('   ')).toEqual([]);
  });
});

describe('quote parts', () => {
  it('shows only the chosen sentences, as written', () => {
    expect(partText(P, { from: 1, to: 2 })).toBe('A shout, a voice, and a trump! Do you believe it?');
    expect(partText(P, { from: 0, to: 0 })).toBe('Now, the Rapture is made up of three things.');
    expect(partText(P, { from: 3, to: 3 })).toBe('I do.');
  });
  it('falls back to the whole paragraph when the part is missing or covers everything', () => {
    expect(partText(P, null)).toBe(P);
    expect(partText(P, { from: 0, to: 3 })).toBe(P);
    expect(partText(P, { from: 0, to: 99 })).toBe(P);
  });
  it('clamps a stale part to the sentences that exist', () => {
    expect(clampPart({ from: 2, to: 9 }, 4)).toEqual({ from: 2, to: 3 });
    expect(clampPart({ from: 9, to: 9 }, 4)).toEqual({ from: 3, to: 3 });
    expect(clampPart({ from: 0, to: 0 }, 1)).toBeNull();
  });
  it('builds a shift-click range in reading order and compares parts', () => {
    expect(partBetween(3, 1)).toEqual({ from: 1, to: 3 });
    expect(samePart(null, undefined)).toBe(true);
    expect(samePart({ from: 1, to: 2 }, { from: 1, to: 2 })).toBe(true);
    expect(samePart({ from: 1, to: 2 }, null)).toBe(false);
  });
});
