// @vitest-environment jsdom
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FadeSettings } from './FadeSettings'

afterEach(cleanup)

function stubSettings(stored: unknown): { set: ReturnType<typeof vi.fn> } {
  const set = vi.fn()
  ;(window as unknown as { helm: unknown }).helm = {
    settings: { get: vi.fn().mockResolvedValue(stored), set }
  }
  return { set }
}
const pressed = (el: HTMLElement): boolean => el.getAttribute('aria-pressed') === 'true'

describe('FadeSettings', () => {
  it('shows the stored choice', async () => {
    stubSettings(1000)
    const r = render(<FadeSettings />)
    await waitFor(() => expect(pressed(r.getByText('Slow'))).toBe(true))
    expect(pressed(r.getByText('Medium'))).toBe(false)
  })

  it('opens on Medium when nothing usable is stored', async () => {
    const { set } = stubSettings('nonsense')
    const r = render(<FadeSettings />)
    await waitFor(() => expect(pressed(r.getByText('Medium'))).toBe(true))
    expect(set).not.toHaveBeenCalled()
  })

  it('saves a choice as milliseconds; Off is 0', async () => {
    const { set } = stubSettings(500)
    const r = render(<FadeSettings />)
    await waitFor(() => expect(pressed(r.getByText('Medium'))).toBe(true))
    fireEvent.click(r.getByText('Off'))
    expect(set).toHaveBeenCalledWith('slideFade', 0)
    expect(pressed(r.getByText('Off'))).toBe(true)
    fireEvent.click(r.getByText('Quick'))
    expect(set).toHaveBeenLastCalledWith('slideFade', 200)
  })
})
