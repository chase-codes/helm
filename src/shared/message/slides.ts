import type { Message, Slide } from '../types';
import { MESSAGE_ACCENT } from '../slideAccents';
import { partText, type QuotePart } from './sentences';

export { MESSAGE_ACCENT };

export function keyForMessageQuote(msgId: string, ord: number): string {
  return `msg:${msgId}:${ord}`;
}
/** Split at the last colon because a tape id may contain colons. */
export function parseMessageQuoteKey(key: string | null): { msgId: string; ord: number } | null {
  const match = key?.match(/^msg:(.+):([0-9]+)$/);
  return match ? { msgId: match[1], ord: Number(match[2]) } : null;
}

/** `part` narrows the slide to some of the paragraph's sentences. The KEY stays the
 * paragraph's (`keyForMessageQuote`): a part is the same quote shown shorter, so the LIVE
 * and QUEUED signals, the schedule and `sameFlow` all keep reading it as that paragraph,
 * and main's `applyCue` hot-updates the screen when only the part changes.
 *
 * `screen` names which screen of a long paragraph this is (see screens.ts): the source line
 * then ends "· 2 of 3", so the congregation knows more of the quote is coming. A part the
 * operator picked by hand passes none and goes up as written, with nothing added. */
export function buildQuoteSlide(msg: Message, ord: number, part?: QuotePart | null, screen?: QuoteScreenOf | null): Slide {
  const p = msg.paragraphs[Math.max(0, Math.min(ord, msg.paragraphs.length - 1))];
  const ref = `Tape ${msg.tapeNo} · ¶${p.label}`;
  const of = screen && screen.of > 1 ? ` · ${screen.n} of ${screen.of}` : '';
  return { kind: 'quote', accent: MESSAGE_ACCENT, label: ref, text: partText(p.text, part), source: `${msg.title} · ${ref}${of}` };
}
/** Screen `n` (from 1) of a paragraph's `of` screens. */
export interface QuoteScreenOf { n: number; of: number }
