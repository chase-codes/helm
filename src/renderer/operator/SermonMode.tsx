import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent
} from 'react';
import type { ModeKeyHandlerRef, ThemeMode } from './App';
import type { ResolvedHotkey } from '../../shared/hotkeys/match';
import { ThemeCtx } from './ThemeCtx';
import { usePresentationState } from '../shared/useHelm';
import { formatRef, parseRef, type ParsedRef } from '../../shared/scripture/refs';
import {
  initialBuilder,
  applyKey,
  renderBuilder,
  fromParsedRef,
  toParsedRef,
  refGhost,
  type RefGhost,
  EMPTY_EXTENT,
  reclamp,
  isSearch,
  hereRef,
  searchQuery,
  searchScope,
  type RefBuilderState
} from '../../shared/scripture/refBuilder';
import { parseVerseQuery } from '../../shared/search/verseScore';
import { railSelect, addTarget, type Cursor } from '../../shared/scripture/selection';
import { buildScriptureSlide, keyForScripture, parseScriptureKey, pickVersion, verseCols } from '../../shared/scripture/slides';
import { sameKind } from '../../shared/presentation/core';
import { INSTALL_HINT } from '../../shared/scripture/labels';
import type {
  BibleManifestEntry,
  BookExtent,
  ChapterData,
  ScriptureReading,
  Slide
} from '../../shared/types';
import { SchedulePanel, type ScheduleRow, type SermonTrack } from './SchedulePanel';
import { NotesImport } from './NotesImport';
import { useTimedUndo } from './useTimedUndo';
import type { NotesFiled } from '../../shared/notes/review';
import type { ScriptureSearchState } from './ScriptureSearchResults';
import { SermonCenter } from './SermonCenter';
import { VersionPicker } from './VersionPicker';
import type { SettingsSection } from './SettingsModal';
import { ChapterRail } from './ChapterRail';
import { MessageMode, type MessageKeyRef } from './MessageMode';
import { SlidesTrack, type SlidesKeyRef } from './SlidesTrack';
import { useContextMenu } from './useContextMenu';
import { deleteMenuItems, useListSelection } from './useListSelection';
import { filterPending, useDeferredRemove } from './useDeferredRemove';
import { usePanelWidth } from './usePanelWidth';
import { useTakeGuard } from './useTakeGuard';
import { useVerseSearch } from './useVerseSearch';
import { PanelDivider } from './PanelDivider';
import { clearSelectionRung, runEscapeLadder, takeDownWhenLive } from './escapeLadder';

export interface SermonModeProps {
  themeMode: ThemeMode;
  appModalOpen?: boolean;
  keyHandlerRef: ModeKeyHandlerRef;
  active: boolean;
  // Opens Settings on the section the caller is sending the operator to.
  onOpenSettings: (section?: SettingsSection) => void;
  // Bumped by App after a successful bible uninstall in SettingsModal — uninstall has no
  // IPC progress broadcast to piggyback on the way install's downloading/installing/done
  // phases do, so App mediates the refresh instead of SermonMode/SettingsModal reaching
  // into each other directly.
  biblesRevision: number;
  // Bumped by App's scripture-lookup hotkey; the effects below force the scripture
  // track and focus the entry.
  lookupNonce: number;
  // The track a walkthrough step is about (tour/tours.ts); null when no walkthrough is
  // pointing at this page. The page shows that track for as long as the step is up.
  tourTrack?: SermonTrack | null;
}

const SERMON_LEFT = { def: 270, min: 200, max: 420, anchor: 'left' } as const;
const SERMON_RIGHT = { def: 330, min: 240, max: 520, anchor: 'right' } as const;
// Stable no-op fallbacks for ChapterRail's planned/cued/live tint props when the rail is
// previewing a book/chapter OTHER than the cued one (see `railIsCued` below) — module-level
// so passing them doesn't allocate a fresh Set/closure every render.
const EMPTY_PLANNED = new Set<number>();
const NEVER_LIVE = (): boolean => false;

