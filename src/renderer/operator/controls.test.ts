import { describe, expect, it } from 'vitest';
import { themeFor } from '../../shared/theme';
import { railAddStyle, railSecondaryStyle, settingsBtnStyle } from './controls';

describe('rail add controls', () => {
  it('the add chip is one full-width line in the track colour that clips at the end', () => {
    const s = railAddStyle('#123456');
    expect(s).toMatchObject({ width: '100%', height: '34px', color: '#123456', background: '#12345622', textAlign: 'center' });
    // A block, so the ellipsis works on the label itself and a long one never spills.
    expect(s).toMatchObject({ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
  });

  it('the secondary button keeps the chip footprint and swaps the tint for an outline', () => {
    const T = themeFor('classic', 'dark');
    const add = railAddStyle(T.accent);
    const s = railSecondaryStyle(T);
    expect(s.height).toBe(add.height);
    expect(s.borderRadius).toBe(add.borderRadius);
    expect(s.fontSize).toBe(add.fontSize);
    expect(s.background).toBe('transparent');
    expect(s.boxShadow).toBe(`inset 0 0 0 1px ${T.border}`);
    expect(s.color).toBe(T.dim);
  });
});

describe('Settings buttons (grammar rule 11)', () => {
  const T = themeFor('classic', 'dark');

  it('solid is the amber fill; outline and danger are outlines on the same ground', () => {
    const solid = settingsBtnStyle(T, 'solid');
    const outline = settingsBtnStyle(T);
    const danger = settingsBtnStyle(T, 'danger');
    expect(solid).toMatchObject({ background: T.accent, color: T.accentInk, boxShadow: 'none' });
    expect(outline).toMatchObject({ background: T.panel2, color: T.dim, boxShadow: `inset 0 0 0 1px ${T.border}` });
    expect(danger).toMatchObject({ background: T.panel2, color: T.live, boxShadow: `inset 0 0 0 1px ${T.live}66` });
    // One footprint, so a button that arms or ghosts never moves its neighbours.
    for (const s of [outline, danger]) {
      expect(s.height).toBe(solid.height);
      expect(s.padding).toBe(solid.padding);
      expect(s.borderRadius).toBe(solid.borderRadius);
    }
  });

  it('a button that can do nothing ghosts, whatever its look', () => {
    for (const look of ['solid', 'outline', 'danger'] as const) {
      expect(settingsBtnStyle(T, look, { enabled: false })).toMatchObject({
        background: T.panel2,
        color: T.faint,
        boxShadow: `inset 0 0 0 1px ${T.border}`,
        cursor: 'default'
      });
    }
  });

  it('the small size is for dense rows', () => {
    expect(settingsBtnStyle(T, 'outline', { size: 'sm' }).height).toBe('26px');
    expect(settingsBtnStyle(T).height).toBe('30px');
  });
});
