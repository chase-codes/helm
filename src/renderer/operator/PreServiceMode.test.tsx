// @vitest-environment jsdom
import { render, screen, fireEvent, createEvent, cleanup, act, within, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest'
import type { JSX } from 'react'
import { PRE_RAIL_HINT, PreServiceMode } from './PreServiceMode'
import type { ModeKeyHandlerRef } from './App'
import { ThemeCtx } from './ThemeCtx'
import { themeFor } from '../../shared/theme'
import type { PreCard, PreState, PresentationState } from '../../shared/types'
import { settleAndClear } from '../../test/mocks'
import { railHint } from './railHints'
import { TRANSPORT_VERB_W } from './transport'
import { preVerbs } from './preTransport'

// A card's title is on its rail row and, while it is cued, in the centre pane's header
// row, so rows are found inside the rail.
const rail = (): HTMLElement => document.querySelector('[data-pre-rail]') as HTMLElement
const railRow = (title: string): HTMLElement => within(rail()).getByText(title).closest('button') as HTMLElement
const mounted = (): Promise<HTMLElement> => waitFor(() => within(rail()).getByText('Greeting'))


// This project's vitest config does not set `globals: true`, so
// @testing-library/react's auto afterEach(cleanup) never registers; without
// this, DOM from one test leaks into the next.
afterEach(cleanup)

const cards: PreCard[] = [
  { id: 'a', type: 'message', title: 'Greeting', headline: 'Welcome', enabled: true },
  { id: 'b', type: 'verse', title: 'Psalm 122:1', ref: 'Psalm 122:1', text: 'I was glad…', enabled: true }
]

const baseState: PreState = {
  engaged: false,
  loopOn: true,
  idx: 0,
  dwellS: 12,
  cards
}

const NOTHING_LIVE: PresentationState = { output: 'black', liveKey: null, liveSnap: null, cuedKey: null, cuedSnap: null }
const SONG_LIVE: PresentationState = {
  output: 'live',
  liveKey: 'song:abc:0',
  liveSnap: { kind: 'lyrics', label: 'Amazing Grace', lines: ['x'] },
  cuedKey: null,
  cuedSnap: null
}
const cardLive = (id: string): PresentationState => ({
  output: 'live',
  liveKey: `pre:${id}`,
  liveSnap: { kind: 'title', title: 'Greeting' },
  cuedKey: null,
  cuedSnap: null
})

function installHelmStub(
  state: PreState,
  pres: PresentationState = NOTHING_LIVE
): {
  showCard: ReturnType<typeof vi.fn>
  showNow: ReturnType<typeof vi.fn>
  takeCard: ReturnType<typeof vi.fn>
  removeCard: ReturnType<typeof vi.fn>
  restoreCard: ReturnType<typeof vi.fn>
  step: ReturnType<typeof vi.fn>
  engage: ReturnType<typeof vi.fn>
  disengage: ReturnType<typeof vi.fn>
  setOutput: ReturnType<typeof vi.fn>
  saveCard: ReturnType<typeof vi.fn>
  moveCard: ReturnType<typeof vi.fn>
} {
  const showCard = vi.fn()
  const showNow = vi.fn()
  const takeCard = vi.fn()
  const removeCard = vi.fn()
  const restoreCard = vi.fn()
  const step = vi.fn()
  const engage = vi.fn()
  const disengage = vi.fn()
  const setOutput = vi.fn()
  const saveCard = vi.fn()
  const moveCard = vi.fn()
  ;(window as unknown as { helm: unknown }).helm = {
    preservice: {
      getState: () => Promise.resolve(state),
      onState: () => () => {},
      engage,
      disengage,
      showCard,
      step,
      showNow,
      takeCard,
      toggleLoop: vi.fn(),
      setDwell: vi.fn(),
      toggleEnabled: vi.fn(),
      saveCard,
      moveCard,
      removeCard,
      restoreCard
    },
    presentation: {
      get: () => Promise.resolve(pres),
      onState: () => () => {},
      setOutput
    },
    // The card editor loads the Bible its verse finder reads from as it opens.
    bibles: {
      manifest: () => Promise.resolve([]),
      getChapter: () => Promise.resolve({ book: '', chapter: 0, verseCount: 0, verses: {} }),
      bookExtent: () => Promise.resolve({ chapters: 0, verseCounts: [] }),
      search: () => Promise.resolve({ hits: [], total: 0, versionId: '' })
    },
    settings: { get: (_key: string, fallback: unknown) => Promise.resolve(fallback), set: vi.fn() }
  }
  return { showCard, showNow, takeCard, removeCard, restoreCard, step, engage, disengage, setOutput, saveCard, moveCard }
}

const renderMode = (
  keyHandlerRef: ModeKeyHandlerRef = { current: null },
  theme = themeFor('classic', 'dark')
): ReturnType<typeof render> =>
  render(
    <ThemeCtx.Provider value={theme}>
      <PreServiceMode active keyHandlerRef={keyHandlerRef} />
    </ThemeCtx.Provider>
  )

/** jsdom reads inline colours back as `rgb(r, g, b)`, so palette hexes need converting
 * before they can be compared against a rendered style. */
const rgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

describe('PreServiceMode', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('renders the seeded card titles from getState', async () => {
    installHelmStub(baseState)
    renderMode()
    expect(await mounted()).toBeTruthy()
    expect(await screen.findByText('Psalm 122:1')).toBeTruthy()
  })

  it('clicking a card row calls showCard with its index', async () => {
    const { showCard } = installHelmStub(baseState)
    renderMode()
    const row = (await screen.findByText('Psalm 122:1')).closest('button') as HTMLButtonElement
    fireEvent.click(row)
    expect(showCard).toHaveBeenCalledWith(1)
  })

  it('double-clicking a card takes it live', async () => {
    const { takeCard, showCard } = installHelmStub(baseState)
    renderMode()
    const row = (await screen.findByText('Psalm 122:1')).closest('button') as HTMLButtonElement
    // jsdom's fireEvent.doubleClick only dispatches 'dblclick', not the leading
    // 'click' a real double-click also fires — so fire it explicitly to model that.
    fireEvent.click(row)
    fireEvent.doubleClick(row)
    expect(takeCard).toHaveBeenCalledWith(1)
    expect(showCard).toHaveBeenCalledWith(1) // the first click still cues, unchanged
  })

  // BUG-008: these badges must follow the real presentation state, never the engine's
  // `engaged` flag. The words are the shared ones from docs/ux-vocabulary.md.
  describe('screen-ownership badges', () => {
    it('reports NOTHING ON SCREEN and cues the selection when nothing is live', async () => {
      installHelmStub(baseState)
      renderMode()
      expect(await screen.findByText('NOTHING ON SCREEN')).toBeTruthy()
      // Two by design: the row badge and the preview header both mark the cued card.
      expect(screen.getAllByText('CUED')).toHaveLength(2)
      expect(screen.queryByText('LIVE')).toBeNull()
    })

    it('names the page that owns the screen while a song is live', async () => {
      installHelmStub({ ...baseState, engaged: true }, SONG_LIVE)
      renderMode()
      expect(await screen.findByText('LIVE FROM SONGS')).toBeTruthy()
      expect(screen.queryByText('LIVE')).toBeNull()
      expect(screen.queryByText('LIVE ON SCREEN')).toBeNull()
    })

    it('marks the genuinely live card LIVE and stops cueing it', async () => {
      installHelmStub({ ...baseState, engaged: true }, cardLive('a'))
      renderMode()
      expect(await screen.findByText('LIVE ON SCREEN')).toBeTruthy()
      // The card's row and the hero card both say so, as on Songs and Sermon.
      const rail = document.querySelector('[data-pre-rail]') as HTMLElement
      expect(within(rail).getByText('LIVE')).toBeTruthy()
      expect(within(document.querySelector('[data-hero-card]') as HTMLElement).getByText('LIVE')).toBeTruthy()
      expect(screen.queryByText('CUED')).toBeNull()
    })

    it('the live card and the preview ring red; the cued card stays gold', async () => {
      const theme = themeFor('classic', 'dark')
      installHelmStub({ ...baseState, engaged: true, idx: 0 }, cardLive('a'))
      renderMode({ current: null }, theme)
      expect(await screen.findByText('LIVE ON SCREEN')).toBeTruthy()
      const live = document.querySelector('[data-pre-card="a"]') as HTMLButtonElement
      expect(live.style.boxShadow).toBe(`inset 0 0 0 2px ${theme.live}`)
      const preview = document.querySelector('[data-pre-preview]') as HTMLElement
      expect(preview.style.boxShadow).toContain(theme.live)
    })
  })

  describe('Show this card', () => {
    it('takes the screen for the armed card', async () => {
      const { showNow } = installHelmStub(baseState, SONG_LIVE)
      const { container } = renderMode()
      await mounted()
      const btn = screen.getByText('Show this card').closest('button') as HTMLButtonElement
      expect(btn.disabled).toBe(false)
      fireEvent.click(btn)
      expect(showNow).toHaveBeenCalledTimes(1)
      expect(container).toBeTruthy()
    })

    // Load-bearing since BUG-018: with nothing live a tap only selects, so this button is
    // the operator's only way to put a specific card up without starting the rotation.
    it('is available when nothing is live at all', async () => {
      const { showNow } = installHelmStub(baseState, NOTHING_LIVE)
      renderMode()
      await mounted()
      const btn = screen.getByText('Show this card').closest('button') as HTMLButtonElement
      expect(btn.disabled).toBe(false)
      fireEvent.click(btn)
      expect(showNow).toHaveBeenCalledTimes(1)
    })

    it('is inert once that card is already on screen', async () => {
      const { showNow } = installHelmStub(baseState, cardLive('a'))
      renderMode()
      await mounted()
      // The label stays the verb in both states (#92) — the disabled flag, not the copy,
      // is what says the card is already up.
      const btn = screen.getByText('Show this card').closest('button') as HTMLButtonElement
      expect(btn.disabled).toBe(true)
      fireEvent.click(btn)
      expect(showNow).not.toHaveBeenCalled()
    })
  })

  it('speaks the shared rail sentence and says click, not tap', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()
    expect(screen.getByText(PRE_RAIL_HINT)).toBeTruthy()
    expect(PRE_RAIL_HINT.startsWith(railHint('card', { range: 'select a range' }))).toBe(true)
    expect(screen.queryByText(/[Tt]ap a card/)).toBeNull()
  })

  it('has one hint, in the rail: no paragraph under the preview', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()
    expect(document.querySelectorAll('[data-rail-hint]')).toHaveLength(1)
    expect(screen.queryByText(/The loop rotates through the cards/)).toBeNull()
  })

  it('gives a long loop the room: the hint stays in the label tooltip', async () => {
    const more: PreCard[] = ['c', 'd'].map((id) => ({ id, type: 'message', title: `Card ${id}`, headline: 'x', enabled: true }))
    installHelmStub({ ...baseState, cards: [...cards, ...more] })
    renderMode()
    await mounted()
    expect(document.querySelector('[data-rail-hint]')).toBeNull()
    expect(screen.getByText('PRE-SERVICE LOOP').getAttribute('title')).toBe(PRE_RAIL_HINT)
  })

  it('digit 2 selects card 2 and taps it, exactly as a click would', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { showCard } = installHelmStub(baseState)
    renderMode(keyHandlerRef)
    await screen.findByText('Psalm 122:1')

    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 2 }))
    expect(showCard).toHaveBeenCalledWith(1)
    expect(document.querySelector('[data-pre-card="b"]')?.getAttribute('data-selected')).toBe('true')
  })

  it('a digit past the last card does nothing', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { showCard } = installHelmStub(baseState)
    renderMode(keyHandlerRef)
    await screen.findByText('Psalm 122:1')

    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 9 }))
    expect(showCard).not.toHaveBeenCalled()
  })
  it('numbers the cards', async () => {
    installHelmStub(baseState)
    renderMode()
    await screen.findByText('Psalm 122:1')
    expect(document.querySelector('[data-pre-card="b"] [data-row-number]')?.textContent).toBe('2')
  })
})

