import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type MutableRefObject
} from 'react';
import type { ThemeMode } from './App';
import type { ResolvedHotkey } from '../../shared/hotkeys/match';
import { ThemeCtx } from './ThemeCtx';
import { usePresentationState } from '../shared/useHelm';
import { useTakeGuard } from './useTakeGuard';
import { useDebouncedSearch } from './useDebouncedSearch';
import { buildQuoteSlide, buildReadingSlide, keyForMessageQuote, keyForReading } from '../../shared/message/slides';
import { isQueuedBehind, sameFlow } from '../../shared/presentation/core';
import { norm } from '../../shared/search/fuzzy';
import { highlightTokens, snippetAround } from '../../shared/search/highlight';
import { clampPart, partBetween, samePart, splitSentences, type QuotePart } from '../../shared/message/sentences';
import type { Message, MessageMeta, QuoteRow, QuoteScheduleItem, TapeRow, TimingMap } from '../../shared/types';
import { MessageSearchRail, type MsgQuoteRow, type MsgScheduleRow, type MsgTapeRow } from './MessageSearchRail';
import { ParagraphRail } from './ParagraphRail';
import { PanelDivider } from './PanelDivider';
import { type SermonTrack } from './SchedulePanel';
import { SermonCenter } from './SermonCenter';
import { TapePlayer } from './TapePlayer';
import { TrackTabs } from './TrackTabs';
import { useContextMenu } from './useContextMenu';
import { filterPending, useDeferredRemove } from './useDeferredRemove';
import { deleteMenuItems, useListSelection } from './useListSelection';
import { clearSelectionRung } from './escapeLadder';
import type { PanelWidthControl } from './usePanelWidth';

/** Absolute filesystem path (as returned by `Message.audioPath`) → a `file://` URL
 * playable by an HTML5 `<audio>` element. Handles POSIX paths (`/a/b.m4a`) and Windows
 * drive paths (`C:\a\b.m4a` → `file:///C:/a/b.m4a`) the same way: normalize slashes,
 * ensure a leading `/`, percent-encode. */
function audioFileUrl(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const abs = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return `file://${encodeURI(abs)}`;
}

/**
 * Delegate this mode populates on `messageKeyRef` while active — a ref private to the
 * SermonMode/MessageMode pair, distinct from App's shared `keyHandlerRef`. SermonMode
 * stays the sole owner of `keyHandlerRef` (registers it once, unconditionally) and its
 * delegate reads `messageKeyRef.current` when `track === 'message'`. Giving MessageMode
 * its own private ref — instead of writing `keyHandlerRef.current` directly in parallel
 * with SermonMode's own registration effect — avoids the ordering race SermonMode's
 * keyHandlerRef-registration comment warns about (two effects racing to own the same
 * ref, order-dependent on which mode's effect runs last in a given commit).
 */
export interface MessageKeyHandler {
  onArrow: (dir: 1 | -1) => void;
  onGoLive: () => void;
  /** Delete/Backspace: remove the quote-schedule selection, if any (#90/#8). */
  onDelete: () => void;
  /** Escape: clear a queued quote. True when it consumed the press. */
  onEscape: () => boolean;
  /** Escape's clear-selection rung (grammar rule 9): drop the quote-schedule selection and
   * report true, or false when none is on screen. */
  clearSelection: () => boolean;
  /** Registry actions SermonMode routes here while this track is on screen: `/` focuses the
   * search, Mod+Backspace clears it, a digit picks quote-schedule row N (grammar rule 9). */
  onAction: (a: ResolvedHotkey) => void;
}
export type MessageKeyRef = MutableRefObject<MessageKeyHandler | null>;

export interface MessageModeProps {
  themeMode: ThemeMode;
  messageKeyRef: MessageKeyRef;
  active: boolean;
  track: SermonTrack;
  setTrack: (t: SermonTrack) => void;
  // Shared with the Scripture and Slides tracks — SermonMode owns a single pair for the
  // whole sermon page (Task 4), so the left/right rails stay the same width switching
  // tracks rather than each track remembering (or resetting) its own.
  leftPanel: PanelWidthControl;
  rightPanel: PanelWidthControl;
  /** Message import lives in Settings; the no-tapes empty state needs a way there (#88). */
  onOpenSettings: () => void;
}

/** Message track: a single left rail (track tabs + search/scope the tape corpus, owned
 * here rather than split across SchedulePanel and a sibling MessageSearchRail column —
 * see TrackTabs/MessageSearchRail doc comments), the cued quote as the center hero, and
 * the current tape's paragraphs (planned quotes highlighted) on the right. Ported
 * character-exact from Lectern.pretty.html's `trackIsMessage` branch. */
