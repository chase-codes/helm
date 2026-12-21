import { RADIUS, TYPE } from './scale';
import { useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type Ref } from 'react';
import type { Theme } from '../../shared/theme';
import { norm } from '../../shared/search/fuzzy';
import { ListEmpty } from './ListEmpty';
import { railHint } from './railHints';
import { RailHint } from './RailHint';
import { DangerGhostButton } from './DangerGhostButton';
import { UndoToast } from './UndoToast';
import { MONO } from '../shared/fonts';
import { RowStateMark } from './StateBadge';
import { RowHits, ScheduleRow } from './ListRow';
import { listBodyStyle, listHeadingStyle, listMetaStyle, listRowStyle, listScrollStyle, listTitleStyle } from './listRows';
import { focusRing } from './interactionVars';
import { railAddStyle, railSecondaryStyle } from './controls';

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
  onClick: (pointer?: boolean) => void;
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
  isLive?: boolean;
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
  /** The input is clear. Keep the clicked tape in place until the pointer leaves it. */
  heldTape?: { id: string; release: () => void };
  blocked?: boolean;
  failed?: boolean;
  /** Identifies the query the rows were fetched for; the highlight resets when it changes. */
  resultsFor?: string;
}

/** The quote schedule's hint. A click never moves the screen here (the 2026-10-12 default),
 * so it has no follow clause, like the Scripture schedule's. */
