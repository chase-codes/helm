// @vitest-environment jsdom
import { useRef, type JSX } from 'react'
import { render, screen, fireEvent, cleanup, waitFor, act, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SermonMode } from './SermonMode'
import { dispatchModeKey } from './keyDispatch'
import type { ModeKeyHandlerRef } from './App'
import { ThemeCtx } from './ThemeCtx'
import { INSTALL_HINT } from '../../shared/scripture/labels'
import { themeFor } from '../../shared/theme'
import { settleAndClear } from '../../test/mocks'
import type {
  ChapterData,
  BookExtent,
  MediaItem,
  Message,
  PresentationState,
  QuoteRow,
  QuoteScheduleItem,
  ScriptureReading,
  Slide,
  TapeRow
} from '../../shared/types'

// This project's vitest config does not set `globals: true`, so
// @testing-library/react's auto afterEach(cleanup) never registers; without
// this, DOM from one test leaks into the next.
afterEach(cleanup)
beforeEach(() => localStorage.clear())

const GENESIS_1: ChapterData = {
  book: 'Genesis',
  chapter: 1,
  verseCount: 5,
  verses: {
    1: { kjv: 'In the beginning' },
    2: { kjv: 'And the earth was without form' },
    3: { kjv: 'And God said, Let there be light' },
    4: { kjv: 'And God saw the light' },
    5: { kjv: 'And God called the light Day' }
  }
}

const NOTHING_LIVE: PresentationState = { output: 'black', liveKey: null, liveSnap: null, cuedKey: null, cuedSnap: null }
const GEN_1_1_LIVE: PresentationState = {
  output: 'live',
  liveKey: 'scr:Genesis:1:1',
  liveSnap: { kind: 'scripture', accent: '#6f9cf0', ref: 'Genesis 1:1', label: 'Genesis 1:1', columns: [] },
  cuedKey: null,
  cuedSnap: null
}

interface VerseSearchStub {
  hits: { book: string; chapter: number; verse: number; text: string }[]
  total: number
}

// The latest listener the Message track registered for tape-install progress.
let installProgress: (p: { phase: string }) => void = () => {}

function installHelmStub(
  pres: PresentationState = NOTHING_LIVE,
  schedule: ScriptureReading[] = [],
  opts: {
    media?: MediaItem[]
    tape?: Message
    quoteSchedule?: QuoteScheduleItem[]
    // What `message.search` resolves to for any query — lets a test drive MessageSearchRail's
    // TAPES/QUOTES result rows (the ones a double-click has to survive) without a real index.
    // A function form receives the query and the tape SCOPE, so a test can make the scoped
    // pass return different quotes than the unscoped one, the way a real FTS does.
    search?:
      | { tapes: TapeRow[]; quotes: QuoteRow[] }
      | ((q: string, scope: string | null) => { tapes: TapeRow[]; quotes: QuoteRow[] })
    // What `bibles.search` resolves to for any query (Task 10). Default: no hits. May
    // return a PROMISE instead of a value, so a test can leave one query's reply in flight
    // (the real IPC round-trip) while a later keystroke lands.
    verseSearch?: (q: string) => VerseSearchStub | Promise<VerseSearchStub>
    // What `bibles.bookExtent` resolves to. Default: 50 chapters × 31 verses, resolved at
    // once. Return a PROMISE the test holds to reproduce digits typed before the extent
    // lands (#17).
    bookExtent?: (book: string) => BookExtent | Promise<BookExtent>
    // Override the installed-bibles manifest (default: KJV installed). `installed: false`
    // is the no-bible state whose INSTALL_HINT must NOT fire for a merely absent chapter (#19).
    installed?: boolean
  } = {},
  // Optional second chapter, keyed by its own book/ch, with its own release — lets a test
  // fetch a DIFFERENT chapter than the default Genesis 1 (e.g. activateReading's async
  // getChapter branch for a reading outside the cache). Any book/ch not matching this pair
  // falls through to the original shared `pending` promise, so every existing caller (which
  // never names a second chapter) is unaffected.
  second?: { book: string; ch: number; data: ChapterData }
): {
  show: ReturnType<typeof vi.fn>
  goLive: ReturnType<typeof vi.fn>
  take: ReturnType<typeof vi.fn>
  setOutput: ReturnType<typeof vi.fn>
  add: ReturnType<typeof vi.fn>
  removeMany: ReturnType<typeof vi.fn>
  scheduleList: ReturnType<typeof vi.fn>
  quoteScheduleList: ReturnType<typeof vi.fn>
  quoteAdd: ReturnType<typeof vi.fn>
  quoteRemoveMany: ReturnType<typeof vi.fn>
  cue: ReturnType<typeof vi.fn>
  mediaList: ReturnType<typeof vi.fn>
  messageList: ReturnType<typeof vi.fn>
  getChapter: ReturnType<typeof vi.fn>
  search: ReturnType<typeof vi.fn>
  resolveChapter: () => void
  resolveSecondChapter: () => void
  pushState: (next: PresentationState) => void
} {
  const show = vi.fn()
  const goLive = vi.fn()
  const take = vi.fn()
  const setOutput = vi.fn()
  // Models main's schedule table rather than answering a canned []: every one of these
  // replies carries the AUTHORITATIVE list, and deferred deletes mean the rail and that
  // list legitimately disagree for five seconds. A stub that always answers [] cannot show
  // what the renderer does with a reply that still holds a row the operator watched go.
  const db: ScriptureReading[] = [...schedule]
  const add = vi.fn((r: Omit<ScriptureReading, 'id'>) => {
    db.push({ id: `new-${db.length}`, ...r })
    return Promise.resolve([...db])
  })
  const removeMany = vi.fn((ids: string[]) => {
    for (const id of ids) {
      const i = db.findIndex((r) => r.id === id)
      if (i >= 0) db.splice(i, 1)
    }
    return Promise.resolve([...db])
  })
  // A spy, not an inline arrow: undo now restores by RE-READING the schedule rather than
  // re-adding rows, so tests need to see this call.
  const scheduleList = vi.fn(() => Promise.resolve([...db]))
  const quoteDb: QuoteScheduleItem[] = [...(opts.quoteSchedule ?? [])]
  const quoteScheduleList = vi.fn(() => Promise.resolve([...quoteDb]))
  const partKey = (part?: { from: number; to: number } | null): string => (part ? `${part.from}-${part.to}` : '')
  const quoteAdd = vi.fn((msgId: string, ord: number, part?: { from: number; to: number } | null, endOrd?: number) => {
    if (!quoteDb.some((q) => q.msgId === msgId && q.ord === ord && q.endOrd === endOrd && partKey(q.part) === partKey(part))) {
      quoteDb.push({
        id: `qa-${ord}${endOrd === undefined ? '' : `-${endOrd}`}${part ? `-${partKey(part)}` : ''}`,
        msgId,
        ord,
        endOrd,
        label: endOrd === undefined ? String(ord + 1) : `${ord + 1}–${endOrd + 1}`,
        tapeNo: '47-0412',
        title: 'Faith Is The Substance',
        ...(part ? { part, text: 'It is the evidence.' } : {})
      })
    }
    return Promise.resolve([...quoteDb])
  })
  const quoteRemoveMany = vi.fn(() => Promise.resolve([]))
  const cue = vi.fn()
  const mediaList = vi.fn(() => Promise.resolve(opts.media ?? []))
  const messageList = vi.fn(() =>
    Promise.resolve(
      opts.tape
        ? [{ id: opts.tape.id, tapeNo: opts.tape.tapeNo, title: opts.tape.title, date: opts.tape.date, durationS: opts.tape.durationS }]
        : []
    )
  )
  // Main broadcasts presentation state; usePresentationState subscribes via onState. Keep
  // every subscriber (SermonMode and each track subscribe on their own, and main reaches
  // them all) so a test can push a later state (logo -> live) after mount.
  const subscribers = new Set<(s: PresentationState) => void>()
  const emit = (s: PresentationState): void => subscribers.forEach((cb) => cb(s))
  let release: () => void = () => {}
  // One pending promise shared by both getChapter call sites (live + preview), so the
  // chapter stays unresolved until the test releases it.
  const pending = new Promise<ChapterData>((res) => {
    release = () => res(GENESIS_1)
  })
  let releaseSecond: () => void = () => {}
  const secondPending = second
    ? new Promise<ChapterData>((res) => {
        releaseSecond = () => res(second.data)
      })
    : null
  const getChapter = vi.fn((book: string, ch: number) =>
    second && book === second.book && ch === second.ch ? (secondPending as Promise<ChapterData>) : pending
  )
  // Deferred into a `.then` so a `verseSearch` that THROWS becomes a rejected promise —
  // that is how a test drives the IPC-failure path, not a synchronous throw at the call.
  const search = vi.fn((q: string, versionId: string) =>
    Promise.resolve()
      .then(() => opts.verseSearch?.(q) ?? { hits: [], total: 0 })
      .then((r) => ({ ...r, versionId }))
  )
  ;(window as unknown as { helm: unknown }).helm = {
    settings: { get: () => Promise.resolve(['kjv']), set: vi.fn() },
    schedule: { list: scheduleList, add, remove: vi.fn(() => Promise.resolve([])), removeMany },
    bibles: {
      manifest: () => Promise.resolve([{ id: 'kjv', abbr: 'KJV', name: 'King James', installed: opts.installed ?? true }]),
      getChapter,
      bookExtent: (book: string) =>
        Promise.resolve(opts.bookExtent ? opts.bookExtent(book) : { chapters: 50, verseCounts: Array(50).fill(31) }),
      search,
      onProgress: () => () => {}
    },
    presentation: {
      get: () => Promise.resolve(pres),
      onState: (cb: (s: PresentationState) => void) => {
        subscribers.add(cb)
        return () => {
          subscribers.delete(cb)
        }
      },
      show,
      goLive,
      take,
      setOutput,
      cue
    },
    // Message-track stubs: an empty tape list (the default) keeps MessageMode's
    // post-mount fetch (get) from firing; pass opts.tape
    // to exercise real Message-track behavior.
    message: {
      list: messageList,
      get: (id: string) => Promise.resolve(opts.tape && opts.tape.id === id ? opts.tape : null),
      search: (q: string, scope: string | null) =>
        Promise.resolve(typeof opts.search === 'function' ? opts.search(q, scope) : (opts.search ?? { tapes: [], quotes: [] })),
      onInstallProgress: (cb: (p: { phase: string }) => void) => {
        installProgress = cb
        return () => {}
      }
    },
    quoteSchedule: { list: quoteScheduleList, add: quoteAdd, remove: vi.fn(() => Promise.resolve([])), removeMany: quoteRemoveMany },
    media: {
      list: mediaList,
      importImages: vi.fn(),
      importVideo: vi.fn(),
      importDeck: vi.fn(),
      remove: vi.fn(() => Promise.resolve([])),
      onImportProgress: () => () => {}
    },
    video: {
      get: () => Promise.resolve({ key: null, src: null, playing: false, positionMs: 0, durationMs: 0, volume: 1, muted: false }),
      onState: () => () => {},
      load: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      seek: vi.fn(),
      setVolume: vi.fn(),
      setMuted: vi.fn(),
      reportDuration: vi.fn()
    }
  }
  return {
    show,
    goLive,
    take,
    setOutput,
    add,
    removeMany,
    scheduleList,
    quoteScheduleList,
    quoteAdd,
    quoteRemoveMany,
    cue,
    mediaList,
    messageList,
    getChapter,
    search,
    resolveChapter: release,
    resolveSecondChapter: () => releaseSecond(),
    pushState: (next) => act(() => emit(next))
  }
}

function Harness({
  active = true,
  appModalOpen = false,
  lookupNonce = 0,
  keyHandlerRef,
  onOpenSettings = () => {}
}: {
  active?: boolean
  appModalOpen?: boolean
  lookupNonce?: number
  keyHandlerRef?: ModeKeyHandlerRef
  onOpenSettings?: (section?: string) => void
} = {}): JSX.Element {
  // Most tests never read the handler ref, so an internal one covers them; the
  // onAction/remount tests below pass their own external ref (SongsMode.test.tsx's
  // pattern) so they can invoke keyHandlerRef.current?.onAction directly.
  const ownRef = useRef(null)
  const ref = keyHandlerRef ?? ownRef
  return (
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <SermonMode
        themeMode="dark"
        keyHandlerRef={ref}
        active={active}
        appModalOpen={appModalOpen}
        onOpenSettings={onOpenSettings}
        biblesRevision={0}
        lookupNonce={lookupNonce}
      />
    </ThemeCtx.Provider>
  )
}

// All three tracks stay mounted under SermonMode's keep-alive wrappers (#60), so a hidden
// track's DOM — including its TrackTabs and hero buttons — is still present. These helpers
// scope queries to one track's wrapper and read its shown/hidden state; clickTab picks any
// tab button since every TrackTabs instance drives the same setTrack.
const trackPanel = (t: 'scripture' | 'message' | 'slides'): HTMLElement =>
  document.querySelector(`[data-track-panel="${t}"]`) as HTMLElement
const panelHidden = (t: 'scripture' | 'message' | 'slides'): boolean =>
  trackPanel(t).style.display === 'none'
/** Waits until the live presentation state has reached this track's closure — a resolved
 * chapter (or a loaded deck) only proves the fetch landed. The tell is the primary slot
 * ghosting: since #85 the transport never re-labels itself, so "Take down is showing" no
 * longer distinguishes a live track from a dark one — every track renders it always. */
const awaitCuedLive = (t: 'scripture' | 'message' | 'slides'): Promise<void> =>
  waitFor(() =>
    expect(
      (within(trackPanel(t)).getByRole('button', { name: /Go live/ }) as HTMLButtonElement).disabled
    ).toBe(true)
  )
const clickTab = (label: string): void => {
  fireEvent.click(screen.getAllByText(label)[0])
}

const entry = (): HTMLElement => screen.getByPlaceholderText('Add verse — John 3:16, or search a word')
const entryValue = (): string => (entry() as HTMLInputElement).value
const verseCard = (n: number): HTMLElement =>
  screen.getByText(`Verse ${n}`).closest('button') as HTMLElement
// The entry is driven by the structural builder, not by input events — every printable
// keystroke goes through onEntryKeyDown/applyKey — so type it a character at a time.
const typeInEntry = (text: string): void => {
  for (const ch of text) fireEvent.keyDown(entry(), { key: ch })
}

describe('SermonMode — direct preview to live', () => {
  it('does not touch the projector while the chapter fetch is unresolved', async () => {
    const { show, resolveChapter } = installHelmStub()
    render(<Harness />)
    // The entry field is rendered by SchedulePanel unconditionally, synchronously on
    // mount, regardless of the chapter fetch — so waiting for it is a cheap way to let
    // mount effects run without depending on anything chapter-fetch-shaped.
    await waitFor(() => expect(screen.getByPlaceholderText('Add verse — John 3:16, or search a word')).toBeTruthy())
    expect(show).not.toHaveBeenCalled()

    resolveChapter()
    await waitFor(() => expect(show).toHaveBeenCalled())
    expect(show.mock.calls[0][0]).toBe('scr:Genesis:1:1')
  })

  it('a rail tap shows the tapped verse and writes no schedule row', async () => {
    const { show, add, resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(show).toHaveBeenCalled())
    show.mockClear()

    fireEvent.click(verseCard(3))
    await waitFor(() => expect(show).toHaveBeenCalled())
    expect(show.mock.calls[0][0]).toBe('scr:Genesis:1:3')
    expect(add).not.toHaveBeenCalled()
  })

  it('Shift+Enter on the reference already live does not blank the projector', async () => {
    const { goLive, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    // Empty entry -> addRef is the cursor, Genesis 1:1, which is what's already live.
    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    // Assert synchronously, after flushing pending microtasks. A negative assertion inside
    // waitFor returns on its first successful pass and so waits for nothing — it would miss
    // a regression on goLiveFromBuilder's async `getChapter().then(...)` branch, which only
    // fires a tick later. The flush gives that branch its chance before we check.
    await act(async () => {})
    expect(goLive).not.toHaveBeenCalled()
  })

  it('a rail tap while live keeps Go live ghosted during the broadcast gap', async () => {
    // The projector follows the scripture cursor while live (main's showLive / sameKind),
    // so moving to another verse leaves the button with nothing to do. Between the show
    // send and the state broadcast returning, liveKey still names the OLD verse — the verb
    // must not light green for that round trip and then blank again (the flash).
    const { resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())

    fireEvent.click(verseCard(3))
    await waitFor(() => expect(screen.getAllByText('Genesis 1:3').length).toBeGreaterThan(0))
    // No pushState: the broadcast is still in flight.
    const scripture = within(trackPanel('scripture'))
    expect((scripture.getByRole('button', { name: /Go live/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('Shift+Enter on the reference already live still moves the cursor to it', async () => {
    const { goLive, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())

    // Cursor to verse 3, so the hero and the projector (Genesis 1:1) disagree.
    fireEvent.click(verseCard(3))
    await waitFor(() => expect(screen.getAllByText('Genesis 1:3').length).toBeGreaterThan(0))

    // Name the reference that is already live. The early return must not skip the jump,
    // or the hero would keep reading Genesis 1:3 while Genesis 1:1 is on the projector.
    typeInEntry('Genesis 1:1')
    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(screen.getAllByText('Genesis 1:1').length).toBeGreaterThan(0))
    expect(screen.queryByText('Genesis 1:3')).toBeNull()
    expect(goLive).not.toHaveBeenCalled()
  })

  // Pins that Shift+Enter genuinely routes to goLiveFromBuilder — without this, the
  // negative test above (goLive not called when the target is already live) can't tell
  // "the guard suppressed it" from "the Shift+Enter path is dead."
  it('Shift+Enter on a different verse than the one live reaches the projector', async () => {
    const { goLive, take, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    render(<Harness />)
    resolveChapter()
    // The rail renders a single card until the chapter resolves (railVerseCount falls back
    // to 1), so a 'Verse 1' gate can pass before the other cards exist — gate on the
    // highest verse this test touches instead. Same for every gate below that a
    // pre-resolution surface (lone rail card, hero label) would satisfy.
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())

    // Move the cursor off the live verse (1) via a rail tap on verse 3, same as test 2 —
    // now addRef (the cursor) is Genesis 1:3, which is not the live key.
    fireEvent.click(verseCard(3))
    await waitFor(() => expect(screen.getByPlaceholderText('Add verse — John 3:16, or search a word')).toBeTruthy())

    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(take).toHaveBeenCalled())
    expect(take.mock.calls[0][0]).toBe('scr:Genesis:1:3')
    expect(goLive).not.toHaveBeenCalled()
  })

  // #20: `output`/`liveKey` here are main's state MIRRORED over a broadcast, so they lag
  // main by a round trip. The show effect fires on every cursor move, so main can already
  // have the cursor's verse live while the renderer still reads the old state — and a guard
  // that compares mirrored state before calling the TOGGLING `goLive` verb blacks the
  // screen on exactly that stale read. Both Go live paths must therefore reach main through
  // `take`, which is idempotent on the key already live, and never through `goLive`.
  // Modelled here with a mirror that says nothing is live at all: whatever main really
  // holds, the toggling verb must not be what the renderer sends.
  it('Shift+Enter reaches main through the non-toggling take, never goLive (#20)', async () => {
    const { goLive, take, resolveChapter } = installHelmStub(NOTHING_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())
    fireEvent.click(verseCard(3))
    await waitFor(() => expect(screen.getAllByText('Genesis 1:3').length).toBeGreaterThan(0))

    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything()))
    expect(goLive).not.toHaveBeenCalled()
  })

  it('the Go live button reaches main through the non-toggling take, never goLive (#20)', async () => {
    const { goLive, take, resolveChapter } = installHelmStub(NOTHING_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())
    const scripture = within(trackPanel('scripture'))
    fireEvent.click(verseCard(3))
    await waitFor(() => expect(scripture.getAllByText('Genesis 1:3').length).toBeGreaterThan(0))

    fireEvent.click(scripture.getByRole('button', { name: /Go live/ }))
    expect(take).toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything())
    expect(goLive).not.toHaveBeenCalled()
  })

  it('Enter files a schedule row and never reaches the projector', async () => {
    const { goLive, show, add, resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    // Settle on `show` itself, not a DOM signal like "Verse 1" text — the mount-time
    // passive effect that calls `show` can still be pending after the chapter text
    // has already painted, and mockClear() below would then clear zero calls while
    // that effect is still in flight, letting it fire later and land right after Enter.
    await waitFor(() => expect(show).toHaveBeenCalled())
    show.mockClear()

    fireEvent.keyDown(entry(), { key: 'Enter' })
    await waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][0]).toEqual({ book: 'Genesis', ch: 1, from: 1, to: 1 })
    expect(goLive).not.toHaveBeenCalled()
    expect(show).not.toHaveBeenCalled()
  })
})

describe('SermonMode — cursor cues so the leader can follow while output is down (#188)', () => {
  // Main's `showLive` no-ops unless output is live and deliberately records no cue in its
  // refusal paths — so with the projector on black/logo, `show` alone leaves `cuedKey`
  // stale and the leader display (which renders the cue when output is down) stuck on
  // whatever was last live. A cursor MOVE must therefore also cue. But only a move:
  // merely activating the surface (or an output flip re-firing the effect) must not
  // record the resting cursor as the cue, or a two-second peek at the Sermon tab steals
  // the leader display from whatever the operator had armed — the exact jump showLive's
  // refusal paths exist to prevent (core.ts).
  it('moving the cursor while output is black cues the verse', async () => {
    const { cue, resolveChapter } = installHelmStub(NOTHING_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())

    fireEvent.click(verseCard(3))
    await waitFor(() => expect(cue).toHaveBeenCalledWith('scr:Genesis:1:3', expect.objectContaining({ kind: 'scripture', ref: 'Genesis 1:3' })))
    expect(cue).toHaveBeenCalledTimes(1)
  })

  it('activating the scripture surface does not cue the resting cursor', async () => {
    const { cue, resolveChapter } = installHelmStub(NOTHING_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())
    // Nothing is expected to fire at mount — flush the passive effects and prove it
    // (CLAUDE.md testing rule), rather than clearing a mock that must stay empty.
    await act(async () => {})
    expect(cue).not.toHaveBeenCalled()
  })

  it('does not cue while the verse is live — showLive already records the cue', async () => {
    const { cue, show, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())

    fireEvent.click(verseCard(3))
    await waitFor(() => expect(show).toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything()))
    expect(cue).not.toHaveBeenCalled()
  })
})

