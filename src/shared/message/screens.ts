import { splitSentences, type QuotePart } from './sentences';
import { norm } from '../search/fuzzy';

/** The most words one screen of a quote holds before the paragraph is split (Chase,
 * 2026-12-17). Measured on the full library: at 55 words a quote stays at the slide's full
 * size, about five lines on a 1080p screen, where a 150-word paragraph shrank to a 13-line
 * wall. The middle paragraph (65 words) is two screens or one; 99 in 100 are five or fewer. */
export const QUOTE_SCREEN_WORDS = 55;

const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** A paragraph's screens: runs of whole sentences of at most `maxWords` words each, as
 * parts (sentence indices, both ends inclusive). A paragraph that fits is one screen
 * covering every sentence. A single sentence longer than `maxWords` is a screen of its own:
 * a sentence is never cut.
 *
 * Splits into as few screens as the limit allows, then evens them out, so a 162-word
 * paragraph reads 52 / 54 / 56 rather than 55 / 55 / 52, and never ends on a lonely line. */
export function quoteScreens(sentences: string[], maxWords = QUOTE_SCREEN_WORDS): QuotePart[] {
  const n = sentences.length;
  if (n <= 1) return [{ from: 0, to: Math.max(0, n - 1) }];
  const words = sentences.map(wordCount);
  const prefix = [0];
  for (const w of words) prefix.push(prefix[prefix.length - 1] + w);
  const total = prefix[n];
  if (total <= maxWords) return [{ from: 0, to: n - 1 }];
  const chunk = (j: number, i: number): number => prefix[i] - prefix[j];
  const allowed = (j: number, i: number): boolean => i - j === 1 || chunk(j, i) <= maxWords;

  // Fewest screens: count[i] = fewest screens for the first i sentences.
  const count = new Array<number>(n + 1).fill(Infinity);
  count[0] = 0;
  for (let i = 1; i <= n; i++)
    for (let j = i - 1; j >= 0 && allowed(j, i); j--) count[i] = Math.min(count[i], count[j] + 1);

  // Among splits with that many screens, the most even: least squared distance from the
  // average screen. Only states on a fewest-screens path are kept.
  const target = total / count[n];
  const cost = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(-1);
  cost[0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = i - 1; j >= 0 && allowed(j, i); j--) {
      if (count[j] + 1 !== count[i] || cost[j] === Infinity) continue;
      const c = cost[j] + (chunk(j, i) - target) ** 2;
      if (c < cost[i]) {
        cost[i] = c;
        from[i] = j;
      }
    }
  }
  const out: QuotePart[] = [];
  for (let i = n; i > 0; i = from[i]) out.unshift({ from: from[i], to: i - 1 });
  return out;
}

/** Screens of a paragraph's text (see `quoteScreens`). */
export const paragraphScreens = (text: string, maxWords = QUOTE_SCREEN_WORDS): QuotePart[] =>
  quoteScreens(splitSentences(text), maxWords);

/** The screen this part is exactly, as an index, or -1. */
export const screenIndexOf = (screens: QuotePart[], part: QuotePart | null): number =>
  part ? screens.findIndex((s) => s.from === part.from && s.to === part.to) : -1;

/** The screen of a long paragraph where a search matched: the one holding the most of the
 * typed words (a word counts when a paragraph word starts with it, as the search's own
 * prefixes do), the first on a tie, 0 when none does. Picking a search result lands there,
 * so the quote that matched is the one cued, not the paragraph's opening lines. */
export function screenHolding(text: string, tokens: string[], maxWords = QUOTE_SCREEN_WORDS): number {
  const sentences = splitSentences(text);
  const screens = quoteScreens(sentences, maxWords);
  if (screens.length <= 1 || !tokens.length) return 0;
  let best = 0;
  let bestN = 0;
  screens.forEach((sc, i) => {
    const words = norm(sentences.slice(sc.from, sc.to + 1).join(' ')).split(' ');
    const n = tokens.filter((t) => words.some((w) => w.startsWith(t))).length;
    if (n > bestN) {
      best = i;
      bestN = n;
    }
  });
  return best;
}
