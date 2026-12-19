import { normalizeCcli } from './musicKey';
import { SECTION_LABEL_RE } from './sectionLabel';

// Lyrics copied from CCLI SongSelect arrive as the title, the labelled sections, then a
// licence footer:
//
//   Amazing Grace (My Chains Are Gone)
//
//   Verse 1
//   ...
//
//   CCLI Song # 4768151
//   Chris Tomlin | John Newton | Louie Giglio
//   © 2006 sixsteps Music
//   For use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com
//   CCLI License # 1234567
//
// Pasted as is, the title became its own slide and the footer a last "verse" on the
// projector. This takes the title, the authors and the song number out, and hands back
// only the sections. Anything that does not carry SongSelect's footer is left alone (null).

export interface SongSelectPaste {
  /** The sections, ready for the lyrics box: blocks separated by one blank line. */
  text: string;
  /** The title line above the first section; '' when there was none. */
  title: string;
  /** The authors, comma separated; '' when the footer named none. */
  author: string;
  /** The CCLI song number, digits only; '' when it was missing. */
  ccli: string;
}

const SONG_NO_RE = /^ccli\s+song\s*(?:#|no\.?|number)\s*:?\s*([\d,\s]+)$/i;
const FOOTER_LINE_RE = /^(?:©|\(c\)\s|copyright\b|for use solely with the songselect|ccli\s+licen[cs]e\b|all rights reserved|www\.ccli\.com|note:\s*reproduction)/i;

export function parseSongSelectPaste(raw: string): SongSelectPaste | null {
  const lines = (raw || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim());
  const songNoAt = lines.findIndex((l) => SONG_NO_RE.test(l));
  // The footer starts at the song number; without one, at the first licence line of the
  // last block (an export that dropped the number still ends in the Terms of Use line).
  let footerAt = songNoAt;
  if (footerAt < 0) {
    const lastBlockAt = lines.reduce((at, l, i) => (l === '' && i < lines.length - 1 && lines.slice(i + 1).some(Boolean) ? i + 1 : at), 0);
    const licenceAt = lines.findIndex((l, i) => i >= lastBlockAt && FOOTER_LINE_RE.test(l));
    if (licenceAt < 0 || !lines.slice(licenceAt).some((l) => /songselect|ccli/i.test(l))) return null;
    footerAt = licenceAt;
  }

  const footer = lines.slice(footerAt).filter(Boolean);
  const ccli = songNoAt >= 0 ? normalizeCcli(SONG_NO_RE.exec(lines[songNoAt])![1]) : '';
  // The authors are the one footer line that is neither the number nor licence wording.
  const authorLine = footer.find((l) => !SONG_NO_RE.test(l) && !FOOTER_LINE_RE.test(l)) ?? '';
  const author = authorLine
    .split('|')
    .map((a) => a.trim())
    .filter(Boolean)
    .join(', ');

  const blocks = lines
    .slice(0, footerAt)
    .join('\n')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  // A one-line first block that is not a section label, followed by labelled sections, is
  // the title. Without labels further down a one-line opening might be a lyric, so it stays.
  let title = '';
  if (
    blocks.length > 1 &&
    !blocks[0].includes('\n') &&
    !SECTION_LABEL_RE.test(blocks[0]) &&
    blocks.slice(1).some((b) => SECTION_LABEL_RE.test(b.split('\n')[0]))
  ) {
    title = blocks.shift()!;
  }

  return { text: blocks.join('\n\n'), title, author, ccli };
}
