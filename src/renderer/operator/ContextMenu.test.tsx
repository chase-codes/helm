// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { ThemeCtx } from './ThemeCtx'
import { themeFor } from '../../shared/theme'

afterEach(cleanup)

function renderMenu(items: ContextMenuItem[], onClose = vi.fn()): { onClose: typeof onClose } {
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <ContextMenu open x={100} y={120} items={items} onClose={onClose} />
    </ThemeCtx.Provider>
  )
  return { onClose }
}

describe('ContextMenu', () => {
  it('renders nothing when closed', () => {
    render(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <ContextMenu open={false} x={0} y={0} items={[{ label: 'Edit', onSelect: vi.fn() }]} onClose={vi.fn()} />
      </ThemeCtx.Provider>
    )
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('renders items with menu/menuitem roles at the given position', () => {
    renderMenu([{ label: 'Edit', onSelect: vi.fn() }])
    const menu = screen.getByRole('menu')
    expect(menu.style.left).toBe('100px')
    expect(menu.style.top).toBe('120px')
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeTruthy()
  })

  it('activates an item on click and closes', () => {
    const onSelect = vi.fn()
    const { onClose } = renderMenu([{ label: 'Edit', onSelect }])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not activate a disabled item', () => {
    const onSelect = vi.fn()
    renderMenu([{ label: 'Edit', onSelect, disabled: true }])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('keeps focus through a click on a disabled item, so Escape still closes the menu', () => {
    // A click that moved focus to the item let the app's blur-on-click drop it to <body>;
    // the next Escape then skipped the menu and reached the page, which blacks a live screen.
    renderMenu([{ label: 'Move up', disabled: true, onSelect: vi.fn() }])
    const item = screen.getByRole('menuitem', { name: 'Move up' })
    expect(fireEvent.mouseDown(item)).toBe(false) // default prevented: focus does not move
    fireEvent.click(item)
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('closes on Escape', () => {
    const { onClose } = renderMenu([{ label: 'Edit', onSelect: vi.fn() }])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes on an outside mousedown', () => {
    const onClose = vi.fn()
    render(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <ContextMenu open x={10} y={10} items={[{ label: 'Edit', onSelect: vi.fn() }]} onClose={onClose} />
      </ThemeCtx.Provider>
    )
    fireEvent.mouseDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes on an outside right-click (so the target row can reopen it)', () => {
    const onClose = vi.fn()
    render(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <ContextMenu open x={10} y={10} items={[{ label: 'Edit', onSelect: vi.fn() }]} onClose={onClose} />
      </ThemeCtx.Provider>
    )
    fireEvent.contextMenu(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('ArrowDown moves the active item so Enter fires the next one', () => {
    const first = vi.fn()
    const second = vi.fn()
    renderMenu([
      { label: 'First', onSelect: first },
      { label: 'Second', onSelect: second }
    ])
    const menu = screen.getByRole('menu')
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    fireEvent.keyDown(menu, { key: 'Enter' })
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
  })

  it('marks danger items via data-danger', () => {
    renderMenu([{ label: 'Delete', onSelect: vi.fn(), danger: true }])
    expect(screen.getByRole('menuitem', { name: 'Delete' }).getAttribute('data-danger')).toBe('true')
  })

  it('swallows every key while open, including ones it does not handle, so App\'s document delegate never sees them', () => {
    const spy = vi.fn()
    document.addEventListener('keydown', spy)
    try {
      renderMenu([{ label: 'Edit', onSelect: vi.fn() }])
      const menu = screen.getByRole('menu')
      fireEvent.keyDown(menu, { key: 'ArrowDown' })
      fireEvent.keyDown(menu, { key: 'Delete' })
      expect(spy).not.toHaveBeenCalled()
    } finally {
      document.removeEventListener('keydown', spy)
    }
  })

  it('keeps the menu open for a keepOpen item, so a two-step confirm can re-label in place', () => {
    const onSelect = vi.fn()
    const { onClose } = renderMenu([{ label: 'Delete from library', onSelect, danger: true, keepOpen: true }])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete from library' }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('still closes before selecting for an ordinary item', () => {
    const onSelect = vi.fn()
    const { onClose } = renderMenu([{ label: 'Delete', onSelect, danger: true }])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('honours keepOpen for keyboard activation too', () => {
    const onSelect = vi.fn()
    const { onClose } = renderMenu([{ label: 'Delete from library', onSelect, keepOpen: true }])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })
})
