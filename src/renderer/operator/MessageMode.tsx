import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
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
import { buildQuoteSlide, keyForMessageQuote, parseMessageQuoteKey } from '../../shared/message/slides';
import { isQueuedBehind, sameFlow } from '../../shared/presentation/core';
import { norm } from '../../shared/search/fuzzy';
import { messageHit, type QuoteTarget } from './messageHit';
import { clampPart, partBetween, partText, samePart, splitSentences, type QuotePart } from '../../shared/message/sentences';
import { paragraphScreens, quoteScreens, screenIndexOf } from '../../shared/message/screens';
import type { Message, MessageMeta, QuoteRow, QuoteScheduleItem, Slide, TapeRow } from '../../shared/types';
import { MessageSearchRail, type MsgQuoteRow, type MsgScheduleRow, type MsgTapeRow } from './MessageSearchRail';
import { ParagraphRail, type ParagraphRailProps } from './ParagraphRail';
import { PanelDivider } from './PanelDivider';
import { type SermonTrack } from './SchedulePanel';
import { SermonCenter } from './SermonCenter';
import { TrackTabs } from './TrackTabs';
import { useContextMenu } from './useContextMenu';
import { filterPending, useDeferredRemove } from './useDeferredRemove';
import { deleteMenuItems, useListSelection } from './useListSelection';
import { clearSelectionRung } from './escapeLadder';
import type { PanelWidthControl } from './usePanelWidth';

interface QuoteChoice {
  scheduleId?: string;
  msgId: string;
  ord: number;
  endOrd?: number;
  part: QuotePart | null;
  target?: QuoteTarget;
}

interface NamedQuote extends QuoteChoice {
  title: string;
  text?: string;
}

function scheduledQuote(it: QuoteScheduleItem): NamedQuote {
  return {
    scheduleId: it.id, msgId: it.msgId, ord: it.ord, endOrd: it.endOrd, part: it.part ?? null,
    title: `Tape ${it.tapeNo} · ¶${it.label}`, text: it.part ? it.text : undefined
  };
}

function containsParagraph(quote: Pick<QuoteChoice, 'msgId' | 'ord' | 'endOrd'>, msgId: string, ord: number): boolean {
  return quote.msgId === msgId && ord >= quote.ord && ord <= (quote.endOrd ?? quote.ord);
}

/** The quote slide for paragraph `ord` as it goes up from a take: `part` as given (marked
 * "n of N" when it is exactly one of the paragraph's screens), else the whole paragraph with
 * `whole`, else its screen number `screen` (from 0; the first by default). */
function quoteSlideFor(m: Message, ord: number, part: QuotePart | null, whole = false, screen = 0): Slide {
  if (whole && !part) return buildQuoteSlide(m, ord, null);
  const para = m.paragraphs[Math.max(0, Math.min(ord, m.paragraphs.length - 1))];
  const screens = para ? paragraphScreens(para.text) : [];
  if (screens.length <= 1) return buildQuoteSlide(m, ord, part);
  const at = Math.min(screen, screens.length - 1);
  const idx = part ? screenIndexOf(screens, part) : at;
  return buildQuoteSlide(m, ord, part ?? screens[at], idx >= 0 ? { n: idx + 1, of: screens.length } : null);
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
  modalOpen?: boolean;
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
  /** Bumped by SermonMode when something outside this track changed the quote schedule
   * (a notes import filed quotes, or its Undo took them back): the list is read again. */
  scheduleRevision?: number;
}

// Leave room for the worker reply and render before the next keystroke.
// In the 90 ms/key typing trial, 70 ms often left an obsolete reply.
export const MESSAGE_SEARCH_DEBOUNCE_MS = 45;

/** Message track: a single left rail (track tabs + search/scope the tape corpus, owned
 * here rather than split across SchedulePanel and a sibling MessageSearchRail column —
 * see TrackTabs/MessageSearchRail doc comments), the cued quote as the center hero, and
 * the current tape's paragraphs (planned quotes highlighted) on the right. Ported
 * character-exact from Lectern.pretty.html's `trackIsMessage` branch. */
