import { RADIUS } from './scale';
import type { CSSProperties } from 'react';
import type { Theme } from '../../shared/theme';
import { liveRing } from './railTint';

/** The one hero card on every page (docs/ux-grammar.md, rule 1): a panel that wears the
 * red ring only while what it previews is on the audience screen. */
export function heroCardStyle(T: Theme, live: boolean): CSSProperties {
  return {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
    borderRadius: RADIUS.xl,
    background: T.panel,
    boxShadow: live ? liveRing(T) : `inset 0 0 0 1px ${T.hairline}`
  };
}
