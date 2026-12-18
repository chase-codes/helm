// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, waitFor, act, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest'
import { SlidesTrack, type SlidesKeyRef } from './SlidesTrack'
import { ThemeCtx } from './ThemeCtx'
import { themeFor } from '../../shared/theme'
import type { MediaItem, PresentationState } from '../../shared/types'
import type { PanelWidthControl } from './usePanelWidth'
import { settleAndClear } from '../../test/mocks'
import { LIBRARY_DELETE, LIBRARY_DELETE_ARMED } from './useLibraryDelete'
import { railHint } from './railHints'

// This project's vitest config does not set `globals: true`, so
// @testing-library/react's auto afterEach(cleanup) never registers; without
// this, DOM from one test leaks into the next.
afterEach(cleanup)

const T = themeFor('classic', 'dark')

const items: MediaItem[] = [
  { id: 'deck1', type: 'deck', title: 'Sermon.pptx', filePath: null, slides: ['deck1/1.png', 'deck1/2.png'], createdAt: 1 },
  { id: 'img1', type: 'image', title: 'Welcome.jpg', filePath: 'img1.jpg', slides: [], createdAt: 2 },
  { id: 'vid1', type: 'video', title: 'Promo.mp4', filePath: 'video/promo.mp4', slides: [], createdAt: 3 }
]

// Shared presentation/video sub-objects, used by both the default stub and any
// test that needs a variant helm (e.g. an empty library) without duplicating
// the whole shape.
type StubHelm = {
  presentation: {
    get: () => Promise<PresentationState>
    cue: ReturnType<typeof vi.fn>
    goLive: ReturnType<typeof vi.fn>
    take: ReturnType<typeof vi.fn>
    setOutput: ReturnType<typeof vi.fn>
    onState: () => () => void
  }
  video: Record<string, unknown>
}

function baseHelm(pres?: PresentationState): StubHelm {
  const state: PresentationState = pres ?? { output: 'black', liveKey: null, liveSnap: null, cuedKey: null, cuedSnap: null }
  return {
    presentation: {
      get: () => Promise.resolve(state),
      cue: vi.fn(),
      goLive: vi.fn(),
      take: vi.fn(),
      setOutput: vi.fn(),
      onState: () => () => {}
    },
    video: {
      get: () => Promise.resolve({ key: null, src: null, playing: false, positionMs: 0, durationMs: 0, volume: 1, muted: false }),
      onState: () => () => {},
      load: vi.fn(), play: vi.fn(), pause: vi.fn(),
      seek: vi.fn(), setVolume: vi.fn(), setMuted: vi.fn(), reportDuration: vi.fn()
    }
  }
}

function makeHelm(pres?: PresentationState): StubHelm & { media: Record<string, unknown> } {
  return {
    ...baseHelm(pres),
    media: {
      list: () => Promise.resolve(items),
      importImages: vi.fn(() => Promise.resolve({ items })),
      importVideo: vi.fn(() => Promise.resolve({ items })),
      importDeck: vi.fn(() => Promise.resolve({ items })),
      remove: vi.fn((id: string) => Promise.resolve(items.filter((i) => i.id !== id))),
      onImportProgress: () => () => {}
    }
  }
}

function installHelmStub(pres?: PresentationState): {
  goLive: ReturnType<typeof vi.fn>
  cue: ReturnType<typeof vi.fn>
  take: ReturnType<typeof vi.fn>
  setOutput: ReturnType<typeof vi.fn>
} {
  const helm = makeHelm(pres)
  ;(window as unknown as { helm: unknown }).helm = helm
  return {
    goLive: helm.presentation.goLive,
    cue: helm.presentation.cue,
    take: helm.presentation.take,
    setOutput: helm.presentation.setOutput
  }
}

const stubPanel = (width: number): PanelWidthControl => ({ width, dragging: false, startDrag: vi.fn() })

function renderTrack(opts?: { leftPanel?: PanelWidthControl; rightPanel?: PanelWidthControl }): ReturnType<typeof render> {
  return render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <SlidesTrack
        slidesKeyRef={{ current: null }}
        active
        track="slides"
        setTrack={() => {}}
        leftPanel={opts?.leftPanel ?? stubPanel(270)}
        rightPanel={opts?.rightPanel ?? stubPanel(330)}
      />
    </ThemeCtx.Provider>
  )
}

