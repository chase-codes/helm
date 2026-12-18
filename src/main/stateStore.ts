import { BrowserWindow } from 'electron';
import {
  CH,
  type OutputMode,
  type OutputPayload,
  type OutputVariant,
  type OutputViewMode,
  type PresentationState,
  type Slide,
} from '../shared/types';
import { applyCue, goLive, initialPresentation, invalidate, outputPayload, setOutput, showLive, takeLive } from '../shared/presentation/core';
import { DEFAULT_LEADER_SPLIT, clampLeaderSplit } from '../shared/displays/roles';
import { DEFAULT_FADE_MS, normalizeFadeMs } from '../shared/presentation/fade';
import type { ScreenLook } from '../shared/screenLook';
import { broadcastAll } from './broadcast';

let state: PresentationState = initialPresentation();
// The fade between slides (Settings → Displays). It rides on every output payload so a
// screen never has to ask for it, and a change reaches screens already showing a slide.
let fadeMs = DEFAULT_FADE_MS;
// The screen look rides along the same way: a screen opened mid-service gets its slide and
// its look in one message, so it never paints the slide in Helm's own look first.
let screenLook: ScreenLook | undefined;
const outputWindows = new Map<BrowserWindow, { variant: OutputVariant; view: OutputViewMode; leaderSplit: number }>();

function payloadFor(t: { variant: OutputVariant; view: OutputViewMode; leaderSplit: number }): OutputPayload {
  return { ...outputPayload(state, t.variant, t.view), leaderSplit: t.leaderSplit, fadeMs, ...(screenLook ? { screenLook } : {}) };
}
function sendOutputs(): void {
  // Output windows get a per-window payload (variant/view/split differ) — not broadcastAll.
  for (const [w, t] of outputWindows) if (!w.isDestroyed()) w.webContents.send(CH.outputSlide, payloadFor(t));
}
const sendPresState = broadcastAll(CH.presState);
// Watchers of every state change (song usage capture). Run after the screens have been
// sent the new state, and each one guarded: nothing a watcher does may reach the live path.
const watchers: ((st: PresentationState) => void)[] = [];
function broadcast(): void {
  sendPresState(state);
  sendOutputs();
  for (const watch of watchers) {
    try {
      watch(state);
    } catch (err) {
      console.error(err);
    }
  }
}
export const presentation = {
  get: () => state,
  /** Called with the new state after every broadcast. Returns the unsubscribe. */
  watch: (fn: (st: PresentationState) => void): (() => void) => {
    watchers.push(fn);
    return () => { const i = watchers.indexOf(fn); if (i >= 0) watchers.splice(i, 1); };
  },
  cue: (key: string, slide: Slide) => { state = applyCue(state, key, slide); broadcast(); },
  goLive: (key: string, slide: Slide) => { state = goLive(state, key, slide); broadcast(); },
  // Same identity-skip as `take`: showLive returns its input on every refusal (output
  // down, cross-kind), and the show effect fires on activation/output flips too — a
  // refused show must not re-push identical payloads at the output windows.
  show: (key: string, slide: Slide) => { const next = showLive(state, key, slide); if (next === state) return; state = next; broadcast(); },
  // No broadcast when takeLive hands back the state it was given (already live on this
  // key): re-sending an identical outputSlide would disturb a playing video for nothing.
  take: (key: string, slide: Slide) => { const next = takeLive(state, key, slide); if (next === state) return; state = next; broadcast(); },
  setOutput: (mode: OutputMode) => { state = setOutput(state, mode); broadcast(); },
  // Deleted content (#40). Same identity-skip as `take`: most deletes touch nothing live.
  invalidate: (key: string) => { const next = invalidate(state, key); if (next === state) return; state = next; broadcast(); },
  registerOutput(w: BrowserWindow, variant: OutputVariant, view: OutputViewMode = 'slides', leaderSplit: number = DEFAULT_LEADER_SPLIT) {
    outputWindows.set(w, { variant, view, leaderSplit });
    w.on('closed', () => outputWindows.delete(w));
    w.webContents.on('did-finish-load', () => {
      const t = outputWindows.get(w) ?? { variant: 'audience', view: 'slides', leaderSplit: DEFAULT_LEADER_SPLIT };
      w.webContents.send(CH.outputSlide, payloadFor(t));
    });
  },
  setOutputVariant(w: BrowserWindow, variant: OutputVariant) {
    if (!outputWindows.has(w)) return;
    const t = outputWindows.get(w)!;
    outputWindows.set(w, { ...t, variant });
    if (!w.isDestroyed()) w.webContents.send(CH.outputSlide, payloadFor({ ...t, variant }));
  },
  setOutputView(w: BrowserWindow, view: OutputViewMode) {
    if (!outputWindows.has(w)) return;
    const t = outputWindows.get(w)!;
    outputWindows.set(w, { ...t, view });
    if (!w.isDestroyed()) w.webContents.send(CH.outputSlide, payloadFor({ ...t, view }));
  },
  setOutputLeaderSplit(w: BrowserWindow, leaderSplit: number) {
    if (!outputWindows.has(w)) return;
    const t = outputWindows.get(w)!;
    const clamped = clampLeaderSplit(leaderSplit);
    outputWindows.set(w, { ...t, leaderSplit: clamped });
    if (!w.isDestroyed()) w.webContents.send(CH.outputSlide, payloadFor({ ...t, leaderSplit: clamped }));
  },
  /** The payload for the output window hosting `wc`, for an output that pulls on mount
   *  (a reloaded or late-opened window can miss the did-finish-load push). */
  payloadForContents(wc: Electron.WebContents): OutputPayload | null {
    for (const [w, t] of outputWindows) if (!w.isDestroyed() && w.webContents === wc) return payloadFor(t);
    return null;
  },
  /** The same slide re-sent carries the new fade; the screens update it in place. */
  setFade(value: unknown) {
    const next = normalizeFadeMs(value);
    if (next === fadeMs) return;
    fadeMs = next;
    sendOutputs();
  },
  /** The same slide re-sent carries the new look; the screens update it in place. */
  setScreenLook(look: ScreenLook) {
    screenLook = look;
    sendOutputs();
  },
  /** Put back a state saved before Helm went down (liveSession.ts). Called before any
   *  window exists, so there is no one to send it to: each window pulls it as it loads. */
  restore: (st: PresentationState) => { state = st; },
  outputCount: () => outputWindows.size,
};