export function SermonMode({
  themeMode,
  appModalOpen = false,
  keyHandlerRef,
  active,
  onOpenSettings,
  biblesRevision,
  lookupNonce,
  tourTrack = null
}: SermonModeProps): JSX.Element {
  const T = useContext(ThemeCtx);
  const dark = themeMode === 'dark';
  const { output, liveKey } = usePresentationState();
  // Staleness guard for the two double-click takes that resolve a chapter first (#58).
  const beginTake = useTakeGuard(output);

  const [track, setTrack] = useState<SermonTrack>('scripture');
  const [scrBook, setScrBook] = useState('Genesis');
  const [scrCh, setScrCh] = useState(1);
  const [scrV, setScrV] = useState(1);
  const [versions, setVersions] = useState<string[]>(['kjv']);
  const [builder, setBuilder] = useState<RefBuilderState>(initialBuilder());
  // The verse a shift-tap range pivots around (#22), owned here and handed back to
  // `railSelect` on every rail tap — see `RailSelection.anchor`. Never cleared elsewhere:
  // railSelect ignores it once the builder no longer holds the range it belongs to.
  const [railAnchor, setRailAnchor] = useState<Cursor | null>(null);
  // Per-book chapter/verse-count cache for the builder's digit clamping. Kept as state
  // (not a ref) so reading it during render — for `curExtent` below — doesn't trip
  // react-hooks' no-ref-reads-during-render check; the effect below only writes an entry
  // once per book, so this never grows unbounded or re-fetches.
  const [bookExtents, setBookExtents] = useState<Record<string, BookExtent>>({});
  const [chapter, setChapter] = useState<ChapterData | null>(null);
  // Arrow/Prev/Next presses made while the chapter is unresolved (#21); see stepVerse and
  // the chapter fetch effect. `from` is the cursor when the first press queued.
  const pendingStep = useRef<{ from: number; delta: number } | null>(null);
  // Last cursor key the show effect handled — the "was this a move?" baseline (#188).
  const lastShownCursor = useRef<string | null>(null);

  // One-shot scroll commands for ChapterRail — see its scrollRequest prop doc. `railScroll`
  // itself is never cleared after use (nonces only ever go up, so re-passing the same
  // object is harmless while ChapterRail stays mounted — its own effect no-ops on an
  // unchanged nonce/verseCount pair). The problem is remounting: switching the Sermon
  // track away and back unmounts/remounts ChapterRail, and a mount effect always runs
  // once regardless of whether its deps "changed" from some previous instance — so
  // without `consumedNonce`, the last already-applied request would fire again on every
  // remount. `consumedNonce` tracks the highest nonce ChapterRail has confirmed (via
  // `onScrollConsumed`, below) actually landed a scroll; `scrollRequest` is withheld once
  // its nonce is no longer greater than that. State rather than a ref deliberately — a
  // ref can't be read while computing the JSX prop below (that's a render-phase ref read,
  // which this repo's lint config rejects), and the setState below lives in a plain
  // callback invoked by the child, not inside one of this component's own effects, so it
  // doesn't run into the set-state-in-effect rule either. A genuinely fresh nonce (e.g.
  // goLiveFromBuilder switching track and requesting a scroll in the same commit) always
  // clears the `>` check and fires on the fresh mount as it should.
  const [railScroll, setRailScroll] = useState<{ v: number; align: 'start' | 'nearest'; nonce: number } | null>(
    null
  );
  const [consumedNonce, setConsumedNonce] = useState(0);
  const requestRailScroll = (v: number, align: 'start' | 'nearest'): void =>
    setRailScroll((p) => ({ v, align, nonce: (p?.nonce ?? 0) + 1 }));
  const [schedule, setSchedule] = useState<ScriptureReading[]>([]);
  // Decision 3 (2026-10-11): while scripture holds the screen, a schedule click lines the
  // reading up instead of jumping the projector to it. Go live, Enter or a double click
  // takes it; Escape clears it; taking the screen down turns it into the cursor.
  const [queuedReadingId, setQueuedReadingId] = useState<string | null>(null);
  const [manifest, setManifest] = useState<BibleManifestEntry[]>([]);

  const contextMenu = useContextMenu();
  const sel = useListSelection(schedule.map((r) => r.id));
  // Deferred commit, so undo restores the schedule in its ORIGINAL order (#86). The old
  // shape removed immediately and re-added on undo, and `schedule.add` appends — so
  // undoing a delete quietly moved the reading to the bottom of the service.
  const undo = useDeferredRemove<ScriptureReading>({
    commit: (readings) => {
      window.helm.schedule
        .removeMany(readings.map((r) => r.id))
        // The authoritative post-delete list, which also folds in anything added during
        // the undo window; on failure it resyncs a rail that optimistically lied.
        .then(applyRows)
        .catch((err: unknown) => {
          console.error(err);
          window.helm.schedule.list().then(applyRows).catch(console.error);
        });
    },
    restore: () => {
      window.helm.schedule.list().then(setSchedule).catch(console.error);
    }
  });

  // Every list main hands back goes through here — see `filterPending`. Not used by
  // `restore`, which wants exactly the unfiltered list.
  function applyRows(rows: ScriptureReading[]): void {
    setSchedule(filterPending(undo, rows));
  }

  // The notes import (`+ Import notes` on the Scripture rail). It files to both Sermon
  // schedules at once, so it lives here, above the tracks. What it added stays undoable
  // for five seconds, like a delete (grammar rule 4: undo, not confirm).
  const [notesOpen, setNotesOpen] = useState(false);
  const [quoteScheduleRevision, setQuoteScheduleRevision] = useState(0);
  const notesUndo = useTimedUndo<{ filed: NotesFiled; label: string }>();
  const closeNotes = useCallback(() => setNotesOpen(false), []);
  const onNotesFiled = useCallback(
    (filed: NotesFiled, label: string): void => {
      window.helm.schedule.list().then(applyRows).catch(console.error);
      setQuoteScheduleRevision((n) => n + 1);
      if (filed.readingIds.length + filed.quoteIds.length > 0) notesUndo.arm({ filed, label });
    },
    // `applyRows` is a plain function of this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notesUndo.arm]
  );
  const undoNotes = (): void => {
    const pending = notesUndo.pending;
    if (!pending) return;
    notesUndo.cancel();
    window.helm.schedule.removeMany(pending.filed.readingIds).then(applyRows).catch(console.error);
    window.helm.quoteSchedule
      .removeMany(pending.filed.quoteIds)
      .then(() => setQuoteScheduleRevision((n) => n + 1))
      .catch(console.error);
  };

  // Shared by all tracks (Task 4 threads these into MessageMode/SlidesTrack too), so
  // they live at the top level rather than inside the scripture-track branch below.
  const leftPanel = usePanelWidth('helmSermonLeftW', SERMON_LEFT);
  const rightPanel = usePanelWidth('helmSermonRightW', SERMON_RIGHT);

  // Private ref MessageMode populates with its own arrow/goLive handlers while it's
  // mounted and active — kept separate from `keyHandlerRef` below so SermonMode remains
  // that ref's sole owner (see the keyHandlerRef-registration effect's comment and
  // MessageMode's MessageKeyHandler doc comment for why: two effects racing to write the
  // same ref is order-dependent on which mode committed last).
  const messageKeyRef: MessageKeyRef = useRef(null);

  // Private ref SlidesTrack populates with its own arrow/goLive handlers while it's
  // mounted and active — same pattern as messageKeyRef above, for the same reason.
  const slidesKeyRef: SlidesKeyRef = useRef(null);

  const entryRef = useRef<HTMLInputElement | null>(null);
  // Which lookupNonce the focus effect below has already handled, so a track change made
  // for any OTHER reason while idle (e.g. clicking Message) doesn't re-steal focus back to
  // an entry the operator never asked to jump to.
  const focusedLookupRef = useRef(0);

  // Scripture-lookup hotkey, part 1: force the scripture track. Deferred into a timeout
  // rather than called inline in the effect body — a same-tick setState here is exactly
  // the render-cascade shape react-hooks/set-state-in-effect flags, and there's already a
  // real reason to defer: the focus effect below needs SchedulePanel's input to have
  // mounted (it isn't rendered on the message/slides tracks) before it can reach it.
  useEffect(() => {
    if (lookupNonce === 0) return;
    const t = setTimeout(() => setTrack('scripture'), 0);
    return () => clearTimeout(t);
  }, [lookupNonce]);

  // A walkthrough step about one track brings that track up, deferred for the reason above.
  // When the walkthrough lets go, the track the operator was on comes back.
  const trackBeforeTour = useRef<SermonTrack | null>(null);
  useEffect(() => {
    const before = trackBeforeTour.current;
    if (!tourTrack && !before) return;
    const t = setTimeout(() => {
      if (tourTrack) {
        setTrack((now) => {
          trackBeforeTour.current ??= now;
          return tourTrack;
        });
      } else if (before) {
        trackBeforeTour.current = null;
        setTrack(before);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [tourTrack]);

  // Scripture-lookup hotkey, part 2: once `track` actually reads 'scripture' — either
  // already did (this effect then fires on the same tick as the nonce bump) or only after
  // part 1's timeout lands the switch — focus the entry. The focusedLookupRef guard makes
  // this idempotent per press: it only acts once per lookupNonce value, however many times
  // `track` changes afterward.
  useEffect(() => {
    if (lookupNonce === 0 || lookupNonce === focusedLookupRef.current) return;
    if (track !== 'scripture') return;
    focusedLookupRef.current = lookupNonce;
    entryRef.current?.focus();
  }, [lookupNonce, track]);

  // Guards the persist-on-change effect below from firing with the ['kjv'] default
  // before settings.get resolves (which would clobber a real saved selection).
  const versionsLoadedRef = useRef(false);

  // Applies a freshly-fetched manifest and, in the same beat, drops any compare-selected
  // version id that's no longer installed (e.g. removed in Settings, possibly while it's
  // part of the current selection) — falling back to the bundled KJV alone if that
  // empties the selection. Bundling both updates into one callback (rather than a
  // separate effect reacting to `manifest`) keeps the versions update tied to the event
  // that caused it instead of a passive state-watching effect. The cue effect further
  // down depends on `versions`, so this also re-cues the live slide to whatever's left.
  const applyManifest = useCallback((m: BibleManifestEntry[]): void => {
    setManifest(m);
    setVersions((v) => {
      const installedIds = new Set(m.filter((e) => e.installed).map((e) => e.id));
      const kept = v.filter((id) => installedIds.has(id));
      return kept.length ? kept : ['kjv'];
    });
  }, []);

  // Initial load: persisted version selection, the reading schedule, and the bible
  // manifest (for id -> abbr lookups). `live` guards each against a mode switch away
  // before the promise resolves.
  useEffect(() => {
    let live = true;
    void window.helm.settings
      .get<string[]>('scriptureVersions', ['kjv'])
      .then((v) => {
        if (!live) return;
        versionsLoadedRef.current = true;
        setVersions(v);
      })
      .catch(console.error);
    void window.helm.schedule
      .list()
      .then((r) => {
        if (live) setSchedule(r);
      })
      .catch(console.error);
    void window.helm.bibles
      .manifest()
      .then((m) => {
        if (live) applyManifest(m);
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [applyManifest]);

  // Refresh the manifest on install completion/failure so a translation installed from
  // Settings mid-service becomes pickable in VersionPicker without an app restart.
  // Subscribed unconditionally (not gated on `active`) since SermonMode stays mounted
  // for the app's whole lifetime under the keep-alive contract.
  useEffect(() => {
    const offProgress = window.helm.bibles.onProgress((p) => {
      if (p.phase !== 'done' && p.phase !== 'error') return;
      void window.helm.bibles.manifest().then(applyManifest).catch(console.error);
    });
    return () => {
      offProgress();
    };
  }, [applyManifest]);

  // Uninstall (unlike install) has no IPC progress broadcast to piggyback on, so App
  // bumps `biblesRevision` after a successful SettingsModal uninstall and this effect
  // reacts by refetching. Revision starts at 0 and this only needs to fire on an actual
  // change, so the initial 0 is skipped to avoid duplicating the initial-load fetch above.
  useEffect(() => {
    if (biblesRevision === 0) return;
    let live = true;
    void window.helm.bibles
      .manifest()
      .then((m) => {
        if (live) applyManifest(m);
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [biblesRevision, applyManifest]);

  // Persist the version selection once it changes after the initial load.
  useEffect(() => {
    if (!versionsLoadedRef.current) return;
    window.helm.settings.set('scriptureVersions', versions);
  }, [versions]);

  // Chapter cache: refetch on book/chapter change, and whenever the installed-version
  // set changes (a version installed mid-service wasn't in the last fetch).
  //
  // Also drains `pendingStep` (#21): arrow/Prev/Next presses that landed while this fetch
  // was in flight are applied against the real verse count the moment it arrives, in the
  // same batch as `setChapter`, so the show effect puts the settled verse on screen once.
  // The queue is cleared when a fetch BEGINS: a press queued against the previous chapter
  // must not carry into the next one.
  useEffect(() => {
    let live = true;
    pendingStep.current = null;
    void window.helm.bibles
      .getChapter(scrBook, scrCh)
      .then((c) => {
        if (!live) return;
        setChapter(c);
        const pend = pendingStep.current;
        pendingStep.current = null;
        if (pend && c.verseCount > 0) {
          const nv = Math.max(1, Math.min(c.verseCount, pend.from + pend.delta));
          setScrV(nv);
          requestRailScroll(nv, 'nearest');
        }
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [scrBook, scrCh, versions]);

  // Fetch (once, cached) the BookExtent for the builder's resolved book, falling back to
  // the previewed (cued) book when the builder hasn't resolved one yet (`builder.book ??
  // scrBook`, same fallback `previewBook` uses below).
  //
  // The extent is what `applyKey` clamps typed digits against (clampChapter/clampVerse in
  // refBuilder.ts). While it is absent (EMPTY_EXTENT) the clamps pass digits through
  // unchanged — the book resolves the instant the operator hits space and the chapter
  // digits follow in the same breath, well before an IPC round trip lands, and swallowing
  // them lost "Romans 8:28" down to "Romans" (#17). When the extent arrives, `reclamp`
  // applies the bounds to whatever was typed meanwhile. The `?? scrBook` fallback still
  // prefetches the cued book so the common case clamps live from the first digit.
  // Version-agnostic — main resolves the installed version.
  useEffect(() => {
    const b = builder.book ?? scrBook;
    if (!b || bookExtents[b]) return;
    let live = true;
    void window.helm.bibles
      .bookExtent(b)
      .then((ext) => {
        if (!live) return;
        setBookExtents((prev) => ({ ...prev, [b]: ext }));
        setBuilder((prev) => (prev.book === b ? reclamp(prev, ext) : prev));
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [builder.book, scrBook, bookExtents]);

  // --- Verse text search (refBuilder `search` stage). The search itself lives in
  // `useVerseSearch`, shared with the pre-service card editor so both entries find the
  // same verses.
  const query = isSearch(builder) ? searchQuery(builder) : null;
  // "john love one another": the words after a committed book are looked for in that book.
  const scope = searchScope(builder);
  const primaryVersion = versions[0] ?? null;
  const { settled, total: verseTotal, scopeBook, resultCount, hi, setHighlighted, resultRef, items: searchItems } =
    useVerseSearch(query, primaryVersion, { here: { book: scrBook, ch: scrCh }, scope });

  const curExtent = builder.book ? bookExtents[builder.book] ?? EMPTY_EXTENT : EMPTY_EXTENT;
  // A bare number in the entry is a place in the chapter on the rail: "16" is its verse 16,
  // "4:2" chapter 4 verse 2 of this book (refBuilder `hereRef`). `named` is the entry with
  // that reading applied, and it is what every commit, label and preview below goes by, so
  // the number behaves exactly as the whole reference would have. The keystrokes still go
  // to `builder`: "1" may yet become "1 john".
  const hereTyped = hereRef(builder, { book: scrBook, ch: scrCh }, bookExtents[scrBook] ?? EMPTY_EXTENT);
  const named = hereTyped ? fromParsedRef(hereTyped) : builder;

  const abbrOf = useCallback(
    (id: string): string => {
      const m = manifest.find((e) => e.id === id);
      return m ? m.abbr : id.toUpperCase();
    },
    [manifest]
  );

  // `chapter` is fetched async and keyed by [scrBook, scrCh]; right after a cross-book/
  // chapter jump (schedule-row click, add-reading, Next verse past a boundary) there's a
  // render or two where `chapter` still holds the *previous* book's data before the new
  // fetch resolves. Reading it unguarded would show the old book's verse text mislabeled
  // under the new ref. Only trust it once it actually matches where we're looking.
  const liveChapter = chapter && chapter.book === scrBook && chapter.chapter === scrCh ? chapter : null;
  // `getChapter` echoes a verse-less ChapterData for data it doesn't have, which covers two
  // very different states: no bible installed at all (the INSTALL_HINT slide is the right
  // thing to show) and an out-of-range chapter in an installed bible ("Genesis 99" — #19),
  // where the hint would be a lie. Tell them apart by the manifest.
  const anyInstalled = manifest.some((m) => m.installed);
  const chapterMissing = (c: ChapterData): boolean => c.verseCount === 0 && anyInstalled;

  // The one shape of the single-verse scripture slide, wherever it is shown or taken
  // (mirrors SongsMode's slideFor): the verse's columns for the installed versions, or
  // the INSTALL_HINT fallback when none resolve (no bible installed). Each caller keeps
  // its own verb — `show` / `goLive` / `take`.
  const verseSlide = useCallback(
    (book: string, ch: number, v: number, c: ChapterData): Slide => {
      const cols = verseCols(c.verses[v] ?? {}, versions, abbrOf);
      return buildScriptureSlide(
        formatRef({ book, ch, from: v, to: v }),
        cols.length ? cols : [{ version: '', text: INSTALL_HINT }]
      );
    },
    [versions, abbrOf]
  );

  // The cursor's route to the screen: `show` on every book/chapter/verse/version/
  // chapter-data change. Unlike the `cue` this replaced, it follows across chapters and
  // books — moving the cursor while live moves the projector, wherever you move it.
  //
  // Bail while `liveChapter` is null. It is null for a render or two after a cross-book/
  // chapter jump (see its comment above), and `show` — having no sameFlow guard to make
  // that an accidental no-op the way `cue` did — would otherwise push the INSTALL_HINT
  // slide onto the projector mid-service. `liveChapter` is a dep, so this re-runs with the
  // real text the moment the fetch resolves; the screen holds the previous verse for that
  // tick rather than flashing a false "no bible installed". Same guard, same reason, as
  // `goLive` below.
  //
  // `output` is a REAL dependency even though the effect body never reads it — do not prune
  // it. Main's `showLive` no-ops unless output is live, so every cursor move made while the
  // logo is up is dropped; flipping back to live restores the OLD liveSnap, leaving the
  // projector on a verse the hero stopped showing. Re-firing on `output` re-sends the
  // cursor at that moment, and the effect is idempotent, so the extra runs cost nothing.
  //
  // `active && track === 'scripture'` gates this to SermonMode actually being the surface
  // the operator is driving. SermonMode stays mounted for the app's whole life (keep-alive,
  // App.tsx renders it `display:none` when inactive), and it owns `track` on top of that —
  // so without this gate, a cursor that is merely sitting in a background mode/track can
  // still reach the projector. That's not hypothetical: main's `showLive` allows an update
  // when nothing is live yet (`liveKey === null`, so a fresh rail can fill an empty screen),
  // and `output` is a dep above — so an unrelated output flip (e.g. Logo on/off in Songs
  // mode, on a fresh session) re-fires this effect and, with no gate, would push this
  // inactive mode's scripture cursor onto the projector.
  useEffect(() => {
    if (!active || track !== 'scripture') return;
    if (!liveChapter || chapterMissing(liveChapter)) return;
    const key = keyForScripture(scrBook, scrCh, scrV);
    const slide = verseSlide(scrBook, scrCh, scrV, liveChapter);
    // Cue on a cursor MOVE, as well as show (#188): `showLive` no-ops while output is
    // down and records no cue in its refusal paths, but the leader display renders the
    // CUE when output is down — without this, taking the projector to black/logo freezes
    // the leader on the last live verse no matter where the cursor goes.
    //
    // Only a MOVE may cue, and only while the verse isn't already live. This effect also
    // fires on activation and on `output` flips with the cursor at rest — recording the
    // resting cursor then would steal the leader display from whatever the operator had
    // armed on another surface (a two-second peek at this tab must not strand the
    // leader on Genesis 1:1), the same jump showLive's refusal paths refuse to record.
    // And while the verse is live, `showLive` already records the cued pair, so cueing
    // again would only double every broadcast. The ref advances unconditionally so the
    // first firing after activation is the baseline, never a move.
    const moved = lastShownCursor.current !== null && lastShownCursor.current !== key;
    lastShownCursor.current = key;
    if (moved && !(output === 'live' && sameKind(liveKey, key)))
      window.helm.presentation.cue(key, slide);
    window.helm.presentation.show(key, slide);
  }, [scrBook, scrCh, scrV, versions, liveChapter, anyInstalled, abbrOf, verseSlide, output, liveKey, active, track]);

  const curKey = keyForScripture(scrBook, scrCh, scrV);
  // `sameKind`, not key equality: while scripture is live the show effect above puts every
  // cursor move on screen (main's `showLive` follows within a kind), so the verb has
  // nothing to do the moment the cursor lands — not one broadcast round-trip later. Key
  // equality here made the button flash green for the gap between our send and the
  // liveKey broadcast returning, then ghost again.
  const cuedIsLive = output === 'live' && sameKind(liveKey, curKey);
  const readingHolds = (r: ScriptureReading, book: string, ch: number, v: number): boolean =>
    r.book === book && r.ch === ch && v >= r.from && v <= r.to;
  // What is on the projector, for the schedule's LIVE badge (rule 1).
  const liveVerse = output === 'live' ? parseScriptureKey(liveKey) : null;
  // Derived, so a deleted reading or a cursor that walks into the queued reading simply
  // stops being queued; the queue only means something while scripture holds the screen.
  const queuedReading =
    cuedIsLive && queuedReadingId
      ? (schedule.find((r) => r.id === queuedReadingId && !readingHolds(r, scrBook, scrCh, scrV)) ?? null)
      : null;
  // 0 while the chapter is unresolved or absent — never a fake 1, which collapsed the cursor
  // to verse 1 on the first arrow press with no bible installed (#19a).
  const verseCount = liveChapter?.verseCount ?? 0;
  const liveCols = verseCols(liveChapter?.verses[scrV] ?? {}, versions, abbrOf);
  // The hero is the cued verse's own slide (rule 10), the one `verseSlide` sends. No columns
  // means no Bible is installed, or the chapter is still loading: the hero says so in words
  // instead of drawing the install hint as if it were a slide.
  const heroRef = formatRef({ book: scrBook, ch: scrCh, from: scrV, to: scrV });
  const heroSlide = liveCols.length ? buildScriptureSlide(heroRef, liveCols) : undefined;

  const stepVerse = (dir: 1 | -1): void => {
    // Same stale-chapter guard as `goLive` and the show effect. While `liveChapter` is
    // null there is no verse count to clamp against, so the press is QUEUED rather than
    // dropped (#21): the chapter fetch effect applies the accumulated delta against the
    // real count when the rows land. A fast double-press advances two verses, not zero.
    if (!liveChapter) {
      const q = pendingStep.current;
      pendingStep.current = { from: q?.from ?? scrV, delta: (q?.delta ?? 0) + dir };
      return;
    }
    if (verseCount === 0) return;
    const nv = Math.max(1, Math.min(verseCount, scrV + dir));
    setScrV(nv);
    requestRailScroll(nv, 'nearest');
  };

  const goLive = (): void => {
    // A reference in the entry is what the operator just named, so it outranks both the
    // queue and the cursor: the button puts up what `+ Add` would file, and its tooltip
    // names it. Without this the button reached past the typed reference to the old hero
    // verse. A search hit goes through `activateResult` (the builder is not a reference
    // while searching); a typed reference through `goLiveFromBuilder`, Shift+Enter's path.
    if (typedRef) {
      if (query !== null) activateResult(hi);
      else goLiveFromBuilder();
      return;
    }
    // A queued reading (decision 3) is what the operator lined up for this button.
    if (queuedReading) {
      activateReading(queuedReading);
      return;
    }
    // Right after a cross-book/chapter jump, `chapter` still holds the previous
    // chapter's data for a render or two (see the `liveChapter` comment above) — so
    // the verse's columns resolve empty and would build the install-hint slide even
    // though a bible IS installed and the real verse text is just one tick away. Bail
    // out here rather than going live with that false hint; the cue effect re-cues once
    // getChapter resolves and the operator can press again. The no-bible-installed
    // case is unaffected: getChapter still resolves to a (verse-less) ChapterData,
    // so liveChapter is non-null, this guard passes, the columns are legitimately empty,
    // and the install-hint slide goes live, which is then the correct thing to show.
    // An absent chapter in an installed bible is not that case (#19): nothing to show.
    if (!liveChapter || chapterMissing(liveChapter)) return;
    // Do exactly what the button says. The cursor now commits to the screen as it moves,
    // so by the time the operator reaches for the button the verse is usually ALREADY
    // live — under the old toggle, the trained "tap the verse, then press Go live"
    // two-step took the screen down.
    //
    // So this path never blacks (#85): the verb is "put this on screen", and when it is
    // already there the work is done. The button ghosts in that state and Enter — its
    // keyboard twin — lands here and stops. Escape and the Take down button, which say
    // what they do, are the only ways down.
    //
    // `cuedIsLive` is a convenience, not the safety: it reads `output`/`liveKey` MIRRORED
    // from main over a broadcast, so it lags the show effect's send by a round trip and can
    // read false while main already has this key live (#20). The verb below is therefore
    // `take` — idempotent on the key already live — never the toggling `goLive`, which
    // would black the screen on exactly that stale read.
    if (cuedIsLive) return;
    window.helm.presentation.take(curKey, verseSlide(scrBook, scrCh, scrV, liveChapter));
  };

  const takeDown = (): void => {
    window.helm.presentation.setOutput('black');
  };

  const jumpTo = (book: string, ch: number, v: number): void => {
    setScrBook(book);
    setScrCh(ch);
    setScrV(v);
  };

  // Immediate remove + a self-clearing "Deleted … Undo" affordance (no blocking dialog):
  // the in-service half of the destructive-action grammar (#86). The rows leave the rail on
  // the keystroke rather than after an IPC round trip — mid-service, a delete that visibly
  // lags is worse than one that optimistically leads, and `undo.commit` resyncs if the
  // delete somehow fails. One removeMany call covers single-item delete, a shift-click
  // range, and Clear-all alike — one round trip, one transaction.
  const removeReadings = (ids: string[]): void => {
    const readings = schedule.filter((r) => ids.includes(r.id));
    if (readings.length === 0) return;
    setSchedule((rows) => rows.filter((r) => !ids.includes(r.id)));
    // `sel.selectedIds` is derived against the list, so the removed rows fall out on their
    // own; this is here to drop the range anchor with them.
    if (ids.some((id) => sel.isSelected(id))) sel.clear();
    undo.remove(readings);
  };

  // The cursor half of a schedule-row click and the reading 1–9 hotkey (both route through
  // `pickReading` below, which queues instead while scripture is live): cursor to the
  // reading's start, row selected, rail pinned to that verse. Resets the builder (like
  // goLiveFromBuilder already does) so a half-typed ref left over in the entry (e.g. "Rom")
  // doesn't keep previewing ITS book on the rail — without this, the fresh scroll request
  // above would pin the reading's verse number onto whatever book the builder was on.
  const jumpToReading = (r: ScriptureReading): void => {
    setBuilder(initialBuilder());
    jumpTo(r.book, r.ch, r.from);
    sel.select(r.id);
    requestRailScroll(r.from, 'start');
  };

  // Double-click a schedule row (#58): move the cursor there exactly as a click does, then
  // take that reading's `from` verse. Resolves the chapter first when the row names a
  // different book/chapter than the one cached, so the live slide never shows stale text.
  //
  // The fetched chapter is deliberately NOT written back into `chapter`: `jumpToReading`
  // above has already moved the cursor onto this book/chapter, so the [scrBook, scrCh,
  // versions] effect is fetching the very same chapter and owns that state (with a mounted
  // guard this callback has no way to reproduce). This resolves it only to build the slide,
  // the same convention `activateVerse` follows.
  const activateReading = (r: ScriptureReading): void => {
    setQueuedReadingId(null);
    jumpToReading(r);
    resolveAndTake(r.book, r.ch, r.from, chapter);
  };

  // A schedule click or reading hotkey. While scripture is live the cursor IS the screen
  // (the show effect follows it), so moving it would jump the projector: queue instead,
  // the Songs model. A click on the reading already on screen just clears the queue.
  const pickReading = (r: ScriptureReading): void => {
    if (!cuedIsLive) {
      jumpToReading(r);
      return;
    }
    sel.select(r.id);
    if (readingHolds(r, scrBook, scrCh, scrV)) {
      setQueuedReadingId(null);
      return;
    }
    setQueuedReadingId((cur) => (cur === r.id ? null : r.id));
  };

  // Take-down converts the queue to the cursor, so the hero (and the leader, via the
  // cue-on-move in the show effect) lands on what was lined up. Another kind taking the
  // screen just drops it. Render-time adjustment, the same shape as SongsMode's armed song.
  const [prevOutput, setPrevOutput] = useState(output);
  if (output !== prevOutput) {
    setPrevOutput(output);
    if (prevOutput === 'live' && output !== 'live' && queuedReadingId) {
      const r = schedule.find((x) => x.id === queuedReadingId);
      setQueuedReadingId(null);
      if (r) jumpToReading(r);
    }
  }
  if (output === 'live' && !cuedIsLive && queuedReadingId !== null) setQueuedReadingId(null);

  // Builds the live slide for a single verse (the reading's `from`, matching where the
  // cue effect lands scrV) — not the whole reading range, so the on-screen ref/label
  // ("Genesis 1:1") matches what the hero and the cue effect would independently produce.
  // `take`, not `goLive`: Shift+Enter names a reference, so blanking is never what was
  // asked for, and main decides "already live" itself rather than this side comparing
  // mirrored state that can be a round trip stale (#20).
  const takeWithChapter = (p: ParsedRef, c: ChapterData): void => {
    if (chapterMissing(c)) return;
    const key = keyForScripture(p.book, p.ch, p.from);
    window.helm.presentation.take(key, verseSlide(p.book, p.ch, p.from, c));
  };

  // Double-click a verse card (#58). `take` is idempotent, so double-clicking the verse
  // already on screen is a no-op rather than the take-down `goLive` would perform. The
  // click that precedes it has already moved the cursor via `onSelectVerse`, so the rail,
  // the hero, and the projector agree by the time this fires.
  const takeVerseLive = (book: string, ch: number, v: number, c: ChapterData): void => {
    if (chapterMissing(c)) return;
    window.helm.presentation.take(keyForScripture(book, ch, v), verseSlide(book, ch, v, c));
  };

  // The resolve-the-chapter-first take every double-click / Shift+Enter path shares (#58).
  // Claims the take BEFORE branching, cached path included: that is what cancels an
  // earlier double-click still waiting on its own fetch (see useTakeGuard).
  const resolveAndTake = (book: string, ch: number, v: number, cached: ChapterData | null): void => {
    const wanted = beginTake();
    if (cached && cached.book === book && cached.chapter === ch) {
      takeVerseLive(book, ch, v, cached);
      return;
    }
    window.helm.bibles
      .getChapter(book, ch)
      .then((c) => {
        if (wanted()) takeVerseLive(book, ch, v, c);
      })
      .catch(console.error);
  };

  // Enter on a search hit: the entry becomes that reference (so + Add / Go live /
  // Shift+Enter and rail range selection all work on it exactly as if it had been typed)
  // and the cursor jumps to its first verse. The results go away with the search stage,
  // which is exactly why a plain CLICK does not do this — see `previewResult`.
  const pickResult = (i: number): void => {
    const p = resultRef(i);
    if (!p) return;
    setBuilder(fromParsedRef(p));
    jumpTo(p.book, p.ch, p.from);
    requestRailScroll(p.from, 'start');
  };

  // A single CLICK on a result row. Deliberately NOT `pickResult`: setting the builder ends
  // the search stage, so the row would unmount under the pointer and the second half of a
  // double-click would land on whichever schedule row had taken its place — firing
  // `jumpToReading`, a cursor move that reaches the projector. A click previews instead:
  // highlight plus cursor, the same gesture as a rail tap (quiet while the output is down,
  // following the cursor onto the screen while it is live — Helm's cursor model). The
  // search stays open, so the double-click can still reach the row it started on.
  const previewResult = (i: number): void => {
    const p = resultRef(i);
    if (!p) return;
    setHighlighted(i);
    jumpTo(p.book, p.ch, p.from);
    requestRailScroll(p.from, 'start');
    // The pointer-click blur policy just dropped focus to BODY; a preview is part of a
    // keyboard flow, so hand focus straight back to the entry or the arrows go dead.
    entryRef.current?.focus();
  };

  // Shift+Enter / double-click: this hit on screen, now. `take`, not `goLive` — `goLive`
  // TOGGLES (it blacks the projector when fired on the key already live, see
  // shared/presentation/core.ts), and "put this hit up" must never be a way to take the
  // screen down. Same resolve-the-chapter-first shape and `beginTake` guard as
  // `activateReading`, and the same idempotent verb the #58 double-click paths use.
  const activateResult = (i: number): void => {
    const p = resultRef(i);
    if (!p) return;
    pickResult(i);
    resolveAndTake(p.book, p.ch, p.from, chapter);
  };

  // The rail previews the builder's book+chapter when resolved, else the cued chapter.
  const previewBook = named.book ?? scrBook;
  const previewCh = named.chapter ?? scrCh;
  const selectedRange =
    named.startVerse !== null
      ? {
          from: Math.min(named.startVerse, named.endVerse ?? named.startVerse),
          to: Math.max(named.startVerse, named.endVerse ?? named.startVerse)
        }
      : null;

  // Preview chapter data, kept separate from `chapter` (the live/cued chapter cache
  // above) so previewing a different book/chapter while building a ref doesn't disturb
  // the live-cued chapter fetch.
  const [previewChapter, setPreviewChapter] = useState<ChapterData | null>(null);

  useEffect(() => {
    let live = true;
    void window.helm.bibles
      .getChapter(previewBook, previewCh)
      .then((c) => {
        if (live) setPreviewChapter(c);
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [previewBook, previewCh, versions]);

  const railChapter =
    previewChapter && previewChapter.book === previewBook && previewChapter.chapter === previewCh
      ? previewChapter
      : null;
  const railVerseCount = railChapter?.verseCount || 1;
  const railPreviewOf = useCallback(
    (v: number): string => railChapter?.verses[v]?.[versions[0]] ?? '',
    [railChapter, versions]
  );

  // Double-click a verse card (#58). A shift-double-click builds the range (both clicks run
  // railSelect, which is idempotent on a repeated shift-tap of either endpoint) and takes
  // its START verse — the same single-verse slide Shift+Enter produces via
  // takeWithChapter, so the on-screen ref matches the hero.
  //
  // Move the cursor FIRST, unconditionally, exactly as `goLiveFromBuilder` does and for the
  // same reason. A plain click has already moved it (railSelect's non-shift branch), but a
  // shift-click deliberately leaves it alone — so without this the cursor stays on the verse
  // it was on while the projector shows the range's start. That isn't merely cosmetic: the
  // show effect above lists `output` as a dep, so a take that flips output from black to
  // live re-runs it and pushes the STALE cursor's verse straight over the verse just taken.
  //
  // Declared down here (below `previewChapter`/`railChapter`) rather than up beside
  // `takeVerseLive`: reading state declared further down the component body makes the React
  // Compiler bail out of memoizing the `useCallback`s in between (`Existing memoization
  // could not be preserved`), which `npm run lint` treats as an error.
  const activateVerse = (v: number, shift: boolean): void => {
    const book = previewBook, ch = previewCh;
    // `selectedRange` is always ordered (railSelect and toParsedRef both sort their
    // endpoints), so its `from` IS the range's start verse whichever end was clicked.
    const target = shift ? selectedRange?.from ?? v : v;
    jumpTo(book, ch, target);
    // `railChapter` non-null already implies it matches this book/chapter (see its
    // derivation above), so the helper's cached check is the same condition.
    resolveAndTake(book, ch, target, railChapter);
  };

  // `plannedSet`/`cuedV`/`isVerseLive` below are all computed against the CUED book/chapter
  // (scrBook/scrCh), but the rail previews `previewBook`/`previewCh` — which diverge while
  // the operator is building a reading in a different book/chapter than the one currently
  // cued. Gate them off (empty set / no-match verse / always-false) so a chapter the
  // operator is merely previewing doesn't pick up the cued chapter's planned highlights,
  // a spurious CUED badge, or a misleading LIVE badge.
  const railIsCued = previewBook === scrBook && previewCh === scrCh;

  // Paste / IME: if the whole field parses as a ref, load it structurally — clamped against
  // the book's extent when it is known (a pasted "Genesis 99:1" must not reach the
  // projector, #19b; the extent effect reclamps later if it isn't known yet). An emptying
  // edit (select-all + delete, cut) clears the builder (#18): parseRef('') is null, and
  // discarding that edit snapped the controlled input back to its old value.
  const onEntryChange = (v: string): void => {
    if (v.trim() === '') {
      setBuilder(initialBuilder());
      return;
    }
    const p = parseRef(v);
    if (p) setBuilder(reclamp(fromParsedRef(p), bookExtents[p.book] ?? EMPTY_EXTENT));
  };

  // The cursor, as the pure selection helpers want it.
  const cursor: Cursor = { book: scrBook, ch: scrCh, v: scrV };
  // What `+ Add` and Enter would file: the typed ref when the entry holds one, else the
  // cursor's verse. Always something, so the button is always offered — a mouse-only
  // operator never has to know the keyboard flow to schedule what they're looking at.
  // While the entry is a text search the button files the HIGHLIGHTED hit instead — the
  // label names it, so the mouse-only operator sees exactly what `+ Add` will write. With
  // no hits there is nothing to name, so the button is withheld rather than quietly
  // falling back to a cursor verse nobody pointed at.
  const picked = query !== null ? resultRef(hi) : null;
  const addRef = picked ?? addTarget(named, cursor);
  const addLabel = `+ Add ${formatRef(addRef)}`;
  const canAdd = query === null || picked !== null;

  // The operator has typed something that is not yet a reference — "Rom" (no book match
  // yet), or "Romans" (book matched, no chapter). `addTarget` falls back to the cursor in
  // both cases, so an UNLABELLED commit here would file — or worse, put on screen — a verse
  // nobody named. An EMPTY entry is deliberately NOT this case: it must still commit the
  // cursor, which is the keyboard twin of the Go live button. Written against renderBuilder
  // / toParsedRef rather than a stage check so it means exactly "the entry shows text that
  // doesn't parse", however the builder got there.
  //
  // Deliberately NOT applied inside `addToSchedule`, only to the blind Enter keystroke below
  // (and unconditionally to `goLiveFromBuilder`, which forces output live and must never
  // guess). The `+ Add` button is labelled `+ Add ${formatRef(addRef)}` — it names the exact
  // verse it will file — so a click is never a surprise even while the entry shows something
  // different, it only ever writes a schedule row, and a wrong row is right-click Delete
  // with an Undo affordance. Refusing the click instead would strand a mouse-only operator:
  // the entry has no clearable affordance, Delete is inert there, and the only rail tap that
  // clears the builder also moves the projector.
  const builderUnresolved = renderBuilder(builder) !== '' && toParsedRef(named) === null;

  // What the entry names, when it names anything: the highlighted hit while searching, else
  // the typed reference once it parses. Null for an empty entry (Go live then means the
  // cursor, as it always has) and for a half-typed one ("Rom"), which names nothing yet —
  // the button falls back to the hero rather than guessing. This is `addRef` minus the
  // cursor fallback, so `+ Add` and Go live always agree on what the entry holds.
  const typedRef: ParsedRef | null = query !== null ? picked : toParsedRef(named);

  // The completion the entry previews. Same function the space/Tab handler commits with,
  // so what the operator sees and what the keystroke does cannot disagree.
  // A bare number shows where it leads the same way an abbreviation does ("16 → John 3:16"),
  // so Enter is never blind; Tab takes it into the entry as the whole reference.
  const ghost: RefGhost | null = refGhost(builder) ?? (hereTyped ? { kind: 'alias', book: formatRef(hereTyped) } : null);

  // Two independent commits. The schedule is a plan; it is not a gate to the projector, and
  // nothing that reaches the projector writes a row. Enter and `+ Add` file; Shift+Enter and
  // the Go live button show. Both read `addRef`, so an empty entry commits the cursor's
  // verse — Shift+Enter on an empty field is the keyboard twin of the Go live button.
  const addToSchedule = (): void => {
    // applyRows, not setSchedule: `add` replies with the whole list, which during an undo
    // window still holds the rows the operator just deleted (most visible right after
    // Clear all — one add would bring the entire cleared schedule back for five seconds).
    window.helm.schedule.add(addRef).then(applyRows).catch(console.error);
    setBuilder(initialBuilder());
    setTrack('scripture');
  };

  const goLiveFromBuilder = (): void => {
    if (builderUnresolved) return;
    const p = addRef;
    setBuilder(initialBuilder());
    setTrack('scripture');
    // Move the cursor first, unconditionally, so the hero never shows a different reference
    // than the projector. The show effect this triggers is a same-key no-op in main when
    // the verse is already up, as is the take below (`takeLive` returns the state by
    // identity and skips the broadcast). No renderer-side "already live" guard: the
    // mirrored `output`/`liveKey` can lag main by a round trip (#20), and main is the only
    // side that can decide this without racing itself.
    jumpTo(p.book, p.ch, p.from);
    requestRailScroll(p.from, 'start');
    // Reuse the cached chapter when it already matches, else fetch fresh so the live slide
    // never shows stale text from the previous book.
    if (chapter && chapter.book === p.book && chapter.chapter === p.ch) {
      takeWithChapter(p, chapter);
    } else {
      window.helm.bibles
        .getChapter(p.book, p.ch)
        .then((c) => {
          setChapter(c);
          takeWithChapter(p, c);
        })
        .catch(console.error);
    }
  };

  // What the results rail renders, or null when the entry is not a text search — which is
  // also what tells SchedulePanel to show the schedule instead.
  const searchState: ScriptureSearchState | null =
    query === null
      ? null
      : {
          query,
          tokens: parseVerseQuery(query).tokens,
          abbr: primaryVersion ? abbrOf(primaryVersion) : '',
          total: verseTotal,
          scopeBook,
          items: searchItems,
          highlighted: hi,
          onHover: (i) => {
            if (i !== null) setHighlighted(i);
          },
          onPick: previewResult,
          onActivate: activateResult,
          noVersion: !primaryVersion || !manifest.some((m) => m.id === primaryVersion && m.installed),
          settled
        };

  const onEntryKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    // Mod and Alt chords are the browser's (paste, select-all) and the hotkey registry's,
    // never the reference builder's: without this, Cmd+V reached `applyKey` as a printable
    // "v" and was swallowed, so a pasted reference typed one letter instead of loading.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // While searching, the arrows move a HIGHLIGHT, never the cursor: the cursor commits to
    // the projector as it moves (see the show effect), so browsing results must not.
    if (query !== null) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (resultCount) {
          const next = Math.max(0, Math.min(resultCount - 1, hi + (e.key === 'ArrowDown' ? 1 : -1)));
          setHighlighted(next);
          // Keep the keyboard highlight on screen: a story with four accounts plus ten verses
          // is taller than the rail. Only the arrows scroll — a hover moves the highlight
          // too, and scrolling a row under the mouse would move it out from under a click.
          document.querySelector(`[data-search-row="${next}"]`)?.scrollIntoView?.({ block: 'nearest' });
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!resultCount) return;
        if (e.shiftKey) activateResult(hi);
        else pickResult(hi);
        return;
      }
      // Escape / Backspace / printable fall through to the existing handling below.
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Enter is blind — no label naming what it will file — so it refuses a half-typed
      // reference rather than silently substituting the cursor, and leaves the typing in
      // place to be finished. The `+ Add` button, which says what it files, does not.
      if (e.shiftKey) goLiveFromBuilder();
      else if (!builderUnresolved) addToSchedule();
      return;
    }
    if (e.key === 'Escape') {
      // Clear the builder first — and consume the press entirely, so the mode-level
      // Escape ladder (onEscape above) doesn't also blur the field on the same
      // keystroke; each Escape backs out exactly one layer. A second Escape (already
      // empty) falls through via normal bubbling to the ladder, which blurs, and only
      // a third can touch the screen. stopPropagation also keeps the press from the
      // dispatcher's Settings-close branch — acceptable, since the entry can't be
      // focused with text in it while the Settings overlay is up.
      if (renderBuilder(builder) !== '') {
        e.preventDefault();
        e.stopPropagation();
        setBuilder(initialBuilder());
      }
      return;
    }
    // Tab accepts what the ghost shows. For a book that is `applyKey`'s own rule; for a
    // bare number the entry becomes the reference it stands for.
    if (e.key === 'Tab' && hereTyped && refGhost(builder) === null) {
      e.preventDefault();
      setBuilder(named);
      return;
    }
    const r = applyKey(builder, e.key, e.shiftKey, curExtent);
    if (r.preventDefault) e.preventDefault();
    if (r.state !== builder) setBuilder(r.state);
  };

  // A click on a verse card. Plain tap moves the cursor — which reaches the projector via
  // the show effect above when output is live, and is a quiet preview when it isn't.
  // Shift-tap leaves the cursor and writes a range into the builder instead, anchored at the
  // anchor of the range already built (a second shift-tap pivots, #22), else the start verse
  // already typed into the entry when it names this previewed book/chapter (the one
  // `selectedRange` highlights on the rail), else the cursor. The decision itself lives in
  // `railSelect` so it can be tested without mounting this component.
  const onRailSelectVerse = (v: number, shift: boolean): void => {
    const next = railSelect(named, cursor, { book: previewBook, ch: previewCh }, v, shift, railAnchor);
    setBuilder(next.builder);
    setRailAnchor(next.anchor);
    jumpTo(next.cursor.book, next.cursor.ch, next.cursor.v);
  };

  const scheduleRows: ScheduleRow[] = schedule.map((r) => {
    const isCurrent = r.book === scrBook && r.ch === scrCh && scrV >= r.from && scrV <= r.to;
    const n = r.to - r.from + 1;
    const primary = versions[0] ? abbrOf(versions[0]) : '';
    return {
      id: r.id,
      title: formatRef(r),
      meta: `${n} ${n === 1 ? 'verse' : 'verses'} · ${primary}`,
      isCurrent,
      isSelected: sel.isSelected(r.id),
      isLive: liveVerse !== null && readingHolds(r, liveVerse.book, liveVerse.ch, liveVerse.v),
      isQueued: queuedReading?.id === r.id,
      onClick: (e) => {
        if (e.shiftKey) sel.selectTo(r.id);
        else pickReading(r);
      },
      // Shift-double-click is two range-selection clicks landing fast, not a take:
      // without the guard, extending a selection could put a verse on screen.
      onDoubleClick: (e) => {
        if (!e.shiftKey) activateReading(r);
      },
      onContextMenu: (e) => contextMenu.open(e, deleteMenuItems(sel, r.id, 'verses', removeReadings))
    };
  });

  // On-deck: preview the next verse, tagged VERSE if it falls inside a scheduled
  // reading for this chapter, else KEEP READING; End-of-chapter past the last verse.
  const plannedSet = new Set<number>();
  for (const r of schedule) {
    if (r.book === scrBook && r.ch === scrCh) {
      for (let v = r.from; v <= r.to; v++) plannedSet.add(v);
    }
  }
  // Primary-version verse text, keyed by verse number — shared by the on-deck preview
  // and ChapterRail's per-verse cards.
  const previewOf = useCallback((v: number): string => liveChapter?.verses[v]?.[versions[0]] ?? '', [liveChapter, versions]);
  const isVerseLive = useCallback(
    (v: number): boolean => output === 'live' && liveKey === keyForScripture(scrBook, scrCh, v),
    [output, liveKey, scrBook, scrCh]
  );

  let ondeckTag = '—';
  let ondeckTagColor = T.faint;
  let ondeckTitle = '';
  let ondeckPreview = '';
  if (scrV < verseCount) {
    const nv = scrV + 1;
    ondeckTag = plannedSet.has(nv) ? 'VERSE' : 'KEEP READING';
    ondeckTagColor = T.scripture;
    ondeckTitle = `${scrBook} ${scrCh}:${nv}`;
    ondeckPreview = previewOf(nv);
  } else {
    ondeckTitle = `End of ${scrBook} ${scrCh}`;
    ondeckPreview = 'Type the next reference, or pick a reading on the left';
  }

  // Registers this mode's keyboard delegate only while active — App keeps both Songs
  // and Sermon mounted (keep-alive contract) so operator state survives tab switches.
  // LAYOUT effect for the same reason SongsMode's is: the ref is an imperative handle
  // read by App's document keydown listener, so it must never lag the commit that is on
  // screen (a passive effect flushes in a later task — see SongsMode.tsx for the full note).
  // While inactive, skip touching the ref entirely (don't null it here): a mode switch
  // re-runs both modes' effects in the same commit, and if this ran unconditionally it
  // could execute *after* the newly-active mode's effect in tree order and clobber the
  // handler it just set. Deactivation is handled by this effect's own cleanup instead,
  // which only fires when this mode was the one that last owned the ref.
  useLayoutEffect(() => {
    if (!active) return;
    keyHandlerRef.current = {
      // The shared Escape ladder (escapeLadder.ts, grammar rule 9). Overlays first (the
      // slides track owns two: the deck-fallback modal and the import popover; the version
      // picker closes itself, see useEscapeToClose; Settings is App's). Then a reference
      // left half-built in the entry or a rail shift-tap range, then picked-out schedule
      // rows, then the focused field, and only then the screen. A first Escape with text in
      // the FOCUSED entry never reaches this: onEntryKeyDown clears the builder and stops
      // propagation. Blur and take down are deliberately not track-gated.
      onEscape: () =>
        runEscapeLadder({
          closeOverlay: () => track === 'slides' && (slidesKeyRef.current?.onEscape() ?? false),
          cancelEdit: () => {
            if (track !== 'scripture' || renderBuilder(builder) === '') return false;
            setBuilder(initialBuilder());
            return true;
          },
          // Slides has no rung: its media list is a library with no multi-select (decision 2).
          // A queue (decision 3 and the quote-row default) clears before a selection, the
          // way Songs drops its armed song before the screen is touched.
          clearSelection: () => {
            if (track === 'message') {
              if (messageKeyRef.current?.onEscape()) return true;
              return messageKeyRef.current?.clearSelection() ?? false;
            }
            if (track !== 'scripture') return false;
            if (queuedReadingId !== null) {
              setQueuedReadingId(null);
              return true;
            }
            return clearSelectionRung(sel)();
          },
          takeDown: takeDownWhenLive(output, takeDown)
        }),
      onArrow: (dir) => {
        if (track === 'scripture') stepVerse(dir);
        else if (track === 'message') messageKeyRef.current?.onArrow(dir);
        else if (track === 'slides') slidesKeyRef.current?.onArrow(dir);
      },
      onGoLive: () => {
        if (track === 'scripture') goLive();
        else if (track === 'message') messageKeyRef.current?.onGoLive();
        else if (track === 'slides') slidesKeyRef.current?.onGoLive();
      },
      // Settings is tracked directly in App via settingsOpen; the one mode-owned
      // blocking modal down here is the slides track's deck-fallback, reported through
      // its delegate so Enter/Delete can't fire behind it (same contract as QuickAdd).
      // The notes import is the other: with it up, a Mod+digit page switch must not strand it.
      isModalOpen: () => notesOpen || (track === 'slides' && slidesKeyRef.current?.isModalOpen()) || false,
      // Delete/Backspace reaches the schedule on screen (#90/#8): Scripture and Message.
      // The Slides track is a library and ignores the key (grammar rule 4 carve-out).
      onDelete: () => {
        if (track === 'scripture') {
          if (sel.selectedIds.length > 0) removeReadings(sel.selectedIds);
        } else if (track === 'message') messageKeyRef.current?.onDelete();
      },
      // Registry actions follow the track on screen, like arrows, Enter and Delete above.
      onAction: (a: ResolvedHotkey) => {
        if (track === 'message') {
          messageKeyRef.current?.onAction(a);
          return;
        }
        if (track === 'slides') {
          slidesKeyRef.current?.onAction(a);
          return;
        }
        if (a.id === 'item.jump' && a.digit) {
          const r = schedule[a.digit - 1];
          if (r) pickReading(r);
        } else if (a.id === 'focus.search') {
          entryRef.current?.focus();
        } else if (a.id === 'field.clear') {
          setBuilder(initialBuilder());
        }
      }
    };
    return () => {
      keyHandlerRef.current = null;
    };
  });

  const versionPicker = (
    <VersionPicker
      theme={T}
      manifest={manifest}
      versions={versions}
      onPick={(id) => setVersions((v) => pickVersion(v, id))}
      onOpenSettings={() => onOpenSettings('bibles')}
    />
  );

  const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', gap: '1px', background: T.hairline };
  // Keep-alive wrapper per track, mirroring App's mode-level contract (see the
  // keyHandlerRef-registration comment above): all three tracks stay mounted so switching
  // away and back doesn't destroy their local state — deck/slide position, message/
  // paragraph/search query — mid-service (#60). `contents` (not `flex`) while active so
  // each track's children join rootStyle's flex row exactly as they did when the tracks
  // were rendered directly; `none` hides the whole subtree without unmounting it. Each
  // track owns its own full rail set (TrackTabs + rails + hero) — MessageMode/SlidesTrack
  // are not rendered alongside SchedulePanel inside one panel, since that would double up
  // the left rail.
  const panelStyle = (t: SermonTrack): CSSProperties => ({ display: track === t ? 'contents' : 'none' });

  return (
    <div style={rootStyle}>
      <div style={panelStyle('message')} data-track-panel="message">
        <MessageMode
          themeMode={themeMode}
          messageKeyRef={messageKeyRef}
          modalOpen={appModalOpen || notesOpen}
          active={active}
          track={track}
          setTrack={setTrack}
          leftPanel={leftPanel}
          rightPanel={rightPanel}
          onOpenSettings={() => onOpenSettings('message')}
          scheduleRevision={quoteScheduleRevision}
        />
      </div>
      <div style={panelStyle('slides')} data-track-panel="slides">
        <SlidesTrack
          slidesKeyRef={slidesKeyRef}
          active={active}
          track={track}
          setTrack={setTrack}
          leftPanel={leftPanel}
          rightPanel={rightPanel}
        />
      </div>
      <div style={panelStyle('scripture')} data-track-panel="scripture">
          <SchedulePanel
            theme={T}
            width={leftPanel.width}
            track={track}
            setTrack={setTrack}
            value={renderBuilder(builder)}
            onEntryChange={onEntryChange}
            onEntryKeyDown={onEntryKeyDown}
            ghost={ghost}
            // Unconditional outside a search on purpose: `+ Add` is always there for an
            // operator who only uses the GUI. Its label names the verse it will file, so it
            // stays honest even while the entry holds a half-typed reference (see
            // `builderUnresolved`). A search with no hits is the one case with nothing to
            // name — see `canAdd`.
            canAdd={canAdd}
            addLabel={addLabel}
            onAdd={addToSchedule}
            rows={scheduleRows}
            undo={
              undo.pending
                ? {
                    label:
                      undo.pending.length === 1
                        ? formatRef(undo.pending[0])
                        : `${undo.pending.length} verses`,
                    onUndo: undo.undo
                  }
                : undefined
            }
            onClearAll={() => removeReadings(schedule.map((r) => r.id))}
            entryRef={entryRef}
            search={searchState}
            onImportNotes={() => setNotesOpen(true)}
            notice={notesUndo.pending ? { message: notesUndo.pending.label, onUndo: undoNotes } : undefined}
          />
          <PanelDivider active={leftPanel.dragging} onMouseDown={leftPanel.startDrag} />
          <SermonCenter
            theme={T}
            variant="verse"
            accent={T.scripture}
            output={output}
            liveKey={liveKey}
            cuedIsLive={cuedIsLive}
            slide={heroSlide}
            headerTitle={heroRef}
            headerMeta={liveCols.map((c) => c.version).filter(Boolean).join(' · ')}
            ondeckTag={ondeckTag}
            ondeckTagColor={ondeckTagColor}
            ondeckTitle={ondeckTitle}
            ondeckPreview={ondeckPreview}
            unit="verse"
            versionPicker={versionPicker}
            onPrev={() => stepVerse(-1)}
            onNext={() => stepVerse(1)}
            onGoLive={goLive}
            // The typed reference first, mirroring `goLive`'s order: it arms the button
            // even while the cursor is live and names what will go up (rule 2: the label
            // stays Go live, the tooltip carries the title).
            queuedTitle={
              typedRef ? formatRef(typedRef) : queuedReading ? formatRef(queuedReading) : undefined
            }
            onTakeDown={takeDown}
          />
          <PanelDivider active={rightPanel.dragging} onMouseDown={rightPanel.startDrag} />
          <ChapterRail
            theme={T}
            dark={dark}
            width={rightPanel.width}
            book={previewBook}
            ch={previewCh}
            verseCount={railVerseCount}
            plannedSet={railIsCued ? plannedSet : EMPTY_PLANNED}
            cuedV={railIsCued ? scrV : -1}
            isVerseLive={railIsCued ? isVerseLive : NEVER_LIVE}
            previewOf={railPreviewOf}
            selectedRange={selectedRange}
            onSelectVerse={onRailSelectVerse}
            onActivate={activateVerse}
            scrollRequest={railScroll && railScroll.nonce > consumedNonce ? railScroll : null}
            onScrollConsumed={setConsumedNonce}
          />
      </div>
      {contextMenu.menu}
      {/* Mounted only while open, so every open starts empty. */}
      {notesOpen && <NotesImport open onClose={closeNotes} onFiled={onNotesFiled} />}
    </div>
  );
}
