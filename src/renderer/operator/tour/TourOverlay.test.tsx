// @vitest-environment jsdom
import type { JSX } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeCtx } from '../ThemeCtx';
import { themeFor } from '../../../shared/theme';
import { TourOverlay } from './TourOverlay';
import { keyCaps } from './keyCaps';
import type { HotkeyOverrides } from '../../../shared/hotkeys/actions';
import { tourTarget, type Tour } from './tours';

afterEach(cleanup);

const TOUR: Tour = {
  id: 't',
  label: 'Walkthrough',
  steps: [
    { id: 'one', title: 'First', body: ['Hello.'] },
    { id: 'two', title: 'Second', body: ['Look here.'], target: tourTarget('thing'), list: [{ name: 'Keys', where: 'Settings' }] },
    { id: 'three', title: 'Third', body: ['Bye.'] },
    {
      id: 'four',
      title: 'Keys',
      body: ['Press one.'],
      keys: [
        { action: 'song.bridge', does: 'Bridge' },
        { action: 'song.chorus', does: 'Chorus' },
        { action: 'song.verse', does: 'Verse 1 to 9' },
        { keys: ['Shift+Enter'], does: 'Go live with it' },
        { action: 'no.such.action', does: 'Nothing' }
      ]
    }
  ]
};

function show(index: number, hotkeyOverrides?: HotkeyOverrides): { onNext: ReturnType<typeof vi.fn>; onPrevious: ReturnType<typeof vi.fn>; onEnd: ReturnType<typeof vi.fn> } {
  const fns = { onNext: vi.fn(), onPrevious: vi.fn(), onEnd: vi.fn() };
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <TourOverlay tour={TOUR} index={index} hotkeyOverrides={hotkeyOverrides} {...fns} />
    </ThemeCtx.Provider>
  );
  return fns;
}
const key = (k: string): boolean => fireEvent.keyDown(document.body, { key: k });

describe('TourOverlay', () => {
  it('shows the step, its place in the tour, and its list', () => {
    show(1);
    expect(screen.getByRole('dialog', { name: 'Walkthrough: Second'})).toBeTruthy();
    expect(document.querySelector('[data-tour-count]')?.textContent).toBe('Walkthrough · 2 of 4');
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
    const f = show(3);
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
    const f = show(3);
    key('Enter');
    expect(f.onEnd).toHaveBeenCalledTimes(1);
  });

  it('keeps its keys from the page under it', () => {
    const page = vi.fn();
    document.addEventListener('keydown', page);
    show(1);
    for (const k of ['Enter', 'Escape', 'ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Tab']) key(k);
    // The keys a tip shows, and a rebound Next (a clicker's PageDown), stop here as well.
    for (const k of ['c', '3', 'PageDown', 'Delete', '/']) key(k);
    fireEvent.keyDown(document.body, { key: 'b', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'b', metaKey: true });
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

  it('draws a step’s keys as caps, with what each does, and leaves out a key that is not bound', () => {
    show(3);
    const rows = Array.from(document.querySelectorAll('[data-tour-keys] dt')).map((dt) => [
      Array.from(dt.querySelectorAll('kbd')).map((k) => k.textContent),
      dt.nextElementSibling?.textContent
    ]);
    expect(rows).toEqual([
      [['B'], 'Bridge'],
      [['Home', 'C'], 'Chorus'],
      [['1–9'], 'Verse 1 to 9'],
      [[keyCaps({ keys: ['Shift+Enter'], does: '' }, {})[0]], 'Go live with it']
    ]);
    expect(['Shift+Enter', '⇧Enter']).toContain(rows[3][0]![0]);
  });

  it('shows the key the operator rebound, not the one Helm shipped', () => {
    show(3, { 'song.bridge': ['G'] });
    expect(document.querySelector('[data-tour-keys] kbd')?.textContent).toBe('G');
  });

  it('a step with no keys draws no key list', () => {
    show(1);
    expect(document.querySelector('[data-tour-keys]')).toBeNull();
  });
});

describe('TourOverlay, measuring', () => {
  const card = (): HTMLElement => document.querySelector<HTMLElement>('[data-tour-step]')!;
  const tree = (index: number): JSX.Element => (
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <TourOverlay tour={TOUR} index={index} onNext={vi.fn()} onPrevious={vi.fn()} onEnd={vi.fn()} />
    </ThemeCtx.Provider>
  );
  /** jsdom lays nothing out: give the card a height and one element a box. */
  function layout(): () => HTMLElement {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    return () => {
      const el = document.createElement('div');
      el.setAttribute('data-tour', 'thing');
      el.getBoundingClientRect = () => ({ left: 100, top: 100, width: 50, height: 50, right: 150, bottom: 150, x: 100, y: 100, toJSON: () => ({}) });
      document.body.appendChild(el);
      return el;
    };
  }
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.querySelectorAll('[data-tour="thing"]').forEach((el) => el.remove());
  });

  it('opens a step in its place on the first paint', () => {
    layout()();
    render(tree(1));
    expect(card().style.opacity).toBe('1');
    expect(document.querySelector('[data-tour-ring]')).toBeTruthy();
  });

  it('never shows a step’s words where the step before stood', () => {
    vi.useFakeTimers();
    const addTarget = layout();
    const { rerender } = render(tree(0));
    expect(card().style.opacity).toBe('1');
    const firstTop = card().style.top;
    // The next step's target is not on screen yet (a Sermon track comes up a tick later).
    rerender(tree(1));
    expect(card().dataset.tourStep).toBe('two');
    expect(card().style.opacity).toBe('0');
    addTarget();
    act(() => void vi.advanceTimersByTime(130));
    expect(card().style.opacity).toBe('1');
    expect(card().style.top).not.toBe(firstTop);
  });

  it('shows the card in the middle when the target never appears', () => {
    vi.useFakeTimers();
    layout();
    render(tree(1));
    expect(card().style.opacity).toBe('0');
    act(() => void vi.advanceTimersByTime(600));
    expect(card().style.opacity).toBe('1');
    expect(document.querySelector('[data-tour-ring]')).toBeNull();
  });
});
