import { RADIUS, TYPE } from './scale';
import type { CSSProperties } from 'react';
import type { Theme } from '../../shared/theme';

/**
 * The operator window's shared control looks: the segmented control and the two buttons
 * at the foot of a modal. Each used to be written out again in every file that needed one
 * (thirteen segmented controls, six footers), and the copies drifted in height, radius,
 * type size and what a disabled primary looked like. A new surface takes these instead of
 * deciding again; a look that has to change changes here.
 *
 * The rail's add chip and the secondary button under it live here too (grammar rule 6).
 *
 * Every type size and corner here is a step of the scale (`scale.ts`, grammar rule 12).
 *
 * Page-level switches (the Header tabs, TrackTabs, the Songs rail's Schedule / Library)
 * are a size up on purpose and keep their own geometry.
 */

/** `md` is the size for Settings and modals; `sm` for popovers and dense rows. */
export type SegSize = 'md' | 'sm';

const SEG = {
  md: { pad: '4px', gap: '4px', wrapRadius: RADIUS.lg, height: '30px', padX: '14px', radius: RADIUS.sm, font: TYPE.body },
  sm: { pad: '3px', gap: '3px', wrapRadius: RADIUS.md, height: '22px', padX: '9px', radius: RADIUS.sm, font: TYPE.small }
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
  borderRadius: RADIUS.lg,
  fontSize: TYPE.lead,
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

/** Done: the one button at the foot of a dialog that has nothing to commit, because what
 *  it shows is already saved (Settings, Song keys) or already finished (an import's last
 *  step, a notice). Always the word Done, never Close and never a lone ✕ in the header. It
 *  is quiet on purpose: the amber is kept for a button that writes something. */
export function modalDoneStyle(T: Theme): CSSProperties {
  return modalCancelStyle(T);
}

/** The foot of a panel dialog: one row, buttons to the right. A dialog whose foot carries
 *  more than buttons (a hint line, a delete on the left) adds to this, never rewrites it. */
export function modalFooterStyle(T: Theme): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: '10px',
    padding: '14px 22px',
    borderTop: `1px solid ${T.hairline}`,
    flexShrink: 0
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

/**
 * The add chip at the top of a rail (grammar rule 6): full width, one line, its label
 * centred, in the colour of the track it files to. A label that names what it will file
 * (`+ Add John 3:16`) can outgrow the rail, so the chip is a block, not a flex row: the
 * text clips with an ellipsis at the end instead of spilling out of both sides, and the
 * rail below never moves. Spacing above it belongs to the rail.
 */
export function railAddStyle(color: string): CSSProperties {
  return {
    display: 'block',
    width: '100%',
    height: '34px',
    padding: '0 10px',
    borderRadius: RADIUS.md,
    background: `${color}22`,
    color,
    fontSize: TYPE.body,
    fontWeight: 600,
    textAlign: 'center',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  };
}

/**
 * The secondary button under a rail's add chip (Message's `+ Import`): the chip's own
 * footprint with an outline in place of the track tint, so it reads as a button and as
 * the second choice. It carries no track colour: it files nothing to the list.
 */
export function railSecondaryStyle(T: Theme): CSSProperties {
  return {
    ...railAddStyle(T.dim),
    background: 'transparent',
    boxShadow: `inset 0 0 0 1px ${T.border}`
  };
}

/** `solid` does what a Settings section is for; `outline` is every other button there;
 *  `danger` is an outline that has turned red (an armed `Really delete?`, a `Retry`). */
export type SettingsBtnLook = 'solid' | 'outline' | 'danger';

const SETTINGS_BTN = {
  md: { height: '30px', radius: RADIUS.md, font: TYPE.body, padX: '12px' },
  sm: { height: '26px', radius: RADIUS.sm, font: TYPE.small, padX: '10px' }
} as const;

/**
 * A button inside Settings (grammar rule 11). A section has at most one solid button, the
 * amber one: the action the section is there for, which brings something into Helm
 * (`Install`, `Install the tapes`, `+ Import a song library`, `Back up now`). Everything
 * else is outlined: a second way to do the same thing, anything that takes away or turns
 * back (`Delete`, `Restore`, `Reset`), and utilities. Red is an outline too, never a fill.
 * A button that can do nothing ghosts in place, as the modal primary does. `sm` is for a
 * button inside a dense row or the section list's foot.
 */
export function settingsBtnStyle(
  T: Theme,
  look: SettingsBtnLook = 'outline',
  opts: { enabled?: boolean; size?: 'md' | 'sm' } = {}
): CSSProperties {
  const { enabled = true, size = 'md' } = opts;
  const s = SETTINGS_BTN[size];
  const solid = look === 'solid' && enabled;
  const danger = look === 'danger' && enabled;
  return {
    height: s.height,
    padding: `0 ${s.padX}`,
    borderRadius: s.radius,
    fontSize: s.font,
    fontWeight: solid ? 700 : 600,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '7px',
    whiteSpace: 'nowrap',
    flexShrink: 0,
    background: solid ? T.accent : T.panel2,
    color: solid ? T.accentInk : danger ? T.live : enabled ? T.dim : T.faint,
    boxShadow: solid ? 'none' : `inset 0 0 0 1px ${danger ? `${T.live}66` : T.border}`,
    cursor: enabled ? 'pointer' : 'default'
  };
}

/** A Settings section's title, and the title of a second part of one (`sub`), which
 *  stands clear of the controls above it. */
export function settingsTitleStyle(sub = false): CSSProperties {
  return { fontSize: TYPE.title, fontWeight: 700, margin: sub ? '26px 0 4px' : '0 0 4px' };
}

/** The quiet lines under a Settings title: two at most (`SETTINGS_HINT`). */
export function settingsHintStyle(T: Theme): CSSProperties {
  return { fontSize: TYPE.small, color: T.dim, lineHeight: 1.4, marginBottom: '16px' };
}
