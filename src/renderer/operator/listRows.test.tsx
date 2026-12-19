// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { themeFor } from '../../shared/theme'
import { liveRing } from './railTint'
import { LIST_ROW_DENSE_H, listBodyStyle, listRowStyle, type ListRowTier } from './listRows'
import { RowHits, ScheduleRow } from './ListRow'
import { SchedulePanel, type ScheduleRow as PanelRow } from './SchedulePanel'
import { ScriptureSearchResults, type ScriptureSearchState } from './ScriptureSearchResults'
import { MessageSearchRail, type MsgQuoteRow, type MsgScheduleRow } from './MessageSearchRail'
import { SongSearchRail, type ScheduledSongRow, type SongRow } from './SongSearchRail'

afterEach(cleanup)

const T = themeFor('classic', 'dark')
const none: ListRowTier = { live: false, selected: false, current: false }

describe('listRowStyle: the one list row', () => {
  const ring = (tier: Partial<ListRowTier>): unknown => listRowStyle(T, T.scripture, { ...none, ...tier }).boxShadow

  it('is flat at rest: no ground and no outline', () => {
    expect(listRowStyle(T, T.accent, none)).toMatchObject({ background: 'transparent', boxShadow: 'none' })
  })

  it('live outranks the selection, which outranks the cue and the queue', () => {
    expect(ring({ live: true, selected: true, current: true, queued: true })).toBe(liveRing(T))
    expect(ring({ selected: true, current: true, queued: true })).toBe(`inset 0 0 0 1.5px ${T.scripture}`)
    expect(ring({ current: true })).toBe(`inset 0 0 0 1px ${T.scripture}55`)
    expect(ring({ queued: true })).toBe(`inset 0 0 0 1px ${T.scripture}55`)
  })

  it('never paints the cue, the queue or the selection gold or red on another track', () => {
    for (const tier of [{ selected: true }, { current: true }, { queued: true }]) {
      const r = String(listRowStyle(T, T.message, { ...none, ...tier }).boxShadow)
      expect(r).not.toContain(T.accent)
      expect(r).not.toContain(T.live)
    }
  })

  it('raises the ground under what is live or cued; a queued row stays flat', () => {
    expect(listRowStyle(T, T.accent, { ...none, live: true }).background).toBe(T.panel3)
    expect(listRowStyle(T, T.accent, { ...none, current: true }).background).toBe(T.panel3)
    expect(listRowStyle(T, T.accent, { ...none, selected: true }).background).toBe(T.panel2)
    expect(listRowStyle(T, T.accent, { ...none, queued: true }).background).toBe('transparent')
  })

  it('has two heights: two lines, or one dense line with its marks centred', () => {
    const two = listRowStyle(T, T.accent, none)
    const dense = listRowStyle(T, T.accent, none, { dense: true })
    expect(two.height).toBeUndefined()
    expect(two.alignItems).toBe('flex-start')
    expect(dense).toMatchObject({ height: `${LIST_ROW_DENSE_H}px`, alignItems: 'center' })
    // Same frame either way.
    expect(dense.borderRadius).toBe(two.borderRadius)
    expect(dense.gap).toBe(two.gap)
  })

  it('clamps a body to the lines it is given', () => {
    expect(listBodyStyle(T, 3)).toMatchObject({ WebkitLineClamp: 3, overflow: 'hidden' })
  })
})

describe('ScheduleRow and RowHits', () => {
  it('draws the digit, the title over its quiet line, and one state word', () => {
    render(
      <ScheduleRow theme={T} accent={T.scripture} n={2} title="John 3:16" meta="1 verse · KJV" live={false} queued current selected={false}
        onClick={vi.fn()} onDoubleClick={vi.fn()} onContextMenu={vi.fn()} attrs={{ 'data-schedule-row': 'r1' }} />
    )
    const row = document.querySelector('[data-schedule-row="r1"]') as HTMLElement
    expect(row.querySelector('[data-row-number="2"]')).toBeTruthy()
    expect(within(row).getByText('John 3:16').title).toBe('John 3:16')
    expect(within(row).getByText('1 verse · KJV')).toBeTruthy()
    // LIVE over QUEUED over CUED: one word only.
    expect(row.querySelectorAll('[data-badge]').length).toBe(1)
    expect(within(row).getByText('QUEUED')).toBeTruthy()
  })

  it('bolds the matched words and nothing else', () => {
    render(<RowHits theme={T} segs={[{ text: 'Amazing ', hit: false }, { text: 'grace', hit: true }]} />)
    expect([...document.querySelectorAll('[data-hit]')].map((b) => b.textContent)).toEqual(['grace'])
  })
})

