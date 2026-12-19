import { RADIUS, TYPE } from './scale';
import type { CSSProperties } from 'react';
import type { Theme } from '../../shared/theme';
import { tintChip } from './railTint';
import type { ScreenTone } from '../../shared/presentation/screenOwner';

/** Both transport verbs are this wide in every state (#85). Fixed rather than
 * content-sized: "Go live" and "Take down" have to occupy the same footprint, or the slot beside them moves as the state changes — and the bar's width
 * would become a function of the song library, which is what the issue is about. */
export const TRANSPORT_VERB_W = '150px';

/** The four looks a transport verb can wear:
 *  - `go`      — green, the only colour that ever means "put this on screen"
 *  - `down`    — the live tint, salmon-on-tinted rather than filled, so the panic control
 *                reads as urgent without out-shouting the primary verb (same `1c`/`55`
 *                formula the on-air bars use, borrowed from PreServiceMode)
 *  - `neutral` — an enabled verb that changes neither what is on screen nor whether
 *                anything is: Pre-service's Stop loop, which halts the rotation and
 *                leaves the current card lit. Accent, never green or red (rule 1).
 *  - `ghost`   — nothing to do in this state; the slot holds its ground, disabled
 */
export type VerbKind = 'go' | 'down' | 'neutral' | 'ghost';

export function primaryBtnStyle(T: Theme, kind: VerbKind): CSSProperties {
  const base: CSSProperties = {
    height: '46px',
    width: TRANSPORT_VERB_W,
    padding: '0 12px',
    borderRadius: RADIUS.lg,
    fontSize: TYPE.lead,
    fontWeight: 700,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    whiteSpace: 'nowrap'
  };
  if (kind === 'go') return { ...base, background: T.go, color: '#fff' };
  if (kind === 'down') return { ...base, ...tintChip(T.live) };
  if (kind === 'neutral') return { ...base, background: T.accent, color: T.accentInk };
  return {
    ...base,
    background: 'transparent',
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    color: T.faint,
    cursor: 'default'
  };
}

/** Prev / next. Content-sized on purpose — they sit LEFT of the flex spacer, so their
 * widths can't push the verbs around. `enabled: false` is the end of the list (the last
 * section of a song): same footprint, faint words, no pointer, so a step that would do
 * nothing says so before it is pressed. */
export function transportGhostBtn(T: Theme, enabled = true): CSSProperties {
  const base: CSSProperties = {
    height: '46px',
    padding: '0 16px',
    borderRadius: RADIUS.lg,
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.hairline}`,
    fontSize: TYPE.lead,
    fontWeight: 600,
    color: T.dim,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '7px',
    // A step button that wraps to two lines doubles the bar's height at the minimum window.
    whiteSpace: 'nowrap',
    flexShrink: 0
  };
  return enabled ? base : { ...base, color: T.faint, cursor: 'default' };
}

/** A page's own verb that sits LEFT of the spacer (Pre-service's secondary verb).
 * Content-sized like Prev/Next, because nothing to its right depends on its width; an
 * accent outline when it would do something, the faint ghost when it would not. */
export function secondaryVerbStyle(T: Theme, enabled: boolean): CSSProperties {
  const base: CSSProperties = transportGhostBtn(T);
  return enabled
    ? { ...base, background: 'transparent', color: T.accent, boxShadow: `inset 0 0 0 1.5px ${T.accent}` }
    : { ...base, color: T.faint, cursor: 'default' };
}

/** The on-air status chip: dot + mono label on the house tint (#137). This base carries
 * the SongsMode/PreServiceMode footprint; the other surfaces spread their real
 * differences over it (Header: 7px dot, state-dependent height, cursor; SermonCenter:
 * 28px height, marginBottom). The label wording stays per-surface on purpose. */
export function statusChipStyle(color: string): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    height: '30px',
    padding: '0 13px',
    borderRadius: RADIUS.md,
    ...tintChip(color)
  };
}

export function statusDotStyle(color: string, pulsing: boolean): CSSProperties {
  return {
    width: '8px',
    height: '8px',
    borderRadius: RADIUS.round,
    background: color,
    animation: pulsing ? 'lecPulse 1.6s ease-in-out infinite' : 'none'
  };
}

/** Theme colour for a `screenStatus` tone. Red only for this page's own content, and on
 * Sermon this track's own (grammar rule 1); another page's or track's content is faint, because the Header chip already says the
 * screen is live in red and a second red chip would claim content this page cannot take
 * down from its own rail. */
export function screenToneColor(T: Theme, tone: ScreenTone): string {
  if (tone === 'live') return T.live;
  if (tone === 'logo') return T.accent;
  if (tone === 'black') return T.dim;
  return T.faint;
}

/** Sits between Take down and Go live: adjacent opposite verbs, so the gap has to be
 * wide enough that a hurried click can't land on the wrong one. */
export const verbDividerStyle = (T: Theme): CSSProperties => ({
  width: '1px',
  alignSelf: 'stretch',
  margin: '0 3px',
  background: T.hairline
});
