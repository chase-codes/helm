import { TYPE } from './scale';
import { Fragment, type CSSProperties, type JSX } from 'react';
import type { Theme } from '../../shared/theme';
import { highlightTokens } from '../../shared/search/highlight';
import { INSTALL_HINT } from '../../shared/scripture/labels';
import { ListEmpty } from './ListEmpty';
import { RowHits } from './ListRow';
import { listBodyStyle, listHeadingStyle, listMetaStyle, listRowStyle, listScrollStyle, listTitleStyle } from './listRows';

export interface PassageResultRow { key: string; title: string; meta: string }
export interface VerseResultRow {
  key: string; ref: string; text: string;
  /** A close match — the verse holds all but one of the words typed. These come after the
   * exact hits, under their own header, and are not in `total`. */
  near?: boolean;
}

export interface ScriptureSearchState {
  query: string;
  tokens: string[];
  abbr: string;
  total: number;
  passages: PassageResultRow[];
  verses: VerseResultRow[];
  /** Index into the combined list: passages first, then verses. */
  highlighted: number;
  onHover: (index: number | null) => void;
  /** Single click: a PREVIEW — the caller moves the highlight and the cursor and leaves the
   * search open, so the row survives long enough for a double-click to land on it. Enter
   * (not click) is what commits the hit into the entry. */
  onPick: (index: number) => void;
  /** Double click: take this hit to the screen, via the idempotent take verb. */
  onActivate: (index: number) => void;
  noVersion: boolean;
  /** True once a reply for THIS query has landed. False while a search is still in flight —
   * the rows below may still be the previous query's, and an empty list means "not yet",
   * not "nothing matches", so the empty state waits for this. */
  settled: boolean;
}

const headerStyle = (T: Theme): CSSProperties => ({
  fontSize: TYPE.caps, letterSpacing: '0.1em', color: T.faint, fontWeight: 600, padding: '0 14px 6px', flexShrink: 0
});

interface RowProps {
  index: number;
  title: string;
  body?: string;
  bodySegs?: { text: string; hit: boolean }[];
  theme: Theme;
  accent: string;
  highlighted: boolean;
  onHover: (i: number | null) => void;
  onPick: (i: number) => void;
  onActivate: (i: number) => void;
}

/** Declared at module scope, NOT inside ScriptureSearchResults — an inline component is a
 * new type every render, so React would remount the list on each keystroke/hover and the
 * second half of a double-click would land on a detached node (see SongSearchRail's Row). */
function Row({ index, title, body, bodySegs, theme: T, accent, highlighted, onHover, onPick, onActivate }: RowProps): JSX.Element {
  return (
    <button
      // The one list row (listRows.ts): the keyboard highlight is its `selected` tier.
      style={listRowStyle(T, accent, { live: false, selected: highlighted, current: false })}
      // Marks this as a RESULT row (the schedule's rows carry `data-schedule-row`): the ref
      // a hit shows also appears in the hero once the cursor lands on it, so a test looking
      // for "Luke 19:5" needs a way to mean this list and not the whole mode.
      data-search-row={index}
      data-highlighted={highlighted || undefined}
      onMouseEnter={() => onHover(index)}
      onMouseLeave={() => onHover(null)}
      onClick={() => onPick(index)}
      onDoubleClick={() => onActivate(index)}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div data-row-title style={listTitleStyle(T)}>{title}</div>
        {body !== undefined && <div data-row-meta style={listMetaStyle(T)}>{body}</div>}
        {bodySegs && (
          <div style={listBodyStyle(T, 2)}>
            <RowHits theme={T} segs={bodySegs} />
          </div>
        )}
      </div>
    </button>
  );
}

export const SEARCH_VERSE_ROWS = 10;

export interface ScriptureSearchResultsProps {
  theme: Theme;
  search: ScriptureSearchState;
  /** The highlight ring follows the host track, as UndoToast's accent does (#92):
   * `T.scripture` on the Scripture track (the default), `T.accent` in the pre-service
   * card editor. */
  accent?: string;
}

export function ScriptureSearchResults({ theme: T, search: s, accent = T.scripture }: ScriptureSearchResultsProps): JSX.Element {
  const count = `${s.total} ${s.total === 1 ? 'VERSE' : 'VERSES'}${s.abbr ? ` · ${s.abbr}` : ''}`;
  const verses = s.verses.slice(0, SEARCH_VERSE_ROWS);
  // Only an ANSWERED query can be empty. While one is in flight the list area stays blank
  // rather than claiming "No verses match" for a query nothing has looked at yet.
  const nothing = s.settled && s.passages.length === 0 && verses.length === 0;
  // Close matches trail the exact hits (main sends them last), so one header before the
  // first of them splits the list. -1 when there are none.
  const firstNear = verses.findIndex((v) => v.near);
  return (
    <>
      <div style={headerStyle(T)}>{count}</div>
      <div style={listScrollStyle()}>
        {s.noVersion && nothing && <ListEmpty>{INSTALL_HINT}</ListEmpty>}
        {!s.noVersion && nothing && <ListEmpty>No verses match “{s.query.trim()}”.</ListEmpty>}
        {s.passages.length > 0 && <div style={listHeadingStyle(T)}>PASSAGES</div>}
        {s.passages.map((p, i) => (
          <Row key={p.key} index={i} title={p.title} body={p.meta} theme={T} accent={accent} highlighted={s.highlighted === i}
            onHover={s.onHover} onPick={s.onPick} onActivate={s.onActivate} />
        ))}
        {s.passages.length > 0 && verses.length > 0 && firstNear !== 0 && <div style={listHeadingStyle(T)}>VERSES</div>}
        {verses.map((v, j) => {
          const i = s.passages.length + j;
          return (
            <Fragment key={v.key}>
              {j === firstNear && <div style={listHeadingStyle(T)}>CLOSE MATCHES</div>}
              <Row index={i} title={v.ref} bodySegs={highlightTokens(v.text, s.tokens)} theme={T} accent={accent}
                highlighted={s.highlighted === i} onHover={s.onHover} onPick={s.onPick} onActivate={s.onActivate} />
            </Fragment>
          );
        })}
      </div>
    </>
  );
}
