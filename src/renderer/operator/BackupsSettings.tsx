import { useContext, useEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { ThemeCtx } from './ThemeCtx'
import type { BackupInfo, BackupKind } from '../../shared/types'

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

  const titleStyle: CSSProperties = { fontSize: '15px', fontWeight: 700, marginBottom: '4px' }
  const hintStyle: CSSProperties = { fontSize: '12.5px', color: T.dim, lineHeight: 1.4, marginBottom: '16px' }
  const rowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '10px 4px',
    borderBottom: `1px solid ${T.hairline}`
  }
  const nameStyle: CSSProperties = { flex: 1, fontSize: '13.5px', fontWeight: 500, color: T.text }
  const metaStyle: CSSProperties = { fontSize: '12.5px', color: T.dim, whiteSpace: 'nowrap' }
  const btnStyle = (danger: boolean): CSSProperties => ({
    height: '30px',
    padding: '0 12px',
    borderRadius: '8px',
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${danger ? T.live + '66' : T.border}`,
    fontSize: '12.5px',
    fontWeight: 600,
    color: danger ? T.live : T.dim,
    whiteSpace: 'nowrap'
  })

  return (
    <>
      <div style={titleStyle}>Backups</div>
      <div style={hintStyle}>
        Helm copies its library (songs, schedules, settings, Bibles and tapes) once a day and
        before each update, and keeps the last few. Pictures, videos and decks on the Slides
        track are not in these copies. Restoring restarts Helm and puts the library back as it
        was then; the library in use now is kept as a backup, so a restore can be undone.
      </div>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
        <button style={btnStyle(false)} onClick={backUpNow} disabled={busy}>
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
          <button style={btnStyle(armed === b.file)} onClick={() => restore(b.file)}>
            {armed === b.file ? 'Really restore?' : 'Restore'}
          </button>
        </div>
      ))}
    </>
  )
}
