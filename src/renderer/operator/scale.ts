/**
 * The operator window's type scale and corner scale (grammar rule 12). Every `fontSize`
 * and `borderRadius` in operator chrome is one of these names; `scale.test.ts` fails on a
 * size written out as a number. Before this there were nineteen font sizes between 8 and
 * 25px, ten of them half-pixel steps, and twelve corner radii, which is why controls that
 * were meant to match sat slightly off beside each other.
 *
 * Pick a step by what the text is, not by how big it should look. If nothing fits, the
 * design is asking for a new role: add it here and to the rule, never at the call site.
 *
 * Not on the scale, on purpose: text that is fitted to its box (the verse and section
 * rails size their words from the rail's width, the Scripture hero from the window's),
 * and everything drawn on the audience screen (rule 8's carve-out).
 */
export const TYPE_PX = {
  /** The letters inside a badge or key cap: `LIVE`, `CUED`, `QUEUED`, a digit key. */
  micro: 9,
  /** Upper-case, letter-spaced headings over a list or a field: `SONG LIBRARY`, `SECTIONS`. */
  caps: 10,
  /** The quiet second line of a row, counts, and labels set in mono. */
  meta: 11,
  /** Hints, notes and secondary words: a rail hint, an Undo toast, a dense control. */
  small: 12,
  /** The working size: row titles, controls, fields, and anything meant to be read. */
  body: 13,
  /** The verbs: transport buttons and the buttons at the foot of a dialog. Also what
   *  text with no size of its own inherits from the app root. */
  lead: 14,
  /** The title of a part of a surface: a Settings section, a panel, the service name. */
  title: 16,
  /** The title of a dialog. */
  heading: 18,
  /** What is cued, at the top of the page (`PageHeaderRow`). */
  display: 24
} as const;

export type TypeStep = keyof typeof TYPE_PX;

const px = (n: number): string => `${n}px`;

/** The type scale as CSS lengths: `fontSize: TYPE.body`. */
export const TYPE: Record<TypeStep, string> = {
  micro: px(TYPE_PX.micro),
  caps: px(TYPE_PX.caps),
  meta: px(TYPE_PX.meta),
  small: px(TYPE_PX.small),
  body: px(TYPE_PX.body),
  lead: px(TYPE_PX.lead),
  title: px(TYPE_PX.title),
  heading: px(TYPE_PX.heading),
  display: px(TYPE_PX.display)
};

/**
 * The corner scale. A thing's corner follows what it is, and a thing nested in another
 * takes the step below its container's, so the two curves stay parallel (an option inside
 * a segmented track, a thumbnail inside a card).
 */
export const RADIUS = {
  /** The ends of a thin bar: a progress track, a drop line, a divider's grip. */
  bar: '2px',
  /** Small things inside something else: badges, key caps, thumbnails, an option in a track. */
  sm: '6px',
  /** Controls: buttons, chips, fields, list rows. */
  md: '8px',
  /** Containers: cards, rail cards, segmented tracks, menus, popovers, the big verbs. */
  lg: '10px',
  /** The largest surfaces: the hero card and dialogs. */
  xl: '14px',
  /** Dots and round buttons. */
  round: '50%'
} as const;

export type RadiusStep = keyof typeof RADIUS;