describe('SermonMode — double-click a verse goes live (#58)', () => {
  it('takes the verse on double-click', async () => {
    const { resolveChapter, take } = installHelmStub(NOTHING_LIVE, [])
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 2')).toBeTruthy())
    fireEvent.doubleClick(screen.getByText('Verse 2'))
    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:2', expect.anything()))
  })

  it('never blacks the screen when the verse is already live', async () => {
    const LIVE_1_1: PresentationState = {
      output: 'live', liveKey: 'scr:Genesis:1:1', liveSnap: null, cuedKey: null, cuedSnap: null
    }
    const { resolveChapter, take, goLive, setOutput } = installHelmStub(LIVE_1_1, [])
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    fireEvent.doubleClick(screen.getByText('Verse 1'))
    await waitFor(() => expect(take).toHaveBeenCalled())
    expect(goLive).not.toHaveBeenCalled()
    expect(setOutput).not.toHaveBeenCalledWith('black')
  })

  it('shift-double-click takes the range\'s start verse, not the clicked verse', async () => {
    const { resolveChapter, take } = installHelmStub(NOTHING_LIVE, [])
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 4')).toBeTruthy())

    // Cursor starts at verse 1. Shift-click verse 4 anchors the range at the cursor,
    // building Genesis 1:1-4 (railSelect's idempotent-anchor case, tested on its own in
    // selection.test.ts) — selectedRange now reads { from: 1, to: 4 }.
    fireEvent.click(verseCard(4), { shiftKey: true })
    await waitFor(() => expect(verseCard(4).dataset.selected).toBe('true'))

    // Shift-double-click the range's END verse (4). activateVerse must resolve the take
    // to the range's START (1) via `Math.min(selectedRange.from, v)` — if it took the
    // clicked verse instead, this would assert scr:Genesis:1:4 and the test would not
    // catch that regression.
    fireEvent.doubleClick(verseCard(4), { shiftKey: true })
    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:1', expect.anything()))
  })

  // #22: a second shift-tap pivots around the anchor the first one established (the cursor,
  // verse 1) rather than growing the range from its stored start. Pins that SermonMode
  // threads `railSelect`'s anchor back in — the pure rule is tested in selection.test.ts.
  it('a second shift-click pivots the range around the original anchor', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [])
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 5')).toBeTruthy())

    // Cursor 1 -> shift-tap 3 builds 1-3.
    fireEvent.click(verseCard(3), { shiftKey: true })
    await waitFor(() => expect(entryValue()).toBe('Genesis 1:1-3'))
    // Cursor 1 is the range's start here, so growing and pivoting agree — move the cursor
    // to 3 first with a plain tap, then shift-tap 2 (backward, 2-3) and 5 (forward). A
    // grow would read 2-5; the pivot around 3 reads 3-5.
    fireEvent.click(verseCard(3))
    await waitFor(() => expect(entryValue()).toBe(''))
    fireEvent.click(verseCard(2), { shiftKey: true })
    await waitFor(() => expect(entryValue()).toBe('Genesis 1:2-3'))
    fireEvent.click(verseCard(5), { shiftKey: true })
    await waitFor(() => expect(entryValue()).toBe('Genesis 1:3-5'))
  })

  // A shift-click deliberately leaves the cursor where it is, so activateVerse has to move
  // it onto the verse it takes — the same "jump first, unconditionally" rule
  // goLiveFromBuilder follows. Two ways to get this wrong, one per output state, so both are
  // pinned here.
  //
  // From BLACK: the take flips main's output to 'live', that broadcast re-runs the show
  // effect (`output` is one of its deps), and a stale cursor would then push its OWN verse
  // over the one just taken — the projector flashes verse 2 and settles on verse 4.
  it('shift-double-click from black leaves the projector on the range start, not the cursor', async () => {
    const { resolveChapter, take, show, pushState } = installHelmStub(NOTHING_LIVE, [])
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 4')).toBeTruthy())

    // Cursor to verse 4, then shift-click verse 2 — a BACKWARD range, 2-4.
    fireEvent.click(verseCard(4))
    await waitFor(() => expect(screen.getAllByText('Genesis 1:4').length).toBeGreaterThan(0))
    fireEvent.click(verseCard(2), { shiftKey: true })
    await waitFor(() => expect(verseCard(2).dataset.selected).toBe('true'))

    fireEvent.doubleClick(verseCard(2), { shiftKey: true })
    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:2', expect.anything()))

    // Main answers the take by broadcasting the new live state, exactly as stateStore does.
    show.mockClear()
    pushState({ output: 'live', liveKey: 'scr:Genesis:1:2', liveSnap: null, cuedKey: null, cuedSnap: null })
    await act(async () => {})
    for (const call of show.mock.calls) expect(call[0]).toBe('scr:Genesis:1:2')
  })

  // Already LIVE: the show effect does not re-run (no `output` change), so nothing corrects
  // the divergence — verse 2 sticks on the projector while the hero and the rail cursor both
  // read verse 4, and the next arrow press steps to verse 5.
  it('shift-double-click while live moves the cursor onto the verse it takes', async () => {
    const LIVE_1_1: PresentationState = {
      output: 'live', liveKey: 'scr:Genesis:1:1', liveSnap: null, cuedKey: null, cuedSnap: null
    }
    const { resolveChapter, take } = installHelmStub(LIVE_1_1, [])
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 4')).toBeTruthy())

    fireEvent.click(verseCard(4))
    await waitFor(() => expect(screen.getAllByText('Genesis 1:4').length).toBeGreaterThan(0))
    fireEvent.click(verseCard(2), { shiftKey: true })
    await waitFor(() => expect(verseCard(2).dataset.selected).toBe('true'))

    fireEvent.doubleClick(verseCard(2), { shiftKey: true })
    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:2', expect.anything()))
    // The hero (and with it the cursor the arrows step) now names what is on the projector.
    await waitFor(() => expect(screen.getAllByText('Genesis 1:2').length).toBeGreaterThan(0))
    expect(screen.queryByText('Genesis 1:4')).toBeNull()
  })

  // The double-click's second click runs railSelect again. Anchored on `builder.startVerse`
  // that collapsed a BACKWARD range onto the clicked verse, so the pending "+ Add Genesis
  // 1:2-4" the operator was building silently became "+ Add Genesis 1:2".
  it('shift-double-click keeps a backward range intact', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [])
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 4')).toBeTruthy())

    fireEvent.click(verseCard(4))
    await waitFor(() => expect(screen.getAllByText('Genesis 1:4').length).toBeGreaterThan(0))
    fireEvent.click(verseCard(2), { shiftKey: true })
    await waitFor(() => expect(screen.getByText('+ Add Genesis 1:2–4')).toBeTruthy())

    fireEvent.click(verseCard(2), { shiftKey: true })
    fireEvent.doubleClick(verseCard(2), { shiftKey: true })
    await waitFor(() => expect(screen.getByText('+ Add Genesis 1:2–4')).toBeTruthy())
    expect(verseCard(3).dataset.selected).toBe('true')
  })

  it('double-clicking a schedule reading takes its first verse live', async () => {
    const SCHEDULE: ScriptureReading[] = [
      { id: 'r1', book: 'Genesis', ch: 1, from: 1, to: 1 },
      { id: 'r2', book: 'Genesis', ch: 1, from: 3, to: 3 }
    ]
    const { resolveChapter, take } = installHelmStub(NOTHING_LIVE, SCHEDULE)
    render(<Harness />)
    resolveChapter()
    // Gate on the row being clicked: 'Genesis 1:1' also matches the hero label, which
    // renders before the schedule list resolves.
    await waitFor(() => expect(screen.getAllByText('Genesis 1:3').length).toBeGreaterThan(0))
    fireEvent.doubleClick(screen.getAllByText('Genesis 1:3')[0])
    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything()))
  })

  // `takeLive` starts projecting and never stops, so nothing in the app undoes a take that
  // lands late — an operator who backs out while the chapter is still in flight would watch
  // the projector re-light on the reading they just took down. These two drive the guard.
  const EXODUS_2_DATA: ChapterData = {
    book: 'Exodus',
    chapter: 2,
    verseCount: 3,
    verses: { 1: { kjv: 'Verse 1' }, 2: { kjv: 'Verse 2' }, 3: { kjv: 'Verse 3' } }
  }
  const RACE_SCHEDULE: ScriptureReading[] = [
    { id: 'r1', book: 'Genesis', ch: 1, from: 1, to: 1 },
    { id: 'r2', book: 'Exodus', ch: 2, from: 3, to: 3 }
  ]

  it('Escape before the chapter resolves cancels the take instead of re-lighting the screen', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { resolveChapter, resolveSecondChapter, take, setOutput, pushState } = installHelmStub(
      GEN_1_1_LIVE,
      RACE_SCHEDULE,
      {},
      { book: 'Exodus', ch: 2, data: EXODUS_2_DATA }
    )
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Exodus 2:3')).toBeTruthy())

    fireEvent.doubleClick(screen.getByText('Exodus 2:3'))
    await act(async () => {})
    expect(take).not.toHaveBeenCalled()

    // The operator backs out. The double-click left reading 2 selected, so press 1 drops the
    // selection (the clear-selection rung) and press 2 blacks the screen, which main then
    // broadcasts back.
    act(() => {
      keyHandlerRef.current?.onEscape()
    })
    expect(setOutput).not.toHaveBeenCalled()
    act(() => {
      keyHandlerRef.current?.onEscape()
    })
    expect(setOutput).toHaveBeenCalledWith('black')
    pushState(NOTHING_LIVE)

    resolveSecondChapter()
    await act(async () => {})
    expect(take).not.toHaveBeenCalled()
  })

  it('the slower of two racing double-clicks never overrides the one taken second', async () => {
    const { resolveChapter, resolveSecondChapter, take } = installHelmStub(
      NOTHING_LIVE,
      RACE_SCHEDULE,
      {},
      { book: 'Exodus', ch: 2, data: EXODUS_2_DATA }
    )
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Exodus 2:3')).toBeTruthy())

    // Uncached reading first — its fetch stays in flight...
    fireEvent.doubleClick(screen.getByText('Exodus 2:3'))
    // ...then the cached one, which takes on the spot. That is the operator's last word.
    fireEvent.doubleClick(screen.getAllByText('Genesis 1:1')[0])
    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:1', expect.anything()))

    resolveSecondChapter()
    await act(async () => {})
    expect(take).toHaveBeenCalledTimes(1)
  })

  // The reading above shares SermonMode's default cue (Genesis 1), so `chapter` is already
  // cached by the time it's double-clicked and only activateReading's synchronous branch
  // runs. This one names a different book/chapter, forcing the `window.helm.bibles
  // .getChapter(...).then(...)` fetch branch: `take` must stay uncalled while that fetch is
  // in flight, then fire once it resolves.
  it('double-clicking a reading outside the cached chapter fetches it before taking the verse', async () => {
    const EXODUS_2: ChapterData = {
      book: 'Exodus',
      chapter: 2,
      verseCount: 3,
      verses: {
        1: { kjv: 'Verse 1' },
        2: { kjv: 'Verse 2' },
        3: { kjv: 'Verse 3' }
      }
    }
    const SCHEDULE: ScriptureReading[] = [
      { id: 'r1', book: 'Genesis', ch: 1, from: 1, to: 1 },
      { id: 'r2', book: 'Exodus', ch: 2, from: 3, to: 3 }
    ]
    const { resolveChapter, resolveSecondChapter, getChapter, take } = installHelmStub(NOTHING_LIVE, SCHEDULE, {}, {
      book: 'Exodus',
      ch: 2,
      data: EXODUS_2
    })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Exodus 2:3')).toBeTruthy())

    fireEvent.doubleClick(screen.getByText('Exodus 2:3'))
    expect(getChapter).toHaveBeenCalledWith('Exodus', 2)
    // The fetch is still pending — the synchronous branch must not have fired instead.
    await act(async () => {})
    expect(take).not.toHaveBeenCalled()

    resolveSecondChapter()
    // Assert the slide's text, not just the key — a bug that took the stale cached
    // Genesis chapter while still calling `take` with the right Exodus key would pass
    // an `expect.anything()` check here but show "And God said, Let there be light"
    // (Genesis 1:3's text) instead of Exodus 2:3's.
    await waitFor(() =>
      expect(take).toHaveBeenCalledWith(
        'scr:Exodus:2:3',
        expect.objectContaining({ columns: [{ version: 'KJV', text: 'Verse 3' }] })
      )
    )
  })
})

describe('SermonMode — the book-name ghost is wired to the entry', () => {
  // refGhost and the overlay are each well tested in isolation, but nothing before this
  // asserted SermonMode actually threads `ghost={ghost}` through to SchedulePanel — deleting
  // that prop would drop the whole feature with a green suite otherwise (Finding 5).
  it('typing a book prefix shows the completion as dim ghost text', async () => {
    const { resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByPlaceholderText('Add verse — John 3:16, or search a word')).toBeTruthy())

    fireEvent.focus(entry())
    typeInEntry('ma')
    await waitFor(() =>
      expect((document.querySelector('[data-ghost-text]') as HTMLElement | null)?.textContent).toBe(
        'tthew'
      )
    )
  })
})

describe('SermonMode — a half-typed reference is not a commit', () => {
  it('Shift+Enter on an unresolved book neither goes live nor clears the typing', async () => {
    const { goLive, resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    // "Rom" has not resolved to a book yet — no space typed, so builder.book is still null.
    typeInEntry('Rom')
    expect(entryValue()).toBe('Rom')

    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    // Nothing on screen, and the half-typed reference survives so it can be finished.
    expect(goLive).not.toHaveBeenCalled()
    expect(entryValue()).toBe('Rom')
  })

  it('Enter on an unresolved book files nothing and keeps the typing', async () => {
    const { add, resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    typeInEntry('Rom')
    fireEvent.keyDown(entry(), { key: 'Enter' })
    expect(add).not.toHaveBeenCalled()
    expect(entryValue()).toBe('Rom')
  })

  // A resolved book with no chapter yet ("Romans") substitutes the cursor exactly the way
  // "Rom" does — the entry reads Romans, the commit would file Genesis. Same refusal.
  it('Enter on a book with no chapter yet files nothing and keeps the typing', async () => {
    const { add, resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    typeInEntry('Romans ')
    await waitFor(() => expect(entryValue()).toBe('Romans'))

    fireEvent.keyDown(entry(), { key: 'Enter' })
    expect(add).not.toHaveBeenCalled()
    expect(entryValue()).toBe('Romans')
  })

  // The refusal is on the blind Enter keystroke, NOT on the labelled button. `+ Add` is
  // always rendered — a GUI-only operator must never lose it — and it says which verse it
  // files, so clicking it while a partial reference is typed is honest, not a surprise.
  it('keeps + Add clickable with a partial reference typed, filing the cursor it names', async () => {
    const { add, resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    typeInEntry('Rom')
    expect(entryValue()).toBe('Rom')

    // Label still names the cursor's verse, and the click files exactly that.
    const addButton = screen.getByText('+ Add Genesis 1:1')
    fireEvent.click(addButton)
    await waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][0]).toEqual({ book: 'Genesis', ch: 1, from: 1, to: 1 })
  })

  it('a resolved reference still commits (the guard is about half-typed, not typed)', async () => {
    const { add, resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    // Space resolves the book; digits typed before its extent lands are kept and re-clamped
    // later (#17), but let the fetch settle here so the test is about the commit, not that.
    typeInEntry('Romans ')
    await waitFor(() => expect(entryValue()).toBe('Romans'))
    typeInEntry('8:2')
    await waitFor(() => expect(entryValue()).toBe('Romans 8:2'))

    fireEvent.keyDown(entry(), { key: 'Enter' })
    await waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][0]).toEqual({ book: 'Romans', ch: 8, from: 2, to: 2 })
    expect(entryValue()).toBe('')
  })
})

describe('SermonMode — the Go live button does what its label says', () => {
  it('takes the screen down from its own slot, never through goLive', async () => {
    const { goLive, setOutput, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    render(<Harness />)
    resolveChapter()
    const scripture = within(trackPanel('scripture'))
    await waitFor(() => expect(scripture.getByRole('button', { name: /Take down/ })).toBeTruthy())

    fireEvent.click(scripture.getByRole('button', { name: /Take down/ }))
    expect(setOutput).toHaveBeenCalledWith('black')
    expect(goLive).not.toHaveBeenCalled()
  })

  // #85: the primary slot only ever means "put this on screen". Enter is its keyboard twin,
  // so once the cursor's verse IS the screen, Enter has nothing to do — it must not fall
  // through to the old toggle and black the screen. Escape is still the way down.
  it('makes Enter a no-op — not a take-down — once the cursor is already live', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { goLive, setOutput, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    const scripture = within(trackPanel('scripture'))
    await waitFor(() =>
      expect((scripture.getByRole('button', { name: /Go live/ }) as HTMLButtonElement).disabled).toBe(true)
    )

    keyHandlerRef.current?.onGoLive()
    expect(setOutput).not.toHaveBeenCalled()
    expect(goLive).not.toHaveBeenCalled()
  })

  // While scripture itself is live the show effect carries every cursor move to the
  // screen, so the verb only ever has work when ANOTHER flow owns it — main's `showLive`
  // refuses a cross-kind follow, and taking over is exactly what the green button is for.
  // (A cursor merely ahead of the liveKey broadcast is the ghosted-gap test above.)
  it('sends the cursor when another flow is what is live', async () => {
    const SONG_LIVE: PresentationState = {
      output: 'live', liveKey: 'song:s1:0', liveSnap: null, cuedKey: null, cuedSnap: null
    }
    const { goLive, take, setOutput, resolveChapter } = installHelmStub(SONG_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())

    // Scoped to the scripture panel — the hidden message/slides heroes render their own
    // Go live.
    const scripture = within(trackPanel('scripture'))
    fireEvent.click(verseCard(3))
    await waitFor(() => expect(scripture.getAllByText('Genesis 1:3').length).toBeGreaterThan(0))

    fireEvent.click(scripture.getByRole('button', { name: /Go live/ }))
    expect(take).toHaveBeenCalled()
    expect(take.mock.calls[0][0]).toBe('scr:Genesis:1:3')
    expect(goLive).not.toHaveBeenCalled()
    expect(setOutput).not.toHaveBeenCalled()
  })
})

// The entry names a reference, `+ Add` names it, and the Go live button used to reach past
// it to the hero's verse. The button now puts up what the entry holds, and says so.
describe('SermonMode — Go live takes the reference in the entry', () => {
  const goLiveBtn = (): HTMLButtonElement =>
    within(trackPanel('scripture')).getByRole('button', { name: /Go live/ }) as HTMLButtonElement

  it('takes the typed reference, not the cursor, and files no row', async () => {
    const { take, goLive, add, resolveChapter } = installHelmStub(NOTHING_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 4')).toBeTruthy())

    typeInEntry('Genesis 1:4')
    expect(goLiveBtn().title).toBe('Go live with Genesis 1:4')
    fireEvent.click(goLiveBtn())
    await waitFor(() => expect(take).toHaveBeenCalled())
    expect(take.mock.calls[0][0]).toBe('scr:Genesis:1:4')
    expect(goLive).not.toHaveBeenCalled()
    expect(add).not.toHaveBeenCalled()
    // Same path as Shift+Enter: the entry clears and the hero lands on what went up.
    expect(entryValue()).toBe('')
    await waitFor(() => expect(within(trackPanel('scripture')).getAllByText('Genesis 1:4').length).toBeGreaterThan(0))
  })

  it('arms while scripture is live, so a typed reference can replace the live verse', async () => {
    const { take, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(goLiveBtn().disabled).toBe(true))

    typeInEntry('Genesis 1:3')
    expect(goLiveBtn().disabled).toBe(false)
    fireEvent.click(goLiveBtn())
    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything()))
  })

  it('Enter away from the entry (the button twin) takes the typed reference too', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { take, resolveChapter } = installHelmStub(NOTHING_LIVE)
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 5')).toBeTruthy())

    typeInEntry('Genesis 1:5')
    act(() => keyHandlerRef.current?.onGoLive())
    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:5', expect.anything()))
  })

  it('a half-typed entry names nothing, so the button still takes the cursor', async () => {
    const { take, resolveChapter } = installHelmStub(NOTHING_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())
    fireEvent.click(verseCard(3))
    await waitFor(() => expect(within(trackPanel('scripture')).getAllByText('Genesis 1:3').length).toBeGreaterThan(0))

    typeInEntry('Gen')
    expect(goLiveBtn().title).not.toMatch(/Go live with/)
    fireEvent.click(goLiveBtn())
    expect(take).toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything())
    // The typing is left alone to be finished.
    expect(entryValue()).toBe('Gen')
  })
})

