import { describe, it, expect, vi } from 'vitest';
import {
  RESUME_WITHIN_MS,
  closeNeedsConfirm,
  createSessionSaver,
  stateToResume,
  type SavedSession,
} from './liveSession';
import type { PresentationState, Slide } from '../shared/types';

const LYRICS: Slide = { kind: 'lyrics', accent: '#e0a341', label: 'Amazing Grace · Verse 1', lines: ['Amazing grace'] };
const LIVE: PresentationState = { output: 'live', liveKey: 'song:a:0', liveSnap: LYRICS, cuedKey: 'song:a:1', cuedSnap: LYRICS };
const BLACK: PresentationState = { output: 'black', liveKey: null, liveSnap: null, cuedKey: null, cuedSnap: null };
const T = 1_800_000_000_000;

describe('stateToResume', () => {
  const saved = (over: Partial<SavedSession> = {}): SavedSession => ({ state: LIVE, at: T, clean: false, ...over });

  it('brings back what was live after an unclean exit a few minutes ago', () => {
    expect(stateToResume(saved(), T + 5 * 60_000)).toEqual(LIVE);
  });

  it('starts on black after a clean quit', () => {
    expect(stateToResume(saved({ clean: true }), T + 60_000)).toBeNull();
  });

  it('starts on black when the crash was long ago (last Sunday)', () => {
    expect(stateToResume(saved(), T + RESUME_WITHIN_MS + 1)).toBeNull();
    expect(stateToResume(saved(), T + 7 * 24 * 3600_000)).toBeNull();
  });

  it('ignores a save stamped in the future (clock changed)', () => {
    expect(stateToResume(saved(), T - 60_000)).toBeNull();
  });

  it('has nothing to bring back from black with nothing cued', () => {
    expect(stateToResume(saved({ state: BLACK }), T + 1000)).toBeNull();
  });

  it('keeps a cue on a black screen', () => {
    const cuedOnly = { ...BLACK, cuedKey: 'song:a:0', cuedSnap: LYRICS };
    expect(stateToResume(saved({ state: cuedOnly }), T + 1000)).toEqual(cuedOnly);
  });

  it('copes with nothing saved', () => {
    expect(stateToResume(null, T)).toBeNull();
    expect(stateToResume(undefined, T)).toBeNull();
  });
});

describe('closeNeedsConfirm', () => {
  it('asks only when an attached screen shows something', () => {
    expect(closeNeedsConfirm(LIVE, 1)).toBe(true);
    expect(closeNeedsConfirm({ ...BLACK, output: 'logo' }, 1)).toBe(true);
    expect(closeNeedsConfirm(BLACK, 1)).toBe(false);
    expect(closeNeedsConfirm(LIVE, 0)).toBe(false);
  });
});

describe('createSessionSaver', () => {
  function setup(): { saver: ReturnType<typeof createSessionSaver>; writes: SavedSession[]; fire: () => void } {
    const writes: SavedSession[] = [];
    let pending: (() => void) | null = null;
    const saver = createSessionSaver({
      write: (s) => writes.push(s),
      now: () => T,
      setTimer: (fn) => { pending = fn; return 1; },
      clearTimer: () => { pending = null; },
    });
    return { saver, writes, fire: () => { const f = pending; pending = null; f?.(); } };
  }

  it('writes once after a burst of changes, marked unclean', () => {
    const s = setup();
    s.saver.update(BLACK);
    s.saver.update(LIVE);
    expect(s.writes).toHaveLength(0);
    s.fire();
    expect(s.writes).toEqual([{ state: LIVE, at: T, clean: false }]);
  });

  it('writes a clean mark on quit, at once', () => {
    const s = setup();
    s.saver.update(LIVE);
    s.saver.flush(true);
    expect(s.writes).toEqual([{ state: LIVE, at: T, clean: true }]);
    s.fire();
    expect(s.writes).toHaveLength(1);
  });

  it('never lets a failed save escape', () => {
    const log = vi.fn();
    const saver = createSessionSaver({ write: () => { throw new Error('disk full'); }, log, setTimer: (fn) => (fn(), 1), clearTimer: () => {} });
    expect(() => saver.update(LIVE)).not.toThrow();
    expect(log).toHaveBeenCalled();
  });
});