export function MessageMode({ themeMode, messageKeyRef, modalOpen = false, active, track, setTrack, leftPanel, rightPanel, onOpenSettings, scheduleRevision = 0 }: MessageModeProps): JSX.Element {
  const T = useContext(ThemeCtx);
  const dark = themeMode === 'dark';
  const { output, liveKey, liveSnap } = usePresentationState();
  // Staleness guard for the double-click take that resolves a tape first (#58).
  const claimTake = useTakeGuard(output);
  const [loadingQuote, setLoadingQuote] = useState<{ load: Promise<Message | null>; scheduleId?: string } | null>(null);
  const beginTake = (): (() => boolean) => {
    setLoadingQuote(null);
    return claimTake();
  };

  const [list, setList] = useState<MessageMeta[]>([]);
  const [msgId, setMsgId] = useState('');
  const [msg, setMsg] = useState<Message | null>(null);
  const [msgIdx, setMsgIdx] = useState(0);
  // Identity, not string equality: editing A → B → A must still wait for the
  // new reply, even when B never made it through the debounce.
  const [request, setRequest] = useState<{ q: string; scope: string | null }>({ q: '', scope: null });
  const { q, scope } = request;
  // Keep a pointer-selected tape in place for the native second click (#58), even
  // though the input is already empty. The schedule's shortcuts wait for its return.
  const [heldTape, setHeldTape] = useState<string | null>(null);
  const hasSearch = !!norm(q);
  const showingResults = hasSearch || heldTape !== null;
  const blocked = !active || track !== 'message' || modalOpen;
  useLayoutEffect(() => {
    if (blocked) claimTake();
  }, [blocked, claimTake]);
  if (blocked && heldTape !== null) setHeldTape(null);
  const setQ = (value: string): void => {
    beginTake();
    setHeldTape(null);
    setRequest({ q: value, scope });
  };
  const [scopeRow, setScopeRow] = useState<TapeRow | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [schedule, setSchedule] = useState<QuoteScheduleItem[]>([]);
  // A quote picked from the tape that is on screen (2026-10-12 default for the question the
  // signals plan left open). Main's `applyCue` follows a same-flow cue onto the screen, so
  // moving the cursor there would jump the projector, the jump decision 3 removed from
  // Scripture. It is lined up instead; Go live, Enter or a double click takes it.
  const [queuedQuote, setQueuedQuote] = useState<NamedQuote | null>(null);
  // Schedule identity is independent of the selection used for Delete. A removed
  // cue stays disarmed through Undo until the operator picks something again.
  const [cueSource, setCueSource] = useState<{ id: string } | 'disarmed' | null>(null);
  // A queued hit can be far from the live cursor. Keep its anchor after the
  // first Shift-click replaces the queue with an editable paragraph selection.
  const [rangePick, setRangePick] = useState<{ anchor: number; end: number } | null>(null);
  const [railScroll, setRailScroll] = useState<ParagraphRailProps['scrollRequest']>(null);
  // "Show only this part": the sentences of the cued paragraph the operator picked in the
  // hero. Stored with the paragraph it belongs to, so a stale part can never apply to
  // another paragraph (`curPart` below only reads it while it still names the cursor).
  // `anchor` is the last plain click, the fixed end a Shift-click ranges from (rule 6).
  const [partPick, setPartPick] = useState<{ msgId: string; ord: number; part: QuotePart; anchor: number } | null>(null);
  // A pick made while this quote is ON SCREEN. It is only marked in the hero until Go live,
  // Enter or a double-click commits it, so the congregation never watches a range being
  // built one click at a time. `part: null` is a pending "Whole paragraph".
  const [pendingPick, setPendingPick] = useState<{ msgId: string; ord: number; part: QuotePart | null; anchor: number } | null>(null);
  // Screens of a long paragraph (screens.ts): with no part picked, a paragraph over
  // QUOTE_SCREEN_WORDS goes up a screen at a time and Next steps through them, as verses
  // do. `screenAt` is which screen the cursor is on (absent = the first); `wholeAt` is the
  // operator's "Whole paragraph", which shows it all at once. Both name their paragraph, as
  // `partPick` does, so neither can leak into another one.
  const [screenAt, setScreenAt] = useState<{ msgId: string; ord: number; idx: number; sentence?: number } | null>(null);
  const [wholeAt, setWholeAt] = useState<{ msgId: string; ord: number } | null>(null);
  // Carries the `scope` the results were FETCHED for, not just the rows: the quote rows are
  // titled and headed differently depending on the scope, so rendering one round trip's
  // quotes under another round trip's scope mislabels them (see quoteRows below).
  const [searchRes, setSearchRes] = useState<{ request: typeof request; tapes: TapeRow[]; quotes: QuoteRow[]; failed?: boolean }>({
    request,
    tapes: [],
    quotes: []
  });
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
    // Undo restores the row, never a pending double-click on it.
    if (loadingQuote?.scheduleId && ids.includes(loadingQuote.scheduleId)) beginTake();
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

  // A notes import files quotes from the Scripture track's rail, and its Undo takes them
  // back: either way this track's schedule is read again.
  useEffect(() => {
    if (scheduleRevision === 0) return;
    let live = true;
    void window.helm.quoteSchedule
      .list()
      .then((s) => {
        if (live) applyRows(s);
      })
      .catch(console.error);
    return () => {
      live = false;
    };
    // `applyRows` is a plain function of this render; only the bump should re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleRevision]);

  // Full message (paragraphs) refetch on tape change. Skips the fetch (without touching
  // state) while msgId is still empty pre-load — `liveMsg` below already reads as null
  // in that case since no fetched `msg.id` will ever equal ''.
  useEffect(() => {
    if (!msgId || msg?.id === msgId) return;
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
  }, [msgId, msg?.id]);

  // Clearing the box cancels the previous search. Do not look up the tape's
  // title as a quote when scoping to it.
  useDebouncedSearch(q.trim() ? q : null, scope, (query, stillWanted) => {
    void window.helm.message
      .search(query, scope)
      .then((r) => {
        if (stillWanted()) setSearchRes({ request, ...r });
      })
      .catch((err: unknown) => {
        if (!stillWanted()) return;
        console.error(err);
        setSearchRes({ request, tapes: [], quotes: [], failed: true });
      });
  }, MESSAGE_SEARCH_DEBOUNCE_MS);

  // `msg` is fetched async and keyed by `msgId`; right after switching tapes there's a
  // render or two where `msg` still holds the *previous* tape's paragraphs before the
  // new fetch resolves. Only trust it once it actually matches the tape we're looking
  // at (mirrors SermonMode's `liveChapter` guard).
  const liveMsg = msg && msg.id === msgId ? msg : null;

  // The cued paragraph, its sentences, and the part of it that is picked (null = whole).
  const curPara = liveMsg ? liveMsg.paragraphs[Math.max(0, Math.min(msgIdx, liveMsg.paragraphs.length - 1))] : null;
  const range = rangePick && liveMsg?.paragraphs[rangePick.anchor] && liveMsg.paragraphs[rangePick.end]
    ? { from: Math.min(rangePick.anchor, rangePick.end), to: Math.max(rangePick.anchor, rangePick.end) }
    : null;
  const rangeEndOrd = range && range.from !== range.to ? range.to : undefined;
  const rangeLabel = range && liveMsg
    ? liveMsg.paragraphs[range.from].label + (rangeEndOrd === undefined ? '' : `–${liveMsg.paragraphs[rangeEndOrd].label}`)
    : null;
  const curSentences = curPara ? splitSentences(curPara.text) : [];
  // `curPart` is a part the operator picked by hand (what the add chip files and the
  // schedule matches on); `shownPart` is what goes on screen: that part, else the current
  // screen of a long paragraph, else (null) the whole paragraph.
  const curPart =
    partPick && partPick.msgId === msgId && partPick.ord === msgIdx ? clampPart(partPick.part, curSentences.length) : null;
  const curScreens = quoteScreens(curSentences);
  const wholeChosen = wholeAt !== null && wholeAt.msgId === msgId && wholeAt.ord === msgIdx;
  const screenIdx =
    screenAt && screenAt.msgId === msgId && screenAt.ord === msgIdx ? Math.min(screenAt.idx, curScreens.length - 1) : 0;
  const onScreens = !curPart && !wholeChosen && curScreens.length > 1;
  const shownPart = curPart ?? (onScreens ? curScreens[screenIdx] : null);
  const screenOf = onScreens ? { n: screenIdx + 1, of: curScreens.length } : null;
  const partFrom = shownPart ? shownPart.from : null;
  const partTo = shownPart ? shownPart.to : null;
  const screenN = screenOf ? screenOf.n : 0;
  const screenCount = curScreens.length;

  const sourceRow = cueSource && cueSource !== 'disarmed' ? schedule.find((it) => it.id === cueSource.id) : null;
  const cueDisarmed = cueSource === 'disarmed' || sourceRow === undefined;
  if (sourceRow === undefined) setCueSource('disarmed');

  // Cue on every tape/paragraph change (mirrors SermonMode's scripture cue effect).
  // `active && track === 'message'` gates this to the track actually being the surface
  // the operator is driving — this component stays mounted while hidden (SermonMode's
  // track keep-alive), so without the gate the initial tape load would cue a quote from
  // a background track. Both are deps, so re-revealing the track re-cues the quote it
  // was left on (see SlidesTrack's cue effect for the same pattern).
  useEffect(() => {
    if (!active || track !== 'message' || cueDisarmed) return;
    if (!liveMsg) return;
    const key = keyForMessageQuote(msgId, msgIdx);
    const part = partFrom === null || partTo === null ? null : { from: partFrom, to: partTo };
    window.helm.presentation.cue(key, buildQuoteSlide(liveMsg, msgIdx, part, screenN ? { n: screenN, of: screenCount } : null));
    // The part rides in as two numbers, not as `shownPart`: that object is rebuilt every
    // render and would re-cue (and re-broadcast) on each one.
  }, [msgId, msgIdx, liveMsg, active, track, partFrom, partTo, screenN, screenCount, cueDisarmed]);

  const curKey = keyForMessageQuote(msgId, msgIdx);
  // `sameFlow`, not key equality: within the live tape the cue effect hot-updates the
  // screen (main's `applyCue` follows same-flow keys), so a quote change leaves the verb
  // nothing to do — not one broadcast round-trip later. Key equality here made the button
  // flash green for the gap between the cue send and the liveKey broadcast returning.
  const cuedIsLive = output === 'live' && sameFlow(liveKey, curKey);
  // Decision 7: a quote from another tape lined up behind the one on screen.
  const queued = !cueDisarmed && isQueuedBehind(output, liveKey, curKey);
  // Whole paragraphs and ranges cover every screen. Excerpts and search hits
  // share the paragraph key, so they must also match the words on screen.
  const liveParagraph = output === 'live' ? parseMessageQuoteKey(liveKey) : null;
  const quoteOnScreen = (quote: NamedQuote): boolean =>
    !!liveParagraph && containsParagraph(quote, liveParagraph.msgId, liveParagraph.ord) &&
    (quote.text === undefined || liveSnap?.text === quote.text);
  const queueExists = !queuedQuote?.scheduleId || schedule.some((it) => it.id === queuedQuote.scheduleId);
  const inTapeQueued =
    queueExists && queuedQuote && queuedQuote.msgId === liveParagraph?.msgId && !quoteOnScreen(queuedQuote)
      ? queuedQuote
      : null;
  const visibleQueue = inTapeQueued?.msgId === msgId ? inTapeQueued : null;
  const rangeAnchor = rangePick?.anchor ?? visibleQueue?.ord ?? msgIdx;
  // The pending pick only means something while its own paragraph holds the screen.
  const pending =
    pendingPick && cuedIsLive && liveKey === curKey && pendingPick.msgId === msgId && pendingPick.ord === msgIdx
      ? pendingPick
      : null;
  // Where a pick of the cued paragraph's sentences lands. Every sentence (null) is the whole
  // paragraph; exactly one of its screens is that screen, so Next carries on from it;
  // anything else is a part.
  const applyPick = (part: QuotePart | null, anchor: number): void => {
    setCueSource(null);
    setPendingPick(null);
    const idx = curScreens.length > 1 ? screenIndexOf(curScreens, part) : -1;
    setPartPick(part && idx < 0 ? { msgId, ord: msgIdx, part, anchor } : null);
    setWholeAt(part ? null : { msgId, ord: msgIdx });
    setScreenAt(idx >= 0 ? { msgId, ord: msgIdx, idx } : null);
  };
  const commitPending = (): void => {
    if (!pending) return;
    applyPick(pending.part, pending.anchor);
  };

  // Next / Previous walk the screens of a long paragraph before moving on, as Scripture
  // walks verses: the last screen's Next is the next paragraph's first screen, and the
  // first screen's Previous is the previous paragraph's LAST screen. From a hand-picked
  // part, Next goes to the first screen after it. Whole paragraph steps by paragraph.
  const stepPara = (dir: 1 | -1): void => {
    beginTake();
    if (!liveMsg) return;
    setRangePick(null);
    setPendingPick(null);
    if (!wholeChosen && curScreens.length > 1) {
      const next = curPart
        ? dir === 1
          ? curScreens.findIndex((sc) => sc.from > curPart.to)
          : curScreens.map((sc) => sc.to < curPart.from).lastIndexOf(true)
        : screenIdx + dir < curScreens.length
          ? screenIdx + dir
          : -1;
      if (next >= 0) {
        if (cueDisarmed || curPart) setCueSource(null);
        setPartPick(null);
        setScreenAt({ msgId, ord: msgIdx, idx: next });
        return;
      }
    }
    const ord = Math.max(0, Math.min(liveMsg.paragraphs.length - 1, msgIdx + dir));
    if (ord === msgIdx) return;
    if (!sourceRow || !containsParagraph(sourceRow, msgId, ord)) setCueSource(null);
    setPartPick(null);
    setWholeAt(null);
    setScreenAt(dir === 1 ? null : { msgId, ord, idx: paragraphScreens(liveMsg.paragraphs[ord].text).length - 1 });
    setMsgIdx(ord);
    setRailScroll({ ord, align: 'nearest' });
  };

  // Double-click a paragraph card (#58). Takes the quote slide — the same slide `goLive`
  // builds — but idempotently, so a double-click on the paragraph already on screen is a
  // no-op rather than the take-down `goLive` would perform. Builds the key/slide from the
  // passed-in message rather than component state so Task 6 can call it with a message
  // fetched for a different tape than the one currently loaded here.
  // No part means the paragraph as it first goes up: its first screen when it is long, or
  // all of it with `whole` (the operator's Whole paragraph).
  const takeParagraphLive = (m: Message, ord: number, part: QuotePart | null = null, whole = false, screen = 0): void => {
    window.helm.presentation.take(keyForMessageQuote(m.id, ord), quoteSlideFor(m, ord, part, whole, screen));
  };

  // Picking a quote leaves the results in place for double-click and Enter (#58).
  // `part` travels with the quote: a schedule row filed as an excerpt cues as that excerpt,
  // and anything else (a search hit, a tape) lands on the whole paragraph.
  // Re-selecting one paragraph keeps its screen. Ranges start on their first
  // screen, and search hits point to the screen that contains the match.
  const selectQuote = ({ msgId: id, ord, part, target, endOrd, scheduleId }: QuoteChoice): void => {
    setCueSource(scheduleId ? { id: scheduleId } : null);
    const same = id === msgId && ord === msgIdx;
    setRangePick(null);
    setRailScroll({ ord, align: 'start' });
    setMsgId(id);
    setMsgIdx(ord);
    setPendingPick(null);
    setPartPick(part ? { msgId: id, ord, part, anchor: part.from } : null);
    if (!same || part || target || endOrd !== undefined) {
      setScreenAt(target ? { msgId: id, ord, idx: target.screen, sentence: target.sentence } : null);
      setWholeAt(null);
    }
  };

  // Keep the previous cue visible but disarm Go live until the chosen
  // paragraph arrives. An older reply must never rearm a newer request.
  const resolveQuote = ({ msgId: id, scheduleId }: QuoteChoice, commit: (m: Message | null) => void): void => {
    if (liveMsg?.id === id) {
      commit(liveMsg);
      return;
    }
    const load = window.helm.message.get(id);
    setLoadingQuote({ load, scheduleId });
    void load.then(commit).catch(console.error).finally(() => {
      setLoadingQuote(current => current?.load === load ? null : current);
    });
  };

  // A notes refresh can also remove a row mid-fetch.
  useLayoutEffect(() => {
    if (loadingQuote?.scheduleId && !schedule.some((it) => it.id === loadingQuote.scheduleId)) claimTake();
  }, [claimTake, loadingQuote, schedule]);

  const activateQuote = (choice: QuoteChoice): void => {
    const { msgId: id, ord, part, target, endOrd } = choice;
    if (blocked) return;
    // A cue in the live tape can itself change the output. Wait for the
    // same guarded fetch before moving either the cursor or the screen.
    const wanted = beginTake();
    const commit = (m: Message | null): void => {
      if (!wanted() || m?.id !== id || !m.paragraphs[ord]) return;
      const same = !target && !part && !curPart && endOrd === undefined && id === msgId && ord === msgIdx;
      const slide = same ? quoteSlideFor(m, ord, shownPart, wholeChosen) : quoteSlideFor(m, ord, part, false, target?.screen);
      if (target && slide.text !== target.text) return;
      setQueuedQuote(null);
      setMsg(m);
      selectQuote(choice);
      window.helm.presentation.take(keyForMessageQuote(id, ord), slide);
    };
    resolveQuote(choice, commit);
  };

  const goLive = (): void => {
    if (blocked || loadingQuote) return;
    beginTake();
    if (range) {
      activateQuote({ msgId, ord: range.from, endOrd: range.to, part: null });
      return;
    }
    if (pending) {
      // The cue effect hot-updates the screen with the committed part.
      commitPending();
      return;
    }
    if (inTapeQueued) {
      activateQuote(inTapeQueued);
      return;
    }
    // Same stop SermonMode/SongsMode make (#85): when the cued quote is already on screen
    // the verb has nothing to do. Without this, Enter — the button's keyboard twin, which
    // ignores the disabled state — would reach main's goLive on the live key and take the
    // screen down.
    if (!liveMsg || cuedIsLive || cueDisarmed) return;
    window.helm.presentation.goLive(keyForMessageQuote(msgId, msgIdx), buildQuoteSlide(liveMsg, msgIdx, shownPart, screenOf));
  };

  const activateParagraph = (ord: number, shift: boolean): void => {
    if (shift && (ord !== rangeAnchor || rangeAnchor !== msgIdx)) {
      activateQuote({ msgId, ord: Math.min(rangeAnchor, ord), endOrd: Math.max(rangeAnchor, ord), part: null });
      return;
    }
    setCueSource(null);
    setRangePick(null);
    beginTake();
    if (!liveMsg) return;
    if (ord === msgIdx) {
      takeParagraphLive(liveMsg, ord, shownPart, wholeChosen);
      return;
    }
    setPartPick(null);
    setPendingPick(null);
    setScreenAt(null);
    setWholeAt(null);
    setMsgIdx(ord);
    takeParagraphLive(liveMsg, ord);
  };

  // The hero's sentence picker. A plain click shows that one sentence; a Shift-click ranges
  // from the last plain click to this one. Like the paragraph rail it is a cursor model:
  // while this quote is live the screen follows the pick (the hint under the quote says so).
  // Picking every sentence is the whole paragraph again, so `clampPart` hands back null.
  const pickSentence = (i: number, shift: boolean): void => {
    beginTake();
    setRangePick(null);
    const base =
      pending ??
      (curPart && partPick ? { part: curPart, anchor: partPick.anchor } : shownPart ? { part: shownPart, anchor: shownPart.from } : null);
    const anchor = shift && base?.part ? base.anchor : i;
    const part = clampPart(partBetween(anchor, i), curSentences.length);
    if (cuedIsLive && liveKey === curKey) {
      // On screen: mark it, do not show it. Picking what is already up clears the mark.
      setPendingPick(samePart(part, shownPart) ? null : { msgId, ord: msgIdx, part, anchor });
      return;
    }
    applyPick(part, anchor);
  };
  // Double-click: inside the marked or cued range it takes that range, anywhere else just
  // the sentence clicked.
  const takeSentence = (i: number): void => {
    beginTake();
    setRangePick(null);
    if (!liveMsg) return;
    const shown = pending ? pending.part : shownPart;
    const part = shown && i >= shown.from && i <= shown.to ? shown : clampPart({ from: i, to: i }, curSentences.length);
    applyPick(part, part ? part.from : 0);
    takeParagraphLive(liveMsg, msgIdx, part, part === null);
  };
  const wholeParagraph = (): void => {
    beginTake();
    setRangePick(null);
    if (cuedIsLive && liveKey === curKey) setPendingPick(shownPart ? { msgId, ord: msgIdx, part: null, anchor: 0 } : null);
    else applyPick(null, 0);
  };

  const takeDown = (): void => {
    beginTake();
    window.helm.presentation.setOutput('black');
  };

  const scopeToTape = (id: string, action: 'pointer' | 'scope' | 'take'): void => {
    beginTake();
    setScopeRow(searchRes.tapes.find(t => t.id === id) ?? null);
    setHeldTape(action === 'pointer' ? id : null);
    setRequest({ q: '', scope: id });
    // Release the typing guard for presentation arrows on double-click or
    // Shift+Enter. Do this before any async tape load can outlive the gesture.
    if (action === 'take') searchInputRef.current?.blur();
    else searchInputRef.current?.focus();
    // Scoping back to the tape on screen while another tape is cued must
    // never hot-update its live excerpt to the first screen of that paragraph.
    if (output === 'live' && sameFlow(liveKey, keyForMessageQuote(id, 0))) return;
    setQueuedQuote(null);
    setPendingPick(null);
    if (id !== msgId || msgIdx !== 0) {
      setPartPick(null);
      setScreenAt(null);
      setWholeAt(null);
    }
    setRangePick(null);
    setCueSource(null);
    setRailScroll({ ord: 0, align: 'start' });
    setMsgId(id);
    setMsgIdx(0);
  };
  // A single click on a quote row (search result or quote schedule). Queues instead of
  // moving the cursor when the quote is in the tape on screen; clicking the quote already
  // there, or the queued one again, clears the queue.
  const pickQuote = (choice: NamedQuote): void => {
    if (blocked) return;
    const { msgId: id, ord, part, text, target, endOrd } = choice;
    setRangePick(null);
    const wanted = beginTake();
    setPendingPick(null);
    const key = keyForMessageQuote(id, ord);
    if (output === 'live' && sameFlow(liveKey, key)) {
      // Even two screens of the same paragraph have the same key. Compare
      // their words before allowing a click to alter the live cursor.
      if (id === msgId) setRailScroll({ ord, align: 'start' });
      // The preview may still show another tape. Supersede it now so clearing
      // this queue (including Delete + Undo) cannot send that tape live.
      else setCueSource('disarmed');
      setQueuedQuote((cur) =>
        quoteOnScreen(choice) || (cur && cur.scheduleId === choice.scheduleId &&
          cur.msgId === id && cur.ord === ord && cur.endOrd === endOrd &&
          samePart(cur.part, part) && cur.text === text) ? null : choice
      );
      return;
    }
    setQueuedQuote(null);
    if (!target) {
      selectQuote(choice);
      return;
    }
    const cue = (m: Message | null): void => {
      if (!wanted() || m?.id !== id || !m.paragraphs[ord]) return;
      if (quoteSlideFor(m, ord, part, false, target.screen).text !== target.text) return;
      setMsg(m);
      selectQuote(choice);
    };
    resolveQuote(choice, cue);
  };

  // Take-down turns the queued quote into the cursor, so the hero (and the leader, via the
  // cue effect) lands on what was lined up; the same shape as Songs and the Scripture
  // schedule. A take, or another page taking the screen, simply ends it (`inTapeQueued`).
  const [prevOutput, setPrevOutput] = useState(output);
  if (output !== prevOutput) {
    setPrevOutput(output);
    if (prevOutput === 'live' && output !== 'live' && queuedQuote) {
      setQueuedQuote(null);
      if (queueExists) selectQuote(queuedQuote);
    }
  }
  if (output === 'live' && queuedQuote && !inTapeQueued) setQueuedQuote(null);
  const clearScope = (): void => {
    beginTake();
    setHeldTape(null);
    setRequest({ q, scope: null });
    searchInputRef.current?.focus();
  };
  const showPara = (ord: number, shift: boolean): void => {
    beginTake();
    setQueuedQuote(null);
    if (shift) {
      setPendingPick(null);
      setRangePick(ord === rangeAnchor && rangeAnchor === msgIdx ? null : { anchor: rangeAnchor, end: ord });
      return;
    }
    setRangePick(null);
    setCueSource(null);
    if (ord !== msgIdx) {
      setPartPick(null);
      setPendingPick(null);
      setScreenAt(null);
      setWholeAt(null);
    }
    setMsgIdx(ord);
  };

  // Registers this mode's own key delegate only while active (see the MessageKeyHandler
  // doc comment above) — no deps array so it always captures the latest stepPara/goLive
  // closures, mirroring SermonMode's own keyHandlerRef-registration effect. LAYOUT effect
  // for the same reason that one is: an imperative handle must not lag its commit.
  useLayoutEffect(() => {
    if (blocked) return;
    messageKeyRef.current = {
      onArrow: stepPara,
      onGoLive: () => {
        if (norm(q) && (searchRes.request !== request || searchRes.failed)) return;
        goLive();
      },
      onEscape: () => {
        if (loadingQuote) {
          beginTake();
          return true;
        }
        if (range) {
          setRangePick(null);
          return true;
        }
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
        if (showingResults) return;
        if (sel.selectedIds.length > 0) removeQuotes(sel.selectedIds);
      },
      // Same visibility guard as onDelete: under a query the schedule is not on screen, so a
      // selection the operator cannot see must not eat their Escape.
      clearSelection: () => (showingResults ? false : clearSelectionRung(sel)()),
      onAction: (a) => {
        if (a.id === 'focus.search') searchInputRef.current?.focus();
        else if (a.id === 'field.clear') setQ('');
        else if (a.id === 'item.jump' && a.digit) {
          // A digit is a click on row N, so only while the schedule is the list on screen.
          if (showingResults) return;
          const it = schedule[a.digit - 1];
          if (!it) return;
          // A click on row N, so it queues where a click would (rule 3).
          sel.select(it.id);
          pickQuote(scheduledQuote(it));
        }
      }
    };
    return () => {
      messageKeyRef.current = null;
    };
  });

  const plannedSet = new Set<number>();
  for (const it of schedule) {
    if (it.msgId !== msgId) continue;
    for (let ord = it.ord; ord <= (it.endOrd ?? it.ord); ord++) plannedSet.add(ord);
  }

  // Only one row owns the cue, even when multiple ranges cover the cursor.
  // After a manual jump prefer the exact paragraph over a containing range.
  const matchesCursor = (it: QuoteScheduleItem): boolean =>
    containsParagraph(it, msgId, msgIdx) && samePart(it.part, curPart);
  const currentRow = cueDisarmed ? null : sourceRow ??
    schedule.find((it) => it.endOrd === undefined && matchesCursor(it)) ?? schedule.find(matchesCursor);
  const highlighted = visibleQueue ?? sourceRow;
  const scheduledRange = highlighted?.endOrd !== undefined
    ? { from: highlighted.ord, to: highlighted.endOrd }
    : null;

  // On-deck: preview the next paragraph, tagged QUOTE if it's in the quote schedule for
  // this tape, else KEEP READING; end-of-tape past the last paragraph.
  let ondeckTag = '—';
  let ondeckTagColor = T.faint;
  let ondeckTitle = '';
  let ondeckPreview = '';
  if (liveMsg && screenOf && screenOf.n < screenOf.of) {
    // The next screen of this paragraph is what Next shows.
    ondeckTag = 'KEEP READING';
    ondeckTagColor = T.message;
    ondeckTitle = `${liveMsg.title} — ¶${curPara?.label ?? ''} · ${screenOf.n + 1} of ${screenOf.of}`;
    ondeckPreview = curSentences.slice(curScreens[screenIdx + 1].from, curScreens[screenIdx + 1].to + 1).join(' ');
  } else if (liveMsg) {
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

  // A selection files whole paragraphs, even when the anchor shows a single screen
  // or an excerpt. The exact same range stays disabled during a pending delete.
  const addCuedQuote = (): void => {
    if (!liveMsg || !curPara) return;
    const result = !range || rangeEndOrd === undefined
      ? window.helm.quoteSchedule.add(msgId, range?.from ?? curPara.ord, range ? null : curPart)
      : window.helm.quoteSchedule.add(msgId, range.from, null, rangeEndOrd);
    result.then(applyRows).catch(console.error);
  };
  const isCuedQuote = (it: QuoteScheduleItem): boolean =>
    it.msgId === msgId && it.ord === (range?.from ?? curPara?.ord) && it.endOrd === rangeEndOrd &&
    samePart(it.part, range ? null : curPart);
  const cuedPlanned = schedule.some(isCuedQuote) || (undo.pending?.some(isCuedQuote) ?? false);
  // The header row names the tape; the hero names the paragraph, and the screen within it.
  const heroLabel = liveMsg && curPara ? `¶${curPara.label}${screenOf ? ` · ${screenOf.n} of ${screenOf.of}` : ''}` : '';
  // What Go live's tooltip calls the cued quote, where the tape is not otherwise in view.
  const cueTitle = liveMsg && heroLabel ? `Tape ${liveMsg.tapeNo} — ${heroLabel}` : '';
  const queuedTitle = rangeLabel && liveMsg
    ? `Tape ${liveMsg.tapeNo} · ¶${rangeLabel}`
    : pending ? cueTitle : inTapeQueued?.title ?? (queued && cueTitle ? cueTitle : undefined);
  const quoteText = curPara?.text ?? '';

  // A tape installed after mount can appear in search before list() refreshes.
  const scopedTape = scope ? (list.find(m => m.id === scope) ?? scopeRow) : null;
  const scopeTitle = scopedTape ? `${scopedTape.tapeNo} · ${scopedTape.title}` : null;

  const tapeRows: MsgTapeRow[] = showingResults
    ? searchRes.tapes.map((t) => ({
        id: t.id,
        title: t.title,
        meta: `Tape ${t.tapeNo} · ${t.date}`,
        onClick: (pointer) => scopeToTape(t.id, pointer ? 'pointer' : 'scope'),
        // A tape has no quote of its own — scope to it exactly as the single click does, and
        // take its first paragraph (spec §3: "a tape takes ord 0").
        onDoubleClick: () => {
          scopeToTape(t.id, 'take');
          activateQuote({ msgId: t.id, ord: 0, part: null });
        }
      }))
    : [];
  // Never show a previous scope's quotes under the new tape's heading.
  const stale = hasSearch && searchRes.request !== request;
  // Preview work is per reply, never per keystroke, hover or presentation broadcast.
  const prepared = useMemo(() => {
    const tokens = norm(searchRes.request.q).split(' ').filter(Boolean);
    return searchRes.quotes.map((r) => ({ r, ...messageHit(r, tokens) }));
  }, [searchRes]);
  const quoteRows: MsgQuoteRow[] = hasSearch && searchRes.request.scope === scope
    ? prepared.map(({ r, target, preview }) => {
        const choice: NamedQuote = {
          msgId: r.msgId, ord: r.ord, title: `Tape ${r.tapeNo} · ¶${r.label}`, part: null, text: target.text, target
        };
        const current = !cueDisarmed && r.msgId === msgId && r.ord === msgIdx && curPart === null &&
          target.screen === screenIdx && !inTapeQueued && !pending &&
          !!curPara && partText(curPara.text, shownPart) === target.text;
        return {
          id: `${r.msgId}:${r.ord}`,
          title: scope ? `¶${r.label}` : `${r.title} — ¶${r.label}`,
          tapeNo: scope ? undefined : r.tapeNo,
          preview: r.text,
          previewSegs: preview,
          isLive: quoteOnScreen(choice),
          isQueued: (current && queued) || (inTapeQueued?.msgId === r.msgId && inTapeQueued.ord === r.ord &&
            inTapeQueued.part === null && (inTapeQueued.target?.screen ?? 0) === target.screen),
          isCued: current,
          onClick: () => pickQuote(choice),
          onDoubleClick: () => activateQuote(choice)
        };
      })
    : [];
  const currentHit = !stale && hasSearch ? searchRes.quotes.find((r) => r.msgId === msgId && r.ord === msgIdx) : undefined;
  const scheduleRows: MsgScheduleRow[] = schedule.map((it) => {
    const itPart = it.part ?? null;
    const choice = scheduledQuote(it);
    const isCurrent = currentRow?.id === it.id;
    return {
      id: it.id,
      // A part is told apart by its own first words; the tape's name moves to the meta line.
      title: itPart && it.text ? it.text : it.title,
      meta: itPart && it.text ? `¶${it.label} (part) · ${it.title}` : `¶${it.label}${itPart ? ' (part)' : ''} · Tape ${it.tapeNo}`,
      isCurrent,
      isSelected: sel.isSelected(it.id),
      // A range stays live through every screen of every included paragraph.
      isLive: quoteOnScreen(choice),
      isQueued: inTapeQueued ? inTapeQueued.scheduleId === it.id : isCurrent && queued,
      onClick: (e) => {
        // Shift-click extends the delete-selection and deliberately leaves the cue alone —
        // the same split the scripture and media rails make.
        if (e.shiftKey) sel.selectTo(it.id);
        else {
          sel.select(it.id);
          pickQuote(choice);
        }
      },
      // Shift-double-click is two range-selection clicks landing fast, not a take.
      onDoubleClick: (e) => {
        if (!e.shiftKey) activateQuote(choice);
      },
      onContextMenu: (e) => contextMenu.open(e, deleteMenuItems(sel, it.id, 'quotes', removeQuotes))
    };
  });

  // minWidth 0: without it a long unbreakable line anywhere in the centre pane widens the
  // whole page and pushes the transport and the paragraph rail off the window.
  const rootStyle: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', gap: '1px', background: T.hairline };
  const railStyle: CSSProperties = { width: `${leftPanel.width}px`, flexShrink: 0, background: T.panel, display: 'flex', flexDirection: 'column', minHeight: 0 };
  return (
    <div style={rootStyle} inert={blocked}>
      <div style={railStyle} data-tour="message-rail">
        <div style={{ padding: '12px 12px 10px', flexShrink: 0 }}>
          <TrackTabs theme={T} track={track} setTrack={setTrack} />
        </div>
        <MessageSearchRail
          theme={T}
          inputRef={searchInputRef}
          q={q}
          onQChange={setQ}
          blocked={blocked}
          stale={stale}
          heldTape={heldTape ? { id: heldTape, release: () => setHeldTape(null) } : undefined}
          failed={searchRes.failed}
          resultsFor={`${searchRes.request.scope ?? ''}\n${searchRes.request.q}`}
          scopeLabel={scopeTitle}
          onClearScope={clearScope}
          tapeRows={tapeRows}
          quoteRows={quoteRows}
          scheduleRows={scheduleRows}
          hasTapes={list.length > 0}
          onImportMessages={onOpenSettings}
          onClearAll={() => removeQuotes(schedule.map((it) => it.id))}
          add={liveMsg && curPara ? { label: `+ Add ¶${rangeLabel ?? curPara.label}${curPart && !range ? ' (part)' : ''}`, onAdd: addCuedQuote, planned: cuedPlanned } : null}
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
        headerTitle={liveMsg?.title ?? ''}
        headerMeta={liveMsg ? [`Tape ${liveMsg.tapeNo}`, liveMsg.date].filter(Boolean).join(' · ') : ''}
        quoteText={quoteText}
        quoteSentences={curSentences}
        quotePart={shownPart}
        quoteScreenStarts={!wholeChosen && curScreens.length > 1 ? curScreens.slice(1).map((sc) => sc.from) : undefined}
        quotePending={pending ? (pending.part ?? 'whole') : undefined}
        quoteHitTokens={currentHit?.matchWords ?? (currentHit ? norm(q).split(' ') : undefined)}
        quoteHitSentence={screenAt?.msgId === msgId && screenAt.ord === msgIdx ? screenAt.sentence : undefined}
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
        canGoLive={!loadingQuote && (!!inTapeQueued || (liveMsg !== null && (!cueDisarmed || !!queuedTitle)))}
        queuedTitle={queuedTitle}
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
        cuedOrd={cueDisarmed ? -1 : msgIdx}
        isLive={(ord) => output === 'live' && liveKey === keyForMessageQuote(msgId, ord)}
        plannedSet={plannedSet}
        selectedRange={range ?? scheduledRange}
        scrollRequest={active && track === 'message' ? railScroll : null}
        onSelect={showPara}
        onActivate={activateParagraph}
      />
      {contextMenu.menu}
    </div>
  );
}
