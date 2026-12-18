import { WELCOME, WELCOME_ID, WHATS_NEW, WHATS_NEW_LABEL, type Tour } from './tours';

/** The settings-store key. Holds the ids of the tours this profile has been shown. */
export const TOURS_KEY = 'tours';

export interface TourMemory {
  seen: string[];
}

export function sanitizeTourMemory(v: unknown): TourMemory {
  const seen = (v as { seen?: unknown } | null)?.seen;
  return { seen: Array.isArray(seen) ? seen.filter((s): s is string => typeof s === 'string') : [] };
}

/** Every unseen what's-new tour as one, oldest first, or null when there is none. */
export function pendingWhatsNew(memory: TourMemory, whatsNew: Tour[] = WHATS_NEW): Tour | null {
  const unseen = whatsNew.filter((t) => !memory.seen.includes(t.id));
  if (unseen.length === 0) return null;
  return {
    id: unseen.map((t) => t.id).join('+'),
    label: WHATS_NEW_LABEL,
    // Step ids are only unique within a tour, so the merged tour prefixes them.
    steps: unseen.flatMap((t) => t.steps.map((s) => ({ ...s, id: `${t.id}:${s.id}` })))
  };
}

/**
 * The tour to open at launch, if any. A profile that has never seen the walkthrough gets
 * it; after that, only what's-new tours it has not seen. Never while something is on the
 * audience screen (Helm can come back up live after a crash or a restart mid-service):
 * that launch shows nothing and the next one asks again.
 */
export function tourAtLaunch(
  memory: TourMemory,
  opts: { live: boolean; welcome?: Tour; whatsNew?: Tour[] }
): Tour | null {
  if (opts.live) return null;
  if (!memory.seen.includes(WELCOME_ID)) return opts.welcome ?? WELCOME;
  return pendingWhatsNew(memory, opts.whatsNew);
}

/**
 * What the profile remembers once a tour has been shown, however it ended (finished,
 * skipped, Escape): a tour is offered at launch once. Ending the walkthrough also marks
 * every what's-new tour shipped so far, because the walkthrough already covers them.
 */
export function rememberTour(memory: TourMemory, tour: Tour, whatsNew: Tour[] = WHATS_NEW): TourMemory {
  const ids = tour.id === WELCOME_ID ? [WELCOME_ID, ...whatsNew.map((t) => t.id)] : tour.id.split('+');
  return { seen: [...new Set([...memory.seen, ...ids])] };
}