export const QUOTE_SCHEDULE_HINT = railHint('quote', { follows: false, range: 'select a range' });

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
  tapeRows: allTapes,
  quoteRows,
  scheduleRows,
  undo,
  hasTapes,
  onImportMessages,
  add,
  onClearAll,
  inputRef,
  stale = false,
  heldTape,
  blocked = false,
  failed = false,
  resultsFor
}: MessageSearchRailProps): JSX.Element {
  const schedInputStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '9px',
    height: '42px',
    padding: '0 12px',
    background: T.inputBg,
    borderRadius: RADIUS.lg,
    boxShadow: `inset 0 0 0 1px ${T.border}`
  };
  const msgChipStyle: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    height: '24px',
    padding: '0 8px',
    borderRadius: RADIUS.sm,
    background: `${T.message}22`,
    color: T.message,
    fontSize: TYPE.meta,
    fontWeight: 600,
    whiteSpace: 'nowrap',
    maxWidth: '120px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    flexShrink: 0,
    cursor: 'pointer'
  };
  const sectionHeaderStyle = (padding: string): CSSProperties => ({ fontSize: TYPE.caps, letterSpacing: '0.1em', color: T.faint, fontWeight: 600, padding, flexShrink: 0 });
  // The secondary button under the add chip (controls.ts). The list header's right slot is
  // Clear all's, as on Scripture.
  const importRowStyle: CSSProperties = { ...railSecondaryStyle(T), marginTop: '6px' };
  // Scripture's add chip (SchedulePanel's schedAddStyle) in the message colour.
  const addChipStyle = (planned: boolean): CSSProperties => ({
    ...railAddStyle(T.message),
    marginTop: '8px',
    opacity: planned ? 0.45 : 1,
    cursor: planned ? 'default' : 'pointer'
  });
  // A result row is the one list row (listRows.ts). The keyboard highlight is its
  // `selected` tier: a cursor over the results, the same ring the Scripture results wear.
  const resultStyle = (on: boolean, current = false, queued = false, live = false): CSSProperties => {
    const style = listRowStyle(T, T.message, { live, selected: on, current, queued });
    if (live && on) style.boxShadow += `, inset 5px 0 0 ${T.message}`;
    return style;
  };
  const emptyStyle: CSSProperties = { padding: '12px 8px', color: T.faint, fontSize: TYPE.small, lineHeight: 1.5 };

  const hasSearch = !!norm(q);
  const showingResults = hasSearch || !!heldTape;
  // Common words can match hundreds of tapes. Leave the first quote within
  // reach and grow the tape list in pages only when asked.
  const [page, setPage] = useState<{ query: string; count: number; hadAdd?: boolean } | null>(null);
  if (page && !heldTape && page.query !== q) setPage(null);
  const tapeRows = allTapes.slice(0, page?.count ?? (quoteRows.length ? 3 : 12));
  const remaining = allTapes.length - tapeRows.length;
  const hasTapeMatches = showingResults && tapeRows.length > 0;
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
  const hiFor = `${resultsFor ?? scopeLabel ?? ''}\n${q}`;
  const [hiSeenFor, setHiSeenFor] = useState(hiFor);
  if (hiFor !== hiSeenFor) {
    setHiSeenFor(hiFor);
    setHiRaw(null);
  }
  const resultCount = showingResults ? tapeRows.length + quoteRows.length : 0;
  const hiDefault = quoteRows.length ? tapeRows.length : 0;
  const hi = heldTape
    ? tapeRows.findIndex((t) => t.id === heldTape.id)
    : resultCount ? Math.max(0, Math.min(resultCount - 1, hiRaw ?? hiDefault)) : -1;
  const rowAt = (i: number): MsgTapeRow | MsgQuoteRow | undefined =>
    i < tapeRows.length ? tapeRows[i] : quoteRows[i - tapeRows.length];

  const listRef = useRef<HTMLDivElement>(null);
  const focusAfterPage = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focusAfterPage.current === null) return;
    listRef.current?.querySelector<HTMLElement>(`[data-msg-result="${focusAfterPage.current}"]`)?.focus();
    focusAfterPage.current = null;
  }, [page]);
  const showMore = (): void => {
    focusAfterPage.current = tapeRows.length;
    setHiRaw(tapeRows.length);
    setPage({ query: q, count: tapeRows.length + 12 });
  };
  // Reset a scrolled list for the next query. A scope click must never move a tape
  // button between the two clicks of a double click.
  useLayoutEffect(() => {
    if (!heldTape && listRef.current) listRef.current.scrollTop = 0;
  }, [q, heldTape]);
  const resultBlocked = blocked || stale;
  // A result button can also have focus after a click or Tab. Don't let Enter on
  // that button bubble up to the page's Go live handler for a different cue.
  const onResultKey = (e: KeyboardEvent, index: number): void => {
    if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (resultBlocked || !resultCount || e.nativeEvent.isComposing) return;
    if (e.key !== 'Enter') {
      const next = Math.max(0, Math.min(resultCount - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
      setHiRaw(next);
      const target = listRef.current?.querySelector<HTMLElement>(`[data-msg-result="${next}"]`);
      if (e.currentTarget.tagName === 'BUTTON') target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: 'nearest' });
      return;
    }
    if (e.repeat) return;
    const row = rowAt(index);
    if (!row) return;
    const armed = 'preview' in row && (row.isCued || row.isQueued);
    if (e.shiftKey || armed) row.onDoubleClick();
    else row.onClick();
  };
  // Native buttons own Enter. Let the browser click them, but keep
  // the page shortcut from taking an unrelated cue in the same gesture.
  const onControlKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.stopPropagation();
      if (e.repeat || blocked || e.nativeEvent.isComposing) e.preventDefault();
    }
  };
  const onQKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    heldTape?.release();
    // Mod and Alt chords belong to the browser and the hotkey registry.
    if (blocked || e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    // While results are up, the arrows move the HIGHLIGHT and Enter acts on it, exactly as
    // in the Scripture entry: Enter is a click on the row (a tape scopes, a quote is cued or
    // queued), Shift+Enter is its double-click (take it live). Neither can black the
    // screen. The hands stay on the keyboard from typing to the quote being up.
    if (hasSearch) onResultKey(e, hi);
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
            <button onKeyDown={onControlKey} style={msgChipStyle} onClick={onClearScope} title={`${scopeLabel} — click to search everything`}>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{scopeLabel}</span>
              <span>&#10005;</span>
            </button>
          ) : (
            <span style={{ fontFamily: MONO, fontSize: TYPE.lead, color: T.message }}>&rsaquo;</span>
          )}
          <input
            ref={inputRef}
            style={{ flex: 1, fontSize: TYPE.body, minWidth: 0 }}
            value={q}
            onChange={(e) => onQChange(e.target.value)}
            onKeyDown={onQKeyDown}
            placeholder={placeholder}
          />
        </div>
        {/* Loading a new tape can briefly remove Add. Hold its footprint too (#58). */}
        {heldTape && page?.hadAdd && !add && <div style={{ ...addChipStyle(true), visibility: 'hidden' }} />}
        {add && (!heldTape || page?.hadAdd) && (
          <button
            onKeyDown={onControlKey}
            style={addChipStyle(add.planned)}
            onClick={add.onAdd}
            disabled={add.planned}
            title={add.planned ? 'Already in the quote schedule' : undefined}
          >
            {add.label}
          </button>
        )}
        <button onKeyDown={onControlKey} style={importRowStyle} onClick={onImportMessages}>
          + Import
        </button>
      </div>

      {showingResults ? (
        <div ref={listRef} style={{ ...listScrollStyle(), scrollbarGutter: 'stable' }} aria-busy={stale}>
          {resultCount > 0 && (
            <div style={{ fontSize: TYPE.meta, color: T.faint, padding: '0 4px 2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: 0 }}>
              {heldTape ? placeholder : stale ? 'Searching…' : RESULT_KEYS_HINT}
            </div>
          )}
          {hasTapeMatches && (
            <>
              <div style={listHeadingStyle(T)}>TAPES — SELECT TO SEARCH WITHIN</div>
              {tapeRows.map((t, i) => (
                <button
                  key={t.id}
                  style={resultStyle(hi === i)}
                  data-msg-result={i}
                  data-highlighted={hi === i || undefined}
                  // Move, not enter: results that render or scroll under a resting pointer
                  // must not take the highlight away from the keyboard.
                  disabled={resultBlocked}
                  onMouseMove={() => !resultBlocked && hi !== i && setHiRaw(i)}
                  onKeyDown={(e) => onResultKey(e, i)}
                  onMouseLeave={heldTape?.id === t.id ? heldTape.release : undefined}
                  onClick={resultBlocked ? undefined : (e) => {
                    // Non-pointer activations have no mouseleave to release a held row.
                    const pointer = e.detail > 0;
                    if (pointer && !heldTape) setPage({ query: q, count: tapeRows.length, hadAdd: !!add });
                    t.onClick(pointer);
                  }}
                  onDoubleClick={resultBlocked ? undefined : t.onDoubleClick}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={listTitleStyle(T)}>{t.title}</div>
                    <div style={listMetaStyle(T)}>{t.meta}</div>
                  </div>
                </button>
              ))}
              {/* Dropping the old quotes must not clamp scrollTop under a late tape. */}
              {heldTape && <div aria-hidden style={{ flex: '0 0 100%' }} />}
              {!heldTape && remaining > 0 && (
                <button
                  style={railSecondaryStyle(T)}
                  disabled={resultBlocked}
                  onClick={showMore}
                  onKeyDown={onControlKey}
                >
                  Show more tapes ({remaining})
                </button>
              )}
            </>
          )}
          {hasQuoteMatches && (
            <>
              <div style={listHeadingStyle(T)}>{quotesHeader}</div>
              {quoteRows.map((r, qi) => {
                const i = tapeRows.length + qi;
                return (
                  <button
                    key={r.id}
                    style={resultStyle(hi === i, r.isCued, r.isQueued, r.isLive)}
                    data-msg-result={i}
                    data-highlighted={hi === i || undefined}
                    disabled={resultBlocked}
                    onMouseMove={() => !resultBlocked && hi !== i && setHiRaw(i)}
                    onKeyDown={(e) => onResultKey(e, i)}
                    onClick={resultBlocked ? undefined : r.onClick}
                    onDoubleClick={resultBlocked ? undefined : r.onDoubleClick}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{ ...listTitleStyle(T), flex: 1, minWidth: 0 }} title={r.title}>{r.title}</div>
                        {r.tapeNo && <span style={{ fontFamily: MONO, fontSize: TYPE.meta, color: T.faint, flexShrink: 0, whiteSpace: 'nowrap' }}>{r.tapeNo}</span>}
                        {/* The state word a song row wears, on the title line so the three
                            lines under it keep the row's whole width. */}
                        <RowStateMark theme={T} accent={T.message} live={!!r.isLive} queued={!!r.isQueued} current={!!r.isCued} />
                      </div>
                      {/* Three lines: enough of the paragraph around the matched words to tell
                          it is the right one before it is cued. */}
                      <div style={listBodyStyle(T, 3)}>
                        {r.previewSegs ? <RowHits theme={T} segs={r.previewSegs} /> : r.preview}
                      </div>
                    </div>
                  </button>
                );
              })}
            </>
          )}
          {searchEmpty && <div style={emptyStyle} role="status">
            {stale ? 'Searching…' : failed ? 'Search unavailable. Edit the search to try again.' : 'No matches — try fewer words, or clear the tape scope.'}
          </div>}
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px 8px', flexShrink: 0 }}>
            <div style={{ ...sectionHeaderStyle(''), minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={QUOTE_SCHEDULE_HINT}>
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
          <RailHint theme={T} text={QUOTE_SCHEDULE_HINT} rows={scheduleRows.length} style={{ padding: '0 14px 8px' }} />
          <div style={listScrollStyle()}>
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
              <ScheduleRow
                key={r.id}
                theme={T}
                accent={T.message}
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
                attrs={{ 'data-quote-row': r.id }}
              />
            ))}
          </div>
        </>
      )}

      {undo && <UndoToast label={undo.label} onUndo={undo.onUndo} accent={T.message} />}
    </>
  );
}
