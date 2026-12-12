import { describe, expect, it } from 'vitest';
import { CANVAS_PRESETS, STANDARD_STYLE, createdBlocked, createdToSlide, styleFromItem } from './created';
import { mediaSrc, slidesOf } from './slides';
import type { CreatedSlide, MediaItem } from '../types';

const base: CreatedSlide = { layout: 'title', title: 'Grace', subtitle: '', points: [], style: STANDARD_STYLE };

describe('createdToSlide', () => {
  it('draws a standard title slide on the Helm preset', () => {
    const s = createdToSlide({ ...base, subtitle: ' Ephesians 2 ' }, mediaSrc);
    expect(s).toMatchObject({ kind: 'title', title: 'Grace', subtitle: 'Ephesians 2', bg: CANVAS_PRESETS[0].bg, font: 'sans', align: 'center' });
    expect(s.points).toBeUndefined();
    expect(s.bgSrc).toBeUndefined();
  });

  it('a list keeps cleaned points and drops the subtitle', () => {
    const s = createdToSlide({ ...base, layout: 'list', subtitle: 'x', points: ['- One', '', '2. Two'] }, mediaSrc);
    expect(s.points).toEqual(['One', 'Two']);
    expect(s.subtitle).toBeUndefined();
  });

  it('a picture background becomes an image layer with the scrim flag', () => {
    const s = createdToSlide(
      { ...base, style: { ...STANDARD_STYLE, background: { kind: 'image', path: 'decks/a/1.png', dim: false } } },
      mediaSrc
    );
    expect(s.bgSrc).toBe('helm-media://decks/a/1.png');
    expect(s.bgDim).toBe(false);
  });
});

describe('styleFromItem', () => {
  const deck: MediaItem = { id: 'd', type: 'deck', title: 'D', filePath: null, slides: ['decks/d/1.png', 'decks/d/2.png'], createdAt: 0 };

  it('takes the chosen deck page as a darkened background', () => {
    expect(styleFromItem(deck, 1).background).toEqual({ kind: 'image', path: 'decks/d/2.png', dim: true });
    expect(styleFromItem(deck, 9).background).toEqual({ kind: 'image', path: 'decks/d/2.png', dim: true });
  });

  it('takes a made presentation\'s last slide style whole', () => {
    const last = { ...STANDARD_STYLE, accent: '#a88bc4', font: 'serif' as const };
    const made: MediaItem = {
      id: 'm', type: 'created', title: 'M', filePath: null, slides: [], createdAt: 0,
      created: [base, { ...base, style: last }]
    };
    expect(styleFromItem(made)).toEqual(last);
  });
});

describe('createdBlocked', () => {
  it('needs a title, and a list needs an item', () => {
    expect(createdBlocked(base)).toBeNull();
    expect(createdBlocked({ ...base, title: '  ' })).toBe('Type a title first');
    expect(createdBlocked({ ...base, layout: 'list', points: ['-', ''] })).toBe('Type at least one item');
  });
});

describe('slidesOf a made presentation', () => {
  it('gives one title slide per made slide', () => {
    const made: MediaItem = { id: 'm', type: 'created', title: 'M', filePath: null, slides: [], createdAt: 0, created: [base, { ...base, title: 'Two' }] };
    expect(slidesOf(made).map((s) => s.title)).toEqual(['Grace', 'Two']);
  });
});
