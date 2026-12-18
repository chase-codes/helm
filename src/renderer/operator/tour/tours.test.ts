import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WELCOME, WHATS_NEW, type Tour } from './tours';

const operatorDir = join(__dirname, '..');
const source = readdirSync(operatorDir)
  .filter((f) => /\.tsx$/.test(f) && !/\.test\./.test(f))
  .map((f) => readFileSync(join(operatorDir, f), 'utf8'))
  .join('\n');

const tours: Tour[] = [WELCOME, ...WHATS_NEW];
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
    const words = [s.title, ...s.body].join(' ');
    expect(s.body.join(' ').split(/\s+/).length).toBeLessThanOrEqual(60);
    // docs/ux-vocabulary.md: never tap; the screen is taken down, not cleared; no dashes.
    expect(words).not.toMatch(/\btap(s|ped)?\b/i);
    expect(words).not.toMatch(/clear the screen/i);
    expect(words).not.toMatch(/[—–]/);
  });

  it.each(steps)('%s names a Sermon track only on the Sermon page', (_name, s) => {
    if (s.track) expect(s.page).toBe('sermon');
  });
});
