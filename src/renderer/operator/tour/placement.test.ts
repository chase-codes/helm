import { describe, expect, it } from 'vitest';
import { TOUR_GAP, TOUR_MARGIN, placeCard } from './placement';

const view = { width: 1200, height: 800 };
const card = { width: 360, height: 220 };

describe('where the walkthrough card goes', () => {
  it('sits in the middle of the window with nothing to point at', () => {
    expect(placeCard(null, card, view)).toEqual({ left: 420, top: 290 });
  });

  it('takes the preferred side, centred on the target', () => {
    const rail = { left: 0, top: 56, width: 250, height: 744 };
    expect(placeCard(rail, card, view, 'right')).toEqual({ left: 250 + TOUR_GAP, top: 56 + 372 - 110 });
  });

  it('moves to a side with room when the preferred one has none', () => {
    const rightRail = { left: 950, top: 100, width: 250, height: 600 };
    expect(placeCard(rightRail, card, view, 'right').left).toBe(950 - TOUR_GAP - card.width);
    const header = { left: 180, top: 8, width: 300, height: 40 };
    expect(placeCard(header, card, view, 'top').top).toBe(8 + 40 + TOUR_GAP);
  });

  it('stays inside the window beside a target at the edge', () => {
    const chip = { left: 1150, top: 10, width: 40, height: 34 };
    const p = placeCard(chip, card, view, 'bottom');
    expect(p.left).toBe(view.width - card.width - TOUR_MARGIN);
    const low = { left: 0, top: 700, width: 200, height: 90 };
    expect(placeCard(low, card, view, 'right').top).toBe(view.height - card.height - TOUR_MARGIN);
  });

  it('lies over the lower right corner of a target that leaves no room on any side', () => {
    const hero = { left: 20, top: 20, width: 1160, height: 760 };
    const p = placeCard(hero, card, view, 'right');
    expect(p).toEqual({ left: 20 + 1160 - card.width - TOUR_GAP, top: 20 + 760 - card.height - TOUR_GAP });
  });
});
