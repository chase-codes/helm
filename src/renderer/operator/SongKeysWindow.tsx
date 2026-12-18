import { RADIUS, TYPE } from './scale';
import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX
} from 'react';
import type { Theme } from '../../shared/theme';
import type { MusicKeyChange, MusicKeyCounts, MusicKeyRestore, MusicKeyRow, MusicKeyTab, Song, TitleKeyCandidate } from '../../shared/types';
import type { MusicKey, MusicKeySource } from '../../shared/songs/musicKey';
import { ThemeCtx } from './ThemeCtx';
import { ModalShell } from './ModalShell';
import { modalCancelStyle, modalDoneStyle, modalFooterStyle, modalPrimaryStyle } from './controls';
import { KeyPicker } from './KeyPicker';
import { ListEmpty } from './ListEmpty';
import { UndoToast } from './UndoToast';
import { PanelDivider } from './PanelDivider';
import { usePanelWidth } from './usePanelWidth';
import { useTimedUndo } from './useTimedUndo';
import { useDebouncedSearch } from './useDebouncedSearch';
import { useWindowedList } from '../shared/useWindowedList';
import { SearchIcon } from '../shared/icons';
import { MONO } from '../shared/fonts';
import { SOURCE_WORDS, defaultChecked, keysCount, leftOutLine, progressLine, savedLine, titleKeyNote } from './songKeysText';
import { TitleKeyReview, type TitleKeyReviewRow } from './TitleKeyReview';
import { KeySheetReview } from './KeySheetReview';
import { initiallyChecked, keyImportBatch, type KeyImportReview } from '../../shared/songs/keySheet';

// The Song keys window (song keys spec, Phase 1c): a library-shaped list on the left, the
// selected song and the key picker on the right, built for 15-minute sessions over a
// ~3,000-song library. Nothing here calls a screen verb (cue, take, goLive): it writes keys.
//
// Keyboard (grammar rule 9): `/` focuses the search, Mod+Backspace clears it, ↑/↓ move
// the selection from anywhere, and letters / b / # / m / Enter drive the picker whenever
// focus is not in the search field (the picker ignores keys typed into a field outside it).
// Escape steps back one layer: the picker's Capo… line, then its typed highlight, then out
// of the search field, then the window closes. It never reaches Take down: the picker stops
// its own presses, this window stops the search field's, and SongsMode closes the window on
// any press that gets past both. Enter in the search field leaves it, and SongsMode counts
// the window as a modal, so Enter never reaches Go live either.

const ROW_H = 50; // incl. the 2px gap: the windowed list is arithmetic on it
const ROW_GAP = 2;
const LIST_W_DEFAULT = 330;
const LIST_W_MIN = 250;
const LIST_W_MAX = 470;

const TABS: { id: MusicKeyTab; label: string }[] = [
  { id: 'none', label: 'No key' },
  { id: 'lately', label: 'Sung lately' },
  { id: 'all', label: 'All' }
];

type PendingUndo =
  | { kind: 'one'; id: string; prevKey: string; prevSource: MusicKeySource | ''; prevSkippedAt: number | null; message: string }
  /** A batch (the title sweep, a spreadsheet import): every song's old title, key, source
   * and skip time. */
  | { kind: 'batch'; restore: MusicKeyRestore[]; message: string };

/** The spreadsheet review while it is open: the file's rows, and what is checked. */
interface SheetReview extends KeyImportReview {
  fileName: string;
  checked: Map<number, MusicKeyRow>;
}

/** A candidate as a review row. `has-key` and the title's own flags hold a row back. */
const reviewRow = (c: TitleKeyCandidate): TitleKeyReviewRow => ({
  id: c.id,
  title: c.title,
  cleanTitle: c.cleanTitle,
  ...(c.key ? { key: c.key } : {}),
  ...(c.endKey ? { endKey: c.endKey } : {}),
  flagged: !!c.flag,
  note: titleKeyNote(c.flag, c.currentKey)
});

/** What applying a checked candidate writes, and what Undo writes back. A key that is already
 * the song's keeps its source (only the title changes); otherwise it came from the title. */
