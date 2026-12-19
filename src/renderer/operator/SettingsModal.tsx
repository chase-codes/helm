import { RADIUS, TYPE } from './scale';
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
import { modalDoneStyle, modalFooterStyle, segBtnStyle, segWrapStyle, settingsBtnStyle } from './controls'
import { SettingsHead } from './SettingsHead'
import { SETTINGS_HINT, SETTINGS_TIP } from './settingsCopy'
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
  MessageIcon,
  SermonIcon,
  ShortcutsIcon,
  SongsIcon,
  ThemesIcon,
  WalkthroughIcon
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
  // The section showing when the dialog opens. A control that sends the operator here for
  // one thing (the translation picker's Install… row, the Message rail's + Import)
  // names its section; the header gear names none and gets the first.
  initialSection?: SettingsSection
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
  // Settings → Walkthrough. App closes Settings and starts the tour; `whatsNew` is absent
  // while no update has shipped one.
  onStartWalkthrough: () => void
  onStartTips: () => void
  onStartWhatsNew?: () => void
}

const SECTIONS = [
  { id: 'appearance', label: 'Appearance', Icon: ThemesIcon },
  { id: 'backups', label: 'Backups', Icon: BackupsIcon },
  { id: 'bibles', label: 'Bibles', Icon: SermonIcon },
  { id: 'displays', label: 'Displays', Icon: DisplayIcon },
  { id: 'message', label: 'Message', Icon: MessageIcon },
  { id: 'screenLook', label: 'Screen look', Icon: ScreenLookIcon },
  { id: 'shortcuts', label: 'Shortcuts', Icon: ShortcutsIcon },
  { id: 'songs', label: 'Songs', Icon: SongsIcon },
  { id: 'walkthrough', label: 'Walkthrough', Icon: WalkthroughIcon }
] as const
export type SettingsSection = (typeof SECTIONS)[number]['id']

const REMOVE_CONFIRM_MS = 4000

export function SettingsModal({
  open,
  onClose,
  initialSection = 'appearance',
  onBiblesChanged,
  onSongsImported,
  songSchedule,
  onSongScheduleChange,
  hotkeyOverrides,
  onHotkeyOverridesChange,
  family,
  setFamily,
  themeMode,
  setThemeMode,
  onStartWalkthrough,
  onStartTips,
  onStartWhatsNew
}: SettingsModalProps): JSX.Element | null {
  const T = useContext(ThemeCtx)
  // The parent only mounts this component while `open` is true (matching QuickAdd's
  // pattern), so this is belt-and-suspenders — but keep it since the prop is part of
  // the documented contract.
  const [section, setSection] = useState<SettingsSection>(initialSection)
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
    borderRadius: RADIUS.md,
    fontSize: TYPE.body,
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
  const rowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '12px 4px',
    borderBottom: `1px solid ${T.hairline}`
  }
  const abbrChipStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: TYPE.meta,
    fontWeight: 600,
    width: '42px',
    flexShrink: 0,
    color: T.dim
  }
  const nameStyle: CSSProperties = { flex: 1, fontSize: TYPE.body, fontWeight: 500, color: T.text }
  const bundledTagStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: TYPE.micro,
    letterSpacing: '0.08em',
    fontWeight: 700,
    color: T.dim,
    background: T.panel3,
    padding: '4px 8px',
    borderRadius: RADIUS.sm
  }
  const installedTagStyle: CSSProperties = {
    fontSize: TYPE.body,
    color: T.dim,
    whiteSpace: 'nowrap'
  }
  const pulseDotStyle: CSSProperties = {
    width: '7px',
    height: '7px',
    borderRadius: RADIUS.round,
    background: T.accent,
    animation: 'lecPulse 1.2s ease-in-out infinite'
  }
  const progressLabelStyle: CSSProperties = { fontSize: TYPE.body, color: T.dim }
  const errorLabelStyle: CSSProperties = { fontSize: TYPE.body, color: T.live, maxWidth: '220px' }
  // Grammar rule 11: the solid button is the one a section is there for (Install, Install
  // the tapes, + Import a song library); the rest are outlined, and red is an outline too.
  const ghostBtnStyle = (armed: boolean): CSSProperties => settingsBtnStyle(T, armed ? 'danger' : 'outline')
  const retryBtnStyle = settingsBtnStyle(T, 'danger')
  const installBtnStyle = settingsBtnStyle(T, 'solid')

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
          <button style={retryBtnStyle} title={SETTINGS_TIP.retryTapes} onClick={installMessageCorpus}>
            Retry
          </button>
        </>
      )
    }
    return (
      <button style={installBtnStyle} title={SETTINGS_TIP.installTapes} onClick={installMessageCorpus}>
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
            {confirmId === entry.id ? 'Really delete?' : 'Delete'}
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
      <ModalShell onClose={onClose} width="640px" maxWidth="96vw" height="560px" maxHeight="88vh" inWalkthrough>
        <div
          style={{
            padding: '16px 22px',
            borderBottom: `1px solid ${T.hairline}`,
            fontWeight: 700,
            fontSize: TYPE.heading
          }}
        >
          Settings
        </div>
        <div style={bodyStyle}>
          <div style={navStyle} data-tour="settings-nav">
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
          <div style={contentStyle} data-tour="settings-pane">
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
                <SettingsHead title="Bibles" hint={SETTINGS_HINT.bibles} />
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
                <SettingsHead title="Songs" hint={SETTINGS_HINT.songs} />
                <div>
                  <button
                    style={installBtnStyle}
                    title={SETTINGS_TIP.importSongs}
                    onClick={() => setSongImportOpen(true)}
                  >
                    + Import a song library
                  </button>
                </div>
                <SettingsHead sub title="Song schedule" hint={SETTINGS_HINT.songSchedule} />
                <div>
                  <div role="group" aria-label="Song schedule" style={segWrapStyle(T)}>
                    {[false, true].map((on) => (
                      <button
                        key={String(on)}
                        style={segBtnStyle(T, songSchedule === on)}
                        title={on ? SETTINGS_TIP.scheduleOn : SETTINGS_TIP.scheduleOff}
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
            {section === 'walkthrough' && (
              <>
                <SettingsHead title="Walkthrough" hint={SETTINGS_HINT.walkthrough} />
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button style={installBtnStyle} title={SETTINGS_TIP.walkthrough} onClick={onStartWalkthrough}>
                    Start the walkthrough
                  </button>
                  <button style={ghostBtnStyle(false)} title={SETTINGS_TIP.tips} onClick={onStartTips}>
                    See tips and tricks
                  </button>
                  {onStartWhatsNew && (
                    <button style={ghostBtnStyle(false)} title={SETTINGS_TIP.whatsNew} onClick={onStartWhatsNew}>
                      See what’s new
                    </button>
                  )}
                </div>
              </>
            )}
            {section === 'message' && (
              <>
                <SettingsHead title="Message" hint={SETTINGS_HINT.message} />
                <div style={rowStyle}>
                  <span style={nameStyle}>
                    {messageCount === null
                      ? 'Loading…'
                      : `${messageCount} tape${messageCount === 1 ? '' : 's'} in library`}
                  </span>
                  {renderMessageInstallStatus()}
                </div>
                <div style={{ marginTop: '14px' }}>
                  <button
                    style={ghostBtnStyle(false)}
                    title={SETTINGS_TIP.importTranscript}
                    onClick={() => setMessageImportOpen(true)}
                  >
                    + Import a transcript
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
        <div style={modalFooterStyle(T)}>
          <button style={modalDoneStyle(T)} onClick={onClose}>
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
