import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent
} from 'react';
import type { ModeKeyHandlerRef } from './App';
import { ThemeCtx } from './ThemeCtx';
import { usePresentationState } from '../shared/useHelm';
import { bandCandidates } from '../../shared/slides/fitText';
import { useFitText, fitSizeValue } from '../shared/useFitText';
import { keyForSong, parseSongKey, sameFlow } from '../../shared/presentation/core';
import { stanzaLabel } from '../../shared/songs/stanza';
import { CANVAS_AMBER } from '../../shared/slideAccents';
import { secondaryLyricRows } from '../../shared/songs/secondaryLyric';
import { chorusJump, labelJump, verseJump } from '../../shared/songs/sectionJump';
import type { ResolvedHotkey } from '../../shared/hotkeys/match';
import type { SearchField, Slide, Song, SongScheduleItem, SongSearchResult, UpdateSongInput } from '../../shared/types';
import { SongSearchRail, type ScheduledSongRow, type SongRailTab, type SongRow, type SongScheduleRailProps } from './SongSearchRail';
import { deleteMenuItems, useListSelection } from './useListSelection';
import { filterPending, useDeferredRemove } from './useDeferredRemove';
import { useTimedUndo } from './useTimedUndo';
import { pickNeighborId } from './pickNeighbor';
import { SectionRail } from './SectionRail';
import { QuickAdd } from './QuickAdd';
import { SongImport } from './SongImport';
import { useContextMenu } from './useContextMenu';
import { useLibraryDelete } from './useLibraryDelete';
import { usePanelWidth } from './usePanelWidth';
import { useTakeGuard } from './useTakeGuard';
import { useDebouncedSearch } from './useDebouncedSearch';
import { PanelDivider } from './PanelDivider';
import { GoLiveIcon, ScreenBlackIcon } from '../shared/icons';
import {
  primaryBtnStyle,
  screenToneColor,
  statusChipStyle,
  statusDotStyle,
  transportGhostBtn,
  verbDividerStyle
} from './transport';
import { screenStatus } from '../../shared/presentation/screenOwner';
import { MONO } from '../shared/fonts';
import { liveRing } from './railTint';
import { LiveBadge } from './StateBadge';
import { clearSelectionRung, runEscapeLadder, takeDownWhenLive } from './escapeLadder';
import { KeyPickerPopover } from './KeyPicker';
import { SongKeysWindow } from './SongKeysWindow';
import type { MusicKey } from '../../shared/songs/musicKey';

export interface SongsModeProps {
  keyHandlerRef: ModeKeyHandlerRef;
  active: boolean;
  /** Bumped by App's song-search hotkey (Mod+L, #52); each bump focuses the search box
   * once. Same App-mediated shape as SermonMode's `lookupNonce`. */
  searchNonce?: number;
  /** Bumped by App when songs were imported from Settings → Songs; each bump refreshes the
   * library (and re-runs the active search) exactly as this page's own import does. */
  libraryRevision?: number;
  /** The song schedule (Settings → Songs, off unless turned on). On, the rail has a
   * Schedule tab beside the Library; off, the page is exactly the library it always was. */
  scheduleEnabled?: boolean;
}

// The hero doubles as the confidence monitor for rooms that mirror the operator screen
// up front, so it renders lyrics under the projector's contract: one authored line = one
// visual line (nowrap), auto-fitted as large as the box allows. Same band as LeaderView —
// hoisted for stable identity in useFitText's deps (see SlideCanvas's bands).
const HERO_BAND = bandCandidates(10.5, 3.5);
/** Hero lyric font-size formula, exported for the same reason as SLIDE_HERO_WIDTH:
 * jsdom's cssstyle drops declarations with container-query units, so the test pins the
 * formula here instead of through the DOM. */
export const HERO_LINE_FONT = `max(14px, ${fitSizeValue('7.4cqmin')})`;

/** The words before the hero's section name while that section is on the audience screen
 * (docs/ux-vocabulary.md, Supporting words). Never shown for a section that is only cued. */
export const NOW_SINGING = 'NOW SINGING';

const RAIL_COLLAPSED_KEY = 'helmSectionRailCollapsed';

const LIST_W_DEFAULT = 250;
const LIST_W_MIN = 200;
const LIST_W_MAX = 360;
const SECTION_W_DEFAULT = 380;
const SECTION_W_MIN = 260;
const SECTION_W_MAX = 620;
const SECONDARY_TITLE_MAX = 3;
const SECONDARY_LIMIT = 3;
// The keystroke search is debounced through useDebouncedSearch (SEARCH_DEBOUNCE_MS): at
// normal typing speed only the last 2-4 keystrokes of a query reach the main process,
// which otherwise blocks presTake/presGoLive behind every intermediate search. The
// import-completed re-search stays un-debounced — it is one deliberate call, not a
// keystroke.
// Shared by the cue effect, goLive, and jumpSection — all three build the identical
// lyrics-slide literal for a song section, so a change to the shape only has one place to go.
function slideFor(song: Song, section: { label: string; lines: string[] }): Slide {
  return {
    kind: 'lyrics',
    accent: CANVAS_AMBER,
    label: `${song.title} · ${section.label}`,
    lines: section.lines,
    sectionLabel: section.label,
    ...(song.key ? { songKey: song.key } : {})
  };
}

function toRow(
  song: Song,
  snippet: string,
  activeSongId: string | null,
  armedId: string | null = null,
  liveSongId: string | null = null
): SongRow {
  return {
    id: song.id,
    title: song.title,
    author: `${song.author} · ${stanzaLabel(song.sections.length)}`,
    snippet,
    hasSnippet: !!snippet,
    isActive: song.id === activeSongId,
    isArmed: song.id === armedId,
    isLive: song.id === liveSongId,
    musicKey: song.key ?? ''
  };
}