export function MessageMode({ themeMode, messageKeyRef, active, track, setTrack, leftPanel, rightPanel, onOpenSettings }: MessageModeProps): JSX.Element {
  const T = useContext(ThemeCtx);
  const dark = themeMode === 'dark';
  const { output, liveKey, liveSnap } = usePresentationState();
  // Staleness guard for the double-click take that resolves a tape first (#58).
  const beginTake = useTakeGuard(output);

  const [list, setList] = useState<MessageMeta[]>([]);
  const [msgId, setMsgId] = useState('');
  const [msg, setMsg] = useState<Message | null>(null);
  const [msgIdx, setMsgIdx] = useState(0);
  const [q, setQ] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<QuoteScheduleItem[]>([]);
  // A quote picked from the tape that is on screen (2026-10-12 default for the question the
  // signals plan left open). Main's `applyCue` follows a same-flow cue onto the screen, so
  // moving the cursor there would jump the projector, the jump decision 3 removed from
  // Scripture. It is lined up instead; Go live, Enter or a double click takes it.
  const [queuedQuote, setQueuedQuote] = useState<{
    msgId: string; ord: number; title: string; part: QuotePart | null; text: string | undefined;
  } | null>(null);
  // "Show only this part": the sentences of the cued paragraph the operator picked in the
  // hero. Stored with the paragraph it belongs to, so a stale part can never apply to
  // another paragraph (`curPart` below only reads it while it still names the cursor).
  // `anchor` is the last plain click, the fixed end a Shift-click ranges from (rule 6).
  const [partPick, setPartPick] = useState<{ msgId: string; ord: number; part: QuotePart; anchor: number } | null>(null);
  // A pick made while this quote is ON SCREEN. It is only marked in the hero until Go live,
  // Enter or a double-click commits it, so the congregation never watches a range being
  // built one click at a time. `part: null` is a pending "Whole paragraph".
  const [pendingPick, setPendingPick] = useState<{ msgId: string; ord: number; part: QuotePart | null; anchor: number } | null>(null);
  // Carries the `scope` the results were FETCHED for, not just the rows: the quote rows are
  // titled and headed differently depending on the scope, so rendering one round trip's
  // quotes under another round trip's scope mislabels them (see quoteRows below).
  const [searchRes, setSearchRes] = useState<{ q: string; scope: string | null; tapes: TapeRow[]; quotes: QuoteRow[] }>({
    q: '',
    scope: null,
    tapes: [],
    quotes: []
  });
  // Tape-player state: `timing` and `activeOrd` drive the reading-view sync (Task 12);
  // `downloading` mirrors an in-flight on-demand audio fetch for the *current* tape,
  // owned here (not TapePlayer) so an `onAudioProgress` error can clear it cleanly
  // instead of leaving the player stuck. All three are tape-scoped and reset below
  // alongside the message refetch whenever `msgId` changes.
  const [timing, setTiming] = useState<TimingMap>([]);
  const [activeOrd, setActiveOrd] = useState(0);
  const [downloading, setDownloading] = useState(false);

  // The standard list kit (#90/#8), same three pieces the scripture and media rails use:
  // range selection, a right-click menu, and a deferred-commit delete whose undo restores
  // the schedule's original order.
  const contextMenu = useContextMenu();
  const sel = useListSelection(schedule.map((it) => it.id));
  const undo = useDeferredRemove<QuoteScheduleItem>({
    commit: (batch) => {
      window.helm.quoteSchedule
        .removeMany(batch.map((it) => it.id))
        .then(applyRows)
        .catch((err: unknown) => {
          console.error(err);
          window.helm.quoteSchedule.list().then(applyRows).catch(console.error);
        });
    },
    restore: () => {
      window.helm.quoteSchedule.list().then(setSchedule).catch(console.error);
    }
  });

  // Every list main hands back goes through here — see `filterPending`. `restore`
  // deliberately bypasses it: that call wants the full list.
  function applyRows(rows: QuoteScheduleItem[]): void {
    setSchedule(filterPending(undo, rows));
  }

  // Mirrors SermonMode's removeReadings: the rows leave the rail on the gesture, the
  // delete lands when the undo window closes.
  const removeQuotes = (ids: string[]): void => {
    const batch = schedule.filter((it) => ids.includes(it.id));
    if (!batch.length) return;
    setSchedule((rows) => rows.filter((it) => !ids.includes(it.id)));
    if (ids.some((id) => sel.isSelected(id))) sel.clear();
    undo.remove(batch);
  };

  // Initial load: the tape list (picking the first as current) and the quote schedule.
  // `live` guards each against unmount (track switched away) before the promise resolves.
  // The list is read again when a tape install ends (finished or stopped), so tapes installed
  // from Settings while this page is up are searchable without leaving it.
  useEffect(() => {
    let live = true;
    const loadList = (): void => {
      void window.helm.message
        .list()
        .then((l) => {
          if (!live) return;
          setList(l);
          setMsgId((cur) => cur || (l[0]?.id ?? ''));
        })
        .catch(console.error);
    };
    loadList();
    void window.helm.quoteSchedule
      .list()
      .then((s) => {
        if (live) setSchedule(s);
      })
      .catch(console.error);
    const offInstall = window.helm.message.onInstallProgress((p) => {
      if (p.phase === 'done' || p.phase === 'error') loadList();
    });
    return () => {
      live = false;
      offInstall();
    };
  }, []);

  // Reset the tape-scoped player state (`activeOrd`/`downloading`/`timing`) the instant
  // `msgId` changes — a stale `activeOrd` from the previous tape would otherwise make a
  // same-render Follow-along click cue the *new* tape at the *old* tape's ord. This is
  // React's sanctioned "adjust state when a prop changes" pattern (setState during
  // render, guarded by comparing against a mirrored-in-state previous value) rather than
  // an effect — `react-hooks/set-state-in-effect` flags unconditional setState calls at
  // the top of a `useEffect` body, and this also avoids the extra committed render an
  // effect-based reset would cost.
  const [resetForMsgId, setResetForMsgId] = useState(msgId);
  if (msgId !== resetForMsgId) {
    setResetForMsgId(msgId);
    setActiveOrd(0);
    setDownloading(false);
    setTiming([]);
  }

  // Full message (paragraphs) refetch on tape change. Skips the fetch (without touching
  // state) while msgId is still empty pre-load — `liveMsg` below already reads as null
  // in that case since no fetched `msg.id` will ever equal ''.
  useEffect(() => {
    if (!msgId) return;
    let live = true;
    void window.helm.message
      .get(msgId)
      .then((m) => {
        if (live) setMsg(m);
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [msgId]);

  // The tape's timing map (Task 5's `activeOrdAt`/`TimingMap`) — `[]` for every tape in
  // slice 4 (aeneas alignment is slice 4b; see
  // docs/superpowers/notes/2026-07-03-the-table-acquisition.md), which makes
  // `activeOrdAt` always resolve to ord 0. The reading view therefore won't auto-scroll
  // yet, but the plumbing is wired so it "just works" once 4b populates real spans.
  useEffect(() => {
    if (!msgId) return;
    let live = true;
    void window.helm.message
      .timing(msgId)
      .then((t) => {
        if (live) setTiming(t);
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [msgId]);

  // On-demand audio download progress for the *current* tape. Re-`get`s the message on
  // `done` so `audioSrc` (derived from `liveMsg.audioPath` below) picks up the freshly
  // cached path; clears `downloading` on both `done` and `error` so a failed download
  // doesn't leave the player stuck.
  useEffect(() => {
    if (!msgId) return;
    const off = window.helm.message.onAudioProgress((p) => {
      if (p.msgId !== msgId) return;
      if (p.phase === 'done') {
        setDownloading(false);
        void window.helm.message
          .get(msgId)
          .then((m) => {
            if (m) setMsg(m);
          })
          .catch(console.error);
      } else if (p.phase === 'error') {
        setDownloading(false);
      } else {
        setDownloading(true);
      }
    });
    return off;
  }, [msgId]);

  // Tape/quote search, scoped to `scope` when set. Skips the fetch (without touching
  // state) while `q` is empty — consumers below gate all three row lists on `hasSearch`
  // so a stale non-empty `searchRes` from a previous query is never rendered once the
  // box is cleared, avoiding a synchronous setState-in-effect reset. Keystrokes are
  // debounced (#15); a scope change re-searches at once.
  useDebouncedSearch(q.trim() ? q : null, scope, (query, stillWanted) => {
    void window.helm.message
      .search(query, scope)
      .then((r) => {
        if (stillWanted()) setSearchRes({ q: query, scope, ...r });
      })
      .catch(console.error);
  });

  // `msg` is fetched async and keyed by `msgId`; right after switching tapes there's a
  // render or two where `msg` still holds the *previous* tape's paragraphs before the
  // new fetch resolves. Only trust it once it actually matches the tape we're looking
  // at (mirrors SermonMode's `liveChapter` guard).
  const liveMsg = msg && msg.id === msgId ? msg : null;

  // The cued paragraph, its sentences, and the part of it that is picked (null = whole).
  const curPara = liveMsg ? liveMsg.paragraphs[Math.max(0, Math.min(msgIdx, liveMsg.paragraphs.length - 1))] : null;
  const curSentences = curPara ? splitSentences(curPara.text) : [];
  const curPart =
    partPick && partPick.msgId === msgId && partPick.ord === msgIdx ? clampPart(partPick.part, curSentences.length) : null;
  const partFrom = curPart ? curPart.from : null;
  const partTo = curPart ? curPart.to : null;

  // Cue on every tape/paragraph change (mirrors SermonMode's scripture cue effect).
  // `active && track === 'message'` gates this to the track actually being the surface
  // the operator is driving — this component stays mounted while hidden (SermonMode's
  // track keep-alive), so without the gate the initial tape load would cue a quote from
  // a background track. Both are deps, so re-revealing the track re-cues the quote it
  // was left on (see SlidesTrack's cue effect for the same pattern).
  useEffect(() => {
    if (!active || track !== 'message') return;
    if (!liveMsg) return;
    const key = keyForMessageQuote(msgId, msgIdx);
    const part = partFrom === null || partTo === null ? null : { from: partFrom, to: partTo };
    window.helm.presentation.cue(key, buildQuoteSlide(liveMsg, msgIdx, part));
    // The part rides in as two numbers, not as `curPart`: that object is rebuilt every
    // render and would re-cue (and re-broadcast) on each one.
  }, [msgId, msgIdx, liveMsg, active, track, partFrom, partTo]);

  const curKey = keyForMessageQuote(msgId, msgIdx);
  // `sameFlow`, not key equality: within the live tape the cue effect hot-updates the
  // screen (main's `applyCue` follows same-flow keys), so a quote change leaves the verb
  // nothing to do — not one broadcast round-trip later. Key equality here made the button
  // flash green for the gap between the cue send and the liveKey broadcast returning.
  const cuedIsLive = output === 'live' && sameFlow(liveKey, curKey);
  // Decision 7: a quote from another tape lined up behind the one on screen.
  const queued = isQueuedBehind(output, liveKey, curKey);
  // The in-tape queue only means something while its tape holds the screen and it is not
  // the quote already there; derived, so a take or another page taking over ends it.
  const queuedQuoteKey = queuedQuote ? keyForMessageQuote(queuedQuote.msgId, queuedQuote.ord) : null;
  // Is exactly this what the audience sees? A part keeps its paragraph's key, so key
  // equality alone cannot tell a schedule row's excerpt from the whole paragraph on screen:
  // compare the words with the live slide's. (`text` is absent only where a row has no
  // words to compare, and then the key decides.)
  const onScreen = (key: string | null, text: string | undefined): boolean =>
    output === 'live' && liveKey === key && (text === undefined || liveSnap?.text === text);
  const inTapeQueued =
    queuedQuote && output === 'live' && sameFlow(liveKey, queuedQuoteKey) && !onScreen(queuedQuoteKey, queuedQuote.text)
      ? queuedQuote
      : null;
  // The pending pick only means something while its own paragraph holds the screen.
  const pending =
    pendingPick && cuedIsLive && liveKey === curKey && pendingPick.msgId === msgId && pendingPick.ord === msgIdx
      ? pendingPick
      : null;
  const commitPending = (): void => {
    if (!pending) return;
    setPartPick(pending.part ? { msgId, ord: msgIdx, part: pending.part, anchor: pending.anchor } : null);
    setPendingPick(null);
  };

  const stepPara = (dir: 1 | -1): void => {
    if (!liveMsg) return;
    setPartPick(null);
    setPendingPick(null);
    setMsgIdx((i) => Math.max(0, Math.min(liveMsg.paragraphs.length - 1, i + dir)));
  };

  // Double-click a paragraph card (#58). Takes the quote slide — the same slide `goLive`
  // builds — but idempotently, so a double-click on the paragraph already on screen is a
  // no-op rather than the take-down `goLive` would perform. Builds the key/slide from the
  // passed-in message rather than component state so Task 6 can call it with a message
  // fetched for a different tape than the one currently loaded here.
  const takeParagraphLive = (m: Message, ord: number, part: QuotePart | null = null): void => {
    window.helm.presentation.take(keyForMessageQuote(m.id, ord), buildQuoteSlide(m, ord, part));
  };

  // Clicking a search row does NOT clear the query. It used to, and that unmounted the very
  // button being clicked — MessageSearchRail renders either the result rows or the QUOTE
  // SCHEDULE rows, so flipping `hasSearch` on the first click of a double-click sent the
  // second click to a different element and `dblclick` never reached the row at all. Its
  // `onDoubleClick` was dead code in a real browser (#58); jsdom cannot see this, because
  // `fireEvent.doubleClick` synthesizes the event onto a node it is handed.
  //
  // So the results stay put and the row stays mounted indefinitely — the double-click lands
  // no matter how high the operator has set their OS double-click threshold. The rail returns
  // to the QUOTE SCHEDULE view on the explicit gesture that has always driven it: editing the
  // search box (a new query replaces the results, emptying it goes back to the schedule).
  // Nothing else here is deferred or timed.
  // `part` travels with the quote: a schedule row filed as an excerpt cues as that excerpt,
  // and anything else (a search hit, a tape) lands on the whole paragraph.
  const selectQuote = (id: string, ord: number, part: QuotePart | null = null): void => {
    setMsgId(id);
    setMsgIdx(ord);
    setPendingPick(null);
    setPartPick(part ? { msgId: id, ord, part, anchor: part.from } : null);
  };

  // Double-click a search/schedule row (#58). The row may name a tape other than the one
  // loaded in `liveMsg`, and paragraphs only arrive with the message — so resolve it
  // first, then take. Reuses the already-loaded message when the ids match to spare the
  // round trip. `takeParagraphLive` builds the key and slide from the RESOLVED message
  // argument, not from component state, so a late fetch can only ever take ITS OWN tape's
  // slide — but taking it at all can still be wrong, because `take` starts projecting and
  // never stops: the operator may have taken the screen down, or double-clicked something
  // else, while this was in flight. `beginTake` is the guard for that.
  const activateQuote = (id: string, ord: number, part: QuotePart | null = null): void => {
    setQueuedQuote(null);
    selectQuote(id, ord, part);
    // Claim the take BEFORE branching, cached path included: that is what cancels an
    // earlier double-click still waiting on its own fetch (see useTakeGuard).
    const wanted = beginTake();
    if (liveMsg && liveMsg.id === id) {
      takeParagraphLive(liveMsg, ord, part);
      return;
    }
    void window.helm.message
      .get(id)
      .then((m) => {
        if (m && wanted()) takeParagraphLive(m, ord, part);
      })
      .catch(console.error);
  };

  const goLive = (): void => {
    if (pending) {
      // The cue effect hot-updates the screen with the committed part.
      commitPending();
      return;
    }
    if (inTapeQueued) {
      activateQuote(inTapeQueued.msgId, inTapeQueued.ord, inTapeQueued.part);
      return;
    }
    // Same stop SermonMode/SongsMode make (#85): when the cued quote is already on screen
    // the verb has nothing to do. Without this, Enter — the button's keyboard twin, which
    // ignores the disabled state — would reach main's goLive on the live key and take the
    // screen down.
    if (!liveMsg || cuedIsLive) return;
    window.helm.presentation.goLive(keyForMessageQuote(msgId, msgIdx), buildQuoteSlide(liveMsg, msgIdx, curPart));
  };

  const activateParagraph = (ord: number): void => {
    if (!liveMsg) return;
    setPartPick(null);
    setMsgIdx(ord);
    takeParagraphLive(liveMsg, ord);
  };

  // The hero's sentence picker. A plain click shows that one sentence; a Shift-click ranges
  // from the last plain click to this one. Like the paragraph rail it is a cursor model:
  // while this quote is live the screen follows the pick (the hint under the quote says so).
  // Picking every sentence is the whole paragraph again, so `clampPart` hands back null.
  const pickSentence = (i: number, shift: boolean): void => {
    const base = pending ?? (curPart && partPick ? { part: curPart, anchor: partPick.anchor } : null);
    const anchor = shift && base?.part ? base.anchor : i;
    const part = clampPart(partBetween(anchor, i), curSentences.length);
    if (cuedIsLive && liveKey === curKey) {
      // On screen: mark it, do not show it. Picking what is already up clears the mark.
      setPendingPick(samePart(part, curPart) ? null : { msgId, ord: msgIdx, part, anchor });
      return;
    }
    setPartPick(part ? { msgId, ord: msgIdx, part, anchor } : null);
  };
  // Double-click: inside the marked or cued range it takes that range, anywhere else just
  // the sentence clicked.
  const takeSentence = (i: number): void => {
    if (!liveMsg) return;
    const shown = pending ? pending.part : curPart;
    const part = shown && i >= shown.from && i <= shown.to ? shown : clampPart({ from: i, to: i }, curSentences.length);
    setPendingPick(null);
    setPartPick(part ? { msgId, ord: msgIdx, part, anchor: part.from } : null);
    takeParagraphLive(liveMsg, msgIdx, part);
  };
  const wholeParagraph = (): void => {
    if (cuedIsLive && liveKey === curKey) setPendingPick(curPart ? { msgId, ord: msgIdx, part: null, anchor: 0 } : null);
    else setPartPick(null);
  };

  // Playable URL for the tape player, derived (not stored) from `liveMsg.audioPath` so
  // it updates for free once the audio-progress effect above re-`get`s the message.
  const audioSrc = liveMsg?.audioPath ? audioFileUrl(liveMsg.audioPath) : null;

  const ensureAudio = (): void => {
    if (!liveMsg || liveMsg.audioPath) return;
    setDownloading(true);
    window.helm.message.downloadAudio(msgId);
  };

  // TapePlayer dedupes `timeupdate` → ord changes itself, so every call here is a real
  // boundary crossing: track it (for the Follow-along Go Live below) and re-cue the
  // reading slide so a live/hot-updated reading view scrolls along. This is entirely
  // separate from the quote-slide cue effect above — the two slide kinds/keys never
  // collide (`keyForReading` vs `keyForMessageQuote`).
  //
  // The tape deliberately keeps playing while this track is hidden (keep-alive): an
  // operator may keep listening while prepping slides, and a live follow-along must not
  // freeze mid-service because they switched tracks. So this callback still fires from
  // the background — the gate below decides what it may touch. While hidden it may only
  // hot-update a reading view that is ALREADY live (`liveKey === key`, the sameFlow case
  // applyCue hot-updates), which keeps the audience's view scrolling; it must not stomp
  // the cued preview some other surface owns at every paragraph boundary.
  const handleActiveOrd = (ord: number): void => {
    setActiveOrd(ord);
    if (!liveMsg) return;
    const key = keyForReading(msgId);
    if (!(active && track === 'message') && liveKey !== key) return;
    window.helm.presentation.cue(key, buildReadingSlide(liveMsg, ord));
  };

  // "Follow along": puts the scrolling reading view on screen at the tape's current
  // position (separate from — and doesn't disturb — the quote-slide Go Live path above).
  // Uses `take`, never `goLive`: a second click on a reading view that is already live
  // must be a no-op, not a take-down (ux-grammar rule 3).
  const followAlong = (): void => {
    if (!liveMsg) return;
    window.helm.presentation.take(keyForReading(msgId), buildReadingSlide(liveMsg, activeOrd));
  };

  const takeDown = (): void => {
    window.helm.presentation.setOutput('black');
  };

  const scopeToTape = (id: string): void => {
    setScope(id);
    // Re-scoping to the tape already loaded leaves the cursor, and so its part, alone.
    if (id !== msgId) setPartPick(null);
    setMsgId(id);
    // Scoping to the tape on screen must not jump it back to its first paragraph: the
    // cursor lands on the paragraph already showing instead.
    const liveOrd = output === 'live' && liveKey && sameFlow(liveKey, keyForMessageQuote(id, 0))
      ? Number(liveKey.slice(liveKey.lastIndexOf(':') + 1))
      : 0;
    setMsgIdx(liveOrd);
  };
  // A single click on a quote row (search result or quote schedule). Queues instead of
  // moving the cursor when the quote is in the tape on screen; clicking the quote already
  // there, or the queued one again, clears the queue.
  const pickQuote = (id: string, ord: number, title: string, part: QuotePart | null, text: string | undefined): void => {
    const key = keyForMessageQuote(id, ord);
    if (output === 'live' && sameFlow(liveKey, key) && !onScreen(key, text)) {
      setQueuedQuote((cur) =>
        cur && cur.msgId === id && cur.ord === ord && samePart(cur.part, part) ? null : { msgId: id, ord, title, part, text }
      );
      return;
    }
    setQueuedQuote(null);
    selectQuote(id, ord, part);
  };

  // Take-down turns the queued quote into the cursor, so the hero (and the leader, via the
  // cue effect) lands on what was lined up; the same shape as Songs and the Scripture
  // schedule. A take, or another page taking the screen, simply ends it (`inTapeQueued`).
  const [prevOutput, setPrevOutput] = useState(output);
  if (output !== prevOutput) {
    setPrevOutput(output);
    if (prevOutput === 'live' && output !== 'live' && queuedQuote) {
      setQueuedQuote(null);
      selectQuote(queuedQuote.msgId, queuedQuote.ord, queuedQuote.part);
    }
  }
  if (output === 'live' && queuedQuote && !inTapeQueued) setQueuedQuote(null);
  const clearScope = (): void => setScope(null);
  const showPara = (ord: number): void => {
    if (ord !== msgIdx) {
      setPartPick(null);
      setPendingPick(null);
    }
    setMsgIdx(ord);
  };

  // Registers this mode's own key delegate only while active (see the MessageKeyHandler
  // doc comment above) — no deps array so it always captures the latest stepPara/goLive
  // closures, mirroring SermonMode's own keyHandlerRef-registration effect. LAYOUT effect
  // for the same reason that one is: an imperative handle must not lag its commit.
  useLayoutEffect(() => {
    if (!active) return;
    messageKeyRef.current = {
      onArrow: stepPara,
      onGoLive: goLive,
      onEscape: () => {
        if (pending) {
          setPendingPick(null);
          return true;
        }
        if (!inTapeQueued) return false;
        setQueuedQuote(null);
        return true;
      },
      onDelete: () => {
        // Only while the schedule is the list actually on screen. A query swaps the rail
        // over to search results while the selection made before it survives underneath,
        // so without this guard Delete would remove quotes the operator cannot see.
        if (norm(q)) return;
        if (sel.selectedIds.length > 0) removeQuotes(sel.selectedIds);
      },
      // Same visibility guard as onDelete: under a query the schedule is not on screen, so a
      // selection the operator cannot see must not eat their Escape.
      clearSelection: () => (norm(q) ? false : clearSelectionRung(sel)()),
      onAction: (a) => {
        if (a.id === 'focus.search') searchInputRef.current?.focus();
        else if (a.id === 'field.clear') setQ('');
        else if (a.id === 'item.jump' && a.digit) {
          // A digit is a click on row N, so only while the schedule is the list on screen.
          if (norm(q)) return;
          const it = schedule[a.digit - 1];
          if (!it) return;
          // A click on row N, so it queues where a click would (rule 3).
          sel.select(it.id);
          pickQuote(it.msgId, it.ord, `Tape ${it.tapeNo} · ¶${it.label}`, it.part ?? null, it.text);
        }
      }
    };
    return () => {
      messageKeyRef.current = null;
    };
  });

  const plannedSet = new Set<number>();
  for (const it of schedule) {
    if (it.msgId === msgId) plannedSet.add(it.ord);
  }

  // On-deck: preview the next paragraph, tagged QUOTE if it's in the quote schedule for
  // this tape, else KEEP READING; end-of-tape past the last paragraph.
  let ondeckTag = '—';
  let ondeckTagColor = T.faint;
  let ondeckTitle = '';
  let ondeckPreview = '';
  if (liveMsg) {
    const np = liveMsg.paragraphs[msgIdx + 1];
    if (np) {
      ondeckTag = plannedSet.has(np.ord) ? 'QUOTE' : 'KEEP READING';
      ondeckTagColor = T.message;
      ondeckTitle = `${liveMsg.title} — ¶${np.label}`;
      // One line in the strip: a 300-word paragraph has no business in the DOM here.
      ondeckPreview = np.text.length > 220 ? `${np.text.slice(0, 220)}…` : np.text;
    } else {
      ondeckTitle = `End of ${liveMsg.title} quotes`;
      ondeckPreview = 'Pick another quote on the left';
    }
  }

  // The quote schedule's add path (it had none: nothing called quoteSchedule.add). Files the
  // cued paragraph; main dedupes. applyRows, not setSchedule: the reply is the whole list,
  // which during an undo window still holds the rows the operator just deleted.
  const addCuedQuote = (): void => {
    if (!liveMsg || !curPara) return;
    window.helm.quoteSchedule.add(msgId, curPara.ord, curPart).then(applyRows).catch(console.error);
  };
  // A paragraph waiting out its undo window is still in main's table, so main's dedupe would
  // swallow an add and the row would never come back. Treat it as planned: Undo is the way back.
  // Planned means this exact (paragraph, part): the same paragraph can be filed whole and
  // again as an excerpt.
  const isCuedQuote = (it: QuoteScheduleItem): boolean =>
    curPara !== null && it.msgId === msgId && it.ord === curPara.ord && samePart(it.part ?? null, curPart);
  const cuedPlanned = schedule.some(isCuedQuote) || (undo.pending?.some(isCuedQuote) ?? false);
  const heroLabel = liveMsg && curPara ? `Tape ${liveMsg.tapeNo} — ¶${curPara.label}` : '';
  const quoteText = curPara?.text ?? '';
  const quoteSource = liveMsg ? `${liveMsg.title} · ${liveMsg.date}` : '';

  const scopeTitle = scope ? (list.find((m) => m.id === scope)?.title ?? null) : null;

  // Gated on `hasSearch` (rather than relying on `searchRes` being reset) so a stale
  // result from a just-cleared query never renders — see the search effect's comment.
  // Uses `norm` (not a plain trim) so a punctuation-only query falls back to the QUOTE
  // SCHEDULE idle view, matching the design's `hasMsgSearch` (Lectern.pretty.html:1170).
  const hasSearch = !!norm(q);
  // Not gated on `!scope` any more. Scoping is what a tape-row click DOES, so hiding the tape
  // rows the moment it happened unmounted the row mid-double-click just as clearing the query
  // did (#58) — a second, independent way to kill the same gesture, and one no amount of
  // holding the query open can fix. Nothing is lost by keeping them: `messagesRepo.search`
  // ranks tapes over the whole library and applies `scope` only to the quote FTS, so these
  // are the same rows either way, and the section header ("TAPES — SELECT TO SEARCH WITHIN")
  // stays true — clicking another one re-scopes to it, which previously took clearing the
  // scope chip first.
  const tapeRows: MsgTapeRow[] = hasSearch
    ? searchRes.tapes.map((t) => ({
        id: t.id,
        title: t.title,
        meta: `Tape ${t.tapeNo} · ${t.date}`,
        onClick: () => scopeToTape(t.id),
        // A tape has no quote of its own — scope to it exactly as the single click does, and
        // take its first paragraph (spec §3: "a tape takes ord 0").
        onDoubleClick: () => {
          scopeToTape(t.id);
          activateQuote(t.id, 0);
        }
      }))
    : [];
  // Gated on the scope the results were fetched FOR, not merely on `hasSearch`. Clicking a
  // tape row sets `scope` immediately while the re-scoped search is still a round trip away,
  // and neither selectQuote nor scopeToTape clears `q` any more (#58) — so for that window
  // the PREVIOUS unscoped quotes are still in hand. Rendering them under the new scope drops
  // their tape title (below) and MessageSearchRail retitles the section "QUOTES IN THIS TAPE",
  // which states that quotes from other tapes belong to this one. Better to show no quotes
  // for one round trip. The tape rows deliberately stay ungated: they are the same rows
  // either way, and unmounting them mid-gesture is what killed the double-click.
  // Message quotes are scored on the words as written, so the bold marks skip the KJV
  // wording fold the Scripture results use.
  const queryTokens = norm(q).split(' ').filter(Boolean);
  const quoteRows: MsgQuoteRow[] = hasSearch && searchRes.scope === scope
    ? searchRes.quotes.map((r) => ({
        id: `${r.msgId}:${r.ord}`,
        title: scope ? `¶${r.label}` : `${r.title} — ¶${r.label}`,
        preview: r.text,
        // A paragraph can run to hundreds of words and the row shows two lines: start the
        // preview just before the first matched word, so the row shows WHY it matched.
        previewSegs: highlightTokens(snippetAround(r.text, queryTokens, 36, { modern: false }), queryTokens, { modern: false, strict: true }),
        isQueued: inTapeQueued?.msgId === r.msgId && inTapeQueued.ord === r.ord && inTapeQueued.part === null,
        // Already what Go live would put up: Enter on it again takes it.
        isCued: r.msgId === msgId && r.ord === msgIdx && curPart === null && !inTapeQueued,
        onClick: () => pickQuote(r.msgId, r.ord, `Tape ${r.tapeNo} · ¶${r.label}`, null, r.text),
        onDoubleClick: () => activateQuote(r.msgId, r.ord)
      }))
    : [];
  const scheduleRows: MsgScheduleRow[] = schedule.map((it) => {
    const itPart = it.part ?? null;
    const isCurrent = it.msgId === msgId && it.ord === msgIdx && samePart(itPart, curPart);
    return {
      id: it.id,
      // A part is told apart by its own first words; the tape's name moves to the meta line.
      title: itPart && it.text ? it.text : it.title,
      meta: itPart && it.text ? `¶${it.label} (part) · ${it.title}` : `¶${it.label}${itPart ? ' (part)' : ''} · Tape ${it.tapeNo}`,
      isCurrent,
      isSelected: sel.isSelected(it.id),
      isLive: onScreen(keyForMessageQuote(it.msgId, it.ord), it.text),
      isQueued: inTapeQueued
        ? inTapeQueued.msgId === it.msgId && inTapeQueued.ord === it.ord && samePart(inTapeQueued.part, itPart)
        : isCurrent && queued,
      onClick: (e) => {
        // Shift-click extends the delete-selection and deliberately leaves the cue alone —
        // the same split the scripture and media rails make.
        if (e.shiftKey) sel.selectTo(it.id);
        else {
          sel.select(it.id);
          pickQuote(it.msgId, it.ord, `Tape ${it.tapeNo} · ¶${it.label}`, itPart, it.text);
        }
      },
      // Shift-double-click is two range-selection clicks landing fast, not a take.
      onDoubleClick: (e) => {
        if (!e.shiftKey) activateQuote(it.msgId, it.ord, itPart);
      },
      onContextMenu: (e) => contextMenu.open(e, deleteMenuItems(sel, it.id, 'quotes', removeQuotes))
    };
  });

  // minWidth 0: without it a long unbreakable line anywhere in the centre pane widens the
  // whole page and pushes the transport and the paragraph rail off the window.
  const rootStyle: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', gap: '1px', background: T.hairline };
  const railStyle: CSSProperties = { width: `${leftPanel.width}px`, flexShrink: 0, background: T.panel, display: 'flex', flexDirection: 'column', minHeight: 0 };
  // No design source for this action — the reading view is new in slice 4 — so it's
  // styled to sit quietly under the ported tape-player card rather than ported from
  // Lectern.pretty.html. `key={msgId}` below remounts TapePlayer (fresh `playing`/`pos`/
  // dedupe state, a fresh `<audio>` element) whenever the tape changes, instead of
  // relying on prop-diffing to reset it.
  const followAlongStyle: CSSProperties = {
    margin: '0 12px 12px',
    height: '30px',
    borderRadius: '9px',
    background: T.message + '18',
    color: T.message,
    fontSize: '11.5px',
    fontWeight: 600,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: 'inset 0 0 0 1px ' + T.message + '40',
    flexShrink: 0
  };
  const tapePlayer = liveMsg ? (
    <>
      <TapePlayer key={msgId} theme={T} msg={liveMsg} audioSrc={audioSrc} timing={timing} downloading={downloading} onActiveOrd={handleActiveOrd} onEnsureAudio={ensureAudio} />
      <button style={followAlongStyle} onClick={followAlong}>
        Follow along ›
      </button>
    </>
  ) : null;

  return (
    <div style={rootStyle}>
      <div style={railStyle}>
        <div style={{ padding: '12px 12px 10px', flexShrink: 0 }}>
          <TrackTabs theme={T} track={track} setTrack={setTrack} />
        </div>
        <MessageSearchRail
          theme={T}
          inputRef={searchInputRef}
          q={q}
          onQChange={setQ}
          stale={hasSearch && (searchRes.q !== q || searchRes.scope !== scope)}
          resultsFor={`${searchRes.scope ?? ''}\n${searchRes.q}`}
          scopeLabel={scopeTitle}
          onClearScope={clearScope}
          tapeRows={tapeRows}
          quoteRows={quoteRows}
          scheduleRows={scheduleRows}
          tapePlayer={tapePlayer}
          hasTapes={list.length > 0}
          onImportMessages={onOpenSettings}
          onClearAll={() => removeQuotes(schedule.map((it) => it.id))}
          add={liveMsg && curPara ? { label: `+ Add ¶${curPara.label}${curPart ? ' (part)' : ''}`, onAdd: addCuedQuote, planned: cuedPlanned } : null}
          undo={
            undo.pending
              ? {
                  label:
                    undo.pending.length === 1
                      ? `¶${undo.pending[0].label}`
                      : `${undo.pending.length} quotes`,
                  onUndo: undo.undo
                }
              : undefined
          }
        />
      </div>
      <PanelDivider active={leftPanel.dragging} onMouseDown={leftPanel.startDrag} />
      <SermonCenter
        theme={T}
        variant="quote"
        accent={T.message}
        output={output}
        liveKey={liveKey}
        cuedIsLive={cuedIsLive}
        heroLabel={heroLabel}
        quoteText={quoteText}
        quoteSource={quoteSource}
        quoteSentences={curSentences}
        quotePart={curPart}
        quotePending={pending ? (pending.part ?? 'whole') : undefined}
        quoteHitTokens={hasSearch ? queryTokens : undefined}
        onPickSentence={pickSentence}
        onTakeSentence={takeSentence}
        onWholeParagraph={wholeParagraph}
        ondeckTag={ondeckTag}
        ondeckTagColor={ondeckTagColor}
        ondeckTitle={ondeckTitle}
        ondeckPreview={ondeckPreview}
        unit="paragraph"
        onPrev={() => stepPara(-1)}
        onNext={() => stepPara(1)}
        onGoLive={goLive}
        // No tape loaded means an empty hero; a green, armed-looking Go live over it is a
        // lie a brand-new operator has no way to read (#88).
        canGoLive={liveMsg !== null}
        queuedTitle={pending ? heroLabel : inTapeQueued ? inTapeQueued.title : queued && heroLabel ? heroLabel : undefined}
        onTakeDown={takeDown}
      />
      <PanelDivider active={rightPanel.dragging} onMouseDown={rightPanel.startDrag} />
      <ParagraphRail
        theme={T}
        dark={dark}
        width={rightPanel.width}
        title={liveMsg?.title ?? ''}
        plannedCount={plannedSet.size}
        paragraphs={liveMsg?.paragraphs ?? []}
        cuedOrd={msgIdx}
        isLive={(ord) => output === 'live' && liveKey === keyForMessageQuote(msgId, ord)}
        plannedSet={plannedSet}
        onSelect={showPara}
        onActivate={activateParagraph}
      />
      {contextMenu.menu}
    </div>
  );
}