// The point of the row: sibling lists wear the same frame. Each list is rendered as the
// operator sees it and its rows compared with listRowStyle's.
describe('every search result and schedule row is the same row', () => {
  const frame = (el: HTMLElement): Record<string, string> => ({
    padding: el.style.padding,
    borderRadius: el.style.borderRadius,
    gap: el.style.gap,
    alignItems: el.style.alignItems,
    textAlign: el.style.textAlign,
    display: el.style.display
  })
  const want = (dense = false): Record<string, string> => {
    const probe = document.createElement('div')
    Object.assign(probe.style, listRowStyle(T, T.accent, none, { dense }))
    return frame(probe)
  }
  const handlers = { onClick: vi.fn(), onDoubleClick: vi.fn(), onContextMenu: vi.fn() }

  const song: SongRow = { id: 's1', title: 'Amazing Grace', author: 'Newton', snippet: 'Amazing grace! how sweet the sound', hasSnippet: true, isActive: false, isArmed: false, isLive: false, musicKey: '' }
  const songProps = {
    theme: T, width: 250, q: 'grace', setQ: vi.fn(), field: 'all' as const, setField: vi.fn(), rows: [song], noResults: false,
    emptyText: '', libraryEmpty: false, onKeyDown: vi.fn(), onSelect: vi.fn(), onActivate: vi.fn(), onAddSong: vi.fn(), onImportSongs: vi.fn()
  }
  const search: ScriptureSearchState = {
    query: 'love', tokens: ['love'], abbr: 'KJV', total: 1,
    items: [
      { key: 'p1', kind: 'passage', heading: 'PASSAGES', title: 'God Is Love', meta: '1 John 4:7-21' },
      { key: 'v1', kind: 'verse', heading: 'VERSES', title: 'John 15:12', text: 'That ye love one another' }
    ],
    highlighted: -1, onHover: vi.fn(), onPick: vi.fn(), onActivate: vi.fn(), noVersion: false, settled: true
  }
  const quote: MsgQuoteRow = { id: 'q1', title: 'Faith — ¶3', tapeNo: '58-0316A', preview: 'the eagle stirreth her nest', onClick: vi.fn(), onDoubleClick: vi.fn() }
  const msgProps = {
    theme: T, q: '', onQChange: vi.fn(), scopeLabel: null, onClearScope: vi.fn(), tapeRows: [], quoteRows: [], scheduleRows: [],
    hasTapes: true, onImportMessages: vi.fn()
  }
  const panelProps = {
    theme: T, width: 280, track: 'scripture' as const, setTrack: vi.fn(), value: '', onEntryChange: vi.fn(), onEntryKeyDown: vi.fn(),
    canAdd: false, addLabel: '', onAdd: vi.fn()
  }

  it('search results: Songs, Scripture passages and verses, Message tapes and quotes', () => {
    render(<SongSearchRail {...songProps} />)
    render(<ScriptureSearchResults theme={T} search={search} />)
    render(
      <MessageSearchRail {...msgProps} q="eagle" quoteRows={[quote]}
        tapeRows={[{ id: 't1', title: 'As The Eagle', meta: 'Tape 58-0316A', onClick: vi.fn(), onDoubleClick: vi.fn() }]} />
    )
    const rows = [
      screen.getByText('Amazing Grace').closest('button') as HTMLElement,
      ...[...document.querySelectorAll<HTMLElement>('[data-search-row]')],
      ...[...document.querySelectorAll<HTMLElement>('[data-msg-result]')]
    ]
    expect(rows.length).toBe(5)
    for (const r of rows) expect(frame(r)).toEqual(want())
  })

  it('schedule rows: Scripture and Message in two lines, Songs dense, one frame', () => {
    const reading: PanelRow = { id: 'r1', title: 'John 3:16', meta: '1 verse · KJV', isCurrent: false, isSelected: false, isLive: false, isQueued: false, ...handlers }
    const filed: MsgScheduleRow = { id: 'f1', title: 'Faith', meta: '¶3 · Tape 58-0316A', isCurrent: false, isSelected: false, isLive: false, isQueued: false, ...handlers }
    const sung: ScheduledSongRow = { ...song, hasSnippet: false, snippet: '', rowId: 'x1', isSelected: false, isSung: false }
    render(<SchedulePanel {...panelProps} rows={[reading]} />)
    render(<MessageSearchRail {...msgProps} scheduleRows={[filed]} />)
    render(
      <SongSearchRail {...songProps} q="" schedule={{
        tab: 'schedule', onTab: vi.fn(), rows: [sung], offScheduleRows: [], scheduledIds: new Set(['s1']), onAdd: vi.fn(),
        onRowClick: vi.fn(), onRowDoubleClick: vi.fn(), onRowContextMenu: vi.fn(), onMove: vi.fn(), onClearAll: vi.fn()
      }} />
    )
    const two = [document.querySelector('[data-schedule-row]'), document.querySelector('[data-quote-row]')] as HTMLElement[]
    for (const r of two) expect(frame(r)).toEqual(want())
    const dense = document.querySelector('[data-song-schedule-row]') as HTMLElement
    expect(frame(dense)).toEqual(want(true))
    expect(dense.style.height).toBe(`${LIST_ROW_DENSE_H}px`)
    // No icon tile on any of them: the digit, then the words.
    for (const r of two) expect(r.children.length).toBe(2)
  })

  it('the keyboard highlight on results is the selection ring, in the track colour', () => {
    render(<ScriptureSearchResults theme={T} search={{ ...search, highlighted: 1 }} />)
    render(<MessageSearchRail {...msgProps} q="eagle" quoteRows={[quote]} />)
    const verse = document.querySelector('[data-search-row="1"]') as HTMLElement
    const q = document.querySelector('[data-msg-result="0"]') as HTMLElement
    expect(verse.style.boxShadow).toBe(`inset 0 0 0 1.5px ${T.scripture}`)
    expect(q.style.boxShadow).toBe(`inset 0 0 0 1.5px ${T.message}`)
  })

  it('a result that is already cued or queued says so, as a song row does', () => {
    render(
      <MessageSearchRail {...msgProps} q="eagle" quoteRows={[
        { ...quote, id: 'a', isCued: true }, { ...quote, id: 'b', isQueued: true }, { ...quote, id: 'c' }
      ]} />
    )
    const rows = [...document.querySelectorAll<HTMLElement>('[data-msg-result]')]
    expect(rows.map((r) => r.querySelector('[data-badge]')?.textContent ?? '')).toEqual(['CUED', 'QUEUED', ''])
    // Row 0 is under the keyboard highlight; the queued row wears the thin track ring.
    expect(rows[1].style.boxShadow).toBe(`inset 0 0 0 1px ${T.message}55`)
    expect(rows[2].style.boxShadow).toBe('none')
  })

  it('a lyric result shows the words that matched in bold, as verses and quotes do', () => {
    render(<SongSearchRail {...songProps} />)
    const body = document.querySelector('[data-snippet]') as HTMLElement
    expect(body.textContent).toBe('Amazing grace! how sweet the sound')
    expect([...body.querySelectorAll('[data-hit]')].map((b) => b.textContent)).toEqual(['grace'])
  })

  it('a queued song wears the thin ring in the library and on the schedule alike', () => {
    render(<SongSearchRail {...songProps} q="" rows={[{ ...song, hasSnippet: false, isArmed: true }]} locked />)
    const row = screen.getByText('Amazing Grace').closest('button') as HTMLElement
    expect(row.style.boxShadow).toBe(`inset 0 0 0 1px ${T.accent}55`)
  })
})
