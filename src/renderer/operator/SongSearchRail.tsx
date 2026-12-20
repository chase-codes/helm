import { RADIUS, TYPE } from './scale';
import { memo, useCallback, useMemo, useEffect, useRef, useState, type CSSProperties, type JSX, type KeyboardEvent, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react';
import type { Theme } from '../../shared/theme';
import type { SearchField } from '../../shared/types';
import { SearchIcon } from '../shared/icons';
import { ListEmpty } from './ListEmpty';
import { CuedBadge, LiveBadge, QueuedBadge } from './StateBadge';
import { MONO } from '../shared/fonts';
import { DangerGhostButton } from './DangerGhostButton';
import { UndoToast } from './UndoToast';
import { railHint } from './railHints';
import { RailHint } from './RailHint';
import { railAddStyle } from './controls';
import { useWindowedList } from '../shared/useWindowedList';
import { highlightTokens, snippetAround } from '../../shared/search/highlight';
import { norm } from '../../shared/search/fuzzy';
import { RowHits } from './ListRow';
import { LIST_MARK_TOP, LIST_ROW_GAP, listBodyStyle, listHeadingStyle, listMetaStyle, listRowStyle, listTitleStyle } from './listRows';

export interface SongRow {
  id: string;
  title: string;
  author: string;
  snippet: string;
  hasSnippet: boolean;
  isActive: boolean;
  isArmed: boolean;
  /** The song on the audience screen (rule 1: red ring + LIVE). Distinct from `isActive`,
   * the song in the hero. */
  isLive: boolean;
  /** The song's key ('' for none), shown in the row's key slot. */
  musicKey: string;
}

/** A row of this Sunday's schedule: the song's own row, plus the schedule row it sits on
 * (`rowId`) and whether that row is in the picked range. */
export interface ScheduledSongRow extends SongRow {
  rowId: string;
  isSelected: boolean;
  /** Has been on screen since the app opened: its title dims, so the operator can see
   * how far through the set the service is. */
  isSung: boolean;
}

export type SongRailTab = 'schedule' | 'library';

/** The song schedule, shown only when it is turned on in Settings → Songs. With it, the
 * rail has two tabs, Schedule and Library, and every library row gets a `+`. */
export interface SongScheduleRailProps {
  tab: SongRailTab;
  onTab: (t: SongRailTab) => void;
  rows: ScheduledSongRow[];
  /** The live, queued or cued song when it is NOT in the schedule (an unplanned song):
   * listed under the set so what is on screen and what Go live would take are never
   * hidden by the Schedule tab. */
  offScheduleRows: SongRow[];
  /** A row to bring into view once (the song just added), ahead of the usual follow. */
  revealRowId?: string | null;
  /** Song ids already in the schedule: their `+` reads as a tick and does nothing. */
  scheduledIds: ReadonlySet<string>;
  onAdd: (songId: string) => void;
  /** Plain click cues (or queues) the song; Shift-click picks a range to delete. */
  onRowClick: (rowId: string, e: ReactMouseEvent) => void;
  onRowDoubleClick: (rowId: string, e: ReactMouseEvent) => void;
  onRowContextMenu: (rowId: string, e: ReactMouseEvent) => void;
  /** Drag and drop: put the row at `index` in the schedule. */
  onMove: (rowId: string, index: number) => void;
  onClearAll: () => void;
  /** The rail's one toast: `Deleted <label>`, or `message` when given (`Added <title>`). */
  undo?: { label: string; message?: string; onUndo: () => void } | null;
}

/** The schedule's one hint line: the shared rail sentence, plus the two things only this
 * list does. */
export const SONG_SCHEDULE_HINT = `${railHint('song', { follows: false, range: 'select a range' })} Drag a song to move it.`;

const RAIL_TABS: Array<{ id: SongRailTab; label: string }> = [
  { id: 'schedule', label: 'Schedule' },
  { id: 'library', label: 'Library' }
];

/** A library row with no search snippet: title and author, one line each. Pinned so the
 * library can be windowed (useWindowedList is arithmetic, not measured). */
const LIBRARY_ROW_H = 50;

const FIELD_TABS: Array<{ id: SearchField; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'title', label: 'Title' },
  { id: 'lyric', label: 'Lyric' }
];

