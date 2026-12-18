// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PageHeaderRow } from './PageHeaderRow'
import { themeFor } from '../../shared/theme'

afterEach(cleanup)

const T = themeFor('classic', 'dark')
const rgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}
const row = (): HTMLElement => document.querySelector('[data-page-header]') as HTMLElement

describe('PageHeaderRow: one header row on every page', () => {
  it('names what is cued on the left and ends with the status chip', () => {
    render(<PageHeaderRow theme={T} title="John 3:16" meta="KJV" status={{ text: 'NOTHING ON SCREEN', tone: 'black' }} />)
    const chip = document.querySelector('[data-status-chip]') as HTMLElement
    expect(row().lastElementChild).toBe(chip)
    expect(row().firstElementChild?.textContent).toBe('John 3:16KJV')
    expect(screen.getByText('NOTHING ON SCREEN')).toBeTruthy()
  })

  it('the title and the line under it clip; the chip keeps its footprint (rule 5)', () => {
    render(<PageHeaderRow theme={T} title="A very long song title" meta="An author" status={{ text: 'LIVE ON SCREEN', tone: 'live' }} />)
    for (const text of ['A very long song title', 'An author']) {
      const el = screen.getByText(text)
      expect(el.style.textOverflow).toBe('ellipsis')
      expect(el.style.whiteSpace).toBe('nowrap')
      expect(el.style.minWidth).toBe('0px')
    }
    const chip = document.querySelector('[data-status-chip]') as HTMLElement
    expect(chip.style.flexShrink).toBe('0')
    expect(screen.getByText('LIVE ON SCREEN').style.whiteSpace).toBe('nowrap')
  })

  it('holds both lines while nothing is cued, so nothing under the row moves (rule 2)', () => {
    render(<PageHeaderRow theme={T} title="" status={{ text: 'NOTHING ON SCREEN', tone: 'black' }} />)
    expect((document.querySelector('[data-page-title]') as HTMLElement).textContent).toBe('\u00A0')
    expect((document.querySelector('[data-hero-meta]') as HTMLElement).style.height).toBe('22px')
  })

  it('the chip is red only for the live tone (rule 1)', () => {
    const { rerender } = render(<PageHeaderRow theme={T} title="x" status={{ text: 'LIVE ON SCREEN', tone: 'live' }} />)
    const chip = (): HTMLElement => document.querySelector('[data-status-chip]') as HTMLElement
    expect(chip().style.color).toBe(rgb(T.live))
    rerender(<PageHeaderRow theme={T} title="x" status={{ text: 'LIVE FROM SONGS', tone: 'elsewhere' }} />)
    expect(chip().style.color).toBe(rgb(T.faint))
  })

  it('a badge sits beside the title, and a node for the quiet line is drawn as given', () => {
    render(
      <PageHeaderRow
        theme={T}
        title="Welcome"
        badge={<span>CUED</span>}
        meta={<button>Set key</button>}
        status={{ text: 'NOTHING ON SCREEN', tone: 'black' }}
      />
    )
    expect(screen.getByText('CUED').parentElement).toBe(screen.getByText('Welcome').parentElement)
    expect(screen.getByRole('button', { name: 'Set key' }).parentElement?.hasAttribute('data-hero-meta')).toBe(true)
  })
})
