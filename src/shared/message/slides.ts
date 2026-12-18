import type { Message, Slide } from '../types';
import { MESSAGE_ACCENT } from '../slideAccents';
import { partText, type QuotePart } from './sentences';

export { MESSAGE_ACCENT };

export function keyForMessageQuote(msgId: string, ord: number): string {
  return `msg:${msgId}:${ord}`;
}
export function keyForReading(msgId: string): string {
  return `read:${msgId}`;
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
export function buildReadingSlide(msg: Message, activeOrd: number): Slide {
  return {
    kind: 'reading', accent: MESSAGE_ACCENT, label: msg.title, title: msg.title,
    source: `Tape ${msg.tapeNo}`,
    paras: msg.paragraphs.map(({ label, text }) => ({ label, text })),
    activeOrd,
  };
}
