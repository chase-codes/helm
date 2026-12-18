import { useEffect, useRef, type CSSProperties, type JSX, type KeyboardEvent } from 'react';
import { highlightTokens } from '../../shared/search/highlight';
import type { Theme } from '../../shared/theme';
import type { OutputMode, Slide, SlideColumn } from '../../shared/types';
import { SlideCanvas } from '../shared/SlideCanvas';
import { INSTALL_HINT } from '../../shared/scripture/labels';
import { logoSlide } from '../../shared/presentation/core';
import { GoLiveIcon, ScreenBlackIcon } from '../shared/icons';
import {
  primaryBtnStyle,
  screenToneColor,
  statusChipStyle,
  statusDotStyle,
  transportGhostBtn,
  verbDividerStyle
} from './transport';
import { screenStatus, type SermonTrack } from '../../shared/presentation/screenOwner';
import { MONO } from '../shared/fonts';
import { liveRing } from './railTint';
import { LiveBadge } from './StateBadge';
import { railHint } from './railHints';

export interface SermonCenterProps {
  theme: Theme;
  output: OutputMode;
  /** The live key, so the chip can say which page, or which Sermon track, owns the screen
   * (decision 6). */
  liveKey: string | null;
  cuedIsLive: boolean;
  /** Track accent driving the cued-live hero label color (the ring is red, rule 1) — T.scripture for the
   * verse variant, T.message for the quote variant, T.sermon for the slide variant
   * (Lectern.pretty.html:1318/1320; Lectern.dc.html:953 `trackColor`). */
  accent: string;
  heroLabel: string;
  ondeckTag: string;
  ondeckTagColor: string;
  ondeckTitle: string;
  ondeckPreview: string;
  /** The step unit, named only in the Previous / Next tooltips (decision 5): 'verse',
   * 'paragraph' or 'slide'. The button labels never vary by track. */
  unit: string;
  onPrev: () => void;
  onNext: () => void;
  onGoLive: () => void;
  /** False when there is nothing cued to take — a Message track with no tapes installed,
   * or an empty media library. The button then ghosts and stops responding rather than
   * sitting there green and armed over an empty hero (#88). Defaults to true, so the
   * scripture track (whose hero always has a cursor) needs no opinion. */
  canGoLive?: boolean;
  /** Decision 7: an item is lined up behind what is live. The primary slot stays "Go live"
   * (rule 2), arms even while the cue is live, and its tooltip names what it will put up. */
  queuedTitle?: string;
  /** Blacks the screen. Its own permanent slot rather than a second meaning bolted onto
   * the primary button — see the transport comment below (#85). */
  onTakeDown: () => void;
  variant: 'verse' | 'quote' | 'slide';
  /** verse-only */
  cols?: SlideColumn[];
  /** The version-picker button + popover (Task 6's VersionPicker), rendered in the
   * transport row where the design's static version button used to sit — verse-only,
   * omitted entirely for the quote variant (Lectern.pretty.html:361: `trackIsScripture`). */
  versionPicker?: JSX.Element;
  /** quote-only */
  quoteText?: string;
  quoteSource?: string;
  /** quote-only: the cued paragraph cut into sentences, each one clickable so the operator
   * can show only part of a long quote. Omitted (or a single sentence) renders `quoteText`
   * as plain text. */
  quoteSentences?: string[];
  /** The sentences currently chosen, both ends inclusive; null shows the whole paragraph. */
  quotePart?: { from: number; to: number } | null;
  /** A long paragraph's screens (screens.ts): the sentence each screen after the first
   * starts on. A labelled break is drawn there, so the operator reads ahead to what Next
   * will show. */
  quoteScreenStarts?: number[];
  /** A pick marked while this quote is on screen, not yet shown: the sentences it covers,
   * or 'whole' for a pending Whole paragraph. Go live commits it. */
  quotePending?: { from: number; to: number } | 'whole';
  /** The words being searched for: bolded in the quote, and the first sentence holding one
   * is scrolled into view when a new quote arrives, so a hit deep in a long paragraph is
   * not five screens down and unmarked. */
  quoteHitTokens?: string[];
  /** Click a sentence (Shift-click extends from the last plain click). */
  onPickSentence?: (index: number, shift: boolean) => void;
  /** Double-click a sentence: take just that sentence live. */
  onTakeSentence?: (index: number) => void;
  /** Back to the whole paragraph. */
  onWholeParagraph?: () => void;
  /** slide-only: the cued deck/image/video slide, full-bleed (Lectern.dc.html:244-246
   * `liveIsSlide` branch — no heroLabel is shown alongside it, unlike verse/quote). */
  slide?: Slide;
  /** slide-only: when provided, replaces the hero's SlideCanvas — used to mount a
   * synced <video> (VideoCanvas) for video items instead of a static poster. */
  heroMedia?: JSX.Element;
}