describe('SermonMode — cursor moves made under the logo', () => {
  // Genesis 1:1 is live, then the operator presses Logo. Main keeps the liveSnap so Logo
  // off can restore it; `showLive` no-ops while output isn't live.
  const LOGO_OVER_GEN_1_1: PresentationState = { ...GEN_1_1_LIVE, output: 'logo' }

  it('re-sends the navigated verse when the logo comes back down', async () => {
    const { show, goLive, setOutput, resolveChapter, pushState } = installHelmStub(LOGO_OVER_GEN_1_1)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 3')).toBeTruthy())

    // Navigate the rail while the logo is up. Nothing may reach the screen from here —
    // the renderer's `show` is a no-op in main while output isn't live, and neither the
    // screen-reaching verbs fire.
    fireEvent.click(verseCard(3))
    // Settle on the show call itself (the renderer still calls it; main no-ops it), not
    // on the hero text — otherwise the pending effect lands after mockClear and the
    // last-call assertion below passes for the wrong reason.
    await settleAndClear(show, 'scr:Genesis:1:3', expect.anything())
    expect(goLive).not.toHaveBeenCalled()
    expect(setOutput).not.toHaveBeenCalled()

    // Logo off. Main restores the OLD liveSnap (Genesis 1:1), so unless the show effect
    // re-fires, the projector reads Genesis 1:1 while the hero reads Genesis 1:3.
    pushState({ ...LOGO_OVER_GEN_1_1, output: 'live' })
    await waitFor(() => expect(show).toHaveBeenCalled())
    expect(show.mock.calls[show.mock.calls.length - 1][0]).toBe('scr:Genesis:1:3')
  })
})

describe('SermonMode — inactive/off-track does not reach the projector', () => {
  // Fresh session: nothing has ever been taken live, so liveKey is null. Main's showLive
  // allows an update in that state (a fresh rail must be able to fill an empty screen) —
  // which is exactly the hole this gate closes for a mode that isn't the one in use.
  const LOGO_NOTHING_LIVE: PresentationState = { output: 'logo', liveKey: null, liveSnap: null, cuedKey: null, cuedSnap: null }

  it('an output flip to live does not push the cursor while SermonMode is inactive', async () => {
    const { show, resolveChapter, pushState } = installHelmStub(LOGO_NOTHING_LIVE)
    render(<Harness active={false} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    expect(show).not.toHaveBeenCalled()

    // Songs mode flips output logo -> live while SermonMode merely sits mounted in the
    // background. Without the active/track gate, this reaches the projector because
    // liveKey is still null.
    pushState({ ...LOGO_NOTHING_LIVE, output: 'live' })
    await act(async () => {})
    expect(show).not.toHaveBeenCalled()
  })

  it('the same output flip pushes the cursor when SermonMode is active on the scripture track', async () => {
    const { show, resolveChapter, pushState } = installHelmStub(LOGO_NOTHING_LIVE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(show).toHaveBeenCalled())
    show.mockClear()

    pushState({ ...LOGO_NOTHING_LIVE, output: 'live' })
    await waitFor(() => expect(show).toHaveBeenCalled())
    expect(show.mock.calls[0][0]).toBe('scr:Genesis:1:1')
  })
})

describe('SermonMode — scripture track rails are resizable', () => {
  it('scripture track rails resize from the dividers and persist the sermon-wide keys', async () => {
    const { resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    // Scoped to the scripture panel — the kept-alive message/slides tracks render their
    // own dividers too.
    const dividers = within(trackPanel('scripture')).getAllByTitle('Drag to resize')
    expect(dividers).toHaveLength(2)
    fireEvent.mouseDown(dividers[0], { clientX: 100 })
    fireEvent.mouseMove(window, { clientX: 160 })
    fireEvent.mouseUp(window)
    expect(localStorage.getItem('helmSermonLeftW')).toBe('330') // 270 + 60
    fireEvent.mouseDown(dividers[1], { clientX: 500 })
    fireEvent.mouseMove(window, { clientX: 440 })
    fireEvent.mouseUp(window)
    expect(localStorage.getItem('helmSermonRightW')).toBe('390') // 330 + 60 (right-anchored)
  })

  // MessageMode's own drag mechanics are covered by usePanelWidth/PanelDivider's unit
  // tests plus the scripture-track case just above — this only pins that SermonMode
  // threads the SAME leftPanel/rightPanel controls into MessageMode (Task 4), not a
  // fresh pair, by asserting both dividers render once the Message tab is active.
  it('message track also renders both resize dividers', async () => {
    const { resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    clickTab('Message')
    await waitFor(() => expect(panelHidden('message')).toBe(false))
    expect(within(trackPanel('message')).getAllByTitle('Drag to resize')).toHaveLength(2)
  })
})

describe('SermonMode — the entry keeps up with the operator (#17, #18, #19)', () => {
  it('digits typed before the book extent lands are kept, then clamped when it does (#17)', async () => {
    let releaseExtent: () => void = () => {}
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], {
      bookExtent: (book) =>
        book === 'Romans'
          ? new Promise<BookExtent>((res) => {
              releaseExtent = () => res({ chapters: 16, verseCounts: Array(16).fill(20) })
            })
          : { chapters: 50, verseCounts: Array(50).fill(31) }
    })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    // Typed at speed: the book resolves on the space and the digits follow in the same
    // breath, before Romans' extent IPC has returned. Every digit must land.
    typeInEntry('Romans 8:28')
    expect(entryValue()).toBe('Romans 8:28')

    // Now the extent arrives: Romans 8 has 20 verses in this stub, so :28 clamps to :20.
    releaseExtent()
    await waitFor(() => expect(entryValue()).toBe('Romans 8:20'))
  })

  it('an emptying edit (select-all + delete, cut) clears the entry (#18)', async () => {
    const { resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    typeInEntry('Romans 8')
    await waitFor(() => expect(entryValue()).toBe('Romans 8'))
    fireEvent.change(entry(), { target: { value: '' } })
    expect(entryValue()).toBe('')
  })

  it('a pasted out-of-range chapter clamps to the book, and never puts INSTALL_HINT on screen (#19b)', async () => {
    const { goLive, take, resolveChapter } = installHelmStub()
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    fireEvent.change(entry(), { target: { value: 'Genesis 99:1' } })
    await waitFor(() => expect(entryValue()).toBe('Genesis 50:1'))
    const sent = [...goLive.mock.calls, ...take.mock.calls]
    expect(sent.every((c) => JSON.stringify(c[1]).indexOf(INSTALL_HINT) === -1)).toBe(true)
  })

  it('leaves the paste chord to the browser instead of typing a "v"', async () => {
    // Cmd/Ctrl+V used to reach the builder as the printable "v" and be swallowed, so the
    // paste never happened and the entry showed one stray letter.
    installHelmStub()
    render(<Harness />)
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    for (const chord of [{ metaKey: true }, { ctrlKey: true }]) {
      const notPrevented = fireEvent.keyDown(entry(), { key: 'v', ...chord })
      expect(notPrevented).toBe(true)
      expect(entryValue()).toBe('')
    }
  })

  it('an absent chapter in an installed bible shows nothing rather than the install hint (#19)', async () => {
    const { show, goLive, take, getChapter, resolveChapter, resolveSecondChapter } = installHelmStub(NOTHING_LIVE, [], {}, {
      book: 'Genesis',
      ch: 2,
      data: { book: 'Genesis', chapter: 2, verseCount: 0, verses: {} }
    })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    fireEvent.change(entry(), { target: { value: 'Genesis 2:1' } })
    await waitFor(() => expect(entryValue()).toBe('Genesis 2:1'))
    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    resolveSecondChapter()
    await waitFor(() => expect(getChapter).toHaveBeenCalledWith('Genesis', 2))
    await act(async () => {})
    const slides = [...show.mock.calls, ...goLive.mock.calls, ...take.mock.calls].map((c) => JSON.stringify(c[1]))
    expect(slides.some((sl) => sl.indexOf(INSTALL_HINT) !== -1)).toBe(false)
  })

  it('with no bible installed the install hint still goes live (the hint\'s one honest case)', async () => {
    const { take, resolveChapter, resolveSecondChapter } = installHelmStub(NOTHING_LIVE, [], { installed: false }, {
      book: 'Genesis',
      ch: 2,
      data: { book: 'Genesis', chapter: 2, verseCount: 0, verses: {} }
    })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())

    fireEvent.change(entry(), { target: { value: 'Genesis 2:1' } })
    await waitFor(() => expect(entryValue()).toBe('Genesis 2:1'))
    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    resolveSecondChapter()
    await waitFor(() => expect(take).toHaveBeenCalled())
    expect(JSON.stringify(take.mock.calls[0][1])).toContain(INSTALL_HINT)
  })

  it('with no bible installed an arrow press does not collapse the cursor to verse 1 (#19a)', async () => {
    const { show, resolveChapter } = installHelmStub(NOTHING_LIVE, [{ id: 'r1', book: 'Genesis', ch: 1, from: 5, to: 5 }], {
      installed: false
    })
    render(<Harness />)
    const row = await screen.findByText('Genesis 1:5')
    fireEvent.click(row.closest('button') as HTMLElement)
    resolveChapter()
    await waitFor(() => expect(show).toHaveBeenCalled())
    show.mockClear()
    fireEvent.click(screen.getByTitle('Next verse'))
    fireEvent.click(screen.getByTitle('Next verse'))
    expect(show.mock.calls.every((c) => c[0] !== 'scr:Genesis:1:1')).toBe(true)
  })

  it('at the end of a chapter the on-deck strip points at the reference entry, which is on the left', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [{ id: 'r1', book: 'Genesis', ch: 1, from: 5, to: 5 }])
    render(<Harness />)
    const row = await screen.findByText('Genesis 1:5')
    fireEvent.click(row.closest('button') as HTMLElement)
    resolveChapter()
    expect(await screen.findByText('End of Genesis 1')).toBeTruthy()
    expect(screen.getByText('Type the next reference, or pick a reading on the left')).toBeTruthy()
  })
})

describe('SermonMode — arrows during the stale-chapter tick', () => {
  it('queues Next verse and applies it when the chapter lands (#21), never collapsing to verse 1', async () => {
    // Chapter deliberately left unresolved while the operator presses: liveChapter is null,
    // so there is no verse count to clamp against. The press must not be dropped (the old
    // behaviour — silently inert) nor clamp against a fake count of 1.
    const { show, resolveChapter } = installHelmStub(NOTHING_LIVE, [
      { id: 'r1', book: 'Genesis', ch: 1, from: 3, to: 3 }
    ])
    render(<Harness />)

    const row = await screen.findByText('Genesis 1:3')
    fireEvent.click(row.closest('button') as HTMLElement)
    fireEvent.click(screen.getByTitle('Next verse'))
    fireEvent.click(screen.getByTitle('Next verse'))
    expect(show).not.toHaveBeenCalled()

    resolveChapter()
    await waitFor(() => expect(show).toHaveBeenCalled())
    // Two presses queued → two verses on, applied in the same batch as the chapter data.
    expect(show.mock.calls[0][0]).toBe('scr:Genesis:1:5')
    expect(show.mock.calls.every((c) => c[0] !== 'scr:Genesis:1:1')).toBe(true)
  })
})

describe('SermonMode — the scripture-lookup hotkey (App bumps lookupNonce)', () => {
  // App wires Mod+K to bump lookupNonce; SermonMode's two-effect split (part 1 defers
  // setTrack('scripture') into a timeout, part 2 focuses the entry once `track` actually
  // reads 'scripture') is exactly the code path the lint fix restructured — this pins the
  // requirement it exists to serve, not just that it typechecks.
  it('flips off the message track back to scripture and focuses the entry', async () => {
    const { resolveChapter } = installHelmStub()
    const { rerender } = render(<Harness lookupNonce={0} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    // Move off the scripture track first — the panel (kept alive, #60) hides while the
    // Message track is active.
    clickTab('Message')
    await waitFor(() => expect(panelHidden('scripture')).toBe(true))

    // Simulate App's Mod+K: bump lookupNonce. Part 1's setTrack is deferred a real tick,
    // so wait (rather than assert synchronously) for the scripture panel to come back,
    // then check focus landed on the entry.
    rerender(<Harness lookupNonce={1} />)
    await waitFor(() => expect(panelHidden('scripture')).toBe(false))
    await waitFor(() => expect(document.activeElement).toBe(entry()))
  })

  it('re-focuses the entry when already on the scripture track', async () => {
    const { resolveChapter } = installHelmStub()
    const { rerender } = render(<Harness lookupNonce={0} />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    expect(document.activeElement).not.toBe(entry())

    rerender(<Harness lookupNonce={1} />)
    await waitFor(() => expect(document.activeElement).toBe(entry()))
  })
})

describe('SermonMode — onAction wiring (scripture track hotkeys)', () => {
  it('item.jump digit 2 jumps to the 2nd scheduled reading', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [
      { id: 'r1', book: 'Genesis', ch: 1, from: 1, to: 1 },
      { id: 'r2', book: 'Genesis', ch: 1, from: 3, to: 3 }
    ])
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    // Both scheduled readings sit in the rail permanently, so a bare getByText on either
    // reference proves nothing about where the cue is — it matches the rail row whether or
    // not the jump fired. The hero label is the second occurrence: one match = rail only,
    // two = rail + hero. Waiting for 1:1 to reach two is also the real "chapter resolved
    // and reading 1 is cued" precondition this jump needs.
    await waitFor(() => expect(screen.getAllByText('Genesis 1:1')).toHaveLength(3))

    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 2 }))
    await waitFor(() => expect(screen.getAllByText('Genesis 1:3')).toHaveLength(3))
    expect(screen.getAllByText('Genesis 1:1')).toHaveLength(1) // hero left reading 1
  })

  it('focus.search focuses the entry input', async () => {
    const { resolveChapter } = installHelmStub()
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    expect(document.activeElement).not.toBe(entry())

    act(() => keyHandlerRef.current?.onAction?.({ id: 'focus.search' }))
    expect(document.activeElement).toBe(entry())
  })

  it('field.clear resets the builder', async () => {
    const { resolveChapter } = installHelmStub()
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())

    typeInEntry('Rom')
    expect(entryValue()).toBe('Rom')
    act(() => keyHandlerRef.current?.onAction?.({ id: 'field.clear' }))
    expect(entryValue()).toBe('')
  })

  it('is inert while another track is active', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [
      { id: 'r1', book: 'Genesis', ch: 1, from: 3, to: 3 }
    ])
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Genesis 1:1')).toBeTruthy())

    // Move off the scripture track — TrackTabs is rendered by every track, so
    // 'Scripture'/'Message' stay clickable throughout.
    clickTab('Message')
    await waitFor(() => expect(panelHidden('scripture')).toBe(true))

    // Fire the reading hotkey while on the Message track — the `track !== 'scripture'`
    // guard must swallow it rather than moving the (currently invisible) cursor.
    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 1 }))

    // The hero label is the cursor's own text ("Genesis 1:1"); the schedule row for
    // reading 1 ("Genesis 1:3") stays on screen regardless, so asserting the hero still
    // reads the untouched cursor is the unambiguous check that the action was swallowed.
    clickTab('Scripture')
    await waitFor(() => expect(screen.getAllByText('Genesis 1:1').length).toBeGreaterThan(0))
  })
})

describe('SermonMode — Escape backs out progressively (#54)', () => {
  it('takes the screen to black when scripture is live', async () => {
    const { setOutput, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    // 'Verse 1' would only prove the chapter fetch resolved.
    await awaitCuedLive('scripture')

    act(() => void keyHandlerRef.current?.onEscape())
    expect(setOutput).toHaveBeenCalledWith('black')
  })

  it('blurs a focused text field first and only blacks on the next press', async () => {
    const { setOutput, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await awaitCuedLive('scripture')

    entry().focus()
    act(() => void keyHandlerRef.current?.onEscape())
    expect(document.activeElement).not.toBe(entry())
    expect(setOutput).not.toHaveBeenCalled()

    act(() => void keyHandlerRef.current?.onEscape())
    expect(setOutput).toHaveBeenCalledWith('black')
  })

  it('clearing typed text, leaving the field, and blacking are three separate presses', async () => {
    const { setOutput, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await awaitCuedLive('scripture')

    // Mirror App's wiring: the document-level dispatcher forwards a bubbled Escape to the
    // mode handler — unless the entry's own handler consumed the press.
    const onDoc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') void keyHandlerRef.current?.onEscape()
    }
    document.addEventListener('keydown', onDoc)
    try {
      entry().focus()
      typeInEntry('Rom')
      expect(entryValue()).toBe('Rom')

      // Press 1: clears the typing, keeps focus so it can be retyped, screen untouched.
      fireEvent.keyDown(entry(), { key: 'Escape' })
      expect(entryValue()).toBe('')
      expect(document.activeElement).toBe(entry())
      expect(setOutput).not.toHaveBeenCalled()

      // Press 2: leaves the field, screen still untouched.
      fireEvent.keyDown(entry(), { key: 'Escape' })
      expect(document.activeElement).not.toBe(entry())
      expect(setOutput).not.toHaveBeenCalled()

      // Press 3: now, and only now, the screen goes to black.
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(setOutput).toHaveBeenCalledWith('black')
    } finally {
      document.removeEventListener('keydown', onDoc)
    }
  })

  it('works from the slides track too', async () => {
    const DECK_1_LIVE: PresentationState = {
      output: 'live',
      liveKey: 'pres:d1:0',
      liveSnap: { kind: 'image', src: 'helm-media://d1/1.png' },
      cuedKey: null,
      cuedSnap: null
    }
    const { setOutput, resolveChapter } = installHelmStub(DECK_1_LIVE, [], { media: [DECK] })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    clickTab('Slides')
    // The cued slide is the live one — proves both the media load and the live
    // presentation state have landed.
    await awaitCuedLive('slides')
    act(() => void keyHandlerRef.current?.onEscape())
    expect(setOutput).toHaveBeenCalledWith('black')
  })

  // Regression for a CI flake: SermonMode's isModalOpen delegates straight through to
  // SlidesTrack's own handle, so BOTH have to be attached with layout timing. Registered
  // as passive effects the chain runs a commit behind, and a MutationObserver callback —
  // the microtask right after a commit, exactly where RTL's waitFor resolves and where a
  // real keypress can land — still gets the previous render's closure, so Escape would
  // black the screen instead of closing the modal that just appeared.
  it('answers isModalOpen for the commit on screen, not the previous one', async () => {
    const DECK_1_LIVE: PresentationState = {
      output: 'live',
      liveKey: 'pres:d1:0',
      liveSnap: { kind: 'image', src: 'helm-media://d1/1.png' },
      cuedKey: null,
      cuedSnap: null
    }
    const { resolveChapter } = installHelmStub(DECK_1_LIVE, [], { media: [DECK] })
    ;(window.helm.media.importDeck as ReturnType<typeof vi.fn>).mockResolvedValue({
      items: [],
      error: 'no-libreoffice'
    })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Slides')
    await awaitCuedLive('slides')

    const disagreements: string[] = []
    const observer = new MutationObserver(() => {
      const onScreen = screen.queryByText('PowerPoint import unavailable') !== null
      const handlerSays = keyHandlerRef.current?.isModalOpen() ?? false
      if (onScreen !== handlerSays) disagreements.push(`dom=${onScreen} handler=${handlerSays}`)
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    fireEvent.click(within(trackPanel('slides')).getByText('+ Import'))
    // importDeck resolves outside act(), so the modal commits with no surrounding act()
    // to force an effect flush — the same shape as the real IPC round-trip.
    fireEvent.click(screen.getByText('Slides / PDF'))
    await waitFor(() => expect(screen.getByText('PowerPoint import unavailable')).toBeTruthy())
    observer.disconnect()
    expect(disagreements).toEqual([])
  })

  // SlidesTrack owns two overlay surfaces (the import popover and the deck-fallback
  // modal). Escape must close those before it can ever touch the screen — the same
  // modals-first ordering SongsMode's ladder gives QuickAdd/the import wizard.
  it('closes the deck-fallback modal instead of blacking the screen', async () => {
    const DECK_1_LIVE: PresentationState = {
      output: 'live',
      liveKey: 'pres:d1:0',
      liveSnap: { kind: 'image', src: 'helm-media://d1/1.png' },
      cuedKey: null,
      cuedSnap: null
    }
    const { setOutput, resolveChapter } = installHelmStub(DECK_1_LIVE, [], { media: [DECK] })
    ;(window.helm.media.importDeck as ReturnType<typeof vi.fn>).mockResolvedValue({
      items: [],
      error: 'no-libreoffice'
    })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    clickTab('Slides')
    await awaitCuedLive('slides')
    fireEvent.click(within(trackPanel('slides')).getByText('+ Import'))
    fireEvent.click(screen.getByText('Slides / PDF'))
    await waitFor(() => expect(screen.getByText('PowerPoint import unavailable')).toBeTruthy())
    // The deck-fallback modal is a blocking modal: Enter/Delete must not fire behind it.
    expect(keyHandlerRef.current?.isModalOpen()).toBe(true)

    // Press 1: closes the modal, screen untouched.
    act(() => void keyHandlerRef.current?.onEscape())
    expect(screen.queryByText('PowerPoint import unavailable')).toBeNull()
    expect(setOutput).not.toHaveBeenCalled()

    // Press 2: nothing left to close — now the screen comes down.
    act(() => void keyHandlerRef.current?.onEscape())
    expect(setOutput).toHaveBeenCalledWith('black')
  })

  it('closes the import popover instead of blacking the screen', async () => {
    const DECK_1_LIVE: PresentationState = {
      output: 'live',
      liveKey: 'pres:d1:0',
      liveSnap: { kind: 'image', src: 'helm-media://d1/1.png' },
      cuedKey: null,
      cuedSnap: null
    }
    const { setOutput, resolveChapter } = installHelmStub(DECK_1_LIVE, [], { media: [DECK] })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    clickTab('Slides')
    await awaitCuedLive('slides')
    fireEvent.click(within(trackPanel('slides')).getByText('+ Import'))
    expect(screen.getByText('Slides / PDF')).toBeTruthy()

    act(() => void keyHandlerRef.current?.onEscape())
    expect(screen.queryByText('Slides / PDF')).toBeNull()
    expect(setOutput).not.toHaveBeenCalled()
  })

  it('does nothing destructive with nothing live', async () => {
    const { setOutput, resolveChapter } = installHelmStub(NOTHING_LIVE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    act(() => void keyHandlerRef.current?.onEscape())
    expect(setOutput).not.toHaveBeenCalled()
  })

  it('drops a rail range before it touches the screen', async () => {
    const { setOutput, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await awaitCuedLive('scripture')

    // Shift-tap builds Genesis 1:1-3 in the entry; the entry itself is not focused.
    fireEvent.click(verseCard(3), { shiftKey: true })
    await waitFor(() => expect(entryValue()).toBe('Genesis 1:1-3'))
    expect(document.activeElement).not.toBe(entry())

    act(() => void keyHandlerRef.current?.onEscape())
    expect(entryValue()).toBe('')
    expect(verseCard(3).dataset.selected).toBe('false')
    expect(setOutput).not.toHaveBeenCalled()

    act(() => void keyHandlerRef.current?.onEscape())
    expect(setOutput).toHaveBeenCalledWith('black')
  })

  it('clears a schedule selection before it touches the screen', async () => {
    const { setOutput, resolveChapter } = installHelmStub(GEN_1_1_LIVE, [
      { id: 'r1', book: 'Genesis', ch: 1, from: 1, to: 1 },
      { id: 'r2', book: 'Genesis', ch: 1, from: 2, to: 3 }
    ])
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await awaitCuedLive('scripture')
    const row = (id: string): HTMLElement => document.querySelector(`[data-schedule-row="${id}"]`) as HTMLElement

    fireEvent.click(row('r1'))
    fireEvent.click(row('r2'), { shiftKey: true })
    expect(row('r2').getAttribute('data-selected')).toBe('true')

    act(() => void keyHandlerRef.current?.onEscape())
    expect(row('r1').getAttribute('data-selected')).toBeNull()
    expect(row('r2').getAttribute('data-selected')).toBeNull()
    expect(setOutput).not.toHaveBeenCalled()

    act(() => void keyHandlerRef.current?.onEscape())
    expect(setOutput).toHaveBeenCalledWith('black')
  })

  it('closes the translation picker instead of blacking the screen', async () => {
    const { setOutput, resolveChapter } = installHelmStub(GEN_1_1_LIVE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await awaitCuedLive('scripture')

    const onDoc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') void keyHandlerRef.current?.onEscape()
    }
    document.addEventListener('keydown', onDoc)
    try {
      fireEvent.click(within(trackPanel('scripture')).getByTitle('Choose translations'))
      expect(screen.getByText('TRANSLATIONS')).toBeTruthy()

      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(screen.queryByText('TRANSLATIONS')).toBeNull()
      expect(setOutput).not.toHaveBeenCalled()

      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(setOutput).toHaveBeenCalledWith('black')
    } finally {
      document.removeEventListener('keydown', onDoc)
    }
  })
})

describe('SermonMode — jumpToReading resets a stale builder preview (Finding 4)', () => {
  // A half-typed ref in the entry resolves a book ("Romans") but no chapter yet, so the
  // rail previews Romans (builder.book) over the CUED chapter (scrCh, since builder.chapter
  // is still null) — a foreign preview that a reading jump into a different book must clear,
  // or the fresh scroll request lands the wrong chapter's verse number on the rail.
  it('clears the entry and the rail follows the reading, not the abandoned builder book', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [
      { id: 'r1', book: 'Genesis', ch: 1, from: 3, to: 3 }
    ])
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Genesis 1:3')).toBeTruthy())

    // Resolve the book only — chapter/verse left untyped, mirroring the reported repro.
    typeInEntry('Romans ')
    await waitFor(() => expect(entryValue()).toBe('Romans'))
    // The rail is now previewing the abandoned builder book instead of the cued chapter.
    await waitFor(() => expect(screen.getByText('Romans 1')).toBeTruthy())

    // Reading 1 hotkey (digit press) jumps into Genesis — a different book than the builder.
    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 1 }))

    expect(entryValue()).toBe('')
    await waitFor(() => expect(screen.getByText('Genesis 1')).toBeTruthy())
    expect(screen.queryByText('Romans 1')).toBeNull()
  })

  it('a schedule-row click also resets the builder', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [
      { id: 'r1', book: 'Genesis', ch: 1, from: 3, to: 3 }
    ])
    render(<Harness />)
    resolveChapter()
    const row = await screen.findByText('Genesis 1:3')

    typeInEntry('Romans ')
    await waitFor(() => expect(entryValue()).toBe('Romans'))
    await waitFor(() => expect(screen.getByText('Romans 1')).toBeTruthy())

    fireEvent.click(row.closest('button') as HTMLElement)

    expect(entryValue()).toBe('')
    await waitFor(() => expect(screen.getByText('Genesis 1')).toBeTruthy())
  })
})

