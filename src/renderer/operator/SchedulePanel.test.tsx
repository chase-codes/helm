// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IMPORT_NOTES_LABEL, SCHEDULE_HINT, SchedulePanel, type ScheduleRow } from './SchedulePanel'
import { themeFor } from '../../shared/theme'
import { railHint } from './railHints'

afterEach(cleanup)

function rows(overrides: Partial<ScheduleRow> = {}): ScheduleRow[] {
  return [
    {
      id: 'r1',
      title: 'John 3:16',
      meta: '1 verse · KJV',
      isCurrent: false,
      isSelected: false,
      isLive: false,
      isQueued: false,
      onClick: vi.fn(),
      onDoubleClick: vi.fn(),
      onContextMenu: vi.fn(),
      ...overrides
    }
  ]
}

const baseProps = {
  theme: themeFor('classic', 'dark'),
  width: 270,
  track: 'scripture' as const,
  setTrack: vi.fn(),
  value: '',
  onEntryChange: vi.fn(),
  onEntryKeyDown: vi.fn(),
  canAdd: false,
  addLabel: '',
  onAdd: vi.fn(),
  rows: rows()
}

describe('SchedulePanel', () => {
  it('offers + Import notes under the add chip, and says what a notes import added', () => {
    const onImportNotes = vi.fn()
    const onUndo = vi.fn()
    render(
      <SchedulePanel
        {...baseProps}
        onImportNotes={onImportNotes}
        notice={{ message: 'Added 9 verses and 3 quotes', onUndo }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: IMPORT_NOTES_LABEL }))
    expect(onImportNotes).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Added 9 verses and 3 quotes')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(onUndo).toHaveBeenCalledTimes(1)
  })

  it('titles Clear all with the Delete verb (decision 1)', () => {
    render(<SchedulePanel {...baseProps} onClearAll={vi.fn()} />)
    expect(screen.getByTitle('Delete every verse (undo for five seconds)')).toBeTruthy()
  })

  it('marks the selected row via data-selected', () => {
    render(<SchedulePanel {...baseProps} rows={rows({ isSelected: true })} />)
    const row = screen.getByText('John 3:16').closest('button') as HTMLButtonElement
    expect(row.getAttribute('data-selected')).toBe('true')
  })

  it('fires onClick on left-click and onContextMenu on right-click', () => {
    const onClick = vi.fn()
    const onContextMenu = vi.fn()
    render(<SchedulePanel {...baseProps} rows={rows({ onClick, onContextMenu })} />)
    const row = screen.getByText('John 3:16').closest('button') as HTMLButtonElement
    fireEvent.click(row)
    fireEvent.contextMenu(row)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onContextMenu).toHaveBeenCalledTimes(1)
  })

  it('fires a row onDoubleClick', () => {
    const onDoubleClick = vi.fn()
    render(<SchedulePanel {...baseProps} rows={[{ ...rows()[0], onDoubleClick }]} />)
    fireEvent.doubleClick(screen.getByText('John 3:16'))
    expect(onDoubleClick).toHaveBeenCalled()
  })

  it('renders the undo toast and fires onUndo', () => {
    const onUndo = vi.fn()
    render(<SchedulePanel {...baseProps} undo={{ label: 'John 3:16', onUndo }} />)
    expect(screen.getByText(/Deleted/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(onUndo).toHaveBeenCalledTimes(1)
  })

  it('renders the tail ghost dimmed and aria-hidden, without touching the input value', () => {
    render(<SchedulePanel {...baseProps} value="gen" ghost={{ kind: 'tail', text: 'esis' }} />)
    const input = screen.getByPlaceholderText(/Add verse/) as HTMLInputElement
    fireEvent.focus(input)
    expect(input.value).toBe('gen') // the ghost is NEVER in the value
    const ghost = document.querySelector('[data-ghost]') as HTMLElement
    expect(ghost).toBeTruthy()
    expect(ghost.getAttribute('aria-hidden')).toBe('true') // no double-reading the field
    expect(ghost.textContent).toBe('genesis') // transparent copy of "gen" + dim "esis"
    expect((ghost.querySelector('[data-ghost-text]') as HTMLElement).textContent).toBe('esis')
  })

  it('renders the alias ghost as an arrow to the book name', () => {
    render(<SchedulePanel {...baseProps} value="jhn" ghost={{ kind: 'alias', book: 'John' }} />)
    const input = screen.getByPlaceholderText(/Add verse/) as HTMLInputElement
    fireEvent.focus(input)
    expect(input.value).toBe('jhn')
    const text = document.querySelector('[data-ghost-text]') as HTMLElement
    expect(text.textContent).toBe(' → John')
  })

  it('renders no ghost when there is no completion', () => {
    render(<SchedulePanel {...baseProps} value="xyz" ghost={null} />)
    fireEvent.focus(screen.getByPlaceholderText(/Add verse/))
    expect(document.querySelector('[data-ghost]')).toBeNull()
  })

  it('renders no ghost when the prop is omitted entirely', () => {
    render(<SchedulePanel {...baseProps} value="John 3:16" />)
    fireEvent.focus(screen.getByPlaceholderText(/Add verse/))
    expect(document.querySelector('[data-ghost]')).toBeNull()
  })

  // Finding 1: the ghost is derived from builder state alone and knows nothing about focus,
  // but "space commits the book" is only true while the entry has focus — away from focus,
  // space goes to onGoLive instead. A stale ghost surviving a click-away would promise a
  // commit that space no longer performs, so the overlay must track focus itself.
  it('does not render the ghost overlay before the input is focused, even with a ghost prop', () => {
    render(<SchedulePanel {...baseProps} value="gen" ghost={{ kind: 'tail', text: 'esis' }} />)
    expect(document.querySelector('[data-ghost]')).toBeNull()
  })

  it('shows the ghost overlay once focused, and hides it again on blur', () => {
    render(<SchedulePanel {...baseProps} value="gen" ghost={{ kind: 'tail', text: 'esis' }} />)
    const input = screen.getByPlaceholderText(/Add verse/) as HTMLInputElement
    expect(document.querySelector('[data-ghost]')).toBeNull()
    fireEvent.focus(input)
    expect(document.querySelector('[data-ghost]')).toBeTruthy()
    fireEvent.blur(input)
    expect(document.querySelector('[data-ghost]')).toBeNull()
  })

  it('shows Clear all only when there are rows, and fires onClearAll', () => {
    const onClearAll = vi.fn()
    render(<SchedulePanel {...baseProps} onClearAll={onClearAll} />)
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(onClearAll).toHaveBeenCalledTimes(1)
  })

  it('hides Clear all when the schedule is empty', () => {
    render(<SchedulePanel {...baseProps} rows={[]} onClearAll={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
  })

  it('gives Clear all a real button footprint, not a text link (#86)', () => {
    render(<SchedulePanel {...baseProps} onClearAll={vi.fn()} />)
    const clear = screen.getByRole('button', { name: 'Clear all' })
    expect(clear.style.height).toBe('26px')
    expect(clear.style.padding).toBe('0px 10px')
  })

  it('invites the operator to act when the schedule is empty (#88)', () => {
    render(<SchedulePanel {...baseProps} rows={[]} />)
    const empty = screen.getByText(/No verses yet/)
    expect(empty.textContent).toMatch(/enter a reference above/)
    expect(empty.textContent).toMatch(/\+ Add/)
  })

  it('shows no empty state once the schedule has rows', () => {
    render(<SchedulePanel {...baseProps} />)
    expect(screen.queryByText(/No verses yet/)).toBeNull()
  })

  // Decision 3: a schedule click only cues; double-click is the take. No follow clause.
  it('explains the schedule gestures without promising the screen follows a click', () => {
    render(<SchedulePanel {...baseProps} />)
    expect(screen.getByText(railHint('reading', { follows: false, range: 'select a range' }))).toBeTruthy()
    expect(screen.queryByText(/screen follows/)).toBeNull()
  })

  it('gives a long schedule the room: the hint stays in the label tooltip', () => {
    const many: ScheduleRow[] = Array.from({ length: 4 }, (_, i) => ({ ...rows()[0], id: `r${i + 1}`, title: `John 3:${i + 1}` }))
    render(<SchedulePanel {...baseProps} rows={many} />)
    expect(document.querySelector('[data-rail-hint]')).toBeNull()
    expect(screen.getByText('SCRIPTURE SCHEDULE').getAttribute('title')).toBe(SCHEDULE_HINT)
  })

  it('leaves the hint to the empty state when there are no readings', () => {
    render(<SchedulePanel {...baseProps} rows={[]} />)
    expect(screen.queryByText(/Click a reading/)).toBeNull()
  })

  it('numbers the first nine rows; the tenth keeps the column, blank', () => {
    const many: ScheduleRow[] = Array.from({ length: 10 }, (_, i) => ({ ...rows()[0], id: `r${i + 1}`, title: `John 3:${i + 1}` }))
    render(<SchedulePanel {...baseProps} rows={many} />)
    const num = (title: string): string | null =>
      (screen.getByText(title).closest('button') as HTMLElement).querySelector('[data-row-number]')?.textContent ?? null
    expect(num('John 3:1')).toBe('1')
    expect(num('John 3:9')).toBe('9')
    expect(num('John 3:10')).toBeNull()
  })
})

// #85. Dynamic copy is fine as long as the container's footprint doesn't move. The chip is
// already full-width, so a long reference can't widen it — but without clipping it wraps to
// a second line, which pushes the schedule below it down instead.
describe('SchedulePanel — the + Add chip holds a fixed footprint (#85)', () => {
  it('clips a long reference to one line rather than growing taller', () => {
    render(
      <SchedulePanel
        {...baseProps}
        canAdd
        addLabel="+ Add 1 Chronicles 12:23–40 (Amplified Classic Edition)"
      />
    )
    const chip = screen.getByText(/^\+ Add 1 Chronicles/).closest('button') as HTMLButtonElement
    expect(chip.style.whiteSpace).toBe('nowrap')
    expect(chip.style.overflow).toBe('hidden')
    expect(chip.style.textOverflow).toBe('ellipsis')
  })
})

describe('SchedulePanel — search results rail', () => {
  it('renders search results in place of the schedule while searching', () => {
    render(
      <SchedulePanel
        {...baseProps}
        value="zacch"
        search={{
          query: 'zacch', tokens: ['zacch'], abbr: 'KJV', total: 1,
          items: [{ key: 'v', kind: 'verse', heading: 'VERSES', title: 'Luke 19:2', text: 'a man named Zaccheus' }],
          highlighted: 0, onHover: vi.fn(), onPick: vi.fn(), onActivate: vi.fn(), noVersion: false, settled: true
        }}
      />
    )
    expect(screen.getByText('1 VERSE · KJV')).toBeTruthy()
    expect(screen.queryByText('SCRIPTURE SCHEDULE')).toBeNull()
    expect(screen.queryByText('John 3:16')).toBeNull() // the schedule row is not shown
    expect(screen.getByPlaceholderText(/Add verse/)).toBeTruthy() // entry stays
  })
})

describe('SchedulePanel: live and queued signals (rule 1, decisions 3 and 7)', () => {
  const T = themeFor('classic', 'dark')
  const rgb = (hex: string): string => {
    const n = parseInt(hex.slice(1), 16)
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
  }
  const row = (): HTMLButtonElement => screen.getByText('John 3:16').closest('button') as HTMLButtonElement

  it('a current row that is not on screen wears the scripture colour, never red', () => {
    render(<SchedulePanel {...baseProps} rows={rows({ isCurrent: true })} />)
    expect(row().style.boxShadow).toContain(T.scripture)
    expect(within(row()).queryByText('LIVE')).toBeNull()
    expect((within(row()).getByText('CUED') as HTMLElement).style.color).toBe(rgb(T.dim))
  })

  it('the live row wears the red ring and the LIVE badge', () => {
    render(<SchedulePanel {...baseProps} rows={rows({ isCurrent: true, isLive: true })} />)
    expect(row().style.boxShadow).toBe(`inset 0 0 0 2px ${T.live}`)
    expect(within(row()).getByText('LIVE')).toBeTruthy()
  })

  it('a queued row says QUEUED in the scripture colour', () => {
    render(<SchedulePanel {...baseProps} rows={rows({ isQueued: true, isSelected: true })} />)
    const badge = within(row()).getByText('QUEUED') as HTMLElement
    expect(badge.style.color).toBe(rgb(T.scripture))
  })

  it('the selection ring is the scripture colour, not gold', () => {
    render(<SchedulePanel {...baseProps} rows={rows({ isSelected: true })} />)
    expect(row().style.boxShadow).toContain(T.scripture)
    expect(row().style.boxShadow).not.toContain(T.accent)
  })
})
