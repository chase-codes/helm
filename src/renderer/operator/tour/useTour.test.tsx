// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTour, type TourPlace } from './useTour';
import { TOURS_KEY } from './tourState';
import type { Tour } from './tours';

afterEach(cleanup);

const WELCOME: Tour = {
  id: 'welcome',
  label: 'Walkthrough',
  steps: [
    { id: 'a', title: 'A', body: ['.'] },
    { id: 'b', title: 'B', body: ['.'], page: 'sermon', track: 'message' },
    { id: 'c', title: 'C', body: ['.'], page: 'songs', settings: 'displays' }
  ]
};
const TIPS: Tour = { id: 'tips', label: 'Tips and tricks', steps: [{ id: 't', title: 'T', body: ['.'], page: 'sermon' }] };
const NEWS: Tour = { id: '2027-01-news', label: 'x', steps: [{ id: 'n', title: 'N', body: ['.'], page: 'pre' }] };

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup({ stored = null as unknown, output = 'black', whatsNew = [] as Tour[] } = {}) {
  const set = vi.fn();
  let openFromMenu: (which: 'walkthrough' | 'tips') => void = () => {};
  (window as unknown as { helm: unknown }).helm = {
    settings: { get: vi.fn(() => Promise.resolve(stored)), set },
    presentation: { get: vi.fn(() => Promise.resolve({ output })) },
    tour: {
      onOpen: (cb: (which: 'walkthrough' | 'tips') => void) => {
        openFromMenu = cb;
        return () => {};
      }
    }
  };
  const goTo = vi.fn<(p: TourPlace) => void>();
  const hook = renderHook(() => useTour({ goTo, page: 'pre', welcome: WELCOME, whatsNew, tips: TIPS }));
  return { set, goTo, hook, menu: (which: 'walkthrough' | 'tips' = 'walkthrough') => openFromMenu(which) };
}

describe('useTour', () => {
  it('opens the walkthrough on a profile that has never seen it', async () => {
    const { hook } = setup();
    await waitFor(() => expect(hook.result.current.active?.tour.id).toBe('welcome'));
    expect(hook.result.current.active?.index).toBe(0);
  });

  it('opens nothing once it has been seen', async () => {
    const { hook, set } = setup({ stored: { seen: ['welcome'] } });
    await act(async () => {});
    expect(hook.result.current.open).toBe(false);
    expect(set).not.toHaveBeenCalled();
  });

  it('opens nothing while something is on the screen, and remembers nothing', async () => {
    const { hook, set } = setup({ output: 'live' });
    await act(async () => {});
    expect(hook.result.current.open).toBe(false);
    expect(set).not.toHaveBeenCalled();
  });

  it('takes the operator to each step, and back to where they were at the end', async () => {
    const { hook, goTo } = setup();
    await waitFor(() => expect(hook.result.current.open).toBe(true));
    act(() => hook.result.current.next());
    expect(goTo).toHaveBeenLastCalledWith(expect.objectContaining({ page: 'sermon', track: 'message' }));
    act(() => hook.result.current.next());
    expect(goTo).toHaveBeenLastCalledWith(expect.objectContaining({ page: 'songs', settings: 'displays' }));
    act(() => hook.result.current.next());
    expect(hook.result.current.active?.index).toBe(2);
    act(() => hook.result.current.previous());
    expect(hook.result.current.active?.index).toBe(1);
    act(() => hook.result.current.end());
    expect(hook.result.current.open).toBe(false);
    expect(goTo).toHaveBeenLastCalledWith({ page: 'pre' });
  });

  it('remembers the walkthrough however it ended, with the what’s-new tours it covers', async () => {
    const { hook, set } = setup({ whatsNew: [NEWS] });
    await waitFor(() => expect(hook.result.current.open).toBe(true));
    act(() => hook.result.current.end());
    expect(set).toHaveBeenCalledWith(TOURS_KEY, { seen: ['welcome', NEWS.id] });
  });

  it('shows a what’s-new tour once after an update', async () => {
    const { hook, set } = setup({ stored: { seen: ['welcome'] }, whatsNew: [NEWS] });
    await waitFor(() => expect(hook.result.current.active?.tour.id).toBe(NEWS.id));
    expect(hook.result.current.active?.tour.label).toBe('What’s new');
    act(() => hook.result.current.end());
    expect(set).toHaveBeenCalledWith(TOURS_KEY, { seen: ['welcome', NEWS.id] });
  });

  it('runs again from Settings or the Help menu', async () => {
    const { hook, menu } = setup({ stored: { seen: ['welcome'] } });
    await act(async () => {});
    expect(hook.result.current.startWhatsNew).toBeUndefined();
    act(() => hook.result.current.startWalkthrough());
    expect(hook.result.current.active?.tour.id).toBe('welcome');
    act(() => hook.result.current.end());
    act(() => menu());
    expect(hook.result.current.active?.index).toBe(0);
  });

  it('runs Tips and tricks from Settings or the Help menu, and never at launch', async () => {
    const { hook, menu, goTo, set } = setup({ stored: { seen: ['welcome'] } });
    await act(async () => {});
    expect(hook.result.current.open).toBe(false);
    act(() => hook.result.current.startTips());
    expect(hook.result.current.active?.tour.id).toBe('tips');
    expect(goTo).toHaveBeenLastCalledWith(expect.objectContaining({ page: 'sermon' }));
    act(() => hook.result.current.end());
    // Back where the operator was; the walkthrough stays seen.
    expect(goTo).toHaveBeenLastCalledWith({ page: 'pre' });
    expect(set).toHaveBeenLastCalledWith(TOURS_KEY, { seen: ['welcome', 'tips'] });
    act(() => menu('tips'));
    expect(hook.result.current.active?.tour.id).toBe('tips');
  });

  it('offers what’s new again once an update has shipped a tour', async () => {
    const { hook } = setup({ stored: { seen: ['welcome', NEWS.id] }, whatsNew: [NEWS] });
    await act(async () => {});
    expect(hook.result.current.open).toBe(false);
    act(() => hook.result.current.startWhatsNew?.());
    expect(hook.result.current.active?.tour.id).toBe(NEWS.id);
  });
});
