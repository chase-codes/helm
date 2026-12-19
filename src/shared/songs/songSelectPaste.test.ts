import { describe, expect, it } from 'vitest';
import { parseSongSelectPaste } from './songSelectPaste';
import { splitToSlides } from './splitToSlides';

const SONGSELECT = `Amazing Grace (My Chains Are Gone)

Verse 1
Amazing grace how sweet the sound
That saved a wretch like me

Chorus
My chains are gone
I've been set free

CCLI Song # 4768151
Chris Tomlin | John Newton | Louie Giglio
© 2006 sixsteps Music (Admin. by Capitol CMG Publishing)
For use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com
CCLI License # 1234567`;

describe('parseSongSelectPaste', () => {
  it('takes out the title, authors and song number, and keeps only the sections', () => {
    const r = parseSongSelectPaste(SONGSELECT)!;
    expect(r.title).toBe('Amazing Grace (My Chains Are Gone)');
    expect(r.author).toBe('Chris Tomlin, John Newton, Louie Giglio');
    expect(r.ccli).toBe('4768151');
    expect(splitToSlides(r.text)).toEqual([
      { label: 'Verse 1', lines: ['Amazing grace how sweet the sound', 'That saved a wretch like me'] },
      { label: 'Chorus', lines: ['My chains are gone', "I've been set free"] }
    ]);
  });

  it('reads CRLF text and the older "CCLI Song No." wording', () => {
    const r = parseSongSelectPaste(
      'Holy\r\n\r\nVerse\r\nHoly holy holy\r\n\r\nCCLI Song No. 1156\r\nReginald Heber\r\nPublic Domain\r\nCCLI License No. 99'
    )!;
    expect(r.title).toBe('Holy');
    expect(r.ccli).toBe('1156');
    // "Public Domain" is not licence wording, but only the first such line is the author.
    expect(r.author).toBe('Reginald Heber');
    expect(r.text).toBe('Verse\nHoly holy holy');
  });

  it('drops a footer that has no song number but ends in the Terms of Use line', () => {
    const r = parseSongSelectPaste(
      'Verse 1\nLine one\n\n© 2020 Some Music\nFor use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com'
    )!;
    expect(r.text).toBe('Verse 1\nLine one');
    expect(r).toMatchObject({ title: '', ccli: '', author: '' });
  });

  it('keeps a one-line opening when no labelled section follows, since it may be a lyric', () => {
    const r = parseSongSelectPaste('Hallelujah\n\nPraise him\nPraise him\n\nCCLI Song # 12\nAnon')!;
    expect(r.title).toBe('');
    expect(r.text).toBe('Hallelujah\n\nPraise him\nPraise him');
    expect(r.author).toBe('Anon');
  });

  it('leaves ordinary lyrics alone', () => {
    expect(parseSongSelectPaste('Verse 1\nAmazing grace\n\nChorus\nMy chains are gone')).toBeNull();
    // A lyric that happens to mention copyright is not a SongSelect footer.
    expect(parseSongSelectPaste('Verse 1\nLine\n\n© my own song')).toBeNull();
    expect(parseSongSelectPaste('')).toBeNull();
  });
});