export interface SongSearchRailProps {
  theme: Theme;
  width: number;
  q: string;
  setQ: (q: string) => void;
  field: SearchField;
  setField: (f: SearchField) => void;
  rows: SongRow[];
  secondaryRows?: SongRow[];
  /** A dialog or another page owns input. */
  blocked?: boolean;
  /** Held over from an earlier query while the current one is pending. */
  stale?: boolean;
  /** Keep the excerpts steady until the next results land. */
  resultQuery?: string;
  hasMore?: boolean;
  noResults: boolean;
  emptyText: string;
  /** True when the library holds no songs at all — a different message from "no match for
   * that query", because there is nothing here to search yet (#88). */
  libraryEmpty: boolean;
  /** True while a song holds the screen. A click on a row then means arm / disarm /
   * back-to-base rather than plain select, so the rows forecast which one on hover (#89). */
  locked?: boolean;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>, highlightedId?: string) => void;
  onSelect: (id: string) => void;
  /** Double-click: take this song live at section 0 (#58). Distinct from `onSelect`,
   * which arms rather than takes while another song holds the screen. */
  onActivate: (id: string) => void;
  onAddSong: () => void;
  /** Opens the import wizard. Offered only from the empty library's invitation: once the
   * library has songs, import lives in Settings → Songs (a migration, not an every-Sunday
   * control), so the rail header never carries it. */
  onImportSongs: () => void;
  /** Opens the Song keys window. The row is left out when not passed. */
  onFillKeys?: () => void;
  onRowContextMenu?: (id: string, e: ReactMouseEvent) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** The song schedule, when it is turned on. Left out, the rail is the library alone. */
  schedule?: SongScheduleRailProps;
}

interface RowProps {
  r: SongRow;
  theme: Theme;
  locked: boolean;
  hovered: boolean;
  resultIndex?: number;
  onPoint?: () => void;
  stale?: boolean;
  style: CSSProperties;
  /** The words of the query, so the lyric line under a result shows them in bold. */
  tokens: string[];
  onHover: (id: string | null) => void;
  onSelect: (id: string, e: ReactMouseEvent) => void;
  onActivate: (id: string, e: ReactMouseEvent) => void;
  onRowContextMenu?: (id: string, e: ReactMouseEvent) => void;
  /** Schedule rows only: the row's digit slot, ahead of the title. */
  lead?: ReactNode;
  /** Schedule rows only: the schedule row id, for the drag and the tests. */
  scheduleRowId?: string;
  selected?: boolean;
  /** Schedule rows only: one line (number, title, state, key), so a long set fits the rail. */
  compact?: boolean;
  /** Compact rows: leave the key slot out when no song in the set has a key. */
  hideKey?: boolean;
  dimTitle?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}

// Moving the highlight or stepping through a song should not re-scan every lyric.
const Snippet = memo(function Snippet({ theme, text, tokens }: { theme: Theme; text: string; tokens: string[] }) {
  const excerpt = snippetAround(text, tokens, 24, { modern: false });
  return (
    <div style={listBodyStyle(theme, 2)} data-snippet>
      <RowHits theme={theme} segs={highlightTokens(excerpt, tokens, { modern: false, strict: true })} />
    </div>
  );
});

/** One renderer for both the primary rows and the "also in lyrics" rows: a click means the
 * same thing on each, so the forecast has to appear on each (#89).
 *
 * Declared at module scope, NOT inside SongSearchRail. A component defined in a render body
 * is a new type on every render, so React unmounts and remounts the whole list each time —
 * which drops the node a pointer sequence is midway through (the second half of a
 * double-click lands on a detached button and never fires; see MessageMode's search rail
 * for the same bug found the hard way). */
