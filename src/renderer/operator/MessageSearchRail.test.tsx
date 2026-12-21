// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { MessageSearchRail, QUOTE_SCHEDULE_HINT, type MsgScheduleRow } from './MessageSearchRail'
import { themeFor } from '../../shared/theme'

afterEach(cleanup)

const baseProps = {
  theme: themeFor('classic', 'dark'),
  q: '',
  onQChange: vi.fn(),
  scopeLabel: null,
  onClearScope: vi.fn(),
  tapeRows: [],
  quoteRows: [],
  scheduleRows: [],
  hasTapes: true,
  onImportMessages: vi.fn()
}

const scheduleRow = (over: Partial<MsgScheduleRow> = {}): MsgScheduleRow => ({
  id: 'q1',
  title: 'Faith',
  meta: '¶2 · Tape 47-0412',
  isCurrent: false,
  isSelected: false,
  isLive: false,
  isQueued: false,
  onClick: vi.fn(),
  onDoubleClick: vi.fn(),
  onContextMenu: vi.fn(),
  ...over
})

describe('MessageSearchRail — double-click to go live (#58)', () => {
  it('fires onDoubleClick on a tape row', () => {
    const onDoubleClick = vi.fn()
    const tapeRows = [{ id: 'm1', title: 'Faith', meta: 'Tape 47-0412', onClick: vi.fn(), onDoubleClick }]
    render(<MessageSearchRail {...baseProps} q="faith" tapeRows={tapeRows} />)
    fireEvent.doubleClick(screen.getByText('Faith').closest('button') as HTMLButtonElement)
    expect(onDoubleClick).toHaveBeenCalled()
  })

  it('fires onDoubleClick on a quote row', () => {
    const onDoubleClick = vi.fn()
    const quoteRows = [{ id: 'm1:1', title: '¶2', preview: 'Second paragraph', onClick: vi.fn(), onDoubleClick }]
    render(<MessageSearchRail {...baseProps} q="faith" quoteRows={quoteRows} />)
    fireEvent.doubleClick(screen.getByText('¶2').closest('button') as HTMLButtonElement)
    expect(onDoubleClick).toHaveBeenCalled()
  })

  it('shows the tape number beside a quote result when it is given', () => {
    const row = { id: 'm1:1', title: 'The Serpent\'s Seed — ¶149', preview: 'God is bringing His sons', onClick: vi.fn(), onDoubleClick: vi.fn() }
    const { rerender } = render(<MessageSearchRail {...baseProps} q="sons" quoteRows={[{ ...row, tapeNo: '58-0928E' }]} />)
    expect(screen.getByText('58-0928E')).toBeTruthy()
    rerender(<MessageSearchRail {...baseProps} q="sons" quoteRows={[row]} />)
    expect(screen.queryByText('58-0928E')).toBeNull()
  })

  it('fires onDoubleClick on a schedule row', () => {
    const onDoubleClick = vi.fn()
    render(<MessageSearchRail {...baseProps} scheduleRows={[scheduleRow({ onDoubleClick })]} />)
    fireEvent.doubleClick(screen.getByText('Faith').closest('button') as HTMLButtonElement)
    expect(onDoubleClick).toHaveBeenCalled()
  })
})

