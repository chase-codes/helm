import { describe, expect, it } from 'vitest';
import { pendingWhatsNew, rememberTour, sanitizeTourMemory, tourAtLaunch } from './tourState';
import { WELCOME, WELCOME_ID, type Tour } from './tours';

const tour = (id: string, steps = 2): Tour => ({
  id,
  label: 'x',
  steps: Array.from({ length: steps }, (_, i) => ({ id: `s${i}`, title: `${id} ${i}`, body: ['.'] }))
});
const A = tour('2027-01-a');
const B = tour('2027-02-b', 3);

describe('what a profile remembers', () => {
  it('reads anything that is not a list of ids as nothing seen', () => {
    expect(sanitizeTourMemory(null)).toEqual({ seen: [] });
    expect(sanitizeTourMemory({ seen: 'welcome' })).toEqual({ seen: [] });
    expect(sanitizeTourMemory({ seen: ['welcome', 3] })).toEqual({ seen: ['welcome'] });
  });

  it('ending the walkthrough marks it and every what’s-new tour shipped so far', () => {
    expect(rememberTour({ seen: [] }, WELCOME, [A, B]).seen).toEqual([WELCOME_ID, A.id, B.id]);
  });

  it('ending a merged what’s-new tour marks each tour in it, once', () => {
    const merged = pendingWhatsNew({ seen: [WELCOME_ID] }, [A, B])!;
    expect(rememberTour({ seen: [WELCOME_ID, A.id] }, merged, [A, B]).seen).toEqual([WELCOME_ID, A.id, B.id]);
  });
});

describe('the tour at launch', () => {
  it('is the walkthrough on a profile that has never seen it', () => {
    expect(tourAtLaunch({ seen: [] }, { live: false, whatsNew: [A] })).toBe(WELCOME);
  });

  it('is nothing once the walkthrough has been seen and no update has a tour', () => {
    expect(tourAtLaunch({ seen: [WELCOME_ID] }, { live: false, whatsNew: [] })).toBeNull();
  });

  it('is the unseen what’s-new tours as one, oldest first', () => {
    const t = tourAtLaunch({ seen: [WELCOME_ID] }, { live: false, whatsNew: [A, B] })!;
    expect(t.label).toBe('What’s new');
    expect(t.steps.map((s) => s.title)).toEqual([`${A.id} 0`, `${A.id} 1`, `${B.id} 0`, `${B.id} 1`, `${B.id} 2`]);
    expect(new Set(t.steps.map((s) => s.id)).size).toBe(5);
  });

  it('skips a what’s-new tour already seen', () => {
    const t = tourAtLaunch({ seen: [WELCOME_ID, A.id] }, { live: false, whatsNew: [A, B] })!;
    expect(t.id).toBe(B.id);
    expect(tourAtLaunch({ seen: [WELCOME_ID, A.id, B.id] }, { live: false, whatsNew: [A, B] })).toBeNull();
  });

  it('never opens over a live screen, and asks again next launch', () => {
    expect(tourAtLaunch({ seen: [] }, { live: true })).toBeNull();
    expect(tourAtLaunch({ seen: [WELCOME_ID] }, { live: true, whatsNew: [A] })).toBeNull();
    expect(tourAtLaunch({ seen: [WELCOME_ID] }, { live: false, whatsNew: [A] })).not.toBeNull();
  });
});
