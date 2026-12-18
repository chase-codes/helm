// @vitest-environment jsdom
import { render, cleanup, fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BackupsSettings } from './BackupsSettings'
import type { BackupInfo } from '../../shared/types'

afterEach(cleanup)

const DAILY: BackupInfo = { file: 'helm-daily-2026-12-18.db', kind: 'daily', label: '2026-12-18', at: Date.UTC(2026, 11, 18, 16), bytes: 42e6 }
const MANUAL: BackupInfo = { file: 'helm-manual-2026-12-18_17-00-00.db', kind: 'manual', label: '2026-12-18_17-00-00', at: Date.UTC(2026, 11, 18, 17), bytes: 42e6 }

function stub(list: BackupInfo[]): { restore: ReturnType<typeof vi.fn>; now: ReturnType<typeof vi.fn> } {
  const restore = vi.fn(() => Promise.resolve())
  const now = vi.fn(() => Promise.resolve([MANUAL, ...list]))
  ;(window as unknown as { helm: unknown }).helm = {
    backups: { list: () => Promise.resolve(list), now, restore, openFolder: vi.fn() }
  }
  return { restore, now }
}

describe('BackupsSettings', () => {
  it('lists backups with their kind and size', async () => {
    stub([DAILY])
    const r = render(<BackupsSettings />)
    expect(await r.findByText('Daily · 42 MB')).toBeTruthy()
  })

  it('invites a first backup when there are none', async () => {
    stub([])
    const r = render(<BackupsSettings />)
    expect(await r.findByText(/No backups yet/)).toBeTruthy()
  })

  it('restores only on the second click', async () => {
    const { restore } = stub([DAILY])
    const r = render(<BackupsSettings />)
    fireEvent.click(await r.findByText('Restore'))
    expect(restore).not.toHaveBeenCalled()
    fireEvent.click(r.getByText('Really restore?'))
    expect(restore).toHaveBeenCalledWith(DAILY.file)
  })

  it('shows the new copy after Back up now', async () => {
    const { now } = stub([DAILY])
    const r = render(<BackupsSettings />)
    await r.findByText('Daily · 42 MB')
    fireEvent.click(r.getByText('Back up now'))
    expect(now).toHaveBeenCalled()
    expect(await r.findByText('Backed up by hand · 42 MB')).toBeTruthy()
  })

  it('Back up now is the solid button; Restore is outlined (grammar rule 11)', async () => {
    stub([DAILY])
    const r = render(<BackupsSettings />)
    const restore = await r.findByText('Restore')
    // Solid carries no outline; every other button in the section does.
    expect(r.getByText('Back up now').style.boxShadow).toBe('none')
    expect(restore.style.boxShadow).toContain('inset')
    expect(r.getByText('Open backups folder').style.boxShadow).toContain('inset')
    // What the two lines no longer say is on the control it is about.
    expect(restore.title).toMatch(/can be undone/)
    expect(r.getByText('Back up now').title).toMatch(/not in a backup/)
  })
})
