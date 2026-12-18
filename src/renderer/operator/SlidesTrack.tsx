import { RADIUS, TYPE } from './scale';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type JSX,
  type MutableRefObject
} from 'react';
import { ThemeCtx } from './ThemeCtx';
import { ModalShell } from './ModalShell';
import { modalDoneStyle, railAddStyle } from './controls';
import { usePresentationState, useVideoState } from '../shared/useHelm';
import { keyForMedia, slidesOf } from '../../shared/media/slides';
import { isQueuedBehind, logoSlide, sameFlow } from '../../shared/presentation/core';
import type { CreateSlideResult, MediaItem, MediaImportResult, Slide } from '../../shared/types';
import { SlideCreator } from './SlideCreator';
import { UndoToast } from './UndoToast';
import { useTimedUndo } from './useTimedUndo';
import { PanelDivider } from './PanelDivider';
import { type SermonTrack } from './SchedulePanel';
import { SermonCenter } from './SermonCenter';
import { SlideCanvas } from '../shared/SlideCanvas';
import { VideoCanvas } from '../shared/VideoCanvas';
import { TrackTabs } from './TrackTabs';
import { useContextMenu } from './useContextMenu';
import { useLibraryDelete } from './useLibraryDelete';
import { ListEmpty } from './ListEmpty';
import { pickNeighborId } from './pickNeighbor';
import type { PanelWidthControl } from './usePanelWidth';
import { Z_POPOVER, Z_POPOVER_SCRIM } from './zLayers';
import { MONO } from '../shared/fonts';
import { railHint } from './railHints';
import { RailHint } from './RailHint';
import { listRowStyle } from './listRows';
import { LiveBadge, RowStateMark } from './StateBadge';
import type { ResolvedHotkey } from '../../shared/hotkeys/match';

const SLIDE_HINT = railHint('slide');

/**
 * Delegate this mode populates on `slidesKeyRef` while active — mirrors MessageMode's
 * MessageKeyHandler/MessageKeyRef (see that file's doc comment for why a private ref,
 * not SermonMode's shared `keyHandlerRef`, is the right shape here).
 */
export interface SlidesKeyHandler {
  onArrow: (dir: 1 | -1) => void;
  onGoLive: () => void;
  /** Escape rung for this track's own overlays (deck-fallback modal, import popover) —
   * SermonMode's ladder consults this FIRST so Escape closes an overlay rather than
   * blacking the screen. Returns true if it consumed the press. */
  onEscape: () => boolean;
  /** True while the deck-fallback modal is up — a blocking modal, so SermonMode reports
   * it and App suppresses Enter/Delete behind it (same contract as SongsMode's QuickAdd). */
  isModalOpen: () => boolean;
  /** Registry actions SermonMode routes here while this track is on screen. */
  onAction: (a: ResolvedHotkey) => void;
}
export type SlidesKeyRef = MutableRefObject<SlidesKeyHandler | null>;

export interface SlidesTrackProps {
  slidesKeyRef: SlidesKeyRef;
  active: boolean;
  track: SermonTrack;
  setTrack: (t: SermonTrack) => void;
  // Shared with the Scripture and Message tracks — SermonMode owns a single pair for the
  // whole sermon page (Task 4), so the left/right rails stay the same width switching
  // tracks rather than each track remembering (or resetting) its own.
  leftPanel: PanelWidthControl;
  rightPanel: PanelWidthControl;
}

function iconFor(item: MediaItem): string {
  if (item.type === 'deck') return '▤';
  if (item.type === 'created') return '✎';
  if (item.type === 'video') return '▶';
  return '▣';
}

/** What kind of file a deck came from. Decks keep their source filename as the title
 * (main/mediaImport.ts), so the extension says it; a PDF is not a PowerPoint. */
function deckKind(title: string): string {
  const ext = title.slice(title.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'pdf') return 'PDF';
  if (ext === 'ppt' || ext === 'pptx') return 'PowerPoint';
  return 'Presentation';
}

/** Decks and made presentations step slide by slide and carry the numbered rail. */
function isMultiSlide(item: MediaItem): boolean {
  return item.type === 'deck' || item.type === 'created';
}

function slideCount(item: MediaItem): number {
  return item.type === 'created' ? (item.created ?? []).length : item.slides.length;
}

/** `3 slides`, `1 slide`. */
function countLabel(n: number): string {
  return `${n} ${n === 1 ? 'slide' : 'slides'}`;
}