function sweepEntry(c: TitleKeyCandidate & { key: MusicKey }): { change: MusicKeyChange; restore: MusicKeyRestore } {
  const keepSource = c.currentKey === c.key && c.currentSource !== '' && c.currentSource !== 'legacy';
  const rename = c.cleanTitle !== c.title;
  return {
    change: { id: c.id, key: c.key, source: keepSource ? (c.currentSource as MusicKeySource) : 'title', ...(rename ? { title: c.cleanTitle } : {}) },
    restore: { id: c.id, key: c.currentKey, source: c.currentSource, skippedAt: c.skippedAt, ...(rename ? { title: c.title } : {}) }
  };
}

export interface SongKeysWindowProps {
  onClose: () => void;
  /** Every write, as main returned the song: the Songs page patches its rows and hero. */
  onKeySaved: (song: Song) => void;
}

interface KeyRowProps {
  r: MusicKeyRow;
  T: Theme;
  selected: boolean;
  onSelect: (id: string) => void;
}

/** Module scope, not inside the window: a component declared in a render body is a new
 * type every render, so React would remount every row (see SongSearchRail's Row). */
function KeyRow({ r, T, selected, onSelect }: KeyRowProps): JSX.Element {
  const style: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    width: '100%',
    height: `${ROW_H - ROW_GAP}px`,
    marginBottom: `${ROW_GAP}px`,
    padding: '0 10px',
    boxSizing: 'border-box',
    borderRadius: RADIUS.lg,
    textAlign: 'left',
    cursor: 'pointer',
    userSelect: 'none',
    background: selected ? T.selBg : 'transparent',
    boxShadow: selected ? `inset 0 0 0 1px ${T.accent}66` : 'none'
  };
  const clip: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
  const legacy = r.keySource === 'legacy';
  return (
    <button style={style} onClick={() => onSelect(r.id)} aria-current={selected || undefined} data-key-row={r.id}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ ...clip, fontWeight: 600, fontSize: TYPE.body, color: selected ? T.accent : T.text }}>{r.title}</div>
        <div style={{ ...clip, fontSize: TYPE.meta, color: T.faint, marginTop: '1px' }}>{r.author}</div>
      </div>
      {/* The key slot, as on the library rail (rule 5): fixed width, empty for no key. A legacy
          value is not a key, so it stays out of the slot and shows as "Was: …" on the right. */}
      <span
        data-key-slot
        style={{ ...clip, width: '34px', flexShrink: 0, fontFamily: MONO, fontSize: TYPE.meta, color: T.dim, textAlign: 'right' }}
      >
        {legacy ? '' : r.key}
      </span>
    </button>
  );
}

