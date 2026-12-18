// Brings a crashed or frozen window back on its own (production review item 1).
//
// A renderer that crashes (GPU fault, out of memory, a bad video) leaves its window
// open but dead: black or frozen, and nothing in sync() replaces it because the window
// isn't destroyed. Reloading the same window is enough: output windows get the current
// slide resent on did-finish-load (stateStore.registerOutput), and the operator window
// reads live state back from main on mount.
//
// A hang is given a grace period first, since a busy renderer can recover by itself.
// If it doesn't, the renderer is killed, which lands in the crash path and reloads.
// Chromium only reports a hang when input goes unanswered, and an output window never
// gets input, so outputs also get a heartbeat: a ping main sends on a timer that a
// hung renderer can't answer.
// A crash loop stops after a few reloads so a window that dies on load can't spin.

export interface RecoveryWebContents {
  on(event: string, listener: (...args: never[]) => void): unknown;
  reload(): void;
  forcefullyCrashRenderer(): void;
  isDestroyed(): boolean;
  isLoading(): boolean;
  executeJavaScript(code: string): Promise<unknown>;
}

export interface RecoverableWindow {
  webContents: RecoveryWebContents;
  isDestroyed(): boolean;
  on(event: 'closed', listener: () => void): unknown;
}

export type RecoveryEvent =
  | { kind: 'crashed'; reason: string; exitCode: number }
  | { kind: 'reloaded' }
  | { kind: 'gave-up'; crashes: number }
  | { kind: 'unresponsive' }
  | { kind: 'responsive' }
  | { kind: 'killed-hung' }
  | { kind: 'missed-heartbeat' };

export interface RecoveryOptions {
  /** Shown in logs, e.g. "output (audience)" or "operator". */
  label: string;
  /** How long a hung renderer gets to recover before it is killed and reloaded. */
  hangGraceMs: number;
  /** Ping the renderer this often; a ping unanswered for `hangGraceMs` counts as a hang.
   *  For windows that never get input (outputs), where Chromium can't see a hang. */
  heartbeatMs?: number;
  /** Most reloads allowed inside `crashWindowMs` before giving up. */
  maxCrashes?: number;
  crashWindowMs?: number;
  log?: (label: string, event: RecoveryEvent) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const defaultLog = (label: string, event: RecoveryEvent): void => {
  console.warn(`[recovery] ${label}:`, event);
};

export function watchForRecovery(win: RecoverableWindow, opts: RecoveryOptions): void {
  const maxCrashes = opts.maxCrashes ?? 3;
  const crashWindowMs = opts.crashWindowMs ?? 60_000;
  const log = opts.log ?? defaultLog;
  const now = opts.now ?? Date.now;
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));

  const crashTimes: number[] = [];
  let hangTimer: unknown = null;
  let gaveUp = false;

  const alive = (): boolean => !win.isDestroyed() && !win.webContents.isDestroyed();
  const clearHang = (): void => {
    if (hangTimer !== null) clearTimer(hangTimer);
    hangTimer = null;
  };

  const wc = win.webContents;

  wc.on('render-process-gone', ((_e: unknown, details: { reason: string; exitCode: number }) => {
    clearHang();
    // clean-exit is the renderer shutting down with its window (quit, close): not a fault.
    if (details.reason === 'clean-exit' || !alive()) return;
    log(opts.label, { kind: 'crashed', reason: details.reason, exitCode: details.exitCode });
    if (gaveUp) return;
    const t = now();
    while (crashTimes.length && t - crashTimes[0] > crashWindowMs) crashTimes.shift();
    crashTimes.push(t);
    if (crashTimes.length > maxCrashes) {
      gaveUp = true;
      log(opts.label, { kind: 'gave-up', crashes: crashTimes.length });
      return;
    }
    wc.reload();
    log(opts.label, { kind: 'reloaded' });
  }) as never);

  wc.on('unresponsive', (() => {
    if (hangTimer !== null || !alive()) return;
    log(opts.label, { kind: 'unresponsive' });
    hangTimer = setTimer(() => {
      hangTimer = null;
      if (!alive()) return;
      log(opts.label, { kind: 'killed-hung' });
      // Emits render-process-gone (killed), which reloads through the path above.
      wc.forcefullyCrashRenderer();
    }, opts.hangGraceMs);
  }) as never);

  wc.on('responsive', (() => {
    if (hangTimer === null) return;
    clearHang();
    log(opts.label, { kind: 'responsive' });
  }) as never);

  let beatTimer: unknown = null;
  let closed = false;
  const scheduleBeat = (): void => {
    if (!opts.heartbeatMs || closed) return;
    beatTimer = setTimer(beat, opts.heartbeatMs);
  };
  function beat(): void {
    beatTimer = null;
    // Skip while a reload is under way (the page can't answer yet) or after giving up.
    if (!alive() || gaveUp || wc.isLoading()) return scheduleBeat();
    // One next beat per ping, however it ends: answered, rejected, or killed as hung
    // (killing it rejects the pending ping too).
    let settled = false;
    const settle = (): void => {
      if (settled) return;
      settled = true;
      clearTimer(deadline);
      scheduleBeat();
    };
    const deadline = setTimer(() => {
      if (settled || !alive()) return settle();
      log(opts.label, { kind: 'missed-heartbeat' });
      log(opts.label, { kind: 'killed-hung' });
      wc.forcefullyCrashRenderer();
      settle();
    }, opts.hangGraceMs);
    // A navigation or crash rejects the ping; the crash path deals with a crash.
    wc.executeJavaScript('0').then(settle, settle);
  }
  scheduleBeat();

  win.on('closed', () => {
    closed = true;
    clearHang();
    if (beatTimer !== null) clearTimer(beatTimer);
    beatTimer = null;
  });
}