/** The row's second line. The count leads: the line shares its width with the state badge,
 * so when the rail is narrow it is the kind that clips, which the title's icon already says. */
function metaFor(item: MediaItem): string {
  if (item.type === 'created') return `${countLabel(slideCount(item))} · Made in Helm`;
  if (item.type === 'deck') return `${countLabel(item.slides.length)} · ${deckKind(item.title)}`;
  if (item.type === 'video') return 'Video clip';
  return 'Image';
}

/** The header row's quiet line: the library row's own line, with the cued slide's place in
 *  front where the count was (`Slide 2 of 5 · PowerPoint`). */
function headerMetaFor(item: MediaItem, idx: number): string {
  const n = item.type === 'created' ? slideCount(item) : item.type === 'deck' ? item.slides.length : 1;
  if (n < 2) return metaFor(item);
  return `Slide ${idx + 1} of ${n} · ${item.type === 'created' ? 'Made in Helm' : deckKind(item.title)}`;
}

function fmtClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/** Slides track: a media library (left rail), the cued slide as the center hero (shared
 * with Scripture/Message via SermonCenter's `variant="slide"`), and — for decks only —
 * a numbered slide rail on the right. Ported character-exact from Lectern.dc.html's
 * `trackIsPresentation` branches: library list L209-225 (`mediaRows` L962), deck rail
 * L324-337 (`deckSlideRows` L964). Owns its own TrackTabs (not SchedulePanel) for the
 * same reason MessageMode does — see MessageMode.tsx's doc comment on the double-rail
 * bug that splitting them would cause. */
