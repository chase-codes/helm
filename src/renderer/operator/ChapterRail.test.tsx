// @vitest-environment jsdom
import type { JSX } from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChapterRail, type ChapterRailProps } from './ChapterRail'
import { themeFor } from '../../shared/theme'
import { railHint } from './railHints'

// This project's vitest config does not set `globals: true`, so
// @testing-library/react's auto afterEach(cleanup) never registers; without
// this, DOM from one test leaks into the next.
afterEach(cleanup)

const baseProps = {
  theme: themeFor('classic', 'dark'),
  dark: true,
  width: 330,
  book: 'James',
  ch: 1,
  verseCount: 5,
  plannedSet: new Set<number>(),
  cuedV: 1,
  isVerseLive: () => false,
  previewOf: (v: number) => `verse ${v} text`,
  selectedRange: { from: 2, to: 4 } as { from: number; to: number } | null,
  onSelectVerse: vi.fn(),
  onActivate: vi.fn()
}

describe('ChapterRail', () => {
  it('marks verses inside selectedRange as selected', () => {
    render(<ChapterRail {...baseProps} />)
    const selected = document.querySelectorAll('[data-selected="true"]')
    expect(selected.length).toBe(3) // verses 2,3,4
  })

  it('fires onSelectVerse with the shift flag', () => {
    const onSelectVerse = vi.fn()
    render(<ChapterRail {...baseProps} onSelectVerse={onSelectVerse} />)
    const v3 = screen.getByText('verse 3 text').closest('button') as HTMLButtonElement
    fireEvent.click(v3, { shiftKey: true })
    expect(onSelectVerse).toHaveBeenCalledWith(3, true)
  })

  it('scales verse preview text with the panel width, like the songs section rail', () => {
    // width/24 clamped to 13–26px — the SectionRail formula, copied verbatim.
    render(<ChapterRail {...baseProps} width={240} />)
    let el = screen.getByText('verse 3 text') as HTMLElement
    expect(el.style.fontSize).toBe('13px') // 240/24 = 10 → floor 13
    cleanup()
    render(<ChapterRail {...baseProps} width={480} />)
    el = screen.getByText('verse 3 text') as HTMLElement
    expect(el.style.fontSize).toBe('20px') // 480/24 = 20, past the old 18px stop
    cleanup()
    render(<ChapterRail {...baseProps} width={360} />)
    el = screen.getByText('verse 3 text') as HTMLElement
    expect(el.style.fontSize).toBe('15px') // 360/24 = 15, within band
  })

  it('fires onActivate with the shift flag on double-click', () => {
    const onActivate = vi.fn()
    render(<ChapterRail {...baseProps} onActivate={onActivate} />)
    fireEvent.doubleClick(screen.getByText('Verse 3'), { shiftKey: true })
    expect(onActivate).toHaveBeenCalledWith(3, true)
  })

  it('leaves single-click reporting untouched', () => {
    const onSelectVerse = vi.fn()
    const onActivate = vi.fn()
    render(<ChapterRail {...baseProps} onSelectVerse={onSelectVerse} onActivate={onActivate} />)
    fireEvent.click(screen.getByText('Verse 3'))
    expect(onSelectVerse).toHaveBeenCalledWith(3, false)
    expect(onActivate).not.toHaveBeenCalled()
  })

  it('explains its gestures in the shared rail sentence, with the range clause', () => {
    render(<ChapterRail {...baseProps} verseCount={3} />)
    expect(screen.getByText(railHint('verse', { range: 'build a range' }))).toBeTruthy()
  })

  it('gives a long chapter the room: the hint stays in the heading tooltip', () => {
    render(<ChapterRail {...baseProps} />)
    expect(document.querySelector('[data-rail-hint]')).toBeNull()
    expect(screen.getByTitle(railHint('verse', { range: 'build a range' }))).toBeTruthy()
  })
})

// Renders a ChapterRail with baseProps plus overrides — extends the file's own default
// fixture rather than inventing a second one, so these cases exercise the same shape as
// the tests above.
const rail = (overrides: Partial<ChapterRailProps> = {}): JSX.Element => (
  <ChapterRail {...baseProps} {...overrides} />
)

