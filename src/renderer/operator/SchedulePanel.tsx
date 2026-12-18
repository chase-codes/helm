import { TYPE } from './scale';
import { type CSSProperties, type JSX, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import type { Theme } from '../../shared/theme';
import type { RefGhost } from '../../shared/scripture/refBuilder';
import { TrackTabs } from './TrackTabs';
import { UndoToast } from './UndoToast';
import { DangerGhostButton } from './DangerGhostButton';
import { ListEmpty } from './ListEmpty';
import { ScriptureSearchResults, type ScriptureSearchState } from './ScriptureSearchResults';
import { ScheduleRow as ScheduleListRow } from './ListRow';
import { listScrollStyle } from './listRows';
import { railHint } from './railHints';
import { RailHint } from './RailHint';
import { railAddStyle, railSecondaryStyle } from './controls';
import { ScriptureEntry } from './ScriptureEntry';

import type { SermonTrack } from '../../shared/presentation/screenOwner';

export type { SermonTrack };

/** Decision 3: a schedule click only cues, so the hint has no follow clause. */
export const SCHEDULE_HINT = railHint('reading', { follows: false, range: 'select a range' });

export interface ScheduleRow {
  id: string;
  title: string;
  meta: string;
  isCurrent: boolean;
  isSelected: boolean;
  /** The reading holds the verse on the audience screen (rule 1: red ring + LIVE). */
  isLive: boolean;
  /** Lined up behind the live reading by a click while scripture is live (decision 3). */
  isQueued: boolean;
  onClick: (e: ReactMouseEvent) => void;
  /** Double-click: take this reading's first verse live (#58). Receives the event so
   * the caller can ignore shift-double-clicks — two quick shift-clicks are range
   * selection (#61), not a request to take the screen. */
  onDoubleClick: (e: ReactMouseEvent) => void;
  onContextMenu: (e: ReactMouseEvent) => void;
}

export interface SchedulePanelProps {
  theme: Theme;
  width: number;
  track: SermonTrack;
  setTrack: (t: SermonTrack) => void;
  value: string;
  onEntryChange: (v: string) => void;
  onEntryKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  /** Book-name completion preview for the entry field (see ScriptureEntry). */
  ghost?: RefGhost | null;
  canAdd: boolean;
  addLabel: string;
  onAdd: () => void;
  rows: ScheduleRow[];
  undo?: { label: string; onUndo: () => void };
  /** Clear-schedule control; the button renders only when the schedule is non-empty.
   * Destructive but recoverable — the caller routes it through the same removeMany +
   * undo-toast path as row deletes, so there is no confirmation dialog. It gets a real
   * button footprint (DangerGhostButton) rather than the 10px text link it used to be:
   * the most destructive in-service action must not also be the smallest target (#86). */
  onClearAll?: () => void;
  /** Lets SermonMode focus the reading entry (scripture-lookup hotkey, '/'). */
  entryRef?: RefObject<HTMLInputElement | null>;
  /** Non-null while the entry is a text search (refBuilder `search` stage): the schedule
   * header/list are replaced by the results rail; the entry and `+ Add` stay. */
  search?: ScriptureSearchState | null;
  /** Opens the notes import (`+ Import notes`): paste the pastor's notes or choose a file,
   * and review the verses and quotes before they are filed. */
  onImportNotes?: () => void;
  /** After a notes import: "Added 9 verses and 3 quotes", with Undo for five seconds. */
  notice?: { message: string; onUndo: () => void };
}

export const IMPORT_NOTES_LABEL = '+ Import notes';
export const IMPORT_NOTES_TIP = "Paste the pastor's notes or choose a file: Helm lists the verses and quotes to add";

/** Left rail: track switcher + (Scripture only, for now) the add-reading input and
 * the reading schedule. Message/Slides tabs are selectable but render no content here
 * — SermonMode swaps the whole center+right area for a placeholder while they're active. */
export function SchedulePanel({
  theme: T,
  width,
  track,
  setTrack,
  value,
  onEntryChange,
  onEntryKeyDown,
  ghost,
  canAdd,
  addLabel,
  onAdd,
  rows,
  undo,
  onClearAll,
  entryRef,
  search,
  onImportNotes,
  notice
}: SchedulePanelProps): JSX.Element {
  const panelStyle: CSSProperties = { width: `${width}px`, flexShrink: 0, background: T.panel, display: 'flex', flexDirection: 'column', minHeight: 0 };
  const schedAddStyle: CSSProperties = { ...railAddStyle(T.scripture), marginTop: '8px' };

  return (
    <div style={panelStyle} data-tour="scripture-rail">
      <div style={{ padding: '12px 12px 10px', flexShrink: 0 }}>
        <TrackTabs theme={T} track={track} setTrack={setTrack} />
      </div>

      {track === 'scripture' && (
        <>
          <div style={{ padding: '0 12px 10px', flexShrink: 0 }}>
            <ScriptureEntry
              theme={T}
              accent={T.scripture}
              value={value}
              onChange={onEntryChange}
              onKeyDown={onEntryKeyDown}
              ghost={ghost}
              inputRef={entryRef}
              placeholder="Add verse — John 3:16, or search a word"
            />
            {canAdd && (
              <button style={schedAddStyle} onClick={onAdd}>
                {addLabel}
              </button>
            )}
            {onImportNotes && (
              <button
                style={{ ...railSecondaryStyle(T), marginTop: '6px' }}
                title={IMPORT_NOTES_TIP}
                onClick={onImportNotes}
              >
                {IMPORT_NOTES_LABEL}
              </button>
            )}
          </div>
          {search ? (
            <ScriptureSearchResults theme={T} search={search} />
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px 8px', flexShrink: 0 }}>
                <span title={SCHEDULE_HINT} style={{ fontSize: TYPE.caps, letterSpacing: '0.1em', color: T.faint, fontWeight: 600 }}>
                  SCRIPTURE SCHEDULE
                </span>
                {onClearAll && rows.length > 0 && (
                  <DangerGhostButton
                    label="Clear all"
                    onClick={onClearAll}
                    title="Delete every verse (undo for five seconds)"
                  />
                )}
              </div>
              <RailHint theme={T} text={SCHEDULE_HINT} rows={rows.length} style={{ padding: '0 14px 8px' }} />
              <div style={listScrollStyle()}>
                {rows.length === 0 && (
                  <ListEmpty>
                    No verses yet — enter a reference above and add it with <b>+ Add</b>.
                  </ListEmpty>
                )}
                {rows.map((r, i) => (
                  <ScheduleListRow
                    key={r.id}
                    theme={T}
                    accent={T.scripture}
                    n={i + 1}
                    title={r.title}
                    meta={r.meta}
                    live={r.isLive}
                    queued={r.isQueued}
                    current={r.isCurrent}
                    selected={r.isSelected}
                    onClick={r.onClick}
                    onDoubleClick={r.onDoubleClick}
                    onContextMenu={r.onContextMenu}
                    attrs={{ 'data-schedule-row': r.id }}
                  />
                ))}
              </div>
            </>
          )}

          {undo && <UndoToast label={undo.label} onUndo={undo.onUndo} accent={T.scripture} />}
          {notice && !undo && (
            <UndoToast label="" message={notice.message} onUndo={notice.onUndo} accent={T.scripture} />
          )}
        </>
      )}
    </div>
  );
}
