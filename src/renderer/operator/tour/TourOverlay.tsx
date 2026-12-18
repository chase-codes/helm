import { useCallback, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react';
import { ThemeCtx } from '../ThemeCtx';
import { RADIUS, TYPE } from '../scale';
import { modalCancelStyle, modalPrimaryStyle } from '../controls';
import { Z_TOUR } from '../zLayers';
import { MONO } from '../../shared/fonts';
import { findTarget, placeCard, type Box } from './placement';
import type { Tour } from './tours';

export interface TourOverlayProps {
  tour: Tour;
  index: number;
  onNext: () => void;
  onPrevious: () => void;
  /** Skip, Escape, or Done on the last step. */
  onEnd: () => void;
}

/** The card keeps one width; its height follows the words (the card moves every step
 *  anyway, so there is no footprint to hold between steps). */
export const TOUR_CARD_W = 360;
/** The ring stands this far off what it points at. */
const RING_PAD = 6;
/** How often the target is measured again while a step is up: a page or Settings needs
 *  a moment to lay out after the step sends the operator there, and a window can resize. */
const MEASURE_MS = 120;

const sameBox = (a: Box | null, b: Box | null): boolean =>
  a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);

/**
 * The walkthrough's one surface: the window dims, a ring is cut out around what the step
 * is about, and a card beside it says one thing. Any tour draws this way (tours.ts).
 *
 * Nothing under it can be clicked, so a walkthrough can never put something on the
 * screen. From the keyboard: Right or Enter is Next ›, Left is ‹ Previous, Escape ends
 * it. Those keys stop here, in the capture phase, and never reach the page.
 */
export function TourOverlay({ tour, index, onNext, onPrevious, onEnd }: TourOverlayProps): JSX.Element {
  const T = useContext(ThemeCtx);
  const step = tour.steps[index];
  const first = index === 0;
  const last = index === tour.steps.length - 1;

  const [target, setTarget] = useState<Box | null>(null);
  const [view, setView] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [cardH, setCardH] = useState(0);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);

  const measure = useCallback((): void => {
    const box = findTarget(step.target);
    setTarget((prev) => (sameBox(prev, box) ? prev : box));
    setView((prev) =>
      prev.width === window.innerWidth && prev.height === window.innerHeight
        ? prev
        : { width: window.innerWidth, height: window.innerHeight }
    );
    const h = cardRef.current?.offsetHeight ?? 0;
    setCardH((prev) => (prev === h ? prev : h));
  }, [step.target]);

  // Measured on the next frame and then on a timer, never inside the effect itself: the
  // card stays hidden until it has a height, so nothing is seen in the wrong place.
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(measure);
    const timer = setInterval(measure, MEASURE_MS);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [measure, index]);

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
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [first, last, onEnd, onNext, onPrevious]);

  const pos = placeCard(target, { width: TOUR_CARD_W, height: cardH }, view, step.side);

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
    // Measured before it is shown, so it never flashes in the corner first. Opacity, not
    // visibility: Next › has to be able to take focus straight away.
    opacity: cardH === 0 ? 0 : 1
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
      <div style={holeStyle} data-tour-ring={target ? '' : undefined} />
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
        <div style={footStyle}>
          <button
            style={skipStyle}
            onClick={last ? undefined : onEnd}
            data-inert={last ? '' : undefined}
            aria-hidden={last || undefined}
            tabIndex={last ? -1 : 0}
            title="End the walkthrough here. Settings → Walkthrough runs it again."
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