// One deck of three slides / one tape of three paragraphs — enough to step off the
// initial position and detect a reset back to it.
const DECK: MediaItem = {
  id: 'd1',
  type: 'deck',
  title: 'Easter',
  filePath: null,
  slides: ['d1/1.png', 'd1/2.png', 'd1/3.png'],
  createdAt: 0
}
const TAPE: Message = {
  id: 'm1',
  tapeNo: '47-0412',
  title: 'Faith Is The Substance',
  date: '47-0412',
  durationS: 60,
  source: 'test',
  paragraphs: [
    { ord: 0, label: '1', text: 'First paragraph' },
    { ord: 1, label: '2', text: 'Second paragraph' },
    { ord: 2, label: '3', text: 'Third paragraph' }
  ]
}

// One tape match and one quote match for `message.search`, so the rail renders both kinds
// of result row.
const SEARCH_HITS: { tapes: TapeRow[]; quotes: QuoteRow[] } = {
  tapes: [{ id: 'm1', tapeNo: '47-0412', title: 'Faith Is The Substance', date: '47-0412' }],
  quotes: [
    { msgId: 'm1', tapeNo: '47-0412', title: 'Faith Is The Substance', ord: 2, label: '3', text: 'Third paragraph' }
  ]
}

const searchBox = (): HTMLInputElement => screen.getByPlaceholderText('Search tapes & quotes…') as HTMLInputElement
const runSearch = async (): Promise<void> => {
  fireEvent.change(await screen.findByPlaceholderText('Search tapes & quotes…'), { target: { value: 'faith' } })
}

// MessageSearchRail renders EITHER the TAPES/QUOTES result rows or the QUOTE SCHEDULE rows,
// so anything the first click does that flips `hasSearch` (or empties `tapeRows`) unmounts
// the very button being double-clicked — and in a real browser the second click then lands
// on a different element, so `dblclick` never reaches the row and its handler is dead code.
// MessageSearchRail.test.tsx cannot see this: it hands the presentational component its
// props directly. These drive the gesture the way a browser does — click, then click AGAIN
// on the same node — which only works if that node survived the first click.
describe('SermonMode — double-clicking a message search row (#58)', () => {
  it('takes a quote result live, with the row still mounted for the second click', async () => {
    const { resolveChapter, take } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search: SEARCH_HITS })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await runSearch()
    const row = (await screen.findByText('Faith Is The Substance — ¶3')).closest('button') as HTMLButtonElement

    fireEvent.click(row)
    await act(async () => {})
    expect(row.isConnected).toBe(true)

    fireEvent.click(row)
    fireEvent.doubleClick(row)
    await waitFor(() => expect(take).toHaveBeenCalledWith('msg:m1:2', expect.anything()))
  })

  it.each(['double-click', 'Shift+Enter'])('%s on a tape takes its first quote and returns arrows to the presentation', async (gesture) => {
    const { resolveChapter, take, cue } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search: SEARCH_HITS })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await runSearch()
    // The header row carries the same words for the cued tape, so wait for the rail's row.
    const row = await waitFor(() => {
      const btn = screen.getAllByText('Tape 47-0412 · 47-0412').map((el) => el.closest('button')).find(Boolean)
      if (!btn) throw new Error('no tape row yet')
      return btn as HTMLButtonElement
    })

    const input = searchBox()
    input.focus()
    if (gesture === 'double-click') {
      fireEvent.click(row, { detail: 1 })
      await act(async () => {})
      expect(row.isConnected).toBe(true)
      expect(take).not.toHaveBeenCalled()
      expect(screen.getByPlaceholderText('Search within this tape…')).toBe(document.activeElement)
      fireEvent.click(row, { detail: 2 })
      fireEvent.doubleClick(row)
    } else {
      fireEvent.keyDown(input, { key: 'ArrowUp' })
      fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    }
    await waitFor(() => expect(take).toHaveBeenCalledWith('msg:m1:0', expect.anything()))
    expect(screen.getByText('QUOTE SCHEDULE')).toBeTruthy()
    expect(input.value).toBe('')
    expect(input.placeholder).toBe('Search within this tape…')
    // Route the next key from the actual focus owner through App's typing guard.
    document.addEventListener('keydown', (event) => dispatchModeKey(event, {
      settingsOpen: false, closeSettings: vi.fn(), handler: keyHandlerRef.current,
      scope: 'scripture', overrides: {}, onAppAction: vi.fn()
    }), { once: true })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    await waitFor(() => expect(cue).toHaveBeenCalledWith('msg:m1:1', expect.anything()))
  })

  // The other half of the contract: keeping the row alive must not cost the single click its
  // meaning. It still selects the quote on the spot — it just no longer takes the results
  // away, which is what made the double-click unreachable.
  it('a plain single click selects the quote without going live or disturbing the results', async () => {
    const { resolveChapter, take, goLive } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search: SEARCH_HITS })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await runSearch()
    const row = (await screen.findByText('Faith Is The Substance — ¶3')).closest('button') as HTMLButtonElement

    fireEvent.click(row)
    // Selection is immediate — the hero names the clicked paragraph on the same commit.
    await waitFor(() => expect(document.querySelector('[data-hero-label]')?.textContent).toBe('¶3'))
    expect(take).not.toHaveBeenCalled()
    expect(goLive).not.toHaveBeenCalled()
    expect(searchBox().value).toBe('faith')
    expect(row.isConnected).toBe(true)
  })

  // The regression that retired the deferred-clear approach: a clear scheduled by the click
  // fired later with nothing re-checking whether the operator had typed since, so a query
  // started within the window was silently wiped mid-service. Nothing may empty the box but
  // the operator.
  it('a query typed after clicking a result is not wiped', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search: SEARCH_HITS })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await runSearch()
    const row = (await screen.findByText('Faith Is The Substance — ¶3')).closest('button') as HTMLButtonElement

    fireEvent.click(row)
    fireEvent.change(searchBox(), { target: { value: 'substance' } })
    expect(searchBox().value).toBe('substance')

    // Well past any double-click threshold: the box still holds what the operator typed.
    await new Promise((r) => setTimeout(r, 700))
    expect(searchBox().value).toBe('substance')
  })

  it('rapid keystrokes coalesce into a single message search for the final query (#15)', async () => {
    const search = vi.fn(() => SEARCH_HITS)
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    const box = await screen.findByPlaceholderText('Search tapes & quotes…')
    // synchronous burst — no timer can fire between these, so a trailing debounce
    // must collapse them into exactly one IPC call for the final value
    fireEvent.change(box, { target: { value: 'f' } })
    fireEvent.change(box, { target: { value: 'fa' } })
    fireEvent.change(box, { target: { value: 'fai' } })
    await waitFor(() => expect(search).toHaveBeenCalledWith('fai', null))
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('emptying the search box returns the rail to the QUOTE SCHEDULE view', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search: SEARCH_HITS })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await runSearch()
    await screen.findByText('Faith Is The Substance — ¶3')

    fireEvent.change(searchBox(), { target: { value: '' } })
    await waitFor(() => expect(screen.getByText('QUOTE SCHEDULE')).toBeTruthy())
    expect(screen.queryByText('Faith Is The Substance — ¶3')).toBeNull()
  })

  it('Enter on a tape clears and focuses the field, leaving the schedule available', async () => {
    const search = vi.fn(() => SEARCH_HITS)
    const { resolveChapter, take } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search })
    render(<Harness />)
    resolveChapter()
    await screen.findByText('Verse 1')
    clickTab('Message')
    await runSearch()
    await screen.findByText('Faith Is The Substance — ¶3')
    const input = searchBox()
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('')
    expect(input.placeholder).toBe('Search within this tape…')
    expect(document.activeElement).toBe(input)
    expect(screen.getByText('QUOTE SCHEDULE')).toBeTruthy()
    expect(take).not.toHaveBeenCalled()
    expect(search.mock.calls).toEqual([['faith', null]])
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(searchBox()).toBe(input)
  })

  it('clicking a tape clears its title, focuses the field and searches only the new phrase within it', async () => {
    const TAPES: TapeRow[] = [
      { id: 'm1', tapeNo: '47-0412', title: 'Faith Is The Substance', date: '47-0412' },
      { id: 'm2', tapeNo: '65-1128', title: 'God Is Identified', date: '65-1128' }
    ]
    const QUOTES: QuoteRow[] = [
      { msgId: 'm1', tapeNo: '47-0412', title: 'Faith Is The Substance', ord: 2, label: '3', text: 'Third paragraph' },
      { msgId: 'm2', tapeNo: '65-1128', title: 'God Is Identified', ord: 4, label: '5', text: 'A different tape entirely' }
    ]
    const search = vi.fn((_q: string, scope: string | null) => ({
      tapes: TAPES, quotes: scope ? QUOTES.filter((x) => x.msgId === scope) : QUOTES
    }))
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await runSearch()
    await screen.findByText('A different tape entirely')

    // Scope to tape m1 — m2's quote must not survive into the scoped view, not even for the
    // one commit before the re-scoped results land.
    fireEvent.click(
      screen.getAllByText('Tape 47-0412 · 47-0412').map((el) => el.closest('button')).find(Boolean) as HTMLButtonElement,
      { detail: 1 }
    )
    expect(screen.queryByText('A different tape entirely')).toBeNull()
    expect(screen.queryByText('¶5')).toBeNull()

    const input = screen.getByPlaceholderText('Search within this tape…') as HTMLInputElement
    expect(input.value).toBe('')
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'third' } })
    await waitFor(() => expect(screen.getByText('¶3')).toBeTruthy())
    expect(search.mock.calls).toEqual([['faith', null], ['third', 'm1']])
    expect(input.value).toBe('third')
    expect(screen.getByText('QUOTES IN THIS TAPE')).toBeTruthy()
    expect(screen.queryByText('A different tape entirely')).toBeNull()
  })
})

describe('SermonMode — track state survives switching away (#60)', () => {
  it('returning to the slides track restores the same deck slide', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { media: [DECK] })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    clickTab('Slides')
    // Deck loaded, cued on slide 1 → the on-deck strip previews slide 2.
    await waitFor(() => expect(screen.getByText('Slide 2 of 3')).toBeTruthy())
    fireEvent.click(screen.getByTitle('Next slide'))
    await waitFor(() => expect(screen.getByText('Slide 3 of 3')).toBeTruthy())

    clickTab('Scripture')
    clickTab('Slides')
    await waitFor(() => expect(screen.getByText('Slide 3 of 3')).toBeTruthy())
  })

  it('returning to the message track restores the same paragraph', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    // One header row on every page: Scripture's names the cued reference, Message's the tape;
    // the hero under it keeps only the paragraph.
    const titles = (): (string | null)[] =>
      Array.from(document.querySelectorAll('[data-page-title]'), (el) => el.textContent)
    expect(titles().some((t) => /\d+:\d+$/.test(t ?? ''))).toBe(true)
    clickTab('Message')
    await waitFor(() => expect(document.querySelector('[data-hero-label]')?.textContent).toBe('¶1'))
    expect(titles()).toContain(TAPE.title)
    fireEvent.click(screen.getByTitle('Next paragraph'))
    await waitFor(() => expect(document.querySelector('[data-hero-label]')?.textContent).toBe('¶2'))

    clickTab('Scripture')
    clickTab('Message')
    await waitFor(() => expect(document.querySelector('[data-hero-label]')?.textContent).toBe('¶2'))
  })

  it('double-clicking a paragraph takes it live', async () => {
    const { resolveChapter, take } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    // "Second paragraph" also appears in the on-deck preview (msgIdx 0's next paragraph),
    // so disambiguate to the ParagraphRail's row button specifically.
    await waitFor(() => expect(screen.getAllByText('Second paragraph').some((el) => el.closest('button'))).toBe(true))
    const row = screen.getAllByText('Second paragraph').find((el) => el.closest('button'))
    fireEvent.doubleClick(row as HTMLElement)
    await waitFor(() => expect(take).toHaveBeenCalledWith('msg:m1:1', expect.anything()))
  })

  it('double-clicking a quote-schedule row takes that quote live', async () => {
    const QS: QuoteScheduleItem[] = [
      { id: 'q1', msgId: 'm1', ord: 1, label: '2', tapeNo: '47-0412', title: 'Faith Is The Substance' }
    ]
    const { resolveChapter, take } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, quoteSchedule: QS })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    const row = await screen.findByText('¶2 · Tape 47-0412')
    fireEvent.doubleClick(row.closest('button') as HTMLButtonElement)
    await waitFor(() => expect(take).toHaveBeenCalledWith('msg:m1:1', expect.anything()))
  })

  it('a quote from another tape, picked while a quote is live, is QUEUED and named on Go live', async () => {
    const QS: QuoteScheduleItem[] = [
      { id: 'q1', msgId: 'm1', ord: 1, label: '2', tapeNo: '47-0412', title: 'Faith Is The Substance' }
    ]
    const OTHER_TAPE_LIVE: PresentationState = {
      output: 'live',
      liveKey: 'msg:m9:0',
      liveSnap: { kind: 'quote', text: 'x' },
      cuedKey: null,
      cuedSnap: null
    }
    const { resolveChapter } = installHelmStub(OTHER_TAPE_LIVE, [], { tape: TAPE, quoteSchedule: QS })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    const row = (await screen.findByText('¶2 · Tape 47-0412')).closest('button') as HTMLButtonElement
    fireEvent.click(row)

    await waitFor(() => expect(within(row).getByText('QUEUED')).toBeTruthy())
    const primary = within(trackPanel('message')).getByRole('button', { name: /Go live/ }) as HTMLButtonElement
    expect(primary.title).toMatch(/^Go live with Tape 47-0412/)
  })

  // Keeping the tracks mounted must not let them drive main's presentation/video state
  // while another track is the surface the operator is using — the same hazard the
  // scripture show effect's `active && track === 'scripture'` gate closes one level up.
  it('hidden tracks do not cue or load video while scripture drives', async () => {
    const VIDEO: MediaItem = { id: 'v1', type: 'video', title: 'Promo', filePath: 'video/promo.mp4', slides: [], createdAt: 0 }
    const { cue, resolveChapter } = installHelmStub(NOTHING_LIVE, [], { media: [VIDEO], tape: TAPE })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    // Let the media/message loads land — then nothing may have been cued or loaded.
    // (Scripture cues only on a cursor MOVE (#188); this test never moves it, so the
    // mock must stay empty.)
    await act(async () => {})
    expect(cue).not.toHaveBeenCalled()
    expect(window.helm.video.load).not.toHaveBeenCalled()

    // Revealing the slides track is what cues its selection and arms the video preview.
    clickTab('Slides')
    await waitFor(() => expect(cue).toHaveBeenCalledWith('pres:v1:0', expect.anything()))
    expect(window.helm.video.load).toHaveBeenCalledWith('pres:v1:0', 'helm-media://video/promo.mp4')
  })

  it('revealing the slides track again re-cues the slide the operator was on', async () => {
    const { cue, resolveChapter } = installHelmStub(NOTHING_LIVE, [], { media: [DECK] })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    clickTab('Slides')
    await waitFor(() => expect(cue).toHaveBeenCalledWith('pres:d1:0', expect.anything()))
    fireEvent.click(screen.getByTitle('Next slide'))
    await waitFor(() => expect(cue).toHaveBeenCalledWith('pres:d1:1', expect.anything()))

    clickTab('Scripture')
    cue.mockClear()
    // Coming back must restore main's cued state to the slide the track is showing —
    // another surface may have cued something else in between.
    clickTab('Slides')
    await waitFor(() => expect(cue).toHaveBeenCalledWith('pres:d1:1', expect.anything()))
  })

  it('switching tracks does not re-run the media or message list fetches', async () => {
    const { mediaList, messageList, resolveChapter } = installHelmStub(NOTHING_LIVE, [], {
      media: [DECK],
      tape: TAPE
    })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())

    clickTab('Slides')
    await waitFor(() => expect(mediaList).toHaveBeenCalled())
    clickTab('Message')
    await waitFor(() => expect(messageList).toHaveBeenCalled())
    clickTab('Scripture')
    clickTab('Slides')
    clickTab('Message')
    await act(async () => {})
    expect(mediaList).toHaveBeenCalledTimes(1)
    expect(messageList).toHaveBeenCalledTimes(1)
  })
})

describe('SermonMode — ChapterRail scroll requests', () => {
  it('does not re-fire an already-consumed scroll request when ChapterRail remounts', async () => {
    const scrollSpy = vi.fn()
    Element.prototype.scrollIntoView = scrollSpy
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [
      { id: 'r1', book: 'Genesis', ch: 1, from: 3, to: 3 }
    ])
    render(<Harness />)
    resolveChapter()
    const row = await screen.findByText('Genesis 1:3')
    scrollSpy.mockClear()

    // A schedule-row click requests a 'start' scroll and it lands (the rows are already
    // loaded) — this is the request that must NOT replay later.
    fireEvent.click(row.closest('button') as HTMLElement)
    await waitFor(() => expect(scrollSpy).toHaveBeenCalledWith({ block: 'start' }))
    scrollSpy.mockClear()

    // Flip away to Message and back. Under keep-alive (#60) ChapterRail no longer
    // remounts on a track switch, but the consumedNonce guard still matters for any
    // path that does remount it — either way, the already-satisfied request must not
    // replay after a track roundtrip.
    clickTab('Message')
    await waitFor(() => expect(panelHidden('scripture')).toBe(true))
    clickTab('Scripture')
    await waitFor(() => expect(panelHidden('scripture')).toBe(false))

    expect(scrollSpy).not.toHaveBeenCalled()
  })
})

