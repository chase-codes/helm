// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SlidesView } from './SlidesView';
import type { OutputPayload, OutputVariant, Slide } from '../../shared/types';

afterEach(cleanup);

const lyrics = (line: string): Slide => ({ kind: 'lyrics', label: `Song · Verse ${line}`, lines: [line] });
const payload = (slide: Slide, variant: OutputVariant = 'audience'): OutputPayload => ({
  slide, variant, view: 'slides'
});

describe('SlidesView', () => {
  it.each(['audience', 'stage'] as const)('immediately replaces each slide on %s', (variant) => {
    const r = render(<SlidesView payload={payload(lyrics('One'), variant)} />);
    r.rerender(<SlidesView payload={payload(lyrics('Two'), variant)} />);
    expect(r.queryByText('One')).toBeNull();
    expect(r.getByText('Two')).toBeTruthy();

    r.rerender(<SlidesView payload={payload(lyrics('Three'), variant)} />);
    expect(r.queryByText('Two')).toBeNull();
    expect(r.getByText('Three')).toBeTruthy();
  });

  it('immediately replaces the livestream lower third', () => {
    const r = render(<SlidesView payload={payload(lyrics('One'), 'livestream')} />);
    expect(r.getByText('Song · Verse One')).toBeTruthy();
    r.rerender(<SlidesView payload={payload(lyrics('Two'), 'livestream')} />);
    expect(r.queryByText('Song · Verse One')).toBeNull();
    expect(r.getByText('Song · Verse Two')).toBeTruthy();
  });

  it('clears the audience screen immediately on Take down', () => {
    const r = render(<SlidesView payload={payload(lyrics('Amazing grace'))} />);
    r.rerender(<SlidesView payload={payload({ kind: 'black' })} />);
    expect(r.container.textContent).toBe('');
  });

  it('keeps one player when changing clips and removes it when switching to lyrics', () => {
    (window as unknown as { helm: unknown }).helm = {
      video: {
        get: vi.fn().mockResolvedValue({ src: null }),
        onState: vi.fn(() => () => {})
      }
    };
    const clip = (name: string): Slide => ({ kind: 'video', src: `helm-media://videos/${name}.mp4` });
    const r = render(<SlidesView payload={payload(clip('a'))} />);
    const player = r.container.querySelector('video');
    r.rerender(<SlidesView payload={payload(clip('a'))} />);
    expect(r.container.querySelector('video')).toBe(player);

    r.rerender(<SlidesView payload={payload(clip('b'))} />);
    expect(r.container.querySelectorAll('video')).toHaveLength(1);
    expect(r.container.querySelector('video')?.getAttribute('src')).toBe('helm-media://videos/b.mp4');

    r.rerender(<SlidesView payload={payload(lyrics('Amazing grace'))} />);
    expect(r.container.querySelector('video')).toBeNull();
    expect(r.getByText('Amazing grace')).toBeTruthy();
  });
});
