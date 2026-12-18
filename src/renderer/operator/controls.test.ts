import { describe, expect, it } from 'vitest';
import { themeFor } from '../../shared/theme';
import { railAddStyle, railSecondaryStyle } from './controls';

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
