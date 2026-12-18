import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RADIUS, TYPE, TYPE_PX } from './scale';

// Text fitted to its box is not on the scale (see scale.ts). Each entry is a file and the
// exact expression it may use.
const FITTED: Record<string, string[]> = {
  'SectionRail.tsx': ['`${font}px`', '`${secFont}px`'],
  'railTint.ts': ['`${opts.fontPx}px`'],
  'SermonCenter.tsx': ["'clamp(22.0px, 2.10vw, 30.0px)'"]
};

const dir = __dirname;
const sources = [...readdirSync(dir), ...readdirSync(join(dir, 'tour')).map((f) => join('tour', f))].filter(
  (f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && f !== 'scale.ts'
);

/** Every literal a file gives `prop`: a value that opens with a quote, a backtick or a
 *  digit, and any pixel length further along the same line (the arms of a ternary). */
function literals(src: string, prop: string): string[] {
  const out: string[] = [];
  const direct = new RegExp(`\\b${prop}:\\s*('[^']*'|"[^"]*"|\`[^\`]*\`|[0-9][\\w.]*)`, 'g');
  for (let m = direct.exec(src); m; m = direct.exec(src)) out.push(m[1]);
  const line = new RegExp(`\\b${prop}:\\s*[^'"\`0-9\\n][^\\n]*`, 'g');
  for (let m = line.exec(src); m; m = line.exec(src)) out.push(...(m[0].split(/,\s*\w+:/)[0].match(/'[0-9.]+px'/g) ?? []));
  return out;
}

describe('the type and corner scale (grammar rule 12)', () => {
  it('is whole pixels, smallest to largest, with no two steps the same', () => {
    const sizes = Object.values(TYPE_PX);
    expect(sizes.every((n) => Number.isInteger(n))).toBe(true);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
    expect(new Set(sizes).size).toBe(sizes.length);
    expect(TYPE.body).toBe('13px');
    const radii = [RADIUS.bar, RADIUS.sm, RADIUS.md, RADIUS.lg, RADIUS.xl].map((r) => parseInt(r, 10));
    expect([...radii].sort((a, b) => a - b)).toEqual(radii);
    expect(new Set(radii).size).toBe(radii.length);
  });

  it('finds operator source to check', () => {
    expect(sources.length).toBeGreaterThan(50);
  });

  it.each(sources)('%s writes no font size of its own', (file) => {
    const src = readFileSync(join(dir, file), 'utf8');
    const allowed = FITTED[file] ?? [];
    expect(literals(src, 'fontSize').filter((v) => !allowed.includes(v))).toEqual([]);
  });

  it.each(sources)('%s writes no corner radius of its own', (file) => {
    const src = readFileSync(join(dir, file), 'utf8');
    // A corner built from the scale (`${RADIUS.lg} ${RADIUS.lg} 0 0`) is on the scale.
    const own = literals(src, 'borderRadius').filter((v) => !/^`(\$\{RADIUS\.\w+\}|0| )+`$/.test(v));
    expect(own).toEqual([]);
  });

  // A size table (`{ radius: '7px', font: '12.5px' }`) feeds `fontSize` and `borderRadius`
  // through a name, which the two checks above cannot see.
  it.each(sources)('%s keeps no font or radius in a table of its own', (file) => {
    const src = readFileSync(join(dir, file), 'utf8');
    expect(src.match(/\b\w*(?:font|radius)\w*:\s*'[0-9.]+px'/gi) ?? []).toEqual([]);
  });

  it('keeps every fitted-text exception in use', () => {
    for (const [file, exprs] of Object.entries(FITTED)) {
      const src = readFileSync(join(dir, file), 'utf8');
      for (const e of exprs) expect(src, `${file} no longer uses ${e}`).toContain(`fontSize: ${e}`);
    }
  });
});
