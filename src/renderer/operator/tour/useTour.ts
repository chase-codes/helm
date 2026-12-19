import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Mode } from '../App';
import { TIPS, WELCOME, WHATS_NEW, type Tour, type TourStep } from './tours';
import { TOURS_KEY, pendingWhatsNew, rememberTour, sanitizeTourMemory, tourAtLaunch, type TourMemory } from './tourState';

export type TourPlace = Pick<TourStep, 'page' | 'track' | 'settings'>;

export interface UseTourOpts {
  /** Send the operator where a step's target is: the page, the Sermon track, and Settings
   *  open on a section (closed when the step names none). Must be stable. */
  goTo: (place: TourPlace) => void;
  /** The page showing now. A tour's end puts back the one it started on. */
  page: Mode;
  /** Test seams; the shipped tours by default. */
  welcome?: Tour;
  whatsNew?: Tour[];
  tips?: Tour;
}

export interface TourControls {
  active: { tour: Tour; index: number } | null;
  open: boolean;
  next: () => void;
  previous: () => void;
  /** Skip, Escape, or Done: the tour closes and the profile remembers it was shown. */
  end: () => void;
  startWalkthrough: () => void;
  /** Every what's-new tour again, seen or not; undefined while none has shipped. */
  startWhatsNew: (() => void) | undefined;
  /** Tips and tricks. Never opens at launch: only from Settings and the Help menu. */
  startTips: () => void;
}

/**
 * Runs a tour: which one opens at launch (tourState.ts), stepping through it, and what
 * the profile remembers afterwards. It knows nothing about pages or Settings; `goTo`
 * takes the operator to each step.
 */
export function useTour({ goTo, page, welcome = WELCOME, whatsNew = WHATS_NEW, tips = TIPS }: UseTourOpts): TourControls {
  const [active, setActive] = useState<{ tour: Tour; index: number } | null>(null);
  // What the callbacks read. Kept in step in a layout effect, so it is current before
  // anything the operator can press after a commit.
  const activeRef = useRef(active);
  const pageRef = useRef(page);
  useLayoutEffect(() => {
    activeRef.current = active;
    pageRef.current = page;
  });
  const memoryRef = useRef<TourMemory>({ seen: [] });
  const cameFromRef = useRef<Mode>('songs');

  const show = useCallback(
    (tour: Tour, index: number): void => {
      goTo(tour.steps[index]);
      setActive({ tour, index });
    },
    [goTo]
  );

  const start = useCallback(
    (tour: Tour): void => {
      if (tour.steps.length === 0) return;
      if (!activeRef.current) cameFromRef.current = pageRef.current;
      show(tour, 0);
    },
    [show]
  );

  useEffect(() => {
    let live = true;
    void Promise.all([window.helm.settings.get<unknown>(TOURS_KEY, null), window.helm.presentation.get()])
      .then(([stored, pres]) => {
        if (!live) return;
        memoryRef.current = sanitizeTourMemory(stored);
        const tour = tourAtLaunch(memoryRef.current, { live: pres.output === 'live', welcome, whatsNew });
        // Something the operator opened in the meantime (Help → Show the Walkthrough) wins.
        if (tour && !activeRef.current) start(tour);
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [start, welcome, whatsNew]);

  useEffect(() => window.helm.tour.onOpen((which) => start(which === 'tips' ? tips : welcome)), [start, welcome, tips]);

  const next = useCallback((): void => {
    const a = activeRef.current;
    if (a && a.index < a.tour.steps.length - 1) show(a.tour, a.index + 1);
  }, [show]);

  const previous = useCallback((): void => {
    const a = activeRef.current;
    if (a && a.index > 0) show(a.tour, a.index - 1);
  }, [show]);

  const end = useCallback((): void => {
    const a = activeRef.current;
    if (!a) return;
    memoryRef.current = rememberTour(memoryRef.current, a.tour, whatsNew);
    window.helm.settings.set(TOURS_KEY, memoryRef.current);
    setActive(null);
    goTo({ page: cameFromRef.current });
  }, [goTo, whatsNew]);

  const startWalkthrough = useCallback((): void => start(welcome), [start, welcome]);
  const startTips = useCallback((): void => start(tips), [start, tips]);
  const all = pendingWhatsNew({ seen: [] }, whatsNew);
  const startWhatsNew = useCallback((): void => {
    const t = pendingWhatsNew({ seen: [] }, whatsNew);
    if (t) start(t);
  }, [start, whatsNew]);

  return { active, open: active !== null, next, previous, end, startWalkthrough, startWhatsNew: all ? startWhatsNew : undefined, startTips };
}
