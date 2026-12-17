// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScreenLookSettings } from './ScreenLookSettings'
import { ThemeCtx } from './ThemeCtx'
import { ScreenLookCtx } from '../shared/ScreenLookCtx'
import { themeFor } from '../../shared/theme'
import { DEFAULT_SCREEN_LOOK, LOOK_PICTURE, type ScreenLook } from '../../shared/screenLook'

const set = vi.fn()
const importPicture = vi.fn(async () => DEFAULT_SCREEN_LOOK)

beforeEach(() => {
  set.mockClear()
  importPicture.mockClear()
  ;(window as unknown as { helm: unknown }).helm = { screenLook: { set, importPicture } }
})
afterEach(cleanup)

function renderLook(patch: Partial<ScreenLook> = {}): ScreenLook {
  const look = { ...DEFAULT_SCREEN_LOOK, ...patch }
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <ScreenLookCtx.Provider value={look}>
        <ScreenLookSettings />
      </ScreenLookCtx.Provider>
    </ThemeCtx.Provider>
  )
  return look
}

describe('ScreenLookSettings', () => {
  it('previews a song and a scripture slide', () => {
    renderLook()
    const preview = screen.getByTestId('look-preview')
    expect(preview.textContent).toContain('Amazing grace')
    expect(preview.textContent).toContain('Psalm 23:1')
  })

  it('marks the current choices and sends a change as the whole look', () => {
    const look = renderLook({ background: 'ocean' })
    expect(screen.getByTestId('background-ocean').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('background-helm').getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByTestId('background-grove'))
    expect(set).toHaveBeenCalledWith({ ...look, background: 'grove' })
    fireEvent.click(screen.getByTestId('songFont-montserrat'))
    expect(set).toHaveBeenCalledWith({ ...look, songFont: 'montserrat' })
    fireEvent.click(screen.getByTestId('scriptureFont-lora'))
    expect(set).toHaveBeenCalledWith({ ...look, scriptureFont: 'lora' })
    fireEvent.click(screen.getByTestId('text-cream'))
    expect(set).toHaveBeenCalledWith({ ...look, text: 'cream' })
    fireEvent.click(screen.getByTestId('accent-mint'))
    expect(set).toHaveBeenCalledWith({ ...look, accent: 'mint' })
  })

  it('+ Import a picture opens the picker; the Picture swatch shows once there is one', () => {
    renderLook()
    expect(screen.queryByTestId('background-picture')).toBeNull()
    fireEvent.click(screen.getByText('+ Import a picture'))
    expect(importPicture).toHaveBeenCalledTimes(1)
    cleanup()
    const look = renderLook({ picture: 'look/a.png' })
    fireEvent.click(screen.getByTestId('background-picture'))
    expect(set).toHaveBeenCalledWith({ ...look, background: LOOK_PICTURE })
  })

  it('Darken picture and As it is are always drawn, and only work on a picture', () => {
    renderLook()
    const darken = screen.getByText('Darken picture') as HTMLButtonElement
    expect(darken.disabled).toBe(true)
    cleanup()
    const look = renderLook({ background: LOOK_PICTURE, picture: 'look/a.png' })
    expect(screen.getByText('Darken picture').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByText('As it is'))
    expect(set).toHaveBeenCalledWith({ ...look, pictureDim: false })
  })

  it("Back to Helm's look resets the choices but keeps the imported picture", () => {
    renderLook()
    expect((screen.getByText('Back to Helm’s look') as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    renderLook({ background: LOOK_PICTURE, picture: 'look/a.png', pictureDim: false, songFont: 'lora', accent: 'rose' })
    fireEvent.click(screen.getByText('Back to Helm’s look'))
    expect(set).toHaveBeenCalledWith({ ...DEFAULT_SCREEN_LOOK, picture: 'look/a.png', pictureDim: false })
  })
})
