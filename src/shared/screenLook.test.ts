import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCREEN_LOOK,
  LOOK_BACKGROUNDS,
  LOOK_PICTURE,
  isHelmLook,
  sanitizeScreenLook
} from './screenLook';

describe('sanitizeScreenLook', () => {
  it("falls back to Helm's look for anything that is not a look", () => {
    for (const v of [null, undefined, 'x', 7, [], {}]) expect(sanitizeScreenLook(v)).toEqual(DEFAULT_SCREEN_LOOK);
  });

  it('keeps known choices and drops unknown ones field by field', () => {
    const look = sanitizeScreenLook({ background: 'ocean', songFont: 'lora', scriptureFont: 'comic', text: 'yellow', accent: 'nope' });
    expect(look).toEqual({ ...DEFAULT_SCREEN_LOOK, background: 'ocean', songFont: 'lora', text: 'yellow' });
  });

  it('only accepts a picture the import wrote', () => {
    expect(sanitizeScreenLook({ picture: 'look/abc-123.jpg' }).picture).toBe('look/abc-123.jpg');
    for (const p of ['../secret.png', 'look/../../x.png', 'images/a.png', 'look/a.svg', 'look/a/b.png', 'C:\\x.png', 5])
      expect(sanitizeScreenLook({ picture: p }).picture).toBeNull();
  });

  it('cannot select the picture background without a picture', () => {
    expect(sanitizeScreenLook({ background: LOOK_PICTURE }).background).toBe('helm');
    expect(sanitizeScreenLook({ background: LOOK_PICTURE, picture: 'look/a.png' }).background).toBe(LOOK_PICTURE);
  });

  it('darkens the picture unless told not to', () => {
    expect(sanitizeScreenLook({}).pictureDim).toBe(true);
    expect(sanitizeScreenLook({ pictureDim: false }).pictureDim).toBe(false);
  });
});

describe('isHelmLook', () => {
  it('ignores a stored picture that is not in use', () => {
    expect(isHelmLook(DEFAULT_SCREEN_LOOK)).toBe(true);
    expect(isHelmLook({ ...DEFAULT_SCREEN_LOOK, picture: 'look/a.png', pictureDim: false })).toBe(true);
    expect(isHelmLook({ ...DEFAULT_SCREEN_LOOK, accent: 'sky' })).toBe(false);
  });
});

describe('LOOK_BACKGROUNDS', () => {
  it('gives every background a swatch, and only Helm has no fixed background', () => {
    for (const b of LOOK_BACKGROUNDS) expect(b.swatch).toBeTruthy();
    expect(LOOK_BACKGROUNDS.filter((b) => b.bg === null).map((b) => b.id)).toEqual(['helm']);
  });
});
