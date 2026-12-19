import { Fragment, useCallback, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react';
import { ThemeCtx } from '../ThemeCtx';
import { RADIUS, TYPE } from '../scale';
import { modalCancelStyle, modalPrimaryStyle } from '../controls';
import { Z_TOUR } from '../zLayers';
import { MONO } from '../../shared/fonts';
import { TOUR_CARD_W, TOUR_RING_PAD, findTarget, placeCard, type Box } from './placement';
import type { HotkeyOverrides } from '../../../shared/hotkeys/actions';
import { keyCaps } from './keyCaps';
import type { Tour } from './tours';

export interface TourOverlayProps {
  tour: Tour;
  index: number;
  onNext: () => void;
  onPrevious: () => void;
  /** Skip, Escape, or Done on the last step. */
  onEnd: () => void;
  /** The operator's rebinds (Settings → Shortcuts), so a step's keys are the real ones. */
  hotkeyOverrides?: HotkeyOverrides;
}

export { TOUR_CARD_W };
const RING_PAD = TOUR_RING_PAD;
/** How often the target is measured again while a step is up: a page or Settings needs
 *  a moment to lay out after the step sends the operator there, and a window can resize. */
const MEASURE_MS = 120;

const sameBox = (a: Box | null, b: Box | null): boolean =>
  a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);

const NO_OVERRIDES: HotkeyOverrides = {};

interface Measured {
  /** The step these numbers belong to. */
  index: number;
  /** Measurements taken of that step so far, counted only until the wait runs out. */
  tries: number;
  target: Box | null;
  cardH: number;
  /** The card can be shown: its target is found, or it has none, or the wait ran out. */
  ready: boolean;
}
const UNMEASURED: Measured = { index: -1, tries: 0, target: null, cardH: 0, ready: false };
/** How many measurements a step's target gets to appear before the card shows in the
 *  middle of the window instead. */
const SETTLE_TRIES = 3;

/**
 * The walkthrough's one surface: the window dims, a ring is cut out around what the step
 * is about, and a card beside it says one thing. Any tour draws this way (tours.ts): the
 * walkthrough, a what's-new tour, and Tips and tricks.
 *
 * Nothing under it can be clicked, so a walkthrough can never put something on the
 * screen. From the keyboard: Right or Enter is Next ›, Left is ‹ Previous, Escape ends
 * it. Every key stops here, in the capture phase, and never reaches the page: not the
 * shortcuts a tip shows, and not Release screens, which works even behind Settings.
 */
