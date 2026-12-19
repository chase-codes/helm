export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
export type Side = 'right' | 'left' | 'top' | 'bottom';

/** The card keeps one width; its height follows the words (the card moves every step
 *  anyway, so there is no footprint to hold between steps). */
export const TOUR_CARD_W = 360;
/** The ring stands this far off what it points at. */
export const TOUR_RING_PAD = 6;
/** Space between the ring and the card, and between the card and the window's edge. */
export const TOUR_GAP = 14;
export const TOUR_MARGIN = 12;

const ORDER: Record<Side, Side[]> = {
  right: ['right', 'left', 'bottom', 'top'],
  left: ['left', 'right', 'bottom', 'top'],
  top: ['top', 'bottom', 'right', 'left'],
  bottom: ['bottom', 'top', 'right', 'left']
};

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/**
 * Where the card goes. With no target it sits in the middle of the window. With one it
 * takes the preferred side if the whole card fits there, else the first side that does,
 * centred on the target and held inside the window. A target too big to leave room on
 * any side (the preview on a small window) gets the card laid over its lower right
 * corner, which covers the least of what the step is about.
 */
export function placeCard(
  target: Box | null,
  card: { width: number; height: number },
  view: { width: number; height: number },
  prefer: Side = 'right'
): { left: number; top: number } {
  const maxLeft = view.width - card.width - TOUR_MARGIN;
  const maxTop = view.height - card.height - TOUR_MARGIN;
  if (!target) {
    return {
      left: clamp((view.width - card.width) / 2, TOUR_MARGIN, maxLeft),
      top: clamp((view.height - card.height) / 2, TOUR_MARGIN, maxTop)
    };
  }
  const room: Record<Side, number> = {
    right: view.width - (target.left + target.width),
    left: target.left,
    bottom: view.height - (target.top + target.height),
    top: target.top
  };
  const need = (s: Side): number => (s === 'left' || s === 'right' ? card.width : card.height) + TOUR_GAP + TOUR_MARGIN;
  const side = ORDER[prefer].find((s) => room[s] >= need(s));
  const midX = target.left + target.width / 2 - card.width / 2;
  const midY = target.top + target.height / 2 - card.height / 2;
  switch (side) {
    case 'right':
      return { left: target.left + target.width + TOUR_GAP, top: clamp(midY, TOUR_MARGIN, maxTop) };
    case 'left':
      return { left: target.left - TOUR_GAP - card.width, top: clamp(midY, TOUR_MARGIN, maxTop) };
    case 'bottom':
      return { left: clamp(midX, TOUR_MARGIN, maxLeft), top: target.top + target.height + TOUR_GAP };
    case 'top':
      return { left: clamp(midX, TOUR_MARGIN, maxLeft), top: target.top - TOUR_GAP - card.height };
    default:
      return {
        left: clamp(target.left + target.width - card.width - TOUR_GAP, TOUR_MARGIN, maxLeft),
        top: clamp(target.top + target.height - card.height - TOUR_GAP, TOUR_MARGIN, maxTop)
      };
  }
}

/** The first match of `selector` that is laid out and on screen, as a box, or null. */
export function findTarget(selector: string | undefined, root: ParentNode = document): Box | null {
  if (!selector) return null;
  for (const el of Array.from(root.querySelectorAll(selector))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  return null;
}
