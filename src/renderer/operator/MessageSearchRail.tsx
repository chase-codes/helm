import { useState, type CSSProperties, type JSX, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type Ref } from 'react';
import type { Theme } from '../../shared/theme';
import { norm } from '../../shared/search/fuzzy';
import { ListEmpty } from './ListEmpty';
import { DangerGhostButton } from './DangerGhostButton';
import { UndoToast } from './UndoToast';
import { MONO } from '../shared/fonts';
import { scheduleRowStyle } from './railTint';
import { QueuedBadge, RowStateMark } from './StateBadge';
import { RowNumber } from './RowNumber';
import { focusRing } from './interactionVars';

export interface MsgScheduleRow {
  id: string;
  title: string;
  meta: string;
  isCurrent: boolean;
  /** In the delete-selection (#90) — distinct from `isCurrent`, which is the cued quote. */
  isSelected: boolean;
  /** The quote holds the audience screen (rule 1: red ring + LIVE). */
  isLive: boolean;
  /** Lined up behind the live quote (decision 7). */
  isQueued: boolean;
  /** Receives the event so the caller can branch on shiftKey for range selection. */
  onClick: (e: ReactMouseEvent) => void;
  /** Double-click: take this row's quote live (#58). */
  onDoubleClick: (e: ReactMouseEvent) => void;
  onContextMenu: (e: ReactMouseEvent) => void;
}
export interface MsgTapeRow {
  id: string;
  title: string;
  meta: string;
  onClick: () => void;
  /** Double-click: take this row's quote live (#58). */
  onDoubleClick: () => void;
}
export interface MsgQuoteRow {
  id: string;
  title: string;
  /** The tape's number ("58-0928E"), shown beside the title when the search spans tapes:
   * operators know a sermon by its date as much as by its name. */
  tapeNo?: string;
  preview: string;
  /** The preview as runs, the words the query matched marked: when given it is rendered
   * instead of `preview`, with the hits in bold (as the Scripture results do). */
  previewSegs?: { text: string; hit: boolean }[];
  /** Lined up behind the live quote of the same tape; Go live takes it. */
  isQueued?: boolean;
  /** Already the cued quote: Enter on it takes it live instead of cueing it again. */
  isCued?: boolean;
  onClick: () => void;
  /** Double-click: take this row's quote live (#58). */
  onDoubleClick: () => void;
}

export interface MessageSearchRailProps {
  theme: Theme;
  q: string;
  onQChange: (q: string) => void;
  /** Chip label when scoped to a tape (its title), else null — drives the `›` vs chip
   * chrome in the search box (Lectern.pretty.html:210-218). */
  scopeLabel: string | null;
  onClearScope: () => void;
  tapeRows: MsgTapeRow[];
  quoteRows: MsgQuoteRow[];
  scheduleRows: MsgScheduleRow[];
  /** Slot for Task 12's tape player card — rendered as-is at the bottom of the rail,
   * omitted entirely when null (this task has no player yet). */
  tapePlayer: JSX.Element | null;
  /** "Deleted …" bar with Undo for a quote-schedule delete (#86); same 5s grammar as the
   * scripture and media rails. */
  undo?: { label: string; onUndo: () => void };
  /** False when no tapes are installed at all — the empty schedule then points at the
   * import rather than at a search box that can't match anything (#88). */
  hasTapes: boolean;
  /** Opens Settings, where message import lives — the affordance the empty state names. */
  onImportMessages: () => void;
  /** The quote schedule's add chip: files the cued paragraph, as Scripture's `+ Add <ref>`
   * files the cued verse. Null while no tape is loaded. `planned` ghosts it in place (same
   * footprint, rule 5) when that paragraph is already in the schedule. */
  add?: { label: string; onAdd: () => void; planned: boolean } | null;
  /** Clear-schedule control (#86), same as Scripture's: renders only with rows, and the
   * caller routes it through the same removeMany + undo as a row delete. */
  onClearAll?: () => void;
  /** The search input, so the page's `/` key can focus it (grammar rule 9). */
  inputRef?: Ref<HTMLInputElement>;
  /** The rows on screen answer an earlier query (the new one is still on its way): Enter
   * and the arrows wait, so a fast Enter can never act on the last query's top row. */
  stale?: boolean;
  /** Identifies the query the rows were fetched for; the highlight resets when it changes. */
  resultsFor?: string;
}

/** The one line that teaches the results' keys while they are up (docs/ux-vocabulary.md). */
export const RESULT_KEYS_HINT = '↑ ↓ move · Enter cues · again goes live';

