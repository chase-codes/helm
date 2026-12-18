// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { INSTALL_LABEL, NOT_INSTALLED_TITLE, VersionPicker } from './VersionPicker'
import { themeFor } from '../../shared/theme'
import type { BibleManifestEntry } from '../../shared/types'

afterEach(cleanup)

const MANIFEST: BibleManifestEntry[] = [
  { id: 'kjv', abbr: 'KJV', name: 'King James Version', installed: true },
  { id: 'web', abbr: 'WEB', name: 'World English Bible', installed: true }
]

const open = (versions: string[]): void => {
  render(
    <VersionPicker theme={themeFor('classic', 'dark')} manifest={MANIFEST} versions={versions} onPick={vi.fn()} onOpenSettings={vi.fn()} />
  )
  fireEvent.click(screen.getByTitle('Choose translations'))
}
const rowTitle = (name: string): string | null =>
  (screen.getByText(name).closest('button') as HTMLButtonElement).getAttribute('title')

describe('VersionPicker tooltips', () => {
  it('says what a click does to the comparison, in click words', () => {
    open(['kjv', 'web'])
    expect(rowTitle('World English Bible')).toBe('Click to stop showing this translation')
    expect(screen.queryByTitle(/Tap/)).toBeNull()
  })

  it('does not offer to hide the only translation shown', () => {
    open(['kjv'])
    expect(rowTitle('King James Version')).toBe('The only translation shown; pick another to compare')
    expect(rowTitle('World English Bible')).toBe('Click to show; two at once appear side by side')
  })
})

describe('VersionPicker: a translation that is not installed', () => {
  const WITH_ASV: BibleManifestEntry[] = [...MANIFEST, { id: 'asv', abbr: 'ASV', name: 'American Standard Version', installed: false }]
  const openWith = (): { onPick: ReturnType<typeof vi.fn>; onOpenSettings: ReturnType<typeof vi.fn> } => {
    const onPick = vi.fn()
    const onOpenSettings = vi.fn()
    render(<VersionPicker theme={themeFor('classic', 'dark')} manifest={WITH_ASV} versions={['kjv']} onPick={onPick} onOpenSettings={onOpenSettings} />)
    fireEvent.click(screen.getByTitle('Choose translations'))
    return { onPick, onOpenSettings }
  }
  const asvRow = (): HTMLButtonElement => screen.getByText('American Standard Version').closest('button') as HTMLButtonElement

  it('says Install… on the row and where the click goes in the tooltip', () => {
    openWith()
    expect(INSTALL_LABEL).toBe('Install…')
    expect(within(asvRow()).getByText(INSTALL_LABEL)).toBeTruthy()
    expect(asvRow().getAttribute('title')).toBe(NOT_INSTALLED_TITLE)
    expect(NOT_INSTALLED_TITLE).toContain('Settings → Bibles')
    expect(screen.queryByText('NOT INSTALLED')).toBeNull()
    // Only the row that installs says so.
    expect(screen.getAllByText(INSTALL_LABEL)).toHaveLength(1)
  })

  it('answers the pointer like any other row, since a click does something', () => {
    openWith()
    expect(asvRow().hasAttribute('data-inert')).toBe(false)
    expect(asvRow().disabled).toBe(false)
    expect(asvRow().style.cursor).toBe('pointer')
  })

  it('a click closes the list and opens Settings, and picks nothing', () => {
    const { onPick, onOpenSettings } = openWith()
    fireEvent.click(asvRow())
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
    expect(onPick).not.toHaveBeenCalled()
    expect(screen.queryByText('American Standard Version')).toBeNull()
  })

  it('an installed row still picks and leaves the list open', () => {
    const { onPick, onOpenSettings } = openWith()
    fireEvent.click(screen.getByText('World English Bible'))
    expect(onPick).toHaveBeenCalledWith('web')
    expect(onOpenSettings).not.toHaveBeenCalled()
    expect(screen.getByText('World English Bible')).toBeTruthy()
  })

  it('writes the helper line as a sentence', () => {
    openWith()
    expect(screen.getByText('Pick two to compare')).toBeTruthy()
  })
})
