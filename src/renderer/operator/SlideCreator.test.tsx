// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SlideCreator } from './SlideCreator'
import { ThemeCtx } from './ThemeCtx'
import { themeFor } from '../../shared/theme'
import type { CreateSlideRequest, CreatedSlide, MediaItem } from '../../shared/types'
import { STANDARD_STYLE } from '../../shared/media/created'

afterEach(cleanup)

const made: CreatedSlide = {
  layout: 'title', title: 'Week one', subtitle: '', points: [],
  style: { ...STANDARD_STYLE, accent: '#a88bc4', font: 'serif' }
}
const items: MediaItem[] = [
  { id: 'deck1', type: 'deck', title: 'Sermon.pptx', filePath: null, slides: ['decks/1/a.png', 'decks/1/b.png'], createdAt: 1 },
  { id: 'vid1', type: 'video', title: 'Promo.mp4', filePath: 'video/p.mp4', slides: [], createdAt: 2 },
  { id: 'made1', type: 'created', title: 'Series', filePath: null, slides: [], createdAt: 3, created: [made] }
]

let createSlide: ReturnType<typeof vi.fn>
beforeEach(() => {
  createSlide = vi.fn((req: CreateSlideRequest) => Promise.resolve({ items, itemId: req.itemId ?? 'new', index: 0 }))
  ;(window as unknown as { helm: unknown }).helm = { media: { createSlide } }
})

function renderCreator(props: Partial<Parameters<typeof SlideCreator>[0]> = {}): { onAdded: ReturnType<typeof vi.fn>; onCancel: ReturnType<typeof vi.fn> } {
  const onAdded = vi.fn()
  const onCancel = vi.fn()
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <SlideCreator items={items} onAdded={onAdded} onCancel={onCancel} {...props} />
    </ThemeCtx.Provider>
  )
  return { onAdded, onCancel }
}

const addButton = (): HTMLButtonElement => document.querySelector('[data-save]') as HTMLButtonElement

describe('SlideCreator', () => {
  it('ghosts Add until there is a title, and says why', () => {
    renderCreator()
    expect(addButton().disabled).toBe(true)
    expect(addButton().title).toBe('Type a title first')
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Grace' } })
    expect(addButton().disabled).toBe(false)
    expect(addButton().textContent).toBe('Add to library')
  })

  it('adds a standard slide as a new presentation', async () => {
    const { onAdded } = renderCreator()
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Grace' } })
    fireEvent.change(screen.getByLabelText('Subtitle'), { target: { value: 'Ephesians 2:8' } })
    fireEvent.click(screen.getByLabelText('Ember background'))
    fireEvent.click(addButton())
    await waitFor(() => expect(onAdded).toHaveBeenCalled())
    const req = createSlide.mock.calls[0][0] as CreateSlideRequest
    expect(req.itemId).toBeUndefined()
    expect(req.slide).toMatchObject({ layout: 'title', title: 'Grace', subtitle: 'Ephesians 2:8' })
    expect(req.slide.style.background).toEqual({ kind: 'preset', id: 'ember' })
  })

  it('Enter in the title adds', async () => {
    renderCreator()
    const title = screen.getByLabelText('Title')
    fireEvent.change(title, { target: { value: 'Grace' } })
    fireEvent.keyDown(title, { key: 'Enter' })
    await waitFor(() => expect(createSlide).toHaveBeenCalledTimes(1))
  })

  it('a list sends its items', async () => {
    renderCreator()
    fireEvent.click(screen.getByText('List'))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Points' } })
    expect(addButton().title).toBe('Type at least one item')
    fireEvent.change(screen.getByLabelText('Items'), { target: { value: 'One\nTwo' } })
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(createSlide).toHaveBeenCalled())
    expect((createSlide.mock.calls[0][0] as CreateSlideRequest).slide.points).toEqual(['One', 'Two'])
  })

  it('matching a deck uses the chosen page as a darkened background', async () => {
    renderCreator()
    fireEvent.click(screen.getByText('Match a presentation'))
    // Only presentations with a look to borrow are offered: no video.
    expect(screen.queryByText('Promo.mp4')).toBeNull()
    fireEvent.click(document.querySelector('[data-match-id="deck1"]') as HTMLElement)
    fireEvent.click(screen.getByLabelText('Slide 2'))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Grace' } })
    fireEvent.click(addButton())
    await waitFor(() => expect(createSlide).toHaveBeenCalled())
    expect((createSlide.mock.calls[0][0] as CreateSlideRequest).slide.style.background).toEqual({
      kind: 'image', path: 'decks/1/b.png', dim: true
    })
  })

  it('opened on a made presentation, adds the next slide to it in its style', async () => {
    renderCreator({ selectedId: 'made1' })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Week two' } })
    expect(addButton().textContent).toBe('Add to presentation')
    fireEvent.click(addButton())
    await waitFor(() => expect(createSlide).toHaveBeenCalled())
    const req = createSlide.mock.calls[0][0] as CreateSlideRequest
    expect(req.itemId).toBe('made1')
    expect(req.slide.style).toEqual(made.style)
  })

  it('reports a draft as dirty once something is typed', () => {
    const onDirtyChange = vi.fn()
    renderCreator({ onDirtyChange })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'G' } })
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
  })
})