describe('SlidesTrack', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('renders both library item titles from media.list', async () => {
    installHelmStub()
    renderTrack()
    expect(await screen.findByText('▤ Sermon.pptx')).toBeTruthy()
    expect(await screen.findByText('▣ Welcome.jpg')).toBeTruthy()
  })

  it('selecting the deck shows its numbered slide rail', async () => {
    installHelmStub()
    renderTrack()
    const deckRow = (await screen.findByText('▤ Sermon.pptx')).closest('button') as HTMLButtonElement
    fireEvent.click(deckRow)
    expect(await screen.findByText('1')).toBeTruthy()
    expect(await screen.findByText('2')).toBeTruthy()
  })

  it('the deck rail hint promises a cue, not a take (the old hint said "put it on screen")', async () => {
    installHelmStub()
    renderTrack()
    fireEvent.click((await screen.findByText('▤ Sermon.pptx')).closest('button') as HTMLButtonElement)
    expect(await screen.findByText(railHint('slide'))).toBeTruthy()
    expect(screen.queryByText(/put it on screen/)).toBeNull()
  })

  it('does not show a slide rail for a single-slide image item', async () => {
    installHelmStub()
    renderTrack()
    const imgRow = (await screen.findByText('▣ Welcome.jpg')).closest('button') as HTMLButtonElement
    fireEvent.click(imgRow)
    expect(screen.queryByText('1')).toBeNull()
  })

  it('Go Live calls presentation.goLive with a pres: key', async () => {
    const { goLive } = installHelmStub()
    renderTrack()
    await screen.findByText('▤ Sermon.pptx')
    const goLiveBtn = (await screen.findByText('Go live')).closest('button') as HTMLButtonElement
    fireEvent.click(goLiveBtn)
    expect(goLive).toHaveBeenCalledWith(expect.stringMatching(/^pres:/), expect.anything())
  })

  it('shows the LibreOffice-missing fallback modal when importDeck reports no-libreoffice', async () => {
    installHelmStub()
    window.helm.media.importDeck = vi.fn(async () => ({ items: [], error: 'no-libreoffice' as const }))
    renderTrack()
    const importBtn = (await screen.findByText('+ Import')).closest('button') as HTMLButtonElement
    fireEvent.click(importBtn)
    const pptBtn = (await screen.findByText('Slides / PDF')).closest('button') as HTMLButtonElement
    fireEvent.click(pptBtn)
    expect(
      await screen.findByText(
        'Install LibreOffice to import PowerPoint decks, or export your slides as images and add them individually.'
      )
    ).toBeTruthy()
  })

  it('shows an importing spinner while a deck import is in flight, then clears it', async () => {
    installHelmStub()
    let resolveImport!: (r: { items: MediaItem[] }) => void
    window.helm.media.importDeck = vi.fn(() => new Promise<{ items: MediaItem[] }>((res) => { resolveImport = res }))
    renderTrack()
    await screen.findByText('▤ Sermon.pptx')
    fireEvent.click((await screen.findByText('+ Import')).closest('button') as HTMLButtonElement)
    fireEvent.click((await screen.findByText('Slides / PDF')).closest('button') as HTMLButtonElement)
    expect(await screen.findByText(/Importing/i)).toBeTruthy()
    resolveImport({ items })
    await waitFor(() => expect(screen.queryByText(/Importing/i)).toBeNull())
  })

  it('a canceled import (canceled:true) leaves the current selection untouched', async () => {
    const { cue } = installHelmStub()
    // Select the image item first, so we can prove a canceled deck-import doesn't
    // silently steal selection back to the deck (items[0]).
    renderTrack()
    const imgRow = (await screen.findByText('▣ Welcome.jpg')).closest('button') as HTMLButtonElement
    fireEvent.click(imgRow)
    // Settle on the cue the click causes, not on the row's text — the cue effect is
    // passive and can land after the DOM gate would have resolved.
    await settleAndClear(cue, 'pres:img1:0', expect.anything())

    // Simulate a cancelled OS file picker via the explicit `canceled` flag (Task 2's
    // MediaImportResult), not an id-diff heuristic.
    window.helm.media.importDeck = vi.fn(async () => ({ items, canceled: true }))
    const importBtn = (await screen.findByText('+ Import')).closest('button') as HTMLButtonElement
    fireEvent.click(importBtn)
    const pptBtn = (await screen.findByText('Slides / PDF')).closest('button') as HTMLButtonElement
    fireEvent.click(pptBtn)

    // Give the resolved promise a tick to flush.
    await screen.findByText('▣ Welcome.jpg')
    // No slide rail (deck rail only renders when a deck is selected) — selection is
    // still the image, not silently reassigned to items[0] (the deck).
    expect(screen.queryByText('1')).toBeNull()
    expect(screen.queryByText('2')).toBeNull()
    // The cue effect must not have re-fired for the deck as a result of the cancel.
    expect(cue).not.toHaveBeenCalledWith(expect.stringContaining('deck1'), expect.anything())
  })

  it('auto-selects a newly imported image (non-empty library) instead of keeping the old selection', async () => {
    installHelmStub()
    const newItem: MediaItem = { id: 'imgNEW', type: 'image', title: 'New.jpg', filePath: 'imgNEW.jpg', slides: [], createdAt: 9 }
    window.helm.media.importImages = vi.fn(async () => ({ items: [newItem, ...items] }))
    renderTrack()
    await screen.findByText('▤ Sermon.pptx')       // library loaded, deck selected by default
    fireEvent.click((await screen.findByText('+ Import')).closest('button') as HTMLButtonElement)
    fireEvent.click((await screen.findByText('Images')).closest('button') as HTMLButtonElement)
    // The new image becomes selected (its row shows the live dot), old deck no longer selected.
    await screen.findByText('▣ New.jpg')
    await waitFor(() => {
      const row = (screen.getByText('▣ New.jpg').closest('button')) as HTMLButtonElement
      expect(row.querySelector('span[style*="border-radius: 50%"]')).toBeTruthy()
    })
  })

  it('shows a brief "Imported ✓" confirmation after a successful import', async () => {
    installHelmStub()
    const newItem: MediaItem = { id: 'imgNEW', type: 'image', title: 'New.jpg', filePath: 'imgNEW.jpg', slides: [], createdAt: 9 }
    window.helm.media.importImages = vi.fn(async () => ({ items: [newItem, ...items] }))
    renderTrack()
    await screen.findByText('▤ Sermon.pptx')
    fireEvent.click((await screen.findByText('+ Import')).closest('button') as HTMLButtonElement)
    fireEvent.click((await screen.findByText('Images')).closest('button') as HTMLButtonElement)
    expect(await screen.findByText(/Imported/)).toBeTruthy()
  })

  it('selecting a video item loads it into the shared video state', async () => {
    installHelmStub()
    renderTrack()
    const vidRow = (await screen.findByText('▶ Promo.mp4')).closest('button') as HTMLButtonElement
    fireEvent.click(vidRow)
    await waitFor(() =>
      expect(window.helm.video.load).toHaveBeenCalledWith('pres:vid1:0', 'helm-media://video/promo.mp4')
    )
  })

  it('going live on a video lands it paused (no surprise audio on go-live)', async () => {
    installHelmStub()
    renderTrack()
    const vidRow = (await screen.findByText('▶ Promo.mp4')).closest('button') as HTMLButtonElement
    fireEvent.click(vidRow)
    const goLiveBtn = (await screen.findByText('Go live')).closest('button') as HTMLButtonElement
    fireEvent.click(goLiveBtn)
    await waitFor(() => expect(window.helm.video.pause).toHaveBeenCalled())
    expect(window.helm.presentation.goLive).toHaveBeenCalledWith('pres:vid1:0', expect.anything())
  })

  it('a selected video item renders the synced VideoCanvas (not just a poster) in the hero', async () => {
    installHelmStub()
    renderTrack()
    const vidRow = (await screen.findByText('▶ Promo.mp4')).closest('button') as HTMLButtonElement
    fireEvent.click(vidRow)
    // VideoCanvas renders <video playsInline> with NO preload attribute; SlideCanvas
    // posters (e.g. the left-rail thumbnails) always have preload="metadata". A video
    // element lacking preload="metadata" therefore proves the heroMedia/VideoCanvas
    // wiring is present — a bare querySelector('video') would match a rail poster instead.
    await waitFor(() => {
      const videos = Array.from(document.querySelectorAll('video'))
      expect(videos.some((v) => v.getAttribute('preload') !== 'metadata')).toBe(true)
    })
  })

  it('shows an empty-state hint when the library has no items', async () => {
    const empty = { ...makeHelm(), media: { list: () => Promise.resolve([]),
      importImages: vi.fn(() => Promise.resolve({ items: [] })),
      importVideo: vi.fn(() => Promise.resolve({ items: [] })),
      importDeck: vi.fn(() => Promise.resolve({ items: [] })),
      remove: vi.fn(() => Promise.resolve([])),
      onImportProgress: () => () => {} } };
    (window as unknown as { helm: unknown }).helm = empty;
    renderTrack()
    expect(await screen.findByText(/No media yet/i)).toBeTruthy()
  })

  it('the import menu opens downward (top-anchored, not bottom-anchored)', async () => {
    installHelmStub()
    renderTrack()
    const importBtn = (await screen.findByText('+ Import')).closest('button') as HTMLButtonElement
    fireEvent.click(importBtn)
    const menu = (await screen.findByText('Images')).closest('div') as HTMLElement
    // The popover container carries an explicit top offset and no bottom offset.
    expect(menu.style.bottom).toBe('')
    expect(menu.style.top).not.toBe('')
  })

  it('+ Import is the full-width chip at the top of the rail, above the library header', async () => {
    installHelmStub()
    renderTrack()
    const chip = (await screen.findByText('+ Import')).closest('button') as HTMLButtonElement
    const header = screen.getByTitle('Presentations & media')
    expect(chip.compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(chip.style.width).toBe('100%')
  })

  it('renders both resize dividers wired to the panel controls', async () => {
    installHelmStub()
    const left = stubPanel(270)
    const right = stubPanel(330)
    const r = renderTrack({ leftPanel: left, rightPanel: right })
    await screen.findByText('▤ Sermon.pptx')
    const dividers = r.getAllByTitle('Drag to resize')
    expect(dividers).toHaveLength(2)
    fireEvent.mouseDown(dividers[0], { clientX: 10 })
    expect(left.startDrag).toHaveBeenCalled()
    fireEvent.mouseDown(dividers[1], { clientX: 10 })
    expect(right.startDrag).toHaveBeenCalled()
  })

  it('renders only the left divider when the selected item has no right panel', async () => {
    installHelmStub()
    const left = stubPanel(270)
    const right = stubPanel(330)
    const r = renderTrack({ leftPanel: left, rightPanel: right })
    // An image item has no right-hand panel (unlike a deck or video), so the right
    // divider must not render alongside nothing to divide.
    const imgRow = (await r.findByText('▣ Welcome.jpg')).closest('button') as HTMLButtonElement
    fireEvent.click(imgRow)
    await waitFor(() => expect(r.queryByText('1')).toBeNull()) // no deck slide rail up
    const dividers = r.getAllByTitle('Drag to resize')
    expect(dividers).toHaveLength(1)
    fireEvent.mouseDown(dividers[0], { clientX: 10 })
    expect(left.startDrag).toHaveBeenCalled()
    expect(right.startDrag).not.toHaveBeenCalled()
  })

  it('labels a PDF deck PDF, not PowerPoint', async () => {
    installHelmStub()
    const pdf: MediaItem = { id: 'pdf1', type: 'deck', title: 'Notes.pdf', filePath: null, slides: ['pdf1/1.png'], createdAt: 9 }
    ;(window as unknown as { helm: { media: { list: () => Promise<MediaItem[]> } } }).helm.media.list = () =>
      Promise.resolve([...items, pdf])
    renderTrack()
    expect(await screen.findByText('1 slide · PDF')).toBeTruthy()
    expect(screen.getByText('2 slides · PowerPoint')).toBeTruthy()
  })

  it('a failed deck import does not blame PowerPoint', async () => {
    installHelmStub()
    vi.spyOn(console, 'error').mockImplementation(() => {}) // runImport logs the rejection
    ;(window as unknown as { helm: { media: { importDeck: () => Promise<never> } } }).helm.media.importDeck = () =>
      Promise.reject(new Error('rasterize failed'))
    renderTrack()
    await screen.findByText('▤ Sermon.pptx')
    fireEvent.click(screen.getByText('+ Import'))
    fireEvent.click(screen.getByText('Slides / PDF'))
    expect(await screen.findByText("Couldn't import that file")).toBeTruthy()
    expect(screen.getByText("Couldn't convert that presentation or PDF.")).toBeTruthy()
  })
})

