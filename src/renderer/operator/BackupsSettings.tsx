import { TYPE } from './scale';
import { useContext, useEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { ThemeCtx } from './ThemeCtx'
import type { BackupInfo, BackupKind } from '../../shared/types'
import { settingsBtnStyle, settingsHintStyle } from './controls'
import { SettingsHead } from './SettingsHead'
import { SETTINGS_HINT, SETTINGS_TIP } from './settingsCopy'

const CONFIRM_MS = 4000

const KIND_LABEL: Record<BackupKind, string> = {
  daily: 'Daily',
  update: 'Before update',
  manual: 'Backed up by hand',
  restore: 'Before restore',
  damaged: 'Damaged'
}

function when(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}

function size(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`
}

/** Settings › Backups: copies of the library main keeps (src/main/dbBackup.ts), a way to
 *  make one now, and a restore. A restore restarts Helm, and the library in use is kept as
 *  a backup first, so a wrong restore is undone by restoring that one. */
export function BackupsSettings(): JSX.Element {
  const T = useContext(ThemeCtx)
  const [list, setList] = useState<BackupInfo[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [armed, setArmed] = useState<string | null>(null)
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let live = true
    window.helm.backups
      .list()
      .then((l) => live && setList(l))
      .catch((err) => live && setError(String(err?.message ?? err)))
    return () => {
      live = false
      if (armTimer.current) clearTimeout(armTimer.current)
    }
  }, [])

  const backUpNow = (): void => {
    setBusy(true)
    setError(null)
    window.helm.backups
      .now()
      .then(setList)
      .catch((err) => setError(`Backup failed: ${String(err?.message ?? err)}`))
      .finally(() => setBusy(false))
  }

  // Two clicks, like Delete from library: the first arms the row, the second restores.
  const restore = (file: string): void => {
    if (armed !== file) {
      setArmed(file)
      if (armTimer.current) clearTimeout(armTimer.current)
      armTimer.current = setTimeout(() => setArmed(null), CONFIRM_MS)
      return
    }
    window.helm.backups.restore(file).catch((err) => setError(`Restore failed: ${String(err?.message ?? err)}`))
  }

  const hintStyle = settingsHintStyle(T)
  const rowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '10px 4px',
    borderBottom: `1px solid ${T.hairline}`
  }
  const nameStyle: CSSProperties = { flex: 1, fontSize: TYPE.body, fontWeight: 500, color: T.text }
  const metaStyle: CSSProperties = { fontSize: TYPE.body, color: T.dim, whiteSpace: 'nowrap' }
  // Grammar rule 11: Back up now is what this section is for, so it is the solid one;
  // Restore turns something back, so it is outlined, and red only once armed.
  const btnStyle = (danger: boolean): CSSProperties => settingsBtnStyle(T, danger ? 'danger' : 'outline')
  // Wide enough for either label, so the folder button beside it never moves (rule 5).
  const backUpStyle: CSSProperties = { ...settingsBtnStyle(T, 'solid', { enabled: !busy }), minWidth: '112px' }

  return (
    <>
      <SettingsHead title="Backups" hint={SETTINGS_HINT.backups} />
      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
        <button style={backUpStyle} title={SETTINGS_TIP.backUpNow} onClick={backUpNow} disabled={busy}>
          {busy ? 'Backing up…' : 'Back up now'}
        </button>
        <button style={btnStyle(false)} onClick={() => window.helm.backups.openFolder()}>
          Open backups folder
        </button>
      </div>
      {error && <div style={{ ...metaStyle, color: T.live, whiteSpace: 'normal', marginBottom: '8px' }}>{error}</div>}
      {list === null && !error && <div style={metaStyle}>Loading…</div>}
      {list !== null && list.length === 0 && (
        <div style={hintStyle}>No backups yet. The first one is made a few seconds after Helm opens.</div>
      )}
      {list?.map((b) => (
        <div key={b.file} style={rowStyle}>
          <span style={nameStyle}>{when(b.at)}</span>
          <span style={metaStyle}>
            {KIND_LABEL[b.kind]} · {size(b.bytes)}
          </span>
          <button style={btnStyle(armed === b.file)} title={SETTINGS_TIP.restore} onClick={() => restore(b.file)}>
            {armed === b.file ? 'Really restore?' : 'Restore'}
          </button>
        </div>
      ))}
    </>
  )
}
