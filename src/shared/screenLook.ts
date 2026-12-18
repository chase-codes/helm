import { presetBg } from './media/created';

/**
 * The screen look (Settings → Screen look): the background, fonts and colours songs,
 * scripture, quotes and announcements project with. One look for the whole service, kept
 * under the `screenLook` settings key and pushed to every window when it changes.
 *
 * Like slideAccents.ts these are canvas values, what the room sees, so they are fixed
 * colours and not operator theme tokens: the screen never shifts because the operator
 * switched theme. Every background here is dark and every text colour light, so no
 * combination can make the words unreadable.
 *
 * A slide that carries its own background (one made in Helm, Slides → + Add a slide) keeps
 * its own look; so do pictures, videos, decks and the follow-along reading view.
 */

export interface LookBackground {
  id: string;
  label: string;
  /** CSS background, or null for Helm's own: a slightly different gradient per kind of
   *  slide, exactly as before this setting existed. */
  bg: string | null;
  /** What the settings swatch paints. */
  swatch: string;
}

export const LOOK_BACKGROUNDS: readonly LookBackground[] = [
  { id: 'helm', label: 'Helm', bg: null, swatch: 'radial-gradient(135% 125% at 50% -10%, #181d28 0%, #08090c 74%)' },
  { id: 'ocean', label: 'Ocean', bg: 'radial-gradient(140% 130% at 50% 0%, #12304f 0%, #050a12 72%)', swatch: '' },
  { id: 'dusk', label: 'Dusk', bg: presetBg('dusk'), swatch: '' },
  { id: 'ember', label: 'Ember', bg: presetBg('ember'), swatch: '' },
  { id: 'grove', label: 'Grove', bg: presetBg('grove'), swatch: '' },
  { id: 'wine', label: 'Wine', bg: 'radial-gradient(140% 130% at 50% 0%, #3b1422 0%, #0b0507 72%)', swatch: '' },
  { id: 'black', label: 'Black', bg: '#000', swatch: '' }
].map((b) => ({ ...b, swatch: b.swatch || (b.bg as string) }));

/** `background` value meaning "the imported picture". */
export const LOOK_PICTURE = 'picture';

export interface LookFont {
  id: string;
  label: string;
  stack: string;
}

/** All four are bundled (renderer/shared/fonts.ts), so the choice holds with no internet. */
export const LOOK_FONTS: readonly LookFont[] = [
  { id: 'hanken', label: 'Hanken Grotesk', stack: "'Hanken Grotesk', system-ui, sans-serif" },
  { id: 'montserrat', label: 'Montserrat', stack: "'Montserrat', system-ui, sans-serif" },
  { id: 'newsreader', label: 'Newsreader', stack: "'Newsreader', Georgia, serif" },
  { id: 'lora', label: 'Lora', stack: "'Lora', Georgia, serif" }
];

export interface LookColor {
  id: string;
  label: string;
  /** null keeps Helm's own value (the text's near-whites, or each slide's own accent). */
  color: string | null;
  swatch: string;
}

export const LOOK_TEXT_COLORS: readonly LookColor[] = [
  { id: 'white', label: 'White', color: null, swatch: '#ffffff' },
  { id: 'cream', label: 'Cream', color: '#f6e7c6', swatch: '#f6e7c6' },
  { id: 'yellow', label: 'Yellow', color: '#ffe680', swatch: '#ffe680' },
  { id: 'sky', label: 'Sky', color: '#cfe4ff', swatch: '#cfe4ff' }
];

/** The accent paints the scripture reference, list titles and bullets, and the quote mark. */
export const LOOK_ACCENTS: readonly LookColor[] = [
  { id: 'helm', label: 'Gold', color: null, swatch: '#f0b24a' },
  { id: 'white', label: 'White', color: '#ffffff', swatch: '#ffffff' },
  { id: 'sky', label: 'Sky', color: '#7cc4ff', swatch: '#7cc4ff' },
  { id: 'mint', label: 'Mint', color: '#7fd6a8', swatch: '#7fd6a8' },
  { id: 'rose', label: 'Rose', color: '#f39aa9', swatch: '#f39aa9' }
];

export interface ScreenLook {
  /** A LOOK_BACKGROUNDS id, or LOOK_PICTURE. */
  background: string;
  /** Library-relative path of the imported picture (`look/<uuid>.<ext>`), kept while a
   *  colour is chosen so going back to the picture needs no second import. */
  picture: string | null;
  /** Darken the picture so the words read over a busy one. */
  pictureDim: boolean;
  /** Songs, and the announcement and title slides. */
  songFont: string;
  /** Scripture and quotes. */
  scriptureFont: string;
  text: string;
  accent: string;
}

export const DEFAULT_SCREEN_LOOK: ScreenLook = {
  background: 'helm',
  picture: null,
  pictureDim: true,
  songFont: 'hanken',
  scriptureFont: 'newsreader',
  text: 'white',
  accent: 'helm'
};

/** Only a file the picture import wrote: one flat name under `look/`. */
const PICTURE_PATH = /^look\/[A-Za-z0-9-]+\.(?:jpe?g|png|gif|webp)$/;

const idIn = (list: readonly { id: string }[], v: unknown, fallback: string): string =>
  typeof v === 'string' && list.some((x) => x.id === v) ? v : fallback;

/** Per-field fallback, so a stale or garbled settings row can never blank the projector. */
export function sanitizeScreenLook(v: unknown): ScreenLook {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const D = DEFAULT_SCREEN_LOOK;
  const picture = typeof o.picture === 'string' && PICTURE_PATH.test(o.picture) ? o.picture : null;
  const background =
    o.background === LOOK_PICTURE ? (picture ? LOOK_PICTURE : D.background) : idIn(LOOK_BACKGROUNDS, o.background, D.background);
  return {
    background,
    picture,
    pictureDim: o.pictureDim !== false,
    songFont: idIn(LOOK_FONTS, o.songFont, D.songFont),
    scriptureFont: idIn(LOOK_FONTS, o.scriptureFont, D.scriptureFont),
    text: idIn(LOOK_TEXT_COLORS, o.text, D.text),
    accent: idIn(LOOK_ACCENTS, o.accent, D.accent)
  };
}

/** True when the look changes nothing on screen (an unused picture does not count). */
export function isHelmLook(l: ScreenLook): boolean {
  const D = DEFAULT_SCREEN_LOOK;
  return (
    l.background === D.background &&
    l.songFont === D.songFont &&
    l.scriptureFont === D.scriptureFont &&
    l.text === D.text &&
    l.accent === D.accent
  );
}

export function lookFontStack(id: string): string {
  return (LOOK_FONTS.find((f) => f.id === id) ?? LOOK_FONTS[0]).stack;
}