describe('SlidesTrack: Delete from library confirms rather than undoing (decision 2)', () => {
  const rowFor = (t: string): HTMLButtonElement => screen.getByText(t).closest('button') as HTMLButtonElement
  // Right-click, arm, then step past the arm guard so the next click is a real decision.
  // Fake timers must be installed before arming, since that is when the guard timer starts.
  const armDelete = (t: string): void => {
    vi.useFakeTimers()
    try {
      fireEvent.contextMenu(rowFor(t))
      fireEvent.click(screen.getByText(LIBRARY_DELETE))
      act(() => {
        vi.advanceTimersByTime(400)
      })
    } finally {
      vi.useRealTimers()
    }
  }

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('the first click only arms: nothing is deleted and the menu stays open', async () => {
    installHelmStub()
    renderTrack()
    await screen.findByText('▣ Welcome.jpg')
    fireEvent.contextMenu(rowFor('▣ Welcome.jpg'))
    fireEvent.click(await screen.findByText(LIBRARY_DELETE))

    expect(window.helm.media.remove).not.toHaveBeenCalled()
    expect(screen.getByText(LIBRARY_DELETE_ARMED)).toBeTruthy()
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('the confirming click deletes at once, with no undo toast', async () => {
    installHelmStub()
    renderTrack()
    await screen.findByText('▣ Welcome.jpg')
    armDelete('▣ Welcome.jpg')
    fireEvent.click(screen.getByText(LIBRARY_DELETE_ARMED))

    expect(window.helm.media.remove).toHaveBeenCalledWith('img1')
    await waitFor(() => expect(screen.queryByText('▣ Welcome.jpg')).toBeNull())
    expect(screen.queryByText(/Undo/)).toBeNull()
  })

  it('deleting the cued item moves the hero to its neighbour', async () => {
    installHelmStub()
    renderTrack()
    await screen.findByText('▣ Welcome.jpg')
    fireEvent.click(rowFor('▣ Welcome.jpg'))
    armDelete('▣ Welcome.jpg')
    fireEvent.click(screen.getByText(LIBRARY_DELETE_ARMED))

    // pickNeighborId: the row after the deleted one takes its place.
    await waitFor(() => expect(rowFor('▶ Promo.mp4').style.boxShadow).toContain(T.sermon))
  })

  it('refuses to delete the item on screen, and says why', async () => {
    installHelmStub({
      output: 'live',
      liveKey: 'pres:deck1:0',
      liveSnap: { kind: 'image', src: 'helm-media://deck1/1.png' },
      cuedKey: null,
      cuedSnap: null
    })
    renderTrack()
    await screen.findByText('▤ Sermon.pptx')
    // The live state has reached the component once Go live ghosts on the cued (live) deck.
    await waitFor(() =>
      expect((screen.getByRole('button', { name: /Go live/ }) as HTMLButtonElement).disabled).toBe(true)
    )
    fireEvent.contextMenu(rowFor('▤ Sermon.pptx'))
    const item = await screen.findByRole('menuitem', { name: /take it down first/i })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(item)
    expect(window.helm.media.remove).not.toHaveBeenCalled()
  })

  it('answers neither the Delete key nor shift-click, like the song library', async () => {
    installHelmStub()
    const slidesKeyRef = { current: null } as { current: null | Record<string, unknown> }
    render(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <SlidesTrack
          slidesKeyRef={slidesKeyRef as never}
          active
          track="slides"
          setTrack={() => {}}
          leftPanel={stubPanel(270)}
          rightPanel={stubPanel(330)}
        />
      </ThemeCtx.Provider>
    )
    await screen.findByText('▣ Welcome.jpg')
    fireEvent.click(rowFor('▤ Sermon.pptx'))
    fireEvent.click(rowFor('▶ Promo.mp4'), { shiftKey: true })

    expect(document.querySelectorAll('[data-selected]')).toHaveLength(0)
    expect(slidesKeyRef.current && 'onDelete' in slidesKeyRef.current).toBe(false)
  })
})

describe('SlidesTrack — double-click to go live (#58)', () => {
  it('double-clicking a media row takes its first slide live', async () => {
    const { take } = installHelmStub()
    renderTrack()
    fireEvent.doubleClick((await screen.findByText('▤ Sermon.pptx')).closest('button') as HTMLButtonElement)
    await waitFor(() => expect(take).toHaveBeenCalledWith('pres:deck1:0', expect.anything()))
  })

  it('double-clicking a deck slide row takes that slide live', async () => {
    const { take } = installHelmStub()
    renderTrack()
    fireEvent.click((await screen.findByText('▤ Sermon.pptx')).closest('button') as HTMLButtonElement)
    fireEvent.doubleClick((await screen.findByText('2')).closest('button') as HTMLButtonElement)
    await waitFor(() => expect(take).toHaveBeenCalledWith('pres:deck1:1', expect.anything()))
  })

  // takeSlideLive mirrors goLive's video rule: a video reaches the screen PAUSED, never
  // auto-playing audio into the room. Only the deck was covered before, so this branch —
  // the one that touches the shared video state — ran untested.
  it('double-clicking a video row lands it paused, not playing', async () => {
    const { take } = installHelmStub()
    renderTrack()
    fireEvent.doubleClick((await screen.findByText('▶ Promo.mp4')).closest('button') as HTMLButtonElement)
    await waitFor(() => expect(take).toHaveBeenCalledWith('pres:vid1:0', expect.anything()))
    expect(window.helm.video.load).toHaveBeenCalledWith('pres:vid1:0', 'helm-media://video/promo.mp4')
    expect(window.helm.video.pause).toHaveBeenCalled()
    expect(window.helm.video.play).not.toHaveBeenCalled()
  })

  // The whole point of the identity return in `takeLive`: an impatient extra click on the
  // video already on screen must not disturb it. Re-loading or re-pausing would jump a
  // playing video back to its anchor in front of the room.
  it('a double-click on the video already live does not reload or re-pause it', async () => {
    const live: PresentationState = { output: 'live', liveKey: 'pres:vid1:0', liveSnap: null, cuedKey: null, cuedSnap: null }
    const { take, goLive, setOutput } = installHelmStub(live)
    renderTrack()
    const row = (await screen.findByText('▶ Promo.mp4')).closest('button') as HTMLButtonElement
    // Selecting the video arms the preview (video.load), which is the single-click behavior
    // this test is not about — clear it so the assertions below only see the double-click.
    fireEvent.click(row)
    await waitFor(() => expect(window.helm.video.load).toHaveBeenCalled())
    ;(window.helm.video.load as ReturnType<typeof vi.fn>).mockClear()
    ;(window.helm.video.pause as ReturnType<typeof vi.fn>).mockClear()

    fireEvent.doubleClick(row)
    await waitFor(() => expect(take).toHaveBeenCalledWith('pres:vid1:0', expect.anything()))
    expect(window.helm.video.load).not.toHaveBeenCalled()
    expect(window.helm.video.pause).not.toHaveBeenCalled()
    expect(goLive).not.toHaveBeenCalled()
    expect(setOutput).not.toHaveBeenCalledWith('black')
  })

  it('never blacks the screen when that slide is already live', async () => {
    const live: PresentationState = { output: 'live', liveKey: 'pres:deck1:0', liveSnap: null, cuedKey: null, cuedSnap: null }
    const { take, goLive, setOutput } = installHelmStub(live)
    renderTrack()
    fireEvent.doubleClick((await screen.findByText('▤ Sermon.pptx')).closest('button') as HTMLButtonElement)
    await waitFor(() => expect(take).toHaveBeenCalledWith('pres:deck1:0', expect.anything()))
    expect(goLive).not.toHaveBeenCalled()
    expect(setOutput).not.toHaveBeenCalledWith('black')
  })
})

describe('SlidesTrack: a library row keeps its name readable at the default width (rule 5)', () => {
  const LONG = 'Christmas_Eve_Candlelight_Service_2026.pptx'
  const withLong = (): void => {
    installHelmStub()
    const long: MediaItem = { id: 'long1', type: 'deck', title: LONG, filePath: null, slides: ['long1/1.png', 'long1/2.png', 'long1/3.png'], createdAt: 9 }
    ;(window as unknown as { helm: { media: { list: () => Promise<MediaItem[]> } } }).helm.media.list = () =>
      Promise.resolve([...items, long])
  }
  const rowOf = (id: string): HTMLElement => document.querySelector(`[data-media-id="${id}"]`) as HTMLElement

  it('the name takes two lines and can break anywhere; only the second line clips', async () => {
    withLong()
    renderTrack()
    await screen.findByText('3 slides · PowerPoint')
    const title = rowOf('long1').querySelector('[data-media-title]') as HTMLElement
    expect(title.style.webkitLineClamp).toBe('2')
    expect(title.style.whiteSpace).not.toBe('nowrap')
    expect(title.style.overflowWrap).toBe('anywhere')
    // The icon holds to the name with a no-break space, so a name with no spaces does not
    // strand it alone on the first line.
    expect(title.textContent).toBe(`▤\u00A0${LONG}`)
    const meta = rowOf('long1').querySelector('[data-media-meta]') as HTMLElement
    expect(meta.style.whiteSpace).toBe('nowrap')
    expect(meta.style.textOverflow).toBe('ellipsis')
    expect(meta.style.minWidth).toBe('0px')
  })

  it('the header row names the cued presentation and the slide it is on', async () => {
    withLong()
    renderTrack()
    await screen.findByText('3 slides · PowerPoint')
    fireEvent.click(rowOf('long1'))
    const row = document.querySelector('[data-page-header]') as HTMLElement
    expect(within(row).getByText(LONG)).toBeTruthy()
    expect(within(row).getByText('Slide 1 of 3 · PowerPoint')).toBeTruthy()
  })

  it('the count leads the second line, so a narrow rail clips the kind, not the count', async () => {
    withLong()
    renderTrack()
    expect(await screen.findByText('3 slides · PowerPoint')).toBeTruthy()
    expect(screen.getByText('2 slides · PowerPoint')).toBeTruthy()
  })

  it('the state badge sits at the end of the second line, never beside the name', async () => {
    withLong()
    renderTrack()
    await screen.findByText('3 slides · PowerPoint')
    const badge = await waitFor(() => {
      const b = rowOf('deck1').querySelector('[data-badge="cued"]') as HTMLElement
      expect(b).toBeTruthy()
      return b
    })
    const meta = rowOf('deck1').querySelector('[data-media-meta]') as HTMLElement
    expect(badge.parentElement).toBe(meta.parentElement)
    expect(meta.nextElementSibling).toBe(badge)
    expect(badge.style.flexShrink).toBe('0')
    // The name's line holds nothing but the name, cued or not, so cueing never re-wraps it.
    const title = rowOf('deck1').querySelector('[data-media-title]') as HTMLElement
    expect(title.parentElement?.contains(badge)).toBe(true)
    expect(title.contains(badge)).toBe(false)
    expect(Array.from(rowOf('deck1').children).some((c) => c === badge)).toBe(false)
  })

  it('the row tooltip carries the whole name and line', async () => {
    withLong()
    renderTrack()
    await screen.findByText('3 slides · PowerPoint')
    expect(rowOf('long1').title).toBe(`${LONG} · 3 slides · PowerPoint`)
  })

  it('the slide rail heading clips a long name and keeps its count whole', async () => {
    withLong()
    renderTrack()
    await screen.findByText('3 slides · PowerPoint')
    fireEvent.click(rowOf('long1'))
    const heading = await waitFor(() => {
      const h = document.querySelector('[data-deck-title]') as HTMLElement
      expect(h?.textContent).toBe(LONG)
      return h
    })
    expect(heading.style.textOverflow).toBe('ellipsis')
    expect(heading.style.minWidth).toBe('0px')
    expect(heading.title).toBe(LONG)
    const count = heading.nextElementSibling as HTMLElement
    expect(count.textContent).toBe('3 slides')
    expect(count.style.flexShrink).toBe('0')
  })
})

describe('SlidesTrack: live and queued signals (rule 1, decision 7)', () => {
  const DECK_LIVE: PresentationState = {
    output: 'live',
    liveKey: 'pres:deck1:0',
    liveSnap: { kind: 'image', src: 'helm-media://deck1/1.png' },
    cuedKey: 'pres:deck1:0',
    cuedSnap: null
  }
  const rgb = (hex: string): string => {
    const n = parseInt(hex.slice(1), 16)
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
  }
  const rowFor = (t: string): HTMLButtonElement => screen.getByText(t).closest('button') as HTMLButtonElement

  it('the live deck row says LIVE in red; a selected item that is not live gets no red', async () => {
    installHelmStub(DECK_LIVE)
    renderTrack()
    await screen.findByText('▣ Welcome.jpg')
    await waitFor(() => expect(within(rowFor('▤ Sermon.pptx')).getByText('LIVE')).toBeTruthy())
    expect(rowFor('▤ Sermon.pptx').style.boxShadow).toBe(`inset 0 0 0 2px ${T.live}`)

    fireEvent.click(rowFor('▣ Welcome.jpg'))
    expect(rowFor('▣ Welcome.jpg').style.boxShadow).not.toContain(T.live)
    expect(within(rowFor('▣ Welcome.jpg')).queryByText('LIVE')).toBeNull()
  })

  it('selecting another item while a deck is live marks it QUEUED and names it on Go live', async () => {
    installHelmStub(DECK_LIVE)
    renderTrack()
    await screen.findByText('▣ Welcome.jpg')
    fireEvent.click(rowFor('▣ Welcome.jpg'))

    const badge = await waitFor(() => within(rowFor('▣ Welcome.jpg')).getByText('QUEUED') as HTMLElement)
    expect(badge.style.color).toBe(rgb(T.sermon))
    const primary = screen.getByRole('button', { name: /Go live/ }) as HTMLButtonElement
    expect(primary.title).toBe('Go live with Welcome.jpg')
  })

  it('nothing is QUEUED while the screen is black', async () => {
    installHelmStub()
    renderTrack()
    await screen.findByText('▣ Welcome.jpg')
    fireEvent.click(rowFor('▣ Welcome.jpg'))
    expect(screen.queryByText('QUEUED')).toBeNull()
  })

  it('the live deck slide rings red, not green', async () => {
    installHelmStub(DECK_LIVE)
    renderTrack()
    const first = (await screen.findByText('1')).closest('button') as HTMLButtonElement
    await waitFor(() => expect(within(first).getByText('LIVE')).toBeTruthy())
    const thumb = within(first).getByText('LIVE').parentElement as HTMLElement
    expect(thumb.style.boxShadow).toContain(T.live)
    expect(thumb.style.boxShadow).not.toContain(T.sermon)
  })

  it('the Imported confirmation is not red', async () => {
    installHelmStub()
    const newItem: MediaItem = { id: 'imgNEW', type: 'image', title: 'New.jpg', filePath: 'imgNEW.jpg', slides: [], createdAt: 9 }
    window.helm.media.importImages = vi.fn(async () => ({ items: [newItem, ...items] }))
    renderTrack()
    await screen.findByText('▤ Sermon.pptx')
    fireEvent.click((await screen.findByText('+ Import')).closest('button') as HTMLButtonElement)
    fireEvent.click((await screen.findByText('Images')).closest('button') as HTMLButtonElement)
    const flash = (await screen.findByText(/Imported/)) as HTMLElement
    expect(flash.style.color).toBe(rgb(T.sermon))
  })
})

describe('SlidesTrack: digits jump within the cued deck (rule 9)', () => {
  const renderWithRef = (): SlidesKeyRef => {
    const slidesKeyRef: SlidesKeyRef = { current: null }
    render(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <SlidesTrack
          slidesKeyRef={slidesKeyRef}
          active
          track="slides"
          setTrack={() => {}}
          leftPanel={stubPanel(270)}
          rightPanel={stubPanel(330)}
        />
      </ThemeCtx.Provider>
    )
    return slidesKeyRef
  }

  it('digit 2 cues slide 2 of the selected deck, as tapping its rail row would', async () => {
    const { cue } = installHelmStub()
    const ref = renderWithRef()
    fireEvent.click((await screen.findByText('▤ Sermon.pptx')).closest('button') as HTMLButtonElement)
    await settleAndClear(cue, 'pres:deck1:0', expect.anything())

    act(() => ref.current?.onAction({ id: 'item.jump', digit: 2 }))
    await waitFor(() => expect(cue).toHaveBeenCalledWith('pres:deck1:1', expect.anything()))
  })

  it('a digit past the last slide, or on a single image, does nothing', async () => {
    const { cue } = installHelmStub()
    const ref = renderWithRef()
    fireEvent.click((await screen.findByText('▤ Sermon.pptx')).closest('button') as HTMLButtonElement)
    await settleAndClear(cue, 'pres:deck1:0', expect.anything())
    act(() => ref.current?.onAction({ id: 'item.jump', digit: 3 }))

    fireEvent.click(screen.getByText('▣ Welcome.jpg').closest('button') as HTMLButtonElement)
    await settleAndClear(cue, 'pres:img1:0', expect.anything())
    act(() => ref.current?.onAction({ id: 'item.jump', digit: 2 }))
    await act(async () => {})
    expect(cue).not.toHaveBeenCalled()
  })

  it('+ Add a slide opens the creator, which reports as a modal and Escape closes', async () => {
    installHelmStub()
    const ref: SlidesKeyRef = { current: null }
    render(
      <ThemeCtx.Provider value={T}>
        <SlidesTrack slidesKeyRef={ref} active track="slides" setTrack={() => {}} leftPanel={stubPanel(270)} rightPanel={stubPanel(330)} />
      </ThemeCtx.Provider>
    )
    await screen.findByText('▤ Sermon.pptx')
    fireEvent.click(screen.getByText('+ Add a slide'))
    expect(screen.getByText('Add a slide')).toBeTruthy()
    expect(ref.current?.isModalOpen()).toBe(true)
    act(() => { ref.current?.onEscape() })
    expect(screen.queryByText('Match a presentation')).toBeNull()
  })

  it('closing the creator with a title typed offers Undo, which brings the draft back', async () => {
    installHelmStub()
    const ref: SlidesKeyRef = { current: null }
    render(
      <ThemeCtx.Provider value={T}>
        <SlidesTrack slidesKeyRef={ref} active track="slides" setTrack={() => {}} leftPanel={stubPanel(270)} rightPanel={stubPanel(330)} />
      </ThemeCtx.Provider>
    )
    await screen.findByText('▤ Sermon.pptx')
    fireEvent.click(screen.getByText('+ Add a slide'))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Grace' } })
    fireEvent.click(screen.getByText('Cancel'))
    expect(screen.getByText('Closed without saving')).toBeTruthy()
    fireEvent.click(screen.getByText('Undo'))
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Grace')
  })

  it('a made presentation lists with its slide count and cues the added slide', async () => {
    const made: MediaItem = {
      id: 'made1', type: 'created', title: 'Series', filePath: null, slides: [], createdAt: 9,
      created: [
        { layout: 'title', title: 'One', subtitle: '', points: [], style: { background: { kind: 'preset', id: 'helm' }, accent: '#e0a341', font: 'sans', align: 'center' } },
        { layout: 'title', title: 'Two', subtitle: '', points: [], style: { background: { kind: 'preset', id: 'helm' }, accent: '#e0a341', font: 'sans', align: 'center' } }
      ]
    }
    const helm = makeHelm()
    const all = [...items, made]
    helm.media.list = () => Promise.resolve(all)
    helm.media.createSlide = vi.fn(() => Promise.resolve({ items: all, itemId: 'made1', index: 1 }))
    ;(window as unknown as { helm: unknown }).helm = helm
    renderTrack()
    expect(await screen.findByText('2 slides · Made in Helm')).toBeTruthy()
    fireEvent.click(screen.getByText('+ Add a slide'))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Two' } })
    fireEvent.click(document.querySelector('[data-save]') as HTMLElement)
    await waitFor(() => expect(helm.presentation.cue).toHaveBeenLastCalledWith('pres:made1:1', expect.objectContaining({ kind: 'title', title: 'Two' })))
    expect(screen.getByText('2 slides')).toBeTruthy()
  })
})
