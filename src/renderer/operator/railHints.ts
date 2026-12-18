/** The one sentence every operator rail uses to explain its gestures
 * (docs/ux-vocabulary.md). Only the noun changes. `follows: false` is for a list whose
 * single click never moves the screen (the Scripture schedule, decision 3); `range` adds
 * the Shift-click clause where the rail selects ranges. */
export interface RailHintOpts {
  follows?: boolean;
  range?: 'select a range' | 'build a range';
}

export function railHint(noun: string, { follows = true, range }: RailHintOpts = {}): string {
  const cue = follows
    ? `Click a ${noun} to cue it; while it's live the screen follows.`
    : `Click a ${noun} to cue it.`;
  const parts = [cue, 'Double-click to go live.'];
  if (range) parts.push(`Shift-click to ${range}.`);
  return parts.join(' ');
}

/** A hint shows on the surface while its list has this many rows or fewer; past it the
 * rows get the room and the sentence lives in the heading's tooltip. An empty list shows
 * its invitation instead (rule 7). One number for every rail and schedule. */
export const HINT_MAX_ROWS = 3;

export function railHintShows(rows: number): boolean {
  return rows > 0 && rows <= HINT_MAX_ROWS;
}
