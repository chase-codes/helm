import { RADIUS, TYPE } from './scale';
import type { CSSProperties } from 'react';
import type { Theme } from '../../shared/theme';
import { liveRing } from './railTint';

/**
 * The one list row (docs/ux-grammar.md rule 6). Every row an operator picks from on the
 * left rails is this row: a search result (Songs, Scripture, Message), a schedule row
 * (the three schedules) and a library row (Songs, Slides). It is flat: no card, no
 * outline at rest. What it wears says what it is, in one order on every page:
 *
 *   live      the red ring (rule 1), over a raised ground
 *   selected  a 1.5px track-colour ring: the delete-selection on a schedule, the
 *             keyboard highlight on search results
 *   current   the cued item: a thin track-colour ring over a raised ground
 *   queued    lined up behind what is live: the same thin ring, no ground
 *
 * Two heights: two lines (title over a quiet line, with an optional clamped body under
 * them), or `dense`, one 32px line, for a schedule whose rows need no second line.
 */
export interface ListRowTier {
  live: boolean;
  /** In the delete-selection (useListSelection), or under the results' keyboard highlight. */
  selected: boolean;
  /** The cued item (the hero shows it). */
  current: boolean;
  /** Lined up behind what is live (decision 7). */
  queued?: boolean;
}

/** The space between two rows of a list, in px. The Songs library windows its rows by
 *  arithmetic, so the number is shared rather than spelled in each list. */
export const LIST_ROW_GAP = 2;
/** A dense row's height, in px. */
export const LIST_ROW_DENSE_H = 32;

export function listRowStyle(T: Theme, accent: string, tier: ListRowTier, opts: { dense?: boolean } = {}): CSSProperties {
  const { live, selected, current, queued = false } = tier;
  const dense = !!opts.dense;
  return {
    display: 'flex',
    alignItems: dense ? 'center' : 'flex-start',
    gap: '8px',
    width: '100%',
    textAlign: 'left',
    padding: dense ? '0 10px' : '9px 10px',
    ...(dense ? { height: `${LIST_ROW_DENSE_H}px` } : {}),
    borderRadius: RADIUS.lg,
    cursor: 'pointer',
    userSelect: 'none',
    background: live || current ? T.panel3 : selected ? T.panel2 : 'transparent',
    boxShadow: live
      ? liveRing(T)
      : selected
        ? `inset 0 0 0 1.5px ${accent}`
        : current || queued
          ? `inset 0 0 0 1px ${accent}55`
          : 'none'
  };
}

/** The scroll box a list's rows sit in. */
export function listScrollStyle(): CSSProperties {
  return {
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
    padding: '0 8px 10px',
    display: 'flex',
    flexDirection: 'column',
    gap: `${LIST_ROW_GAP}px`
  };
}

/** A row's first line. `dim` is for a row that is done with (a song already sung). */
export function listTitleStyle(T: Theme, dim = false): CSSProperties {
  return {
    fontWeight: 600,
    fontSize: TYPE.body,
    color: dim ? T.dim : T.text,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  };
}

/** The quiet line under the title: author, verse count, tape number. */
export function listMetaStyle(T: Theme): CSSProperties {
  return {
    fontSize: TYPE.meta,
    color: T.faint,
    marginTop: '1px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  };
}

/** The words a search matched, under the title: clamped so every row of a list is the
 *  same height (rule 5). Two lines for a verse or a lyric, three for a quote. */
export function listBodyStyle(T: Theme, lines: number): CSSProperties {
  return {
    fontSize: TYPE.small,
    lineHeight: 1.4,
    color: T.dim,
    marginTop: '3px',
    display: '-webkit-box',
    WebkitLineClamp: lines,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden'
  };
}

/** A small-caps heading inside a list: PASSAGES, QUOTES, ALSO IN LYRICS. */
export function listHeadingStyle(T: Theme): CSSProperties {
  return {
    fontSize: TYPE.caps,
    letterSpacing: '0.1em',
    color: T.faint,
    fontWeight: 600,
    padding: '8px 4px 4px',
    flexShrink: 0
  };
}

/** What sits beside a two-line row's title (a badge, a number) hangs level with the title
 *  rather than centring on the row, so it does not move when a body is clamped under it. */
export const LIST_MARK_TOP = '3px';
