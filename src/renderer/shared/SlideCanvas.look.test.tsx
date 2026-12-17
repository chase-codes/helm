// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import type { ReactElement } from 'react';
import { SlideCanvas } from './SlideCanvas';
import { ScreenLookCtx } from './ScreenLookCtx';
import { DEFAULT_SCREEN_LOOK, LOOK_PICTURE, type ScreenLook } from '../../shared/screenLook';
import type { Slide } from '../../shared/types';

afterEach(cleanup);

const LYRICS: Slide = { kind: 'lyrics', lines: ['Amazing grace!'] };
const SCRIPTURE: Slide = { kind: 'scripture', ref: 'John 3:16', columns: [{ version: 'KJV', text: 'For God so loved' }] };

const withLook = (patch: Partial<ScreenLook>, el: ReactElement): ReturnType<typeof render> =>
  render(<ScreenLookCtx.Provider value={{ ...DEFAULT_SCREEN_LOOK, ...patch }}>{el}</ScreenLookCtx.Provider>);
const root = (c: HTMLElement): HTMLElement => c.firstElementChild as HTMLElement;

describe('the screen look on SlideCanvas', () => {
  test("Helm's look changes nothing: same background, faces and colours as no provider", () => {
    const bare = render(<SlideCanvas slide={SCRIPTURE} />);
    const bareRoot = root(bare.container).getAttribute('style');
    const bareVerse = screen.getByText('For God so loved').getAttribute('style');
    cleanup();
    // An imported picture that is not in use is still Helm's look.
    const looked = withLook({ picture: 'look/a.png' }, <SlideCanvas slide={SCRIPTURE} />);
    expect(root(looked.container).getAttribute('style')).toBe(bareRoot);
    expect(screen.getByText('For God so loved').getAttribute('style')).toBe(bareVerse);
    expect(screen.queryByTestId('look-picture')).toBeNull();
  });

  test('a background colour replaces the gradient on songs and scripture', () => {
    const { container } = withLook({ background: 'black' }, <SlideCanvas slide={LYRICS} />);
    expect(root(container).style.background).toMatch(/^(#000|rgb\(0, 0, 0\))$/);
  });

  test('the fonts go to their own kinds of slide', () => {
    const song = withLook({ songFont: 'montserrat', scriptureFont: 'lora' }, <SlideCanvas slide={LYRICS} />);
    expect(root(song.container).style.fontFamily).toContain('Montserrat');
    cleanup();
    withLook({ songFont: 'montserrat', scriptureFont: 'lora' }, <SlideCanvas slide={SCRIPTURE} />);
    expect(screen.getByText('For God so loved').style.fontFamily).toContain('Lora');
    // The reference stays in the mono face: it is chrome, not the reading.
    expect(screen.getByText('John 3:16').style.fontFamily).toContain('JetBrains Mono');
  });

  test('text and accent colours apply; the fitted sizes are untouched', () => {
    withLook({ text: 'yellow', accent: 'sky' }, <SlideCanvas slide={SCRIPTURE} />);
    const verse = screen.getByText('For God so loved');
    expect(verse.style.color).toMatch(/#ffe680|rgb\(255, 230, 128\)/);
    expect(screen.getByText('John 3:16').style.color).toMatch(/#7cc4ff|rgb\(124, 196, 255\)/);
    expect(verse.style.fontSize).toBe('max(10px, var(--helm-fit-size, 4.7cqmin))');
  });

  test('a picture sits under the words on a black slide, darkened unless told otherwise', () => {
    const dimmed = withLook({ background: LOOK_PICTURE, picture: 'look/a.png' }, <SlideCanvas slide={LYRICS} />);
    const img = screen.getByTestId('look-picture') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('helm-media://look/a.png');
    // Opaque under the picture, so the fade between slides still dissolves cleanly.
    expect(root(dimmed.container).style.background).toMatch(/^(#000|rgb\(0, 0, 0\))$/);
    expect(img.nextElementSibling?.getAttribute('style')).toContain('rgba(0, 0, 0, 0.55)');
    cleanup();
    withLook({ background: LOOK_PICTURE, picture: 'look/a.png', pictureDim: false }, <SlideCanvas slide={LYRICS} />);
    expect(screen.getByTestId('look-picture').nextElementSibling?.getAttribute('style') ?? '').not.toContain('0.55');
  });

  test('a slide made in Helm keeps its own look', () => {
    const made: Slide = { kind: 'title', title: 'Welcome', bg: '#123456', font: 'serif', accent: '#e0a341' };
    const { container } = withLook(
      { background: LOOK_PICTURE, picture: 'look/a.png', songFont: 'montserrat', text: 'yellow' },
      <SlideCanvas slide={made} />
    );
    expect(screen.queryByTestId('look-picture')).toBeNull();
    expect(root(container).style.background).toMatch(/#123456|rgb\(18, 52, 86\)/);
    expect(root(container).style.fontFamily).toContain('Hanken Grotesk');
  });

  test('pictures, the logo screen, black and the livestream bar are left alone', () => {
    const look = { background: LOOK_PICTURE, picture: 'look/a.png' };
    for (const slide of [{ kind: 'image', src: 'helm-media://images/x.png' }, { kind: 'logo' }, { kind: 'black' }] as Slide[]) {
      withLook(look, <SlideCanvas slide={slide} />);
      expect(screen.queryByTestId('look-picture')).toBeNull();
      cleanup();
    }
    withLook(look, <SlideCanvas slide={LYRICS} variant="livestream" />);
    expect(screen.queryByTestId('look-picture')).toBeNull();
  });
});