describe('SermonMode — schedule multi-select and bulk delete', () => {
  const THREE: ScriptureReading[] = [
    { id: 'r1', book: 'Genesis', ch: 1, from: 1, to: 1 },
    { id: 'r2', book: 'Genesis', ch: 1, from: 2, to: 2 },
    { id: 'r3', book: 'Genesis', ch: 1, from: 3, to: 3 }
  ]
  // Schedule-row titles ("Genesis 1:1"/"1:2") can also appear as the hero's cursor
  // label or the on-deck "next verse" preview, neither of which is a <button> — only
  // the schedule row itself is, so scoping to a button ancestor disambiguates without
  // caring which non-row surface happens to echo the same text at a given cursor
  // position.
  const rowButton = (title: string): HTMLElement => {
    const match = screen.getAllByText(title).find((el) => el.closest('button'))
    if (!match) throw new Error(`no row button found for "${title}"`)
    return match.closest('button') as HTMLElement
  }
  // The schedule's rows, in rail order. Reads the rows' own marker rather than matching
  // on text, for the same reason rowButton scopes to a button: the hero and the on-deck
  // preview echo the same reference strings.
  const scheduleRowTitles = (): string[] =>
    Array.from(document.querySelectorAll('[data-schedule-row]')).map(
      (el) => el.querySelector('div > div')?.textContent ?? ''
    )

  it('shift-click selects the contiguous run without moving the rail cursor', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, THREE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => rowButton('Genesis 1:1'))

    fireEvent.click(rowButton('Genesis 1:1'))
    fireEvent.click(rowButton('Genesis 1:3'), { shiftKey: true })

    for (const t of ['Genesis 1:1', 'Genesis 1:2', 'Genesis 1:3']) {
      expect(rowButton(t).getAttribute('data-selected')).toBe('true')
    }
  })

  // Two quick shift-clicks on a row register as a double-click; #58's take must not
  // fire mid-range-selection or extending a selection could put a verse on screen.
  it('shift-double-click on a schedule row never takes the screen', async () => {
    const { resolveChapter, take } = installHelmStub(NOTHING_LIVE, THREE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => rowButton('Genesis 1:1'))

    fireEvent.click(rowButton('Genesis 1:1'))
    fireEvent.click(rowButton('Genesis 1:3'), { shiftKey: true })
    fireEvent.doubleClick(rowButton('Genesis 1:3'), { shiftKey: true })

    expect(take).not.toHaveBeenCalled()
    for (const t of ['Genesis 1:1', 'Genesis 1:2', 'Genesis 1:3']) {
      expect(rowButton(t).getAttribute('data-selected')).toBe('true')
    }
  })

  it('Delete drops the whole selection from the rail at once and arms a batch undo', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, THREE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => rowButton('Genesis 1:1'))

    fireEvent.click(rowButton('Genesis 1:1'))
    fireEvent.click(rowButton('Genesis 1:2'), { shiftKey: true })
    act(() => keyHandlerRef.current?.onDelete?.())

    // The rail leads the round trip — mid-service a delete must not visibly lag (#86).
    expect(scheduleRowTitles()).toEqual(['Genesis 1:3'])
    await screen.findByText(/2 verses/)
  })

  // #81: right-click inside a multi-selection offers a batch item acting on the whole
  // selection — the scripture-track twin of the quote test below.
  it('right-click on a multi-row selection deletes the batch with one undo toast', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, THREE)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => rowButton('Genesis 1:1'))

    fireEvent.click(rowButton('Genesis 1:1'))
    fireEvent.click(rowButton('Genesis 1:2'), { shiftKey: true })
    fireEvent.contextMenu(rowButton('Genesis 1:2'))
    fireEvent.click(await screen.findByText('Delete 2 verses'))

    await waitFor(() => expect(scheduleRowTitles()).toEqual(['Genesis 1:3']))
    expect(await screen.findByText(/2 verses/)).toBeTruthy()
  })

  it('defers the real removeMany until the undo window closes, then sends one call', async () => {
    const { resolveChapter, removeMany } = installHelmStub(NOTHING_LIVE, THREE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => rowButton('Genesis 1:1'))

    // Fake timers only from here: installed before the delete, so the undo window's own
    // timeout is the one being advanced (the async mount above needs real timers).
    vi.useFakeTimers()
    try {
      fireEvent.click(rowButton('Genesis 1:1'))
      fireEvent.click(rowButton('Genesis 1:2'), { shiftKey: true })
      act(() => keyHandlerRef.current?.onDelete?.())

      // Nothing has actually been deleted yet — that is what makes the undo exact.
      expect(removeMany).not.toHaveBeenCalled()

      act(() => {
        vi.advanceTimersByTime(5000)
      })
      expect(removeMany).toHaveBeenCalledTimes(1)
      expect(removeMany).toHaveBeenCalledWith(['r1', 'r2'])
    } finally {
      vi.useRealTimers()
    }
  })

  // The behaviour #86 asks for: undo used to re-add via schedule.add, which APPENDS, so
  // undoing a delete silently moved the reading to the bottom of the service. It now
  // cancels a delete that never happened and re-reads the list, which is exact.
  it('undo restores by re-reading the schedule, never by re-adding', async () => {
    const { resolveChapter, add, scheduleList } = installHelmStub(NOTHING_LIVE, THREE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => rowButton('Genesis 1:1'))
    const listCallsBefore = scheduleList.mock.calls.length

    fireEvent.click(rowButton('Genesis 1:1'))
    fireEvent.click(rowButton('Genesis 1:2'), { shiftKey: true })
    act(() => keyHandlerRef.current?.onDelete?.())
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(scheduleList.mock.calls.length).toBe(listCallsBefore + 1))
    expect(add).not.toHaveBeenCalled()
    // The rows come back in their original order, not appended after Genesis 1:3.
    await waitFor(() => rowButton('Genesis 1:1'))
    expect(scheduleRowTitles()).toEqual(['Genesis 1:1', 'Genesis 1:2', 'Genesis 1:3'])
  })

  it('a taken undo never commits the delete, however long the operator waits', async () => {
    const { resolveChapter, removeMany } = installHelmStub(NOTHING_LIVE, THREE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => rowButton('Genesis 1:1'))

    vi.useFakeTimers()
    try {
      fireEvent.click(rowButton('Genesis 1:1'))
      act(() => keyHandlerRef.current?.onDelete?.())
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      act(() => {
        vi.advanceTimersByTime(60000)
      })
      expect(removeMany).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('single-item delete still works and keeps its formatRef toast label', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, THREE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => rowButton('Genesis 1:2'))

    fireEvent.click(rowButton('Genesis 1:2'))
    act(() => keyHandlerRef.current?.onDelete?.())

    // Toast label is the ref, not "1 verses". Anchor on the toast's own "Deleted"
    // text — the row title also reads "Genesis 1:2", so matching the ref alone could
    // pass against the not-yet-unmounted row.
    await waitFor(() => expect(screen.getByText(/Deleted/).textContent).toMatch(/Genesis 1:2/))
    expect(screen.queryByText(/1 verses/)).toBeNull()
    expect(scheduleRowTitles()).toEqual(['Genesis 1:1', 'Genesis 1:3'])
  })

  it('Clear all empties the rail in one batch, recoverable via undo', async () => {
    const { resolveChapter, removeMany } = installHelmStub(NOTHING_LIVE, THREE)
    render(<Harness />)
    resolveChapter()
    // Gate on a SCHEDULE ROW, not on the text: the hero's cursor label and the
    // "+ Add Genesis 1:1" button carry the same string and are driven by the chapter
    // fetch, so findByText settles before schedule.list() has landed. On a loaded CI
    // runner that raced through to a Clear all that did not exist yet.
    await waitFor(() => rowButton('Genesis 1:1'))

    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))

      expect(scheduleRowTitles()).toEqual([])
      expect(screen.getByText(/3 verses/)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()

      act(() => {
        vi.advanceTimersByTime(5000)
      })
      expect(removeMany).toHaveBeenCalledTimes(1)
      expect(removeMany).toHaveBeenCalledWith(['r1', 'r2', 'r3'])
    } finally {
      vi.useRealTimers()
    }
  })

  // Deferred deletes mean the rail and the database legitimately disagree for five seconds.
  // Anything that applies a reply from main verbatim during that window puts the deleted
  // rows back on the rail, where they sit under their own "Removed — Undo" toast and then
  // vanish a second time when the commit lands.
  it('a superseding delete does not resurrect the row still inside its undo window', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, THREE)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await waitFor(() => rowButton('Genesis 1:1'))

    fireEvent.click(rowButton('Genesis 1:1'))
    act(() => keyHandlerRef.current?.onDelete?.())
    // Deleting a second row commits the first — whose reply still lists the second.
    fireEvent.click(rowButton('Genesis 1:2'))
    act(() => keyHandlerRef.current?.onDelete?.())

    await act(async () => {})
    expect(scheduleRowTitles()).toEqual(['Genesis 1:3'])
  })

  it('adding a reading during an undo window does not bring the deleted ones back', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, THREE)
    render(<Harness />)
    resolveChapter()
    // Gate on a SCHEDULE ROW, not on the text: the hero's cursor label and the
    // "+ Add Genesis 1:1" button carry the same string and are driven by the chapter
    // fetch, so findByText settles before schedule.list() has landed. On a loaded CI
    // runner that raced through to a Clear all that did not exist yet.
    await waitFor(() => rowButton('Genesis 1:1'))

    // Clear all is the worst case: one add would otherwise restore the whole schedule.
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(scheduleRowTitles()).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: /\+ Add/ }))
    await act(async () => {})

    expect(scheduleRowTitles()).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
  })

  it('Clear all is a real button, and is offered only while the schedule has rows', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, THREE)
    render(<Harness />)
    resolveChapter()
    // Gate on a SCHEDULE ROW, not on the text: the hero's cursor label and the
    // "+ Add Genesis 1:1" button carry the same string and are driven by the chapter
    // fetch, so findByText settles before schedule.list() has landed. On a loaded CI
    // runner that raced through to a Clear all that did not exist yet.
    await waitFor(() => rowButton('Genesis 1:1'))

    // #86: the most destructive in-service control must not be the smallest target.
    const clear = screen.getByRole('button', { name: 'Clear all' })
    expect(clear.style.height).toBe('26px')

    vi.useFakeTimers()
    try {
      fireEvent.click(clear)
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clear all' })).toBeTruthy())
  })

  it('shows an inviting empty state once the schedule is cleared', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, THREE)
    render(<Harness />)
    resolveChapter()
    // Gate on a SCHEDULE ROW, not on the text: the hero's cursor label and the
    // "+ Add Genesis 1:1" button carry the same string and are driven by the chapter
    // fetch, so findByText settles before schedule.list() has landed. On a loaded CI
    // runner that raced through to a Clear all that did not exist yet.
    await waitFor(() => rowButton('Genesis 1:1'))

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))

    // #88: an empty list names what belongs here AND how to put something in it.
    const empty = await screen.findByText(/No verses yet/)
    expect(empty.textContent).toMatch(/\+ Add/)
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
  })
})

describe('SermonMode — quote schedule list kit (#90/#8)', () => {
  const TAPE_M = TAPE
  const THREE_READINGS: ScriptureReading[] = [
    { id: 'r1', book: 'Genesis', ch: 1, from: 1, to: 1 },
    { id: 'r2', book: 'Genesis', ch: 1, from: 2, to: 2 }
  ]
  const QS: QuoteScheduleItem[] = [
    { id: 'q1', msgId: 'm1', ord: 0, label: '1', tapeNo: '47-0412', title: 'Faith Is The Substance' },
    { id: 'q2', msgId: 'm1', ord: 1, label: '2', tapeNo: '47-0412', title: 'Faith Is The Substance' },
    { id: 'q3', msgId: 'm1', ord: 2, label: '3', tapeNo: '47-0412', title: 'Faith Is The Substance' }
  ]
  const quoteRow = (label: string): HTMLElement =>
    screen.getByText(`¶${label} · Tape 47-0412`).closest('button') as HTMLElement
  const quoteRowIds = (): string[] =>
    Array.from(document.querySelectorAll('[data-quote-row]')).map((el) => el.getAttribute('data-quote-row') ?? '')

  const openMessageTrack = async (): Promise<void> => {
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await screen.findByText('¶1 · Tape 47-0412')
  }

  it('+ Add files the cued paragraph into the quote schedule', async () => {
    const { resolveChapter, quoteAdd } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: [] })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')

    // The tape loads with its first paragraph cued; the chip names it.
    fireEvent.click(await screen.findByRole('button', { name: '+ Add ¶1' }))
    expect(quoteAdd).toHaveBeenCalledWith('m1', 0, null)
    await waitFor(() => expect(quoteRowIds()).toEqual(['qa-0']))
    // Now planned, so the chip ghosts instead of offering a duplicate.
    await waitFor(() =>
      expect((screen.getByRole('button', { name: '+ Add ¶1' }) as HTMLButtonElement).disabled).toBe(true)
    )
  })

  it('Clear all empties the quote schedule with one removeMany and one undo', async () => {
    const { resolveChapter, quoteRemoveMany } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS })
    render(<Harness />)
    resolveChapter()
    await openMessageTrack()

    vi.useFakeTimers()
    try {
      fireEvent.click(within(trackPanel('message')).getByRole('button', { name: 'Clear all' }))
      expect(quoteRowIds()).toEqual([])
      expect(screen.getByText(/3 quotes/)).toBeTruthy()
      expect(quoteRemoveMany).not.toHaveBeenCalled()

      act(() => {
        vi.advanceTimersByTime(5000)
      })
      expect(quoteRemoveMany).toHaveBeenCalledTimes(1)
      expect(quoteRemoveMany).toHaveBeenCalledWith(['q1', 'q2', 'q3'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('shift-click selects the contiguous run of quotes', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS })
    render(<Harness />)
    resolveChapter()
    await openMessageTrack()

    fireEvent.click(quoteRow('1'))
    fireEvent.click(quoteRow('3'), { shiftKey: true })
    for (const l of ['1', '2', '3']) {
      expect(quoteRow(l).getAttribute('data-selected')).toBe('true')
    }
  })

  it('right-click on a multi-row selection deletes the batch with one undo toast', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS })
    render(<Harness />)
    resolveChapter()
    await openMessageTrack()

    fireEvent.click(quoteRow('1'))
    fireEvent.click(quoteRow('2'), { shiftKey: true })
    fireEvent.contextMenu(quoteRow('2'))
    fireEvent.click(await screen.findByText('Delete 2 quotes'))

    await waitFor(() => expect(quoteRowIds()).toEqual(['q3']))
    expect(await screen.findByText(/2 quotes/)).toBeTruthy()
  })

  it('the Delete key removes the quote selection (#8)', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()

    fireEvent.click(quoteRow('2'))
    act(() => keyHandlerRef.current?.onDelete?.())

    await waitFor(() => expect(quoteRowIds()).toEqual(['q1', 'q3']))
    await waitFor(() => expect(screen.getByText(/Deleted/).textContent).toMatch(/¶2/))
  })

  it('defers the real removeMany until the undo window closes', async () => {
    const { resolveChapter, quoteRemoveMany } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()

    vi.useFakeTimers()
    try {
      fireEvent.click(quoteRow('1'))
      fireEvent.click(quoteRow('2'), { shiftKey: true })
      act(() => keyHandlerRef.current?.onDelete?.())
      expect(quoteRemoveMany).not.toHaveBeenCalled()

      act(() => {
        vi.advanceTimersByTime(5000)
      })
      expect(quoteRemoveMany).toHaveBeenCalledTimes(1)
      expect(quoteRemoveMany).toHaveBeenCalledWith(['q1', 'q2'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('undo restores the quotes in their original order and cancels the delete', async () => {
    const { resolveChapter, quoteRemoveMany, quoteScheduleList } = installHelmStub(NOTHING_LIVE, [], {
      tape: TAPE_M,
      quoteSchedule: QS
    })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()
    const listCallsBefore = quoteScheduleList.mock.calls.length

    fireEvent.click(quoteRow('1'))
    act(() => keyHandlerRef.current?.onDelete?.())
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(quoteScheduleList.mock.calls.length).toBe(listCallsBefore + 1))
    await waitFor(() => expect(quoteRowIds()).toEqual(['q1', 'q2', 'q3']))
    expect(quoteRemoveMany).not.toHaveBeenCalled()
  })

  it('Delete does nothing while a search has swapped the schedule off screen', async () => {
    const { resolveChapter, quoteRemoveMany } = installHelmStub(NOTHING_LIVE, [], {
      tape: TAPE_M,
      quoteSchedule: QS,
      search: { tapes: [], quotes: [] }
    })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()

    fireEvent.click(quoteRow('1'))
    // Typing a query replaces the schedule with search results; the selection survives
    // underneath, but Delete must not act on rows the operator cannot see.
    fireEvent.change(screen.getByPlaceholderText('Search tapes & quotes…'), { target: { value: 'faith' } })
    await waitFor(() => expect(document.querySelectorAll('[data-quote-row]')).toHaveLength(0))

    act(() => keyHandlerRef.current?.onDelete?.())
    expect(quoteRemoveMany).not.toHaveBeenCalled()

    // Clearing the query brings the schedule — and the delete — back.
    fireEvent.change(screen.getByPlaceholderText('Search tapes & quotes…'), { target: { value: '' } })
    await waitFor(() => expect(quoteRowIds()).toEqual(['q1', 'q2', 'q3']))
    act(() => keyHandlerRef.current?.onDelete?.())
    await waitFor(() => expect(quoteRowIds()).toEqual(['q2', 'q3']))
  })

  it('Delete on the message track never touches the scripture schedule', async () => {
    const { resolveChapter, removeMany } = installHelmStub(NOTHING_LIVE, THREE_READINGS, {
      tape: TAPE_M,
      quoteSchedule: QS
    })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()

    fireEvent.click(quoteRow('1'))
    act(() => keyHandlerRef.current?.onDelete?.())

    await waitFor(() => expect(quoteRowIds()).toEqual(['q2', 'q3']))
    expect(removeMany).not.toHaveBeenCalled()
  })

  it('ghosts Go live on the message track when no tape is installed (#88)', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [])
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')

    const messagePanel = document.querySelector('[data-track-panel="message"]') as HTMLElement
    const goLive = within(messagePanel).getByRole('button', { name: /Go live/ }) as HTMLButtonElement
    expect(goLive.disabled).toBe(true)
    expect(screen.getByText(/No tapes yet/)).toBeTruthy()
  })

  it('reads the tape list again when a tape install ends, so new tapes show without leaving the page', async () => {
    const { resolveChapter, messageList } = installHelmStub(NOTHING_LIVE, [])
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    expect(screen.getByText(/No tapes yet/)).toBeTruthy()

    messageList.mockResolvedValue([
      { id: TAPE_M.id, tapeNo: TAPE_M.tapeNo, title: TAPE_M.title, date: TAPE_M.date, durationS: TAPE_M.durationS }
    ])
    act(() => installProgress({ phase: 'installing' }))
    act(() => installProgress({ phase: 'done' }))
    await waitFor(() => expect(screen.queryByText(/No tapes yet/)).toBeNull())
  })

  it('Escape clears the quote selection before it touches the screen', async () => {
    const { resolveChapter, setOutput } = installHelmStub(GEN_1_1_LIVE, [], { tape: TAPE_M, quoteSchedule: QS })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()

    fireEvent.click(quoteRow('2'))
    expect(quoteRow('2').getAttribute('data-selected')).toBe('true')

    act(() => void keyHandlerRef.current?.onEscape())
    expect(quoteRow('2').getAttribute('data-selected')).toBeNull()
    expect(setOutput).not.toHaveBeenCalled()

    act(() => void keyHandlerRef.current?.onEscape())
    expect(setOutput).toHaveBeenCalledWith('black')
  })

  it('Escape in the search box clears the query first, then leaves the field', async () => {
    const { resolveChapter, setOutput } = installHelmStub(GEN_1_1_LIVE, [], {
      tape: TAPE_M,
      quoteSchedule: QS,
      search: SEARCH_HITS
    })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()

    // Mirror App: the document dispatcher forwards a bubbled Escape to the ladder.
    const onDoc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') void keyHandlerRef.current?.onEscape()
    }
    document.addEventListener('keydown', onDoc)
    try {
      searchBox().focus()
      fireEvent.change(searchBox(), { target: { value: 'faith' } })

      fireEvent.keyDown(searchBox(), { key: 'Escape' })
      expect(searchBox().value).toBe('')
      expect(document.activeElement).toBe(searchBox())

      fireEvent.keyDown(searchBox(), { key: 'Escape' })
      expect(document.activeElement).not.toBe(searchBox())
      expect(setOutput).not.toHaveBeenCalled()
    } finally {
      document.removeEventListener('keydown', onDoc)
    }
  })

  it('/ focuses the message search box', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()

    act(() => keyHandlerRef.current?.onAction?.({ id: 'focus.search' }))
    expect(document.activeElement).toBe(searchBox())
  })

  it('Mod+Backspace clears the message search', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS, search: SEARCH_HITS })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()

    fireEvent.change(searchBox(), { target: { value: 'faith' } })
    act(() => keyHandlerRef.current?.onAction?.({ id: 'field.clear' }))
    expect(searchBox().value).toBe('')
  })

  it('digit 3 picks the third planned quote, exactly as a click would', async () => {
    const { resolveChapter, cue } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()

    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 3 }))
    expect(quoteRow('3').getAttribute('data-selected')).toBe('true')
    await waitFor(() => expect(cue).toHaveBeenCalledWith('msg:m1:2', expect.anything()))
  })

  it('a digit is ignored while search results cover the schedule, or past its end', async () => {
    const { resolveChapter, cue } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS, search: SEARCH_HITS })
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await openMessageTrack()
    await settleAndClear(cue, 'msg:m1:0', expect.anything())

    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 9 }))
    fireEvent.change(searchBox(), { target: { value: 'faith' } })
    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 3 }))
    // The box clears immediately on click. The pointer still covers the tape button,
    // so schedule shortcuts remain unavailable until the list returns.
    await screen.findByText('Faith Is The Substance — ¶3')
    const tape = document.querySelector('[data-msg-result="0"]') as HTMLButtonElement
    fireEvent.click(tape, { detail: 1 })
    expect(quoteRowIds()).toEqual([])
    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 3 }))
    await act(async () => {})
    expect(cue).not.toHaveBeenCalled()
    fireEvent.mouseLeave(tape)
    expect(quoteRowIds()).toEqual(['q1', 'q2', 'q3'])
    expect(document.activeElement).toBe(screen.getByPlaceholderText('Search within this tape…'))
  })
  it('numbers the quote schedule rows', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE_M, quoteSchedule: QS })
    render(<Harness />)
    resolveChapter()
    await openMessageTrack()
    expect(quoteRow('2').querySelector('[data-row-number]')?.textContent).toBe('2')
  })
})

