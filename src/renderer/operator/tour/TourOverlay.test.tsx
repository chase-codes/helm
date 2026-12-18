// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeCtx } from '../ThemeCtx';
import { themeFor } from '../../../shared/theme';
import { TourOverlay } from './TourOverlay';
import { tourTarget, type Tour } from './tours';

afterEach(cleanup);

const TOUR: Tour = {
  id: 't',
  label: 'Walkthrough',
  steps: [
    { id: 'one', title: 'First', body: ['Hello.'] },
    { id: 'two', title: 'Second', body: ['Look here.'], target: tourTarget('thing'), list: [{ name: 'Keys', where: 'Settings' }] },
    { id: 'three', title: 'Third', body: ['Bye.'] }
  ]
};

function show(index: number): { onNext: ReturnType<typeof vi.fn>; onPrevious: ReturnType<typeof vi.fn>; onEnd: ReturnType<typeof vi.fn> } {
  const fns = { onNext: vi.fn(), onPrevious: vi.fn(), onEnd: vi.fn() };
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <TourOverlay tour={TOUR} index={index} {...fns} />
    </ThemeCtx.Provider>
  );
  return fns;
}
const key = (k: string): boolean => fireEvent.keyDown(document.body, { key: k });

describe('TourOverlay', () => {
  it('shows the step, its place in the tour, and its list', () => {
    show(1);
    expect(screen.getByRole('dialog', { name: 'Walkthrough: Second'})).toBeTruthy();
    expect(document.querySelector('[data-tour-count]')?.textContent).toBe('Walkthrough · 2 of 3');
    expect(screen.getByText('Look here.')).toBeTruthy();
    expect(screen.getByText('Keys')).toBeTruthy();
  });

  it('Next › and ‹ Previous step; Skip ends', () => {
    const f = show(1);
    fireEvent.click(screen.getByText('Next ›'));
    fireEvent.click(screen.getByText('‹ Previous'));
    fireEvent.click(screen.getByText('Skip'));
    expect([f.onNext.mock.calls.length, f.onPrevious.mock.calls.length, f.onEnd.mock.calls.length]).toEqual([1, 1, 1]);
  });

  it('‹ Previous keeps its slot on the first step and does nothing', () => {
    const f = show(0);
    const prev = screen.getByText('‹ Previous');
    expect(prev.hasAttribute('data-inert')).toBe(true);
    fireEvent.click(prev);
    key('ArrowLeft');
    expect(f.onPrevious).not.toHaveBeenCalled();
  });

  it('the last step turns Next › into Done, which ends, and drops Skip', () => {
    const f = show(2);
    expect(screen.queryByText('Next ›')).toBeNull();
    fireEvent.click(screen.getByText('Skip'));
    expect(f.onEnd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Done'));
    expect(f.onEnd).toHaveBeenCalledTimes(1);
    expect(f.onNext).not.toHaveBeenCalled();
  });

  it('answers Right, Enter, Left and Escape', () => {
    const f = show(1);
    key('ArrowRight');
    key('Enter');
    key('ArrowLeft');
    key('Escape');
    expect([f.onNext.mock.calls.length, f.onPrevious.mock.calls.length, f.onEnd.mock.calls.length]).toEqual([2, 1, 1]);
  });

  it('Enter on the last step ends the tour', () => {
    const f = show(2);
    key('Enter');
    expect(f.onEnd).toHaveBeenCalledTimes(1);
  });

  it('keeps its keys from the page under it', () => {
    const page = vi.fn();
    document.addEventListener('keydown', page);
    show(1);
    for (const k of ['Enter', 'Escape', 'ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Tab']) key(k);
    document.removeEventListener('keydown', page);
    expect(page).not.toHaveBeenCalled();
  });

  it('rings a target that is on screen, and dims the whole window without one', async () => {
    const el = document.createElement('div');
    el.setAttribute('data-tour', 'thing');
    el.getBoundingClientRect = () => ({ left: 100, top: 50, width: 200, height: 40, right: 300, bottom: 90, x: 100, y: 50, toJSON: () => ({}) });
    document.body.appendChild(el);
    show(1);
    await waitFor(() => expect(document.querySelector('[data-tour-ring]')).not.toBeNull());
    const ring = document.querySelector<HTMLElement>('[data-tour-ring]')!;
    expect([ring.style.left, ring.style.top, ring.style.width, ring.style.height]).toEqual(['94px', '44px', '212px', '52px']);
    cleanup();
    el.remove();
    show(1);
    expect(document.querySelector('[data-tour-ring]')).toBeNull();
  });
});
