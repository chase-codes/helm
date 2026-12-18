// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NotesImport, NOTES_EMPTY, NOTES_NONE, NOTES_REVIEW_DEBOUNCE_MS } from './NotesImport'
import { ThemeCtx } from './ThemeCtx'
import { themeFor } from '../../shared/theme'
import type { NotesReview, NotesRow } from '../../shared/notes/review'

const T = themeFor('classic', 'dark')

const reading = (
  from: number,
  to: number
): { book: string; ch: number; from: number; to: number } => ({ book: 'John', ch: 1, from, to })
const row = (over: Partial<NotesRow>): NotesRow => ({
  id: 'n0',
  kind: 'verse',
  line: 1,
  start: 0,
  end: 10,
  source: 'John 1:1-3',
  meta: '',
  flag: null,
  choices: [
    {
      label: '',
      title: 'John 1:1–3',
      preview: 'In the beginning',
      readings: [reading(1, 3)],
      quotes: []
    }
  ],
  chosen: 0,
  checked: true,
  ...over
})
const MISMATCH = row({
  flag: { tone: 'check', text: 'The header says John 1:1–3. Printed under it: John 1:1–4.' },
  choices: [
    {
      label: 'As printed',
      title: 'John 1:1–4',
      preview: 'In the beginning',
      readings: [reading(1, 4)],
      quotes: []
    },
    {
      label: 'As headed',
      title: 'John 1:1–3',
      preview: 'In the beginning',
      readings: [reading(1, 3)],
      quotes: []
    }
  ]
})
const QUOTE = row({
  id: 'n1',
  kind: 'quote',
  line: 4,
  source: '65-1204',
  meta: 'The Rapture · 65-1204',
  choices: [
    {
      label: '',
      title: '¶76',
      preview: 'Now, the Rapture',
      readings: [],
      quotes: [{ msgId: 'rapture', ord: 1, label: '76', part: null }]
    }
  ]
})
const IN_SCHEDULE = row({
  id: 'n2',
  line: 6,
  source: 'Romans 8:28',
  checked: false,
  flag: { tone: 'info', text: 'Already in the schedule.' },
  choices: [
    {
      label: '',
      title: 'Romans 8:28',
      preview: '',
      readings: [{ book: 'Romans', ch: 8, from: 28, to: 28 }],
      quotes: []
    }
  ]
})
const MISSING = row({
  id: 'n3',
  kind: 'note',
  line: 8,
  source: '63-0318',
  choices: [],
  checked: false,
  flag: { tone: 'check', text: 'Tape 63-0318 is not in the library.' }
})

let review: ReturnType<typeof vi.fn>
let file: ReturnType<typeof vi.fn>
let readFile: ReturnType<typeof vi.fn>

function mount(
  result: NotesReview,
  props: Partial<Parameters<typeof NotesImport>[0]> = {}
): { onClose: ReturnType<typeof vi.fn>; onFiled: ReturnType<typeof vi.fn> } {
  review = vi.fn(() => Promise.resolve(result))
  file = vi.fn(() => Promise.resolve({ readingIds: ['r1'], quoteIds: ['q1'] }))
  readFile = vi.fn(() => Promise.resolve({ ok: true, text: 'from the file' }))
  ;(window as unknown as { helm: unknown }).helm = { notes: { review, file, readFile } }
  const onClose = vi.fn()
  const onFiled = vi.fn()
  render(
    <ThemeCtx.Provider value={T}>
      <NotesImport open onClose={onClose} onFiled={onFiled} {...props} />
    </ThemeCtx.Provider>
  )
  return { onClose, onFiled }
}

