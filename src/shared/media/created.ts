import type { CreatedSlide, CreatedSlideStyle, MediaItem, Slide } from '../types';
import { CANVAS_AMBER, CANVAS_GOLD, MESSAGE_ACCENT } from '../slideAccents';
import { cleanListPoints } from '../preservice/listPoints';

/** Slides made in Helm (Slides → + Add a slide). Their colours are canvas colours, what the
 * room sees, so like slideAccents.ts they are fixed values, not operator theme tokens. */

export interface CanvasPreset {
  id: string;
  label: string;
  bg: string;
}

/** "Helm" is the look every title slide already gets from SlideCanvas when it carries no
 * background, so a standard slide sits beside pre-service and sermon slides as one set. */
export const CANVAS_PRESETS: readonly CanvasPreset[] = [
  { id: 'helm', label: 'Helm', bg: 'radial-gradient(140% 130% at 0% 0%, #20283a 0%, #08090d 70%)' },
  { id: 'dusk', label: 'Dusk', bg: 'radial-gradient(135% 135% at 50% 0%, #1c1925 0%, #08070b 72%)' },
  { id: 'ember', label: 'Ember', bg: 'radial-gradient(140% 130% at 100% 0%, #3a2416 0%, #0b0807 70%)' },
  { id: 'grove', label: 'Grove', bg: 'radial-gradient(140% 130% at 0% 100%, #173028 0%, #070b0a 70%)' },
  { id: 'black', label: 'Black', bg: '#000' }
];

export const CANVAS_ACCENTS: readonly { id: string; label: string; color: string }[] = [
  { id: 'amber', label: 'Amber', color: CANVAS_AMBER },
  { id: 'gold', label: 'Gold', color: CANVAS_GOLD },
  { id: 'violet', label: 'Violet', color: MESSAGE_ACCENT },
  { id: 'white', label: 'White', color: '#ffffff' }
];

export const STANDARD_STYLE: CreatedSlideStyle = {
  background: { kind: 'preset', id: 'helm' },
  accent: CANVAS_AMBER,
  font: 'sans',
  align: 'center'
};

export function presetBg(id: string): string {
  return (CANVAS_PRESETS.find((p) => p.id === id) ?? CANVAS_PRESETS[0]).bg;
}

/** The render payload for a made slide. A list keeps its points; a title slide its
 * subtitle. Empty fields are left off so SlideCanvas draws exactly what was typed. */
export function createdToSlide(c: CreatedSlide, mediaSrc: (rel: string) => string): Slide {
  const st = c.style;
  const slide: Slide = {
    kind: 'title',
    title: c.title,
    accent: st.accent,
    font: st.font,
    align: st.align
  };
  if (c.layout === 'list') {
    const points = cleanListPoints(c.points);
    if (points.length) slide.points = points;
  } else if (c.subtitle.trim()) {
    slide.subtitle = c.subtitle.trim();
  }
  if (st.background.kind === 'image') {
    slide.bg = '#000';
    slide.bgSrc = mediaSrc(st.background.path);
    slide.bgDim = st.background.dim;
  } else {
    slide.bg = presetBg(st.background.id);
  }
  return slide;
}

/** Library items whose look a new slide can take on. */
export function canMatch(item: MediaItem): boolean {
  if (item.type === 'deck') return item.slides.length > 0;
  if (item.type === 'image') return !!item.filePath;
  if (item.type === 'created') return (item.created ?? []).length > 0;
  return false;
}

/** The style a new slide takes from a presentation. A made presentation hands over its
 * last slide's whole style; a deck or picture gives one of its pages as the background
 * (dimmed by default, since a designed slide usually already has text on it), with
 * Helm's standard type on top. */
export function styleFromItem(item: MediaItem, page = 0): CreatedSlideStyle {
  if (item.type === 'created') {
    const list = item.created ?? [];
    return list.length ? list[list.length - 1].style : STANDARD_STYLE;
  }
  const path =
    item.type === 'deck'
      ? item.slides[Math.max(0, Math.min(page, item.slides.length - 1))]
      : item.filePath;
  if (!path) return STANDARD_STYLE;
  return { ...STANDARD_STYLE, background: { kind: 'image', path, dim: true } };
}

/** What blocks Add, as the button's tooltip; null when there is something to add. */
export function createdBlocked(c: CreatedSlide): string | null {
  if (!c.title.trim()) return 'Type a title first';
  if (c.layout === 'list' && cleanListPoints(c.points).length === 0) return 'Type at least one item';
  return null;
}