describe('SermonMode — verse text search from the entry', () => {
  const LUKE_19: ChapterData = {
    book: 'Luke', chapter: 19, verseCount: 10,
    verses: { 2: { kjv: 'And, behold, there was a man named Zaccheus' }, 5: { kjv: 'Zaccheus, make haste' } }
  }
  const hits = (q: string): { hits: { book: string; chapter: number; verse: number; text: string }[]; total: number } =>
    q.startsWith('zac')
      ? { hits: [
          { book: 'Luke', chapter: 19, verse: 2, text: 'And, behold, there was a man named Zaccheus' },
          { book: 'Luke', chapter: 19, verse: 5, text: 'Zaccheus, make haste' }
        ], total: 2 }
      : { hits: [], total: 0 }

  // Scoped to the results rail on purpose: a click moves the cursor, so the ref a row
  // shows ("Luke 19:5") is then ALSO the hero's label — a bare getByText would find two.
  const resultRow = (label: string): HTMLButtonElement => {
    const rows = Array.from(document.querySelectorAll('[data-search-row]')) as HTMLButtonElement[]
    const row = rows.find((r) => r.querySelector('[data-row-title]')?.textContent === label)
    if (!row) throw new Error(`no search result row titled "${label}"`)
    return row
  }
  // Curated passages sort ahead of the verse hits, and how many of them a query matches is
  // the passage table's business, not this test's — a hard-coded number of presses would
  // encode that table's current contents. Walk the highlight down to the row the test is
  // about instead, which is itself the assertion that ArrowDown moves the highlight.
  const arrowTo = (label: string): void => {
    for (let i = 0; i < 20; i++) {
      if (resultRow(label).getAttribute('data-highlighted') === 'true') return
      fireEvent.keyDown(entry(), { key: 'ArrowDown' })
    }
    throw new Error(`ArrowDown never highlighted "${label}"`)
  }

  it('typing a non-book word shows verse results instead of the schedule', async () => {
    const { resolveChapter, search } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('2 VERSES · KJV')).toBeTruthy())
    expect(search).toHaveBeenLastCalledWith('zacch', 'kjv')
    expect(screen.getByText('Luke 19:2')).toBeTruthy()
    expect(screen.getByText('PASSAGES')).toBeTruthy() // curated "Zacchaeus" passage
  })

  it('rapid keystrokes coalesce into a single search for the final query (#15)', async () => {
    const { resolveChapter, search } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    // synchronous burst — no timer can fire between these, so a trailing debounce
    // must collapse them into exactly one IPC call for the final value
    typeInEntry('zacch')
    await waitFor(() => expect(search).toHaveBeenCalledWith('zacch', 'kjv'))
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('ArrowDown moves the highlight without moving the cursor; Enter picks and sets the entry', async () => {
    const { resolveChapter, show } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits }, { book: 'Luke', ch: 19, data: LUKE_19 })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('Luke 19:5')).toBeTruthy())
    const showCalls = show.mock.calls.length
    arrowTo('Luke 19:5')
    expect(show.mock.calls.length).toBe(showCalls) // highlight only, cursor untouched
    expect(resultRow('Luke 19:5').getAttribute('data-highlighted')).toBe('true')
    fireEvent.keyDown(entry(), { key: 'Enter' })
    await waitFor(() => expect(entryValue()).toBe('Luke 19:5'))
    expect(screen.queryByText('2 VERSES · KJV')).toBeNull() // results gone, schedule back
  })

  it('Enter on a passage hit sets a range in the entry and + Add names it', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { verseSearch: () => ({ hits: [], total: 0 }) })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('prodigal')
    await waitFor(() => expect(screen.getByText('The Prodigal Son')).toBeTruthy())
    expect(screen.getByText('+ Add Luke 15:11–32')).toBeTruthy()
    fireEvent.keyDown(entry(), { key: 'Enter' })
    await waitFor(() => expect(entryValue()).toBe('Luke 15:11-32'))
  })

  it('a story lists every account; ArrowDown reaches the next gospel and Enter sets its range', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { verseSearch: () => ({ hits: [], total: 0 }) })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('resurrection')
    await waitFor(() => expect(screen.getByText('+ Add Matthew 28:1–10')).toBeTruthy())
    const metas = Array.from(document.querySelectorAll('[data-search-row]')).slice(0, 4).map((r) => r.querySelector('[data-row-meta]')?.textContent)
    expect(metas).toEqual(['Matthew 28:1–10', 'Mark 16:1–8', 'Luke 24:1–12', 'John 20:1–18'])
    fireEvent.keyDown(entry(), { key: 'ArrowDown' })
    fireEvent.keyDown(entry(), { key: 'ArrowDown' })
    expect(screen.getByText('+ Add Luke 24:1–12')).toBeTruthy()
    fireEvent.keyDown(entry(), { key: 'Enter' })
    await waitFor(() => expect(entryValue()).toBe('Luke 24:1-12'))
  })

  it('Shift+Enter on a verse hit takes that verse to the screen', async () => {
    const { resolveChapter, resolveSecondChapter, take, goLive } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits }, { book: 'Luke', ch: 19, data: LUKE_19 })
    render(<Harness />)
    resolveChapter()
    resolveSecondChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('Luke 19:2')).toBeTruthy())
    arrowTo('Luke 19:2')
    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(take).toHaveBeenCalled())
    expect(take.mock.calls[0][0]).toBe('scr:Luke:19:2')
    // `goLive` would have blacked the projector on the verse already live; the take verb
    // is idempotent, which is the whole reason activation uses it.
    expect(goLive).not.toHaveBeenCalled()
  })

  it('Shift+Enter on the verse already live does not take the screen down', async () => {
    const LUKE_19_2_LIVE: PresentationState = {
      output: 'live',
      liveKey: 'scr:Luke:19:2',
      liveSnap: { kind: 'scripture', accent: '#6f9cf0', ref: 'Luke 19:2', label: 'Luke 19:2', columns: [] },
      cuedKey: null,
      cuedSnap: null
    }
    const { resolveChapter, resolveSecondChapter, take, goLive, setOutput } = installHelmStub(LUKE_19_2_LIVE, [], { verseSearch: hits }, { book: 'Luke', ch: 19, data: LUKE_19 })
    render(<Harness />)
    resolveChapter()
    resolveSecondChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('Luke 19:2')).toBeTruthy())
    arrowTo('Luke 19:2')
    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(take).toHaveBeenCalled())
    expect(take.mock.calls[0][0]).toBe('scr:Luke:19:2')
    expect(goLive).not.toHaveBeenCalled()
    expect(setOutput).not.toHaveBeenCalled()
  })

  it('clicking a result row previews it and leaves the search open', async () => {
    const { resolveChapter, resolveSecondChapter, show } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits }, { book: 'Luke', ch: 19, data: LUKE_19 })
    render(<Harness />)
    resolveChapter()
    resolveSecondChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('Luke 19:5')).toBeTruthy())
    fireEvent.click(resultRow('Luke 19:5'))
    // A click is a cursor move, exactly like a rail tap — so it reaches the projector.
    await waitFor(() => expect(show.mock.calls.some((c) => c[0] === 'scr:Luke:19:5')).toBe(true))
    // ...and the results stay up, with the entry still holding the query.
    expect(screen.getByText('2 VERSES · KJV')).toBeTruthy()
    expect(resultRow('Luke 19:5').getAttribute('data-highlighted')).toBe('true')
    expect(entryValue()).toBe('zacch')
  })

  it('clicking a result row hands focus back to the entry', async () => {
    const { resolveChapter, resolveSecondChapter } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits }, { book: 'Luke', ch: 19, data: LUKE_19 })
    render(<Harness />)
    resolveChapter()
    resolveSecondChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('Luke 19:5')).toBeTruthy())
    fireEvent.click(resultRow('Luke 19:5'))
    // jsdom doesn't run the app's blurOnPointerClick policy, so this asserts the fix's own
    // re-focus call rather than a recovery from a blur that never happened here.
    expect(document.activeElement).toBe(entry())
    await waitFor(() => expect(resultRow('Luke 19:5').getAttribute('data-highlighted')).toBe('true'))
    expect(document.activeElement).toBe(entry())
  })

  it('double-clicking a result row takes it to the screen', async () => {
    const { resolveChapter, resolveSecondChapter, take, goLive } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits }, { book: 'Luke', ch: 19, data: LUKE_19 })
    render(<Harness />)
    resolveChapter()
    resolveSecondChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('Luke 19:2')).toBeTruthy())
    // The captured node, not a re-query: the point of the click-previews model is that the
    // row the first click landed on is still mounted for the second half of the gesture.
    const row = resultRow('Luke 19:2')
    fireEvent.click(row)
    fireEvent.doubleClick(row)
    await waitFor(() => expect(take).toHaveBeenCalled())
    expect(take.mock.calls[0][0]).toBe('scr:Luke:19:2')
    expect(goLive).not.toHaveBeenCalled()
  })

  it('+ Add names the highlighted hit and follows the highlight', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits }, { book: 'Luke', ch: 19, data: LUKE_19 })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('Luke 19:5')).toBeTruthy())
    expect(screen.getByText('+ Add Luke 19:1–10')).toBeTruthy() // the Zacchaeus passage, highlighted first
    arrowTo('Luke 19:5')
    expect(screen.getByText('+ Add Luke 19:5')).toBeTruthy()
  })

  it('withholds + Add entirely when a search matches nothing', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { verseSearch: () => ({ hits: [], total: 0 }) })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('qqqq')
    await waitFor(() => expect(screen.getByText(/No verses match/)).toBeTruthy())
    // By role: the Slides track's + Add a slide stays mounted (hidden) beside this one.
    expect(screen.queryByRole('button', { name: /^\+ Add/ })).toBeNull()
  })

  it('a failed search shows the empty state and keeps the query in the entry', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], {
      verseSearch: () => {
        throw new Error('bibles:search failed')
      }
    })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('qqqq')
    await waitFor(() => expect(screen.getByText(/No verses match/)).toBeTruthy())
    expect(entryValue()).toBe('qqqq')
    spy.mockRestore()
  })

  it('Escape clears a search and brings the schedule back', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('2 VERSES · KJV')).toBeTruthy())
    fireEvent.keyDown(entry(), { key: 'Escape' })
    expect(entryValue()).toBe('')
    expect(screen.queryByText('2 VERSES · KJV')).toBeNull()
    expect(screen.getByText('SCRIPTURE SCHEDULE')).toBeTruthy()
  })

  it('holds the last results while the next keystroke is still in flight', async () => {
    // Between a keystroke and its IPC reply there is nothing to be empty ABOUT: blanking
    // to "0 VERSES · No verses match" and refilling on every letter reads as the search
    // breaking. The previous query's rows stay up until the new answer lands.
    let land: () => void = () => {}
    const pending = new Promise<{ hits: never[]; total: number }>((res) => {
      land = () => res({ hits: [], total: 0 })
    })
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], {
      verseSearch: (q) => (q === 'zacchq' ? pending : hits(q))
    })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('zacch')
    await waitFor(() => expect(screen.getByText('2 VERSES · KJV')).toBeTruthy())
    typeInEntry('q') // 'zacchq' — no curated passage, and its verse reply is held
    await waitFor(() => expect(entryValue()).toBe('zacchq'))
    expect(resultRow('Luke 19:2')).toBeTruthy() // last answer still on screen
    expect(screen.queryByText(/No verses match/)).toBeNull()
    land()
    await waitFor(() => expect(screen.getByText(/No verses match/)).toBeTruthy())
    expect(screen.getByText('0 VERSES · KJV')).toBeTruthy()
  })

  it('a reference keeps working exactly as before (no search for "ma")', async () => {
    const { resolveChapter, search } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('ma')
    await waitFor(() => expect((document.querySelector('[data-ghost-text]') as HTMLElement | null)?.textContent).toBe('tthew'))
    expect(search).not.toHaveBeenCalled()
  })

  it('a misspelt reference is offered as the first row, and Shift+Enter takes it', async () => {
    const { resolveChapter, resolveSecondChapter, take, goLive } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits }, { book: 'Luke', ch: 19, data: LUKE_19 })
    render(<Harness />)
    resolveChapter()
    resolveSecondChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    // "lue" is no book, so the strict entry is searching words by now.
    typeInEntry('luek 19 5')
    await waitFor(() => expect(screen.getByText('REFERENCE')).toBeTruthy())
    const row = resultRow('Luke 19:5')
    expect(row.getAttribute('data-search-row')).toBe('0')
    expect(row.getAttribute('data-highlighted')).toBe('true')
    expect(row.textContent).toContain('Zaccheus, make haste')
    // Numbers in a reference are not story titles: no PASSAGES under it.
    expect(screen.queryByText('PASSAGES')).toBeNull()
    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(take).toHaveBeenCalled())
    expect(take.mock.calls[0][0]).toBe('scr:Luke:19:5')
    expect(goLive).not.toHaveBeenCalled()
  })

  it('Enter on a misspelt reference puts the real one in the entry', async () => {
    const { resolveChapter, resolveSecondChapter } = installHelmStub(NOTHING_LIVE, [], { verseSearch: hits }, { book: 'Luke', ch: 19, data: LUKE_19 })
    render(<Harness />)
    resolveChapter()
    resolveSecondChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('luek 19 5')
    await waitFor(() => expect(resultRow('Luke 19:5')).toBeTruthy())
    fireEvent.keyDown(entry(), { key: 'Enter' })
    await waitFor(() => expect((entry() as HTMLInputElement).value).toBe('Luke 19:5'))
    expect(document.querySelector('[data-search-row]')).toBeNull()
  })

  it('words after a book are looked for in that book as well', async () => {
    const { resolveChapter, search } = installHelmStub(NOTHING_LIVE, [], {
      verseSearch: (q) =>
        q === 'haste'
          ? { hits: [{ book: 'Luke', chapter: 19, verse: 5, text: 'Zaccheus, make haste' }], total: 1 }
          : { hits: [{ book: 'Genesis', chapter: 19, verse: 22, text: 'Haste thee, escape thither, said Luke' }], total: 1 }
    })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())
    fireEvent.focus(entry())
    typeInEntry('luke haste')
    await waitFor(() => expect(screen.getByText('1 IN LUKE · KJV')).toBeTruthy())
    expect(search).toHaveBeenCalledWith('luke haste', 'kjv')
    expect(search).toHaveBeenCalledWith('haste', 'kjv', 'Luke')
    expect(screen.getByText('IN LUKE')).toBeTruthy()
    // Passages matched by name still lead; among the verses, the book's own come first.
    const verses = Array.from(document.querySelectorAll('[data-search-row]'))
      .filter((r) => r.querySelector('[data-row-meta]') === null)
      .map((r) => r.querySelector('[data-row-title]')?.textContent)
    expect(verses).toEqual(['Luke 19:5', 'Genesis 19:22'])
  })
})

describe('SermonMode: a bare number is a verse of the chapter on the rail', () => {
  const ghostText = (): string | undefined => (document.querySelector('[data-ghost-text]') as HTMLElement | null)?.textContent?.trim()
  const land = async (): Promise<ReturnType<typeof installHelmStub>> => {
    const stub = installHelmStub()
    render(<Harness />)
    stub.resolveChapter()
    await waitFor(() => expect(screen.getByText('And God said, Let there be light')).toBeTruthy())
    fireEvent.focus(entry())
    return stub
  }

  it('the ghost says where the number leads, and Shift+Enter takes that verse', async () => {
    const { take, goLive, search } = await land()
    typeInEntry('3')
    await waitFor(() => expect(ghostText()).toBe('→ Genesis 1:3'))
    fireEvent.keyDown(entry(), { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(take).toHaveBeenCalled())
    expect(take.mock.calls[0][0]).toBe('scr:Genesis:1:3')
    expect(goLive).not.toHaveBeenCalled()
    expect((entry() as HTMLInputElement).value).toBe('')
    expect(search).not.toHaveBeenCalled()
  })

  it('Enter files the verse the number names', async () => {
    const { add } = await land()
    typeInEntry('2-4')
    await waitFor(() => expect(ghostText()).toBe('→ Genesis 1:2–4'))
    fireEvent.keyDown(entry(), { key: 'Enter' })
    await waitFor(() => expect(add).toHaveBeenCalledWith({ book: 'Genesis', ch: 1, from: 2, to: 4 }))
  })

  it('Tab turns the number into the whole reference in the entry', async () => {
    await land()
    typeInEntry('3')
    await waitFor(() => expect(ghostText()).toBe('→ Genesis 1:3'))
    fireEvent.keyDown(entry(), { key: 'Tab' })
    await waitFor(() => expect((entry() as HTMLInputElement).value).toBe('Genesis 1:3'))
    expect(ghostText()).toBeUndefined()
  })

  it('a number that goes on to be a numbered book is that book, not a verse', async () => {
    await land()
    typeInEntry('1')
    await waitFor(() => expect(ghostText()).toBe('→ Genesis 1:1'))
    typeInEntry(' jo')
    await waitFor(() => expect(ghostText()).toBe('hn'))
  })
})

describe('SermonMode: a schedule click while scripture is live queues it (decision 3)', () => {
  const TWO: ScriptureReading[] = [
    { id: 'r1', book: 'Genesis', ch: 1, from: 1, to: 1 },
    { id: 'r2', book: 'Genesis', ch: 1, from: 3, to: 3 }
  ]
  // The hero and on-deck strip echo the same references, so address rows by their marker.
  const ROW_ID: Record<string, string> = { 'Genesis 1:1': 'r1', 'Genesis 1:3': 'r2' }
  const rowButton = (title: string): HTMLElement =>
    document.querySelector(`[data-schedule-row="${ROW_ID[title]}"]`) as HTMLElement

  it('a single click queues the reading and leaves the screen and the hero alone', async () => {
    const { show, take, resolveChapter } = installHelmStub(GEN_1_1_LIVE, TWO)
    render(<Harness />)
    resolveChapter()
    await awaitCuedLive('scripture')
    await settleAndClear(show, 'scr:Genesis:1:1', expect.anything())

    fireEvent.click(rowButton('Genesis 1:3'))

    expect(within(rowButton('Genesis 1:3')).getByText('QUEUED')).toBeTruthy()
    expect(within(rowButton('Genesis 1:1')).getByText('LIVE')).toBeTruthy()
    await act(async () => {})
    expect(show).not.toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything())
    expect(take).not.toHaveBeenCalled()
    expect(screen.getAllByText('Genesis 1:1')).toHaveLength(3) // row, header and slide: the hero stayed on the live verse
  })

  it('clicking the queued row again clears it; clicking the live reading clears it too', async () => {
    const { resolveChapter } = installHelmStub(GEN_1_1_LIVE, TWO)
    render(<Harness />)
    resolveChapter()
    await awaitCuedLive('scripture')

    fireEvent.click(rowButton('Genesis 1:3'))
    fireEvent.click(rowButton('Genesis 1:3'))
    expect(screen.queryByText('QUEUED')).toBeNull()

    fireEvent.click(rowButton('Genesis 1:3'))
    fireEvent.click(rowButton('Genesis 1:1'))
    expect(screen.queryByText('QUEUED')).toBeNull()
  })

  it('a double click while live takes the reading and clears the queue', async () => {
    const { take, resolveChapter } = installHelmStub(GEN_1_1_LIVE, TWO)
    render(<Harness />)
    resolveChapter()
    await awaitCuedLive('scripture')

    // jsdom's doubleClick dispatches only 'dblclick'; a real one lands a click first.
    fireEvent.click(rowButton('Genesis 1:3'))
    fireEvent.doubleClick(rowButton('Genesis 1:3'))

    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything()))
    expect(screen.queryByText('QUEUED')).toBeNull()
  })

  it('the reading hotkey queues while live, exactly like a click', async () => {
    const { show, resolveChapter } = installHelmStub(GEN_1_1_LIVE, TWO)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await awaitCuedLive('scripture')
    await settleAndClear(show, 'scr:Genesis:1:1', expect.anything())

    act(() => keyHandlerRef.current?.onAction?.({ id: 'item.jump', digit: 2 }))

    expect(within(rowButton('Genesis 1:3')).getByText('QUEUED')).toBeTruthy()
    await act(async () => {})
    expect(show).not.toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything())
  })

  it('while nothing is live a click still moves the cursor (unchanged)', async () => {
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, TWO)
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getAllByText('Genesis 1:1')).toHaveLength(3))

    fireEvent.click(rowButton('Genesis 1:3'))

    await waitFor(() => expect(screen.getAllByText('Genesis 1:3')).toHaveLength(3))
    expect(screen.queryByText('QUEUED')).toBeNull()
  })

  it('Go live takes the queued reading, and its tooltip names it', async () => {
    const { take, resolveChapter } = installHelmStub(GEN_1_1_LIVE, TWO)
    render(<Harness />)
    resolveChapter()
    await awaitCuedLive('scripture')

    fireEvent.click(rowButton('Genesis 1:3'))
    const primary = within(trackPanel('scripture')).getByRole('button', { name: /Go live/ }) as HTMLButtonElement
    expect(primary.disabled).toBe(false)
    expect(primary.title).toBe('Go live with Genesis 1:3')
    fireEvent.click(primary)

    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything()))
  })

  it('Enter takes the queued reading too', async () => {
    const { take, resolveChapter } = installHelmStub(GEN_1_1_LIVE, TWO)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await awaitCuedLive('scripture')

    fireEvent.click(rowButton('Genesis 1:3'))
    act(() => keyHandlerRef.current?.onGoLive())

    await waitFor(() => expect(take).toHaveBeenCalledWith('scr:Genesis:1:3', expect.anything()))
  })

  it('Escape clears the queue before it touches the screen', async () => {
    const { setOutput, resolveChapter } = installHelmStub(GEN_1_1_LIVE, TWO)
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await awaitCuedLive('scripture')

    fireEvent.click(rowButton('Genesis 1:3'))
    let handled: boolean | undefined
    act(() => {
      handled = keyHandlerRef.current?.onEscape()
    })
    expect(handled).toBe(true)
    expect(screen.queryByText('QUEUED')).toBeNull()
    expect(setOutput).not.toHaveBeenCalled()
  })

  it('taking the screen down turns the queued reading into the cursor', async () => {
    const { resolveChapter, pushState } = installHelmStub(GEN_1_1_LIVE, TWO)
    render(<Harness />)
    resolveChapter()
    await awaitCuedLive('scripture')

    fireEvent.click(rowButton('Genesis 1:3'))
    pushState(NOTHING_LIVE)

    await waitFor(() => expect(screen.getAllByText('Genesis 1:3')).toHaveLength(3)) // row + hero
    expect(screen.queryByText('QUEUED')).toBeNull()
  })

  it('waits to pin a newly cued reading until the Scripture rail is visible again', async () => {
    const { resolveChapter, pushState } = installHelmStub(GEN_1_1_LIVE, TWO)
    render(<Harness />)
    resolveChapter()
    await awaitCuedLive('scripture')
    const verse = screen.getByText('Verse 3').closest('button')!
    const scroll = vi.fn()
    verse.scrollIntoView = scroll

    fireEvent.click(rowButton('Genesis 1:3'))
    // While live the rail can already show the queued verse in this chapter.
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'start' })
    clickTab('Message')
    pushState(NOTHING_LIVE)
    await act(async () => {})
    expect(scroll).toHaveBeenCalledTimes(1)
    clickTab('Scripture')
    expect(scroll).toHaveBeenCalledTimes(2)
    expect(scroll).toHaveBeenLastCalledWith({ block: 'start' })
  })

  it('another page taking the screen drops the queue without moving the cursor', async () => {
    const { resolveChapter, pushState } = installHelmStub(GEN_1_1_LIVE, TWO)
    render(<Harness />)
    resolveChapter()
    await awaitCuedLive('scripture')

    fireEvent.click(rowButton('Genesis 1:3'))
    pushState({ ...GEN_1_1_LIVE, liveKey: 'song:s1:0', liveSnap: { kind: 'lyrics', label: 'x', lines: ['x'] } })
    pushState(GEN_1_1_LIVE)

    expect(screen.queryByText('QUEUED')).toBeNull()
    expect(screen.getAllByText('Genesis 1:1')).toHaveLength(3)
  })
})

