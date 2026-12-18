import { describe, expect, it } from 'vitest';
import { buildQuoteSlide, buildReadingSlide, keyForMessageQuote, keyForReading } from './slides';

const MSG = {
  id: 'rapture', tapeNo: '65-1204', title: 'The Rapture', date: 'December 4, 1965',
  durationS: 9430, audioPath: null, source: 'vgr',
  paragraphs: [
    { ord: 0, label: 'E-1', text: 'Let us pray.' },
    { ord: 1, label: '76', text: 'Now, the Rapture is made up of three things.' },
  ],
};

describe('message slides', () => {
  it('builds a quote slide with byte-exact reference', () => {
    const s = buildQuoteSlide(MSG, 1);
    expect(s.kind).toBe('quote');
    expect(s.text).toBe('Now, the Rapture is made up of three things.');
    expect(s.source).toBe('The Rapture · Tape 65-1204 · ¶76');
    expect(s.accent).toBe('#a88bc4');
  });
  it('narrows a quote slide to a part, under the same key and reference', () => {
    const msg = { ...MSG, paragraphs: [{ ord: 0, label: '76', text: 'One thing. Two things. Three things.' }] };
    const s = buildQuoteSlide(msg, 0, { from: 1, to: 1 });
    expect(s.text).toBe('Two things.');
    expect(s.source).toBe('The Rapture · Tape 65-1204 · ¶76');
    expect(buildQuoteSlide(msg, 0, null).text).toBe('One thing. Two things. Three things.');
  });
  it('marks a screen of a long paragraph "n of N" in the source line, and only a screen', () => {
    expect(buildQuoteSlide(MSG, 1, null, { n: 2, of: 3 }).source).toBe('The Rapture · Tape 65-1204 · ¶76 · 2 of 3');
    expect(buildQuoteSlide(MSG, 1, null, { n: 1, of: 1 }).source).toBe('The Rapture · Tape 65-1204 · ¶76');
    expect(buildQuoteSlide(MSG, 1, null, null).source).toBe('The Rapture · Tape 65-1204 · ¶76');
  });
  it('builds a reading slide carrying all paragraphs + activeOrd', () => {
    const s = buildReadingSlide(MSG, 1);
    expect(s.kind).toBe('reading');
    expect(s.activeOrd).toBe(1);
    expect(s.paras).toHaveLength(2);
    expect(s.paras?.[0]).toEqual({ label: 'E-1', text: 'Let us pray.' });
  });
  it('keys: same tape = same flow key prefix; reading key is per-tape', () => {
    expect(keyForMessageQuote('rapture', 1)).toBe('msg:rapture:1');
    expect(keyForReading('rapture')).toBe('read:rapture');
  });
});
