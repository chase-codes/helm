// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsModal, type SettingsSection } from './SettingsModal'
import { ThemeCtx } from './ThemeCtx'
import { themeFor } from '../../shared/theme'
import type { SongImportResult } from '../../shared/types'

afterEach(cleanup)

// SettingsModal talks to window.helm on mount (bibles manifest + message list,
// plus both progress subscriptions) — stub just that surface, plus the song import wizard's.
const songImport = {
  sources: vi.fn(),
  scan: vi.fn(),
  commit: vi.fn(),
  onProgress: vi.fn()
}
beforeEach(() => {
  songImport.sources.mockReset().mockResolvedValue([{ id: 'easyworship', label: 'EasyWorship' }])
  songImport.scan.mockReset().mockResolvedValue({ token: 'tok', rows: [{ title: 'New Song', author: '', stanzas: 1, status: 'new' }] })
  songImport.commit.mockReset()
  songImport.onProgress.mockReset().mockReturnValue(() => {})
  ;(window as unknown as { helm: unknown }).helm = {
    bibles: {
      manifest: vi.fn().mockResolvedValue([]),
      onProgress: vi.fn().mockReturnValue(() => {}),
      install: vi.fn(),
      uninstall: vi.fn()
    },
    message: {
      list: vi.fn().mockResolvedValue([]),
      onInstallProgress: vi.fn().mockReturnValue(() => {}),
      installCorpus: vi.fn()
    },
    updates: {
      getStatus: vi.fn().mockResolvedValue({ state: 'idle', version: null }),
      check: vi.fn().mockResolvedValue(undefined),
      install: vi.fn().mockResolvedValue(true),
      onStatus: vi.fn().mockReturnValue(() => {})
    },
    displays: {
      get: vi.fn().mockResolvedValue({ outputs: 0, displays: [], released: false }),
      onStatus: vi.fn().mockReturnValue(() => {})
    },
    app: {
      version: vi.fn().mockResolvedValue('0.3.0')
    },
    settings: {
      get: vi.fn((_key: string, fallback: unknown) => Promise.resolve(fallback)),
      set: vi.fn()
    },
    songImport
  }
})

function renderModal({
  initialSection,
  onClose = () => {},
  onSongsImported = () => {},
  songSchedule = false,
  onSongScheduleChange = () => {},
  onStartWalkthrough = () => {},
  onStartTips = () => {},
  onStartWhatsNew
}: {
  onStartWalkthrough?: () => void
  onStartTips?: () => void
  onStartWhatsNew?: () => void
  initialSection?: SettingsSection
  onClose?: () => void
  onSongsImported?: () => void
  songSchedule?: boolean
  onSongScheduleChange?: (on: boolean) => void
} = {}): void {
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <SettingsModal
        open
        onClose={onClose}
        initialSection={initialSection}
        onBiblesChanged={() => {}}
        onSongsImported={onSongsImported}
        songSchedule={songSchedule}
        onSongScheduleChange={onSongScheduleChange}
        hotkeyOverrides={{}}
        onHotkeyOverridesChange={() => {}}
        family="classic"
        setFamily={() => {}}
        themeMode="dark"
        setThemeMode={() => {}}
        onStartWalkthrough={onStartWalkthrough}
        onStartTips={onStartTips}
        onStartWhatsNew={onStartWhatsNew}
      />
    </ThemeCtx.Provider>
  )
}

