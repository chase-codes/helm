// @vitest-environment jsdom
import { render, cleanup, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SlidesView } from './SlidesView';
import type { OutputPayload, Slide } from '../../shared/types';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const lyrics = (line: string): Slide => ({ kind: 'lyrics', label: 'Song · Verse 1', lines: [line] });
const payload = (slide: Slide, over: Partial<OutputPayload> = {}): OutputPayload => ({
  slide, variant: 'audience', view: 'slides', fadeMs: 500, ...over
});
const layers = (c: HTMLElement): HTMLElement[] => Array.from(c.querySelectorAll<HTMLElement>('[data-slide-layer]'));

describe('SlidesView fade between slides', () => {
  it('fades the new slide in over the old one, then drops the old one', () => {
    const r = render(<SlidesView payload={payload(lyrics('Amazing grace'))} />);
    expect(layers(r.container)).toHaveLength(1);

    r.rerender(<SlidesView payload={payload(lyrics('How sweet the sound'))} />);
    const [under, top] = layers(r.container);
    expect(under.textContent).toContain('Amazing grace');
    expect(top.textContent).toContain('How sweet the sound');
    expect(top.style.animation).toContain('500ms');
    expect(under.style.animation).toBe('');

    act(() => { vi.advanceTimersByTime(600); });
    expect(layers(r.container)).toHaveLength(1);
    expect(r.queryByText('Amazing grace')).toBeNull();
    expect(r.getByText('How sweet the sound')).toBeTruthy();
    expect(layers(r.container)[0].style.animation).toBe('');
  });

  it('Take down fades to black the same way', () => {
    const r = render(<SlidesView payload={payload(lyrics('Amazing grace'))} />);
    r.rerender(<SlidesView payload={payload({ kind: 'black' })} />);
    expect(layers(r.container)).toHaveLength(2);
    expect(r.getByText('Amazing grace')).toBeTruthy(); // still under the fade
    act(() => { vi.advanceTimersByTime(600); });
    expect(r.queryByText('Amazing grace')).toBeNull();
  });

  it('cuts when the fade is off: one layer, never remounted', () => {
    const r = render(<SlidesView payload={payload(lyrics('Amazing grace'), { fadeMs: 0 })} />);
    const before = layers(r.container)[0];
    r.rerender(<SlidesView payload={payload(lyrics('How sweet the sound'), { fadeMs: 0 })} />);
    expect(layers(r.container)).toHaveLength(1);
    expect(layers(r.container)[0]).toBe(before);
    expect(r.queryByText('Amazing grace')).toBeNull();
    expect(r.getByText('How sweet the sound')).toBeTruthy();
  });

  it('cuts with no fade in the payload at all (an older main process)', () => {
    const r = render(<SlidesView payload={{ slide: lyrics('Amazing grace'), variant: 'audience', view: 'slides' }} />);
    r.rerender(<SlidesView payload={{ slide: lyrics('How sweet the sound'), variant: 'audience', view: 'slides' }} />);
    expect(layers(r.container)).toHaveLength(1);
  });

  it('the stage screen always cuts', () => {
    const r = render(<SlidesView payload={payload(lyrics('Amazing grace'), { variant: 'stage' })} />);
    r.rerender(<SlidesView payload={payload(lyrics('How sweet the sound'), { variant: 'stage' })} />);
    expect(layers(r.container)).toHaveLength(1);
    expect(r.getByText('How sweet the sound')).toBeTruthy();
  });

  it('the livestream always cuts: its see-through lower thirds would show the last slide', () => {
    const r = render(<SlidesView payload={payload(lyrics('Amazing grace'), { variant: 'livestream' })} />);
    r.rerender(<SlidesView payload={payload(lyrics('How sweet the sound'), { variant: 'livestream' })} />);
    expect(layers(r.container)).toHaveLength(1);
    expect(r.queryByText('Amazing grace')).toBeNull();
  });

  it('a clip being faded over goes silent, so two clips never sound at once', async () => {
    (window as unknown as { helm: unknown }).helm = {
      video: {
        get: vi.fn(() => Promise.resolve({ src: 'helm-media://videos/b.mp4', playing: false, positionMs: 0, volume: 1, muted: false })),
        onState: vi.fn(() => () => {})
      }
    };
    const clip = (name: string): Slide => ({ kind: 'video', src: `helm-media://videos/${name}.mp4` });
    const r = render(<SlidesView payload={payload(clip('a'))} />);
    const a = r.container.querySelector('video') as HTMLVideoElement;
    a.muted = false; // playing out loud, as a live clip does
    r.rerender(<SlidesView payload={payload(clip('b'))} />);
    await act(async () => {});
    const [under, top] = layers(r.container).map((l) => l.querySelector('video') as HTMLVideoElement);
    expect(under).toBe(a);
    expect(under.muted).toBe(true);
    expect(top.getAttribute('src')).toBe('helm-media://videos/b.mp4');
  });

  it('the same slide sent again updates in place, with no fade', () => {
    const r = render(<SlidesView payload={payload(lyrics('Amazing grace'))} />);
    const before = layers(r.container)[0];
    r.rerender(<SlidesView payload={payload(lyrics('Amazing grace'), { leaderSplit: 400 })} />);
    expect(layers(r.container)).toHaveLength(1);
    expect(layers(r.container)[0]).toBe(before);
  });

  it('a slide that arrives mid-fade stacks on top, and the stack clears when it lands', () => {
    const r = render(<SlidesView payload={payload(lyrics('One'))} />);
    r.rerender(<SlidesView payload={payload(lyrics('Two'))} />);
    act(() => { vi.advanceTimersByTime(200); });
    r.rerender(<SlidesView payload={payload(lyrics('Three'))} />);
    expect(layers(r.container)).toHaveLength(3);
    // Two's own timer is gone: its fade ending must not drop the stack from under Three.
    act(() => { vi.advanceTimersByTime(400); });
    expect(layers(r.container)).toHaveLength(3);
    act(() => { vi.advanceTimersByTime(200); });
    expect(layers(r.container)).toHaveLength(1);
    expect(r.getByText('Three')).toBeTruthy();
  });

  it('never stacks more than four layers, and the floor is solid', () => {
    const r = render(<SlidesView payload={payload(lyrics('s0'))} />);
    for (let i = 1; i <= 8; i++) r.rerender(<SlidesView payload={payload(lyrics(`s${i}`))} />);
    const ls = layers(r.container);
    expect(ls).toHaveLength(4);
    expect(ls[0].style.animation).toBe('');
    expect(ls[3].textContent).toContain('s8');
  });
});
