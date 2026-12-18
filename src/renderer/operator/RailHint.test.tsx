// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { themeFor } from '../../shared/theme'
import { RailHint } from './RailHint'

afterEach(cleanup)

const T = themeFor('classic', 'dark')

describe('RailHint', () => {
  it('shows the sentence while the list is short', () => {
    render(<RailHint theme={T} text="Click a verse to cue it." rows={3} />)
    expect(screen.getByText('Click a verse to cue it.').hasAttribute('data-rail-hint')).toBe(true)
  })

  it('steps aside once the list needs the room, and for an empty list', () => {
    const { rerender } = render(<RailHint theme={T} text="Click a verse to cue it." rows={4} />)
    expect(document.querySelector('[data-rail-hint]')).toBeNull()
    rerender(<RailHint theme={T} text="Click a verse to cue it." rows={0} />)
    expect(document.querySelector('[data-rail-hint]')).toBeNull()
  })
})
