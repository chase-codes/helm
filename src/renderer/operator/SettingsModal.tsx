import {
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX
} from 'react'
import { ThemeCtx } from './ThemeCtx'
import { ModalShell } from './ModalShell'
import { MessageImport } from './MessageImport'
import { SongImport } from './SongImport'
import { useEscapeToClose } from './useEscapeToClose'
import { DisplaysSettings } from './DisplaysSettings'
import { FadeSettings } from './FadeSettings'
import { ShortcutsSettings } from './ShortcutsSettings'
import { AppearanceSettings } from './AppearanceSettings'
import { ScreenLookSettings } from './ScreenLookSettings'
import { UpdateFooter } from './UpdateFooter'
import { BackupsSettings } from './BackupsSettings'
import {
  BackupsIcon,
  DisplayIcon,
  ScreenLookIcon,
  ImportIcon,
  MessageIcon,
  SermonIcon,
  ShortcutsIcon,
  SongsIcon,
  ThemesIcon
} from '../shared/icons'
import type {
  BibleInstallProgress,
  BibleManifestEntry,
  MessageInstallProgress,
  MessageMeta
} from '../../shared/types'
import type { HotkeyOverrides } from '../../shared/hotkeys/actions'
import type { ThemeFamily, ThemeMode } from '../../shared/theme'
import { MONO } from '../shared/fonts'

export interface SettingsModalProps {
  open: boolean
  onClose: () => void
  // Uninstall has no IPC progress broadcast to piggyback on the way install's
  // downloading/installing/done phases do — App bumps a revision counter it passes to
  // SermonMode so any mounted instance refetches the manifest, without this component
  // reaching into SermonMode directly.
  onBiblesChanged: () => void
  // Same App-mediated shape for songs: an import run from Settings → Songs lands in a library
  // SongsMode already holds in memory, so App bumps a revision SongsMode refreshes on.
  onSongsImported: () => void
  // The song schedule switch (Settings → Songs). App owns the value; off by default.
  songSchedule: boolean
  onSongScheduleChange: (on: boolean) => void
  hotkeyOverrides: HotkeyOverrides
  onHotkeyOverridesChange: (next: HotkeyOverrides) => void
  family: ThemeFamily
  setFamily: (f: ThemeFamily) => void
  themeMode: ThemeMode
  setThemeMode: (m: ThemeMode) => void
}

const SECTIONS = [
  { id: 'appearance', label: 'Appearance', Icon: ThemesIcon },
  { id: 'backups', label: 'Backups', Icon: BackupsIcon },
  { id: 'bibles', label: 'Bibles', Icon: SermonIcon },
  { id: 'displays', label: 'Displays', Icon: DisplayIcon },
  { id: 'screenLook', label: 'Screen look', Icon: ScreenLookIcon },
  { id: 'shortcuts', label: 'Shortcuts', Icon: ShortcutsIcon },
  { id: 'songs', label: 'Songs', Icon: SongsIcon },
  { id: 'message', label: 'Message', Icon: MessageIcon }
] as const
type SettingsSection = (typeof SECTIONS)[number]['id']

const REMOVE_CONFIRM_MS = 4000

