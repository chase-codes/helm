// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SongSearchRail, type SongRow } from './SongSearchRail'
import { themeFor } from '../../shared/theme'

afterEach(cleanup)

const rows: SongRow[] = [
  { id: 's1', title: 'Amazing Grace', author: 'Newton', snippet: '', hasSnippet: false, isActive: false, isArmed: false, isLive: false, musicKey: '' }
]

const baseProps = {
  theme: themeFor('classic', 'dark'),
  dark: true,
  width: 250,
  q: '',
  setQ: vi.fn(),
  field: 'all' as const,
  setField: vi.fn(),
  rows,
  noResults: false,
  emptyText: '',
  libraryEmpty: false,
  onKeyDown: vi.fn(),
  onSelect: vi.fn(),
  onActivate: vi.fn(),
  onAddSong: vi.fn(),
  onImportSongs: vi.fn()
}

describe('SongSearchRail', () => {
  it('gives every row a fixed-width key slot at the right: the key in dim, or nothing', () => {
    const T = baseProps.theme
    render(
      <SongSearchRail
        {...baseProps}
        rows={[
          { ...rows[0], musicKey: 'C#m' },
          { ...rows[0], id: 's2', title: 'Blessed Assurance', musicKey: '' }
        ]}
      />
    )
    const slots = [...document.querySelectorAll<HTMLElement>('[data-key-slot]')]
    expect(slots.map((s) => s.textContent)).toEqual(['C#m', ''])
    for (const s of slots) {
      expect(s.style.width).toBe('30px')
      expect(s.style.flexShrink).toBe('0')
      // Last in its row, so the keys line up down the rail.
      expect(s.parentElement!.lastElementChild).toBe(s)
    }
    expect(slots[0].style.color).toBe(slots[1].style.color) // no colour for a missing key
    const probe = document.createElement('span')
    probe.style.color = T.dim
    expect(slots[0].style.color).toBe(probe.style.color)
  })

  it('fires onRowContextMenu with the row id on right-click', () => {
    const onRowContextMenu = vi.fn()
    render(<SongSearchRail {...baseProps} onRowContextMenu={onRowContextMenu} />)
    const row = screen.getByText('Amazing Grace').closest('button') as HTMLButtonElement
    fireEvent.contextMenu(row)
    expect(onRowContextMenu).toHaveBeenCalledTimes(1)
    expect(onRowContextMenu.mock.calls[0][0]).toBe('s1')
  })

  it('left-click still selects (unchanged)', () => {
    const onSelect = vi.fn()
    render(<SongSearchRail {...baseProps} onSelect={onSelect} />)
    fireEvent.click(screen.getByText('Amazing Grace').closest('button') as HTMLButtonElement)
    expect(onSelect).toHaveBeenCalledWith('s1')
  })

  it('shows the add chip in the header, and the old bottom button is gone', () => {
    render(<SongSearchRail {...baseProps} />)
    expect(screen.getByText('+ Add a song')).toBeTruthy()
    expect(screen.queryByText('+ Add a song — search or paste')).toBeNull()
  })

  it('labels the chip with the query when one is typed', () => {
    render(<SongSearchRail {...baseProps} q="Way Maker" />)
    expect(screen.getByText('+ Add “Way Maker” as a new song')).toBeTruthy()
  })

  it('clicking the chip fires onAddSong', () => {
    const onAddSong = vi.fn()
    render(<SongSearchRail {...baseProps} onAddSong={onAddSong} />)
    fireEvent.click(screen.getByText('+ Add a song'))
    expect(onAddSong).toHaveBeenCalledTimes(1)
  })

  // #5: import is a migration, not an every-Sunday control. Once the library has songs it
  // lives in Settings → Songs, and the rail carries no import control at all.
  it('offers no import control once the library has songs', () => {
    render(<SongSearchRail {...baseProps} />)
    expect(screen.queryByText(/Import a song library/)).toBeNull()
    expect(screen.getByText('+ Add a song')).toBeTruthy()
  })

  it('fires onActivate on double-click and leaves onSelect for single-click', () => {
    const onSelect = vi.fn()
    const onActivate = vi.fn()
    render(<SongSearchRail {...baseProps} onSelect={onSelect} onActivate={onActivate} />)
    const row = screen.getByText('Amazing Grace').closest('button') as HTMLButtonElement
    fireEvent.doubleClick(row)
    expect(onActivate).toHaveBeenCalledWith('s1')
    fireEvent.click(row)
    expect(onSelect).toHaveBeenCalledWith('s1')
  })

  it('invites the operator to fill an empty library, naming both affordances (#88)', () => {
    render(<SongSearchRail {...baseProps} rows={[]} libraryEmpty />)
    const empty = screen.getByText(/No songs yet/)
    expect(empty.textContent).toMatch(/\+ Add a song/)
    expect(empty.textContent).toMatch(/\+ Import a song library/)
  })

  // #5: on an empty library the invitation itself carries the import button, and it is the
  // only one: the header never grows one, so the rail is the same height either way.
  it('puts the import button inside the empty-library invitation, and nowhere else', () => {
    const onImportSongs = vi.fn()
    render(<SongSearchRail {...baseProps} rows={[]} libraryEmpty onImportSongs={onImportSongs} />)
    const imports = screen.getAllByRole('button', { name: '+ Import a song library' })
    expect(imports).toHaveLength(1)
    expect(imports[0].closest('div')!.textContent).toMatch(/No songs yet/)
    fireEvent.click(imports[0])
    expect(onImportSongs).toHaveBeenCalledTimes(1)
  })

  it('shows no empty state while the library has rows', () => {
    render(<SongSearchRail {...baseProps} libraryEmpty={false} />)
    expect(screen.queryByText(/No songs yet/)).toBeNull()
  })

  it('prefers the no-match copy over the empty-library copy for a fruitless search', () => {
    render(
      <SongSearchRail {...baseProps} rows={[]} libraryEmpty noResults emptyText="No match for “zzz”." />
    )
    expect(screen.getByText(/No match for/)).toBeTruthy()
    expect(screen.queryByText(/No songs yet/)).toBeNull()
  })

  it('heads the rail SONG LIBRARY, like the other rails name their list', () => {
    render(<SongSearchRail {...baseProps} />)
    expect(screen.getByText('SONG LIBRARY')).toBeTruthy()
    expect(screen.queryByText(/FIND A SONG/)).toBeNull()
  })
})