export function TourOverlay({ tour, index, onNext, onPrevious, onEnd, hotkeyOverrides = NO_OVERRIDES }: TourOverlayProps): JSX.Element {
  const T = useContext(ThemeCtx);
  const step = tour.steps[index];
  const first = index === 0;
  const last = index === tour.steps.length - 1;

  // What was last measured, and for which step. The ring is drawn from it straight away;
  // the card waits until it belongs to this step, so a step's words are never seen where
  // the step before stood.
  const [seen, setSeen] = useState<Measured>(UNMEASURED);
  const [view, setView] = useState({ width: window.innerWidth, height: window.innerHeight });
  const cardRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);

  const measure = useCallback((): void => {
    const box = findTarget(step.target);
    const cardH = cardRef.current?.offsetHeight ?? 0;
    setSeen((prev) => {
      const tries = prev.index === index ? Math.min(prev.tries + 1, SETTLE_TRIES + 1) : 1;
      // A Sermon track comes up a moment after its step asks for it. Until it does, or
      // the wait runs out, the ring stays where it was and the card stays hidden.
      const waiting = !box && !!step.target && tries <= SETTLE_TRIES;
      const next: Measured = { index, tries, target: waiting ? prev.target : box, cardH, ready: !waiting && cardH > 0 };
      return prev.index === next.index &&
        prev.tries === next.tries &&
        prev.cardH === next.cardH &&
        prev.ready === next.ready &&
        sameBox(prev.target, next.target)
        ? prev
        : next;
    });
    setView((prev) =>
      prev.width === window.innerWidth && prev.height === window.innerHeight
        ? prev
        : { width: window.innerWidth, height: window.innerHeight }
    );
  }, [step.target, index]);

  // Measured before the step's first paint, so the card opens in its place, and then on
  // a timer: a page needs a moment to lay out after a step sends the operator there, and
  // a window can resize.
  useLayoutEffect(() => {
    measure();
    const frame = requestAnimationFrame(measure);
    const timer = setInterval(measure, MEASURE_MS);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  const target = seen.target;
  const shown = seen.ready && seen.index === index;

  // Focus rides on Next › so the ring the keyboard draws is on the button Enter presses.
  useLayoutEffect(() => {
    nextRef.current?.focus({ preventScroll: true });
  }, [index]);

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const go = (fn: () => void): void => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      };
      if (e.key === 'Escape') go(onEnd);
      else if (e.key === 'ArrowRight' || e.key === 'Enter') go(last ? onEnd : onNext);
      else if (e.key === 'ArrowLeft') go(first ? () => {} : onPrevious);
      // The page's own arrows, and Tab out of the card into the page, stop here too.
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') go(() => {});
      else if (e.key === 'Tab') {
        go(() => {
          const btns = Array.from(cardRef.current?.querySelectorAll<HTMLButtonElement>('button:not([data-inert])') ?? []);
          if (btns.length === 0) return;
          const at = btns.indexOf(document.activeElement as HTMLButtonElement);
          btns[(at + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
        });
      }
      // Every other key stops here too, with its default left alone. A tip draws real
      // keys on its card (Release screens, a section jump), and a key the operator tries
      // while reading must not act on the page or the screens under the overlay.
      else e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [first, last, onEnd, onNext, onPrevious]);

  const pos = placeCard(target, { width: TOUR_CARD_W, height: seen.cardH }, view, step.side);

  const blockerStyle: CSSProperties = { position: 'fixed', inset: 0, zIndex: Z_TOUR };
  // One element does both jobs: its outline is the ring and its spread shadow is the dim,
  // so the hole is always exactly the ring. With no target the dim covers the window.
  const holeStyle: CSSProperties = target
    ? {
        position: 'fixed',
        left: target.left - RING_PAD,
        top: target.top - RING_PAD,
        width: target.width + RING_PAD * 2,
        height: target.height + RING_PAD * 2,
        borderRadius: RADIUS.lg,
        boxShadow: `0 0 0 2px ${T.accent}, 0 0 0 200vmax ${T.scrim}`,
        transition: 'left 180ms ease, top 180ms ease, width 180ms ease, height 180ms ease',
        pointerEvents: 'none'
      }
    : { position: 'fixed', inset: 0, background: T.scrim, pointerEvents: 'none' };
  const cardStyle: CSSProperties = {
    position: 'fixed',
    left: pos.left,
    top: pos.top,
    width: TOUR_CARD_W,
    maxWidth: `calc(100vw - 24px)`,
    background: T.panel,
    border: `1px solid ${T.border}`,
    borderRadius: RADIUS.xl,
    boxShadow: T.modalShadow,
    padding: '18px 20px 16px',
    // Measured before it is shown, so it never flashes in the wrong place first. Opacity,
    // not visibility: Next › has to be able to take focus straight away.
    opacity: shown ? 1 : 0
  };
  const eyebrowStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: TYPE.caps,
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    color: T.accent,
    marginBottom: '8px'
  };
  const titleStyle: CSSProperties = { fontSize: TYPE.heading, fontWeight: 700, lineHeight: 1.25, marginBottom: '8px' };
  const bodyStyle: CSSProperties = { fontSize: TYPE.body, lineHeight: 1.55, color: T.dim, margin: '0 0 8px' };
  const listStyle: CSSProperties = { margin: '2px 0 8px', padding: 0, listStyle: 'none', display: 'grid', gap: '6px' };
  const itemStyle: CSSProperties = { fontSize: TYPE.body, lineHeight: 1.4, color: T.dim };
  // Key rows: the caps keep one column, so what each key does lines up down the card.
  const keysStyle: CSSProperties = {
    margin: '4px 0 8px',
    display: 'grid',
    // What a key does keeps at least half the card; a row with two long caps stacks them.
    gridTemplateColumns: 'minmax(0, max-content) minmax(50%, 1fr)',
    alignItems: 'center',
    gap: '7px 12px'
  };
  const capsStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: '4px', margin: 0 };
  // The key chip of Settings → Shortcuts, so a key looks the same where it is taught and
  // where it is changed.
  const capStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: TYPE.meta,
    fontWeight: 600,
    padding: '4px 8px',
    borderRadius: RADIUS.sm,
    background: T.panel3,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    color: T.text,
    whiteSpace: 'nowrap'
  };
  const keyRows = (step.keys ?? [])
    .map((k) => ({ caps: keyCaps(k, hotkeyOverrides), does: k.does }))
    .filter((r) => r.caps.length > 0);
  const footStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '14px' };
  const skipStyle: CSSProperties = {
    fontSize: TYPE.small,
    fontWeight: 600,
    color: last ? 'transparent' : T.faint,
    padding: '6px 8px',
    marginLeft: '-8px',
    borderRadius: RADIUS.md,
    cursor: last ? 'default' : 'pointer'
  };
  // Both verbs keep their slot and width on every step (grammar rule 2): the first step
  // ghosts ‹ Previous, the last turns Next › into Done.
  const stepBtn: CSSProperties = { height: '34px', width: '104px', padding: 0, fontSize: TYPE.body, borderRadius: RADIUS.md };
  const prevStyle: CSSProperties = {
    ...modalCancelStyle(T),
    ...stepBtn,
    ...(first ? { color: T.faint, cursor: 'default' } : null)
  };
  const nextStyle: CSSProperties = { ...modalPrimaryStyle(T), ...stepBtn };

  return (
    <div style={blockerStyle} data-tour-overlay={tour.id}>
      {/* Keyed, so a ring that follows a step with none opens in place: only a move from
          one target to the next slides. */}
      <div key={target ? 'ring' : 'dim'} style={holeStyle} data-tour-ring={target ? '' : undefined} />
      <div
        ref={cardRef}
        style={cardStyle}
        role="dialog"
        aria-modal="true"
        aria-label={`${tour.label}: ${step.title}`}
        data-tour-step={step.id}
      >
        <div style={eyebrowStyle} data-tour-count>
          {tour.label} · {index + 1} of {tour.steps.length}
        </div>
        <div style={titleStyle}>{step.title}</div>
        {step.body.map((p, i) => (
          <p key={i} style={bodyStyle}>
            {p}
          </p>
        ))}
        {step.list && (
          <ul style={listStyle}>
            {step.list.map((item) => (
              <li key={item.name} style={itemStyle}>
                <b style={{ color: T.text, fontWeight: 600 }}>{item.name}</b>: {item.where}
              </li>
            ))}
          </ul>
        )}
        {keyRows.length > 0 && (
          <dl style={keysStyle} data-tour-keys>
            {keyRows.map((r) => (
              <Fragment key={r.does}>
                <dt style={capsStyle}>
                  {r.caps.map((c) => (
                    <kbd key={c} style={capStyle}>
                      {c}
                    </kbd>
                  ))}
                </dt>
                <dd style={{ ...itemStyle, margin: 0 }}>{r.does}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        <div style={footStyle}>
          <button
            style={skipStyle}
            onClick={last ? undefined : onEnd}
            data-inert={last ? '' : undefined}
            aria-hidden={last || undefined}
            tabIndex={last ? -1 : 0}
            title="End it here. Settings → Walkthrough runs it again."
          >
            Skip
          </button>
          <div style={{ flex: 1 }} />
          <button
            style={prevStyle}
            onClick={first ? undefined : onPrevious}
            data-inert={first ? '' : undefined}
            aria-disabled={first || undefined}
          >
            ‹ Previous
          </button>
          <button ref={nextRef} style={nextStyle} onClick={last ? onEnd : onNext} data-tour-next>
            {last ? 'Done' : 'Next ›'}
          </button>
        </div>
      </div>
    </div>
  );
}