export function SettingsModal({
  open,
  onClose,
  onBiblesChanged,
  onSongsImported,
  songSchedule,
  onSongScheduleChange,
  hotkeyOverrides,
  onHotkeyOverridesChange,
  family,
  setFamily,
  themeMode,
  setThemeMode
}: SettingsModalProps): JSX.Element | null {
  const T = useContext(ThemeCtx)
  // The parent only mounts this component while `open` is true (matching QuickAdd's
  // pattern), so this is belt-and-suspenders — but keep it since the prop is part of
  // the documented contract.
  const [section, setSection] = useState<SettingsSection>('appearance')
  const [manifest, setManifest] = useState<BibleManifestEntry[]>([])
  // Per-id transient install state, driven entirely by bibles.onProgress broadcasts —
  // never set optimistically on click, so what's on screen always matches what main
  // actually reported. Cleared for an id once its `done` broadcast has been folded into
  // a fresh manifest fetch; kept on `error` so the message + Retry stay visible.
  const [progress, setProgress] = useState<Record<string, BibleInstallProgress>>({})
  // Two-step remove confirm: first click arms this id for `REMOVE_CONFIRM_MS`, second
  // click (while armed) actually uninstalls. Any other interaction just lets the timer
  // lapse back to the plain Remove button.
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Mirrors the mount-effect's local `live` guard below, but exposed via ref so
  // handleRemoveClick's uninstall promise (fired from a click, outside the effect) can
  // check it the same way.
  const liveRef = useRef(true)

  // Message section: unlike bibles (many installable translations, one row each), the tapes
  // install as one library, so its progress is one value, not a per-id map.
  const [messageCount, setMessageCount] = useState<number | null>(null)
  const [messageProgress, setMessageProgress] = useState<MessageInstallProgress | null>(null)
  const [messageImportOpen, setMessageImportOpen] = useState(false)

  // Songs section: the song import wizard's home once the library has songs (an empty
  // library offers it from the Songs rail instead). It stacks over this modal, so it needs
  // the two guards SongsMode gives its own copy: Escape closes the wizard and never reaches
  // App's dispatcher (which would close Settings and unmount the wizard with it), and while
  // a commit runs Escape is swallowed, because the wizard holds the only record of which
  // songs failed to read. SongImport's `dismissible` covers the overlay and Cancel.
  const [songImportOpen, setSongImportOpen] = useState(false)
  const [songImportInFlight, setSongImportInFlight] = useState(false)
  useEscapeToClose(songImportOpen, () => {
    if (!songImportInFlight) setSongImportOpen(false)
  })

  const clearConfirmTimer = (): void => {
    if (confirmTimerRef.current !== null) {
      clearTimeout(confirmTimerRef.current)
      confirmTimerRef.current = null
    }
  }

  // Initial manifest fetch and the live progress subscription. Runs once per mount —
  // since the parent conditionally mounts this component on `open`, that's once per
  // open, matching QuickAdd's fresh-state-per-open contract.
  useEffect(() => {
    let live = true
    void window.helm.bibles
      .manifest()
      .then((m) => {
        if (live) setManifest(m)
      })
      .catch(console.error)
    const offProgress = window.helm.bibles.onProgress((p) => {
      if (!live) return
      setProgress((prev) => ({ ...prev, [p.id]: p }))
      if (p.phase === 'done') {
        void window.helm.bibles
          .manifest()
          .then((m) => {
            if (!live) return
            setManifest(m)
            setProgress((prev) => {
              const next = { ...prev }
              delete next[p.id]
              return next
            })
          })
          .catch(console.error)
      }
    })
    void window.helm.message
      .list()
      .then((list) => {
        if (live) setMessageCount(list.length)
      })
      .catch(console.error)
    const offMessageProgress = window.helm.message.onInstallProgress((p) => {
      if (!live) return
      setMessageProgress(p)
      if (p.phase === 'done' || p.phase === 'error') {
        void window.helm.message
          .list()
          .then((list) => {
            if (live) setMessageCount(list.length)
          })
          .catch(console.error)
      }
    })
    return () => {
      live = false
      liveRef.current = false
      offProgress()
      offMessageProgress()
      clearConfirmTimer()
    }
  }, [])

  if (!open) return null

  const install = (id: string): void => {
    window.helm.bibles.install(id)
  }

  const handleRemoveClick = (id: string): void => {
    if (confirmId === id) {
      clearConfirmTimer()
      setConfirmId(null)
      window.helm.bibles
        .uninstall(id)
        .then((m) => {
          if (liveRef.current) setManifest(m)
          // Uninstall (unlike install) has no IPC progress broadcast to piggyback on —
          // tell App to bump biblesRevision so any mounted SermonMode refetches and
          // drops the id from its compare selection. Fired regardless of this modal's
          // mount state: App/SermonMode outlive it, so the notification should still land
          // even if the modal was closed mid-uninstall.
          onBiblesChanged()
        })
        .catch(console.error)
      return
    }
    clearConfirmTimer()
    setConfirmId(id)
    confirmTimerRef.current = setTimeout(() => {
      setConfirmId(null)
      confirmTimerRef.current = null
    }, REMOVE_CONFIRM_MS)
  }

  const bodyStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex' }
  const navStyle: CSSProperties = {
    width: '158px',
    flexShrink: 0,
    padding: '14px 10px',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    borderRight: `1px solid ${T.hairline}`,
    background: T.panel2
  }
  const navItemStyle = (active: boolean): CSSProperties => ({
    height: '34px',
    padding: '0 12px',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: active ? 700 : 600,
    color: active ? T.text : T.dim,
    background: active ? T.panel3 : 'transparent',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center'
  })
  const contentStyle: CSSProperties = {
    flex: 1,
    minWidth: 0,
    overflowY: 'auto',
    padding: '18px 22px'
  }
  const sectionTitleStyle: CSSProperties = {
    fontSize: '15px',
    fontWeight: 700,
    marginBottom: '4px'
  }
  const sectionHintStyle: CSSProperties = {
    fontSize: '12.5px',
    color: T.dim,
    lineHeight: 1.4,
    marginBottom: '16px'
  }
  const rowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '12px 4px',
    borderBottom: `1px solid ${T.hairline}`
  }
  const abbrChipStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: '11px',
    fontWeight: 600,
    width: '42px',
    flexShrink: 0,
    color: T.dim
  }
  const nameStyle: CSSProperties = { flex: 1, fontSize: '13.5px', fontWeight: 500, color: T.text }
  const bundledTagStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: '9.5px',
    letterSpacing: '0.08em',
    fontWeight: 700,
    color: T.dim,
    background: T.panel3,
    padding: '4px 8px',
    borderRadius: '6px'
  }
  const installedTagStyle: CSSProperties = {
    fontSize: '12.5px',
    color: T.dim,
    whiteSpace: 'nowrap'
  }
  const pulseDotStyle: CSSProperties = {
    width: '7px',
    height: '7px',
    borderRadius: '50%',
    background: T.accent,
    animation: 'lecPulse 1.2s ease-in-out infinite'
  }
  const progressLabelStyle: CSSProperties = { fontSize: '12.5px', color: T.dim }
  const errorLabelStyle: CSSProperties = { fontSize: '12.5px', color: T.live, maxWidth: '220px' }
  const ghostBtnStyle = (armed: boolean): CSSProperties => ({
    height: '30px',
    padding: '0 12px',
    borderRadius: '8px',
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${armed ? T.live + '66' : T.border}`,
    fontSize: '12.5px',
    fontWeight: 600,
    color: armed ? T.live : T.dim,
    whiteSpace: 'nowrap'
  })
  const retryBtnStyle: CSSProperties = {
    height: '30px',
    padding: '0 12px',
    borderRadius: '8px',
    background: 'transparent',
    boxShadow: `inset 0 0 0 1px ${T.live}55`,
    fontSize: '12.5px',
    fontWeight: 600,
    color: T.live,
    whiteSpace: 'nowrap'
  }
  const installBtnStyle: CSSProperties = {
    height: '30px',
    padding: '0 14px',
    borderRadius: '8px',
    background: T.accent,
    color: T.accentInk,
    fontWeight: 700,
    fontSize: '12.5px',
    whiteSpace: 'nowrap'
  }
  const footerStyle: CSSProperties = {
    display: 'flex',
    justifyContent: 'flex-end',
    padding: '14px 22px',
    borderTop: `1px solid ${T.hairline}`
  }
  const doneBtnStyle: CSSProperties = {
    height: '38px',
    padding: '0 18px',
    borderRadius: '10px',
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    fontSize: '13.5px',
    fontWeight: 600,
    color: T.dim
  }

  const installMessageCorpus = (): void => {
    window.helm.message.installCorpus()
  }

  const renderMessageInstallStatus = (): JSX.Element => {
    if (
      messageProgress &&
      (messageProgress.phase === 'downloading' || messageProgress.phase === 'installing')
    ) {
      const label =
        messageProgress.phase === 'downloading'
          ? 'Reading the sermon list…'
          : messageProgress.total
            ? `Installing ${messageProgress.count ?? 0}/${messageProgress.total}…`
            : 'Installing…'
      return (
        <>
          <span style={pulseDotStyle} />
          <span style={progressLabelStyle}>{label}</span>
        </>
      )
    }
    if (messageProgress && messageProgress.phase === 'error') {
      return (
        <>
          <span style={errorLabelStyle}>{messageProgress.error ?? 'Install failed'}</span>
          <button style={retryBtnStyle} onClick={installMessageCorpus}>
            Retry
          </button>
        </>
      )
    }
    return (
      <button style={installBtnStyle} onClick={installMessageCorpus}>
        Install the tapes
      </button>
    )
  }

  const renderStatus = (entry: BibleManifestEntry): JSX.Element => {
    if (entry.bundled) {
      return <span style={bundledTagStyle}>BUNDLED</span>
    }
    const p = progress[entry.id]
    if (p && (p.phase === 'downloading' || p.phase === 'installing')) {
      return (
        <>
          <span style={pulseDotStyle} />
          <span style={progressLabelStyle}>
            {p.phase === 'downloading' ? 'Downloading…' : 'Installing…'}
          </span>
        </>
      )
    }
    if (p && p.phase === 'error') {
      return (
        <>
          <span style={errorLabelStyle}>{p.error ?? 'Install failed'}</span>
          <button style={retryBtnStyle} onClick={() => install(entry.id)}>
            Retry
          </button>
        </>
      )
    }
    if (entry.installed) {
      return (
        <>
          <span style={installedTagStyle}>Installed ✓</span>
          <button
            style={ghostBtnStyle(confirmId === entry.id)}
            onClick={() => handleRemoveClick(entry.id)}
          >
            {confirmId === entry.id ? 'Remove — sure?' : 'Remove'}
          </button>
        </>
      )
    }
    return (
      <button style={installBtnStyle} onClick={() => install(entry.id)}>
        Install
      </button>
    )
  }

  return (
    <>
      {/* A fixed frame (grammar rule 5): the sections differ a lot in length, and a modal
          sized to its content moves the section list and Done under the cursor on every
          switch. The content pane scrolls instead. */}
      <ModalShell onClose={onClose} width="640px" maxWidth="96vw" height="560px" maxHeight="88vh">
        <div
          style={{
            padding: '16px 22px',
            borderBottom: `1px solid ${T.hairline}`,
            fontWeight: 700,
            fontSize: '18px'
          }}
        >
          Settings
        </div>
        <div style={bodyStyle}>
          <div style={navStyle}>
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                style={{ ...navItemStyle(section === s.id), gap: '8px' }}
                onClick={() => setSection(s.id)}
              >
                <s.Icon size={15} />
                {s.label}
              </button>
            ))}
            <UpdateFooter />
          </div>
          <div style={contentStyle}>
            {section === 'appearance' && (
              <AppearanceSettings
                family={family}
                onFamilyChange={setFamily}
                themeMode={themeMode}
                onModeChange={setThemeMode}
              />
            )}
            {section === 'displays' && (
              <>
                <DisplaysSettings />
                <FadeSettings />
              </>
            )}
            {section === 'screenLook' && <ScreenLookSettings />}
            {section === 'backups' && <BackupsSettings />}
            {section === 'shortcuts' && (
              <ShortcutsSettings overrides={hotkeyOverrides} onChange={onHotkeyOverridesChange} />
            )}
            {section === 'bibles' && (
              <>
                <div style={sectionTitleStyle}>Bibles</div>
                <div style={sectionHintStyle}>
                  Installed translations appear in the sermon-mode compare picker. KJV ships with
                  Helm and can&rsquo;t be removed.
                </div>
                <div>
                  {manifest.map((entry) => (
                    <div key={entry.id} style={rowStyle}>
                      <span style={abbrChipStyle}>{entry.abbr}</span>
                      <span style={nameStyle}>{entry.name}</span>
                      {renderStatus(entry)}
                    </div>
                  ))}
                </div>
              </>
            )}
            {section === 'songs' && (
              <>
                <div style={sectionTitleStyle}>Songs</div>
                <div style={sectionHintStyle}>
                  Bring your song library over from another program, such as EasyWorship. You
                  review the songs before anything is added, and a song already in Helm is
                  never added twice.
                </div>
                <div>
                  <button style={ghostBtnStyle(false)} onClick={() => setSongImportOpen(true)}>
                    + Import a song library
                  </button>
                </div>
                <div style={{ ...sectionTitleStyle, marginTop: '26px' }}>Song schedule</div>
                <div style={sectionHintStyle}>
                  Line up this Sunday&rsquo;s songs ahead of time and run the song service from
                  that list. The Songs page gets two tabs, Schedule and Library, and every
                  library song gets a <b>+</b> to add it. Turn it off and the page goes back to
                  the library alone; the schedule is kept.
                </div>
                <div>
                  <div
                    role="group"
                    aria-label="Song schedule"
                    style={{ display: 'inline-flex', gap: '4px', background: T.panel2, padding: '4px', borderRadius: '10px' }}
                  >
                    {[false, true].map((on) => (
                      <button
                        key={String(on)}
                        // The Appearance section's segmented control, value for value.
                        style={{
                          padding: '7px 16px',
                          borderRadius: '7px',
                          fontSize: '13px',
                          fontWeight: songSchedule === on ? 700 : 600,
                          color: songSchedule === on ? T.accentInk : T.dim,
                          background: songSchedule === on ? T.accent : 'transparent'
                        }}
                        aria-pressed={songSchedule === on}
                        onClick={() => onSongScheduleChange(on)}
                      >
                        {on ? 'On' : 'Off'}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {section === 'message' && (
              <>
                <div style={sectionTitleStyle}>Message</div>
                <div style={sectionHintStyle}>
                  Install the tapes to download every sermon transcript from Voice of God
                  Recordings (branham.org) into the library, about 1,200 tapes. It takes a while.
                  If it stops, Retry picks up where it stopped, and tapes already in the library
                  are skipped.
                </div>
                <div style={rowStyle}>
                  <span style={nameStyle}>
                    {messageCount === null
                      ? 'Loading…'
                      : `${messageCount} tape${messageCount === 1 ? '' : 's'} in library`}
                  </span>
                  {renderMessageInstallStatus()}
                </div>
                <div style={sectionHintStyle}>
                  Or import one transcript file by hand and review it before it&rsquo;s added.
                </div>
                <div>
                  <button
                    style={{ ...ghostBtnStyle(false), display: 'inline-flex', alignItems: 'center', gap: '7px' }}
                    onClick={() => setMessageImportOpen(true)}
                  >
                    <ImportIcon size={14} /> Import file…
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
        <div style={footerStyle}>
          <button style={doneBtnStyle} onClick={onClose}>
            Done
          </button>
        </div>
      </ModalShell>
      {songImportOpen && (
        <SongImport
          open={songImportOpen}
          onClose={() => setSongImportOpen(false)}
          onImported={onSongsImported}
          onImportingChange={setSongImportInFlight}
        />
      )}
      {messageImportOpen && (
        <MessageImport
          open={messageImportOpen}
          onClose={() => setMessageImportOpen(false)}
          onSaved={(list: MessageMeta[]) => setMessageCount(list.length)}
        />
      )}
    </>
  )
}