function Row({
  r,
  theme: T,
  locked,
  hovered,
  resultIndex,
  onPoint,
  stale,
  style,
  tokens,
  onHover,
  onSelect,
  onActivate,
  onRowContextMenu,
  lead,
  scheduleRowId,
  selected,
  compact,
  hideKey,
  dimTitle,
  onDragStart,
  onDragEnd
}: RowProps): JSX.Element {
  // One-line rows centre their marks; two-line rows hang them beside the title.
  const markTop = compact ? '0' : LIST_MARK_TOP;
  // While a song is live, a click on the live row returns to base, a click on the armed row
  // clears it, and a click anywhere else arms. Only the third has anything to forecast — the
  // other two get a tooltip and no chip, since a badge that appears on hover and then does
  // nothing is worse than none.
  const isLiveRow = locked && r.isActive;
  const canArm = locked && !isLiveRow && !r.isArmed;
  return (
    <button
      style={style}
      data-song-schedule-row={scheduleRowId}
      data-song-result={resultIndex}
      data-highlighted={(resultIndex !== undefined && selected) || undefined}
      disabled={stale}
      onMouseMove={onPoint}
      data-selected={selected || undefined}
      // Drag to reorder (schedule rows only). A drag never fires a click, so it cannot cue
      // or queue a song; Move up / Move down in the right-click menu move one place.
      draggable={onDragStart ? true : undefined}
      onDragStart={
        onDragStart
          ? (e) => {
              e.dataTransfer?.setData('text/plain', r.id);
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
              onDragStart();
            }
          : undefined
      }
      onDragEnd={onDragEnd}
      onClick={(e) => onSelect(r.id, e)}
      onDoubleClick={(e) => onActivate(r.id, e)}
      onContextMenu={stale ? undefined : (e) => onRowContextMenu?.(r.id, e)}
      onMouseEnter={() => onHover(r.id)}
      onMouseLeave={() => onHover(null)}
      title={
        r.isArmed
          ? 'Queued. Click to clear it'
          : isLiveRow
            ? 'Already on screen'
            : locked
              ? 'Queue this to go live next'
              : undefined
      }
    >
      {lead}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={listTitleStyle(T, !!dimTitle && !r.isLive)} title={compact ? r.title : undefined}>
          {r.title}
        </div>
        {!compact && <div style={listMetaStyle(T)}>{r.author}</div>}
        {r.hasSnippet && <Snippet theme={T} text={r.snippet} tokens={tokens} />}
      </div>
      {/* The QUEUED badge dims under the cursor rather than swapping copy: the row it sits on
          is the one whose click REMOVES it, and a badge that reads the same but looks spent
          says that without a second word to read. */}
      {r.isArmed && <QueuedBadge accent={T.accent} ghost={hovered} style={{ marginTop: markTop }} />}
      {/* Not on one-line rows: there the chip would take a third of the title under the
          cursor (rule 5); the tooltip still says what the click will do. */}
      {canArm && hovered && !compact && <QueuedBadge accent={T.accent} ghost label="QUEUE?" style={{ marginTop: markTop }} />}
      {r.isLive ? (
        <LiveBadge theme={T} style={{ marginTop: markTop }} />
      ) : (
        r.isActive && <CuedBadge theme={T} style={{ marginTop: markTop }} />
      )}
      {/* The key slot (rule 5): a fixed width that fits C#m, the same when empty, at the very
          right so keys line up down the rail. A missing key is not a warning: no colour, no nag. */}
      {!hideKey && <span
        data-key-slot
        title={r.musicKey ? `Key ${r.musicKey}` : undefined}
        data-compact={compact || undefined}
        style={{
          width: '30px',
          flexShrink: 0,
          marginTop: compact ? '0' : '2px',
          fontFamily: MONO,
          fontSize: TYPE.meta,
          lineHeight: '14px',
          color: T.dim,
          textAlign: 'right',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis'
        }}
      >
        {r.musicKey}
      </span>}
    </button>
  );
}

