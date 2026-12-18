import { TYPE } from './scale';
import type { CSSProperties, JSX } from 'react';
import type { Theme } from '../../shared/theme';
import { railHintShows } from './railHints';

/** The one hint line under a rail's or schedule's heading (docs/ux-grammar.md rule 6). It
 * teaches the gestures while the list is short and steps aside once the rows need the
 * room; the caller keeps the same sentence in the heading's tooltip (`title={text}`), so
 * it is never gone. `style` is for the host's own spacing only. */
export function RailHint({
  theme: T,
  text,
  rows,
  style
}: {
  theme: Theme;
  text: string;
  /** How many rows the list has right now. */
  rows: number;
  style?: CSSProperties;
}): JSX.Element | null {
  if (!railHintShows(rows)) return null;
  return (
    <div data-rail-hint style={{ fontSize: TYPE.small, color: T.faint, lineHeight: 1.45, flexShrink: 0, ...style }}>
      {text}
    </div>
  );
}