describe('SermonMode: a quote row in the tape on screen only queues (2026-10-12 default)', () => {
  const QS: QuoteScheduleItem[] = [
    { id: 'q0', msgId: 'm1', ord: 0, label: '1', tapeNo: '47-0412', title: 'Faith Is The Substance' },
    { id: 'q1', msgId: 'm1', ord: 1, label: '2', tapeNo: '47-0412', title: 'Faith Is The Substance' }
  ]
  const M1_LIVE: PresentationState = {
    output: 'live',
    liveKey: 'msg:m1:0',
    liveSnap: { kind: 'quote', text: 'First paragraph' },
    cuedKey: 'msg:m1:0',
    cuedSnap: null
  }
  const quoteRow = (id: string): HTMLButtonElement =>
    document.querySelector(`[data-quote-row="${id}"]`) as HTMLButtonElement
  const setup = async (
    keyHandlerRef?: ModeKeyHandlerRef
  ): Promise<ReturnType<typeof installHelmStub>> => {
    const stub = installHelmStub(M1_LIVE, [], { tape: TAPE, quoteSchedule: QS })
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    stub.resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await waitFor(() => expect(quoteRow('q1')).toBeTruthy())
    await awaitCuedLive('message')
    return stub
  }

  it('a single click queues the quote and leaves the screen alone', async () => {
    const { cue, take, goLive } = await setup()
    await settleAndClear(cue, 'msg:m1:0', expect.anything())

    fireEvent.click(quoteRow('q1'))

    expect(within(quoteRow('q1')).getByText('QUEUED')).toBeTruthy()
    expect(within(quoteRow('q0')).getByText('LIVE')).toBeTruthy()
    await act(async () => {})
    expect(cue).not.toHaveBeenCalled()
    expect(take).not.toHaveBeenCalled()
    expect(goLive).not.toHaveBeenCalled()
  })

  it('clicking the queued quote again, or the live one, clears the queue', async () => {
    await setup()
    fireEvent.click(quoteRow('q1'))
    fireEvent.click(quoteRow('q1'))
    expect(screen.queryByText('QUEUED')).toBeNull()

    fireEvent.click(quoteRow('q1'))
    fireEvent.click(quoteRow('q0'))
    expect(screen.queryByText('QUEUED')).toBeNull()
  })

  it('Go live names the queued quote and takes it; so does Enter', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { take } = await setup(keyHandlerRef)
    fireEvent.click(quoteRow('q1'))

    const primary = within(trackPanel('message')).getByRole('button', { name: /Go live/ }) as HTMLButtonElement
    expect(primary.disabled).toBe(false)
    expect(primary.title).toBe('Go live with Tape 47-0412 · ¶2')
    act(() => keyHandlerRef.current?.onGoLive())

    await waitFor(() => expect(take).toHaveBeenCalledWith('msg:m1:1', expect.anything()))
    expect(screen.queryByText('QUEUED')).toBeNull()
  })

  it('a double click takes the quote straight away', async () => {
    const { take } = await setup()
    fireEvent.click(quoteRow('q1'))
    fireEvent.doubleClick(quoteRow('q1'))
    await waitFor(() => expect(take).toHaveBeenCalledWith('msg:m1:1', expect.anything()))
  })

  it('Escape clears the queue before it touches the screen', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { setOutput } = await setup(keyHandlerRef)
    fireEvent.click(quoteRow('q1'))

    let handled: boolean | undefined
    act(() => {
      handled = keyHandlerRef.current?.onEscape()
    })
    expect(handled).toBe(true)
    expect(screen.queryByText('QUEUED')).toBeNull()
    expect(setOutput).not.toHaveBeenCalled()
  })

  it('taking the screen down turns the queued quote into the cue', async () => {
    const { cue, pushState } = await setup()
    fireEvent.click(quoteRow('q1'))
    pushState({ ...M1_LIVE, output: 'black' })

    await waitFor(() => expect(cue).toHaveBeenCalledWith('msg:m1:1', expect.anything()))
    expect(screen.queryByText('QUEUED')).toBeNull()
  })
})

describe('SermonMode: Message paragraph ranges', () => {
  const tape: Message = {
    ...TAPE,
    paragraphs: Array.from({ length: 31 }, (_, ord) => ({
      ord, label: String(ord + 1), text: `Paragraph ${ord + 1}.`
    }))
  }
  const range: QuoteScheduleItem = {
    id: 'range', msgId: tape.id, tapeNo: tape.tapeNo, title: tape.title, ord: 19, endOrd: 29, label: '20–30'
  }
  const single = { ...range, id: 'single', endOrd: undefined, label: '20' }
  const adjacent = { ...single, id: 'adjacent', ord: 30, label: '31' }
  const firstLive: PresentationState = {
    ...NOTHING_LIVE, output: 'live', liveKey: 'msg:m1:0', liveSnap: { kind: 'quote', text: 'Paragraph 1.' }
  }
  const para = (n: number): HTMLButtonElement => document.querySelector(`[data-ord="${n - 1}"]`)!
  const row = (): HTMLButtonElement => screen.getByText('¶20–30 · Tape 47-0412').closest('button')!
  const selected = (): number[] =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-ord][data-selected="true"]'), el => Number(el.dataset.ord) + 1)
  const setup = async (
    quoteSchedule: QuoteScheduleItem[] = [],
    pres = NOTHING_LIVE
  ): Promise<ReturnType<typeof installHelmStub> & { keys: ModeKeyHandlerRef }> => {
    const hit = { msgId: tape.id, tapeNo: tape.tapeNo, title: tape.title, ...tape.paragraphs[29] }
    const stub = installHelmStub(pres, [], { tape, quoteSchedule, search: { tapes: [], quotes: [hit] } })
    const keys: ModeKeyHandlerRef = { current: null }
    render(<Harness keyHandlerRef={keys} />)
    stub.resolveChapter()
    await screen.findByText('Verse 1')
    clickTab('Message')
    await settleAndClear(stub.cue, 'msg:m1:0', expect.anything())
    return { ...stub, keys }
  }

  it('pivots around the first click, files one row, and keeps the entire range planned after clearing the selection', async () => {
    const { quoteAdd, keys } = await setup()
    fireEvent.click(para(20))
    fireEvent.click(para(17), { shiftKey: true })
    expect(selected()).toEqual([17, 18, 19, 20])
    fireEvent.click(para(30), { shiftKey: true })
    expect(selected()).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30])
    const add = screen.getByRole('button', { name: '+ Add ¶20–30' }) as HTMLButtonElement
    fireEvent.click(add)
    expect(quoteAdd).toHaveBeenCalledExactlyOnceWith('m1', 19, null, 29)
    await waitFor(() => expect(add.disabled).toBe(true))
    expect(document.querySelectorAll('[data-quote-row]')).toHaveLength(1)
    expect(row()).toBeTruthy()
    act(() => keys.current?.onEscape())
    expect(selected()).toEqual([])
    expect(document.querySelectorAll('[data-ord][data-planned="true"]')).toHaveLength(11)
    expect(para(19).dataset.planned).toBe('false')
    expect(para(25).dataset.planned).toBe('true')
    expect(para(31).dataset.planned).toBe('false')
    expect((screen.getByRole('button', { name: '+ Add ¶20' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('pins jumps including repeat clicks, then follows steps through the range without restarting it', async () => {
    const { cue, keys, pushState } = await setup([range])
    const start = vi.fn()
    const next = vi.fn()
    para(20).scrollIntoView = start
    para(21).scrollIntoView = next
    fireEvent.click(row())
    expect(start).toHaveBeenCalledWith({ block: 'start' })
    act(() => keys.current?.onAction?.({ id: 'item.jump', digit: 1 }))
    expect(start).toHaveBeenCalledTimes(2)
    act(() => keys.current?.onArrow(1))
    expect(next).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })
    expect(cue).toHaveBeenLastCalledWith('msg:m1:20', expect.objectContaining({ text: 'Paragraph 21.' }))
    expect(within(row()).getByText('CUED')).toBeTruthy()
    expect(selected()).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30])
    pushState({ ...NOTHING_LIVE, output: 'live', liveKey: 'msg:m1:20' })
    expect(within(row()).getByText('LIVE')).toBeTruthy()
    fireEvent.click(row())
    expect(within(row()).queryByText('QUEUED')).toBeNull()
    expect(start).toHaveBeenCalledTimes(3)
    pushState({ ...NOTHING_LIVE, output: 'live', liveKey: 'msg:m1:30' })
    expect(within(row()).queryByText('LIVE')).toBeNull()
  })

  it('Shift-click leaves live output alone and Shift-double-click takes the start, even backwards', async () => {
    const { cue, take } = await setup([], { ...NOTHING_LIVE, output: 'live', liveKey: 'msg:m1:29' })
    fireEvent.click(para(30))
    await settleAndClear(cue, 'msg:m1:29', expect.anything())
    fireEvent.click(para(20), { shiftKey: true })
    fireEvent.click(para(20), { shiftKey: true })
    expect(cue).not.toHaveBeenCalled()
    expect(take).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '+ Add ¶20–30' })).toBeTruthy()
    fireEvent.doubleClick(para(20), { shiftKey: true })
    expect(take).toHaveBeenCalledExactlyOnceWith('msg:m1:19', expect.objectContaining({ text: 'Paragraph 20.' }))
    expect(cue).toHaveBeenLastCalledWith('msg:m1:19', expect.anything())
  })

  it('Go live starts at the earlier endpoint and a plain click cancels the pending range', async () => {
    const { take } = await setup()
    fireEvent.click(para(30))
    fireEvent.click(para(20), { shiftKey: true })
    fireEvent.click(para(29))
    expect(selected()).toEqual([])
    fireEvent.click(para(20), { shiftKey: true })
    fireEvent.click(screen.getByTitle('Go live with Tape 47-0412 · ¶20–29'))
    expect(take).toHaveBeenCalledExactlyOnceWith('msg:m1:19', expect.objectContaining({ text: 'Paragraph 20.' }))
    expect(selected()).toEqual([])
  })

  it('queues a range independently of a single paragraph with the same start and takes it from Enter', async () => {
    const { keys, cue, take } = await setup([single, range], firstLive)
    fireEvent.click(screen.getByText('¶20 · Tape 47-0412'))
    fireEvent.click(row())
    expect(within(row()).getByText('QUEUED')).toBeTruthy()
    expect(screen.getAllByText('QUEUED')).toHaveLength(1)
    expect(cue).not.toHaveBeenCalled()
    act(() => keys.current?.onGoLive())
    expect(take).toHaveBeenCalledExactlyOnceWith('msg:m1:19', expect.objectContaining({ text: 'Paragraph 20.' }))
  })

  it.each(['Delete', 'Clear all'])('%s disarms a queued range immediately and Undo does not rearm it', async (action) => {
    const { keys, take, goLive, cue } = await setup([single, range], firstLive)
    fireEvent.click(row())
    expect(within(row()).getByText('QUEUED')).toBeTruthy()
    if (action === 'Delete') act(() => keys.current?.onDelete?.())
    else fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(screen.queryByText('¶20–30 · Tape 47-0412')).toBeNull()
    expect(document.querySelectorAll('[data-quote-row]')).toHaveLength(action === 'Delete' ? 1 : 0)
    act(() => keys.current?.onGoLive())
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await screen.findByText('¶20–30 · Tape 47-0412')
    expect(screen.queryByText('QUEUED')).toBeNull()
    act(() => keys.current?.onGoLive())
    expect(take).not.toHaveBeenCalled()
    expect(goLive).not.toHaveBeenCalled()
    expect(cue).not.toHaveBeenCalled()
  })

  const queueSearchHit = async (): Promise<void> => {
    fireEvent.change(searchBox(), { target: { value: 'paragraph 30' } })
    fireEvent.click(await screen.findByText('Faith Is The Substance — ¶30'))
    expect(screen.getByText('QUEUED')).toBeTruthy()
  }

  it('clearing the schedule preserves a queue made from a search result', async () => {
    const { keys, take } = await setup([range], firstLive)
    await queueSearchHit()
    fireEvent.change(searchBox(), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    act(() => keys.current?.onGoLive())
    expect(take).toHaveBeenCalledExactlyOnceWith('msg:m1:29', expect.objectContaining({ text: 'Paragraph 30.' }))
  })

  it('Undo never revives a pending double-click on a deleted range from another tape', async () => {
    const other = { ...range, msgId: 'm2', tapeNo: '65-1204' }
    const { take, keys } = await setup([other], firstLive)
    let resolve!: (message: Message) => void
    const load = new Promise<Message>((done) => { resolve = done })
    const get = vi.spyOn(window.helm.message, 'get').mockReturnValue(load)
    try {
      const target = screen.getByText('¶20–30 · Tape 65-1204').closest('button')!
      fireEvent.click(target)
      fireEvent.click(target)
      fireEvent.doubleClick(target)
      expect(get).toHaveBeenCalledWith('m2')
      act(() => keys.current?.onDelete?.())
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      await screen.findByText('¶20–30 · Tape 65-1204')
      await act(async () => resolve({ ...tape, id: 'm2', tapeNo: '65-1204' }))
      act(() => keys.current?.onGoLive())
      expect(take).not.toHaveBeenCalled()
      expect(screen.queryByText('QUEUED')).toBeNull()
    } finally {
      get.mockRestore()
    }
  })

  it.each([false, true])('deleting a replacement queue never revives the prior tape (take pending: %s)', async (pending) => {
    const other = { ...range, id: 'other', msgId: 'm2', tapeNo: '65-1204' }
    const { keys, take, goLive } = await setup([range, other], { ...firstLive, liveKey: 'msg:m2:0' })
    fireEvent.click(row())
    expect(within(row()).getByText('QUEUED')).toBeTruthy()
    const replacement = screen.getByText('¶20–30 · Tape 65-1204').closest('button')!
    fireEvent.click(replacement)
    expect(within(replacement).getByText('QUEUED')).toBeTruthy()
    expect(screen.getAllByText('QUEUED')).toHaveLength(1)

    let resolve!: (message: Message) => void
    const load = new Promise<Message>((done) => { resolve = done })
    const get = vi.spyOn(window.helm.message, 'get').mockReturnValue(load)
    try {
      if (pending) {
        act(() => keys.current?.onGoLive())
        expect(get).toHaveBeenCalledWith('m2')
      }
      act(() => keys.current?.onDelete?.())
      expect(screen.queryByText('QUEUED')).toBeNull()
      act(() => keys.current?.onGoLive())
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      await screen.findByText('¶20–30 · Tape 65-1204')
      await act(async () => resolve({ ...tape, id: 'm2', tapeNo: '65-1204' }))
      expect(screen.queryByText('QUEUED')).toBeNull()
      act(() => keys.current?.onGoLive())
      expect(take).not.toHaveBeenCalled()
      expect(goLive).not.toHaveBeenCalled()
    } finally {
      get.mockRestore()
    }
  })

  it('disarms a deleted range with another tape live and accepts the next scheduled cue', async () => {
    const { keys, take, goLive } = await setup([range, adjacent], { ...firstLive, liveKey: 'msg:m2:0' })
    fireEvent.click(row())
    expect(within(row()).getByText('QUEUED')).toBeTruthy()
    act(() => keys.current?.onDelete?.())
    expect(screen.queryByText('¶20–30 · Tape 47-0412')).toBeNull()
    act(() => keys.current?.onGoLive())
    expect(take).not.toHaveBeenCalled()
    expect(goLive).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('¶31 · Tape 47-0412'))
    act(() => keys.current?.onGoLive())
    expect([...take.mock.calls, ...goLive.mock.calls]).toEqual([
      ['msg:m1:30', expect.objectContaining({ text: 'Paragraph 31.' })]
    ])
  })

  it('highlights only the queued range among adjacent planned paragraphs while the live cursor stays put', async () => {
    const { cue, take } = await setup([range, adjacent], firstLive)
    fireEvent.click(row())
    expect(para(31).dataset.planned).toBe('true')
    expect(selected()).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30])
    expect(within(para(1)).getByText('LIVE')).toBeTruthy()
    expect(cue).not.toHaveBeenCalled()
    expect(take).not.toHaveBeenCalled()
    fireEvent.click(row())
    expect(selected()).toEqual([])
  })

  it('Shift-click pivots around a queued search hit and Shift-double-click takes the earlier endpoint', async () => {
    const { cue, take } = await setup([], firstLive)
    await queueSearchHit()
    fireEvent.click(para(20), { shiftKey: true })
    expect(screen.getByRole('button', { name: '+ Add ¶20–30' })).toBeTruthy()
    fireEvent.click(para(27), { shiftKey: true })
    fireEvent.click(para(27), { shiftKey: true })
    expect(selected()).toEqual([27, 28, 29, 30])
    expect(cue).not.toHaveBeenCalled()
    expect(take).not.toHaveBeenCalled()
    fireEvent.doubleClick(para(27), { shiftKey: true })
    expect(take).toHaveBeenCalledExactlyOnceWith('msg:m1:26', expect.objectContaining({ text: 'Paragraph 27.' }))
  })

  it('Shift-click extends a queued schedule paragraph and Enter takes the range from its start', async () => {
    const { keys, cue, take } = await setup([single], firstLive)
    fireEvent.click(screen.getByText('¶20 · Tape 47-0412'))
    fireEvent.click(para(17), { shiftKey: true })
    expect(selected()).toEqual([17, 18, 19, 20])
    fireEvent.click(para(30), { shiftKey: true })
    expect(screen.getByRole('button', { name: '+ Add ¶20–30' })).toBeTruthy()
    expect(cue).not.toHaveBeenCalled()
    expect(take).not.toHaveBeenCalled()
    act(() => keys.current?.onGoLive())
    expect(take).toHaveBeenCalledExactlyOnceWith('msg:m1:19', expect.objectContaining({ text: 'Paragraph 20.' }))
  })

  it('shows one QUEUED badge across overlapping rows when another tape is live', async () => {
    const overlap = { ...range, id: 'overlap', ord: 24, endOrd: 30, label: '25–31' }
    await setup([single, range, overlap], { ...firstLive, liveKey: 'msg:m2:0' })
    for (const label of ['20–30', '20', '25–31']) {
      const button = screen.getByText(`¶${label} · Tape 47-0412`).closest('button')!
      fireEvent.click(button)
      expect(within(button).getByText('QUEUED')).toBeTruthy()
      expect(screen.getAllByText('QUEUED')).toHaveLength(1)
    }
  })
})

