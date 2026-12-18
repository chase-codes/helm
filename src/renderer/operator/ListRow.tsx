import type { JSX, MouseEvent as ReactMouseEvent } from 'react';
import type { Theme } from '../../shared/theme';
import { RowStateMark } from './StateBadge';
import { RowNumber } from './RowNumber';
import { LIST_MARK_TOP, listMetaStyle, listRowStyle, listTitleStyle } from './listRows';

/** A body with the words the query matched in bold, the same on every results list. */
export function RowHits({ theme: T, segs }: { theme: Theme; segs: { text: string; hit: boolean }[] }): JSX.Element {
  return (
    <>
      {segs.map((s, i) =>
        s.hit ? (
          <b key={i} data-hit style={{ color: T.text, fontWeight: 700 }}>
            {s.text}
          </b>
        ) : (
          <span key={i}>{s.text}</span>
        )
      )}
    </>
  );
}

export interface ScheduleRowProps {
  theme: Theme;
  /** The track colour: `T.scripture`, `T.message`. */
  accent: string;
  /** The row's place, from 1: the first nine wear the digit that clicks them (rule 9). */
  n: number;
  title: string;
  meta: string;
  live: boolean;
  queued: boolean;
  current: boolean;
  selected: boolean;
  onClick: (e: ReactMouseEvent) => void;
  onDoubleClick: (e: ReactMouseEvent) => void;
  onContextMenu: (e: ReactMouseEvent) => void;
  /** The list's own `data-` attribute for the row (`data-schedule-row`, `data-quote-row`). */
  attrs?: Record<string, string>;
}

/** A schedule row on the Sermon page: the digit, the title over its quiet line, and the
 *  state word at the end. The Scripture and quote schedules draw exactly this; the song
 *  schedule draws the same row dense, with its own drag and key slot (SongSearchRail). */
export function ScheduleRow({
  theme: T,
  accent,
  n,
  title,
  meta,
  live,
  queued,
  current,
  selected,
  onClick,
  onDoubleClick,
  onContextMenu,
  attrs
}: ScheduleRowProps): JSX.Element {
  return (
    <button
      {...attrs}
      style={listRowStyle(T, accent, { live, selected, current, queued })}
      data-selected={selected || undefined}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      <RowNumber n={n} color={T.faint} style={{ marginTop: '2px' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={listTitleStyle(T)} title={title}>
          {title}
        </div>
        <div style={listMetaStyle(T)}>{meta}</div>
      </div>
      <RowStateMark theme={T} accent={accent} live={live} queued={queued} current={current} style={{ marginTop: LIST_MARK_TOP }} />
    </button>
  );
}
