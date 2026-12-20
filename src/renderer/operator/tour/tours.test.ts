import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TIPS, WELCOME, WHATS_NEW, type Tour } from './tours';
import { HOTKEY_ACTIONS } from '../../../shared/hotkeys/actions';
import { tourAtLaunch } from './tourState';

const operatorDir = join(__dirname, '..');
const source = readdirSync(operatorDir)
  .filter((f) => /\.tsx$/.test(f) && !/\.test\./.test(f))
  .map((f) => readFileSync(join(operatorDir, f), 'utf8'))
  .join('\n');

const tours: Tour[] = [WELCOME, ...WHATS_NEW, TIPS];
const steps = tours.flatMap((t) => t.steps.map((s) => [`${t.id} / ${s.id}`, s] as const));

describe('the shipped tours', () => {
  it('have ids a profile can remember: unique, and never joined with +', () => {
    const ids = tours.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => !id.includes('+'))).toBe(true);
  });

  it.each(tours.map((t) => [t.id, t] as const))('%s has steps with unique ids', (_id, t) => {
    expect(t.steps.length).toBeGreaterThan(0);
    expect(new Set(t.steps.map((s) => s.id)).size).toBe(t.steps.length);
  });

  it.each(steps)('%s points at something the operator window draws', (_name, s) => {
    if (!s.target) return;
    // `[data-tour="pages"]` or `[data-hero-card]`: the attribute has to be in the source.
    const m = /^\[(data-[a-z-]+)(?:="([^"]+)")?\]$/.exec(s.target);
    expect(m, `${s.target} is not a single data attribute`).not.toBeNull();
    expect(source).toContain(m![2] ? `${m![1]}="${m![2]}"` : m![1]);
  });

  it.each(steps)('%s says one thing, briefly, in the operator vocabulary', (_name, s) => {
    const words = [s.title, ...s.body, ...(s.keys ?? []).map((k) => k.does)].join(' ');
    expect(s.body.join(' ').split(/\s+/).length).toBeLessThanOrEqual(60);
    // docs/ux-vocabulary.md: never tap; the screen is taken down, not cleared; no dashes.
    expect(words).not.toMatch(/\btap(s|ped)?\b/i);
    expect(words).not.toMatch(/clear the screen/i);
    expect(words).not.toMatch(/[—–]/);
  });

  it.each(steps)('%s names a Sermon track only on the Sermon page', (_name, s) => {
    if (s.track) expect(s.page).toBe('sermon');
  });

  it.each(steps)('%s names only keys Helm has', (_name, s) => {
    const ids = new Set(HOTKEY_ACTIONS.map((a) => a.id));
    for (const k of s.keys ?? []) {
      if ('action' in k) expect(ids.has(k.action), k.action).toBe(true);
      else expect(k.keys.length).toBeGreaterThan(0);
    }
    // One row, one meaning: the rows are keyed by what they do.
    const does = (s.keys ?? []).map((k) => k.does);
    expect(new Set(does).size).toBe(does.length);
  });
});

describe('the walkthrough', () => {
  const words = (id: string): string => WELCOME.steps.find((s) => s.id === id)!.body.join(' ');
  const last = WELCOME.steps.at(-1)!.body.join(' ');

  it.each([WELCOME, TIPS])('$id keeps each explanation short, including shortcut labels', (tour) => {
    for (const step of tour.steps) {
      expect(step.body, step.id).toHaveLength(1);
      const copy = [
        ...step.body,
        ...(step.list ?? []).flatMap((item) => [item.name, item.where]),
        ...(step.keys ?? []).map((key) => key.does)
      ];
      expect(copy.join(' ').split(/\s+/).length, step.id).toBeLessThanOrEqual(20);
    }
  });

  // Chase, 2026-12-19: walk the tabs. Pre-service, then Songs, then Sermon.
  it.each([WELCOME, TIPS].map((t) => [t.id, t] as const))('%s takes the pages in the order of the tabs', (_id, t) => {
    const first = (page: string): number => t.steps.findIndex((s) => s.page === page && !s.settings);
    expect(first('pre')).toBeGreaterThan(-1);
    expect(first('pre')).toBeLessThan(t.steps.findIndex((s) => s.id.startsWith('song') || s.id === 'search-keys'));
    expect(first('pre')).toBeLessThan(first('sermon'));
  });

  // Skip is on every step, so the way back has to be said before anyone can press it.
  it('says on its first step how to run it again', () => {
    expect(WELCOME.steps[0].body.join(' ')).toContain('Settings → Walkthrough');
  });

  // The operator window hides its menu bar on Windows until Alt is pressed.
  it.each(tours.map((t) => [t.id, t] as const))('%s never sends the operator to the Help menu', (_id, t) => {
    expect(t.steps.flatMap((s) => [s.title, ...s.body]).join(' ')).not.toMatch(/help menu/i);
  });

  it('shows Settings → Message, as its Message step promises', () => {
    const at = (id: string): number => WELCOME.steps.findIndex((s) => s.id === id);
    expect(words('message')).toContain('Settings → Message');
    expect(WELCOME.steps.findIndex((s) => s.settings === 'message')).toBeGreaterThan(at('message'));
  });

  it('ends on first jobs it has shown: screens, songs and the tapes', () => {
    for (const section of ['displays', 'songs', 'message'] as const) {
      expect(WELCOME.steps.some((s) => s.settings === section), section).toBe(true);
    }
    expect(last).toMatch(/Displays/);
    expect(last).toMatch(/songs/);
    expect(last).toMatch(/tapes/);
  });

  // The card sits to the right of Settings, which moves over for it (ModalShell), so the
  // section list is never under the card.
  it.each(steps.filter(([, s]) => s.settings))('%s keeps the Settings list in view', (_name, s) => {
    expect(s.side).toBe('right');
  });
});

describe('Tips and tricks', () => {
  it('never opens by itself, on a new profile or an old one', () => {
    expect(tourAtLaunch({ seen: [] }, { live: false })?.id).toBe(WELCOME.id);
    expect(tourAtLaunch({ seen: [WELCOME.id] }, { live: false })?.id).not.toBe(TIPS.id);
  });

  // A key written into a tip's words goes stale the day the operator rebinds it; `keys`
  // is drawn from the registry instead.
  it('names a rebindable key in `keys`, never in its words', () => {
    for (const s of TIPS.steps) {
      const words = [s.title, ...s.body].join(' ');
      expect(words, s.id).not.toMatch(/\b(Ctrl|Cmd|⌘)\b/);
      expect(words, s.id).not.toMatch(/\bpress (the )?[A-Z0-9/]\b/);
    }
  });

  it('is told where to find it by the walkthrough’s last step', () => {
    expect(WELCOME.steps.at(-1)?.body.join(' ')).toContain('Tips and tricks');
  });
});