/** The track each hero variant is drawn on: the chip is red only for that track's content. */
const TRACK_OF_VARIANT: Record<SermonCenterProps['variant'], SermonTrack> = {
  verse: 'scripture',
  quote: 'message',
  slide: 'slides'
};

/** The sentence picker's gestures, in the one rail hint sentence (docs/ux-vocabulary.md). */
export const SENTENCE_HINT = railHint('sentence', { follows: false, range: 'build a range' });

/** The slide hero's width: the largest 16:9 rectangle that fits the hero card in BOTH
 * dimensions (#56) — full card width in a wide window, clamped by the card's height
 * (100cqh resolves against heroCardStyle's containerType) in a short one. Named and
 * exported because jsdom can't hold it (cssstyle drops declarations with container-query
 * units), so SermonCenter.test pins the formula here instead of through the DOM. */
export const SLIDE_HERO_WIDTH = 'min(100%, calc(100cqh * 16 / 9))';

/** Now-bar, hero card (verse columns or a message quote), on-deck preview, and
 * transport — shared shell for the Scripture and Message tracks (Lectern.pretty.html
 * computes heroCardStyle/heroLabelStyle/ondeck/transport once for both). */
export function SermonCenter({
  theme: T,
  output,
  liveKey,
  cuedIsLive,
  accent,
  heroLabel,
  cols,
  quoteText,
  quoteSource,
  quoteSentences,
  quotePart = null,
  quoteScreenStarts,
  quotePending,
  quoteHitTokens,
  onPickSentence,
  onTakeSentence,
  onWholeParagraph,
  ondeckTag,
  ondeckTagColor,
  ondeckTitle,
  ondeckPreview,
  unit,
  versionPicker,
  variant,
  slide,
  heroMedia,
  onPrev,
  onNext,
  onGoLive,
  canGoLive = true,
  queuedTitle,
  onTakeDown
}: SermonCenterProps): JSX.Element {
  const status = screenStatus({ output, liveKey }, 'sermon', TRACK_OF_VARIANT[variant]);
  const outColor = screenToneColor(T, status.tone);
  const projText = status.text;

  const centerStyle: CSSProperties = { flex: 1, minWidth: 0, background: T.appBg, display: 'flex', flexDirection: 'column', padding: '16px 22px', minHeight: 0 };
  const nowBarStyle: CSSProperties = {
    alignSelf: 'flex-end',
    ...statusChipStyle(outColor),
    height: '28px',
    padding: '0 12px',
    marginBottom: '4px'
  };
  const projDotStyle: CSSProperties = statusDotStyle(outColor, status.tone === 'live');
  const heroCardStyle: CSSProperties = {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    // The verse/quote heroes hold text that can genuinely overflow (long stacked
    // versions), so they scroll. A slide preview must never scroll — it shrinks to fit
    // instead (#56) — and the slide variant doubles as the size container the hero box's
    // cqh width formula below resolves against.
    ...(variant === 'slide'
      ? ({ overflowY: 'hidden', containerType: 'size' } as CSSProperties)
      : { overflowY: 'auto' }),
    position: 'relative',
    borderRadius: '14px',
    background: T.panel,
    boxShadow: cuedIsLive ? liveRing(T) : `inset 0 0 0 1px ${T.hairline}`
  };
  const heroLabelStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: '12px',
    letterSpacing: '0.14em',
    textTransform: 'uppercase',
    color: cuedIsLive ? accent : T.dim,
    fontWeight: 500
  };
  const verseCols = cols ?? [];
  const verseVerStyle: CSSProperties = { fontFamily: MONO, fontSize: '11px', letterSpacing: '0.14em', color: T.dim, marginBottom: '8px' };
  const verseTextStyle: CSSProperties = {
    fontFamily: "'Newsreader', Georgia, serif",
    fontSize: 'clamp(26.0px, 2.70vw, 38.0px)',
    lineHeight: 1.4,
    color: T.text,
    fontWeight: 400
  };
  const quoteTextStyle: CSSProperties = {
    fontFamily: "'Newsreader', Georgia, serif",
    fontSize: 'clamp(22.0px, 2.10vw, 30.0px)',
    lineHeight: 1.55,
    color: T.text,
    textAlign: 'left',
    marginTop: '18px'
  };
  const quoteSourceStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: '11.5px',
    letterSpacing: '0.08em',
    color: T.dim,
    marginTop: '18px',
    textAlign: 'left'
  };
  // The sentence picker: only for a paragraph with more than one sentence to choose from.
  const sentences = onPickSentence && quoteSentences && quoteSentences.length > 1 ? quoteSentences : null;
  const inPart = (i: number): boolean => quotePart !== null && i >= quotePart.from && i <= quotePart.to;
  // A sentence is inline text, so it cannot be a <button> (a button does not wrap across
  // lines); global.css gives `[data-sentence]` the same hover wash buttons get. Chosen
  // sentences wear the track tint, the rest of the paragraph steps back to faint: the hero
  // shows what the screen will show without the text reflowing under the pointer.
  const inPending = (i: number): boolean =>
    quotePending !== undefined && (quotePending === 'whole' || (i >= quotePending.from && i <= quotePending.to));
  const sentenceStyle = (i: number): CSSProperties => ({
    cursor: 'pointer',
    userSelect: 'none',
    borderRadius: '4px',
    color: quotePart === null || inPart(i) || inPending(i) ? T.text : T.faint,
    background: inPart(i) ? `${accent}22` : 'transparent',
    // Marked, not yet on screen: an outline in the track colour, the way a QUEUED item is
    // lined up behind what is live.
    boxShadow: inPending(i) ? `inset 0 0 0 1.5px ${accent}` : 'none',
    boxDecorationBreak: 'clone',
    WebkitBoxDecorationBreak: 'clone'
  });
  // Where Next moves to the next screen of a long paragraph: its own line, so each screen
  // reads as the block it will be on the projector.
  const screenBreakStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    margin: '10px 0 6px',
    fontFamily: MONO,
    fontSize: '10.5px',
    letterSpacing: '0.08em',
    color: T.faint,
    userSelect: 'none'
  };
  // Fixed footprint (rule 5): always drawn beside the label, ghosted while the whole
  // paragraph is already what is cued.
  // Nothing for the button to do while the whole paragraph is cued, or already marked.
  const wholeIdle = quotePending === 'whole' || (quotePart === null && quotePending === undefined);
  const wholeBtnStyle: CSSProperties = {
    flexShrink: 0,
    height: '24px',
    padding: '0 9px',
    borderRadius: '7px',
    fontSize: '11px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    color: accent,
    background: `${accent}22`,
    opacity: wholeIdle ? 0.45 : 1,
    cursor: wholeIdle ? 'default' : 'pointer'
  };
  // The sentence the Tab key lands on (one tab stop for the whole picker): the start of
  // the marked or cued part, else the first sentence.
  const tabStop = quotePending && quotePending !== 'whole' ? quotePending.from : (quotePart?.from ?? 0);
  // The picker from the keyboard: Left/Right walk the sentences, Space is a click and
  // Shift+Space a Shift-click. Enter is left to the page, where it is Go live.
  const onSentenceKey = (e: KeyboardEvent<HTMLElement>, i: number): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      const next = i + (e.key === 'ArrowRight' ? 1 : -1);
      quoteRef.current?.querySelector<HTMLElement>(`[data-sentence="${next}"]`)?.focus();
    } else if (e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onPickSentence?.(i, e.shiftKey);
    }
  };
  const quoteRef = useRef<HTMLDivElement | null>(null);
  // On arrival at a new quote from a search, bring the first sentence holding a searched
  // word into view. Keyed on the label alone: typing on must not scroll the hero about.
  const hitTokensRef = useRef(quoteHitTokens);
  useEffect(() => {
    hitTokensRef.current = quoteHitTokens;
  });
  // The label changes with the screen too ("· 2 of 3"), so Next keeps the screen it moved to
  // in view: a searched word inside the cued screen first, else the screen's start.
  useEffect(() => {
    if (variant !== 'quote') return;
    const root = quoteRef.current;
    const target =
      (hitTokensRef.current?.length ? root?.querySelector('[data-in-part] [data-hit]') : null) ??
      root?.querySelector('[data-in-part]') ??
      (hitTokensRef.current?.length ? root?.querySelector('[data-hit]') : null);
    target?.scrollIntoView?.({ block: 'center' });
  }, [heroLabel, variant]);
  const sentenceBody = (sentence: string): JSX.Element | string =>
    quoteHitTokens?.length ? (
      <>
        {highlightTokens(sentence, quoteHitTokens, { modern: false, strict: true }).map((seg, k) =>
          seg.hit ? (
            <b key={k} data-hit style={{ fontWeight: 700 }}>
              {seg.text}
            </b>
          ) : (
            seg.text
          )
        )}
      </>
    ) : (
      sentence
    );
  const ondeckStyle: CSSProperties = { flexShrink: 0, padding: '12px 15px', borderRadius: '12px', background: T.panel2, boxShadow: `inset 0 0 0 1px ${T.hairline}` };
  const ondeckTagStyle: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '2px 7px',
    borderRadius: '5px',
    fontFamily: MONO,
    fontSize: '9px',
    letterSpacing: '0.06em',
    fontWeight: 500,
    color: ondeckTagColor,
    background: `${ondeckTagColor}22`,
    flexShrink: 0,
    whiteSpace: 'nowrap'
  };
  const ghostBtn = transportGhostBtn(T);
  // Nothing to put up while the cued verse is already the one on screen — the slot ghosts
  // rather than re-labelling itself "Take down" the way it used to (#85).
  const canTakeDown = output === 'live';
  const primaryLive = canGoLive && (!cuedIsLive || !!queuedTitle);
  const goLiveStyle = primaryBtnStyle(T, primaryLive ? 'go' : 'ghost');
  const takeDownStyle = primaryBtnStyle(T, canTakeDown ? 'down' : 'ghost');

  return (
    <div style={centerStyle}>
      <div style={nowBarStyle} data-status-chip>
        <span style={projDotStyle} />
        <span style={{ fontFamily: MONO, fontSize: '11.5px', letterSpacing: '0.06em' }}>{projText}</span>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={heroCardStyle} data-hero-card>
          {cuedIsLive && variant !== 'quote' && (
            <LiveBadge theme={T} chip style={{ position: 'absolute', top: '12px', right: '14px', zIndex: 1 }} />
          )}
          {variant === 'verse' ? (
            <div style={{ margin: 'auto', width: '100%', maxWidth: '92%', textAlign: 'center', padding: '22px 30px' }}>
              <div style={heroLabelStyle}>{heroLabel}</div>
              {verseCols.length ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '26px', textAlign: 'left', marginTop: '18px' }}>
                  {verseCols.map((c, i) => (
                    <div key={i} style={{ width: '100%' }}>
                      <div style={verseVerStyle}>{c.version}</div>
                      <div style={verseTextStyle}>{c.text}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ marginTop: '18px', fontSize: '13px', color: T.dim }}>{INSTALL_HINT}</div>
              )}
            </div>
          ) : variant === 'quote' ? (
            <div style={{ margin: 'auto', width: '100%', maxWidth: '720px', padding: '0 36px 26px' }}>
              {/* Sticky: in a long paragraph the label, the LIVE badge and Whole paragraph
                  stay in reach however far the quote is scrolled. */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', position: 'sticky', top: 0, zIndex: 1, background: T.panel, padding: '22px 0 10px' }}>
                <div style={{ ...heroLabelStyle, flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {heroLabel}
                </div>
                {cuedIsLive && <LiveBadge theme={T} chip style={{ flexShrink: 0 }} />}
                {sentences && onWholeParagraph && (
                  <button
                    style={wholeBtnStyle}
                    onClick={onWholeParagraph}
                    disabled={wholeIdle}
                    title={wholeIdle ? 'The whole paragraph is cued' : 'Show the whole paragraph again'}
                  >
                    Whole paragraph
                  </button>
                )}
              </div>
              {sentences && <div style={{ fontSize: '11.5px', color: T.faint, lineHeight: 1.45 }}>{SENTENCE_HINT}</div>}
              <div ref={quoteRef} style={quoteTextStyle} data-quote-text>
                {sentences
                  ? sentences.map((sentence, i) => (
                      <span key={i}>
                        {quoteScreenStarts?.includes(i) && (
                          <span data-screen-break style={screenBreakStyle}>
                            {quoteScreenStarts.indexOf(i) + 2} of {quoteScreenStarts.length + 1}
                            <span style={{ flex: 1, height: '1px', background: T.hairline }} />
                          </span>
                        )}
                        <span
                          role="button"
                          tabIndex={i === tabStop ? 0 : -1}
                          aria-pressed={inPart(i)}
                          data-sentence={i}
                          data-in-part={inPart(i) || undefined}
                          data-pending={inPending(i) || undefined}
                          onKeyDown={(e) => onSentenceKey(e, i)}
                          style={sentenceStyle(i)}
                          onClick={(e) => onPickSentence?.(i, e.shiftKey)}
                          // Shift-double-click is two range clicks landing fast, not a take.
                          onDoubleClick={(e) => {
                            if (!e.shiftKey) onTakeSentence?.(i);
                          }}
                        >
                          {sentenceBody(sentence)}
                        </span>{' '}
                      </span>
                    ))
                  : quoteText}
              </div>
              <div style={quoteSourceStyle}>{quoteSource}</div>

            </div>
          ) : (
            <div
              style={{
                margin: 'auto',
                // So the slide grows into all the space the operator has and shrinks
                // instead of scrolling — which matters most for imported decks, whose
                // text is baked into the image at a fixed pixel size.
                width: SLIDE_HERO_WIDTH,
                aspectRatio: '16/9',
                borderRadius: '10px',
                overflow: 'hidden',
                position: 'relative',
                boxShadow: '0 10px 30px rgba(0,0,0,.28)'
              }}
            >
              {heroMedia ?? <SlideCanvas slide={slide ?? logoSlide()} variant="audience" fill />}
            </div>
          )}
        </div>
      </div>

      <div style={ondeckStyle}>
        <div style={{ fontFamily: MONO, fontSize: '10px', letterSpacing: '0.12em', color: T.faint }}>
          UP NEXT
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '7px' }}>
          <div style={ondeckTagStyle}>{ondeckTag}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ondeckTitle}</div>
            <div style={{ fontSize: '12px', color: T.dim, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ondeckPreview}</div>
          </div>
        </div>
      </div>

      {/* Fixed slots (#85). Everything variable-width — the version picker, whose label
          grows with the stacked-version list — sits left of the two verbs, because with a
          flex spacer a control's position is set by the widths to its RIGHT. Take down and
          Go live are therefore the last two controls in the row, at the same coordinates in
          every state, and neither ever takes on the other's meaning. */}
      <div style={{ display: 'flex', gap: '10px', marginTop: '13px', flexShrink: 0 }} data-transport-bar>
        <button style={ghostBtn} onClick={onPrev} title={`Previous ${unit}`}>
          &lsaquo; Previous
        </button>
        <button style={ghostBtn} onClick={onNext} title={`Next ${unit}`}>
          Next &rsaquo;
        </button>
        <div style={{ flex: 1 }} />
        {versionPicker}
        <button
          style={takeDownStyle}
          onClick={onTakeDown}
          disabled={!canTakeDown}
          title={canTakeDown ? 'Black the audience screen' : 'Nothing on screen'}
        >
          <ScreenBlackIcon size={14} /> Take down
        </button>
        <div style={verbDividerStyle(T)} />
        <button
          style={goLiveStyle}
          onClick={onGoLive}
          disabled={!primaryLive}
          title={
            !canGoLive
              ? 'Nothing to take — there is nothing cued yet'
              : queuedTitle
                ? `Go live with ${queuedTitle}`
                : cuedIsLive
                ? 'Already on screen'
                : undefined
          }
        >
          <GoLiveIcon size={14} /> Go live
        </button>
      </div>
    </div>
  );
}