describe('MessageSearchRail — quote schedule list kit (#90, #88, #86)', () => {
  const rowFor = (title: string): HTMLButtonElement =>
    screen.getByText(title).closest('button') as HTMLButtonElement

  it('fires onContextMenu on a schedule row', () => {
    const onContextMenu = vi.fn()
    render(<MessageSearchRail {...baseProps} scheduleRows={[scheduleRow({ onContextMenu })]} />)
    fireEvent.contextMenu(rowFor('Faith'))
    expect(onContextMenu).toHaveBeenCalled()
  })

  it('passes the click event through so the caller can read shiftKey', () => {
    const onClick = vi.fn()
    render(<MessageSearchRail {...baseProps} scheduleRows={[scheduleRow({ onClick })]} />)
    fireEvent.click(rowFor('Faith'), { shiftKey: true })
    expect(onClick.mock.calls[0][0].shiftKey).toBe(true)
  })

  it('marks a selected row so a range reads as one block', () => {
    render(
      <MessageSearchRail
        {...baseProps}
        scheduleRows={[scheduleRow({ isSelected: true }), scheduleRow({ id: 'q2', title: 'Hope' })]}
      />
    )
    expect(rowFor('Faith').getAttribute('data-selected')).toBe('true')
    expect(rowFor('Hope').getAttribute('data-selected')).toBeNull()
  })

  it('names the add chip when tapes exist but the schedule is empty (#88)', () => {
    render(<MessageSearchRail {...baseProps} scheduleRows={[]} hasTapes />)
    const empty = screen.getByText(/No quotes yet/)
    expect(empty.querySelector('b')?.textContent).toBe('+ Add')
  })

  it('points at the import when no tapes are installed at all (#88)', () => {
    render(<MessageSearchRail {...baseProps} scheduleRows={[]} hasTapes={false} />)
    expect(screen.getByText(/No tapes yet/)).toBeTruthy()
    // The empty state names the header's + Import rather than carrying a one-off button
    // of its own (the Slides rail's grammar).
    expect(screen.getByText(/bring one in with/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '+ Import' })).toBeTruthy()
  })

  // Import is the secondary row under the add chip, as on Songs; the list header's right
  // slot belongs to Clear all, as on Scripture. Present during a search too.
  it('carries + Import at the top of the rail, under the add chip', () => {
    const onImportMessages = vi.fn()
    render(
      <MessageSearchRail
        {...baseProps}
        q="faith"
        add={{ label: '+ Add ¶3', onAdd: vi.fn(), planned: false }}
        onImportMessages={onImportMessages}
      />
    )
    const add = screen.getByRole('button', { name: '+ Add ¶3' })
    const imp = screen.getByRole('button', { name: '+ Import' })
    expect(add.compareDocumentPosition(imp) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(imp)
    expect(onImportMessages).toHaveBeenCalledTimes(1)
  })

  // A real secondary button, not a text link: the add chip's footprint with an outline
  // in place of the track tint (controls.ts railSecondaryStyle).
  it('+ Import is an outlined button the size of the add chip', () => {
    render(<MessageSearchRail {...baseProps} add={{ label: '+ Add ¶3', onAdd: vi.fn(), planned: false }} />)
    const add = screen.getByRole('button', { name: '+ Add ¶3' })
    const imp = screen.getByRole('button', { name: '+ Import' })
    expect(imp.style.height).toBe(add.style.height)
    expect(imp.style.borderRadius).toBe(add.style.borderRadius)
    expect(imp.style.fontSize).toBe(add.style.fontSize)
    expect(imp.style.boxShadow).toContain('inset 0 0 0 1px')
    expect(imp.style.background).toBe('transparent')
  })

  it('Clear all sits in the QUOTE SCHEDULE header once the schedule has rows', () => {
    const onClearAll = vi.fn()
    render(<MessageSearchRail {...baseProps} scheduleRows={[scheduleRow()]} onClearAll={onClearAll} />)
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(onClearAll).toHaveBeenCalledTimes(1)
  })

  it('offers no Clear all on an empty schedule', () => {
    render(<MessageSearchRail {...baseProps} scheduleRows={[]} onClearAll={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
  })

  it('shows no empty state once the schedule has rows', () => {
    render(<MessageSearchRail {...baseProps} scheduleRows={[scheduleRow()]} hasTapes={false} />)
    expect(screen.queryByText(/No tapes yet/)).toBeNull()
    expect(screen.queryByText(/Search above to find a quote/)).toBeNull()
  })

  it('renders the undo toast and fires onUndo (#86)', () => {
    const onUndo = vi.fn()
    render(<MessageSearchRail {...baseProps} undo={{ label: '¶2', onUndo }} />)
    expect(screen.getByText(/Deleted/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(onUndo).toHaveBeenCalledTimes(1)
  })

  it('shows no undo toast when nothing is pending', () => {
    render(<MessageSearchRail {...baseProps} />)
    expect(screen.queryByText(/Deleted/)).toBeNull()
  })
})

describe('MessageSearchRail: the quote schedule hint', () => {
  it('explains the gestures while the schedule is short, without a follow clause', () => {
    render(<MessageSearchRail {...baseProps} scheduleRows={[scheduleRow()]} />)
    expect(screen.getByText(QUOTE_SCHEDULE_HINT)).toBeTruthy()
    expect(QUOTE_SCHEDULE_HINT).not.toMatch(/screen follows/)
  })

  it('keeps it in the label tooltip once the schedule is long, and leaves an empty one to its invitation', () => {
    const many = ['q1', 'q2', 'q3', 'q4'].map((id) => scheduleRow({ id, title: `Quote ${id}` }))
    const { rerender } = render(<MessageSearchRail {...baseProps} scheduleRows={many} />)
    expect(document.querySelector('[data-rail-hint]')).toBeNull()
    expect(screen.getByText('QUOTE SCHEDULE').getAttribute('title')).toBe(QUOTE_SCHEDULE_HINT)
    rerender(<MessageSearchRail {...baseProps} scheduleRows={[]} />)
    expect(document.querySelector('[data-rail-hint]')).toBeNull()
  })
})

describe('MessageSearchRail: + Add files the cued paragraph', () => {
  it('renders the add chip at the top of the rail and fires onAdd', () => {
    const onAdd = vi.fn()
    render(<MessageSearchRail {...baseProps} add={{ label: '+ Add ¶3', onAdd, planned: false }} />)
    const chip = screen.getByRole('button', { name: '+ Add ¶3' })
    // Above the list header: one add chip, top of every rail.
    expect(chip.compareDocumentPosition(screen.getByText('QUOTE SCHEDULE')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(chip)
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it('stays mounted while a search has the rail, so a found quote can be filed', () => {
    render(<MessageSearchRail {...baseProps} q="faith" add={{ label: '+ Add ¶3', onAdd: vi.fn(), planned: false }} />)
    expect(screen.getByRole('button', { name: '+ Add ¶3' })).toBeTruthy()
  })

  it('ghosts in place, rather than vanishing, when the cued paragraph is already planned', () => {
    const onAdd = vi.fn()
    render(<MessageSearchRail {...baseProps} add={{ label: '+ Add ¶3', onAdd, planned: true }} />)
    const chip = screen.getByRole('button', { name: '+ Add ¶3' }) as HTMLButtonElement
    expect(chip.disabled).toBe(true)
    fireEvent.click(chip)
    expect(onAdd).not.toHaveBeenCalled()
  })
})

describe('MessageSearchRail: live and queued signals (rule 1, decision 7)', () => {
  const T = themeFor('classic', 'dark')
  const rgb = (hex: string): string => {
    const n = parseInt(hex.slice(1), 16)
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
  }
  const row = (): HTMLButtonElement => screen.getByText('Faith').closest('button') as HTMLButtonElement

  it('a current quote that is not on screen gets the message colour, never red', () => {
    render(<MessageSearchRail {...baseProps} scheduleRows={[scheduleRow({ isCurrent: true })]} />)
    expect(row().style.boxShadow).not.toContain(T.live)
    expect((within(row()).getByText('CUED') as HTMLElement).style.color).toBe(rgb(T.dim))
  })

  it('the live quote rings red with LIVE; a queued one says QUEUED', () => {
    const { rerender } = render(
      <MessageSearchRail {...baseProps} scheduleRows={[scheduleRow({ isCurrent: true, isLive: true })]} />
    )
    expect(row().style.boxShadow).toBe(`inset 0 0 0 2px ${T.live}`)
    expect(within(row()).getByText('LIVE')).toBeTruthy()
    rerender(<MessageSearchRail {...baseProps} scheduleRows={[scheduleRow({ isCurrent: true, isQueued: true })]} />)
    expect((within(row()).getByText('QUEUED') as HTMLElement).style.color).toBe(rgb(T.message))
  })

  it('the selection ring is the message colour, not gold', () => {
    render(<MessageSearchRail {...baseProps} scheduleRows={[scheduleRow({ isSelected: true })]} />)
    expect(row().style.boxShadow).toContain(T.message)
    expect(row().style.boxShadow).not.toContain(T.accent)
  })
})

describe('MessageSearchRail — results from the keyboard', () => {
  const fn = (): Mock<() => void> => vi.fn<() => void>()
  const rows = (): {
    tapeRows: { id: string; title: string; meta: string; onClick: Mock<() => void>; onDoubleClick: Mock<() => void> }[]
    quoteRows: { id: string; title: string; preview: string; onClick: Mock<() => void>; onDoubleClick: Mock<() => void> }[]
  } => ({
    tapeRows: [{ id: 'm1', title: 'Faith', meta: 'Tape 47-0412', onClick: fn(), onDoubleClick: fn() }],
    quoteRows: [
      { id: 'm1:1', title: '¶2', preview: 'Second paragraph', onClick: fn(), onDoubleClick: fn() },
      { id: 'm1:2', title: '¶3', preview: 'Third paragraph', onClick: fn(), onDoubleClick: fn() }
    ]
  })
  const highlighted = (): string | null | undefined =>
    document.querySelector('[data-highlighted]')?.getAttribute('data-msg-result')
  const box = (): HTMLInputElement => screen.getByRole('textbox') as HTMLInputElement

  it('rests on the first quote, and the arrows walk tapes and quotes without leaving the list', () => {
    render(<MessageSearchRail {...baseProps} q="faith" {...rows()} />)
    expect(highlighted()).toBe('1')
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    expect(highlighted()).toBe('0')
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(highlighted()).toBe('2')
  })

  it('Enter on the cued or queued quote takes it instead of clicking it again', () => {
    const r = rows()
    const quoteRows = [{ ...r.quoteRows[0], isCued: true }, { ...r.quoteRows[1], isQueued: true }]
    render(<MessageSearchRail {...baseProps} q="faith" tapeRows={[]} quoteRows={quoteRows} />)
    fireEvent.keyDown(box(), { key: 'Enter' })
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(quoteRows[0].onDoubleClick).toHaveBeenCalledTimes(1)
    expect(quoteRows[1].onDoubleClick).toHaveBeenCalledTimes(1)
    expect(quoteRows[0].onClick).not.toHaveBeenCalled()
  })

  it('waits while the rows still answer the previous query', () => {
    const r = rows()
    render(<MessageSearchRail {...baseProps} q="faith" stale {...r} />)
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true })
    expect(highlighted()).toBe('1')
    expect(r.quoteRows[0].onDoubleClick).not.toHaveBeenCalled()
  })

  it.each([{ stale: true }, { blocked: true }])('blocks both pointer and keyboard gestures while %o', (guard) => {
    const r = rows()
    render(<MessageSearchRail {...baseProps} q="faith" {...r} {...guard} />)
    for (const button of document.querySelectorAll('[data-msg-result]')) {
      fireEvent.click(button)
      fireEvent.doubleClick(button)
    }
    fireEvent.keyDown(box(), { key: 'Enter' })
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true })
    for (const row of [...r.tapeRows, ...r.quoteRows]) {
      expect(row.onClick).not.toHaveBeenCalled()
      expect(row.onDoubleClick).not.toHaveBeenCalled()
    }
  })

  it('does not take on a held Enter or one composing a word', () => {
    const r = rows()
    render(<MessageSearchRail {...baseProps} q="faith" {...r} />)
    fireEvent.keyDown(box(), { key: 'Enter', repeat: true, shiftKey: true })
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true, shiftKey: true })
    expect(r.quoteRows[0].onDoubleClick).not.toHaveBeenCalled()
  })

  it('keeps keys on a focused result local, even when another row has the highlight', () => {
    const r = rows()
    const page = vi.fn()
    render(<div onKeyDown={page}><MessageSearchRail {...baseProps} q="faith" {...r} /></div>)
    const tape = screen.getByText('Faith').closest('button')!
    fireEvent.keyDown(tape, { key: 'Enter' })
    expect(r.tapeRows[0].onClick).toHaveBeenCalledTimes(1)
    expect(r.quoteRows[0].onClick).not.toHaveBeenCalled()
    fireEvent.keyDown(tape, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByText('¶2').closest('button'))
    expect(page).not.toHaveBeenCalled()
  })

  it('keeps the first quote in reach for common words and makes more tapes accessible', () => {
    const r = rows()
    const tapeRows = Array.from({ length: 400 }, (_, i) => ({ ...r.tapeRows[0], id: String(i), title: `Tape ${i}` }))
    render(<MessageSearchRail {...baseProps} q="faith" {...r} tapeRows={tapeRows} />)
    expect(highlighted()).toBe('3')
    expect(document.querySelectorAll('[data-msg-result]')).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'Show more tapes (397)' }))
    expect(document.activeElement).toBe(screen.getByText('Tape 3').closest('button'))
    expect(document.querySelectorAll('[data-msg-result]')).toHaveLength(17)
  })

  it('does not hold the results open for a non-pointer tape activation', () => {
    const r = rows()
    render(<MessageSearchRail {...baseProps} q="faith" {...r} />)
    fireEvent.click(screen.getByText('Faith'), { detail: 0 })
    expect(r.tapeRows[0].onClick).toHaveBeenCalledWith(false)
  })

  it('keeps a paged, scrolled tape under the pointer while the box clears', () => {
    const r = rows()
    const tapeRows = Array.from({ length: 20 }, (_, i) => ({ ...r.tapeRows[0], id: String(i), title: `Tape ${i}` }))
    const view = render(<MessageSearchRail {...baseProps} q="faith" {...r} tapeRows={tapeRows} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show more tapes (17)' }))
    const row = screen.getByText('Tape 14').closest('button')!
    const list = row.parentElement!
    list.scrollTop = 340
    fireEvent.click(row, { detail: 1 })
    expect(r.tapeRows[0].onClick).toHaveBeenCalledWith(true)
    const release = vi.fn()
    view.rerender(<MessageSearchRail {...baseProps} tapeRows={tapeRows} heldTape={{ id: '14', release }} scopeLabel="Tape 14" />)
    expect(row.isConnected).toBe(true)
    expect(highlighted()).toBe('14')
    expect(list.scrollTop).toBe(340)
    fireEvent.doubleClick(row)
    expect(r.tapeRows[0].onDoubleClick).toHaveBeenCalledOnce()
    fireEvent.mouseLeave(row)
    expect(release).toHaveBeenCalledOnce()
  })

  it('a resting pointer does not take the highlight, a moving one does', () => {
    render(<MessageSearchRail {...baseProps} q="faith" {...rows()} />)
    const third = document.querySelector('[data-msg-result="2"]') as HTMLElement
    fireEvent.mouseEnter(third)
    expect(highlighted()).toBe('1')
    fireEvent.mouseMove(third)
    expect(highlighted()).toBe('2')
  })

  it('Enter clicks the highlighted row and Shift+Enter double-clicks it', () => {
    const r = rows()
    render(<MessageSearchRail {...baseProps} q="faith" {...r} />)
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(r.quoteRows[0].onClick).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true })
    expect(r.quoteRows[1].onDoubleClick).toHaveBeenCalledTimes(1)
    expect(r.quoteRows[1].onClick).not.toHaveBeenCalled()
  })

  it('inside a tape the highlight starts on the first quote', () => {
    render(<MessageSearchRail {...baseProps} q="faith" scopeLabel="Faith" {...rows()} />)
    expect(highlighted()).toBe('1')
  })

  it('a new query puts the highlight back on the top row', () => {
    const r = rows()
    const { rerender } = render(<MessageSearchRail {...baseProps} q="faith" {...r} />)
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(highlighted()).toBe('2')
    rerender(<MessageSearchRail {...baseProps} q="faiths" {...r} />)
    expect(highlighted()).toBe('1')
  })

  it('leaves Mod chords and an empty box alone', () => {
    const r = rows()
    const { rerender } = render(<MessageSearchRail {...baseProps} q="faith" {...r} />)
    fireEvent.keyDown(box(), { key: 'Enter', metaKey: true })
    expect(r.quoteRows[0].onClick).not.toHaveBeenCalled()
    rerender(<MessageSearchRail {...baseProps} q="" {...r} />)
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(r.quoteRows[0].onClick).not.toHaveBeenCalled()
  })

  it('bolds the matched words of a preview', () => {
    const quoteRows = [
      {
        id: 'm1:1',
        title: '¶2',
        preview: 'the Rapture of the church',
        previewSegs: [
          { text: 'the ', hit: false },
          { text: 'Rapture', hit: true },
          { text: ' of the church', hit: false }
        ],
        onClick: vi.fn(),
        onDoubleClick: vi.fn()
      }
    ]
    render(<MessageSearchRail {...baseProps} q="rapture" quoteRows={quoteRows} />)
    const hits = document.querySelectorAll('[data-hit]')
    expect(Array.from(hits).map((el) => el.textContent)).toEqual(['Rapture'])
  })
})

it('keeps Enter and arrows on search controls away from page transport, even while pending', () => {
  const page = vi.fn()
  render(<div onKeyDown={page}>
    <MessageSearchRail {...baseProps} q="faith" stale scopeLabel="Faith" add={{label:'+ Add ¶1',planned:false,onAdd:vi.fn()}} />
  </div>)
  for (const button of screen.getAllByRole('button')) {
    expect(fireEvent.keyDown(button, {key:'Enter'})).toBe(true)
    expect(fireEvent.keyDown(button, {key:'Enter',repeat:true})).toBe(false)
    fireEvent.keyDown(button, {key:'ArrowDown'})
  }
  expect(page).not.toHaveBeenCalled()
})
