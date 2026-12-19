// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScriptureSearchResults, SEARCH_VERSE_ROWS, type ScriptureSearchState } from './ScriptureSearchResults'
import { themeFor } from '../../shared/theme'

afterEach(cleanup)

const T = themeFor('classic', 'dark')
const state = (over: Partial<ScriptureSearchState> = {}): ScriptureSearchState => ({
  query: 'zaccheus',
  tokens: ['zaccheus'],
  abbr: 'KJV',
  total: 3,
  items: [
    { key: 'p:Luke:19:1', kind: 'passage', heading: 'PASSAGES', title: 'Zacchaeus', meta: 'Luke 19:1–10' },
    { key: 'v:Luke:19:2', kind: 'verse', heading: 'VERSES', title: 'Luke 19:2', text: 'And, behold, there was a man named Zaccheus, which was the chief among the publicans, and he was rich.' },
    { key: 'v:Luke:19:5', kind: 'verse', title: 'Luke 19:5', text: 'Zaccheus, make haste, and come down.' }
  ],
  highlighted: 0,
  onHover: vi.fn(),
  onPick: vi.fn(),
  onActivate: vi.fn(),
  noVersion: false,
  settled: true,
  ...over
})

describe('ScriptureSearchResults', () => {
  it('shows the total with the version, the PASSAGES group, and the VERSES group', () => {
    render(<ScriptureSearchResults theme={T} search={state()} />)
    expect(screen.getByText('3 VERSES · KJV')).toBeTruthy()
    expect(screen.getByText('PASSAGES')).toBeTruthy()
    expect(screen.getByText('VERSES')).toBeTruthy()
    expect(screen.getByText('Zacchaeus')).toBeTruthy()
    expect(screen.getByText('Luke 19:1–10')).toBeTruthy()
    expect(screen.getByText('Luke 19:2')).toBeTruthy()
  })

  it('bolds matched words in verse text', () => {
    render(<ScriptureSearchResults theme={T} search={state()} />)
    const marks = document.querySelectorAll('[data-hit]')
    expect(marks.length).toBeGreaterThanOrEqual(2)
    expect(marks[0].textContent).toBe('Zaccheus')
  })

  it('marks the highlighted row across the combined list (passages first)', () => {
    render(<ScriptureSearchResults theme={T} search={state({ highlighted: 1 })} />)
    const row = screen.getByText('Luke 19:2').closest('button') as HTMLButtonElement
    expect(row.getAttribute('data-highlighted')).toBe('true')
    const pas = screen.getByText('Zacchaeus').closest('button') as HTMLButtonElement
    expect(pas.getAttribute('data-highlighted')).toBeNull()
  })

  it('click picks, double-click activates, hover reports the combined index', () => {
    const s = state()
    render(<ScriptureSearchResults theme={T} search={s} />)
    const row = screen.getByText('Luke 19:5').closest('button') as HTMLButtonElement
    fireEvent.mouseEnter(row)
    fireEvent.click(row)
    fireEvent.doubleClick(row)
    expect(s.onHover).toHaveBeenCalledWith(2)
    expect(s.onPick).toHaveBeenCalledWith(2)
    expect(s.onActivate).toHaveBeenCalledWith(2)
  })

  it('empty states: no hits, and no version installed', () => {
    const { rerender } = render(<ScriptureSearchResults theme={T} search={state({ items: [], total: 0, query: 'xyzzy' })} />)
    expect(screen.getByText(/No verses match “xyzzy”/)).toBeTruthy()
    rerender(<ScriptureSearchResults theme={T} search={state({ items: [], total: 0, noVersion: true, abbr: '' })} />)
    expect(screen.getByText(/Install a Bible/)).toBeTruthy()
  })

  it('while a search is in flight, no empty state renders (the header still does)', () => {
    render(<ScriptureSearchResults theme={T} search={state({ items: [], total: 0, query: 'zacche', settled: false })} />)
    expect(screen.queryByText(/No verses match/)).toBeNull()
    expect(screen.queryByText(/Install a Bible/)).toBeNull()
    expect(screen.getByText('0 VERSES · KJV')).toBeTruthy()
  })

  it('singular count copy', () => {
    render(<ScriptureSearchResults theme={T} search={state({ total: 1, items: state().items.slice(1, 2) })} />)
    expect(screen.getByText('1 VERSE · KJV')).toBeTruthy()
  })

  it('heads close matches with CLOSE MATCHES; the exact count stays what main reported', () => {
    render(<ScriptureSearchResults theme={T} search={state({
      query: 'for god so loved the earth', tokens: ['for', 'god', 'so', 'loved', 'the', 'earth'], total: 0,
      items: [{ key: 'v:John:3:16', kind: 'verse', heading: 'CLOSE MATCHES', title: 'John 3:16', text: 'For God so loved the world' }]
    })} />)
    expect(screen.getByText('0 VERSES · KJV')).toBeTruthy()
    expect(screen.getByText('CLOSE MATCHES')).toBeTruthy()
    expect(screen.queryByText('VERSES')).toBeNull()
    expect(screen.getByText('John 3:16')).toBeTruthy()
    expect(screen.queryByText(/No verses match/)).toBeNull()
  })

  it('lists one row per account of a story, each with its own reference', () => {
    render(<ScriptureSearchResults theme={T} search={state({
      query: 'resurrection', tokens: ['resurrection'], total: 0,
      items: [
        { key: 'p:The Resurrection:Matthew:28:1', kind: 'passage', heading: 'PASSAGES', title: 'The Resurrection', meta: 'Matthew 28:1–10' },
        { key: 'p:The Resurrection:Mark:16:1', kind: 'passage', title: 'The Resurrection', meta: 'Mark 16:1–8' }
      ]
    })} />)
    expect(screen.getAllByText('The Resurrection')).toHaveLength(2)
    expect(screen.getByText('Mark 16:1–8')).toBeTruthy()
  })

  it('bolds only whole typed words: "the" does not light up "there" or "them"', () => {
    render(<ScriptureSearchResults theme={T} search={state({
      query: 'the lord', tokens: ['the', 'lord'], total: 1,
      items: [{ key: 'v', kind: 'verse', heading: 'VERSES', title: 'Psalms 23:1', text: 'The LORD is my shepherd; there is nothing for them to want.' }]
    })} />)
    expect([...document.querySelectorAll('[data-hit]')].map((m) => m.textContent)).toEqual(['The', 'LORD'])
  })

  it('a long verse shows from its matched words on, not from its first word', () => {
    const text = 'Now it came to pass in those days that a great many things were written, and of them all the chief was this: that Zaccheus came down.'
    render(<ScriptureSearchResults theme={T} search={state({
      total: 1, items: [{ key: 'v', kind: 'verse', title: 'Luke 19:6', text }]
    })} />)
    const body = (document.querySelector('[data-search-row="0"]') as HTMLElement).textContent ?? ''
    expect(body).toContain('Zaccheus came down.')
    expect(body).not.toContain('Now it came to pass')
  })

  it('a reference row shows the verse plainly: its words, none in bold', () => {
    render(<ScriptureSearchResults theme={T} search={state({
      query: 'phillipians 4 13', tokens: ['phillipians'], total: 0,
      items: [{ key: 'r:Philippians:4:13', kind: 'reference', heading: 'REFERENCE', title: 'Philippians 4:13', text: 'I can do all things through Christ which strengtheneth me.' }]
    })} />)
    expect(screen.getByText('REFERENCE')).toBeTruthy()
    expect(screen.getByText('Philippians 4:13')).toBeTruthy()
    expect(screen.getByText('I can do all things through Christ which strengtheneth me.')).toBeTruthy()
    expect(document.querySelectorAll('[data-hit]')).toHaveLength(0)
    expect(screen.queryByText(/No verses match/)).toBeNull()
  })

  it('a search kept to one book counts that book, and bolds the words after its name', () => {
    render(<ScriptureSearchResults theme={T} search={state({
      query: 'acts repent', tokens: ['acts', 'repent'], total: 2, scopeBook: 'Acts',
      items: [{ key: 's:Acts:2:38', kind: 'verse', heading: 'IN ACTS', title: 'Acts 2:38', text: 'Then Peter said unto them, Repent, and be baptized', tokens: ['repent'] }]
    })} />)
    expect(screen.getByText('2 IN ACTS · KJV')).toBeTruthy()
    expect(screen.getByText('IN ACTS')).toBeTruthy()
    expect([...document.querySelectorAll('[data-hit]')].map((m) => m.textContent)).toEqual(['Repent'])
  })

  it('past the listed rows, one line says how many more there are', () => {
    const items = Array.from({ length: SEARCH_VERSE_ROWS }, (_, i) => ({
      key: `v${i}`, kind: 'verse' as const, title: `Psalms ${i + 1}:1`, text: 'Zaccheus'
    }))
    const { rerender } = render(<ScriptureSearchResults theme={T} search={state({ total: 61, items })} />)
    expect(document.querySelector('[data-search-more]')?.textContent).toBe('And 11 more. Another word will narrow it.')
    rerender(<ScriptureSearchResults theme={T} search={state({ total: SEARCH_VERSE_ROWS, items })} />)
    expect(document.querySelector('[data-search-more]')).toBeNull()
  })
})
