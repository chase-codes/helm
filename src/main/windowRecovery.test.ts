import { describe, it, expect, vi } from 'vitest';
import { watchForRecovery, type RecoverableWindow, type RecoveryEvent } from './windowRecovery';

type Listener = (...args: unknown[]) => void;

interface FakeWindow {
  win: RecoverableWindow;
  webContents: {
    reload: ReturnType<typeof vi.fn>;
    forcefullyCrashRenderer: ReturnType<typeof vi.fn>;
    executeJavaScript: ReturnType<typeof vi.fn>;
  };
  /** Next pings hang (never answer) until set back to false. */
  setHung: (hung: boolean) => void;
  emit: (ev: string, ...args: unknown[]) => void;
  close: () => void;
}

interface Harness extends FakeWindow {
  events: RecoveryEvent[];
  advance: (ms: number) => void;
  pendingTimers: () => number;
}

function fakeWindow(): FakeWindow {
  const wcListeners = new Map<string, Listener[]>();
  const winListeners = new Map<string, Listener[]>();
  let destroyed = false;
  let hung = false;
  const webContents = {
    isLoading: () => false,
    executeJavaScript: vi.fn(() => (hung ? new Promise(() => {}) : Promise.resolve(0))),
    on: (ev: string, cb: Listener) => { wcListeners.set(ev, [...(wcListeners.get(ev) ?? []), cb]); },
    reload: vi.fn(),
    forcefullyCrashRenderer: vi.fn(),
    isDestroyed: () => destroyed,
  };
  const win = {
    webContents,
    isDestroyed: () => destroyed,
    on: (ev: string, cb: Listener) => { winListeners.set(ev, [...(winListeners.get(ev) ?? []), cb]); },
  };
  return {
    win: win as unknown as RecoverableWindow,
    webContents,
    emit: (ev: string, ...args: unknown[]) => { for (const cb of wcListeners.get(ev) ?? []) cb(...args); },
    setHung: (h: boolean) => { hung = h; },
    close: () => { destroyed = true; for (const cb of winListeners.get('closed') ?? []) cb(); },
  };
}

function setup(opts: { maxCrashes?: number; heartbeatMs?: number } = {}): Harness {
  const w = fakeWindow();
  const events: RecoveryEvent[] = [];
  let t = 0;
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let nextId = 1;
  watchForRecovery(w.win, {
    label: 'output (audience)',
    hangGraceMs: 5_000,
    maxCrashes: opts.maxCrashes,
    heartbeatMs: opts.heartbeatMs,
    crashWindowMs: 60_000,
    log: (_l, e) => events.push(e),
    now: () => t,
    setTimer: (fn, ms) => { const id = nextId++; timers.push({ fn, at: t + ms, id }); return id; },
    clearTimer: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
  });
  const advance = (ms: number): void => {
    t += ms;
    for (const timer of [...timers].sort((a, b) => a.at - b.at)) {
      if (timer.at <= t) { timers.splice(timers.indexOf(timer), 1); timer.fn(); }
    }
  };
  return { ...w, events, advance, pendingTimers: () => timers.length };
}

describe('watchForRecovery', () => {
  it('reloads a crashed renderer', () => {
    const s = setup();
    s.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
    expect(s.webContents.reload).toHaveBeenCalledTimes(1);
    expect(s.events.map((e) => e.kind)).toEqual(['crashed', 'reloaded']);
  });

  it('ignores a clean exit', () => {
    const s = setup();
    s.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 });
    expect(s.webContents.reload).not.toHaveBeenCalled();
    expect(s.events).toEqual([]);
  });

  it('does nothing for a window that is already closed', () => {
    const s = setup();
    s.close();
    s.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
    expect(s.webContents.reload).not.toHaveBeenCalled();
  });

  it('kills and reloads a renderer that stays hung past the grace period', () => {
    const s = setup();
    s.emit('unresponsive');
    s.advance(4_999);
    expect(s.webContents.forcefullyCrashRenderer).not.toHaveBeenCalled();
    s.advance(1);
    expect(s.webContents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1);
    // Electron then reports the kill as a gone renderer, which reloads.
    s.emit('render-process-gone', {}, { reason: 'killed', exitCode: 0 });
    expect(s.webContents.reload).toHaveBeenCalledTimes(1);
  });

  it('leaves a renderer alone when it recovers inside the grace period', () => {
    const s = setup();
    s.emit('unresponsive');
    s.advance(2_000);
    s.emit('responsive');
    s.advance(10_000);
    expect(s.webContents.forcefullyCrashRenderer).not.toHaveBeenCalled();
    expect(s.events.map((e) => e.kind)).toEqual(['unresponsive', 'responsive']);
  });

  it('starts one hang timer however often unresponsive repeats', () => {
    const s = setup();
    s.emit('unresponsive');
    s.emit('unresponsive');
    expect(s.pendingTimers()).toBe(1);
  });

  it('clears a pending hang timer when the window closes', () => {
    const s = setup();
    s.emit('unresponsive');
    s.close();
    expect(s.pendingTimers()).toBe(0);
  });

  it('stops reloading after too many crashes in a minute', () => {
    const s = setup({ maxCrashes: 3 });
    for (let i = 0; i < 5; i++) {
      s.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
      s.advance(1_000);
    }
    expect(s.webContents.reload).toHaveBeenCalledTimes(3);
    expect(s.events.filter((e) => e.kind === 'gave-up')).toHaveLength(1);
  });

  it('keeps reloading when crashes are spread out', () => {
    const s = setup({ maxCrashes: 3 });
    for (let i = 0; i < 6; i++) {
      s.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
      s.advance(30_000);
    }
    expect(s.webContents.reload).toHaveBeenCalledTimes(6);
  });
});

describe('watchForRecovery heartbeat', () => {
  const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

  it('keeps pinging a healthy renderer and never kills it', async () => {
    const s = setup({ heartbeatMs: 5_000 });
    for (let i = 0; i < 4; i++) { s.advance(5_000); await flush(); }
    expect(s.webContents.executeJavaScript).toHaveBeenCalledTimes(4);
    expect(s.webContents.forcefullyCrashRenderer).not.toHaveBeenCalled();
  });

  it('kills a renderer that misses a ping for the grace period', async () => {
    const s = setup({ heartbeatMs: 5_000 });
    s.setHung(true);
    s.advance(5_000);
    await flush();
    s.advance(4_999);
    expect(s.webContents.forcefullyCrashRenderer).not.toHaveBeenCalled();
    s.advance(1);
    expect(s.webContents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1);
    expect(s.events.map((e) => e.kind)).toContain('missed-heartbeat');
    // After the kill, one heartbeat chain carries on, not two.
    expect(s.pendingTimers()).toBe(1);
  });

  it('stops pinging once the window closes', async () => {
    const s = setup({ heartbeatMs: 5_000 });
    s.close();
    s.advance(20_000);
    await flush();
    expect(s.webContents.executeJavaScript).not.toHaveBeenCalled();
    expect(s.pendingTimers()).toBe(0);
  });

  it('sends no pings without a heartbeat interval', () => {
    const s = setup();
    s.advance(60_000);
    expect(s.webContents.executeJavaScript).not.toHaveBeenCalled();
  });
});