// #89. While a song holds the screen, one click gesture carries three meanings — arm,
// disarm, or back-to-base on the live row — and nothing distinguished them until after the
// click. Hover now says which one you are about to get.
describe('SongSearchRail — hover forecasts what a click will do while locked (#89)', () => {
  const LOCKED = [
    { id: 's1', title: 'Amazing Grace', author: 'Newton', snippet: '', hasSnippet: false, isActive: true, isArmed: false, isLive: true, musicKey: '' },
    { id: 's2', title: 'Blessed Assurance', author: 'Crosby', snippet: '', hasSnippet: false, isActive: false, isArmed: false, isLive: false, musicKey: '' }
  ]
  const row = (title: string): HTMLButtonElement =>
    screen.getByText(title).closest('button') as HTMLButtonElement

  it('shows a ghost QUEUE? on a row that a click would arm', () => {
    render(<SongSearchRail {...baseProps} rows={LOCKED} locked />)
    expect(screen.queryByText('QUEUE?')).toBeNull()
    fireEvent.mouseEnter(row('Blessed Assurance'))
    expect(screen.getByText('QUEUE?')).toBeTruthy()
    fireEvent.mouseLeave(row('Blessed Assurance'))
    expect(screen.queryByText('QUEUE?')).toBeNull()
  })

  it('leaves the live row alone — a click there only returns to base', () => {
    render(<SongSearchRail {...baseProps} rows={LOCKED} locked />)
    fireEvent.mouseEnter(row('Amazing Grace'))
    expect(screen.queryByText('QUEUE?')).toBeNull()
    expect(row('Amazing Grace').title).toBe('Already on screen')
  })

  it('does not forecast arming when nothing is live — a click there just selects', () => {
    render(<SongSearchRail {...baseProps} rows={LOCKED} />)
    fireEvent.mouseEnter(row('Blessed Assurance'))
    expect(screen.queryByText('QUEUE?')).toBeNull()
  })

  it('keeps QUEUED on the armed row and says the click would clear it', () => {
    const armed = LOCKED.map((r) => (r.id === 's2' ? { ...r, isArmed: true } : r))
    render(<SongSearchRail {...baseProps} rows={armed} locked />)
    fireEvent.mouseEnter(row('Blessed Assurance'))
    expect(screen.getByText('QUEUED')).toBeTruthy()
    expect(screen.queryByText('QUEUE?')).toBeNull()
    expect(row('Blessed Assurance').title).toBe('Queued. Click to clear it')
  })

  it('forecasts on the "also in lyrics" rows too — the same click, the same meaning', () => {
    render(
      <SongSearchRail
        {...baseProps}
        rows={[LOCKED[0]]}
        secondaryRows={[{ ...LOCKED[1], id: 's9', title: 'Solid Rock' }]}
        locked
      />
    )
    fireEvent.mouseEnter(row('Solid Rock'))
    expect(screen.getByText('QUEUE?')).toBeTruthy()
  })
})