export function SongKeysWindow({ onClose, onKeySaved }: SongKeysWindowProps): JSX.Element {
  const T = useContext(ThemeCtx);
  const [tab, setTab] = useState<MusicKeyTab>('none');
  const [q, setQ] = useState('');
  // null until the first list lands, so the empty states never flash on open.
  const [rows, setRows] = useState<MusicKeyRow[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [counts, setCounts] = useState<MusicKeyCounts | null>(null);
  const [detail, setDetail] = useState<{ id: string; lines: string[] } | null>(null);
  // The library sweep: titles that end in a key, and the review when it is open.
  const [candidates, setCandidates] = useState<TitleKeyCandidate[]>([]);
  const [sweep, setSweep] = useState<{ checked: Set<string> } | null>(null);
  // The spreadsheet round-trip: the review when one is open, and the one line that reports
  // a save or says what is wrong with a file (it stands in for the progress line).
  const [sheet, setSheet] = useState<SheetReview | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const undo = useTimedUndo<PendingUndo>(5000);
  const panel = usePanelWidth('helmSongKeysListW', { def: LIST_W_DEFAULT, min: LIST_W_MIN, max: LIST_W_MAX, anchor: 'left' });
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listElRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  // Every list request takes a number; only the latest may land, so a save's refresh and a
  // keystroke's search can never overwrite each other out of order.
  const reqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadRows = useCallback(
    (query: string, stillWanted: () => boolean = () => true): void => {
      const req = ++reqRef.current;
      window.helm.songs
        .keyList({ tab, q: query })
        .then((r) => {
          if (mountedRef.current && req === reqRef.current && stillWanted()) setRows(r);
        })
        .catch(console.error);
    },
    [tab]
  );
  const loadCounts = useCallback((): void => {
    window.helm.songs
      .keyCounts()
      .then((c) => {
        if (mountedRef.current) setCounts(c);
      })
      .catch(console.error);
  }, []);

  const loadCandidates = useCallback((): void => {
    window.helm.songs
      .titleKeyCandidates()
      .then((c) => {
        if (mountedRef.current) setCandidates(c);
      })
      .catch(console.error);
  }, []);
  useEffect(() => {
    loadCandidates();
  }, [loadCandidates]);

  // The list: debounced on typing, immediate on a tab switch (useDebouncedSearch's contract).
  useDebouncedSearch(q, tab, loadRows);
  useEffect(() => {
    loadCounts();
  }, [loadCounts]);
  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  const selected = rows ? (rows.find((r) => r.id === selectedId) ?? rows[0] ?? null) : null;
  const selectedIndex = selected && rows ? rows.indexOf(selected) : -1;

  // The full song for the selected row only, for its first two lyric lines.
  const selId = selected?.id ?? null;
  useEffect(() => {
    if (!selId) return;
    let live = true;
    window.helm.songs
      .get(selId)
      .then((s) => {
        if (live && s) setDetail({ id: selId, lines: s.sections.flatMap((x) => x.lines).slice(0, 2) });
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [selId]);

  const win = useWindowedList(rows?.length ?? 0, ROW_H);
  const setWinEl = win.setEl;
  const setListEl = useCallback(
    (el: HTMLDivElement | null): void => {
      listElRef.current = el;
      setWinEl(el);
    },
    [setWinEl]
  );
  const ensureVisible = (i: number): void => {
    const el = listElRef.current;
    if (!el) return;
    const top = i * ROW_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
  };
  const move = (d: number): void => {
    if (!rows?.length) return;
    const i = Math.max(0, Math.min(rows.length - 1, selectedIndex + d));
    setSelectedId(rows[i].id);
    ensureVisible(i);
  };

  const refresh = (): void => {
    loadRows(q);
    loadCounts();
  };
  // On No key a save or a Skip moves on: the song leaves the list (or drops to its end), so
  // the next one down takes its place, or the one above when it was the last.
  const advancePast = (id: string): void => {
    if (tab !== 'none' || !rows) return;
    const i = rows.findIndex((r) => r.id === id);
    setSelectedId((rows[i + 1] ?? rows[i - 1] ?? null)?.id ?? null);
  };

  const pick = (k: MusicKey | null): void => {
    const row = selected;
    if (!row) return;
    const prev = { key: row.key, source: row.keySource, skippedAt: row.skippedAt };
    advancePast(row.id);
    window.helm.songs.setMusicKey(row.id, k, 'typed').then((song) => {
      onKeySaved(song);
      // Replacing a different key is the one write that can lose something: offer it back.
      if (prev.key && prev.key !== (k ?? '')) {
        undo.arm({
          kind: 'one',
          id: row.id,
          prevKey: prev.key,
          prevSource: prev.source,
          prevSkippedAt: prev.skippedAt,
          message: k ? `Key changed to ${k}` : 'Key cleared'
        });
      }
      if (mountedRef.current) refresh();
    }, console.error);
  };
  const skip = (): void => {
    const row = selected;
    if (!row) return;
    advancePast(row.id);
    window.helm.songs.skipMusicKey(row.id).then(() => {
      if (mountedRef.current) refresh();
    }, console.error);
  };
  const onUndo = (): void => {
    const p = undo.pending;
    if (!p) return;
    undo.cancel();
    if (p.kind === 'batch') {
      window.helm.songs.restoreMusicKeys(p.restore).then((songs) => {
        for (const song of songs) onKeySaved(song);
        if (!mountedRef.current) return;
        refresh();
        loadCandidates();
      }, console.error);
      return;
    }
    window.helm.songs.restoreMusicKey(p.id, p.prevKey, p.prevSource, p.prevSkippedAt).then((song) => {
      onKeySaved(song);
      if (!mountedRef.current) return;
      setSelectedId(p.id);
      refresh();
    }, console.error);
  };

  // ---------------- the title sweep ----------------
  // Only a candidate with a key can move; a two-key title is listed in the review, but on its
  // own it would leave the banner up with nothing to do.
  const movable = candidates.filter((c): c is TitleKeyCandidate & { key: MusicKey } => !!c.key);
  // The banner counts only the titles that move by default. Flagged ones a person leaves
  // unchecked ("Song (F)" meaning a female version) must not keep it up for good; they stay
  // in the review list whenever the banner is back for new titles.
  const ready = movable.filter((c) => !c.flag);
  const example = ready[0]?.title ?? '';
  const reviewRows = sweep ? candidates.map(reviewRow) : [];
  const openSweep = (): void => setSweep({ checked: defaultChecked(candidates.map(reviewRow)) });
  const toggleSweep = (id: string): void =>
    setSweep((cur) => {
      if (!cur) return cur;
      const checked = new Set(cur.checked);
      if (checked.has(id)) checked.delete(id);
      else checked.add(id);
      return { checked };
    });
  const applySweep = (): void => {
    if (!sweep) return;
    const entries = movable.filter((c) => sweep.checked.has(c.id)).map(sweepEntry);
    if (!entries.length) return;
    setSweep(null);
    window.helm.songs.setMusicKeys(entries.map((e) => e.change)).then((songs) => {
      for (const song of songs) onKeySaved(song);
      undo.arm({ kind: 'batch', restore: entries.map((e) => e.restore), message: `Moved ${keysCount(songs.length)}` });
      if (!mountedRef.current) return;
      refresh();
      loadCandidates();
    }, console.error);
  };
  const sweepCount = sweep ? movable.filter((c) => sweep.checked.has(c.id)).length : 0;

  // ---------------- the spreadsheet round-trip ----------------
  // Main owns both dialogs. Nothing is written until the review applies its one batch.
  const exportKeys = (): void => {
    setBusy(true);
    setNotice(null);
    window.helm.songs
      .exportKeys()
      .then((r) => {
        if (!mountedRef.current) return;
        if ('saved' in r) setNotice(savedLine(r.saved, r.fileName));
        else if ('error' in r) setNotice(r.error);
      }, console.error)
      .finally(() => mountedRef.current && setBusy(false));
  };
  const importKeys = (): void => {
    setBusy(true);
    setNotice(null);
    window.helm.songs
      .importKeys()
      .then((r) => {
        if (!mountedRef.current) return;
        if ('error' in r) setNotice(r.error);
        else if ('rows' in r) setSheet({ ...r, checked: initiallyChecked(r.rows) });
      }, console.error)
      .finally(() => mountedRef.current && setBusy(false));
  };
  const checkSheet = (line: number, song: MusicKeyRow | null): void =>
    setSheet((cur) => {
      if (!cur) return cur;
      const checked = new Map(cur.checked);
      if (song) checked.set(line, song);
      else checked.delete(line);
      return { ...cur, checked };
    });
  const sheetBatch = sheet ? keyImportBatch(sheet.rows, sheet.checked) : null;
  const applySheet = (): void => {
    if (!sheetBatch?.changes.length) return;
    const { changes, restores } = sheetBatch;
    setSheet(null);
    window.helm.songs.setMusicKeys(changes).then((songs) => {
      for (const song of songs) onKeySaved(song);
      undo.arm({ kind: 'batch', restore: restores, message: `Set ${keysCount(songs.length)}` });
      if (!mountedRef.current) return;
      refresh();
      loadCandidates();
    }, console.error);
  };

  // The keys this window owns. Capture phase on window, like the picker, so they are handled
  // before the page dispatcher could see them; the picker leaves exactly these to us.
  const hostKeys = useCallback((e: KeyboardEvent): boolean => {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
    return e.key === '/' || ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && tag !== 'select');
  }, []);
  const onKey = useEffectEvent((e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    const inSearch = !!target && target === searchRef.current;
    const own = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 'Backspace' || e.key === 'Delete')) {
      own();
      setQ('');
      searchRef.current?.focus();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // A review is one more layer: Escape steps back out of it to the list, never further
    // (out of a Not found search field first). Its checkboxes take Space; the list's keys
    // (arrows, `/`) have nothing to act on.
    if (sweep || sheet) {
      if (e.key === 'Escape') {
        own();
        if (tag === 'input' && (target as HTMLInputElement).type === 'text') target!.blur();
        else if (sweep) setSweep(null);
        else setSheet(null);
      }
      return;
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && tag !== 'select') {
      own();
      move(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (inSearch) {
      // Escape and Enter both leave the field, handing the keyboard to the picker.
      if (e.key === 'Escape' || e.key === 'Enter') {
        own();
        searchRef.current?.blur();
      }
      return;
    }
    if (e.key === '/' && tag !== 'input' && tag !== 'textarea') {
      own();
      searchRef.current?.focus();
    }
  });
  useLayoutEffect(() => {
    const listener = (e: KeyboardEvent): void => onKey(e);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);

  // ---------------- styles ----------------
  const headerStyle: CSSProperties = { padding: '16px 20px 12px', borderBottom: `1px solid ${T.hairline}`, flexShrink: 0 };
  const progressStyle: CSSProperties = {
    height: '18px',
    marginTop: '4px',
    fontSize: TYPE.body,
    color: T.dim,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  };
  const searchBoxStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    height: '36px',
    padding: '0 11px',
    background: T.inputBg,
    borderRadius: RADIUS.md,
    boxShadow: `inset 0 0 0 1px ${T.border}`
  };
  const tabWrapStyle: CSSProperties = { display: 'flex', gap: '3px', background: T.panel2, padding: '3px', borderRadius: RADIUS.md, marginTop: '8px' };
  const tabStyle = (on: boolean): CSSProperties => ({
    flex: 1,
    minWidth: 0,
    height: '26px',
    borderRadius: RADIUS.sm,
    fontSize: TYPE.small,
    fontWeight: on ? 700 : 600,
    color: on ? T.accentInk : T.faint,
    background: on ? T.accent : 'transparent',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '5px',
    whiteSpace: 'nowrap'
  });
  const clip: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
  const bannerStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    height: '44px',
    flexShrink: 0,
    padding: '0 20px',
    borderBottom: `1px solid ${T.hairline}`,
    background: T.panel2,
    fontSize: TYPE.body,
    color: T.dim
  };
  const secondaryStyle: CSSProperties = {
    height: '30px',
    padding: '0 14px',
    flexShrink: 0,
    borderRadius: RADIUS.md,
    background: T.panel,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    fontSize: TYPE.body,
    fontWeight: 600,
    color: T.text
  };

  const lines = selected && detail?.id === selected.id ? detail.lines : selected?.firstLine ? [selected.firstLine] : [];
  const source =
    !selected || !selected.key || !selected.keySource
      ? null
      : selected.keySource === 'legacy'
        ? { text: `Was: ${selected.key}`, color: T.dim }
        : { text: SOURCE_WORDS[selected.keySource], color: T.faint };

  const query = q.trim();
  let empty: JSX.Element | null = null;
  if (rows && rows.length === 0) {
    if (counts?.total === 0) {
      empty = (
        <ListEmpty>
          No songs yet. Bring them in with <b>+ Import a song library</b>.
        </ListEmpty>
      );
    } else if (query) {
      empty = <div style={{ padding: '14px 8px', color: T.faint, fontSize: TYPE.small, lineHeight: 1.5 }}>No match for “{query}”. Try another word.</div>;
    } else if (tab === 'none') {
      empty = (
        <ListEmpty>
          Every song has a key. Check the ones you sing on <b>Sung lately</b>.
        </ListEmpty>
      );
    } else if (tab === 'lately') {
      empty = <ListEmpty>Songs show up here for eight weeks after they go live.</ListEmpty>;
    }
  }

  const sheetChanges = sheetBatch?.changes.length ?? 0;

  return (
    <ModalShell onClose={onClose} width="900px" maxWidth="96vw" height="min(640px, 90vh)">
      <div style={headerStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ fontWeight: 700, fontSize: TYPE.heading, flex: 1 }}>Song keys</div>
          {/* Hidden while a review is open, so a second file never lands on top of the first. */}
          <div style={{ display: 'flex', gap: '8px', visibility: sweep || sheet ? 'hidden' : 'visible' }}>
            <button
              style={{ ...secondaryStyle, opacity: busy || counts?.noKey === 0 ? 0.5 : 1 }}
              disabled={busy || counts?.noKey === 0}
              title={counts?.noKey === 0 ? 'Every song has a key.' : 'Save the No key songs as a spreadsheet to fill in.'}
              onClick={exportKeys}
            >
              Export songs without a key…
            </button>
            <button style={{ ...secondaryStyle, opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={importKeys}>
              + Import keys from a spreadsheet
            </button>
          </div>
        </div>
        <div style={progressStyle} data-progress-line title={notice ?? progressLine(counts)}>
          {notice ?? progressLine(counts)}
        </div>
      </div>

      {/* The banner slot: one line, only while some title still ends in a key (spec 1d). */}
      {!sweep && !sheet && ready.length > 0 && (
        <div style={bannerStyle} data-title-key-banner>
          <span style={{ ...clip, flex: 1, minWidth: 0 }}>
            {ready.length.toLocaleString()} {ready.length === 1 ? 'title ends' : 'titles end'} in a key, like <i>{example}</i>.
          </span>
          <button style={secondaryStyle} onClick={openSweep}>
            Move keys out of titles
          </button>
        </div>
      )}

      {sweep ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '12px 16px' }} data-title-key-review>
          <div style={{ ...clip, height: '20px', flexShrink: 0, marginBottom: '8px', fontSize: TYPE.body, color: T.dim }}>
            Uncheck any title to leave it as it is. Flagged ones, at the top, start unchecked.
          </div>
          <TitleKeyReview rows={reviewRows} checked={sweep.checked} onToggle={toggleSweep} />
        </div>
      ) : sheet ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '12px 16px' }} data-key-sheet>
          <div style={{ ...clip, height: '20px', flexShrink: 0, marginBottom: '8px', fontSize: TYPE.body, color: T.dim }} data-key-sheet-line>
            {sheet.fileName}
            {leftOutLine(sheet.blank, sheet.same) ? ` · ${leftOutLine(sheet.blank, sheet.same)}` : ''}
          </div>
          <KeySheetReview rows={sheet.rows} checked={sheet.checked} onCheck={checkSheet} />
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          <div style={{ width: `${panel.width}px`, flexShrink: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div style={{ padding: '12px 12px 8px', flexShrink: 0 }}>
              <div data-field style={searchBoxStyle}>
                <span style={{ display: 'inline-flex', opacity: 0.5 }}>
                  <SearchIcon size={15} />
                </span>
                <input
                  ref={searchRef}
                  style={{ flex: 1, minWidth: 0, fontSize: TYPE.body }}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Title or author…"
                  aria-label="Search songs"
                />
                {!!q && (
                  <button style={{ fontSize: TYPE.small, color: T.dim, padding: '4px' }} onClick={() => setQ('')} aria-label="Clear search">
                    ✕
                  </button>
                )}
              </div>
              <div style={tabWrapStyle} role="tablist">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={tab === t.id}
                    style={tabStyle(tab === t.id)}
                    onClick={() => {
                      setTab(t.id);
                      setSelectedId(null);
                    }}
                  >
                    <span style={clip}>{t.label}</span>
                    {t.id === 'none' && counts && (
                      <span data-tab-count style={{ fontFamily: MONO, fontSize: TYPE.meta, opacity: 0.8 }}>
                        {counts.noKey}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
            <div ref={setListEl} onScroll={win.onScroll} style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 8px 8px' }}>
              {empty}
              {rows && rows.length > 0 && (
                <>
                  <div style={{ height: `${win.topPad}px` }} />
                  {rows.slice(win.start, win.end).map((r) => (
                    <KeyRow key={r.id} r={r} T={T} selected={r.id === selected?.id} onSelect={setSelectedId} />
                  ))}
                  <div style={{ height: `${win.bottomPad}px` }} />
                </>
              )}
            </div>
          </div>

          <PanelDivider active={panel.dragging} onMouseDown={panel.startDrag} background={T.hairline} hit={6} />

          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', padding: '18px 22px 0', background: T.appBg }}>
            {selected && (
              <>
                <div style={{ ...clip, fontWeight: 800, fontSize: TYPE.display, letterSpacing: '-0.01em' }} data-key-song-title>
                  {selected.title}
                </div>
                <div style={{ ...clip, height: '18px', marginTop: '2px', fontSize: TYPE.body, color: T.dim }}>{selected.author}</div>
                {/* Two fixed lines, so the picker below never moves with the lyrics (rule 5). */}
                <div style={{ height: '42px', marginTop: '10px', fontSize: TYPE.body, lineHeight: '21px', color: T.dim, fontStyle: 'italic' }} data-key-lyrics>
                  {lines.map((l, i) => (
                    <div key={i} style={clip}>
                      {l}
                    </div>
                  ))}
                </div>
                <div style={{ ...clip, height: '18px', margin: '8px 0 10px', fontSize: TYPE.small, color: source?.color ?? T.faint }} data-key-source>
                  {source?.text ?? ''}
                </div>
                {/* Keyed by song and key: a save on Sung lately or All stays on the song, and the
                    picker starts fresh from the key it now has. */}
                <KeyPicker
                  key={`${selected.id}|${selected.key}`}
                  value={selected.key}
                  onPick={pick}
                  onClose={onClose}
                  onSkip={skip}
                  hostKeys={hostKeys}
                  autoFocus={false}
                />
              </>
            )}
            <div style={{ flex: 1 }} />
            <div style={{ height: '52px', flexShrink: 0, margin: '0 -12px' }} data-undo-slot>
              {undo.pending && <UndoToast label="" message={undo.pending.message} onUndo={onUndo} />}
            </div>
          </div>
        </div>
      )}

      {/* The foot, one fixed row (rule 5). The window writes each key as it is picked, so
          there is nothing to commit and it closes with Done, as Settings does. A review is
          the part that does write in one go: while one is open the foot is its Cancel and
          commit, and Done comes back with the list. */}
      <div style={modalFooterStyle(T)} data-song-keys-foot>
        {sweep ? (
          <>
            <button style={modalCancelStyle(T)} onClick={() => setSweep(null)}>
              Cancel
            </button>
            <button style={modalPrimaryStyle(T, sweepCount > 0)} disabled={!sweepCount} onClick={applySweep}>
              Move {keysCount(sweepCount)}
            </button>
          </>
        ) : sheet ? (
          <>
            <span style={{ ...clip, flex: 1, minWidth: 0, fontSize: TYPE.small, color: T.faint }}>
              Only Ready starts checked. A key a person set changes only when you check its row.
            </span>
            <button style={modalCancelStyle(T)} onClick={() => setSheet(null)}>
              Cancel
            </button>
            <button style={modalPrimaryStyle(T, sheetChanges > 0)} disabled={!sheetChanges} onClick={applySheet}>
              Set {keysCount(sheetChanges)}
            </button>
          </>
        ) : (
          // Done takes the slot a review's commit just left. The second click of a
          // double-click on `Move 3 keys` must not land here and close the window, because
          // the Undo for that move lives in it: only a click that starts on Done closes.
          <button style={modalDoneStyle(T)} onClick={(e) => e.detail < 2 && onClose()}>
            Done
          </button>
        )}
      </div>
    </ModalShell>
  );
}