export function SlidesTrack({ slidesKeyRef, active, track, setTrack, leftPanel, rightPanel }: SlidesTrackProps): JSX.Element {
  const T = useContext(ThemeCtx);
  const { output, liveKey } = usePresentationState();
  const vstate = useVideoState();
  const [posMs, setPosMs] = useState(0);
  const [durMs, setDurMs] = useState(0);

  const [items, setItems] = useState<MediaItem[]>([]);
  const [selId, setSelId] = useState('');
  const [slideIdx, setSlideIdx] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [justImported, setJustImported] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  // + Add a slide. A cancelled creator with something typed in it is hidden, not unmounted,
  // behind a five-second "Closed without saving" Undo (rule 4), exactly as Pre-service's
  // card editor; the bumped session key makes the next open start clean.
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [creatorHidden, setCreatorHidden] = useState(false);
  const [creatorDirty, setCreatorDirty] = useState(false);
  const [creatorSession, setCreatorSession] = useState(0);
  const draftUndo = useTimedUndo<true>();
  const creatorShown = creatorOpen && !creatorHidden;
  const creatorMounted = creatorOpen && (!creatorHidden || draftUndo.pending !== null);
  // Deck-import calm-fallback surface (spec §9: never let an import failure throw
  // uncaught). 'no-libreoffice' is the structural `{ error }` result D1's importDeck
  // resolves with when soffice isn't found; 'failed' covers the promise REJECTING
  // mid-conversion (D1 flagged this can happen) — same modal, different copy.
  const [deckFallback, setDeckFallback] = useState<'no-libreoffice' | 'failed' | null>(null);
  // Spinner shown while a deck import (conversion + rasterization) is in flight — a
  // multi-second PPTX/PDF import otherwise gives no feedback and looks hung.
  const [importing, setImporting] = useState<null | { label: string }>(null);

  const contextMenu = useContextMenu();
  // The media library is a LIBRARY, not this Sunday's schedule: deleting from it removes
  // the files from disk, so it speaks the song library's confirm (useLibraryDelete) rather
  // than the schedules' undo, and like the song library it answers neither the Delete key
  // nor multi-select (decision 2, grammar rule 4 carve-out).
  const libraryDelete = useLibraryDelete(contextMenu);

  // Initial load: the media library, picking the first item as current.
  useEffect(() => {
    let live = true;
    void window.helm.media
      .list()
      .then((l) => {
        if (!live) return;
        setItems(l);
        setSelId((cur) => cur || (l[0]?.id ?? ''));
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, []);

  const selected = items.find((i) => i.id === selId) ?? null;
  const slides: Slide[] = selected ? slidesOf(selected) : [];
  const curIdx = Math.max(0, Math.min(slideIdx, slides.length - 1));
  const curSlide: Slide = slides[curIdx] ?? logoSlide();

  // Cue on every item/slide change (mirrors SermonMode's scripture cue effect and
  // MessageMode's quote cue effect) — recomputed from `items`/`selId`/`slideIdx` rather
  // than from the render-time `selected`/`slides`/`curIdx` above so the effect's own
  // dependency array stays primitive. Main's `applyCue` only hot-updates the live output
  // when the new key shares the current live key's flow (same item id for `pres:` keys;
  // see shared/presentation/core.ts's `sameFlow`) — so stepping within the SAME deck
  // while live hot-updates, and selecting a DIFFERENT item while live does not disturb
  // the output until Go Live is pressed again.
  //
  // `active && track === 'slides'` gates this to the track actually being the surface the
  // operator is driving — this component stays mounted while hidden (SermonMode's track
  // keep-alive, mirroring the mode-level contract), so without the gate the initial media
  // load would cue a slide from a background track. Both are deps, so re-revealing the
  // track re-cues the slide it was left on, restoring main's cued state after another
  // surface cued something else.
  useEffect(() => {
    if (!active || track !== 'slides') return;
    const sel = items.find((i) => i.id === selId);
    if (!sel) return;
    const sl = slidesOf(sel);
    if (!sl.length) return;
    const idx = Math.max(0, Math.min(slideIdx, sl.length - 1));
    window.helm.presentation.cue(keyForMedia(sel.id, idx), sl[idx]);
  }, [items, selId, slideIdx, active, track]);

  // Video items are backed by the shared main-owned video state: arm the selected
  // clip so the operator hero previews it (muted) and Go Live can mirror it. Uses
  // slidesOf's src so the key/src match what SlideCanvas/VideoCanvas render. Gated
  // like the cue effect above; the re-fire on reveal is safe because main's loadVideo
  // is idempotent on the already-loaded key (position/playing state kept).
  useEffect(() => {
    if (!active || track !== 'slides') return;
    const sel = items.find((i) => i.id === selId);
    if (!sel || sel.type !== 'video') return;
    const vsl = slidesOf(sel)[0];
    window.helm.video.load(keyForMedia(sel.id, 0), vsl.src ?? '');
  }, [items, selId, active, track]);

  // Progress broadcast from main (Task 2's media:importProgress) — updates the spinner
  // label with page counts while a deck import converts/rasterizes.
  useEffect(() => {
    const off = window.helm.media.onImportProgress((p) => {
      setImporting({
        label: p.phase === 'converting'
          ? 'Converting…'
          : `Rasterizing ${p.page ?? 0}/${p.pageCount ?? 0}…`
      });
    });
    return off;
  }, []);

  useEffect(() => {
    if (!justAdded) return;
    const t = setTimeout(() => setJustAdded(false), 2200);
    return () => clearTimeout(t);
  }, [justAdded]);

  // Brief post-import confirmation; clears itself after 2.2s.
  useEffect(() => {
    if (!justImported) return;
    const t = setTimeout(() => setJustImported(false), 2200);
    return () => clearTimeout(t);
  }, [justImported]);

  const curKey = selected ? keyForMedia(selected.id, curIdx) : '';
  // `sameFlow`, not key equality: within the live deck the cue effect hot-updates the
  // screen (main's `applyCue` follows same-flow keys), so stepping slides leaves the verb
  // nothing to do — not one broadcast round-trip later. Key equality here made the button
  // flash green for the gap between the cue send and the liveKey broadcast returning.
  const cuedIsLive = output === 'live' && sameFlow(liveKey, curKey);
  // Decision 7: another item lined up behind the deck/image/video on screen.
  const queued = isQueuedBehind(output, liveKey, curKey);
  const isItemLive = (item: MediaItem): boolean => output === 'live' && sameFlow(liveKey, keyForMedia(item.id, 0));

  const selectItem = (item: MediaItem): void => {
    setSelId(item.id);
    setSlideIdx(0);
  };

  // Confirmed already (useLibraryDelete), so this is the real thing: main deletes the files
  // and answers with the library, which is applied as-is. When the deleted item was the cue,
  // the hero moves to its neighbour, computed from the list as it was before the delete.
  const deleteItem = (id: string): void => {
    const cueDisplaced = id === selId;
    const neighborId = pickNeighborId(items, [id]);
    window.helm.media
      .remove(id)
      .then((l) => {
        setItems(l);
        if (cueDisplaced) {
          setSelId(neighborId);
          setSlideIdx(0);
        }
      })
      .catch(console.error);
  };

  const stepSlide = (dir: 1 | -1): void => {
    if (!slides.length) return;
    setSlideIdx((i) => Math.max(0, Math.min(slides.length - 1, i + dir)));
  };

  const goLive = (): void => {
    // Same stop SermonMode/SongsMode make (#85): when the cued slide is already on screen
    // the verb has nothing to do. Without this, Enter — the button's keyboard twin, which
    // ignores the disabled state — would reach main's goLive on the live key and take the
    // screen down.
    if (!selected || !slides.length || cuedIsLive) return;
    const key = keyForMedia(selected.id, curIdx);
    // Scope decision: Go Live on a video lands it PAUSED, never auto-playing audio —
    // the operator presses Play once it's on-air. This also preserves any position the
    // operator scrubbed to while previewing. A takedown (already live) and non-video
    // items are unaffected.
    if (selected.type === 'video' && !cuedIsLive) {
      if (vstate.key !== key) window.helm.video.load(key, curSlide.src ?? '');
      window.helm.video.pause(); // idempotent if already paused; re-anchors to the current position
    }
    window.helm.presentation.goLive(key, slides[curIdx]);
  };

  // Double-click a library row or a deck slide (#58). Idempotent, so a double-click on the
  // slide already showing is a no-op — which also means `takeLive` returns the state
  // unchanged and the store skips the broadcast, so a playing video is never re-pushed.
  //
  // Mirrors goLive's video rule: a video lands PAUSED, never auto-playing audio into the
  // room. Skipped when this key is already live, exactly as goLive skips it for a takedown.
  const takeSlideLive = (item: MediaItem, idx: number): void => {
    const itemSlides = slidesOf(item);
    const sl = itemSlides[idx];
    if (!sl) return;
    const key = keyForMedia(item.id, idx);
    const alreadyLive = output === 'live' && liveKey === key;
    if (item.type === 'video' && !alreadyLive) {
      if (vstate.key !== key) window.helm.video.load(key, sl.src ?? '');
      window.helm.video.pause();
    }
    window.helm.presentation.take(key, sl);
  };

  const takeDown = (): void => {
    window.helm.presentation.setOutput('black');
  };

  // Unified post-import handling for every media type: a canceled picker leaves selection
  // untouched; otherwise select the newly-added item (diff against the ids captured before
  // the import), scroll it into view, and flash "Imported ✓". Replaces the old per-type
  // refreshFrom (which left a non-empty library stuck on its prior selection) and the
  // fragile id-diff cancel heuristic (main now returns an explicit `canceled` flag).
  const applyImport = (res: MediaImportResult, prevIds: Set<string>): void => {
    if (res.canceled) return;
    const added = res.items.find((i) => !prevIds.has(i.id));
    setItems(res.items);
    if (added) {
      setSelId(added.id);
      setSlideIdx(0);
      setJustImported(true);
      requestAnimationFrame(() => {
        document.querySelector(`[data-media-id="${added.id}"]`)?.scrollIntoView?.({ block: 'nearest' });
      });
    }
  };

  const runImport = (
    call: () => Promise<MediaImportResult>,
    onError?: (err: unknown) => void
  ): void => {
    setImportOpen(false);
    const prevIds = new Set(items.map((i) => i.id));
    void call()
      .then((res) => {
        setImporting(null);
        if (res.error === 'no-libreoffice') { setDeckFallback('no-libreoffice'); return; }
        applyImport(res, prevIds);
      })
      .catch((err: unknown) => { setImporting(null); console.error(err); onError?.(err); });
  };

  const openCreator = (): void => {
    setImportOpen(false);
    draftUndo.cancel();
    setCreatorHidden(false);
    setCreatorDirty(false);
    setCreatorSession((n) => n + 1);
    setCreatorOpen(true);
  };
  const cancelCreator = (): void => {
    if (!creatorDirty) {
      setCreatorOpen(false);
      return;
    }
    setCreatorHidden(true);
    draftUndo.arm(true);
  };
  const reopenDraft = (): void => {
    draftUndo.cancel();
    setCreatorHidden(false);
  };
  // The new slide becomes the cue, scrolled into view, with a brief "Added ✓".
  const applyCreated = (res: CreateSlideResult): void => {
    draftUndo.cancel();
    setCreatorOpen(false);
    setCreatorHidden(false);
    setItems(res.items);
    setSelId(res.itemId);
    setSlideIdx(res.index);
    setJustImported(false);
    setJustAdded(true);
    requestAnimationFrame(() => {
      document.querySelector(`[data-media-id="${res.itemId}"]`)?.scrollIntoView?.({ block: 'nearest' });
    });
  };

  const importImages = (): void => runImport(() => window.helm.media.importImages());
  const importVideo = (): void => runImport(() => window.helm.media.importVideo());
  const importDeck = (): void => {
    setImporting({ label: 'Importing…' });
    runImport(
      () => window.helm.media.importDeck(),
      () => setDeckFallback('failed')
    );
  };

  // Escape backs out this track's own overlays, modal before popover (only one can be
  // open from the UI today, but the blocking modal wins if both somehow are).
  const escapeOverlays = (): boolean => {
    if (creatorShown) {
      cancelCreator();
      return true;
    }
    if (deckFallback) {
      setDeckFallback(null);
      return true;
    }
    if (importOpen) {
      setImportOpen(false);
      return true;
    }
    return false;
  };

  // Registers this mode's own key delegate only while active (mirrors MessageMode's
  // messageKeyRef-registration effect) — no deps array so it always captures the latest
  // stepSlide/goLive closures. LAYOUT effect: SermonMode's isModalOpen delegates straight
  // through to this handle, so a passive registration would leave the whole chain a commit
  // behind and Escape would answer for an overlay that is already gone (see SongsMode.tsx).
  useLayoutEffect(() => {
    if (!active) return;
    slidesKeyRef.current = {
      onArrow: stepSlide,
      onGoLive: goLive,
      onEscape: escapeOverlays,
      isModalOpen: () => deckFallback !== null || creatorShown,
      // A digit taps row N of the deck's own numbered slide rail: the cue moves, and while
      // this deck is live the screen follows, exactly as the rail's tap does. Single-slide
      // items have no rail, so there is nothing to jump to.
      onAction: (a) => {
        if (a.id !== 'item.jump' || !a.digit) return;
        if (!selected || !isMultiSlide(selected) || a.digit > slides.length) return;
        setSlideIdx(a.digit - 1);
      }
    };
    return () => {
      slidesKeyRef.current = null;
    };
  });

  // On-deck: preview the next slide within the deck; end-of-deck (or single-slide
  // image/video items) past the last slide. Real deck slides are plain images (D1
  // rasterizes each PPTX slide to a PNG) rather than the design mock's richly-typed
  // title/point slides, so the preview text is positional rather than content-derived.
  let ondeckTag = '—';
  let ondeckTagColor = T.faint;
  let ondeckTitle = '';
  let ondeckPreview = '';
  if (selected) {
    const hasNext = curIdx + 1 < slides.length;
    if (hasNext) {
      ondeckTag = 'SLIDE';
      ondeckTagColor = T.sermon;
      ondeckTitle = isMultiSlide(selected) ? `${selected.title} — Slide ${curIdx + 2}` : selected.title;
      ondeckPreview = isMultiSlide(selected) ? `Slide ${curIdx + 2} of ${slides.length}` : 'Single item';
    } else {
      ondeckTitle = isMultiSlide(selected) ? `End of ${selected.title}` : 'Single item';
      ondeckPreview = 'Pick another from the left';
    }
  }

  const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', gap: '1px', background: T.hairline };
  const railStyle: CSSProperties = { width: `${leftPanel.width}px`, flexShrink: 0, background: T.panel, display: 'flex', flexDirection: 'column', minHeight: 0 };
  // A library row at the rail's default width has room for about a dozen characters beside a
  // 74px thumbnail and a trailing badge, so names clipped to "Welcome ho…". The thumbnail
  // is smaller, the name takes two lines, and the badge sits at the end of the second line,
  // whose text is the only thing that clips. The badge never shares a line with the name, so
  // cueing or going live cannot re-wrap a name or change a row's height (rule 5).
  const thumbBoxStyle: CSSProperties = { width: '60px', aspectRatio: '16/9', borderRadius: RADIUS.sm, overflow: 'hidden', position: 'relative', flexShrink: 0, boxShadow: `inset 0 0 0 1px ${T.border}` };
  // The add chip every rail carries at the top (Scripture's schedAddStyle, Songs' addChip),
  // in this track's colour. Import is the verb because the source is a file.
  const importChipStyle: CSSProperties = railAddStyle(T.sermon);
  const rowTitleStyle: CSSProperties = {
    fontWeight: 600,
    fontSize: TYPE.body,
    lineHeight: 1.3,
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    // A deck is named after its file, which may have no spaces to break at.
    overflowWrap: 'anywhere'
  };
  const rowMetaLineStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px', minHeight: '14px' };
  const rowMetaStyle: CSSProperties = { flex: 1, minWidth: 0, fontSize: TYPE.meta, color: T.faint, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
  const importPopStyle: CSSProperties = {
    position: 'absolute',
    top: '38px', // opens DOWNWARD from the add chip (was bottom: 46px)
    right: 0,
    zIndex: Z_POPOVER,
    width: '180px',
    background: T.panel3,
    borderRadius: RADIUS.lg,
    padding: '6px',
    boxShadow: T.floatShadow
  };
  const importRowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    width: '100%',
    padding: '9px 10px',
    borderRadius: RADIUS.md,
    cursor: 'pointer',
    fontSize: TYPE.body,
    fontWeight: 600,
    color: T.text,
    background: 'transparent'
  };
  const importingRowStyle: CSSProperties = {
    display: 'flex', alignItems: 'center', gap: '8px',
    margin: '4px 2px', padding: '10px 12px', borderRadius: RADIUS.lg,
    background: T.panel3, color: T.dim, fontSize: TYPE.body, fontWeight: 600
  };
  const comingPanelStyle: CSSProperties = { width: `${rightPanel.width}px`, flexShrink: 0, background: T.panel, display: 'flex', flexDirection: 'column', minHeight: 0 };
  const numStyle = (isCued: boolean): CSSProperties => ({
    fontFamily: MONO,
    fontSize: TYPE.meta,
    width: '16px',
    flexShrink: 0,
    textAlign: 'right',
    color: isCued ? T.sermon : T.faint,
    fontWeight: isCued ? 700 : 400
  });
  const thumbStyle = (isCued: boolean, isLive: boolean): CSSProperties => ({
    flex: 1,
    aspectRatio: '16/9',
    borderRadius: RADIUS.md,
    overflow: 'hidden',
    position: 'relative',
    // Outset, the thumb's own geometry, so the ring never covers the image; `liveRing` is the
    // inset variant for cards.
    boxShadow: isLive ? `0 0 0 2px ${T.live}, 0 6px 18px rgba(0,0,0,.25)` : isCued ? `0 0 0 2px ${T.sermon}66` : `inset 0 0 0 1px ${T.border}`
  });
  const deckRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: '9px', width: '100%', padding: '5px 6px', borderRadius: RADIUS.md, cursor: 'pointer', background: 'transparent', userSelect: 'none' };
  const transportBtnStyle: CSSProperties = {
    height: '34px', padding: '0 14px', borderRadius: RADIUS.md, background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.border}`, fontSize: TYPE.body, fontWeight: 600, color: T.dim,
    display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'nowrap'
  };
  const transportTimeStyle: CSSProperties = {
    fontFamily: MONO, fontSize: TYPE.small, color: T.dim, fontVariantNumeric: 'tabular-nums'
  };

  // The right-hand panel (deck slide rail / video transport) only renders for those two
  // media types — gate its divider the same way so there's nothing to divide otherwise
  // (e.g. a plain image, which has no right panel at all).
  const hasRightPanel = selected != null && (isMultiSlide(selected) || selected.type === 'video');

  const heroMedia =
    selected && selected.type === 'video' ? (
      <VideoCanvas
        slide={curSlide}
        forceMuted
        fill
        onTime={setPosMs}
        onDuration={(ms) => { setDurMs(ms); window.helm.video.reportDuration(ms); }}
        onEnded={() => window.helm.video.pause()}
      />
    ) : undefined;

  return (
    <div style={rootStyle}>
      <div style={railStyle} data-tour="slides-rail">
        <div style={{ padding: '12px 12px 10px', flexShrink: 0 }}>
          <TrackTabs theme={T} track={track} setTrack={setTrack} />
        </div>
        <div style={{ padding: '0 12px 10px', flexShrink: 0, display: 'flex', gap: '6px' }}>
          <button style={{ ...importChipStyle, flex: 1, minWidth: 0 }} onClick={openCreator} title="Make a title or list slide">
            + Add a slide
          </button>
          <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
            <button style={importChipStyle} onClick={() => setImportOpen((o) => !o)}>
              + Import
            </button>
            {importOpen && (
              <>
                <div style={{ position: 'fixed', inset: 0, zIndex: Z_POPOVER_SCRIM }} onClick={() => setImportOpen(false)} />
                <div style={importPopStyle}>
                  <button style={importRowStyle} onClick={importImages}>Images</button>
                  <button style={importRowStyle} onClick={importVideo}>Video</button>
                  <button style={importRowStyle} onClick={importDeck}>Slides / PDF</button>
                </div>
              </>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', padding: '0 14px 9px', flexShrink: 0 }}>
          <div
            // One line: at the rail's 200px minimum the heading truncates rather than
            // wrapping, so the Imported ✓ flash stays on the same line.
            style={{ fontSize: TYPE.caps, letterSpacing: '0.1em', color: T.faint, fontWeight: 600, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            title="Presentations & media"
          >
            PRESENTATIONS &amp; MEDIA {justImported && <span style={{ color: T.sermon, letterSpacing: 0 }}>· Imported ✓</span>}
            {justAdded && <span style={{ color: T.sermon, letterSpacing: 0 }}>· Added ✓</span>}
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {importing && (
            <div style={importingRowStyle}>
              <span style={{ opacity: 0.8 }}>⏳</span> {importing.label}
            </div>
          )}
          {items.length === 0 && (
            <ListEmpty>
              No media yet. Make a slide with <b>+ Add a slide</b>, or bring in slides, images, or video with <b>+ Import</b>.
            </ListEmpty>
          )}
          {items.map((item) => (
            <button
              key={item.id}
              data-media-id={item.id}
              // The whole name and line, for a name longer than two lines or a clipped kind.
              title={`${item.title} · ${metaFor(item)}`}
              style={{
                ...listRowStyle(T, T.sermon, {
                  live: isItemLive(item),
                  selected: false,
                  current: item.id === selId
                }),
                // The row with a picture: the thumbnail sets its height, so the text centres on it.
                alignItems: 'center',
                gap: '10px',
                padding: '8px 9px'
              }}
              onClick={() => selectItem(item)}
              onDoubleClick={() => {
                selectItem(item);
                takeSlideLive(item, 0);
              }}
              onContextMenu={(e) =>
                libraryDelete.open(e, {
                  isLive: output === 'live' && sameFlow(liveKey, keyForMedia(item.id, 0)),
                  onDelete: () => deleteItem(item.id)
                })
              }
            >
              <div style={thumbBoxStyle}>
                <SlideCanvas slide={slidesOf(item)[0]} fill />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div data-media-title style={rowTitleStyle}>
                  {/* No-break space: a name with nowhere to break must not leave the icon alone on line one. */}
                  {iconFor(item)}{'\u00A0'}{item.title}
                </div>
                <div style={rowMetaLineStyle}>
                  <div data-media-meta style={rowMetaStyle}>{metaFor(item)}</div>
                  <RowStateMark
                    theme={T}
                    accent={T.sermon}
                    live={isItemLive(item)}
                    queued={queued && item.id === selId}
                    current={item.id === selId}
                  />
                </div>
              </div>
            </button>
          ))}
        </div>
        {creatorHidden && draftUndo.pending && (
          <UndoToast label="" message="Closed without saving" accent={T.sermon} onUndo={reopenDraft} />
        )}
      </div>

      <PanelDivider active={leftPanel.dragging} onMouseDown={leftPanel.startDrag} />

      <SermonCenter
        theme={T}
        variant="slide"
        accent={T.sermon}
        output={output}
        liveKey={liveKey}
        cuedIsLive={cuedIsLive}
        headerTitle={selected?.title ?? ''}
        headerMeta={selected ? headerMetaFor(selected, curIdx) : ''}
        slide={curSlide}
        heroMedia={heroMedia}
        ondeckTag={ondeckTag}
        ondeckTagColor={ondeckTagColor}
        ondeckTitle={ondeckTitle}
        ondeckPreview={ondeckPreview}
        unit="slide"
        onPrev={() => stepSlide(-1)}
        onNext={() => stepSlide(1)}
        onGoLive={goLive}
        // An empty library renders the fallback logo in the hero; Go live would be a no-op,
        // so it must not sit there looking armed (#88).
        canGoLive={selected !== null && slides.length > 0}
        queuedTitle={queued && selected ? selected.title : undefined}
        onTakeDown={takeDown}
      />

      {hasRightPanel && <PanelDivider active={rightPanel.dragging} onMouseDown={rightPanel.startDrag} />}

      {selected && isMultiSlide(selected) && (
        <div style={comingPanelStyle}>
          <div style={{ padding: '14px 15px 10px', flexShrink: 0 }}>
            {/* The hint's tooltip sits on the heading row; the name keeps its own (it clips). */}
            <div title={SLIDE_HINT} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <div data-deck-title title={selected.title} style={{ fontSize: TYPE.meta, letterSpacing: '0.1em', color: T.faint, fontWeight: 600, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{selected.title}</div>
              <div style={{ fontFamily: MONO, fontSize: TYPE.caps, color: T.sermon, flexShrink: 0, whiteSpace: 'nowrap' }}>{countLabel(slides.length)}</div>
            </div>
            <RailHint theme={T} text={SLIDE_HINT} rows={slides.length} style={{ marginTop: '6px' }} />
          </div>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 12px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {slides.map((sl, i) => {
              const isCued = i === curIdx;
              const isLive = output === 'live' && liveKey === keyForMedia(selected.id, i);
              return (
                <button key={i} style={deckRowStyle} onClick={() => setSlideIdx(i)} onDoubleClick={() => { setSlideIdx(i); takeSlideLive(selected, i); }}>
                  <div style={numStyle(isCued)}>{i + 1}</div>
                  <div style={thumbStyle(isCued, isLive)}>
                    <SlideCanvas slide={sl} fill />
                    {isLive && <LiveBadge theme={T} chip style={{ position: 'absolute', top: '5px', left: '5px' }} />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {selected && selected.type === 'video' && (
        <div style={comingPanelStyle}>
          <div style={{ padding: '14px 15px 10px', flexShrink: 0 }}>
            <div style={{ fontSize: TYPE.meta, letterSpacing: '0.1em', color: T.faint, fontWeight: 600 }}>VIDEO</div>
            <div style={{ fontSize: TYPE.small, color: T.faint, marginTop: '6px', lineHeight: 1.45 }}>
              Preview plays here muted; the audience hears it once it&rsquo;s live.
            </div>
          </div>
          <div style={{ padding: '0 15px 15px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <button
                style={transportBtnStyle}
                onClick={() => (vstate.playing ? window.helm.video.pause() : window.helm.video.play())}
              >
                {vstate.playing ? '❙❙ Pause' : '▶ Play'}
              </button>
              <div style={transportTimeStyle}>
                {fmtClock(posMs)} / {fmtClock(durMs)}
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(1, durMs)}
              value={Math.min(posMs, durMs || 0)}
              onInput={(e) => setPosMs(Number((e.target as HTMLInputElement).value))}
              onChange={(e) => window.helm.video.seek(Number(e.target.value))}
              style={{ width: '100%' }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button style={transportBtnStyle} onClick={() => window.helm.video.setMuted(!vstate.muted)}>
                {vstate.muted ? 'Muted' : 'Mute'}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(vstate.volume * 100)}
                onChange={(e) => window.helm.video.setVolume(Number(e.target.value) / 100)}
                style={{ flex: 1, minWidth: 0 }}
              />
            </div>
          </div>
        </div>
      )}

      {deckFallback && (
        <ModalShell onClose={() => setDeckFallback(null)} variant="card" width="100%" maxWidth="420px">
          <div style={{ fontSize: TYPE.title, fontWeight: 700, marginBottom: '10px' }}>
            {deckFallback === 'no-libreoffice' ? 'PowerPoint import unavailable' : "Couldn't import that file"}
          </div>
          <div style={{ fontSize: TYPE.body, color: T.dim, lineHeight: 1.5 }}>
            {deckFallback === 'no-libreoffice'
              ? 'Install LibreOffice to import PowerPoint decks, or export your slides as images and add them individually.'
              : "Couldn't convert that presentation or PDF."}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '18px' }}>
            <button style={modalDoneStyle(T)} onClick={() => setDeckFallback(null)}>
              Done
            </button>
          </div>
        </ModalShell>
      )}

      {creatorMounted && (
        <SlideCreator
          key={creatorSession}
          items={items}
          selectedId={selId}
          hidden={creatorHidden}
          onDirtyChange={setCreatorDirty}
          onCancel={cancelCreator}
          onAdded={applyCreated}
        />
      )}

      {contextMenu.menu}
    </div>
  );
}