describe('ChapterRail scrollRequest', () => {
  it('makes room to pin a late verse and preserves the position while stepping', () => {
    const { rerender } = render(rail({ selectedRange: null }))
    const penultimate = screen.getByText('Verse 4').closest('button')!
    const last = screen.getByText('Verse 5').closest('button')!
    const list = last.parentElement!
    Object.defineProperty(list, 'clientHeight', { value: 400 })
    vi.spyOn(penultimate, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 360, 300, 80))
    vi.spyOn(last, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 448, 300, 80))
    const scroll = vi.fn()
    penultimate.scrollIntoView = scroll
    const jump = (v: number, align: 'start' | 'nearest', nonce: number): void =>
      rerender(rail({ selectedRange: null, scrollRequest: { v, align, nonce } }))

    jump(4, 'start', 1)
    expect(scroll).toHaveBeenCalledWith({ block: 'start' })
    // 400px viewport less the two rows, their gap and the existing bottom padding.
    expect(last.style.getPropertyValue('--rail-tail')).toBe('218px')
    jump(5, 'nearest', 2)
    expect(last.style.getPropertyValue('--rail-tail')).toBe('218px')
    jump(5, 'start', 3)
    expect(last.style.getPropertyValue('--rail-tail')).toBe('306px')
    jump(2, 'start', 4)
    expect(last.style.getPropertyValue('--rail-tail')).toBe('')
  })

  it('reveals a typed verse that was selected before the rows arrived', () => {
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    const { rerender } = render(rail({ verseCount: 1 }))
    expect(spy).not.toHaveBeenCalled()
    rerender(rail({ verseCount: 5 }))
    expect(spy).toHaveBeenCalledWith({ block: 'nearest' })
    expect(spy.mock.contexts[0]).toBe(screen.getByText('Verse 2').closest('button'))
  })

  it('scrolls the requested verse with the requested alignment', () => {
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    render(rail({ verseCount: 10, scrollRequest: { v: 4, align: 'start', nonce: 1 } }))
    expect(spy).toHaveBeenCalledWith({ block: 'start' })
  })

  it('re-applies the same request when the chapter rows arrive (verseCount change)', () => {
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    const { rerender } = render(rail({ verseCount: 1, scrollRequest: { v: 4, align: 'start', nonce: 1 } }))
    spy.mockClear()
    rerender(rail({ verseCount: 10, scrollRequest: { v: 4, align: 'start', nonce: 1 } }))
    expect(spy).toHaveBeenCalledWith({ block: 'start' })
  })

  it('does not scroll again on unrelated re-renders with an unchanged nonce', () => {
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    const { rerender } = render(rail({ verseCount: 10, scrollRequest: { v: 4, align: 'nearest', nonce: 1 } }))
    spy.mockClear()
    rerender(rail({ verseCount: 10, scrollRequest: { v: 4, align: 'nearest', nonce: 1 } }))
    expect(spy).not.toHaveBeenCalled()
  })

  it('reports onScrollConsumed only once the target row is actually found', () => {
    Element.prototype.scrollIntoView = vi.fn()
    const onScrollConsumed = vi.fn()
    // verseCount 1: verse 4's row doesn't exist yet (cross-chapter jump, rows not landed) —
    // the request must NOT be reported consumed, or the verseCount re-apply below would
    // never get a chance to fire it for real.
    const { rerender } = render(
      rail({ verseCount: 1, scrollRequest: { v: 4, align: 'start', nonce: 1 }, onScrollConsumed })
    )
    expect(onScrollConsumed).not.toHaveBeenCalled()

    // Rows land — same nonce, new verseCount — NOW the row exists and gets scrolled.
    rerender(rail({ verseCount: 10, scrollRequest: { v: 4, align: 'start', nonce: 1 }, onScrollConsumed }))
    expect(onScrollConsumed).toHaveBeenCalledWith(1)
  })

  it('tints rows with the active family\'s scripture colour, not a baked-in blue (#91)', () => {
    // Grove's scripture token is #7fa9e8; Classic dark's is #6f9cf0. Before the ladder was
    // derived, both families rendered the Classic value because the rgba() was literal.
    const grove = themeFor('grove', 'dark')
    render(<ChapterRail {...baseProps} theme={grove} isVerseLive={(v) => v === 3} />)
    const live = screen.getByText('verse 3 text').closest('button') as HTMLButtonElement
    // jsdom normalises #7fa9e824 to rgba(127, 169, 232, …).
    expect(live.style.background).toContain('127, 169, 232')
  })
})