/** Body of the Message track's left rail: scope chip + search box, TAPES/QUOTES search
 * results (or the QUOTE SCHEDULE list when the box is empty), and the tape-player slot.
 * Rendered beneath TrackTabs inside MessageMode's single rail panel (no panel chrome
 * of its own — MessageMode owns that, matching SchedulePanel's shape for the other
 * tracks). Ported character-exact from Lectern.pretty.html:207-281 / 1294-1313. */
export function MessageSearchRail({
  theme: T,
  q,
  onQChange,
  scopeLabel,
  onClearScope,
  tapeRows,
  quoteRows,
  scheduleRows,
  tapePlayer,
  undo,
  hasTapes,
  onImportMessages,
  add,
  onClearAll,
  inputRef,
  stale = false,
  resultsFor
}: MessageSearchRailProps): JSX.Element {
  const schedInputStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '9px',
    height: '42px',
    padding: '0 12px',
    background: T.inputBg,
    borderRadius: '10px',
    boxShadow: `inset 0 0 0 1px ${T.border}`
  };
  const msgChipStyle: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    height: '24px',
    padding: '0 8px',
    borderRadius: '7px',
    background: `${T.message}22`,
    color: T.message,
    fontSize: '11px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    maxWidth: '120px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    flexShrink: 0,
    cursor: 'pointer'
  };
  const sectionHeaderStyle = (padding: string): CSSProperties => ({ fontSize: '10px', letterSpacing: '0.1em', color: T.faint, fontWeight: 600, padding, flexShrink: 0 });
  const scrollWrapStyle: CSSProperties = { flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 10px 12px', display: 'flex', flexDirection: 'column', gap: '6px' };
  const tapeIconStyle: CSSProperties = {
    width: '28px',
    height: '28px',
    borderRadius: '8px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    fontSize: '13px',
    color: T.message,
    background: `${T.message}22`
  };
  const scheduleIconStyle: CSSProperties = { ...tapeIconStyle, fontSize: '14px' };
  const tapeRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '10px 11px', borderRadius: '11px', cursor: 'pointer', background: T.panel2, boxShadow: `inset 0 0 0 1px ${T.hairline}`, userSelect: 'none' };
  // Songs' import row: the secondary action under the add chip. The list header's right
  // slot is Clear all's, as on Scripture.
  const importRowStyle: CSSProperties = {
    width: '100%',
    height: '26px',
    marginTop: '5px',
    borderRadius: '8px',
    fontSize: '11.5px',
    fontWeight: 600,
    color: T.faint,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'transparent'
  };
  // Scripture's add chip (SchedulePanel's schedAddStyle) in the message colour.
  const addChipStyle = (planned: boolean): CSSProperties => ({
    width: '100%',
    height: '34px',
    marginTop: '8px',
    borderRadius: '9px',
    background: `${T.message}22`,
    color: T.message,
    fontSize: '12.5px',
    fontWeight: 600,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '0 10px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    opacity: planned ? 0.45 : 1,
    cursor: planned ? 'default' : 'pointer'
  });
  // The keyboard highlight wears the track-colour ring the Scripture results use; it is a
  // cursor over the results, not a cue, so it never tints the row.
  const hiRing = (on: boolean): string => (on ? `inset 0 0 0 1.5px ${T.message}` : `inset 0 0 0 1px ${T.hairline}`);
  const quoteRowStyle: CSSProperties = { display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: '11px', cursor: 'pointer', background: T.panel2, boxShadow: `inset 0 0 0 1px ${T.hairline}`, userSelect: 'none' };
  const quoteTitleStyle: CSSProperties = { fontWeight: 600, fontSize: '12.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
  const quotePreviewStyle: CSSProperties = {
    fontSize: '12px',
    lineHeight: 1.42,
    color: T.dim,
    display: '-webkit-box',
    // Three lines: enough of the paragraph around the matched words to tell it is the
    // right one before it is cued. Every row is the same height, matched or not (rule 5).
    WebkitLineClamp: 3,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    marginTop: '3px'
  };
  const rowTitleStyle: CSSProperties = { fontWeight: 600, fontSize: '13.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
  const tapeRowTitleStyle: CSSProperties = { ...rowTitleStyle, fontSize: '13px' };
  const rowMetaStyle: CSSProperties = { fontSize: '11px', color: T.faint, marginTop: '1px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
  const emptyStyle: CSSProperties = { padding: '12px 8px', color: T.faint, fontSize: '12.5px', lineHeight: 1.5 };

  const hasSearch = !!norm(q);
  const hasTapeMatches = hasSearch && tapeRows.length > 0;
  const hasQuoteMatches = hasSearch && quoteRows.length > 0;
  const searchEmpty = hasSearch && !hasTapeMatches && !hasQuoteMatches;
  const quotesHeader = scopeLabel ? 'QUOTES IN THIS TAPE' : 'QUOTES';
  const placeholder = scopeLabel ? 'Search within this tape…' : 'Search tapes & quotes…';

  // One highlight runs down the results as they are drawn: tapes, then quotes. It resets
  // when a new result set arrives (React's adjust-state-on-prop-change pattern, as
  // MessageMode does for the tape), and until an arrow or the pointer moves it, it rests on
  // the first QUOTE: the operator is after a quote, and the tape rows above it are one
  // ArrowUp away.
  const [hiRaw, setHiRaw] = useState<number | null>(null);
  const hiFor = resultsFor ?? `${scopeLabel ?? ''}\n${q}`;
  const [hiSeenFor, setHiSeenFor] = useState(hiFor);
  if (hiFor !== hiSeenFor) {
    setHiSeenFor(hiFor);
    setHiRaw(null);
  }
  const resultCount = hasSearch ? tapeRows.length + quoteRows.length : 0;
  const hiDefault = quoteRows.length ? tapeRows.length : 0;
  const hi = resultCount ? Math.max(0, Math.min(resultCount - 1, hiRaw ?? hiDefault)) : -1;
  const rowAt = (i: number): MsgTapeRow | MsgQuoteRow | undefined =>
    i < tapeRows.length ? tapeRows[i] : quoteRows[i - tapeRows.length];

  const onQKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    // Mod and Alt chords belong to the browser and the hotkey registry.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // While results are up, the arrows move the HIGHLIGHT and Enter acts on it, exactly as
    // in the Scripture entry: Enter is a click on the row (a tape scopes, a quote is cued or
    // queued), Shift+Enter is its double-click (take it live). Neither can black the
    // screen. The hands stay on the keyboard from typing to the quote being up.
    if (hasSearch && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      if (!resultCount || stale) return;
      const next = Math.max(0, Math.min(resultCount - 1, hi + (e.key === 'ArrowDown' ? 1 : -1)));
      setHiRaw(next);
      // Only the arrows scroll: a hover moves the highlight too, and scrolling a row out
      // from under the pointer would move it away from a click.
      document.querySelector(`[data-msg-result="${next}"]`)?.scrollIntoView?.({ block: 'nearest' });
      return;
    }
    if (hasSearch && e.key === 'Enter') {
      e.preventDefault();
      const row = stale ? undefined : rowAt(hi);
      if (!row) return;
      // Enter on the quote that is already cued or queued is the second half of the
      // gesture: it takes it. A plain click there would only re-cue, or un-queue it.
      const armed = 'preview' in row && (row.isCued || row.isQueued);
      if (e.shiftKey || armed) row.onDoubleClick();
      else row.onClick();
      return;
    }
    if (e.key === 'Backspace' && !q && scopeLabel) onClearScope();
    else if (e.key === 'Escape' && q) {
      // One key, one action, as in the Songs and Scripture boxes: a non-empty query consumes
      // the press (clear only); the next press reaches the page ladder, which blurs.
      e.stopPropagation();
      onQChange('');
    }
  };

  return (
    <>
      <div style={{ padding: '0 12px 10px', flexShrink: 0 }}>
        <div data-field style={{ ...schedInputStyle, ...focusRing(T.message) }}>
          {scopeLabel ? (
            <button style={msgChipStyle} onClick={onClearScope} title="Searching within this tape — click to search everything">
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{scopeLabel}</span>
              <span>&#10005;</span>
            </button>
          ) : (
            <span style={{ fontFamily: MONO, fontSize: '14px', color: T.message }}>&rsaquo;</span>
          )}
          <input
            ref={inputRef}
            style={{ flex: 1, fontSize: '13.5px', minWidth: 0 }}
            value={q}
            onChange={(e) => onQChange(e.target.value)}
            onKeyDown={onQKeyDown}
            placeholder={placeholder}
          />
        </div>
        {add && (
          <button
            style={addChipStyle(add.planned)}
            onClick={add.onAdd}
            disabled={add.planned}
            title={add.planned ? 'Already in the quote schedule' : undefined}
          >
            {add.label}
          </button>
        )}
        <button style={importRowStyle} onClick={onImportMessages}>
          + Import
        </button>
      </div>

      {hasSearch ? (
        <div style={scrollWrapStyle}>
          {resultCount > 0 && (
            <div style={{ fontSize: '11px', color: T.faint, padding: '0 4px 2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: 0 }}>
              {RESULT_KEYS_HINT}
            </div>
          )}
          {hasTapeMatches && (
            <>
              <div style={sectionHeaderStyle('2px 4px 2px')}>TAPES — SELECT TO SEARCH WITHIN</div>
              {tapeRows.map((t, i) => (
                <button
                  key={t.id}
                  style={{ ...tapeRowStyle, boxShadow: hiRing(hi === i) }}
                  data-msg-result={i}
                  data-highlighted={hi === i || undefined}
                  // Move, not enter: results that render or scroll under a resting pointer
                  // must not take the highlight away from the keyboard.
                  onMouseMove={() => hi !== i && setHiRaw(i)}
                  onClick={t.onClick}
                  onDoubleClick={t.onDoubleClick}
                >
                  <div style={tapeIconStyle}>&#9656;</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={tapeRowTitleStyle}>{t.title}</div>
                    <div style={rowMetaStyle}>{t.meta}</div>
                  </div>
                </button>
              ))}
            </>
          )}
          {hasQuoteMatches && (
            <>
              <div style={sectionHeaderStyle('6px 4px 2px')}>{quotesHeader}</div>
              {quoteRows.map((r, qi) => {
                const i = tapeRows.length + qi;
                return (
                  <button
                    key={r.id}
                    style={{ ...quoteRowStyle, boxShadow: hiRing(hi === i) }}
                    data-msg-result={i}
                    data-highlighted={hi === i || undefined}
                    onMouseMove={() => hi !== i && setHiRaw(i)}
                    onClick={r.onClick}
                    onDoubleClick={r.onDoubleClick}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{ ...quoteTitleStyle, flex: 1, minWidth: 0 }} title={r.title}>{r.title}</div>
                      {r.tapeNo && <span style={{ fontFamily: MONO, fontSize: '10.5px', color: T.faint, flexShrink: 0, whiteSpace: 'nowrap' }}>{r.tapeNo}</span>}
                      {r.isQueued && <QueuedBadge accent={T.message} />}
                    </div>
                    <div style={quotePreviewStyle}>
                      {r.previewSegs
                        ? r.previewSegs.map((seg, k) =>
                            seg.hit ? (
                              <b key={k} data-hit style={{ color: T.text, fontWeight: 700 }}>
                                {seg.text}
                              </b>
                            ) : (
                              <span key={k}>{seg.text}</span>
                            )
                          )
                        : r.preview}
                    </div>
                  </button>
                );
              })}
            </>
          )}
          {searchEmpty && <div style={emptyStyle}>No matches — try fewer words, or clear the tape scope.</div>}
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px 8px', flexShrink: 0 }}>
            <div style={{ ...sectionHeaderStyle(''), minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title="Quote schedule">
              QUOTE SCHEDULE
            </div>
            {onClearAll && scheduleRows.length > 0 && (
              <DangerGhostButton
                label="Clear all"
                onClick={onClearAll}
                title="Delete every quote, undoable for five seconds"
              />
            )}
          </div>
          <div style={scrollWrapStyle}>
            {scheduleRows.length === 0 &&
              (hasTapes ? (
                // Names the chip at the top of the rail (#88), which files the cued paragraph.
                <ListEmpty>No quotes yet. Find one above or click a paragraph, then add it with <b>+ Add</b>.</ListEmpty>
              ) : (
                // Nothing installed at all: a search box the operator cannot make match
                // anything is not an invitation, so name what fills it instead (#88): the
                // tape install in Settings (the fixed message in ux-vocabulary.md), then the
                // + Import at the top of the rail for a single file.
                <ListEmpty>
                  No tapes yet. <b>Install the tapes</b> in Settings → Message, or bring one in with <b>+ Import</b>.
                </ListEmpty>
              ))}
            {scheduleRows.map((r, i) => (
              <button
                key={r.id}
                data-quote-row={r.id}
                data-selected={r.isSelected || undefined}
                style={scheduleRowStyle(T, T.message, { live: r.isLive, selected: r.isSelected, current: r.isCurrent })}
                onClick={r.onClick}
                onDoubleClick={r.onDoubleClick}
                onContextMenu={r.onContextMenu}
              >
                <RowNumber n={i + 1} color={T.faint} />
                <div style={scheduleIconStyle}>&#10077;</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={rowTitleStyle}>{r.title}</div>
                  <div style={rowMetaStyle}>{r.meta}</div>
                </div>
                <RowStateMark theme={T} accent={T.message} live={r.isLive} queued={r.isQueued} current={r.isCurrent} />
              </button>
            ))}
          </div>
        </>
      )}

      {undo && <UndoToast label={undo.label} onUndo={undo.onUndo} accent={T.message} />}
      {tapePlayer}
    </>
  );
}
