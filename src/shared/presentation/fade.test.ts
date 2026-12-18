import { describe, expect, it } from 'vitest';
import { DEFAULT_FADE_MS, FADE_CHOICES, normalizeFadeMs, sameSlide, variantFades } from './fade';
import type { Slide } from '../types';

describe('normalizeFadeMs', () => {
  it('keeps every choice the setting offers', () => {
    for (const c of FADE_CHOICES) expect(normalizeFadeMs(c.ms)).toBe(c.ms);
  });
  it('falls back to the default for anything that is not a duration', () => {
    for (const bad of [undefined, null, 'slow', NaN, -1, true]) expect(normalizeFadeMs(bad)).toBe(DEFAULT_FADE_MS);
  });
  it('caps a runaway value', () => {
    expect(normalizeFadeMs(60_000)).toBe(3000);
  });
  it('the default is one of the choices', () => {
    expect(FADE_CHOICES.some((c) => c.ms === DEFAULT_FADE_MS)).toBe(true);
  });
});

describe('variantFades', () => {
  it('fades what the room sees, never the stage or the see-through livestream', () => {
    expect(variantFades('audience')).toBe(true);
    expect(variantFades('livestream')).toBe(false);
    expect(variantFades('stage')).toBe(false);
    expect(variantFades('leader')).toBe(false);
  });
});

describe('sameSlide', () => {
  const lyrics: Slide = { kind: 'lyrics', lines: ['Amazing grace'] };
  it('treats a re-sent copy as the same slide', () => {
    expect(sameSlide(lyrics, { kind: 'lyrics', lines: ['Amazing grace'] })).toBe(true);
  });
  it('tells two slides of one kind apart', () => {
    expect(sameSlide(lyrics, { kind: 'lyrics', lines: ['How sweet the sound'] })).toBe(false);
  });
  it('tells kinds apart', () => {
    expect(sameSlide({ kind: 'black' }, { kind: 'blank' })).toBe(false);
  });
  it('a reading that moves to its next paragraph is the same reading', () => {
    const paras = [{ label: '1', text: 'a' }, { label: '2', text: 'b' }];
    const a: Slide = { kind: 'reading', title: 'The Rapture', source: '65-1204', paras, activeOrd: 0 };
    expect(sameSlide(a, { ...a, activeOrd: 1 })).toBe(true);
    expect(sameSlide(a, { ...a, title: 'Faith' })).toBe(false);
  });
});