describe('SettingsModal nav', () => {
  it('renders an icon in every nav item', () => {
    renderModal()
    for (const label of ['Appearance', 'Bibles', 'Displays', 'Shortcuts', 'Songs', 'Message']) {
      const btn = screen.getByRole('button', { name: label })
      expect(btn.querySelector('svg'), `${label} nav item should contain an icon`).toBeTruthy()
    }
  })

  it('opens at the top unless the caller names a section', async () => {
    renderModal()
    await act(async () => {})
    expect(screen.queryByText(/Installed translations appear/)).toBeNull()
    cleanup()
    // The translation picker's Install… row sends the operator straight to Bibles.
    renderModal({ initialSection: 'bibles' })
    await act(async () => {})
    expect(screen.getByText(/Installed translations appear/)).toBeTruthy()
  })

  it('renders the update footer at the bottom of the nav', async () => {
    renderModal()
    await act(async () => {})
    expect(screen.getByText('Helm 0.3.0')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Check for updates' })).toBeTruthy()
  })
})

// #5: song import moved off the Songs rail into Settings → Songs. The wizard stacks over this
// modal, so Escape has to back out one layer at a time (grammar rule 9) and never close
// Settings, and with it the wizard, while a commit is running.
describe('SettingsModal: Songs', () => {
  // Stands in for App's document-level dispatcher, whose Escape closes Settings.
  const appEscape = vi.fn()
  const onAppKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') appEscape()
  }
  beforeEach(() => {
    appEscape.mockReset()
    document.addEventListener('keydown', onAppKey)
  })
  afterEach(() => document.removeEventListener('keydown', onAppKey))
  const escape = (): void => {
    fireEvent.keyDown(document.body, { key: 'Escape' })
  }

  const openWizard = async (): Promise<void> => {
    fireEvent.click(screen.getByRole('button', { name: 'Songs' }))
    fireEvent.click(screen.getByRole('button', { name: '+ Import a song library' }))
    expect(await screen.findByText('Import songs')).toBeTruthy()
  }

  it('opens the import wizard from the Songs section', async () => {
    renderModal()
    await openWizard()
    expect(await screen.findByText('EasyWorship')).toBeTruthy()
  })

  it('Escape closes the wizard first and leaves Settings open; the next press reaches App', async () => {
    const onClose = vi.fn()
    renderModal({ onClose })
    await openWizard()

    escape()
    expect(screen.queryByText('Import songs')).toBeNull()
    expect(appEscape).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByText('Settings')).toBeTruthy()

    escape()
    expect(appEscape).toHaveBeenCalledTimes(1)
  })

  it('swallows Escape while a commit is in flight, then closes once it settles', async () => {
    let resolveCommit: (r: SongImportResult) => void = () => {}
    songImport.commit.mockImplementation(
      () =>
        new Promise<SongImportResult>((resolve) => {
          resolveCommit = resolve
        })
    )
    const onSongsImported = vi.fn()
    renderModal({ onSongsImported })
    await openWizard()
    fireEvent.click(await screen.findByText('EasyWorship'))
    fireEvent.click(await screen.findByText(/Import 1 song/))
    await screen.findByText(/Importing…/)
    // The in-flight flag reaches this modal through the wizard's passive effect.
    await act(async () => {})

    escape()
    expect(screen.getByText(/Importing…/)).toBeTruthy()
    expect(appEscape).not.toHaveBeenCalled()

    await act(async () => {
      resolveCommit({ imported: 1, skipped: 0, unreadable: [] })
    })
    await screen.findByText(/Imported 1 song/)
    await waitFor(() => expect(onSongsImported).toHaveBeenCalledTimes(1))
    await act(async () => {})

    escape()
    expect(screen.queryByText('Import songs')).toBeNull()
    expect(appEscape).not.toHaveBeenCalled()
  })
})

