import type { BrowserWindow, Rectangle } from 'electron'

// Helm opens where the operator left it: same size, same place, maximized if it was. Every
// launch at a fixed 1280x800 meant maximizing it again each Sunday.

export const WINDOW_PLACE_KEY = 'window:operator'

export interface WindowPlace {
  /** The normal (not maximized) bounds, so un-maximizing goes back to a real size. */
  bounds: Rectangle
  maximized: boolean
}

export const OPERATOR_MIN = { width: 1200, height: 760 }

/** How much of the window's title bar must sit on a screen for the place to be used:
 * enough to grab and drag. A place on a screen that has gone (the laptop without its
 * monitor) falls back to the default, centred on the main screen. */
const GRAB_W = 160
const GRAB_H = 40

const isRect = (r: unknown): r is Rectangle =>
  typeof r === 'object' &&
  r !== null &&
  ['x', 'y', 'width', 'height'].every((k) => Number.isFinite((r as Record<string, unknown>)[k]))

/** The place to open at, or null for the default. `workAreas` are the screens there now. */
export function placeToRestore(saved: unknown, workAreas: Rectangle[]): WindowPlace | null {
  if (typeof saved !== 'object' || saved === null) return null
  const { bounds, maximized } = saved as Partial<WindowPlace>
  if (!isRect(bounds)) return null
  const fits = workAreas.some((a) => {
    const w = Math.min(bounds.x + bounds.width, a.x + a.width) - Math.max(bounds.x, a.x)
    const h = Math.min(bounds.y + GRAB_H, a.y + a.height) - Math.max(bounds.y, a.y)
    return w >= GRAB_W && h >= GRAB_H
  })
  if (!fits) return null
  return {
    bounds: {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(OPERATOR_MIN.width, Math.round(bounds.width)),
      height: Math.max(OPERATOR_MIN.height, Math.round(bounds.height))
    },
    maximized: maximized === true
  }
}

/** Keeps the saved place current: a short while after the window stops moving or
 * resizing, and once more as it closes. */
export function rememberPlace(win: BrowserWindow, write: (p: WindowPlace) => void, delayMs = 500): void {
  let timer: NodeJS.Timeout | null = null
  const save = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    if (win.isDestroyed() || win.isMinimized()) return
    // Never let remembering a size get in the way of closing or moving the window.
    try {
      write({ bounds: win.getNormalBounds(), maximized: win.isMaximized() || win.isFullScreen() })
    } catch (err) {
      console.error('Helm: could not save the window place', err)
    }
  }
  const later = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(save, delayMs)
  }
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'] as const) {
    win.on(ev as 'resize', later)
  }
  win.on('close', save)
  win.on('closed', () => {
    if (timer) clearTimeout(timer)
  })
}