/** Right-click a row and press its delete, then step past the arm guard (which swallows the
 * tail of a double-click) so the next click is a real decision. Fake timers have to be in
 * place before arming, since that is when the guard's timer starts. */
const armDelete = (row: HTMLElement, label = 'Delete card'): void => {
  vi.useFakeTimers()
  try {
    fireEvent.contextMenu(row)
    fireEvent.click(screen.getByText(label))
    act(() => {
      vi.advanceTimersByTime(400)
    })
  } finally {
    vi.useRealTimers()
  }
}
/** The whole two-step: right-click, the delete, then the confirming click. */
const deleteByMenu = (row: HTMLElement, label = 'Delete card'): void => {
  armDelete(row, label)
  fireEvent.click(screen.getByText('Really delete?'))
}

describe('PreServiceMode — deleting a card takes a confirming click, then offers Undo (#86, #90)', () => {
  const THREE: PreState = {
    ...baseState,
    cards: [
      ...cards,
      { id: 'c', type: 'list', title: 'Announcements', points: ['Potluck'], enabled: true }
    ]
  }
  const rowFor = railRow

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('one click on Delete card deletes nothing: it asks', async () => {
    const { removeCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')
    await act(async () => {})

    armDelete(rowFor('Announcements'))
    expect(screen.getByRole('menuitem', { name: 'Really delete?' })).toBeTruthy()
    expect(removeCard).not.toHaveBeenCalled()
    expect(screen.queryByText(/Deleted/)).toBeNull()
  })

  it('the confirming click removes the card at once and offers an undo', async () => {
    const { removeCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')

    deleteByMenu(rowFor('Announcements'))

    // Once confirmed it is immediate, NOT deferred: the loop lives in main, and a card
    // left there could still rotate onto the audience screen after the operator removed it.
    expect(removeCard).toHaveBeenCalledWith('c')
    expect(await screen.findByText(/Deleted/)).toBeTruthy()
  })

  it('a double-click cannot be both the question and the answer', async () => {
    const { removeCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')
    await act(async () => {})

    fireEvent.contextMenu(rowFor('Announcements'))
    fireEvent.click(screen.getByText('Delete card'))
    // No time has passed: this is the tail of the same double-click, landing on the
    // re-labelled item at the same spot.
    fireEvent.click(screen.getByText('Really delete?'))
    expect(removeCard).not.toHaveBeenCalled()
  })

  it('the question lapses back to Delete card after four seconds', async () => {
    const { removeCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')
    await act(async () => {})

    vi.useFakeTimers()
    try {
      fireEvent.contextMenu(rowFor('Announcements'))
      fireEvent.click(screen.getByText('Delete card'))
      act(() => {
        vi.advanceTimersByTime(4000)
      })
      expect(screen.queryByText('Really delete?')).toBeNull()
      expect(screen.getByRole('menuitem', { name: 'Delete card' })).toBeTruthy()
      expect(removeCard).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('undo restores the card at its original index', async () => {
    const { restoreCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Psalm 122:1')

    deleteByMenu(rowFor('Psalm 122:1'))
    fireEvent.click(await screen.findByText('Undo'))

    expect(restoreCard).toHaveBeenCalledTimes(1)
    expect(restoreCard.mock.calls[0][0]).toMatchObject({ id: 'b', title: 'Psalm 122:1' })
    expect(restoreCard.mock.calls[0][1]).toBe(1)
  })

  it('the undo lapses without restoring once the window closes', async () => {
    const { restoreCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')

    // Fake timers only from here: the undo window's own timeout has to be created under
    // them to be advanceable, and the async mount above needs real ones.
    vi.useFakeTimers()
    try {
      fireEvent.contextMenu(rowFor('Announcements'))
      fireEvent.click(screen.getByText('Delete card'))
      act(() => {
        vi.advanceTimersByTime(400)
      })
      fireEvent.click(screen.getByText('Really delete?'))
      expect(screen.getByText(/Deleted/)).toBeTruthy()

      act(() => {
        vi.advanceTimersByTime(5000)
      })
      expect(screen.queryByText(/Deleted/)).toBeNull()
      expect(restoreCard).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shift-click selects a range without switching the screen', async () => {
    const { showCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')

    fireEvent.click(rowFor('Greeting'))
    // Settle on the showCard the plain click causes before clearing — never on DOM.
    await settleAndClear(showCard, 0)
    fireEvent.click(rowFor('Announcements'), { shiftKey: true })

    for (const t of ['Greeting', 'Psalm 122:1', 'Announcements']) {
      expect(rowFor(t).getAttribute('data-selected')).toBe('true')
    }
    // Critical: on an engaged loop showCard switches what the congregation sees, and
    // picking rows to delete is not a request to project any of them.
    expect(showCard).not.toHaveBeenCalled()
  })

  it('a picked card wears a quieter ring than the cued one', async () => {
    const T = themeFor('classic', 'dark')
    installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')
    const CUED_RING = `inset 0 0 0 1.5px ${T.accent}66`
    const PICKED_RING = `inset 0 0 0 1px ${T.accent}55`

    // A right-click picks a card without cueing it: the cue keeps the louder ring.
    fireEvent.contextMenu(rowFor('Psalm 122:1'))
    expect(rowFor('Psalm 122:1').getAttribute('data-selected')).toBe('true')
    expect(rowFor('Psalm 122:1').style.boxShadow).toBe(PICKED_RING)
    expect(rowFor('Greeting').style.boxShadow).toBe(CUED_RING)
    expect(within(rowFor('Greeting')).getByText('CUED')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })

    // Inside a range every card wears the selection ring, the cued one included, so the
    // menu's "Delete 3 cards" names exactly the ringed rows; CUED still marks the cue.
    fireEvent.click(rowFor('Greeting'))
    fireEvent.click(rowFor('Announcements'), { shiftKey: true })
    for (const t of ['Greeting', 'Psalm 122:1', 'Announcements']) {
      expect(rowFor(t).style.boxShadow).toBe(PICKED_RING)
    }
    expect(within(rowFor('Greeting')).getByText('CUED')).toBeTruthy()
  })

  it('a batch delete removes every selected card and restores them all in order', async () => {
    const { removeCard, restoreCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')

    fireEvent.click(rowFor('Greeting'))
    fireEvent.click(rowFor('Psalm 122:1'), { shiftKey: true })
    deleteByMenu(rowFor('Psalm 122:1'), 'Delete 2 cards')

    expect(removeCard.mock.calls.map((c) => c[0])).toEqual(['a', 'b'])
    expect(await screen.findByText(/2 cards/)).toBeTruthy()

    fireEvent.click(screen.getByText('Undo'))
    // Ascending index order, so each later insert lands where it was.
    expect(restoreCard.mock.calls.map((c) => c[1])).toEqual([0, 1])
  })

  it('Backspace and Delete do nothing: no key deletes a card', async () => {
    // A click selects a card, so a bare key that deleted the selection turned "erase a
    // letter" into "delete the whole card" whenever focus was not in a text field. The
    // page now offers the key dispatcher no delete at all, as the libraries do.
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { removeCard } = installHelmStub(THREE)
    renderMode(keyHandlerRef)
    await screen.findByText('Announcements')
    await act(async () => {})

    fireEvent.click(rowFor('Announcements'))
    expect(keyHandlerRef.current).not.toBeNull()
    expect(keyHandlerRef.current?.onDelete).toBeUndefined()
    for (const key of ['Backspace', 'Delete']) fireEvent.keyDown(document.body, { key })
    expect(removeCard).not.toHaveBeenCalled()
    expect(screen.queryByText(/Deleted/)).toBeNull()
  })

  it('reports the card editor as a modal so Delete cannot fire behind it', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    installHelmStub(THREE)
    renderMode(keyHandlerRef)
    await screen.findByText('Announcements')
    expect(keyHandlerRef.current?.isModalOpen()).toBe(false)

    fireEvent.click(screen.getByText('+ Add a card'))
    expect(keyHandlerRef.current?.isModalOpen()).toBe(true)

    // Escape backs the modal out, and says it consumed the press. Wrapped in act so the
    // close commits and the delegate is re-registered before it is queried again.
    let consumed = false
    act(() => {
      consumed = keyHandlerRef.current?.onEscape() ?? false
    })
    expect(consumed).toBe(true)
    expect(keyHandlerRef.current?.isModalOpen()).toBe(false)
    expect(keyHandlerRef.current?.onEscape()).toBe(false)
  })

  it('Delete card in the editor lands in the same undo bar', async () => {
    const { removeCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')

    fireEvent.click(within(rowFor('Announcements')).getByTitle('Edit card'))
    const button = (): HTMLElement => document.querySelector('[data-delete-card]') as HTMLElement
    vi.useFakeTimers()
    try {
      fireEvent.click(button())
      // The first click only asks, and an immediate second one is still the same gesture.
      expect(button().textContent).toBe('Really delete?')
      fireEvent.click(button())
      expect(removeCard).not.toHaveBeenCalled()
      act(() => {
        vi.advanceTimersByTime(400)
      })
      fireEvent.click(button())
    } finally {
      vi.useRealTimers()
    }

    expect(removeCard).toHaveBeenCalledWith('c')
    expect(await screen.findByText(/Deleted/)).toBeTruthy()
  })

  it('Delete card in the editor lapses back if it is not confirmed', async () => {
    const { removeCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')

    fireEvent.click(within(rowFor('Announcements')).getByTitle('Edit card'))
    const button = (): HTMLElement => document.querySelector('[data-delete-card]') as HTMLElement
    vi.useFakeTimers()
    try {
      fireEvent.click(button())
      act(() => {
        vi.advanceTimersByTime(400)
      })
      act(() => {
        vi.advanceTimersByTime(4000)
      })
      expect(button().textContent).toBe('Delete card')
      expect(removeCard).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('+ Add a card sits at the top of the rail, above the cards', async () => {
    installHelmStub(THREE)
    renderMode()
    await mounted()
    const add = screen.getByRole('button', { name: /^\+ Add a card/ })
    expect(add.compareDocumentPosition(rowFor('Greeting')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // The chip is the rail add chip every page carries (controls.ts): a short centred label.
  // The kinds of card it used to spell out in the label are in its tooltip.
  it('+ Add a card is the shared add chip: short label, centred, kinds in the tooltip', async () => {
    installHelmStub(THREE)
    renderMode()
    await mounted()
    const add = screen.getByRole('button', { name: '+ Add a card' })
    expect(add.textContent).toBe('+ Add a card')
    expect(add.style.textAlign).toBe('center')
    expect(add.style.height).toBe('34px')
    expect(add.title).toMatch(/Bible verse.*list.*message.*picture.*logo/)
  })

  it('the empty loop names the add chip (#88)', async () => {
    installHelmStub({ ...baseState, cards: [] })
    renderMode()
    const empty = await screen.findByText(/The loop is empty/)
    expect(empty.querySelector('b')?.textContent).toBe('+ Add a card')
  })

  it('shows no empty state while the loop has cards', async () => {
    installHelmStub(THREE)
    renderMode()
    await screen.findByText('Announcements')
    expect(screen.queryByText(/The loop is empty/)).toBeNull()
  })

  // The logo card used to be undeletable; it can go like any other card now, because the
  // add editor's Church logo tab brings it back.
  it('deletes the logo card like any other, with Undo', async () => {
    const WITH_LOGO: PreState = {
      ...baseState,
      cards: [...cards, { id: 'logo', type: 'logo', title: 'Logo', enabled: false }]
    }
    const { removeCard } = installHelmStub(WITH_LOGO)
    renderMode()
    await screen.findByText('Logo')

    deleteByMenu(rowFor('Logo'))
    expect(removeCard).toHaveBeenCalledWith('logo')
    expect(await screen.findByText('Undo')).toBeTruthy()
  })

  it('a range spanning the logo deletes every card in it', async () => {
    const WITH_LOGO: PreState = {
      ...baseState,
      cards: [...cards, { id: 'logo', type: 'logo', title: 'Logo', enabled: false }]
    }
    const { removeCard } = installHelmStub(WITH_LOGO)
    renderMode()
    await screen.findByText('Logo')

    fireEvent.click(rowFor('Greeting'))
    fireEvent.click(rowFor('Logo'), { shiftKey: true })
    deleteByMenu(rowFor('Logo'), 'Delete 3 cards')

    expect(removeCard.mock.calls.map((c) => c[0])).toEqual(['a', 'b', 'logo'])
  })
})

describe('PreServiceMode: right-click Edit, as on Songs', () => {
  const WITH_LOGO: PreState = {
    ...baseState,
    cards: [...cards, { id: 'logo', type: 'logo', title: 'Logo', enabled: false }]
  }
  const rowFor = railRow

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('offers Edit above Delete, and Edit opens the card editor', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    installHelmStub(baseState)
    renderMode(keyHandlerRef)
    await screen.findByText('Psalm 122:1')

    fireEvent.contextMenu(rowFor('Psalm 122:1'))
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Edit', 'Move up', 'Move down', 'Delete card'])

    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    expect(keyHandlerRef.current?.isModalOpen()).toBe(true)
  })

  it('offers Edit and Delete card on the logo card too', async () => {
    installHelmStub(WITH_LOGO)
    renderMode()
    await screen.findByText('Logo')

    fireEvent.contextMenu(rowFor('Logo'))
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Edit', 'Move up', 'Move down', 'Delete card'])
  })

  it('offers no Edit inside a range, only the batch delete', async () => {
    installHelmStub(WITH_LOGO)
    renderMode()
    await screen.findByText('Logo')

    fireEvent.click(rowFor('Greeting'))
    fireEvent.click(rowFor('Psalm 122:1'), { shiftKey: true })
    fireEvent.contextMenu(rowFor('Psalm 122:1'))
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Delete 2 cards'])
  })
})

// #87: the page used to speak its own dialect — a hard-coded green for on-air, no
// take-down verb, and a keyboard delegate whose arrows and Enter were no-ops.
describe('PreServiceMode — page chrome speaks the house grammar (#87)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  describe('on-air colour', () => {
    // Red means "the congregation sees this" on every other page. Pinned against a
    // second family so a re-hard-coded constant can't pass by matching one palette.
    it.each(['classic', 'contrast'] as const)('paints LIVE ON SCREEN with %s live', async (family) => {
      const theme = themeFor(family, 'dark')
      installHelmStub({ ...baseState, engaged: true }, cardLive('a'))
      const { container } = renderMode({ current: null }, theme)

      const bar = (await screen.findByText('LIVE ON SCREEN')).closest('div') as HTMLElement
      expect(bar.style.color).toBe(rgb(theme.live))
      const dot = bar.querySelector('span') as HTMLElement
      expect(dot.style.background).toBe(rgb(theme.live))
      expect(container.innerHTML).not.toContain('3fb950')
    })

    // Another page's content is faint: the header carries the global on-air red.
    it('stays faint while another page owns the screen', async () => {
      const theme = themeFor('classic', 'dark')
      installHelmStub(baseState, SONG_LIVE)
      renderMode({ current: null }, theme)

      const bar = (await screen.findByText('LIVE FROM SONGS')).closest('div') as HTMLElement
      expect(bar.style.color).toBe(rgb(theme.faint))
    })

    it('uses the shared black when nothing is on screen', async () => {
      const theme = themeFor('classic', 'dark')
      installHelmStub(baseState, NOTHING_LIVE)
      renderMode({ current: null }, theme)

      const bar = (await screen.findByText('NOTHING ON SCREEN')).closest('div') as HTMLElement
      expect(bar.style.color).toBe(rgb(theme.dim))
    })
  })

  describe('Take down', () => {
    const takeDownBtn = (): HTMLButtonElement =>
      screen.getByText('Take down').closest('button') as HTMLButtonElement

    it('clears the screen and stops the loop', async () => {
      const { setOutput, disengage } = installHelmStub({ ...baseState, engaged: true }, cardLive('a'))
      renderMode()
      await mounted()

      fireEvent.click(takeDownBtn())
      expect(setOutput).toHaveBeenCalledWith('black')
      // Explicit, not left to the engine's next tick: `engaged` has to clear now, or the
      // loop keeps claiming a screen the operator just took down for up to a second.
      expect(disengage).toHaveBeenCalledTimes(1)
    })

    it('is inert while nothing is on screen', async () => {
      const { setOutput, disengage } = installHelmStub(baseState, NOTHING_LIVE)
      renderMode()
      await mounted()

      expect(takeDownBtn().disabled).toBe(true)
      fireEvent.click(takeDownBtn())
      expect(setOutput).not.toHaveBeenCalled()
      expect(disengage).not.toHaveBeenCalled()
    })

    // Same reach as the header chip and SongsMode's Escape rung: whoever owns the screen,
    // this clears it.
    it('reaches a screen another flow owns', async () => {
      const { setOutput } = installHelmStub(baseState, SONG_LIVE)
      renderMode()
      await mounted()

      expect(takeDownBtn().disabled).toBe(false)
      fireEvent.click(takeDownBtn())
      expect(setOutput).toHaveBeenCalledWith('black')
    })

    it('titles itself "Black the audience screen"', async () => {
      installHelmStub({ ...baseState, engaged: true }, cardLive('a'))
      renderMode()
      await screen.findByText('LIVE ON SCREEN')
      expect(takeDownBtn().getAttribute('title')).toBe('Black the audience screen')
    })
  })

  describe('keyboard delegate', () => {
    it('steps the loop on the arrows, exactly as the ‹ › buttons do', async () => {
      const keyHandlerRef: ModeKeyHandlerRef = { current: null }
      const { step, showNow, takeCard } = installHelmStub(baseState)
      renderMode(keyHandlerRef)
      await mounted()

      act(() => {
        keyHandlerRef.current?.onArrow(1)
        keyHandlerRef.current?.onArrow(-1)
      })
      expect(step.mock.calls.map((c) => c[0])).toEqual([1, -1])
      // `step` routes through the engine's navigate-only path, which refuses to light a
      // dark screen (BUG-018) — so arrows can never start projecting.
      expect(showNow).not.toHaveBeenCalled()
      expect(takeCard).not.toHaveBeenCalled()
    })

    // Rule 3: Enter is the primary slot's keyboard twin, whichever verb sits there, and
    // neither pre-service verb can black the screen.
    const ENTER_STATES: [string, PreState, PresentationState][] = [
      ['idle, nothing live', baseState, NOTHING_LIVE],
      ['loop running on screen', { ...baseState, engaged: true }, cardLive('a')],
      ['a held card on screen', baseState, cardLive('a')],
      ['a song owns the screen', baseState, SONG_LIVE],
      ['an empty loop', { ...baseState, cards: [] }, NOTHING_LIVE]
    ]
    it.each(ENTER_STATES)(
      '%s: Enter does exactly what clicking the primary slot does',
      async (_name, state, pres) => {
        const keyHandlerRef: ModeKeyHandlerRef = { current: null }
        const stub = installHelmStub(state, pres)
        renderMode(keyHandlerRef)
        await act(async () => {})

        const spies = [stub.engage, stub.disengage, stub.showNow, stub.setOutput]
        const counts = (): number[] => spies.map((m) => m.mock.calls.length)
        fireEvent.click(document.querySelector('[data-primary-verb]') as HTMLElement)
        const byClick = counts()
        for (const m of spies) m.mockClear()

        act(() => keyHandlerRef.current?.onGoLive())
        expect(counts()).toEqual(byClick)
        expect(stub.setOutput).not.toHaveBeenCalled()
      }
    )

    describe('the Escape ladder', () => {
      const THREE: PreState = {
        ...baseState,
        cards: [
          ...cards,
          { id: 'c', type: 'list', title: 'Announcements', points: ['Potluck'], enabled: true }
        ]
      }

      it('clears a delete-selection before it touches the screen', async () => {
        const keyHandlerRef: ModeKeyHandlerRef = { current: null }
        const { setOutput } = installHelmStub({ ...THREE, engaged: true }, cardLive('a'))
        renderMode(keyHandlerRef)
        await screen.findByText('Announcements')

        const row = screen.getByText('Announcements').closest('button') as HTMLElement
        fireEvent.click(row)
        expect(row.getAttribute('data-selected')).toBe('true')

        let consumed = false
        act(() => {
          consumed = keyHandlerRef.current?.onEscape() ?? false
        })
        expect(consumed).toBe(true)
        expect(row.getAttribute('data-selected')).toBeNull()
        expect(setOutput).not.toHaveBeenCalled()
      })

      it('takes the screen down once nothing else is pending', async () => {
        const keyHandlerRef: ModeKeyHandlerRef = { current: null }
        const { setOutput, disengage } = installHelmStub({ ...THREE, engaged: true }, cardLive('a'))
        renderMode(keyHandlerRef)
        await screen.findByText('Announcements')

        let consumed = false
        act(() => {
          consumed = keyHandlerRef.current?.onEscape() ?? false
        })
        expect(consumed).toBe(true)
        expect(setOutput).toHaveBeenCalledWith('black')
        expect(disengage).toHaveBeenCalledTimes(1)
      })

      it('does not consume Escape when the screen is already dark', async () => {
        const keyHandlerRef: ModeKeyHandlerRef = { current: null }
        const { setOutput } = installHelmStub(THREE, NOTHING_LIVE)
        renderMode(keyHandlerRef)
        await screen.findByText('Announcements')

        expect(keyHandlerRef.current?.onEscape()).toBe(false)
        expect(setOutput).not.toHaveBeenCalled()
      })
    })
  })
})

describe('PreServiceMode — centre pane layout matches Songs and Sermon', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('the header row names the cued card, with CUED and its kind (one header row on every page)', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()
    const row = document.querySelector('[data-page-header]') as HTMLElement
    expect(within(row).getByText('Greeting')).toBeTruthy()
    expect(within(row).getByText('CUED')).toBeTruthy()
    expect(within(row).getByText('Big message · In loop')).toBeTruthy()
    expect(screen.queryByText(/PREVIEW/)).toBeNull()
  })

  it('the header row drops CUED once that card is on screen, and says when a card is skipped', async () => {
    installHelmStub({ ...baseState, cards: [{ ...cards[0], enabled: false }, cards[1]] }, cardLive('a'))
    renderMode()
    await mounted()
    const row = document.querySelector('[data-page-header]') as HTMLElement
    expect(within(row).queryByText('CUED')).toBeNull()
    expect(within(row).getByText('Big message · Skipped')).toBeTruthy()
  })

  it('reads the screen state at the top right of the centre pane', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()

    const chip = document.querySelector('[data-status-chip]') as HTMLElement
    expect(chip).toBeTruthy()
    const row = chip.parentElement as HTMLElement
    expect(row.lastElementChild).toBe(chip)
    const pane = row.parentElement as HTMLElement
    expect(pane.firstElementChild).toBe(row)
  })

  it('pins the transport row to the bottom of the centre pane, full width', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()

    const bar = document.querySelector('[data-transport-bar]') as HTMLElement
    expect(bar).toBeTruthy()
    expect(bar.parentElement?.lastElementChild).toBe(bar)
    expect(bar.style.maxWidth).toBe('')
    expect(bar.style.justifyContent).toBe('')
  })
})

// Grammar rule 2: the same row as Songs and Sermon. Written against `preVerbs`, not a
// label, so these hold whichever verb decision 4 puts in the green slot.
describe('PreServiceMode, the transport is stable ground (#85)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  const bar = (): HTMLElement => document.querySelector('[data-transport-bar]') as HTMLElement
  const primary = (): HTMLButtonElement =>
    bar().querySelector('[data-primary-verb]') as HTMLButtonElement
  const takeDown = (): HTMLButtonElement =>
    within(bar()).getByText('Take down').closest('button') as HTMLButtonElement

  it('ends with Take down, a divider, then the primary slot', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()

    const kids = Array.from(bar().children)
    expect(kids[kids.length - 1]).toBe(primary())
    expect(kids[kids.length - 3]).toBe(takeDown())
    expect(kids[kids.length - 2].tagName).toBe('DIV')
  })

  it('keeps the secondary verb and the dwell controls left of both verbs', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()

    const kids = Array.from(bar().children)
    const at = (el: Element | null): number => kids.indexOf(el as Element)
    expect(at(bar().querySelector('[data-secondary-verb]'))).toBeLessThan(at(takeDown()))
    expect(at(bar().querySelector('[data-dwell]'))).toBeLessThan(at(takeDown()))
  })

  const WIDTH_STATES: [string, PreState, PresentationState][] = [
    ['idle', baseState, NOTHING_LIVE],
    ['looping on screen', { ...baseState, engaged: true }, cardLive('a')]
  ]
  it.each(WIDTH_STATES)('gives both verbs the fixed width while %s', async (_name, state, pres) => {
    installHelmStub(state, pres)
    renderMode()
    await mounted()

    expect(primary().style.width).toBe(TRANSPORT_VERB_W)
    expect(takeDown().style.width).toBe(TRANSPORT_VERB_W)
  })

  // Decision 5: the steps read ‹ Previous / Next › as on Songs and Sermon, with the unit
  // in the tooltip.
  it('labels the steps ‹ Previous / Next ›, unit in the tooltip', async () => {
    const { step } = installHelmStub(baseState)
    renderMode()
    await mounted()

    const prev = within(bar()).getByRole('button', { name: '‹ Previous' })
    const next = within(bar()).getByRole('button', { name: 'Next ›' })
    expect(prev.getAttribute('title')).toBe('Previous card')
    expect(next.getAttribute('title')).toBe('Next card')
    fireEvent.click(prev)
    fireEvent.click(next)
    expect(step.mock.calls.map((c) => c[0])).toEqual([-1, 1])
  })

  it('never wraps, so Take down cannot land on an orphan line', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()
    expect(bar().style.flexWrap).not.toBe('wrap')
  })

  it('the primary slot runs the verb preVerbs puts there', async () => {
    const stub = installHelmStub(baseState, NOTHING_LIVE)
    renderMode()
    await mounted()

    const expected = preVerbs({ engaged: false, armed: true, hasCards: true }).primary
    expect(primary().textContent).toBe(expected.label)
    fireEvent.click(primary())
    const spy = { startLoop: stub.engage, stopLoop: stub.disengage, showCard: stub.showNow }[
      expected.id
    ]
    expect(spy).toHaveBeenCalledTimes(1)
    expect(stub.setOutput).not.toHaveBeenCalled()
  })

  it('the primary slot ghosts and stops responding on an empty loop (#88)', async () => {
    const stub = installHelmStub({ ...baseState, cards: [] }, NOTHING_LIVE)
    renderMode()
    await act(async () => {})

    expect(primary().disabled).toBe(true)
    fireEvent.click(primary())
    expect(stub.engage).not.toHaveBeenCalled()
    expect(stub.showNow).not.toHaveBeenCalled()
  })

  it('the loop verb sits left of the spacer and toggles the rotation', async () => {
    const stub = installHelmStub({ ...baseState, engaged: true }, cardLive('a'))
    renderMode()
    await mounted()

    const secondary = bar().querySelector('[data-secondary-verb]') as HTMLButtonElement
    expect(secondary.textContent).toBe('Stop loop')
    fireEvent.click(secondary)
    expect(stub.disengage).toHaveBeenCalledTimes(1)
    expect(stub.setOutput).not.toHaveBeenCalled()
  })
})

// Pre-service now stays mounted like Songs and Sermon (App.tsx keep-alive), so it must
// behave while hidden: no keyboard delegate, no menu left open behind another page.
describe('PreServiceMode, kept alive across page switches', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  const theme = themeFor('classic', 'dark')
  const page = (active: boolean, keyHandlerRef: ModeKeyHandlerRef): JSX.Element => (
    <ThemeCtx.Provider value={theme}>
      <PreServiceMode active={active} keyHandlerRef={keyHandlerRef} />
    </ThemeCtx.Provider>
  )

  it('never registers, or clobbers, the key handler while inactive', async () => {
    installHelmStub(baseState)
    const songs = {
      onEscape: () => false,
      onArrow: () => {},
      onGoLive: () => {},
      isModalOpen: () => false
    }
    const keyHandlerRef: ModeKeyHandlerRef = { current: songs }
    render(page(false, keyHandlerRef))
    await mounted()
    expect(keyHandlerRef.current).toBe(songs)
  })

  it('keeps the selection and the pending undo through a hide and show', async () => {
    const { removeCard } = installHelmStub({
      ...baseState,
      cards: [
        ...cards,
        { id: 'c', type: 'list', title: 'Announcements', points: ['Potluck'], enabled: true }
      ]
    })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { rerender } = render(page(true, keyHandlerRef))
    await screen.findByText('Announcements')

    deleteByMenu(screen.getByText('Announcements').closest('button') as HTMLElement)
    expect(removeCard).toHaveBeenCalledWith('c')
    fireEvent.click(railRow('Greeting') as HTMLElement)

    rerender(page(false, keyHandlerRef))
    rerender(page(true, keyHandlerRef))
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
    expect(railRow('Greeting')?.getAttribute('data-selected')).toBe(
      'true'
    )
    expect(keyHandlerRef.current).not.toBeNull()
  })

  it('closes an open context menu when the page is hidden', async () => {
    installHelmStub(baseState)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { rerender } = render(page(true, keyHandlerRef))
    await mounted()

    fireEvent.contextMenu(screen.getByText('Psalm 122:1').closest('button') as HTMLElement)
    expect(await screen.findByRole('menu')).toBeTruthy()
    rerender(page(false, keyHandlerRef))
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('PreServiceMode, the card rail resizes like every other side rail', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.removeItem('helmPreRailW')
  })

  const rail = (): HTMLElement => document.querySelector('[data-pre-rail]') as HTMLElement

  it('drags from its divider and remembers the width', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()

    expect(rail().style.width).toBe('320px')
    const divider = screen.getByTitle('Drag to resize')
    fireEvent.mouseDown(divider, { clientX: 100 })
    fireEvent.mouseMove(window, { clientX: 130 })
    fireEvent.mouseUp(window)
    expect(localStorage.getItem('helmPreRailW')).toBe('350') // 320 + 30
    expect(rail().style.width).toBe('350px')
  })

  it('stops at the widest rail the transport still fits beside', async () => {
    installHelmStub(baseState)
    renderMode()
    await mounted()

    fireEvent.mouseDown(screen.getByTitle('Drag to resize'), { clientX: 100 })
    fireEvent.mouseMove(window, { clientX: 400 })
    fireEvent.mouseUp(window)
    expect(localStorage.getItem('helmPreRailW')).toBe('360')
  })

  it('opens at the stored width', async () => {
    localStorage.setItem('helmPreRailW', '280')
    installHelmStub(baseState)
    renderMode()
    await mounted()
    expect(rail().style.width).toBe('280px')
  })
})

describe('PreServiceMode: reordering the loop', () => {
  const rowFor = railRow

  const THREE: PreState = {
    ...baseState,
    cards: [...baseState.cards, { id: 'c', type: 'message', title: 'Closing', headline: 'Goodbye', enabled: true }]
  }

  it('Move up and Move down shift the card under the pointer by one', async () => {
    const { moveCard } = installHelmStub(THREE)
    renderMode()
    await screen.findByText('Psalm 122:1')

    fireEvent.contextMenu(rowFor('Psalm 122:1'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move up' }))
    expect(moveCard).toHaveBeenCalledWith(baseState.cards[1].id, 0)

    fireEvent.contextMenu(rowFor('Psalm 122:1'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move down' }))
    expect(moveCard).toHaveBeenCalledWith(baseState.cards[1].id, 2)
  })

  it('ghosts Move up on the first card and Move down on the last', async () => {
    installHelmStub(baseState)
    renderMode()
    await screen.findByText('Psalm 122:1')

    fireEvent.contextMenu(rowFor(baseState.cards[0].title))
    expect(screen.getByRole('menuitem', { name: 'Move up' }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    fireEvent.contextMenu(rowFor(baseState.cards[baseState.cards.length - 1].title))
    expect(screen.getByRole('menuitem', { name: 'Move down' }).getAttribute('aria-disabled')).toBe('true')
  })
})

describe('PreServiceMode: dragging a card to reorder', () => {
  const FOUR: PreState = {
    ...baseState,
    cards: [
      ...baseState.cards,
      { id: 'c', type: 'message', title: 'Closing', headline: 'Goodbye', enabled: true },
      { id: 'd', type: 'message', title: 'Giving', headline: 'Give', enabled: true }
    ]
  }
  const ORDER = ['a', 'b', 'c', 'd']
  const row = (id: string): HTMLElement => document.querySelector(`[data-pre-card="${id}"]`) as HTMLElement
  const list = (): HTMLElement => row('a').parentElement?.parentElement as HTMLElement

  // jsdom lays nothing out, so the cards are given boxes: 80px tall, one every 100px, which
  // leaves a 20px gap between them like the real rail's.
  const TOP = (id: string): number => ORDER.indexOf(id) * 100
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const id = this.getAttribute('data-pre-card')
      const top = id ? TOP(id) : 0
      return { top, bottom: top + 80, height: 80, left: 0, right: 300, width: 300, x: 0, y: top, toJSON: () => ({}) } as DOMRect
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  // jsdom has no DragEvent, so the pointer position is set on the event by hand. The events
  // are fired on the LIST: where in it the pointer is decides the slot, not which card.
  const dragTo = (kind: 'dragOver' | 'drop', clientY: number): void => {
    const el = list()
    const ev = createEvent[kind](el)
    Object.defineProperty(ev, 'clientY', { value: clientY })
    fireEvent(el, ev)
  }
  /** The card the drop line sits against, and which edge: where the dragged card will land. */
  const lineAt = (): string | null => {
    const line = document.querySelector('[data-drop-line]') as HTMLElement | null
    if (!line) return null
    const id = line.parentElement?.querySelector('[data-pre-card]')?.getAttribute('data-pre-card')
    return `${line.style.top ? 'above' : 'below'} ${id}`
  }

  it('shows a line where the card will land, and drops it there', async () => {
    const { moveCard, showCard } = installHelmStub(FOUR)
    renderMode()
    await screen.findByText('Closing')
    await act(async () => {})

    fireEvent.dragStart(row('a'))
    dragTo('dragOver', TOP('c') + 70) // lower half of 'c': after it
    expect(lineAt()).toBe('above d')
    dragTo('drop', TOP('c') + 70)
    // 'a' leaves slot 0 first, so "after c" is index 2.
    expect(moveCard).toHaveBeenCalledWith('a', 2)
    expect(lineAt()).toBeNull()
    // Dragging is not a click: nothing is cued or switched.
    expect(showCard).not.toHaveBeenCalled()
  })

  it('the upper half of a card means before it', async () => {
    const { moveCard } = installHelmStub(FOUR)
    renderMode()
    await screen.findByText('Closing')

    fireEvent.dragStart(row('d'))
    dragTo('dragOver', TOP('b') + 10)
    expect(lineAt()).toBe('above b')
    dragTo('drop', TOP('b') + 10)
    expect(moveCard).toHaveBeenCalledWith('d', 1)
  })

  it('keeps the line in the gap between two cards instead of losing it', async () => {
    // The pointer is over no card at all here. Asking each card separately left this
    // space unanswered, so the line vanished or jumped to the end of the list.
    const { moveCard } = installHelmStub(FOUR)
    renderMode()
    await screen.findByText('Closing')

    fireEvent.dragStart(row('d'))
    dragTo('dragOver', TOP('a') + 90) // between 'a' and 'b'
    expect(lineAt()).toBe('above b')
    dragTo('drop', TOP('a') + 90)
    expect(moveCard).toHaveBeenCalledWith('d', 1)
  })

  it('shows the line above the first card and below the last', async () => {
    const { moveCard } = installHelmStub(FOUR)
    renderMode()
    await screen.findByText('Closing')

    fireEvent.dragStart(row('c'))
    dragTo('dragOver', TOP('a') + 5)
    expect(lineAt()).toBe('above a')
    dragTo('dragOver', TOP('d') + 300) // the empty rail under the last card
    expect(lineAt()).toBe('below d')
    dragTo('drop', TOP('d') + 300)
    expect(moveCard).toHaveBeenCalledWith('c', 3)
  })

  it('a drop back on its own place moves nothing and shows no line', async () => {
    const { moveCard } = installHelmStub(FOUR)
    renderMode()
    await screen.findByText('Closing')
    await act(async () => {})

    fireEvent.dragStart(row('b'))
    dragTo('dragOver', TOP('b') + 70) // just below itself
    expect(lineAt()).toBeNull()
    dragTo('dragOver', TOP('b') + 10) // just above itself
    expect(lineAt()).toBeNull()
    dragTo('drop', TOP('b') + 10)
    expect(moveCard).not.toHaveBeenCalled()
  })

  it('letting go outside the rail cancels the drag', async () => {
    const { moveCard } = installHelmStub(FOUR)
    renderMode()
    await screen.findByText('Closing')
    await act(async () => {})

    fireEvent.dragStart(row('a'))
    dragTo('dragOver', TOP('c') + 70)
    fireEvent.dragEnd(row('a'))
    expect(lineAt()).toBeNull()
    expect(moveCard).not.toHaveBeenCalled()
  })

  it('the line is a bar in the accent colour', async () => {
    const theme = themeFor('classic', 'dark')
    installHelmStub(FOUR)
    renderMode({ current: null }, theme)
    await screen.findByText('Closing')

    fireEvent.dragStart(row('d'))
    dragTo('dragOver', TOP('b') + 10)
    const line = document.querySelector('[data-drop-line]') as HTMLElement
    expect(line.style.background).toBe(rgb(theme.accent))
    expect(line.style.height).toBe('4px')
  })
})

describe('PreServiceMode: adding an item from the rail', () => {
  const LIST: PreCard = { id: 'pr', type: 'list', title: 'Prayer Requests', points: ['The Hollis family'], enabled: true }
  const WITH_LIST: PreState = { ...baseState, cards: [...baseState.cards, LIST] }
  const field = (): HTMLInputElement => document.querySelector('[data-quick-add-input]') as HTMLInputElement

  it('Enter adds the typed item to that list and keeps the field open for the next', async () => {
    const { saveCard, showCard } = installHelmStub(WITH_LIST)
    renderMode()
    await screen.findByText('Prayer Requests')

    await act(async () => {})
    fireEvent.click(document.querySelector('[data-quick-add="pr"]') as HTMLElement)
    // The chip is not a click on the card: it must not cue or switch anything.
    expect(showCard).not.toHaveBeenCalled()
    fireEvent.change(field(), { target: { value: '- Bro. Allen' } })
    fireEvent.keyDown(field(), { key: 'Enter' })

    expect(saveCard).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'pr', type: 'list', points: ['The Hollis family', 'Bro. Allen'] })
    )
    expect(field().value).toBe('')
  })

  it('an empty Enter adds nothing, and Escape closes the field without reaching the page', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { saveCard, setOutput } = installHelmStub(WITH_LIST)
    renderMode(keyHandlerRef)
    await screen.findByText('Prayer Requests')

    await act(async () => {})
    fireEvent.click(document.querySelector('[data-quick-add="pr"]') as HTMLElement)
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(saveCard).not.toHaveBeenCalled()

    const reached = vi.fn()
    const onDocKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') reached()
    }
    document.addEventListener('keydown', onDocKey)
    fireEvent.keyDown(field(), { key: 'Escape' })
    document.removeEventListener('keydown', onDocKey)
    expect(reached).not.toHaveBeenCalled()
    expect(field()).toBeNull()
    expect(setOutput).not.toHaveBeenCalled()
  })

  it('only list cards offer it', async () => {
    installHelmStub(WITH_LIST)
    renderMode()
    await screen.findByText('Prayer Requests')
    expect(document.querySelectorAll('[data-quick-add]').length).toBe(1)
  })
})

describe('PreServiceMode: a closed draft can be undone (rule 4)', () => {
  const openNew = (): void => {
    fireEvent.click(screen.getByRole('button', { name: /^\+ Add a card/ }))
  }

  it('Escape on an untouched editor just closes it', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    installHelmStub(baseState)
    renderMode(keyHandlerRef)
    await screen.findByText('Psalm 122:1')

    openNew()
    expect(keyHandlerRef.current?.isModalOpen()).toBe(true)
    act(() => keyHandlerRef.current?.onEscape())
    expect(keyHandlerRef.current?.isModalOpen()).toBe(false)
    expect(screen.queryByText('Closed without saving')).toBeNull()
  })

  it('Escape with something typed offers Undo, and Undo brings the draft back as it was', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    installHelmStub(baseState)
    renderMode(keyHandlerRef)
    await screen.findByText('Psalm 122:1')

    openNew()
    fireEvent.click(screen.getByText('Big message'))
    fireEvent.change(screen.getByPlaceholderText('Welcome'), { target: { value: 'Happy Easter' } })
    // Let the editor's dirty report (a passive effect) land before the Escape.
    await act(async () => {})
    act(() => keyHandlerRef.current?.onEscape())

    expect(keyHandlerRef.current?.isModalOpen()).toBe(false)
    expect(screen.queryByPlaceholderText('Welcome')).toBeNull()
    expect(screen.getByText('Closed without saving')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(keyHandlerRef.current?.isModalOpen()).toBe(true)
    expect((screen.getByPlaceholderText('Welcome') as HTMLInputElement).value).toBe('Happy Easter')
    expect(screen.queryByText('Closed without saving')).toBeNull()
  })

  it('opening the editor again after a discarded draft starts clean', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    installHelmStub(baseState)
    renderMode(keyHandlerRef)
    await screen.findByText('Psalm 122:1')

    openNew()
    fireEvent.click(screen.getByText('Big message'))
    fireEvent.change(screen.getByPlaceholderText('Welcome'), { target: { value: 'Happy Easter' } })
    await act(async () => {})
    act(() => keyHandlerRef.current?.onEscape())

    openNew()
    fireEvent.click(screen.getByText('Big message'))
    expect((screen.getByPlaceholderText('Welcome') as HTMLInputElement).value).toBe('')
    expect(screen.queryByText('Closed without saving')).toBeNull()
  })
})
