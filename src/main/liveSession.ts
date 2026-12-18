// What was on screen survives Helm going down mid-service (production review item 5).
//
// Live state lives only in main's memory, so a crash, a power cut or a forced restart
// used to bring Helm back on black with nothing cued. Now every change is saved (debounced)
// with a "clean" flag that only an orderly quit sets. On launch, an unclean end within the
// last half hour puts the screens back exactly as they were; a clean quit, or anything
// older (last Sunday), starts on black as before.
//
// Closing Helm while something is on screen asks first: quitting blacks every screen,
// can't be undone, and is one stray Alt+F4 away. (The grammar's "undo, not confirm" has
// nothing to undo with here.)

import type { PresentationState } from '../shared/types';

export const LIVE_SESSION_KEY = 'session:live';
export const RESUME_WITHIN_MS = 30 * 60 * 1000;

export interface SavedSession {
  state: PresentationState;
  /** When it was saved (ms since epoch). */
  at: number;
  /** True only when Helm quit in an orderly way. */
  clean: boolean;
}

/** The state to come back to, or null to start on black as usual. */
export function stateToResume(saved: SavedSession | null | undefined, now: number): PresentationState | null {
  if (!saved || saved.clean || !saved.state) return null;
  if (now - saved.at > RESUME_WITHIN_MS || now < saved.at) return null;
  const s = saved.state;
  // Nothing worth bringing back: black with nothing cued is where a fresh launch starts.
  if (s.output === 'black' && !s.cuedKey) return null;
  return {
    output: s.output,
    liveKey: s.liveKey ?? null,
    liveSnap: s.liveSnap ?? null,
    cuedKey: s.cuedKey ?? null,
    cuedSnap: s.cuedSnap ?? null,
  };
}

/** Whether closing Helm should ask first: only when the audience can see something. */
export function closeNeedsConfirm(state: PresentationState, outputCount: number): boolean {
  return outputCount > 0 && state.output !== 'black';
}

// A quit that was already confirmed elsewhere (Restore's two clicks) doesn't ask again.
let quitApproved = false;
export function approveQuit(): void {
  quitApproved = true;
}
export function isQuitApproved(): boolean {
  return quitApproved;
}

export interface SessionSaverDeps {
  write: (s: SavedSession) => void;
  now?: () => number;
  debounceMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  log?: (msg: string, err: unknown) => void;
}

/** Saves the latest state a moment after it settles, so stepping quickly through a song
 *  writes once, not once per section. `flush(clean)` writes at once (on quit). */
export function createSessionSaver(deps: SessionSaverDeps): {
  update: (s: PresentationState) => void;
  flush: (clean: boolean) => void;
} {
  const now = deps.now ?? Date.now;
  const debounceMs = deps.debounceMs ?? 300;
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const log = deps.log ?? ((m: string, e: unknown) => console.error(m, e));
  let latest: PresentationState | null = null;
  let timer: unknown = null;

  const write = (clean: boolean): void => {
    if (!latest) return;
    try {
      deps.write({ state: latest, at: now(), clean });
    } catch (err) {
      // Saving must never reach the live path.
      log('[session] save failed', err);
    }
  };

  return {
    update(s) {
      latest = s;
      if (timer !== null) clearTimer(timer);
      timer = setTimer(() => {
        timer = null;
        write(false);
      }, debounceMs);
    },
    flush(clean) {
      if (timer !== null) clearTimer(timer);
      timer = null;
      write(clean);
    },
  };
}