export function SongSearchRail({
  theme: T,
  width,
  q,
  setQ,
  field,
  setField,
  rows,
  secondaryRows = [],
  blocked = false,
  stale = false,
  resultQuery = q,
  hasMore,
  noResults,
  emptyText,
  libraryEmpty,
  onKeyDown,
  onSelect,
  onActivate,
  onAddSong,
  onImportSongs,
  onFillKeys,
  locked,
  onRowContextMenu,
  inputRef,
  schedule
}: SongSearchRailProps): JSX.Element {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const tab = schedule?.tab ?? 'library';
  const setTab = (t: SongRailTab): void => schedule?.onTab(t);
  // Dragging a schedule row to a new place. `gap` is the slot the pointer is over: gap N
  // sits before row N, and gap `rows.length` is after the last row (PreServiceMode's shape).
  const [drag, setDrag] = useState<{ rowId: string; gap: number | null } | null>(null);
  const schedRows = schedule?.rows ?? [];
  const dragFrom = drag ? schedRows.findIndex((r) => r.rowId === drag.rowId) : -1;
  // The two gaps either side of the dragged row put it back where it is: no line there.
  const dropGap = drag && drag.gap !== null && drag.gap !== dragFrom && drag.gap !== dragFrom + 1 ? drag.gap : null;
  const finishDrag = (): void => {
    if (drag && dropGap !== null && dragFrom >= 0) {
      // The row leaves its slot before it lands, so every gap after it is one lower.
      schedule?.onMove(drag.rowId, dropGap > dragFrom ? dropGap - 1 : dropGap);
    }
    setDrag(null);
  };
  const opRailStyle: CSSProperties = {
    width: `${width}px`,
    flexShrink: 0,
    background: T.panel,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0
  };
  const opSearchBoxStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    height: '38px',
    padding: '0 11px',
    background: T.inputBg,
    borderRadius: RADIUS.md,
    boxShadow: `inset 0 0 0 1px ${T.border}`
  };
  const songFieldWrapStyle: CSSProperties = {
    display: 'flex',
    gap: '3px',
    background: T.panel2,
    padding: '3px',
    borderRadius: RADIUS.md,
    marginTop: '7px'
  };
  // The Schedule / Library tabs are on the rail (schedule on, library not empty): the
  // search-field pills go neutral then, so the rail has one amber switch.
  const hasTabs = !!schedule && !libraryEmpty;
  const fieldTabStyle = (active: boolean): CSSProperties => ({
    flex: 1,
    height: '24px',
    borderRadius: RADIUS.sm,
    fontSize: TYPE.meta,
    fontWeight: active ? 700 : 600,
    color: active ? (hasTabs ? T.text : T.accentInk) : hasTabs ? T.dim : T.faint,
    background: active ? (hasTabs ? T.panel3 : T.accent) : 'transparent',
    boxShadow: active && hasTabs ? `inset 0 0 0 1px ${T.border}` : 'none',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center'
  });
  // The one list row (listRows.ts), in the Songs colour: two lines in the library and the
  // search results, one dense line on the schedule.
  const rowStyle = (r: SongRow, selected = false, compact = false): CSSProperties => {
    const style = listRowStyle(T, T.accent, { live: r.isLive, selected, current: r.isActive, queued: r.isArmed }, { dense: compact });
    // The red live ring stays on top. A track-colour bar just inside it
    // marks the keyboard target without changing the row's footprint.
    if (selected && r.isLive && !compact) style.boxShadow += `, inset 6px 0 0 ${T.accent}`;
    return { ...style, marginBottom: `${LIST_ROW_GAP}px` };
  };
  const tokens = useMemo(() => norm(resultQuery).split(' ').filter(Boolean), [resultQuery]);
  const addChipStyle: CSSProperties = { ...railAddStyle(T.accent), marginTop: '8px' };
  const fillKeysRowStyle: CSSProperties = {
    width: '100%',
    height: '26px',
    marginTop: '5px',
    borderRadius: RADIUS.md,
    fontSize: TYPE.small,
    fontWeight: 600,
    color: T.faint,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'transparent'
  };

  // A typed query that matches nothing keeps its no-match line (which points at the add
  // chip); clearing the field brings the invitation back.
  const showInvite = libraryEmpty && !q.trim() && rows.length === 0 && !noResults;
  const inviteImportStyle: CSSProperties = { ...addChipStyle, marginTop: '12px' };

  const placeholder = field === 'title' ? 'Search titles…' : field === 'lyric' ? 'Search a lyric line…' : 'Title or a lyric line…';

  // The `+` beside a library row while the schedule is on. A fixed slot (rule 5): a song
  // already scheduled keeps the slot and shows a tick, so titles never shift as songs go in.
  const addSlotStyle = (inSchedule: boolean): CSSProperties => ({
    width: '26px',
    height: '34px',
    flexShrink: 0,
    borderRadius: RADIUS.md,
    fontSize: inSchedule ? TYPE.small : TYPE.title,
    fontWeight: 600,
    color: inSchedule ? T.dim : T.accent,
    cursor: inSchedule ? 'default' : 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center'
  });
  const listLabelStyle: CSSProperties = { ...listHeadingStyle(T), padding: 0 };
  const dropLineStyle = (edge: 'top' | 'bottom'): CSSProperties => ({
    position: 'absolute',
    left: 0,
    right: 0,
    [edge]: '-2px',
    height: '2px',
    borderRadius: RADIUS.bar,
    background: T.accent,
    boxShadow: `0 0 0 2px ${T.accent}33`,
    zIndex: 1,
    pointerEvents: 'none'
  });

  // The library with no query typed is every song the church has: thousands after an
  // import from another program. Only the rows in view are mounted, so a hover, a slide
  // step or clearing the search redraws a screenful rather than the whole library. Search
  // results are short and their rows vary in height (the lyric snippet), so they are not.
  const windowed = !q.trim() && !(schedule && tab === 'schedule' && !libraryEmpty);
  const win = useWindowedList(windowed ? rows.length : 0, LIBRARY_ROW_H + LIST_ROW_GAP);
  const pinned: CSSProperties = windowed ? { height: `${LIBRARY_ROW_H}px`, boxSizing: 'border-box' } : {};

  // One keyboard order, including “Also in lyrics”. The highlight belongs to the
  // search alone: moving it never cues a song or changes the live section.
  const searching = !!q.trim();
  const [cursor, setCursor] = useState<{ q: string; field: SearchField; i: number } | null>(null);
  if (cursor && (stale || cursor.q !== q || cursor.field !== field)) setCursor(null);
  const setHi = (i: number): void => setCursor({ q, field, i });
  const hits = searching && !stale ? [...rows, ...secondaryRows] : [];
  const highlighted = Math.min(cursor?.i ?? 0, hits.length - 1);
  const highlightedRow = hits[highlighted];
  const onSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (blocked || e.nativeEvent.isComposing) return;
    if (searching && !(e.metaKey || e.ctrlKey || e.altKey)) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!hits.length) return;
        const next = Math.max(0, Math.min(hits.length - 1, highlighted + (e.key === 'ArrowDown' ? 1 : -1)));
        setHi(next);
        // Only the arrows scroll. Moving a row out from under a pointer
        // could turn a click into a click on a different song.
        scheduleListRef.current?.querySelector(`[data-song-result="${next}"]`)?.scrollIntoView?.({ block: 'nearest' });
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (highlightedRow && !e.repeat) {
          if (e.shiftKey) onActivate(highlightedRow.id);
          else onSelect(highlightedRow.id);
        }
        return;
      }
    }
    onKeyDown(e, highlightedRow?.id);
  };

  const row = (r: SongRow, i: number): JSX.Element => {
    const selected = i === highlighted;
    const el = (
      <Row
        key={r.id}
        r={r}
        theme={T}
        locked={!!locked}
        hovered={!stale && hoveredId === r.id}
        stale={stale}
        resultIndex={searching ? i : undefined}
        selected={selected}
        onPoint={hits.length && !selected ? () => setHi(i) : undefined}
        style={schedule ? { ...rowStyle(r, selected), ...pinned, width: undefined, flex: 1, minWidth: 0 } : { ...rowStyle(r, selected), ...pinned }}
        tokens={tokens}
        onHover={setHoveredId}
        onSelect={(id) => onSelect(id)}
        onActivate={(id) => onActivate(id)}
        onRowContextMenu={onRowContextMenu}
      />
    );
    if (!schedule) return el;
    const inSchedule = schedule.scheduledIds.has(r.id);
    return (
      <div key={r.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '2px' }} data-song-row-wrap>
        {el}
        <button
          style={addSlotStyle(inSchedule)}
          data-add-to-schedule={r.id}
          aria-label={inSchedule ? `${r.title} is in the schedule` : `Add ${r.title} to the schedule`}
          title={inSchedule ? 'In the schedule' : 'Add to the schedule'}
          disabled={inSchedule || stale}
          onClick={() => schedule.onAdd(r.id)}
        >
          {inSchedule ? '✓' : '+'}
        </button>
      </div>
    );
  };

  const anyKey = schedRows.some((r) => !!r.musicKey) || (schedule?.offScheduleRows ?? []).some((r) => !!r.musicKey);
  const compactRowStyle = (r: SongRow, selected = false): CSSProperties => rowStyle(r, selected, true);
  // The row's place in the set. Not a RowNumber: on Songs the digits are Verse 1 to 9, so
  // this must not look like the key that clicks the row, and it numbers every row.
  const positionStyle: CSSProperties = {
    width: '16px',
    flexShrink: 0,
    textAlign: 'right',
    fontSize: TYPE.meta,
    fontVariantNumeric: 'tabular-nums',
    color: T.faint
  };
  const offScheduleRow = (r: SongRow): JSX.Element => (
    <Row
      key={r.id}
      r={r}
      theme={T}
      locked={!!locked}
      hovered={false}
      style={compactRowStyle(r)}
      tokens={tokens}
      onHover={() => {}}
      onSelect={(id) => onSelect(id)}
      onActivate={(id) => onActivate(id)}
      onRowContextMenu={onRowContextMenu}
      lead={<span style={positionStyle} />}
      compact
      hideKey={!anyKey}
    />
  );

  const scheduleRow = (r: ScheduledSongRow, i: number): JSX.Element => (
    <div key={r.rowId} style={{ position: 'relative' }}>
      {dropGap === i && <div data-drop-line style={dropLineStyle('top')} />}
      {dropGap === schedRows.length && i === schedRows.length - 1 && <div data-drop-line style={dropLineStyle('bottom')} />}
      <Row
        r={r}
        theme={T}
        locked={!!locked}
        hovered={hoveredId === `schedule:${r.rowId}`}
        style={{ ...compactRowStyle(r, r.isSelected), opacity: drag?.rowId === r.rowId ? 0.4 : 1 }}
        compact
        hideKey={!anyKey}
        dimTitle={r.isSung}
        tokens={tokens}
        onHover={(id) => setHoveredId(id === null ? null : `schedule:${r.rowId}`)}
        onSelect={(_id, e) => schedule?.onRowClick(r.rowId, e)}
        onActivate={(_id, e) => schedule?.onRowDoubleClick(r.rowId, e)}
        onRowContextMenu={(_id, e) => schedule?.onRowContextMenu(r.rowId, e)}
        lead={<span style={positionStyle}>{i + 1}</span>}
        scheduleRowId={r.rowId}
        selected={r.isSelected}
        // No dragging while a song is live: a click that travels a few pixels mid-service
        // must queue the song, not reorder the set. Move up / Move down still work.
        onDragStart={locked ? undefined : () => setDrag({ rowId: r.rowId, gap: null })}
        onDragEnd={locked ? undefined : () => setDrag(null)}
      />
    </div>
  );

  // While a query is typed the list is the search alone, as on the Scripture track:
  // clearing the field (Escape) brings back the tab the operator was on. An empty library
  // has nothing to schedule, so its invitation shows on either tab.
  const showSchedule = !!schedule && !q.trim() && tab === 'schedule' && !libraryEmpty;
  const hasToast = !!schedule?.undo;

  // A set longer than the rail scrolls itself so the song that is queued (or, with nothing
  // queued, live or cued) is in view: `nearest`, so a row already visible never moves.
  const scheduleListRef = useRef<HTMLDivElement | null>(null);
  const setWinEl = win.setEl;
  const setListEl = useCallback(
    (el: HTMLDivElement | null): void => {
      scheduleListRef.current = el;
      setWinEl(el);
    },
    [setWinEl]
  );
  // A new query starts at its best hit even after scrolling a long library.
  useEffect(() => {
    if (q.trim() && !stale) scheduleListRef.current?.scrollTo?.({ top: 0 });
  }, [q, field, stale]);
  const followRow = schedRows.find((r) => r.isArmed) ?? schedRows.find((r) => r.isLive) ?? schedRows.find((r) => r.isActive);
  const followRowId = followRow?.rowId ?? null;
  // `hasToast` is a dep because the toast takes its height from the list: a followed row at
  // the bottom would otherwise sit half under it for five seconds.
  useEffect(() => {
    if (!showSchedule || !followRowId) return;
    const el = scheduleListRef.current?.querySelector<HTMLElement>(`[data-song-schedule-row="${followRowId}"]`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [showSchedule, followRowId, hasToast]);
  // The song just added wins once: declared after the follow so it has the last word when
  // both run in one commit (clearing the search after Mod+Enter).
  const revealRowId = schedule?.revealRowId ?? null;
  useEffect(() => {
    if (!showSchedule || !revealRowId) return;
    const el = scheduleListRef.current?.querySelector<HTMLElement>(`[data-song-schedule-row="${revealRowId}"]`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [showSchedule, revealRowId]);

  const railTabStyle = (active: boolean): CSSProperties => ({
    // TrackTabs' geometry: the page-level switch, a size up from the search-field pills
    // under it, which go neutral while it is here so the rail has one amber switch.
    flex: 1,
    minWidth: 0,
    height: '34px',
    borderRadius: RADIUS.md,
    fontSize: TYPE.body,
    fontWeight: active ? 700 : 600,
    color: active ? T.accentInk : T.dim,
    background: active ? T.accent : 'transparent',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    whiteSpace: 'nowrap',
    overflow: 'hidden'
  });
  // Drag and drop is decided for the whole scroll box, so a drop in the empty space under
  // the last row still lands at the end (see PreServiceMode's rail for the shape).
  const onListDragOver = (e: ReactDragEvent<HTMLDivElement>): void => {
    if (!drag) return;
    e.preventDefault();
    const els = e.currentTarget.querySelectorAll<HTMLElement>('[data-song-schedule-row]');
    let gap = els.length;
    for (let k = 0; k < els.length; k++) {
      const box = els[k].getBoundingClientRect();
      if (e.clientY < box.top + box.height / 2) {
        gap = k;
        break;
      }
    }
    setDrag((d) => (d && d.gap !== gap ? { ...d, gap } : d));
  };

  return (
    <div style={opRailStyle} inert={blocked} data-tour="songs-rail">
      <div style={{ padding: '13px 13px 9px', flexShrink: 0 }}>
        {hasTabs ? (
          // The two lists of the page, one at a time, so a long set has the rail to itself.
          // Left out for an empty library: both tabs would show the same invitation. Dimmed
          // while a search is typed: the list is the results then, not either tab.
          <div role="tablist" aria-label="Songs" style={{ display: 'flex', gap: '4px', background: T.panel2, padding: '4px', borderRadius: RADIUS.lg, marginBottom: '9px', opacity: q.trim() ? 0.5 : 1 }} data-rail-tabs>
            {RAIL_TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                data-rail-tab={t.id}
                style={railTabStyle(tab === t.id)}
                onClick={() => setTab(t.id)}
              >
                {t.label}
                {t.id === 'schedule' && (
                  // Always there, two digits wide, so the label never shifts as songs go in.
                  <span data-schedule-count style={{ fontFamily: MONO, fontSize: TYPE.meta, fontVariantNumeric: 'tabular-nums', minWidth: '2ch', textAlign: 'left' }}>
                    {schedRows.length || ''}
                  </span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '9px' }}>
            <span
              data-rail-eyebrow-dot
              style={{ width: '5px', height: '5px', borderRadius: RADIUS.round, background: T.accent, display: 'inline-block' }}
            />
            <span style={{ fontSize: TYPE.caps, letterSpacing: '0.12em', color: T.faint, fontWeight: 600 }}>SONG LIBRARY</span>
          </div>
        )}
        <div data-field style={opSearchBoxStyle}>
          <span style={{ display: 'inline-flex', opacity: 0.5 }}>
            <SearchIcon size={15} />
          </span>
          <input
            ref={inputRef}
            style={{ flex: 1, minWidth: 0, fontSize: TYPE.body }}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onSearchKeyDown}
            placeholder={placeholder}
          />
          {!!q && (
            <button style={{ fontSize: TYPE.small, color: T.dim, padding: '4px' }} onClick={() => setQ('')}>
              ✕
            </button>
          )}
        </div>
        <div style={songFieldWrapStyle}>
          {FIELD_TABS.map((ft) => (
            <button key={ft.id} style={fieldTabStyle(field === ft.id)} onClick={() => setField(ft.id)}>
              {ft.label}
            </button>
          ))}
        </div>
        <button style={addChipStyle} onClick={onAddSong}>
          {q.trim() ? `+ Add “${q.trim()}” as a new song` : '+ Add a song'}
        </button>
        {/* A library chore, so it steps aside while the set has the rail. */}
        {onFillKeys && !showSchedule && (
          <button style={fillKeysRowStyle} onClick={onFillKeys} data-fill-keys>
            Fill in song keys
          </button>
        )}
      </div>
      {showSchedule && schedule && (
        // Pinned above the scroll box, like the Scripture schedule's: Clear all and the
        // label never scroll away with a long set.
        <div style={{ flexShrink: 0, padding: '0 13px 6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: '26px' }}>
            <span style={listLabelStyle} title={SONG_SCHEDULE_HINT}>
              SONG SCHEDULE
            </span>
            {schedRows.length > 0 && (
              <DangerGhostButton
                label="Clear all"
                onClick={schedule.onClearAll}
                title="Delete every song from the schedule (undo for five seconds)"
              />
            )}
          </div>
          <RailHint theme={T} text={SONG_SCHEDULE_HINT} rows={schedRows.length} style={{ paddingTop: '6px' }} />
        </div>
      )}
      <div
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 8px 10px' }}
        data-song-list
        aria-busy={stale}
        ref={setListEl}
        onScroll={win.onScroll}
        onDragOver={onListDragOver}
        onDragLeave={(e) => {
          // Off the list altogether: no line left pointing at a drop that will not happen.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag((d) => (d ? { ...d, gap: null } : d));
        }}
        onDrop={(e) => {
          if (!drag) return;
          e.preventDefault();
          finishDrag();
        }}
      >
        {showSchedule && schedule && (
          <>
            {schedRows.length > 0 ? (
              <div data-song-schedule>{schedRows.map(scheduleRow)}</div>
            ) : (
              <ListEmpty>
                No songs in the schedule yet. Search for a song, or open the <b>Library</b> tab, and
                add it with <b>+</b>.
              </ListEmpty>
            )}
            {schedule.offScheduleRows.length > 0 && (
              <>
                <div style={{ ...listHeadingStyle(T), paddingTop: '12px' }}>NOT IN THE SCHEDULE</div>
                <div data-off-schedule>{schedule.offScheduleRows.map(offScheduleRow)}</div>
              </>
            )}
          </>
        )}
        {showInvite && (
          // An empty library is the one time import belongs on the rail: it is the first
          // thing a church moving from another program does, so the list's own empty state
          // carries the button. Once there are songs it lives in Settings → Songs.
          <ListEmpty>
            No songs yet. Add one with <b>+ Add a song</b>, or bring your library over from
            another program.
            <button style={inviteImportStyle} onClick={onImportSongs} data-invite-import>
              + Import a song library
            </button>
          </ListEmpty>
        )}
        {!showSchedule && !windowed && rows.map(row)}
        {!showSchedule && windowed && (
          <>
            {win.topPad > 0 && <div aria-hidden style={{ height: `${win.topPad}px` }} />}
            {rows.slice(win.start, win.end).map(row)}
            {win.bottomPad > 0 && <div aria-hidden style={{ height: `${win.bottomPad}px` }} />}
          </>
        )}
        {hasMore && (
          <div style={{ padding: '8px 10px', color: T.faint, fontSize: TYPE.small, textAlign: 'center', textWrap: 'balance' }}>
            More songs match. Another word will narrow it.
          </div>
        )}
        {!!secondaryRows.length && (
          <>
            <div style={listHeadingStyle(T)}>ALSO IN LYRICS</div>
            <div style={{ opacity: 0.72 }}>{secondaryRows.map((r, i) => row(r, rows.length + i))}</div>
          </>
        )}
        {noResults && <div style={{ padding: '14px 8px', color: T.faint, fontSize: TYPE.small, lineHeight: 1.5 }}>{emptyText}</div>}
      </div>
      {schedule?.undo && <UndoToast label={schedule.undo.label} message={schedule.undo.message} onUndo={schedule.undo.onUndo} />}
    </div>
  );
}