export function SongsMode({
  keyHandlerRef,
  active,
  searchNonce = 0,
  libraryRevision = 0,
  scheduleEnabled = false
}: SongsModeProps): JSX.Element {
  const T = useContext(ThemeCtx);
  const { output, liveKey } = usePresentationState();
  // Staleness guard for the double-click take that resolves a song first (#58).
  const beginTake = useTakeGuard(output);
  const contextMenu = useContextMenu();

  const [q, setQ] = useState('');
  const [field, setField] = useState<SearchField>('all');
  const [results, setResults] = useState<SongSearchResult[]>([]);
  const [lyricHint, setLyricHint] = useState<SongSearchResult[]>([]);
  const [library, setLibrary] = useState<Song[]>([]);
  const [activeSongId, setActiveSongId] = useState<string | null>(null);
  const [section, setSection] = useState(0);
  const [armedNextId, setArmedNextId] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddTitle, setQuickAddTitle] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importInFlight, setImportInFlight] = useState(false);
  // The Song keys window (rail row `Fill in song keys`). Its saves patch `library` per save.
  const [keysOpen, setKeysOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<number | null>(null);
  const [editError, setEditError] = useState(false);
  // The key picker, open for one song and hung from the control that opened it (a rail row
  // via right-click Set key, or the hero's meta line). `toggles`: the anchor is a button that
  // opens and closes it.
  const [keyPicker, setKeyPicker] = useState<{ songId: string; anchor: HTMLElement; toggles: boolean } | null>(null);
  const listPanel = usePanelWidth('helmSongListW', { def: LIST_W_DEFAULT, min: LIST_W_MIN, max: LIST_W_MAX, anchor: 'left' });
  const sectionPanel = usePanelWidth('helmSectionPanelW', { def: SECTION_W_DEFAULT, min: SECTION_W_MIN, max: SECTION_W_MAX, anchor: 'right' });
  // Collapsing the rail hands its width to the hero — and since the fitted lyric size is
  // width-bound for nearly every section, that width converts directly into font size.
  // Meant for rooms that mirror the operator screen as the confidence monitor.
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try {
      return localStorage.getItem(RAIL_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const setRailCollapsedPersisted = (v: boolean): void => {
    setRailCollapsed(v);
    try {
      localStorage.setItem(RAIL_COLLAPSED_KEY, v ? '1' : '0');
    } catch {
      // localStorage unavailable — the choice just won't persist.
    }
  };

  // Cancellation guard for refreshLibrary's setState calls: reused by both the initial-load
  // effect below and SongImport's onImported callback, so it can't live as a per-call `let
  // live = true` the way the search effects do — it has to survive across calls for the life
  // of the component instead, guarding against a response landing after unmount.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The song the page cued by itself at launch (the library's first), and whether the
  // schedule may still swap it for the set's first song. One shot.
  const autoCuedIdRef = useRef<string | null>(null);
  const launchCueRef = useRef(true);
  const refreshLibrary = useCallback((selectFirst: boolean): Promise<void> => {
    return window.helm.songs
      .list()
      .then((songs) => {
        if (!mountedRef.current) return;
        setLibrary(songs);
        if (selectFirst && songs.length) {
          autoCuedIdRef.current = songs[0].id;
          // `cur ??`: the schedule's own launch cue may have landed first (see below).
          setActiveSongId((cur) => cur ?? songs[0].id);
          setSection(0);
        }
      })
      .catch(console.error);
  }, []);

  // Initial load: fetch the library and select the first song (seed order = Amazing Grace).
  useEffect(() => {
    void refreshLibrary(true);
  }, [refreshLibrary]);

  // The one two-step search refresh (results, then the thin-title "Also in lyrics" hint)
  // every refresh path shares — the drift this replaces was three hand-copies, one of
  // which (import) forgot the hint half. `stillWanted` defaults to a mounted check; the
  // debounced effect passes its own flag so superseded keystrokes stay cancelled.
  // Which query (and field) `results` answers. The list lags the field by the debounce and
  // the round trip, so anything that FILES the top match (Mod+Enter) checks this first.
  const resultsForRef = useRef('');
  const refreshSearch = useCallback(
    (query: string, stillWanted: () => boolean = () => mountedRef.current): void => {
      void window.helm.songs
        .search(query, field)
        .then((r) => {
          if (!stillWanted()) return;
          setResults(r);
          resultsForRef.current = `${field}\n${query.trim()}`;
          if (field === 'title' && r.length < SECONDARY_TITLE_MAX) {
            void window.helm.songs
              .search(query, 'lyric')
              .then((h) => {
                if (stillWanted()) setLyricHint(h);
              })
              .catch(console.error);
          }
        })
        .catch(console.error);
    },
    [field]
  );

  // Runs after an import commits: refreshLibrary alone only updates `library`, but
  // displayedRows reads `results` instead whenever a query is typed, and `results` is
  // otherwise only repopulated by the [q, field] effect below on the next keystroke. Without
  // re-running the active search here too, a query typed before the import finishes keeps
  // showing the pre-import result set — none of the just-imported songs are findable until
  // the operator types again.
  const onImportCompleted = useCallback((): void => {
    void refreshLibrary(false);
    const query = q.trim();
    if (!query) return;
    refreshSearch(query);
  }, [refreshLibrary, q, refreshSearch]);

  // An import from Settings → Songs. Not gated on `active`: the page is kept alive, and the
  // library should be current before the operator comes back to it. The ref (not the deps)
  // decides, so a new `onImportCompleted` on every keystroke never re-runs the refresh.
  const seenRevisionRef = useRef(libraryRevision);
  useEffect(() => {
    if (libraryRevision === seenRevisionRef.current) return;
    seenRevisionRef.current = libraryRevision;
    onImportCompleted();
  }, [libraryRevision, onImportCompleted]);

  // Re-query on every keystroke (debounced, #15) and field switch (immediate). Empty query
  // shows the library instead (displayedRows only reads `results` when the query is
  // non-empty, so no reset needed). In Title mode the subordinate "Also in lyrics" hint is
  // fetched only AFTER the title results land and only when they are thin
  // (< SECONDARY_TITLE_MAX) — the common fat case previously paid a full lyric-scored
  // search per keystroke (~12x the title cost) and threw the result away
  // (secondaryLyricRows returns [] when titles are not thin).
  useDebouncedSearch(q.trim() ? q : null, field, refreshSearch);

  // ---- The song schedule (opt-in). Rows only point at library songs, so this is an
  // in-service schedule in the grammar's sense: delete at once with Undo, Clear all, the
  // Delete key and Shift-click ranges, the same kit as the Scripture schedule (rules 4, 6).
  const [scheduleItems, setScheduleItems] = useState<SongScheduleItem[]>([]);
  const scheduleUndo = useDeferredRemove<SongScheduleItem>({
    commit: (items) => {
      window.helm.songSchedule
        .removeMany(items.map((r) => r.id))
        .then(applySchedule)
        .catch((err: unknown) => {
          console.error(err);
          window.helm.songSchedule.list().then(applySchedule).catch(console.error);
        });
    },
    restore: () => {
      window.helm.songSchedule.list().then(setScheduleItems).catch(console.error);
    }
  });
  // Every list main hands back goes through here (see `filterPending`); `restore` does not.
  function applySchedule(rows: SongScheduleItem[]): void {
    if (mountedRef.current) setScheduleItems(filterPending(scheduleUndo, rows));
  }
  // Loaded when the schedule is turned on, not at every mount: with it off the page makes
  // no schedule call at all.
  useEffect(() => {
    if (!scheduleEnabled) return;
    window.helm.songSchedule
      .list()
      .then((rows) => {
        applySchedule(rows);
        // At launch the page cues the library's first song. With a set waiting, the set's
        // first song is the one to have ready, as long as the operator has not picked
        // anything yet and nothing of ours is on screen.
        const first = rows[0]?.songId;
        const mayCue = launchCueRef.current;
        launchCueRef.current = false;
        // Not once the operator has picked or stepped anything (those clear the ref), and
        // never while a song is on screen: turning the setting on mid-service must not
        // move the cue.
        if (first && mountedRef.current && mayCue && output !== 'live') {
          setActiveSongId((cur) => (cur === autoCuedIdRef.current ? first : cur));
          setSection(0);
        }
      })
      .catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleEnabled]);
  // A song deleted from the library is gone from main's list too; this keeps the rail
  // honest in the moment between the delete and the next schedule read.
  const schedule = scheduleEnabled ? scheduleItems.filter((r) => library.some((s) => s.id === r.songId)) : [];
  const scheduleSel = useListSelection(schedule.map((r) => r.id));
  // Which list the rail shows. Not remembered across launches: prep ends on Library, and
  // Sunday must open on the set.
  const [railTab, setRailTab] = useState<SongRailTab>('schedule');
  // The schedule list is on screen only on its tab with nothing typed. A picked range
  // belongs to that list: once it is out of sight it is dropped, so no Delete key or
  // Escape can act on rows the operator cannot see.
  const scheduleShowing = scheduleEnabled && railTab === 'schedule' && !q.trim();
  if (!scheduleShowing && scheduleSel.selectedIds.length > 0) scheduleSel.clear();

  // `Added <title>` with Undo, in the rail's toast slot for five seconds: the feedback for
  // an add whose row is out of sight (a search result, a long set), and the way to take a
  // wrong add straight back.
  const justAdded = useTimedUndo<{ rowId: string; songId: string; title: string }>();
  const addToSchedule = (songId: string): Promise<boolean> => {
    // The song may be a schedule row still inside its delete-undo window: main still holds
    // it, so the add would be a duplicate no-op and the commit would then delete it. Close
    // that window first, so this is a real add at the end of the set.
    if (scheduleUndo.pendingNow().some((r) => r.songId === songId)) scheduleUndo.flush();
    const had = new Set(scheduleItems.map((r) => r.id));
    return window.helm.songSchedule
      .add(songId)
      .then((rows) => {
        applySchedule(rows);
        const row = rows.find((r) => r.songId === songId && !had.has(r.id));
        if (!row || !mountedRef.current) return false;
        justAdded.arm({ rowId: row.id, songId, title: library.find((s) => s.id === songId)?.title ?? 'song' });
        return true;
      })
      .catch((err: unknown) => {
        console.error(err);
        return false;
      });
  };
  const undoAdd = (): void => {
    const added = justAdded.pending;
    if (!added) return;
    justAdded.cancel();
    // Like any delete from the set: a queued song goes with its row.
    if (armedNextId === added.songId) setArmedNextId(null);
    rebasePlace([added.rowId]);
    setScheduleItems((rows) => rows.filter((r) => r.id !== added.rowId));
    window.helm.songSchedule.removeMany([added.rowId]).then(applySchedule).catch(console.error);
  };
  // When the row the set's place points at is deleted, the remembered index must count
  // only the rows that are left above it, or N and P step into nothing.
  const rebasePlace = (goneIds: string[]): void => {
    setPlace((p) => {
      if (!p || !goneIds.includes(p.rowId)) return p;
      const at = schedule.findIndex((r) => r.id === p.rowId);
      const above = schedule.slice(0, at < 0 ? p.index : at).filter((r) => !goneIds.includes(r.id)).length;
      return { rowId: p.rowId, index: above };
    });
  };
  const removeScheduled = (ids: string[]): void => {
    const gone = schedule.filter((r) => ids.includes(r.id));
    if (gone.length === 0) return;
    setScheduleItems((rows) => rows.filter((r) => !ids.includes(r.id)));
    if (ids.some((id) => scheduleSel.isSelected(id))) scheduleSel.clear();
    // A queued song goes with its row: nothing the operator just deleted may be what the
    // next Enter puts on screen.
    if (armedNextId && gone.some((r) => r.songId === armedNextId)) setArmedNextId(null);
    rebasePlace(ids);
    justAdded.cancel();
    scheduleUndo.remove(gone);
  };
  // Order only: never touches what is cued, queued or on screen. Optimistic, then main's
  // list is the truth.
  const moveScheduled = (rowId: string, index: number): void => {
    const from = schedule.findIndex((r) => r.id === rowId);
    const to = Math.max(0, Math.min(schedule.length - 1, index));
    if (from < 0 || from === to) return;
    // Main counts rows still inside a delete-undo window; the rail does not. Commit that
    // delete first so both sides count the same list.
    scheduleUndo.flush();
    setScheduleItems(() => {
      const next = [...schedule];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
    window.helm.songSchedule.move(rowId, to).then(applySchedule).catch(console.error);
  };

  const activeSong = library.find((s) => s.id === activeSongId) ?? null;
  const clampedSection = activeSong ? Math.max(0, Math.min(section, activeSong.sections.length - 1)) : 0;
  const currentSectionObj = activeSong ? activeSong.sections[clampedSection] : undefined;

  // Tracks clampedSection for onSongSaved's re-cue (see saveSection below): a save's
  // window.helm.songs.update round-trip can outlast the operator moving the cue, so the
  // resolve handler must read where they are NOW rather than the section captured at
  // the keypress render. Refs may only be written outside of render (react-hooks/refs),
  // so this syncs via effect rather than during the render body.
  const sectionRef = useRef(clampedSection);
  useEffect(() => {
    sectionRef.current = clampedSection;
  }, [clampedSection]);

  // Live lock (spec §1): while a song is live, the center is bound to it and list clicks
  // arm instead of selecting. parseSongKey is null for scripture/media keys, so a
  // cross-kind live screen leaves the Songs list in its normal select-to-cue behavior.
  const liveParsed = parseSongKey(liveKey);
  const locked = output === 'live' && liveParsed !== null;
  const armed = locked && armedNextId ? (library.find((s) => s.id === armedNextId) ?? null) : null;

  // Cue on every song/section change.
  useEffect(() => {
    if (!activeSong || !currentSectionObj) return;
    const key = keyForSong(activeSong.id, clampedSection);
    const slide = slideFor(activeSong, currentSectionObj);
    window.helm.presentation.cue(key, slide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSong?.id, clampedSection]);

  // Set when a switch commits, cleared once the broadcast confirms the new live key — the
  // reconciling effect below must not snap the selection back to the OLD live song in the
  // gap between our goLive() send and the state broadcast returning.
  const pendingSwitchRef = useRef<string | null>(null);

  // Center lock reconciliation (spec §1): while locked, the selection must equal the live
  // song. Divergence is either the commit transient (latched above — skip until the
  // broadcast catches up) or an external live change; reselect the live song for the
  // latter. A live song missing from the library (deleted while live) falls back to
  // unlocked behavior untouched.
  //
  // Unlike the two blocks below, this one stays a real effect: it has to read/write
  // `pendingSwitchRef`, and refs may only be touched outside of render (react-hooks/refs)
  // — an effect body is exactly that. The reconciling setState calls are then deferred
  // into a timeout rather than called inline in the effect body, since a same-tick
  // setState there is exactly the render-cascade shape react-hooks/set-state-in-effect
  // flags (see SermonMode.tsx's scripture-lookup effect for the same deferral).
  useEffect(() => {
    if (!locked || !liveParsed) {
      pendingSwitchRef.current = null;
      return;
    }
    if (pendingSwitchRef.current) {
      if (liveParsed.songId === pendingSwitchRef.current) pendingSwitchRef.current = null;
      return;
    }
    if (activeSongId === liveParsed.songId) return;
    if (!library.some((s) => s.id === liveParsed.songId)) return;
    const songId = liveParsed.songId;
    const sectionIdx = liveParsed.section;
    const t = setTimeout(() => {
      setActiveSongId(songId);
      setSection(sectionIdx);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, liveParsed?.songId, liveParsed?.section, activeSongId, library]);

  // Cross-kind takeover (scripture/media grabs the screen while a song was live): the song
  // flow the arm was staged for is over — plain disarm, selection untouched (spec §1).
  // Same render-time-adjustment shape as above (guarded, idempotent).
  if (!locked && output === 'live' && armedNextId !== null) {
    setArmedNextId(null);
  }

  // Take-down converts the arm to the selection (spec §1): arm mid-song, take down at the
  // song's end, and the next song is staged in the hero — and, via the cue effect, on the
  // leader (which follows the cue while output is down). `prevOutput` mirrors the previous
  // render's output (same render-time-adjustment shape as above) so every take-down path
  // (button, Escape, logo toggle) converts identically, exactly once per live→non-live
  // transition.
  const [prevOutput, setPrevOutput] = useState(output);
  if (output !== prevOutput) {
    const wasLive = prevOutput === 'live';
    setPrevOutput(output);
    if (wasLive && output !== 'live' && armedNextId) {
      const armedSongNow = library.find((s) => s.id === armedNextId) ?? null;
      setArmedNextId(null);
      if (armedSongNow) {
        setActiveSongId(armedSongNow.id);
        setSection(0);
      }
    }
  }

  // A quick-edit in flight belongs to ONE song; if the selection moves (arrow keys,
  // live-lock reconciliation, switch commit), the editor must not survive onto the
  // next song's section at the same index. Same render-time-adjustment shape as
  // `prevOutput` above.
  const [editingSongId, setEditingSongId] = useState(activeSongId);
  if (editingSongId !== activeSongId) {
    setEditingSongId(activeSongId);
    if (editingSection !== null) setEditingSection(null);
    if (editError) setEditError(false);
  }

  const selectSong = (id: string): void => {
    launchCueRef.current = false;
    if (locked && liveParsed) {
      if (id === liveParsed.songId) {
        // Clicking the live song's row: back to base — disarm and make sure the center
        // really is on the live song (it always should be; belt and suspenders).
        setArmedNextId(null);
        if (activeSongId !== id) {
          setActiveSongId(id);
          setSection(liveParsed.section);
        }
        return;
      }
      // Toggle off on the armed row, arm on any other row. Arming is silent: no selection
      // change, no cue, no screen traffic — Enter or Go live commits.
      setArmedNextId((cur) => (cur === id ? null : id));
      return;
    }
    setActiveSongId(id);
    setSection(0);
  };

  // Double-click a search result (#58). `selectSong` ARMS when another song is live —
  // the operator's usual "queue this next" gesture. A double-click says take it now, so
  // it bypasses arming entirely and commits section 0 — unless the song is already live
  // (#76), where section 0 would be a different key and the projector would jump back to
  // the top mid-song; the live song's row re-takes its live section instead, which main
  // treats as a no-op. Resolves out of `library` (the full Song list loaded at mount);
  // the `songs.get` fallback covers a result whose song is somehow not in it, so a
  // double-click is never silently dropped.
  const activateSong = (id: string): void => {
    // Claim the take BEFORE branching, cached path included: that is what cancels an
    // earlier double-click still waiting on its own `songs.get` (see useTakeGuard). The
    // guard subsumes the mountedRef check this used to make — unmount cancels too.
    const wanted = beginTake();
    const idx = locked && liveParsed?.songId === id ? liveParsed.section : 0;
    const known = library.find((s) => s.id === id);
    if (known) {
      takeSectionLive(known, idx);
      return;
    }
    void window.helm.songs
      .get(id)
      .then((s) => {
        if (s && wanted()) takeSectionLive(s, idx);
      })
      .catch(console.error);
  };

  // One post-save path for both editors (spec §4): refresh the library row, keep an
  // active search honest, and re-cue so the leader — and, via applyCue's same-flow
  // swap, a live projector — shows the corrected text. cue, never goLive: goLive on
  // the already-live key means take-down.
  const onSongSaved = (song: Song): void => {
    setLibrary((prev) => prev.map((s) => (s.id === song.id ? song : s)));
    const query = q.trim();
    if (query) refreshSearch(query);
    if (song.id === activeSongId && song.sections.length) {
      // Read the live ref, not the closed-over clampedSection: the save this callback
      // resolves for may have been in flight while the operator moved the cue.
      const idx = Math.max(0, Math.min(sectionRef.current, song.sections.length - 1));
      window.helm.presentation.cue(keyForSong(song.id, idx), slideFor(song, song.sections[idx]));
    }
  };

  // A key save touches only the key columns and hands back the Song, so every copy of it on
  // this page (library, search results, the lyric hint) takes the new key with no refetch.
  // Deliberately no cue: nothing the key picker does may call a screen verb (applyCue
  // included), so the new key reaches the leader view with the next cue, not this one.
  const applySavedKey = (song: Song): void => {
    if (!mountedRef.current) return;
    setLibrary((prev) => prev.map((s) => (s.id === song.id ? song : s)));
    const swap = (rs: SongSearchResult[]): SongSearchResult[] => rs.map((r) => (r.song.id === song.id ? { ...r, song } : r));
    setResults(swap);
    setLyricHint(swap);
  };
  const saveMusicKey = (songId: string, musicKey: MusicKey | null): void => {
    window.helm.songs.setMusicKey(songId, musicKey, 'typed').then(applySavedKey, console.error);
  };
  const closeKeyPicker = useCallback((): void => setKeyPicker(null), []);
  const closeKeysWindow = useCallback((): void => setKeysOpen(false), []);
  const toggleHeroKeyPicker = (songId: string, anchor: HTMLElement): void =>
    setKeyPicker((cur) => (cur?.anchor === anchor ? null : { songId, anchor, toggles: true }));

  // The song library is one of the two lists that CONFIRM rather than undo (#90); the media
  // library is the other. useLibraryDelete says why, and is the one implementation of it.
  const libraryDelete = useLibraryDelete(contextMenu);

  const onSectionContextMenu = (i: number, e: ReactMouseEvent): void => {
    // Disarm the song-delete confirm here too, not just in onSongContextMenu:
    // `contextMenu.update` rewrites WHICHEVER menu is open, so a timer left running from a
    // song row would, four seconds later, silently turn this section menu into the song
    // menu — its Edit would open the song editor and a destructive item would appear
    // unprompted over a control the operator never right-clicked.
    libraryDelete.disarm();
    contextMenu.open(e, [
      { label: 'Edit', onSelect: () => { setEditError(false); setEditingSection(i); } }
    ]);
  };

  // Guards against a second Enter firing a duplicate update while the first
  // songs:update round-trip is still in flight.
  const savingSectionRef = useRef(false);

  const saveSection = (i: number, rawLines: string[]): void => {
    if (savingSectionRef.current) return;
    const song = activeSong;
    const prev = song?.sections[i];
    if (!song || !prev) {
      setEditingSection(null);
      return;
    }
    const lines = rawLines.map((l) => l.trim()).filter(Boolean);
    // Blank or unchanged drafts cancel — no half-saved state, no empty sections.
    if (!lines.length || lines.join('\n') === prev.lines.join('\n')) {
      setEditingSection(null);
      return;
    }
    const sections = song.sections.map((s, j) => (j === i ? { ...s, lines } : s));
    const input: UpdateSongInput = { title: song.title, sections };
    if (song.author) input.author = song.author;
    if (song.key) input.key = song.key;
    savingSectionRef.current = true;
    window.helm.songs.update(song.id, input).then(
      (saved) => {
        savingSectionRef.current = false;
        setEditingSection(null);
        setEditError(false);
        onSongSaved(saved);
      },
      () => {
        savingSectionRef.current = false;
        setEditError(true);
      }
    );
  };

  const [editModalSongId, setEditModalSongId] = useState<string | null>(null);
  const editTarget = editModalSongId ? (library.find((s) => s.id === editModalSongId) ?? null) : null;

  const onEditSong = (id: string): void => setEditModalSongId(id);

  const removeSong = (id: string): void => {
    window.helm.songs
      .remove(id)
      .then((songs) => {
        if (!mountedRef.current) return;
        setLibrary(songs);
        // An active query holds its own copy of the row; drop it there too, or the song
        // stays clickable until the next keystroke re-runs the search.
        setResults((r) => r.filter((x) => x.song.id !== id));
        setLyricHint((r) => r.filter((x) => x.song.id !== id));
        if (armedNextId === id) setArmedNextId(null);
        if (activeSongId === id) {
          // `library` here is the pre-removal list, which is what pickNeighborId needs to
          // work out which row took its place.
          const next = pickNeighborId(library, [id]);
          setActiveSongId(next || null);
          setSection(0);
        }
      })
      .catch(console.error);
  };

  const onSongContextMenu = (id: string, e: ReactMouseEvent): void => {
    // The row itself, read now: a synthetic event's currentTarget is gone once it returns.
    const row = e.currentTarget as HTMLElement;
    libraryDelete.open(e, {
      before: [
        ...(scheduleEnabled
          ? [
              schedule.some((r) => r.songId === id)
                ? { label: 'In the schedule', disabled: true, onSelect: () => {} }
                : { label: 'Add to the schedule', onSelect: () => void addToSchedule(id) }
            ]
          : []),
        { label: 'Edit', onSelect: () => onEditSong(id) },
        { label: 'Set key', onSelect: () => setKeyPicker({ songId: id, anchor: row, toggles: false }) }
      ],
      // Refuse to delete the song the congregation is currently reading. `sameFlow` would
      // keep its lyrics on the projector with no library row behind them, and the center
      // stays live-locked against a song that no longer exists.
      isLive: output === 'live' && liveParsed?.songId === id,
      onDelete: () => removeSong(id)
    });
  };

  const onQuickAddSaved = (song: Song): void => {
    setLibrary((prev) => [...prev, song]);
    selectSong(song.id);
  };

  const hasQuery = !!q.trim();
  const liveSongId = locked && liveParsed ? liveParsed.songId : null;
  const displayedRows: SongRow[] = hasQuery
    ? results.slice(0, 9).map((r) => toRow(r.song, r.snippet, activeSongId, armed?.id ?? null, liveSongId))
    : library.map((s) => toRow(s, '', activeSongId, armed?.id ?? null, liveSongId));
  const noResults = hasQuery && results.length === 0;
  const secondaryResults =
    field === 'title' && hasQuery ? secondaryLyricRows(results, lyricHint, SECONDARY_TITLE_MAX, SECONDARY_LIMIT) : [];
  const secondaryRows: SongRow[] = secondaryResults.map((r) => toRow(r.song, r.snippet, activeSongId, null, liveSongId));

  // Songs that have been on screen since the app opened: their schedule rows dim, which
  // is the set's "how far along are we". Session-only; a song sung twice is still one mark.
  const [sungIds, setSungIds] = useState<ReadonlySet<string>>(new Set());
  if (liveSongId && !sungIds.has(liveSongId)) setSungIds(new Set([...sungIds, liveSongId]));

  // The operator's place in the set: the schedule row of the queued, live or cued song,
  // whichever comes first. Remembered when none of them is in the schedule (an unplanned
  // song, or the row was deleted), so N carries on from where the set was left instead of
  // starting it again. The index covers a place row that has since been deleted.
  const placeNow = [armed?.id, liveSongId, activeSongId]
    .map((id) => schedule.findIndex((r) => r.songId === id))
    .find((i) => i >= 0);
  const [place, setPlace] = useState<{ rowId: string; index: number } | null>(null);
  if (placeNow !== undefined && (place?.rowId !== schedule[placeNow].id || place.index !== placeNow)) {
    setPlace({ rowId: schedule[placeNow].id, index: placeNow });
  }
  // What is live, queued or cued but not in the set, for the Schedule tab to list.
  const offScheduleRows: SongRow[] = scheduleEnabled
    ? [liveSongId, armed?.id ?? null, activeSongId]
        .filter((id, i, all): id is string => !!id && all.indexOf(id) === i && !schedule.some((r) => r.songId === id))
        .flatMap((id) => {
          const song = library.find((s) => s.id === id);
          return song ? [toRow(song, '', activeSongId, armed?.id ?? null, liveSongId)] : [];
        })
    : [];

  const scheduleRows: ScheduledSongRow[] = schedule.flatMap((item) => {
    const song = library.find((s) => s.id === item.songId);
    if (!song) return [];
    return [
      {
        ...toRow(song, '', activeSongId, armed?.id ?? null, liveSongId),
        rowId: item.id,
        isSelected: scheduleSel.selectedIds.length > 1 && scheduleSel.isSelected(item.id),
        isSung: sungIds.has(item.songId)
      }
    ];
  });
  const songIdOfRow = (rowId: string): string | null => schedule.find((r) => r.id === rowId)?.songId ?? null;
  const onScheduleRowContextMenu = (rowId: string, e: ReactMouseEvent): void => {
    libraryDelete.disarm();
    const i = schedule.findIndex((r) => r.id === rowId);
    const songId = songIdOfRow(rowId);
    if (i < 0 || !songId) return;
    const row = e.currentTarget as HTMLElement;
    const inRange = scheduleSel.isSelected(rowId) && scheduleSel.selectedIds.length > 1;
    contextMenu.open(e, [
      // Single-row entries, like Edit and Set key on a library row (rule 6).
      ...(inRange
        ? []
        : [
            { label: 'Move up', disabled: i === 0, onSelect: () => moveScheduled(rowId, i - 1) },
            { label: 'Move down', disabled: i === schedule.length - 1, onSelect: () => moveScheduled(rowId, i + 1) },
            { label: 'Set key', onSelect: () => setKeyPicker({ songId, anchor: row, toggles: false }) }
          ]),
      ...deleteMenuItems(scheduleSel, rowId, 'songs', removeScheduled)
    ]);
  };
  const scheduleRail: SongScheduleRailProps | undefined = scheduleEnabled
    ? {
        tab: railTab,
        onTab: setRailTab,
        offScheduleRows,
        revealRowId: justAdded.pending?.rowId ?? null,
        rows: scheduleRows,
        scheduledIds: new Set(schedule.map((r) => r.songId)),
        onAdd: (songId) => void addToSchedule(songId),
        onRowClick: (rowId, e) => {
          if (e.shiftKey) {
            scheduleSel.selectTo(rowId);
            return;
          }
          scheduleSel.select(rowId);
          const songId = songIdOfRow(rowId);
          if (songId) selectSong(songId);
        },
        onRowDoubleClick: (rowId, e) => {
          const songId = songIdOfRow(rowId);
          if (songId && !e.shiftKey) activateSong(songId);
        },
        onRowContextMenu: onScheduleRowContextMenu,
        onMove: moveScheduled,
        onClearAll: () => removeScheduled(schedule.map((r) => r.id)),
        // The newer action owns the toast. A delete cancels a pending `Added`, so an
        // `Added` still pending is always the newer of the two.
        undo: justAdded.pending
          ? { label: justAdded.pending.title, message: `Added ${justAdded.pending.title}`, onUndo: undoAdd }
          : scheduleUndo.pending
            ? {
                label:
                  scheduleUndo.pending.length === 1
                    ? (library.find((s) => s.id === scheduleUndo.pending?.[0]?.songId)?.title ?? 'song')
                    : `${scheduleUndo.pending.length} songs`,
                onUndo: scheduleUndo.undo
              }
            : null
      }
    : undefined;

  // The schedule's step keys (N / P): the same as a click on the row after (or before) the
  // song that is queued, live or cued, whichever comes first. So it cues, or queues while a
  // song is live, and never moves the screen; Enter takes it.
  const stepSchedule = (dir: 1 | -1): void => {
    if (!schedule.length) return;
    let next: number;
    if (placeNow !== undefined) next = placeNow + dir;
    else if (place) {
      // Off the set (an unplanned song): carry on from where it was left. If that row is
      // gone, the row now in its slot is the next one.
      const kept = schedule.findIndex((r) => r.id === place.rowId);
      next = kept >= 0 ? kept + dir : dir === 1 ? place.index : Math.min(place.index, schedule.length) - 1;
    } else next = dir === 1 ? 0 : schedule.length - 1;
    const target = schedule[next];
    if (!target) return;
    scheduleSel.select(target.id);
    selectSong(target.songId);
  };

  const onInputKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' && scheduleEnabled && (e.metaKey || e.ctrlKey)) {
      // Building the schedule from the keyboard: Mod+Enter files the top match and clears
      // the field for the next title. Stopped here so no page-level binding sees it.
      e.preventDefault();
      e.stopPropagation();
      const query = q.trim();
      if (!query) return;
      // The field clears only when a song really went in: a miss (no match, or a song
      // already in the set) leaves the words there to fix.
      const addTop = (top: Song | undefined): void => {
        if (top) void addToSchedule(top.id).then((added) => added && mountedRef.current && setQ(''));
      };
      if (resultsForRef.current === `${field}\n${query}`) addTop(results[0]?.song);
      // Typed faster than the search answers: ask for this exact query rather than file
      // the top match of the one before it.
      else window.helm.songs.search(query, field).then((r) => addTop(r[0]?.song), console.error);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (displayedRows.length) selectSong(displayedRows[0].id);
    } else if (e.key === 'Escape') {
      // One key, one action: a non-empty query consumes the press (clear only); the next
      // press falls through to the global escape chain (disarm → blur → take down).
      if (q) {
        e.stopPropagation();
        setQ('');
      }
    }
  };

  const curKey = activeSong ? keyForSong(activeSong.id, clampedSection) : null;
  // `sameFlow`, not key equality: within the live song the cue effect hot-updates the
  // screen (main's `applyCue` follows same-flow keys), so a section change leaves the verb
  // nothing to do — not one broadcast round-trip later. Key equality here made the button
  // flash green for the gap between the cue send and the liveKey broadcast returning.
  const cuedIsLive = output === 'live' && sameFlow(liveKey, curKey);

  // Auto-fit the hero lyric to its box (LeaderView's mechanism). Width changes — window
  // resize, panel drags, rail collapse — re-measure via useFitText's ResizeObserver, so
  // the deps only need to cover content identity: which section, and its lines
  // (currentSectionObj is a fresh object after a save).
  const heroFitRef = useRef<HTMLDivElement | null>(null);
  const heroContentRef = useRef<HTMLDivElement | null>(null);
  useFitText(heroFitRef, heroContentRef, currentSectionObj ? HERO_BAND : null, [
    activeSong?.id,
    clampedSection,
    currentSectionObj
  ]);

  // The primary verb only ever means "put this on screen" (#85). When the cued section is
  // already the one up there it has nothing left to do, so it stops here rather than
  // reaching main's `goLive` — which reads a repeat of the live key as a take-down. The
  // button ghosts in the same state, and Enter, its keyboard twin, lands here and stops.
  const goLive = (): void => {
    if (!activeSong || !currentSectionObj || !curKey || cuedIsLive) return;
    window.helm.presentation.goLive(curKey, slideFor(activeSong, currentSectionObj));
  };

  const commitSwitch = (): void => {
    if (!armed || !armed.sections.length) {
      setArmedNextId(null);
      return;
    }
    if (liveParsed?.songId === armed.id || pendingSwitchRef.current === armed.id) {
      // Divergence-window hole: the armed song can already BE the live song if it was
      // re-armed after a prior commitSwitch's goLive() send but before that broadcast's
      // liveKey landed (selection already moved, reconciliation not yet caught up — see
      // pendingSwitchRef above). goLive on an already-live key means "take down" in main,
      // so just disarm here instead of re-sending it; the reconciliation effect has
      // already (or is about to) put the selection on this song. The pendingSwitchRef arm
      // covers the same divergence window one round trip earlier: a re-arm + re-commit
      // before the broadcast even lands, when liveParsed is still stale.
      setArmedNextId(null);
      if (activeSongId !== armed.id) {
        setActiveSongId(armed.id);
        setSection(0);
      }
      return;
    }
    pendingSwitchRef.current = armed.id;
    window.helm.presentation.goLive(keyForSong(armed.id, 0), slideFor(armed, armed.sections[0]));
    setActiveSongId(armed.id);
    setSection(0);
    setArmedNextId(null);
  };

  const takeDown = (): void => {
    window.helm.presentation.setOutput('black');
  };

  const step = (dir: number): void => {
    launchCueRef.current = false;
    if (!activeSong) return;
    const n = activeSong.sections.length;
    setSection((s) => Math.max(0, Math.min(n - 1, s + dir)));
  };

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Song-search hotkey (#52). App switches to Songs and bumps the nonce in one batch, so
  // this page is already on screen (display:contents) when the effect runs and the input
  // can take focus. One effect suffices — unlike SermonMode's lookup there is no track to
  // force first. The ref makes it idempotent per press: a later rerender with the same
  // nonce (or `active` flipping) must not steal focus back into the box.
  const focusedSearchRef = useRef(0);
  useEffect(() => {
    if (!active || searchNonce === 0 || searchNonce === focusedSearchRef.current) return;
    focusedSearchRef.current = searchNonce;
    searchInputRef.current?.focus();
  }, [searchNonce, active]);

  // Section-jump hotkeys (chorus/bridge/tag/verse-N). The jump always moves the
  // selection; the projector follows ONLY when this song is already live — then the
  // target section goes live in the same keypress. On logo/black, or when a different
  // song is live, it's a quiet cue (the cue effect above fires off the section change).
  const jumpSection = (idx: number | null): void => {
    if (idx === null || !activeSong) return;
    const target = activeSong.sections[idx];
    if (!target) return;
    launchCueRef.current = false;
    setSection(idx);
    const liveSong = liveParsed;
    const key = keyForSong(activeSong.id, idx);
    // liveKey !== key: goLive on the already-live key means "take down" in main — a
    // no-op jump must not black the screen.
    if (output === 'live' && liveSong?.songId === activeSong.id && liveKey !== key) {
      window.helm.presentation.goLive(key, slideFor(activeSong, target));
    }
  };

  // Double-click a section card (#58). Unlike `jumpSection` — which only follows a
  // projector already showing THIS song — a double-click is a deliberate takeover and
  // starts projecting from black or from another flow. `take` is idempotent, so
  // double-clicking the section already on screen is a no-op, not a take-down.
  //
  // Latches `pendingSwitchRef` before the send for exactly the reason `commitSwitch` does:
  // this moves the selection to `song` in the same commit that asks main for the screen,
  // but `liveParsed` still names the OLD song until the broadcast lands. Without the latch
  // the reconciliation effect above sees that divergence, reads it as an external live
  // change, and its 0ms timer — which always beats the round trip — snaps the selection
  // back to the previous song, re-cueing it onto the leader while the new song is what's
  // actually live.
  //
  // But only when the take can change what is live (#77): main returns state by identity
  // for an already-live key and skips the broadcast, so a latch set for that take would
  // have nothing to clear it and the reconciler would skip its next pass.
  const takeSectionLive = (song: Song, idx: number): void => {
    const target = song.sections[idx];
    if (!target) return;
    launchCueRef.current = false;
    const key = keyForSong(song.id, idx);
    if (!(output === 'live' && liveKey === key)) pendingSwitchRef.current = song.id;
    setActiveSongId(song.id);
    setSection(idx);
    setArmedNextId(null);
    window.helm.presentation.take(key, slideFor(song, target));
  };

  const activateSection = (i: number): void => {
    if (activeSong) takeSectionLive(activeSong, i);
  };

  const onAction = (a: ResolvedHotkey): void => {
    if (a.id === 'focus.search') {
      searchInputRef.current?.focus();
      return;
    }
    if (a.id === 'field.clear') {
      setQ('');
      return;
    }
    if (a.id === 'song.scheduleNext' || a.id === 'song.schedulePrev') {
      if (scheduleEnabled) stepSchedule(a.id === 'song.scheduleNext' ? 1 : -1);
      return;
    }
    if (!activeSong) return;
    if (a.id === 'song.chorus') jumpSection(chorusJump(activeSong.sections, clampedSection));
    else if (a.id === 'song.bridge') jumpSection(labelJump(activeSong.sections, 'bridge'));
    else if (a.id === 'song.tag') jumpSection(labelJump(activeSong.sections, 'tag'));
    else if (a.id === 'song.verse' && a.digit) jumpSection(verseJump(activeSong.sections, a.digit));
  };

  // Register this mode's keyboard delegate on every render so the closure below always
  // sees current state. LAYOUT effect, not a passive one: this ref is an imperative
  // handle that App's document keydown listener reads at dispatch time, so it must be in
  // sync with the commit that is on screen. A passive effect flushes in a later task, and
  // a keypress landing in that window would be answered by the previous render's closure
  // — Escape closing a modal that is already gone, Enter going live on a stale section.
  // (React attaches useImperativeHandle with layout timing for the same reason.)
  //
  // While inactive, skip touching the ref entirely rather than nulling it: App keeps both
  // Songs and Sermon mounted (keep-alive contract), so a mode
  // switch re-runs both modes' effects in the same commit — if the inactive mode's body
  // wrote null unconditionally, it could run *after* the newly-active mode's effect in
  // tree order and clobber the handler it just registered. Deactivation is instead
  // handled by this effect's own cleanup (below), which only fires when this mode was
  // the one that last set the ref.
  useLayoutEffect(() => {
    if (!active) return;
    keyHandlerRef.current = {
      onEscape: () =>
        runEscapeLadder({
          // QuickAdd wins if somehow both are open; only one can be opened from the UI.
          closeOverlay: () => {
            // The picker steps back through its own layers and stops the press itself; this
            // rung only matters if a press ever got past it, and then it closes, never blacks.
            if (keyPicker) {
              setKeyPicker(null);
              return true;
            }
            if (quickAddOpen) {
              setQuickAddOpen(false);
              return true;
            }
            if (importOpen) {
              // Swallow the press while a commit runs: the wizard holds the only record of
              // which songs failed to read (SongImport's `dismissible` guards the other half).
              if (!importInFlight) setImportOpen(false);
              return true;
            }
            if (editModalSongId) {
              setEditModalSongId(null);
              return true;
            }
            // The window steps back through its own layers (picker, search field) and stops
            // those presses itself; one that gets past them closes it, never blacks.
            if (keysOpen) {
              setKeysOpen(false);
              return true;
            }
            return false;
          },
          cancelEdit: () => {
            if (editingSection === null) return false;
            setEditingSection(null);
            setEditError(false);
            return true;
          },
          // The queued (armed) song is this page's selection: drop it before the screen.
          clearSelection: () => {
            if (armedNextId) {
              setArmedNextId(null);
              return true;
            }
            // A picked range in the schedule goes before the screen does.
            return scheduleShowing && scheduleSel.selectedIds.length > 1 ? clearSelectionRung(scheduleSel)() : false;
          },
          takeDown: takeDownWhenLive(output, takeDown)
        }),
      // The Song keys window owns ↑/↓; no navigation binding may step (and so cue) under it.
      onArrow: keysOpen ? () => {} : step,
      onGoLive: armed ? commitSwitch : goLive,
      // The key picker and the Song keys window count: Enter must save a key there, never
      // reach Go live.
      isModalOpen: () => quickAddOpen || importOpen || editModalSongId !== null || keyPicker !== null || keysOpen,
      // Delete / Backspace reaches the schedule only, and only a picked range: a plain
      // click also cues the song, so a bare key after one click deletes nothing. The
      // library never answers the key (rule 4 carve-out).
      ...(scheduleShowing && scheduleSel.selectedIds.length > 1
        ? { onDelete: () => removeScheduled(scheduleSel.selectedIds) }
        : {}),
      onAction
    };
    return () => {
      keyHandlerRef.current = null;
    };
  });

  const status = screenStatus({ output, liveKey }, 'songs');
  const outColor = screenToneColor(T, status.tone);
  const projText = status.text;

  const emptyText = `No match for “${q}”. Try another word, or add it as a new song above.`;

  // ---------------- styles ----------------
  const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', gap: '1px', background: T.hairline };
  const projBarStyle: CSSProperties = statusChipStyle(outColor);
  const projDotStyle: CSSProperties = statusDotStyle(outColor, status.tone === 'live');
  const bigVerseWrapStyle: CSSProperties = {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    // hidden, not auto: the fit below guarantees the section fits, and a scrollbar
    // appearing mid-measure would change the box being measured.
    overflow: 'hidden',
    position: 'relative',
    borderRadius: '14px',
    background: T.panel,
    boxShadow: cuedIsLive ? liveRing(T) : `inset 0 0 0 1px ${T.hairline}`
  };
  const bigVerseLabelStyle: CSSProperties = {
    flexShrink: 0,
    // One line, always: the label is longer while live (`NOW SINGING · `), and a wrap at
    // the take would shrink the fit box under it and re-size the lyric (rule 5). The side
    // padding is symmetric and clears the LIVE badge in the top right corner. When the
    // hero is too narrow for both, the words give way before the section name does.
    padding: '18px 76px 0',
    display: 'flex',
    justifyContent: 'center',
    minHeight: '34px',
    boxSizing: 'border-box',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    fontFamily: MONO,
    fontSize: '12px',
    letterSpacing: '0.14em',
    textTransform: 'uppercase',
    color: cuedIsLive ? T.accent : T.dim,
    fontWeight: 500
  };
  const nowSingingStyle: CSSProperties = { flex: '0 1000 auto', minWidth: 0, overflow: 'hidden', whiteSpace: 'pre' };
  const sectionNameStyle: CSSProperties = { flex: '0 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' };
  // The fit-measurement box (same shape as LeaderView's heroMiddle): containerType for
  // cqmin — useFitText reads/writes FIT_SIZE_VAR in cqmin, which must resolve against
  // this element — and overflow:hidden so "fits" means "visible". Margin, not padding:
  // useFitText compares scrollHeight against clientHeight, and clientHeight includes
  // padding, so padded space would count as room to grow into while not being visible-safe.
  const heroFitStyle: CSSProperties = {
    flex: 1,
    minHeight: 0,
    margin: '12px 24px 20px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    containerType: 'size',
    overflow: 'hidden'
  };
  const bigLineStyle: CSSProperties = {
    fontWeight: 700,
    fontSize: HERO_LINE_FONT,
    lineHeight: 1.22,
    letterSpacing: '-0.012em',
    // The projector's contract: one authored line = one visual line. The fit shrinks the
    // text instead of wrapping it, so the leader up front never sees line breaks the
    // congregation doesn't.
    whiteSpace: 'nowrap',
    color: T.text
  };
  // The rail (divider + panel, or the collapsed stub) lives in a width-animated wrapper:
  // collapsing glides the width shut rather than snapping it, and the hero — whose
  // auto-fit re-measures through its ResizeObserver every frame of the transition —
  // scales its lyric smoothly into the freed space. The transition is disabled while the
  // divider is being dragged, where it would lag the cursor.
  const railWrapStyle: CSSProperties = {
    width: railCollapsed ? '30px' : `${sectionPanel.width + 12}px`,
    flexShrink: 0,
    display: 'flex',
    justifyContent: 'flex-end',
    overflow: 'hidden',
    transition: sectionPanel.dragging ? 'none' : 'width 240ms ease'
  };
  // Collapsed-rail stub: a slim strip where the rail was, whose whole surface re-opens
  // it. The hero absorbs the freed width, and — being width-bound — its lyric grows.
  const railStubStyle: CSSProperties = {
    width: '30px',
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '10px',
    padding: '14px 0',
    border: 'none',
    borderRadius: '11px',
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.hairline}`,
    color: T.faint,
    cursor: 'pointer'
  };
  const railStubLabelStyle: CSSProperties = {
    writingMode: 'vertical-rl',
    fontFamily: MONO,
    fontSize: '10px',
    letterSpacing: '0.14em',
    fontWeight: 600
  };
  const heroMetaStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    height: '22px',
    marginTop: '2px',
    fontSize: '13px',
    color: T.dim,
    minWidth: 0,
    whiteSpace: 'nowrap'
  };
  const heroAuthorStyle: CSSProperties = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' };
  const heroKeyBtnStyle = (hasKey: boolean): CSSProperties => ({
    height: '22px',
    // Padding cancelled by margin: the text sits where plain text would, the wash has room.
    padding: '0 5px',
    margin: '0 -5px',
    borderRadius: '6px',
    fontSize: '13px',
    // A key the band needs reads in full text colour; the Set key invitation stays faint.
    fontWeight: hasKey ? 600 : 500,
    color: hasKey ? T.text : T.faint,
    flexShrink: 0,
    maxWidth: '180px',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  });
  const ghostBtn = transportGhostBtn(T);
  // A switch is always something to put on screen, so an arm re-arms the primary slot even
  // when the cued section is the live one.
  const canGoLive = !!armed || (!!activeSong && !!currentSectionObj && !cuedIsLive);
  const canTakeDown = output === 'live';
  const goLiveStyle = primaryBtnStyle(T, canGoLive ? 'go' : 'ghost');
  const takeDownStyle = primaryBtnStyle(T, canTakeDown ? 'down' : 'ghost');
  return (
    <div style={rootStyle}>
      <SongSearchRail
        theme={T}
        width={listPanel.width}
        q={q}
        setQ={setQ}
        field={field}
        setField={setField}
        rows={displayedRows}
        secondaryRows={secondaryRows}
        noResults={noResults}
        emptyText={emptyText}
        onKeyDown={onInputKeyDown}
        onSelect={selectSong}
        onActivate={activateSong}
        onAddSong={() => {
          setQuickAddTitle(q.trim());
          setQuickAddOpen(true);
        }}
        onImportSongs={() => setImportOpen(true)}
        onFillKeys={() => {
          setKeyPicker(null);
          setKeysOpen(true);
        }}
        libraryEmpty={library.length === 0}
        locked={locked}
        onRowContextMenu={onSongContextMenu}
        inputRef={searchInputRef}
        schedule={scheduleRail}
      />

      <PanelDivider active={listPanel.dragging} onMouseDown={listPanel.startDrag} background={T.appBg} />

      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', padding: '16px 10px 16px 12px', background: T.appBg }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '14px', flexShrink: 0 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: '25px', letterSpacing: '-0.015em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {activeSong?.title ?? ''}
            </div>
            {/* The meta line: author, then `Key Eb` or a faint `Set key`. A fixed height, so
                the title row (and the transport under it) never moves with the key (rules 2, 5). */}
            <div style={heroMetaStyle} data-hero-meta>
              {!!activeSong?.author && <span style={heroAuthorStyle}>{activeSong.author}</span>}
              {!!activeSong?.author && <span aria-hidden style={{ color: T.faint, flexShrink: 0 }}>·</span>}
              {activeSong && (
                <button
                  style={heroKeyBtnStyle(!!activeSong.key)}
                  data-hero-key
                  aria-haspopup="dialog"
                  aria-expanded={keyPicker?.songId === activeSong.id && keyPicker.toggles}
                  onClick={(e) => toggleHeroKeyPicker(activeSong.id, e.currentTarget)}
                  title={activeSong.key ? 'Change the key' : "Set this song's key"}
                >
                  {activeSong.key ? `Key ${activeSong.key}` : 'Set key'}
                </button>
              )}
            </div>
          </div>
          <div style={projBarStyle} data-status-chip>
            <span style={projDotStyle} />
            <span style={{ fontFamily: MONO, fontSize: '11.5px', letterSpacing: '0.06em' }}>{projText}</span>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: '2px' }}>
          <div style={bigVerseWrapStyle} data-hero-card>
            {/* Absolutely positioned, so the fit box (heroFitRef) never re-measures for it. */}
            {cuedIsLive && (
              <LiveBadge theme={T} chip style={{ position: 'absolute', top: '14px', right: '16px', zIndex: 1 }} />
            )}
            {/* The cued section's name; `NOW SINGING` leads it only while that section is on the
                audience screen, never while the screen is black or showing something else. */}
            <div style={bigVerseLabelStyle} data-hero-label>
              {cuedIsLive && !!currentSectionObj?.label && <span style={nowSingingStyle}>{`${NOW_SINGING} · `}</span>}
              <span style={sectionNameStyle} data-hero-section>{currentSectionObj?.label ?? ''}</span>
            </div>
            <div ref={heroFitRef} style={heroFitStyle} data-testid="song-hero">
              <div
                ref={heroContentRef}
                style={{ display: 'flex', flexDirection: 'column', gap: '0.8em', width: '100%', textAlign: 'center' }}
              >
                {(currentSectionObj?.lines ?? []).map((ln, i) => (
                  <div key={i} style={bigLineStyle}>
                    {ln}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div style={railWrapStyle} data-testid="rail-wrap">
            {railCollapsed ? (
              <button
                style={railStubStyle}
                title="Show sections"
                onClick={() => setRailCollapsedPersisted(false)}
              >
                <span aria-hidden>«</span>
                <span style={railStubLabelStyle}>SECTIONS</span>
              </button>
            ) : (
              <>
                <PanelDivider
                  active={sectionPanel.dragging}
                  onMouseDown={sectionPanel.startDrag}
                  hit={12}
                  title="Drag to resize — lyric text scales with the panel"
                />

                <SectionRail
                  theme={T}
                  width={sectionPanel.width}
                  sections={activeSong?.sections ?? []}
                  cuedIndex={clampedSection}
                  isSectionLive={(i) => (activeSong ? output === 'live' && liveKey === keyForSong(activeSong.id, i) : false)}
                  onSelect={setSection}
                  onActivate={activateSection}
                  editingIndex={editingSection}
                  editError={editError}
                  onSectionContextMenu={onSectionContextMenu}
                  onEditSave={saveSection}
                  onEditCancel={() => { setEditingSection(null); setEditError(false); }}
                  onCollapse={() => setRailCollapsedPersisted(true)}
                />
              </>
            )}
          </div>
        </div>

        {/* Fixed slots (#85). Take down is always here — the panic control cannot move, or
            arrive only once something is armed — and the primary slot never takes on its
            meaning. The armed song's title rides in the tooltip rather than the label,
            because a label that names a song makes the bar's width a function of the song
            library; the rail's QUEUED badge already says which song is queued. */}
        <div style={{ display: 'flex', gap: '10px', marginTop: '14px', flexShrink: 0 }} data-transport-bar>
          <button style={ghostBtn} onClick={() => step(-1)} title="Previous section">
            ‹ Previous
          </button>
          <button style={ghostBtn} onClick={() => step(1)} title="Next section">
            Next ›
          </button>
          <div style={{ flex: 1 }} />
          <button
            style={takeDownStyle}
            onClick={takeDown}
            disabled={!canTakeDown}
            title={canTakeDown ? 'Black the audience screen' : 'Nothing on screen'}
          >
            <ScreenBlackIcon size={14} /> Take down
          </button>
          <div style={verbDividerStyle(T)} />
          <button
            style={goLiveStyle}
            onClick={armed ? commitSwitch : goLive}
            disabled={!canGoLive}
            title={armed ? `Go live with ${armed.title}` : cuedIsLive ? 'Already on screen' : undefined}
          >
            <GoLiveIcon size={14} /> Go live
          </button>
        </div>
      </div>

      {contextMenu.menu}
      {keyPicker && (
        <KeyPickerPopover
          anchor={keyPicker.anchor}
          anchorToggles={keyPicker.toggles}
          value={library.find((s) => s.id === keyPicker.songId)?.key ?? ''}
          songTitle={library.find((s) => s.id === keyPicker.songId)?.title}
          onPick={(k) => saveMusicKey(keyPicker.songId, k)}
          onClose={closeKeyPicker}
        />
      )}
      {quickAddOpen && (
        <QuickAdd open={quickAddOpen} initialTitle={quickAddTitle} onClose={() => setQuickAddOpen(false)} onSaved={onQuickAddSaved} />
      )}
      {editTarget && (
        <QuickAdd
          open
          editSong={editTarget}
          onClose={() => setEditModalSongId(null)}
          onSaved={(song) => {
            setEditModalSongId(null);
            onSongSaved(song);
          }}
        />
      )}
      {keysOpen && <SongKeysWindow onClose={closeKeysWindow} onKeySaved={applySavedKey} />}
      {importOpen && (
        <SongImport
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={onImportCompleted}
          onImportingChange={setImportInFlight}
        />
      )}
    </div>
  );
}