describe('SermonMode: showing part of a quote', () => {
  const LONG_TAPE: Message = {
    ...TAPE,
    paragraphs: [
      { ord: 0, label: '1', text: 'Faith is the substance. It is the evidence. Do you believe it?' },
      { ord: 1, label: '2', text: 'Second paragraph' }
    ]
  }
  const sentence = (i: number): HTMLElement => document.querySelector(`[data-sentence="${i}"]`) as HTMLElement
  const lastCueText = (cue: ReturnType<typeof vi.fn>): string | undefined =>
    (cue.mock.calls.at(-1)?.[1] as Slide | undefined)?.text
  const setup = async (
    pres: PresentationState = NOTHING_LIVE,
    quoteSchedule: QuoteScheduleItem[] = []
  ): Promise<ReturnType<typeof installHelmStub>> => {
    const stub = installHelmStub(pres, [], { tape: LONG_TAPE, quoteSchedule })
    render(<Harness />)
    stub.resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await waitFor(() => expect(sentence(2)).toBeTruthy())
    return stub
  }

  it('a click on a sentence cues only that sentence, under the paragraph key', async () => {
    const { cue } = await setup()
    await settleAndClear(cue, 'msg:m1:0', expect.anything())

    fireEvent.click(sentence(1))

    await waitFor(() => expect(cue).toHaveBeenCalledWith('msg:m1:0', expect.anything()))
    expect(lastCueText(cue)).toBe('It is the evidence.')
    expect(sentence(1).getAttribute('data-in-part')).toBe('true')
    expect(sentence(0).getAttribute('data-in-part')).toBeNull()
  })

  it('Shift-click ranges from the last plain click, and Whole paragraph clears the part', async () => {
    const { cue } = await setup()
    await settleAndClear(cue, 'msg:m1:0', expect.anything())
    const whole = screen.getByRole('button', { name: 'Whole paragraph' }) as HTMLButtonElement
    expect(whole.disabled).toBe(true)

    fireEvent.click(sentence(2))
    fireEvent.click(sentence(1), { shiftKey: true })
    await waitFor(() => expect(lastCueText(cue)).toBe('It is the evidence. Do you believe it?'))
    expect(whole.disabled).toBe(false)

    fireEvent.click(whole)
    await waitFor(() => expect(lastCueText(cue)).toBe(LONG_TAPE.paragraphs[0].text))
    expect(whole.disabled).toBe(true)
  })

  it('double-click takes just that sentence live', async () => {
    const { take } = await setup()

    fireEvent.click(sentence(0))
    fireEvent.click(sentence(0))
    fireEvent.doubleClick(sentence(0))

    expect(take).toHaveBeenCalledTimes(1)
    expect(take.mock.calls[0][0]).toBe('msg:m1:0')
    expect((take.mock.calls[0][1] as Slide).text).toBe('Faith is the substance.')
  })

  it('stepping to another paragraph drops the part', async () => {
    const { cue } = await setup()
    fireEvent.click(sentence(1))
    await waitFor(() => expect(lastCueText(cue)).toBe('It is the evidence.'))

    fireEvent.click(screen.getByRole('button', { name: /Next/ }))
    await waitFor(() => expect(lastCueText(cue)).toBe('Second paragraph'))
    fireEvent.click(screen.getByRole('button', { name: /Previous/ }))
    await waitFor(() => expect(lastCueText(cue)).toBe(LONG_TAPE.paragraphs[0].text))
  })

  it('+ Add files the part, and the filed row cues it again', async () => {
    const { cue, quoteAdd } = await setup()
    fireEvent.click(sentence(1))

    fireEvent.click(await screen.findByRole('button', { name: '+ Add ¶1 (part)' }))
    expect(quoteAdd).toHaveBeenCalledWith('m1', 0, { from: 1, to: 1 })
    const row = await screen.findByText('¶1 (part) · Faith Is The Substance')

    // Back to the whole paragraph: the chip offers it as a separate quote, and a click on
    // the filed row brings the excerpt back.
    fireEvent.click(screen.getByRole('button', { name: 'Whole paragraph' }))
    await waitFor(() => expect(lastCueText(cue)).toBe(LONG_TAPE.paragraphs[0].text))
    expect((screen.getByRole('button', { name: '+ Add ¶1' }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(row.closest('button') as HTMLElement)
    await waitFor(() => expect(lastCueText(cue)).toBe('It is the evidence.'))
  })

  it('a filed part of the paragraph on screen queues instead of changing the screen', async () => {
    const live: PresentationState = {
      output: 'live',
      liveKey: 'msg:m1:0',
      liveSnap: { kind: 'quote', text: LONG_TAPE.paragraphs[0].text },
      cuedKey: 'msg:m1:0',
      cuedSnap: null
    }
    const QS: QuoteScheduleItem[] = [
      { id: 'qp', msgId: 'm1', ord: 0, label: '1', tapeNo: '47-0412', title: 'Faith Is The Substance', part: { from: 1, to: 1 }, text: 'It is the evidence.' }
    ]
    const { cue, take } = await setup(live, QS)
    const row = (): HTMLElement => document.querySelector('[data-quote-row="qp"]') as HTMLElement
    await waitFor(() => expect(row()).toBeTruthy())
    await settleAndClear(cue, 'msg:m1:0', expect.anything())

    fireEvent.click(row())

    expect(within(row()).getByText('QUEUED')).toBeTruthy()
    await act(async () => {})
    expect(cue).not.toHaveBeenCalled()

    fireEvent.doubleClick(row())
    expect(take).toHaveBeenCalledTimes(1)
    expect((take.mock.calls[0][1] as Slide).text).toBe('It is the evidence.')
  })
})

describe('SermonMode: picking a part while the quote is on screen', () => {
  const LONG: Message = {
    ...TAPE,
    paragraphs: [{ ord: 0, label: '1', text: 'Faith is the substance. It is the evidence. Do you believe it?' }]
  }
  const LIVE: PresentationState = {
    output: 'live',
    liveKey: 'msg:m1:0',
    liveSnap: { kind: 'quote', text: LONG.paragraphs[0].text },
    cuedKey: 'msg:m1:0',
    cuedSnap: null
  }
  const sentence = (i: number): HTMLElement => document.querySelector(`[data-sentence="${i}"]`) as HTMLElement

  it('marks the pick and leaves the screen alone until Go live', async () => {
    const stub = installHelmStub(LIVE, [], { tape: LONG, quoteSchedule: [] })
    render(<Harness />)
    stub.resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await waitFor(() => expect(sentence(2)).toBeTruthy())
    await awaitCuedLive('message')
    await settleAndClear(stub.cue, 'msg:m1:0', expect.anything())

    fireEvent.click(sentence(1))
    fireEvent.click(sentence(2), { shiftKey: true })
    expect(sentence(1).getAttribute('data-pending')).toBe('true')
    expect(sentence(2).getAttribute('data-pending')).toBe('true')
    await act(async () => {})
    expect(stub.cue).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /Go live/ }))
    await waitFor(() => expect(stub.cue).toHaveBeenCalledWith('msg:m1:0', expect.anything()))
    expect((stub.cue.mock.calls.at(-1)?.[1] as Slide).text).toBe('It is the evidence. Do you believe it?')
    expect(sentence(1).getAttribute('data-pending')).toBeNull()
  })
})

describe('SermonMode: quote search from the keyboard', () => {
  const RESULTS = {
    tapes: [{ id: 'm1', tapeNo: '47-0412', title: 'Faith Is The Substance', date: '47-0412' }],
    quotes: [
      { msgId: 'm1', tapeNo: '47-0412', title: 'Faith Is The Substance', ord: 1, label: '2', text: 'Second paragraph' },
      { msgId: 'm1', tapeNo: '47-0412', title: 'Faith Is The Substance', ord: 2, label: '3', text: 'Third paragraph' }
    ]
  }

  it('blocks the prior reply when editing back to the same query, and recovers after a failed search', async () => {
    const { resolveChapter, cue, take } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search: RESULTS })
    render(<Harness />)
    resolveChapter()
    await screen.findByText('Verse 1')
    clickTab('Message')
    await settleAndClear(cue, 'msg:m1:0', expect.anything())
    await runSearch()
    const first = (await screen.findByText('Faith Is The Substance — ¶2', { selector: '[data-msg-result] div' })).closest('button') as HTMLButtonElement
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const search = vi.spyOn(window.helm.message, 'search').mockRejectedValueOnce(new Error('search unavailable'))
    try {
      fireEvent.change(searchBox(), { target: { value: 'faiths' } })
      fireEvent.change(searchBox(), { target: { value: 'faith' } })
      fireEvent.doubleClick(first)
      fireEvent.keyDown(searchBox(), { key: 'Enter', shiftKey: true })
      await screen.findByText(/Search unavailable/)
      expect(cue).not.toHaveBeenCalled()
      expect(take).not.toHaveBeenCalled()
      expect(document.querySelector('[data-msg-result]')).toBeNull()
      fireEvent.change(searchBox(), { target: { value: 'faiths' } })
      await screen.findByText('Faith Is The Substance — ¶2', { selector: '[data-msg-result] div' })
    } finally {
      error.mockRestore()
      search.mockRestore()
    }
  })

  it.each(['dialog', 'track', 'typing', 'next', 'changed text'])('cancels a late cross-tape take on %s', async (reason) => {
    const search = { tapes: [], quotes: [{ ...RESULTS.quotes[0], msgId: 'm2' }] }
    const { resolveChapter, cue, take } = installHelmStub({ ...NOTHING_LIVE, output: 'live', liveKey: 'msg:m2:0', liveSnap: { kind:'quote', text:'First paragraph' } }, [], { tape: TAPE, search })
    const view = render(<Harness />)
    resolveChapter()
    await screen.findByText('Verse 1')
    clickTab('Message')
    await settleAndClear(cue, 'msg:m1:0', expect.anything())
    await runSearch()
    await screen.findByText('Faith Is The Substance — ¶2', { selector: '[data-msg-result] div' })
    let resolve!: (m: Message) => void
    const loaded = new Promise<Message>((r) => { resolve = r })
    const get = vi.spyOn(window.helm.message, 'get').mockReturnValue(loaded)
    try {
      fireEvent.keyDown(searchBox(), { key: 'Enter', shiftKey: true })
      expect(get).toHaveBeenCalledWith('m2')
      if (reason === 'dialog') {
        view.rerender(<Harness appModalOpen />)
        fireEvent.keyDown(searchBox(), { key: 'Enter', shiftKey: true })
      } else if (reason === 'track') clickTab('Scripture')
      else if (reason === 'next') fireEvent.click(within(trackPanel('message')).getByTitle('Next paragraph'))
      else if (reason === 'typing') fireEvent.change(searchBox(), { target: { value: 'grace' } })
      await act(async () => resolve({ ...TAPE, id: 'm2', paragraphs: reason === 'changed text' ? TAPE.paragraphs.slice().reverse().map(p => ({...p,text:'Replaced'})) : TAPE.paragraphs }))
      expect(cue).not.toHaveBeenCalledWith('msg:m2:1', expect.anything())
      expect(take).not.toHaveBeenCalled()
    } finally {
      get.mockRestore()
    }
  })

  it.each([false, true])('does not take the old cue while another result loads (take=%s)', async (immediate) => {
    const search = { tapes: [], quotes: [{ ...RESULTS.quotes[0], msgId: 'm2' }] }
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { resolveChapter, cue, take, goLive } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, search })
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await screen.findByText('Verse 1')
    clickTab('Message')
    await settleAndClear(cue, 'msg:m1:0', expect.anything())
    await runSearch()
    const row = (await screen.findByText('Faith Is The Substance — ¶2', { selector: '[data-msg-result] div' })).closest('button')!
    let resolve!: (m: Message) => void
    const get = vi.spyOn(window.helm.message, 'get').mockReturnValue(new Promise<Message>(r => { resolve = r }))
    try {
      if (immediate) fireEvent.keyDown(searchBox(), { key: 'Enter', shiftKey: true })
      else fireEvent.click(row)
      act(() => keyHandlerRef.current?.onGoLive())
      expect(goLive).not.toHaveBeenCalled()
      expect(take).not.toHaveBeenCalled()
      await act(async () => resolve({ ...TAPE, id: 'm2' }))
      expect(cue).toHaveBeenCalledWith('msg:m2:1', expect.anything())
      if (immediate) expect(take).toHaveBeenCalledWith('msg:m2:1', expect.anything())
      else {
        act(() => keyHandlerRef.current?.onGoLive())
        expect(goLive).toHaveBeenCalledWith('msg:m2:1', expect.anything())
      }
    } finally {
      get.mockRestore()
    }
  })

  it('replaces an in-tape queue when scoping to a newly installed tape', async () => {
    const tape = { ...TAPE, id: 'm2', tapeNo: '65-1204', title: 'The Rapture' }
    const search = { ...RESULTS, tapes: [tape] }
    const keyHandlerRef: ModeKeyHandlerRef = { current: null }
    const { resolveChapter, cue, take, goLive } = installHelmStub(
      { ...NOTHING_LIVE, output: 'live', liveKey: 'msg:m1:0', liveSnap: { kind:'quote', text:'First paragraph' } },
      [], { tape: TAPE, search }
    )
    render(<Harness keyHandlerRef={keyHandlerRef} />)
    resolveChapter()
    await screen.findByText('Verse 1')
    clickTab('Message')
    await settleAndClear(cue, 'msg:m1:0', expect.anything())
    await runSearch()
    const row = (await screen.findByText('Faith Is The Substance — ¶2', { selector: '[data-msg-result] div' })).closest('button')!
    fireEvent.click(row)
    expect(within(row).getByText('QUEUED')).toBeTruthy()
    const get = vi.spyOn(window.helm.message, 'get').mockResolvedValue(tape)
    try {
      fireEvent.click(screen.getByText('The Rapture', { selector: '[data-msg-result] div' }))
      await waitFor(() => expect(cue).toHaveBeenCalledWith('msg:m2:0', expect.anything()))
      expect(screen.getByTitle(/65-1204 · The Rapture — click to search everything/)).toBeTruthy()
      act(() => keyHandlerRef.current?.onGoLive())
      expect(goLive).toHaveBeenCalledWith('msg:m2:0', expect.anything())
      expect(take).not.toHaveBeenCalled()
    } finally {
      get.mockRestore()
    }
  })

  it('arrows move the highlight, Enter cues the quote and Shift+Enter takes it', async () => {
    const { resolveChapter, cue, take } = installHelmStub(NOTHING_LIVE, [], { tape: TAPE, quoteSchedule: [], search: RESULTS })
    render(<Harness />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    const box = (await screen.findByPlaceholderText('Search tapes & quotes…')) as HTMLInputElement
    await settleAndClear(cue, 'msg:m1:0', expect.anything())

    fireEvent.change(box, { target: { value: 'paragraph' } })
    await waitFor(() => expect(document.querySelectorAll('[data-msg-result]').length).toBe(3))
    const highlighted = (): string | null | undefined =>
      document.querySelector('[data-highlighted]')?.getAttribute('data-msg-result')
    expect(highlighted()).toBe('1')

    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(highlighted()).toBe('2')
    // Browsing results never touches the cue or the screen.
    await act(async () => {})
    expect(cue).not.toHaveBeenCalled()

    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(cue).toHaveBeenCalledWith('msg:m1:2', expect.anything()))
    expect(take).not.toHaveBeenCalled()

    // Enter again on the quote that is now cued takes it live.
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(take).toHaveBeenCalledWith('msg:m1:2', expect.anything())

    fireEvent.keyDown(box, { key: 'ArrowUp' })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(take).toHaveBeenCalledWith('msg:m1:1', expect.anything())
  })
})

describe('SermonMode: a long paragraph goes up a screen at a time', () => {
  // Twelve 15-word sentences balance into three screens of 60 words each.
  const sentenceN = (n: number): string => `Sentence ${n} has enough words to test how a long paragraph splits across multiple screens.`
  const para = Array.from({ length: 12 }, (_, i) => sentenceN(i + 1)).join(' ')
  const screenText = (k: number): string => Array.from({ length: 4 }, (_, i) => sentenceN(k * 4 + i + 1)).join(' ')
  const SCREEN_TAPE: Message = {
    ...TAPE,
    paragraphs: [
      { ord: 0, label: '1', text: para },
      { ord: 1, label: '2', text: 'Second paragraph' }
    ]
  }
  it.each([false, true])('cues or queues the matched screen of the current paragraph (live=%s)', async (live) => {
    const result = {
      msgId: 'm1', tapeNo: TAPE.tapeNo, title: TAPE.title, ...SCREEN_TAPE.paragraphs[0],
      matchStart: para.indexOf('Sentence 11'), matchWords: ['sentence', '11']
    }
    const state: PresentationState = live ? {
      ...NOTHING_LIVE, output: 'live', liveKey: 'msg:m1:0', liveSnap: { kind: 'quote', text: screenText(0) }
    } : NOTHING_LIVE
    const { resolveChapter, cue, take } = installHelmStub(state, [], {
      tape: SCREEN_TAPE, search: { tapes: [], quotes: [result] }
    })
    render(<Harness />)
    resolveChapter()
    await screen.findByText('Verse 1')
    clickTab('Message')
    await settleAndClear(cue, 'msg:m1:0', expect.objectContaining({ text: screenText(0) }))
    fireEvent.change(searchBox(), { target: { value: 'sentnce 11' } })
    const row = (await screen.findByText('Faith Is The Substance — ¶1')).closest('button') as HTMLButtonElement
    expect(row.textContent).toContain('Sentence 11')
    expect(row.textContent).not.toContain('Sentence 1 has')
    fireEvent.keyDown(searchBox(), { key: 'Enter' })
    expect(take).not.toHaveBeenCalled()
    if (live) {
      expect(within(row).getByText('QUEUED')).toBeTruthy()
      expect(cue).not.toHaveBeenCalled()
    } else {
      await waitFor(() => expect(lastCue(cue)?.text).toBe(screenText(2)))
      expect(document.querySelector('[data-sentence="10"]')?.getAttribute('tabindex')).toBe('0')
    }
    fireEvent.keyDown(searchBox(), { key: 'Enter' })
    expect(take).toHaveBeenCalledWith('msg:m1:0', expect.objectContaining({ text: screenText(2) }))
    // Same-key takes are idempotent in main. It is the cue effect that moves
    // the live screen within its current paragraph.
    await waitFor(() => expect(lastCue(cue)?.text).toBe(screenText(2)))
  })
  const lastCue = (cue: ReturnType<typeof vi.fn>): Slide | undefined => cue.mock.calls.at(-1)?.[1] as Slide | undefined
  const setup = async (): Promise<ReturnType<typeof installHelmStub>> => {
    const stub = installHelmStub(NOTHING_LIVE, [], { tape: SCREEN_TAPE })
    render(<Harness />)
    stub.resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')
    await waitFor(() => expect(document.querySelector('[data-sentence="11"]')).toBeTruthy())
    return stub
  }

  it('cues the first screen, marked 1 of 3, and draws where the others start', async () => {
    const { cue } = await setup()
    await waitFor(() => expect(lastCue(cue)?.text).toBe(screenText(0)))
    expect(lastCue(cue)?.source).toMatch(/ · 1 of 3$/)
    const breaks = [...document.querySelectorAll('[data-screen-break]')].map((b) => b.textContent)
    expect(breaks).toEqual(['2 of 3', '3 of 3'])
  })

  it('Next steps through the screens and on to the next paragraph; Previous comes back to the last screen', async () => {
    const { cue } = await setup()
    const next = (): void => {
      fireEvent.click(within(trackPanel('message')).getByTitle('Next paragraph'))
    }
    const prev = (): void => {
      fireEvent.click(within(trackPanel('message')).getByTitle('Previous paragraph'))
    }
    await waitFor(() => expect(lastCue(cue)?.text).toBe(screenText(0)))

    next()
    await waitFor(() => expect(lastCue(cue)?.text).toBe(screenText(1)))
    expect(lastCue(cue)?.source).toMatch(/ · 2 of 3$/)
    next()
    await waitFor(() => expect(lastCue(cue)?.text).toBe(screenText(2)))
    next()
    await waitFor(() => expect(lastCue(cue)?.text).toBe('Second paragraph'))
    expect(lastCue(cue)?.source).not.toMatch(/ of /)

    prev()
    await waitFor(() => expect(lastCue(cue)?.text).toBe(screenText(2)))
    expect(lastCue(cue)?.source).toMatch(/ · 3 of 3$/)
  })

  it('Whole paragraph shows it all at once, and Next then moves by paragraph', async () => {
    const { cue } = await setup()
    await waitFor(() => expect(lastCue(cue)?.text).toBe(screenText(0)))

    fireEvent.click(screen.getByRole('button', { name: 'Whole paragraph' }))
    await waitFor(() => expect(lastCue(cue)?.text).toBe(para))
    expect(lastCue(cue)?.source).not.toMatch(/ of /)

    fireEvent.click(within(trackPanel('message')).getByTitle('Next paragraph'))
    await waitFor(() => expect(lastCue(cue)?.text).toBe('Second paragraph'))
  })

  it('+ Add files the whole paragraph, not the screen it is on', async () => {
    const { quoteAdd } = await setup()
    fireEvent.click(await screen.findByRole('button', { name: '+ Add ¶1' }))
    expect(quoteAdd).toHaveBeenCalledWith('m1', 0, null)
  })
})

describe('SermonMode: a control that sends the operator to Settings names its section', () => {
  it('the translation picker\'s Install… row opens Settings on Bibles', async () => {
    const onOpenSettings = vi.fn()
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [], { installed: false })
    render(<Harness onOpenSettings={onOpenSettings} />)
    resolveChapter()
    await waitFor(() => expect(entry()).toBeTruthy())

    fireEvent.click(within(trackPanel('scripture')).getByTitle('Choose translations'))
    fireEvent.click(await screen.findByText('Install…'))
    expect(onOpenSettings.mock.calls).toEqual([['bibles']])
    expect(screen.queryByText('TRANSLATIONS')).toBeNull()
  })

  it('the Message rail\'s + Import opens Settings on Message, and never hands it the click', async () => {
    const onOpenSettings = vi.fn()
    const { resolveChapter } = installHelmStub(NOTHING_LIVE, [])
    render(<Harness onOpenSettings={onOpenSettings} />)
    resolveChapter()
    await waitFor(() => expect(screen.getByText('Verse 1')).toBeTruthy())
    clickTab('Message')

    fireEvent.click(within(trackPanel('message')).getByRole('button', { name: '+ Import' }))
    expect(onOpenSettings.mock.calls).toEqual([['message']])
  })
})