describe('SongSearchRail: live and queued signals (rule 1, decision 7)', () => {
  const T = themeFor('classic', 'dark')
  const rgb = (hex: string): string => {
    const n = parseInt(hex.slice(1), 16)
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
  }
  const row = (title: string): HTMLButtonElement => screen.getByText(title).closest('button') as HTMLButtonElement
  const LIVE_ROW: SongRow = { id: 's1', title: 'Amazing Grace', author: 'Newton', snippet: '', hasSnippet: false, isActive: true, isArmed: false, isLive: true, musicKey: '' }
  const QUEUED_ROW: SongRow = { id: 's2', title: 'Blessed Assurance', author: 'Crosby', snippet: '', hasSnippet: false, isActive: false, isArmed: true, isLive: false, musicKey: '' }

  it('the live song wears the red ring and a LIVE badge', () => {
    render(<SongSearchRail {...baseProps} rows={[LIVE_ROW, QUEUED_ROW]} locked />)
    expect(row('Amazing Grace').style.boxShadow).toBe(`inset 0 0 0 2px ${T.live}`)
    expect(within(row('Amazing Grace')).getByText('LIVE')).toBeTruthy()
  })

  it('the queued song wears QUEUED in the track colour and no red', () => {
    render(<SongSearchRail {...baseProps} rows={[LIVE_ROW, QUEUED_ROW]} locked />)
    const badge = within(row('Blessed Assurance')).getByText('QUEUED') as HTMLElement
    expect(badge.style.color).toBe(rgb(T.accent))
    expect(row('Blessed Assurance').style.boxShadow).not.toContain(T.live)
    expect(row('Blessed Assurance').title).toBe('Queued. Click to clear it')
  })

  it('a selected song that is not on screen gets no LIVE badge', () => {
    render(<SongSearchRail {...baseProps} rows={[{ ...LIVE_ROW, isLive: false }]} />)
    expect(within(row('Amazing Grace')).queryByText('LIVE')).toBeNull()
  })

  it('the cued song says CUED in the same grey as every other rail; the live one does not', () => {
    const { rerender } = render(<SongSearchRail {...baseProps} rows={[{ ...LIVE_ROW, isLive: false }, QUEUED_ROW]} />)
    expect((within(row('Amazing Grace')).getByText('CUED') as HTMLElement).style.color).toBe(rgb(T.dim))
    expect(within(row('Blessed Assurance')).queryByText('CUED')).toBeNull()
    rerender(<SongSearchRail {...baseProps} rows={[LIVE_ROW, QUEUED_ROW]} locked />)
    expect(screen.queryByText('CUED')).toBeNull()
  })

  it('the rail eyebrow dot is the Songs colour, not Scripture blue', () => {
    render(<SongSearchRail {...baseProps} />)
    const dot = document.querySelector('[data-rail-eyebrow-dot]') as HTMLElement
    expect(dot.style.background).toBe(rgb(T.accent))
  })
})