async function paste(text: string): Promise<void> {
  fireEvent.change(screen.getByLabelText('The notes'), { target: { value: text } })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(NOTES_REVIEW_DEBOUNCE_MS)
  })
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('NotesImport', () => {
  it('opens empty: an invitation, and an Add button with nothing to add', async () => {
    mount({ rows: [], hasBible: true, hasTapes: true })
    await act(async () => {})
    expect(screen.getByText(NOTES_EMPTY)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)
    expect(review).not.toHaveBeenCalled()
  })

  it('reads pasted notes and names what one click will add', async () => {
    mount({ rows: [MISMATCH, QUOTE, IN_SCHEDULE, MISSING], hasBible: true, hasTapes: true })
    await paste('John 1:1-3 ...')
    expect(review).toHaveBeenCalledWith('John 1:1-3 ...')
    expect(
      screen.getByText('The header says John 1:1–3. Printed under it: John 1:1–4.')
    ).toBeTruthy()
    expect(document.querySelector('[data-notes-summary]')?.textContent).toBe(
      '2 verses · 1 quote · 2 to check'
    )
    // The row already in the schedule starts unticked, so it is not counted.
    expect(screen.getByRole('button', { name: 'Add 1 verse and 1 quote' })).toBeTruthy()
  })

  it('files the ticked rows with the choice made on a flagged one', async () => {
    const { onClose, onFiled } = mount({
      rows: [MISMATCH, QUOTE, IN_SCHEDULE, MISSING],
      hasBible: true,
      hasTapes: true
    })
    await paste('notes')
    fireEvent.click(screen.getByRole('button', { name: 'As headed' }))
    fireEvent.click(screen.getByLabelText('Add Romans 8:28'))
    fireEvent.click(screen.getByLabelText('Add ¶76'))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add 2 verses' }))
    })
    expect(file).toHaveBeenCalledWith({
      readings: [reading(1, 3), { book: 'Romans', ch: 8, from: 28, to: 28 }],
      quotes: []
    })
    expect(onClose).toHaveBeenCalled()
    expect(onFiled).toHaveBeenCalledWith({ readingIds: ['r1'], quoteIds: ['q1'] }, 'Added 2 verses')
  })

  it('a note row has nothing to tick', async () => {
    mount({ rows: [MISSING], hasBible: true, hasTapes: true })
    await paste('63-0318')
    expect((screen.getByLabelText('63-0318') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('says so when the notes hold nothing it can file, and when no Bible is installed', async () => {
    mount({ rows: [], hasBible: true, hasTapes: true })
    await paste('Announcements for the week')
    expect(screen.getByText(NOTES_NONE)).toBeTruthy()
    cleanup()
    mount({ rows: [row({})], hasBible: false, hasTapes: true })
    await paste('John 1:1-3')
    expect(screen.getByText(/Install a Bible in Settings → Bibles/)).toBeTruthy()
  })

  it('a slow answer for older text never replaces the newer one', async () => {
    mount({ rows: [], hasBible: true, hasTapes: true })
    let resolveOld: (r: NotesReview) => void = () => {}
    review.mockImplementationOnce(() => new Promise<NotesReview>((res) => (resolveOld = res)))
    await paste('old')
    review.mockImplementationOnce(() =>
      Promise.resolve({ rows: [QUOTE], hasBible: true, hasTapes: true })
    )
    await paste('new')
    await act(async () => resolveOld({ rows: [MISMATCH], hasBible: true, hasTapes: true }))
    expect(screen.getByText('¶76')).toBeTruthy()
    expect(screen.queryByText('John 1:1–4')).toBeNull()
  })

  it('reads a chosen file into the notes, or says why it could not', async () => {
    mount({ rows: [], hasBible: true, hasTapes: true })
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const f = new File(['x'], 'Sunday.docx')
    await act(async () => {
      fireEvent.change(input, { target: { files: [f] } })
    })
    await vi.waitFor(() => expect(readFile).toHaveBeenCalledWith('Sunday.docx', expect.anything()))
    await act(async () => {})
    expect((screen.getByLabelText('The notes') as HTMLTextAreaElement).value).toBe('from the file')
    expect(screen.getByText('Sunday.docx')).toBeTruthy()

    readFile.mockImplementationOnce(() =>
      Promise.resolve({ ok: false, error: 'That is an old Word file (.doc).' })
    )
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['x'], 'old.doc')] } })
    })
    await vi.waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('That is an old Word file (.doc).')
    )
  })

  it('owns the keyboard: Escape closes, Mod+Enter adds, plain keys stop at the dialog', async () => {
    const { onClose } = mount({ rows: [QUOTE], hasBible: true, hasTapes: true })
    await paste('65-1204 ¶76')
    const behind = vi.fn()
    document.addEventListener('keydown', behind)
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(behind).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'F', ctrlKey: true })
    expect(behind).toHaveBeenCalledTimes(1)
    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'Enter', ctrlKey: true })
    })
    expect(file).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
    document.removeEventListener('keydown', behind)
  })

  it('nothing is added from a list that is older than the notes in the box', async () => {
    mount({ rows: [QUOTE], hasBible: true, hasTapes: true })
    await paste('65-1204 ¶76')
    const add = screen.getByRole('button', { name: 'Add 1 quote' }) as HTMLButtonElement
    expect(add.disabled).toBe(false)
    fireEvent.change(screen.getByLabelText('The notes'), { target: { value: 'John 1:1' } })
    expect(add.disabled).toBe(true)
    fireEvent.keyDown(document.body, { key: 'Enter', ctrlKey: true })
    await act(async () => {})
    expect(file).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOTES_REVIEW_DEBOUNCE_MS)
    })
    expect(add.disabled).toBe(false)
  })

  it('Escape waits while the rows are being added', async () => {
    const { onClose } = mount({ rows: [QUOTE], hasBible: true, hasTapes: true })
    await paste('65-1204 ¶76')
    file.mockImplementationOnce(() => new Promise(() => {}))
    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'Enter', ctrlKey: true })
    })
    expect(file).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })
})
