import { RADIUS } from './scale';
import type { CSSProperties, JSX } from 'react';
import type { Theme } from '../../shared/theme';
import { queuedBadgeStyle, railBadgeStyle } from './railTint';

const DOT: CSSProperties = {
  width: '6px',
  height: '6px',
  borderRadius: RADIUS.round,
  background: 'currentColor',
  display: 'inline-block'
};

/** The red LIVE badge (rule 1). `chip` gives it a panel ground so it stays legible over a
 *  slide image or a hero card. */
export function LiveBadge({
  theme: T,
  chip = false,
  style
}: {
  theme: Theme;
  chip?: boolean;
  style?: CSSProperties;
}): JSX.Element {
  return (
    <span
      data-badge="live"
      style={{
        ...railBadgeStyle(T, true),
        flexShrink: 0,
        whiteSpace: 'nowrap',
        ...(chip ? { background: T.panel, padding: '3px 7px', borderRadius: RADIUS.sm } : {}),
        ...style
      }}
    >
      <span style={DOT} />
      LIVE
    </span>
  );
}

/** The one CUED badge: what Go live would put up. Quiet grey (`T.dim`) on every rail,
 *  schedule and library, in every track, so the only coloured state words are the red LIVE
 *  and the track-colour QUEUED. */
export function CuedBadge({ theme: T, style }: { theme: Theme; style?: CSSProperties }): JSX.Element {
  return (
    <span data-badge="cued" style={{ ...railBadgeStyle(T, false), flexShrink: 0, whiteSpace: 'nowrap', ...style }}>
      <span style={DOT} />
      CUED
    </span>
  );
}

/** QUEUED (decision 7): lined up behind what is live; Go live or a double click takes it. */
export function QueuedBadge({
  accent,
  ghost = false,
  label = 'QUEUED',
  style
}: {
  accent: string;
  ghost?: boolean;
  label?: string;
  style?: CSSProperties;
}): JSX.Element {
  return (
    <span data-badge="queued" style={{ ...queuedBadgeStyle(accent, ghost), ...style }}>
      {label}
    </span>
  );
}

/** Trailing marker for a schedule row: LIVE, else QUEUED, else CUED. */
export function RowStateMark({
  theme,
  accent,
  live,
  queued,
  current,
  style
}: {
  theme: Theme;
  accent: string;
  live: boolean;
  queued: boolean;
  current: boolean;
  style?: CSSProperties;
}): JSX.Element | null {
  if (live) return <LiveBadge theme={theme} style={style} />;
  if (queued) return <QueuedBadge accent={accent} style={style} />;
  if (current) return <CuedBadge theme={theme} style={style} />;
  return null;
}
