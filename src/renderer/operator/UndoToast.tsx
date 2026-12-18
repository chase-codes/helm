import { RADIUS, TYPE } from './scale';
import { useContext, type CSSProperties, type JSX } from 'react';
import { ThemeCtx } from './ThemeCtx';

export interface UndoToastProps {
  label: string;
  onUndo: () => void;
  /** The host track's colour — T.scripture on Sermon, T.message on Message, T.sermon on
   *  Slides. The link used to be hardcoded scripture-blue, so an undo offered by the
   *  Slides track wore the Bible track's colour (#92). Defaults to T.accent for surfaces
   *  that aren't a track, like pre-service. */
  accent?: string;
  /** The whole sentence, for an undo that is not a delete (a card editor closed without
   *  saving). When set, `label` is ignored. */
  message?: string;
}

/** Transient "Deleted <label>" bar with Undo. Track-agnostic: drop it into any list panel. */
export function UndoToast({ label, onUndo, accent, message }: UndoToastProps): JSX.Element {
  const T = useContext(ThemeCtx);
  const barStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    margin: '0 12px 12px',
    padding: '9px 11px',
    borderRadius: RADIUS.md,
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    flexShrink: 0
  };
  return (
    <div style={barStyle}>
      <span style={{ flex: 1, fontSize: TYPE.small, color: T.dim, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {message ?? `Deleted ${label}`}
      </span>
      <button style={{ fontSize: TYPE.small, fontWeight: 700, color: accent ?? T.accent, padding: '2px 4px' }} onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}
