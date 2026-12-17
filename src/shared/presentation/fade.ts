import type { OutputVariant, Slide } from '../types';

/** The fade between slides on the audience screen (Settings → Displays). Stored under the
 *  `slideFade` setting as a number of milliseconds; 0 is a hard cut. */
export const FADE_SETTING = 'slideFade';

export const FADE_CHOICES = [
  { ms: 0, label: 'Off' },
  { ms: 200, label: 'Quick' },
  { ms: 500, label: 'Medium' },
  { ms: 1000, label: 'Slow' }
] as const;

/** On unless turned off: Medium, half a second. */
export const DEFAULT_FADE_MS = 500;
const MAX_FADE_MS = 3000;

/** A stored value is whatever an older or newer Helm wrote: anything that is not a sane
 *  number of milliseconds falls back to the default rather than reaching the projector. */
export function normalizeFadeMs(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return DEFAULT_FADE_MS;
  return Math.min(Math.round(v), MAX_FADE_MS);
}

/** The stage screen is read by the people leading: it follows at once, never through a
 *  half-faded slide. The livestream draws its lower thirds over a see-through background,
 *  so a slide fading in there would show the last one through it: it cuts too. What the
 *  room sees fades. */
export function variantFades(variant: OutputVariant): boolean {
  return variant !== 'stage' && variant !== 'leader' && variant !== 'livestream';
}

/** Whether two slides are the same thing on screen, so the second updates the first in
 *  place instead of fading over it. A reading that scrolls to its next paragraph is the
 *  same reading; so is a re-sent copy of the slide already up (a display's settings
 *  changing re-sends it). */
export function sameSlide(a: Slide, b: Slide): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'reading')
    return a.title === b.title && a.source === b.source && (a.paras?.length ?? 0) === (b.paras?.length ?? 0);
  return JSON.stringify(a) === JSON.stringify(b);
}
