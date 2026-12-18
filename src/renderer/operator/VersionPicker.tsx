import { RADIUS, TYPE } from './scale';
import { useState, type CSSProperties, type JSX } from 'react';
import type { Theme } from '../../shared/theme';
import type { BibleManifestEntry } from '../../shared/types';
import { Z_POPOVER, Z_POPOVER_SCRIM } from './zLayers';
import { MONO } from '../shared/fonts';
import { useEscapeToClose } from './useEscapeToClose';

export interface VersionPickerProps {
  theme: Theme;
  manifest: BibleManifestEntry[];
  versions: string[];
  onPick: (id: string) => void;
  onOpenSettings: () => void;
}

/** What a translation that is not installed says in the picker, and its tooltip. The row
 * opens Settings → Bibles; the ellipsis says there is one more step before anything installs. */
export const INSTALL_LABEL = 'Install…';
export const NOT_INSTALLED_TITLE = 'Not installed. Click to install it in Settings → Bibles';

/** Transport version button + popover: pick up to two installed translations to compare
 * side by side (hero + live output). One row per manifest entry (installed and not);
 * a translation that is not installed is quieter, says `Install…` where the others carry
 * their mark, and opens Settings → Bibles instead of picking. */
export function VersionPicker({ theme: T, manifest, versions, onPick, onOpenSettings }: VersionPickerProps): JSX.Element {
  const [open, setOpen] = useState(false);
  // The list is a popover the Sermon ladder cannot see: it closes itself on Escape so the
  // press never reaches the take-down rung.
  useEscapeToClose(open, () => setOpen(false));

  const abbrOf = (id: string): string => manifest.find((m) => m.id === id)?.abbr ?? id.toUpperCase();
  const versionLabel = versions.map(abbrOf).join(' + ');

  const versionBtnStyle: CSSProperties = {
    height: '46px',
    padding: '0 14px',
    borderRadius: RADIUS.lg,
    background: 'transparent',
    whiteSpace: 'nowrap',
    flexShrink: 0,
    boxShadow: `inset 0 0 0 1px ${versions.length > 1 || open ? T.scripture + '66' : T.border}`,
    fontSize: TYPE.body,
    fontWeight: 600,
    color: versions.length > 1 ? T.scripture : T.dim,
    display: 'flex',
    alignItems: 'center'
  };
  const verPopStyle: CSSProperties = {
    position: 'absolute',
    bottom: '46px',
    right: 0,
    zIndex: Z_POPOVER,
    // Wide enough for the longest name beside `Install…` at the body size.
    width: '306px',
    background: T.panel3,
    borderRadius: RADIUS.lg,
    padding: '10px 8px 8px',
    boxShadow: T.floatShadow
  };
  const rowStyle = (sel: boolean): CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    width: '100%',
    padding: '9px 9px',
    borderRadius: RADIUS.md,
    cursor: 'pointer',
    background: sel ? `${T.scripture}18` : 'transparent',
    marginBottom: '2px'
  });
  // A translation that is not installed keeps its place in the list but steps back to
  // faint, so the installed ones read first and its `Install…` is the loudest thing on it.
  const abbrStyle = (installed: boolean, sel: boolean): CSSProperties => ({
    fontFamily: MONO,
    fontSize: TYPE.meta,
    width: '38px',
    flexShrink: 0,
    fontWeight: 600,
    color: sel ? T.scripture : installed ? T.dim : T.faint,
    textAlign: 'left'
  });
  const nameStyle = (installed: boolean, sel: boolean): CSSProperties => ({
    flex: 1,
    minWidth: 0,
    fontSize: TYPE.body,
    fontWeight: 500,
    color: sel ? T.text : installed ? T.dim : T.faint,
    textAlign: 'left',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  });
  const markStyle = (sel: boolean): CSSProperties => ({
    fontFamily: MONO,
    fontSize: TYPE.micro,
    letterSpacing: '0.06em',
    fontWeight: 600,
    color: sel ? T.scripture : T.faint,
    flexShrink: 0,
    whiteSpace: 'nowrap'
  });
  // `Install…` is something the row does, not a state it is in, so it is written as a
  // control (sentence case, the body face) and not as a PRIMARY / COMPARE tag.
  const installStyle: CSSProperties = {
    fontSize: TYPE.small,
    fontWeight: 600,
    color: T.dim,
    flexShrink: 0,
    whiteSpace: 'nowrap'
  };

  // Installed rows toggle selection via pickVersion; the others close the popover and
  // open Settings on its Bibles section, where the install runs.
  const handleRowClick = (entry: BibleManifestEntry): void => {
    if (entry.installed) {
      onPick(entry.id);
      return;
    }
    setOpen(false);
    onOpenSettings();
  };

  return (
    <div style={{ position: 'relative' }} data-tour="translations">
      <button style={versionBtnStyle} onClick={() => setOpen((o) => !o)} title="Choose translations">
        <span>{versionLabel}</span>
        <span style={{ fontSize: TYPE.micro, marginLeft: '6px', opacity: 0.7 }}>▲</span>
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: Z_POPOVER_SCRIM }} onClick={() => setOpen(false)} />
          <div style={verPopStyle}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 9px 8px' }}>
              <span style={{ fontSize: TYPE.caps, letterSpacing: '0.1em', fontWeight: 600, color: T.faint }}>TRANSLATIONS</span>
              <span style={{ fontSize: TYPE.meta, color: T.faint }}>Pick two to compare</span>
            </div>
            {manifest.map((entry) => {
              const idx = versions.indexOf(entry.id);
              const sel = idx >= 0;
              const mark = sel ? (idx === 0 ? '● PRIMARY' : '◧ COMPARE') : '';
              const title = entry.installed
                ? sel
                  ? versions.length > 1
                    ? 'Click to stop showing this translation'
                    : 'The only translation shown; pick another to compare'
                  : 'Click to show; two at once appear side by side'
                : NOT_INSTALLED_TITLE;
              return (
                <button key={entry.id} style={rowStyle(sel)} onClick={() => handleRowClick(entry)} title={title}>
                  <span style={abbrStyle(entry.installed, sel)}>{entry.abbr}</span>
                  <span style={nameStyle(entry.installed, sel)}>{entry.name}</span>
                  {entry.installed ? <span style={markStyle(sel)}>{mark}</span> : <span style={installStyle}>{INSTALL_LABEL}</span>}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
