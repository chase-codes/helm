import { describe, expect, it } from 'vitest';
import { paragraphScreens, quoteScreens, screenHolding, screenIndexOf } from './screens';

const words = (n: number, w = 'word'): string => `${Array.from({ length: n }, () => w).join(' ')}.`;

describe('quote screens', () => {
  it('keeps 77 words together and splits 78 at a sentence boundary by default', () => {
    expect(quoteScreens([words(39), words(38)])).toEqual([{ from: 0, to: 1 }]);
    expect(quoteScreens([words(39), words(39)])).toEqual([{ from: 0, to: 0 }, { from: 1, to: 1 }]);
  });

  it('keeps a paragraph that fits as one screen', () => {
    expect(quoteScreens([words(20), words(30)])).toEqual([{ from: 0, to: 1 }]);
    expect(quoteScreens([words(80)])).toEqual([{ from: 0, to: 0 }]);
    expect(quoteScreens([])).toEqual([{ from: 0, to: 0 }]);
  });

  it('splits on whole sentences into as few screens as the limit allows', () => {
    const s = [words(30), words(30), words(30)];
    expect(quoteScreens(s, 55)).toEqual([{ from: 0, to: 0 }, { from: 1, to: 1 }, { from: 2, to: 2 }]);
    expect(quoteScreens(s, 60)).toEqual([{ from: 0, to: 1 }, { from: 2, to: 2 }]);
  });

  it('evens the screens out instead of leaving a lonely last line', () => {
    // The Rapture, ¶20. Greedy filling gives 70 / 32, balanced gives 45 / 57.
    const s = [23, 22, 16, 9, 32].map((n) => words(n));
    expect(quoteScreens(s)).toEqual([{ from: 0, to: 1 }, { from: 2, to: 4 }]);
  });

  it('never cuts a sentence longer than the limit', () => {
    const s = [words(10), words(70), words(10)];
    expect(quoteScreens(s, 55)).toEqual([{ from: 0, to: 0 }, { from: 1, to: 1 }, { from: 2, to: 2 }]);
  });

  it('covers every sentence exactly once, in order', () => {
    const s = Array.from({ length: 40 }, (_, i) => words(3 + ((i * 7) % 19)));
    const screens = quoteScreens(s);
    expect(screens[0].from).toBe(0);
    expect(screens[screens.length - 1].to).toBe(39);
    for (let i = 1; i < screens.length; i++) expect(screens[i].from).toBe(screens[i - 1].to + 1);
  });

  it('splits paragraph text on its sentences', () => {
    const text = `${'One two three four five six seven eight nine ten. '.repeat(8)}`.trim();
    expect(paragraphScreens(text)).toHaveLength(2);
    expect(paragraphScreens('Let us pray.')).toEqual([{ from: 0, to: 0 }]);
  });

  it('finds which screen a part is', () => {
    const screens = [{ from: 0, to: 2 }, { from: 3, to: 5 }];
    expect(screenIndexOf(screens, { from: 3, to: 5 })).toBe(1);
    expect(screenIndexOf(screens, { from: 3, to: 4 })).toBe(-1);
    expect(screenIndexOf(screens, null)).toBe(-1);
  });

  it('lands a search on the screen holding the typed words', () => {
    const filler = 'And we go on here with the service tonight friends. '.repeat(8);
    const text = `${filler}The seed shall not be heir with the shuck.`;
    expect(paragraphScreens(text).length).toBeGreaterThan(1);
    expect(screenHolding(text, ['seed', 'heir', 'shuck'])).toBe(paragraphScreens(text).length - 1);
    expect(screenHolding(text, [])).toBe(0);
    expect(screenHolding(text, ['nowhere'])).toBe(0);
    expect(screenHolding('Short one.', ['short'])).toBe(0);
  });
});
