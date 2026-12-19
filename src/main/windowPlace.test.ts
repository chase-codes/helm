import { EventEmitter } from 'events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { placeToRestore, rememberPlace } from './windowPlace'

const LAPTOP = { x: 0, y: 0, width: 1920, height: 1040 }
const MONITOR = { x: 1920, y: 0, width: 2560, height: 1400 }

describe('placeToRestore', () => {
  it('gives back a saved place that is still on a screen', () => {
    const saved = { bounds: { x: 2000, y: 50, width: 1600, height: 1000 }, maximized: true }
    expect(placeToRestore(saved, [LAPTOP, MONITOR])).toEqual(saved)
  })

  it('falls back to the default when the screen it was on is gone', () => {
    const saved = { bounds: { x: 2000, y: 50, width: 1600, height: 1000 }, maximized: false }
    expect(placeToRestore(saved, [LAPTOP])).toBeNull()
  })

  it('needs enough of the title bar on a screen to grab it', () => {
    const offTop = { bounds: { x: 100, y: -30, width: 1300, height: 800 }, maximized: false }
    expect(placeToRestore(offTop, [LAPTOP])).toBeNull()
    const sliver = { bounds: { x: 1850, y: 100, width: 1300, height: 800 }, maximized: false }
    expect(placeToRestore(sliver, [LAPTOP])).toBeNull()
  })

  it('never opens smaller than the window minimum', () => {
    const tiny = { bounds: { x: 10, y: 10, width: 600, height: 400 }, maximized: false }
    expect(placeToRestore(tiny, [LAPTOP])!.bounds).toEqual({ x: 10, y: 10, width: 1200, height: 760 })
  })

  it('ignores a missing or damaged value', () => {
    for (const bad of [null, undefined, 'x', 7, {}, { bounds: { x: 1, y: 2 } }, { bounds: { x: NaN, y: 0, width: 1, height: 1 } }]) {
      expect(placeToRestore(bad, [LAPTOP])).toBeNull()
    }
  })
})

describe('rememberPlace', () => {
  afterEach(() => vi.useRealTimers())

  const fakeWindow = (over: Partial<Record<string, unknown>> = {}): BrowserWindow =>
    Object.assign(new EventEmitter(), {
      isDestroyed: () => false,
      isMinimized: () => false,
      isMaximized: () => false,
      isFullScreen: () => false,
      getNormalBounds: () => ({ x: 5, y: 6, width: 1300, height: 900 }),
      ...over
    }) as unknown as BrowserWindow

  it('saves a short while after the window stops moving, and once as it closes', () => {
    vi.useFakeTimers()
    const win = fakeWindow({ isMaximized: () => true })
    const write = vi.fn()
    rememberPlace(win, write, 500)
    win.emit('move')
    win.emit('resize')
    expect(write).not.toHaveBeenCalled()
    vi.advanceTimersByTime(500)
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledWith({ bounds: { x: 5, y: 6, width: 1300, height: 900 }, maximized: true })
    win.emit('close')
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('does not save a minimized window, and a failed save does not throw', () => {
    const write = vi.fn()
    const minimized = fakeWindow({ isMinimized: () => true })
    rememberPlace(minimized, write)
    minimized.emit('close')
    const win = fakeWindow()
    rememberPlace(win, () => {
      throw new Error('db busy')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => win.emit('close')).not.toThrow()
    expect(write).not.toHaveBeenCalled()
  })
})