// The Table download: Settings → Message installs every tape from branham.org.
describe('SettingsModal: Message', () => {
  type Progress = { phase: string; count?: number; total?: number; error?: string }
  const helmMessage = (): {
    list: ReturnType<typeof vi.fn>
    onInstallProgress: ReturnType<typeof vi.fn>
    installCorpus: ReturnType<typeof vi.fn>
  } => (window as unknown as { helm: { message: ReturnType<typeof helmMessage> } }).helm.message
  const openMessage = async (): Promise<(p: Progress) => void> => {
    renderModal()
    fireEvent.click(screen.getByRole('button', { name: 'Message' }))
    expect(await screen.findByText('0 tapes in library')).toBeTruthy()
    return helmMessage().onInstallProgress.mock.calls[0][0] as (p: Progress) => void
  }

  it('Install the tapes starts the download', async () => {
    await openMessage()
    fireEvent.click(screen.getByRole('button', { name: 'Install the tapes' }))
    expect(helmMessage().installCorpus).toHaveBeenCalledTimes(1)
  })

  it('shows how far the install is, then the new tape count when it is done', async () => {
    const progress = await openMessage()
    act(() => progress({ phase: 'downloading' }))
    expect(screen.getByText('Reading the sermon list…')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Install the tapes' })).toBeNull()
    act(() => progress({ phase: 'installing', count: 312, total: 1206 }))
    expect(screen.getByText('Installing 312/1206…')).toBeTruthy()

    helmMessage().list.mockResolvedValue(Array.from({ length: 1206 }, (_, i) => ({ id: String(i) })))
    act(() => progress({ phase: 'done' }))
    expect(await screen.findByText('1206 tapes in library')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Install the tapes' })).toBeTruthy()
  })

  it('a stopped install says why, keeps what it got, and Retry starts it again', async () => {
    const progress = await openMessage()
    helmMessage().list.mockResolvedValue(Array.from({ length: 40 }, (_, i) => ({ id: String(i) })))
    act(() => progress({ phase: 'error', error: 'The download stopped at tape 50-0104: offline. Retry picks up where it stopped.' }))
    expect(screen.getByText('The download stopped at tape 50-0104: offline. Retry picks up where it stopped.')).toBeTruthy()
    expect(await screen.findByText('40 tapes in library')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(helmMessage().installCorpus).toHaveBeenCalledTimes(1)
  })
})

describe('SettingsModal: Song schedule', () => {
  it('is a switch under Songs that reports the choice and marks the current one', () => {
    const onSongScheduleChange = vi.fn()
    renderModal({ onSongScheduleChange })
    fireEvent.click(screen.getByRole('button', { name: 'Songs' }))
    const group = screen.getByRole('group', { name: 'Song schedule' })
    const [off, on] = [...group.querySelectorAll('button')]
    expect(off.textContent).toBe('Off')
    expect(off.getAttribute('aria-pressed')).toBe('true')
    expect(on.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(on)
    expect(onSongScheduleChange).toHaveBeenCalledWith(true)
  })
})

describe('SettingsModal: one solid button per section (grammar rule 11)', () => {
  const solid = (name: string): boolean => screen.getByRole('button', { name }).style.boxShadow === 'none'

  it('Message: Install the tapes is solid, + Import a transcript outlined', async () => {
    renderModal({ initialSection: 'message' })
    await screen.findByText('0 tapes in library')
    expect(solid('Install the tapes')).toBe(true)
    expect(solid('+ Import a transcript')).toBe(false)
    expect(screen.getByRole('button', { name: '+ Import a transcript' }).title).toMatch(/review it/)
  })

  it('Songs: + Import a song library is solid, and the schedule switch is the shared one', async () => {
    renderModal({ initialSection: 'songs' })
    await act(async () => {})
    expect(solid('+ Import a song library')).toBe(true)
    const [off, on] = [...screen.getByRole('group', { name: 'Song schedule' }).querySelectorAll('button')]
    expect(off.style.height).toBe('30px')
    expect(on.title).toMatch(/Schedule and Library/)
    expect(off.title).toMatch(/schedule is kept/)
  })

  it('every section opens with a title and one hint', async () => {
    for (const section of ['bibles', 'message', 'shortcuts'] as SettingsSection[]) {
      renderModal({ initialSection: section })
      await act(async () => {})
      expect(document.querySelectorAll('[data-settings-hint]').length, section).toBe(1)
      cleanup()
    }
    // Two parts, two hints.
    renderModal({ initialSection: 'songs' })
    await act(async () => {})
    expect(document.querySelectorAll('[data-settings-hint]').length).toBe(2)
  })
})

describe('SettingsModal: Walkthrough', () => {
  it('starts the walkthrough from its own section, the last in the list', () => {
    const onStartWalkthrough = vi.fn()
    renderModal({ initialSection: 'walkthrough', onStartWalkthrough })
    fireEvent.click(screen.getByText('Start the walkthrough'))
    expect(onStartWalkthrough).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('See what’s new')).toBeNull()
  })

  it('starts Tips and tricks from the outlined button beside it', () => {
    const onStartTips = vi.fn()
    const onStartWalkthrough = vi.fn()
    renderModal({ initialSection: 'walkthrough', onStartTips, onStartWalkthrough })
    fireEvent.click(screen.getByText('See tips and tricks'))
    expect(onStartTips).toHaveBeenCalledTimes(1)
    expect(onStartWalkthrough).not.toHaveBeenCalled()
  })

  it('offers what’s new once an update has shipped a tour', () => {
    const onStartWhatsNew = vi.fn()
    renderModal({ initialSection: 'walkthrough', onStartWhatsNew })
    fireEvent.click(screen.getByText('See what’s new'))
    expect(onStartWhatsNew).toHaveBeenCalledTimes(1)
  })
})