describe('SongSearchRail results', () => {
  it('keeps the red live ring and adds a distinct keyboard highlight on the live row', () => {
    const live = { ...rows[0], isLive: true, isActive: true }
    render(<SongSearchRail {...baseProps} q="grace" locked rows={[live, { ...rows[0], id: 's2', title: 'Grace Alone' }]} />)
    const input = screen.getByRole('textbox')
    const first = screen.getByText('Amazing Grace').closest('button')!
    const selected = first.style.boxShadow
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(first.style.boxShadow).toContain(baseProps.theme.live)
    expect(selected).toContain(first.style.boxShadow)
    expect(selected).toContain(baseProps.theme.accent)
    expect(first.style.boxShadow).not.toContain(baseProps.theme.accent)
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(first.style.boxShadow).toBe(selected)
  })

  it('scrolls for the arrows, follows pointer movement only, and resets on a new query', () => {
    const hits = [rows[0], { ...rows[0], id: 's2', title: 'Grace Alone' }]
    const { rerender } = render(<SongSearchRail {...baseProps} q="grac" rows={hits} />)
    const input = screen.getByRole('textbox')
    const first = screen.getByText('Amazing Grace').closest('button')!
    const second = screen.getByText('Grace Alone').closest('button')!
    second.scrollIntoView = vi.fn()
    expect(first.dataset.highlighted).toBe('true')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(second.dataset.highlighted).toBe('true')
    expect(second.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.mouseEnter(second)
    expect(first.dataset.highlighted).toBe('true')
    fireEvent.mouseMove(second)
    expect(second.dataset.highlighted).toBe('true')
    expect(second.scrollIntoView).toHaveBeenCalledTimes(1)
    rerender(<SongSearchRail {...baseProps} q="grace" rows={hits} />)
    expect(first.dataset.highlighted).toBe('true')
  })

  it('shows a late lyric match in the two-line excerpt and signals when more songs match', () => {
    const snippet = 'Once far away, the day was ending and the sun was setting over the mountain'
    render(<SongSearchRail {...baseProps} q="mountain" rows={[{ ...rows[0], snippet, hasSnippet: true }]} hasMore />)
    expect(document.querySelector('[data-snippet]')?.textContent).toMatch(/^… .*mountain$/)
    expect(document.querySelector('[data-snippet] [data-hit]')?.textContent).toBe('mountain')
    expect(screen.getByText(/More songs match/)).toBeTruthy()
  })
})

describe('SongSearchRail with a large library', () => {
  const many = (n: number): SongRow[] =>
    Array.from({ length: n }, (_, i) => ({ ...rows[0], id: `s${i}`, title: `Song ${String(i).padStart(4, '0')}` }))
  const list = (): HTMLElement => document.querySelector<HTMLElement>('[data-song-list]')!
  const titles = (): string[] => [...list().querySelectorAll('button')].map((b) => b.textContent ?? '')
  const scrollTo = (top: number): void => {
    list().scrollTop = top
    fireEvent.scroll(list())
  }

  it('mounts only the rows in view, and keeps the scrollbar the length of the whole library', () => {
    render(<SongSearchRail {...baseProps} rows={many(3000)} />)
    const shown = titles()
    expect(shown[0]).toContain('Song 0000')
    expect(shown.length).toBeLessThan(60)
    // 52px a row: the rows drawn plus the spacer under them stand for all 3000.
    const spacer = list().lastElementChild as HTMLElement
    expect(shown.length * 52 + parseFloat(spacer.style.height)).toBe(3000 * 52)
  })

  it('draws the rows scrolled to', () => {
    render(<SongSearchRail {...baseProps} rows={many(3000)} />)
    scrollTo(1500 * 52)
    const shown = titles()
    expect(shown.some((t) => t.includes('Song 1500'))).toBe(true)
    expect(shown.some((t) => t.includes('Song 0000'))).toBe(false)
    expect(shown.length).toBeLessThan(60)
  })

  it('still shows rows when the library gets much shorter while scrolled far down', () => {
    const { rerender } = render(<SongSearchRail {...baseProps} rows={many(3000)} />)
    scrollTo(2900 * 52)
    rerender(<SongSearchRail {...baseProps} rows={many(40)} />)
    expect(titles().some((t) => t.includes('Song 0039'))).toBe(true)
  })

  it('does not window search results: their rows vary in height', () => {
    render(<SongSearchRail {...baseProps} q="song" rows={many(9).map((r) => ({ ...r, snippet: 'a line', hasSnippet: true }))} />)
    expect(titles()).toHaveLength(9)
    expect(list().querySelector('button')!.style.height).toBe('')
  })
})
