import type { CSSProperties } from 'react';
import type { Theme } from '../../shared/theme';

/**
 * The operator window's shared control looks: the segmented control and the two buttons
 * at the foot of a modal. Each used to be written out again in every file that needed one
 * (thirteen segmented controls, six footers), and the copies drifted in height, radius,
 * type size and what a disabled primary looked like. A new surface takes these instead of
 * deciding again; a look that has to change changes here.
 *
 * Page-level switches (the Header tabs, TrackTabs, the Songs rail's Schedule / Library)
 * are a size up on purpose and keep their own geometry.
 */

/** `md` is the size for Settings and modals; `sm` for popovers and dense rows. */
export type SegSize = 'md' | 'sm';

const SEG = {
  md: { pad: '4px', gap: '4px', wrapRadius: '10px', height: '30px', padX: '14px', radius: '7px', font: '12.5px' },
  sm: { pad: '3px', gap: '3px', wrapRadius: '8px', height: '22px', padX: '9px', radius: '6px', font: '11.5px' }
} as const;

/** The track a segmented control's options sit in. `fill` stretches it to its container
 *  (its options then share the width); without it the control hugs its options. */
export function segWrapStyle(T: Theme, size: SegSize = 'md', fill = false): CSSProperties {
  const s = SEG[size];
  return {
    display: fill ? 'flex' : 'inline-flex',
    gap: s.gap,
    background: T.panel2,
    padding: s.pad,
    borderRadius: s.wrapRadius,
    flexShrink: 0
  };
}

/** One option of a segmented control. The chosen one wears the accent; the rest are text
 *  on the track. `fill` pairs with the wrap's: every option takes an equal share. */
export function segBtnStyle(T: Theme, active: boolean, size: SegSize = 'md', fill = false): CSSProperties {
  const s = SEG[size];
  return {
    ...(fill ? { flex: 1, minWidth: 0 } : null),
    height: s.height,
    padding: `0 ${s.padX}`,
    borderRadius: s.radius,
    fontSize: s.font,
    fontWeight: active ? 700 : 600,
    color: active ? T.accentInk : T.dim,
    background: active ? T.accent : 'transparent',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '5px',
    whiteSpace: 'nowrap'
  };
}

const FOOT: CSSProperties = {
  height: '40px',
  borderRadius: '10px',
  fontSize: '14px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '7px',
  whiteSpace: 'nowrap',
  flexShrink: 0
};

/** Cancel (or Back) at the foot of a modal. */
export function modalCancelStyle(T: Theme): CSSProperties {
  return {
    ...FOOT,
    padding: '0 18px',
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    fontWeight: 600,
    color: T.dim
  };
}

/** The button that commits a modal. While it can do nothing it ghosts the way Go live
 *  does (grammar rule 7): the slot keeps its footprint and gives up its colour. */
export function modalPrimaryStyle(T: Theme, enabled = true): CSSProperties {
  return {
    ...FOOT,
    padding: '0 20px',
    fontWeight: 700,
    background: enabled ? T.accent : T.panel2,
    color: enabled ? T.accentInk : T.faint,
    boxShadow: enabled ? 'none' : `inset 0 0 0 1px ${T.border}`,
    cursor: enabled ? 'pointer' : 'default'
  };
}
