import { TYPE } from './scale';
import { Fragment, type CSSProperties, type JSX } from 'react';
import type { Theme } from '../../shared/theme';
import { highlightTokens, snippetAround } from '../../shared/search/highlight';
import { INSTALL_HINT } from '../../shared/scripture/labels';
import { ListEmpty } from './ListEmpty';
import { RowHits } from './ListRow';
import { listBodyStyle, listHeadingStyle, listMetaStyle, listRowStyle, listScrollStyle, listTitleStyle } from './listRows';

/** One row of the results, whatever it came from. The list is flat: the arrows, the mouse
 * and `+ Add` all index the same array the rail draws. */
export interface SearchResultItem {
  key: string;
  /** `reference`: what was typed, read as a reference after all ("phillipians 4 13").
   * `passage`: a story or well-known passage. `verse`: a verse whose words matched. */
  kind: 'reference' | 'passage' | 'verse';
  /** A list heading drawn above this row (`PASSAGES`, `IN JOHN`, `CLOSE MATCHES`). */
  heading?: string;
  title: string;
  /** One quiet line under the title: a passage's reference. */
  meta?: string;
  /** The verse's words under the title. A `verse` shows them from its matched words on,
   * with those words in bold; a `reference` shows them plain, from the start. */
  text?: string;
  /** The words to bold in this row, when they are not the whole query's (a search kept to
   * one book looks for the words after the book's name). */
  tokens?: string[];
}

export interface ScriptureSearchState {
  query: string;
  tokens: string[];
  abbr: string;
  /** Verses that hold every word typed: the header's count, not the number of rows. */
  total: number;
  /** Set when `total` counts one book's verses: the header says `3 IN ACTS`. */
  scopeBook?: string | null;
  items: SearchResultItem[];
  /** Index into `items`. */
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

/** How many verse rows the rail lists. The header carries the full count; past this the
 * list says how many more there are and that another word will narrow it. */
export const SEARCH_VERSE_ROWS = 50;

/** How far before its first matched word a verse row starts. A row is two lines; a long
 * verse that matched near its end would otherwise show none of what matched. */
const SNIPPET_LEAD = 24;

export interface ScriptureSearchResultsProps {
  theme: Theme;
  search: ScriptureSearchState;
  /** The highlight ring follows the host track, as UndoToast's accent does (#92):
   * `T.scripture` on the Scripture track (the default), `T.accent` in the pre-service
   * card editor. */
  accent?: string;
}

export function ScriptureSearchResults({ theme: T, search: s, accent = T.scripture }: ScriptureSearchResultsProps): JSX.Element {
  const noun = s.scopeBook ? `IN ${s.scopeBook.toUpperCase()}` : s.total === 1 ? 'VERSE' : 'VERSES';
  const count = `${s.total} ${noun}${s.abbr ? ` · ${s.abbr}` : ''}`;
  // Only an ANSWERED query can be empty. While one is in flight the list area stays blank
  // rather than claiming "No verses match" for a query nothing has looked at yet.
  const nothing = s.settled && s.items.length === 0;
  // Verses that hold every word but did not fit the list.
  const listed = s.items.filter((it) => it.kind === 'verse').length;
  const more = s.settled && listed >= SEARCH_VERSE_ROWS ? s.total - listed : 0;
  return (
    <>
      <div style={headerStyle(T)}>{count}</div>
      <div style={listScrollStyle()}>
        {s.noVersion && nothing && <ListEmpty>{INSTALL_HINT}</ListEmpty>}
        {!s.noVersion && nothing && <ListEmpty>No verses match “{s.query.trim()}”.</ListEmpty>}
        {s.items.map((it, i) => {
          const tokens = it.tokens ?? s.tokens;
          return (
            <Fragment key={it.key}>
              {it.heading !== undefined && <div style={listHeadingStyle(T)}>{it.heading}</div>}
              <Row
                index={i}
                title={it.title}
                body={it.meta}
                bodySegs={
                  it.text === undefined
                    ? undefined
                    : it.kind === 'verse'
                      ? highlightTokens(snippetAround(it.text, tokens, SNIPPET_LEAD), tokens, { strict: true, whole: true })
                      : [{ text: it.text, hit: false }]
                }
                theme={T}
                accent={accent}
                highlighted={s.highlighted === i}
                onHover={s.onHover}
                onPick={s.onPick}
                onActivate={s.onActivate}
              />
            </Fragment>
          );
        })}
        {more > 0 && (
          <div data-search-more style={{ padding: '8px 10px', color: T.faint, fontSize: TYPE.small, textAlign: 'center', textWrap: 'balance' }}>
            And {more} more. Another word will narrow it.
          </div>
        )}
      </div>
    </>
  );
}
