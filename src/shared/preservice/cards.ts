import type { PreCard, PreCardType, Slide } from '../types';
import { CANVAS_AMBER, CANVAS_GOLD } from '../slideAccents';
import { logoSlide } from '../presentation/core';
import { hasListShape, listTexts, parseListLines } from './listLines';

/** What each kind of pre-service card is called: the card editor's tabs and the page's
 *  header row (docs/ux-vocabulary.md). */
export const PRE_KIND: Record<PreCardType, string> = {
  verse: 'Bible verse',
  list: 'List of items',
  message: 'Big message',
  image: 'Picture',
  logo: 'Church logo'
};

export function preSlideFor(card: PreCard): Slide {
  switch (card.type) {
    case 'message':
      return { kind: 'title', accent: CANVAS_AMBER, title: card.headline || 'Welcome', subtitle: card.subtitle ?? '' };
    case 'verse':
      // Canvas gold, same as buildScriptureSlide — not the operator-UI scripture blue (#48).
      // No translation tag unless the card names one: words the operator typed by hand
      // used to go up labelled KJV whatever they were.
      return { kind: 'scripture', accent: CANVAS_GOLD, ref: card.ref || '', label: card.ref || '', columns: [{ version: card.version ?? '', text: card.text || '' }] };
    case 'list': {
      // Parsed here as well as in the editor: cards saved before the editor stripped
      // markers have "- " baked into their stored text (#50). A list with sections,
      // sub-items or gaps carries its shape in `list`; a plain one is points alone.
      const list = parseListLines(card.points || [], { sections: card.shaped === true });
      const slide: Slide = { kind: 'title', accent: CANVAS_AMBER, title: card.title, points: listTexts(list) };
      if (hasListShape(list)) slide.list = list;
      return slide;
    }
    case 'image':
      return { kind: 'image', src: card.src || '' };
    case 'logo':
    default:
      return logoSlide();
  }
}

export function nextEnabledIdx(cards: PreCard[], from: number, dir: 1 | -1): number {
  const n = cards.length;
  if (n === 0) return from;
  let i = from;
  for (let k = 0; k < n; k++) {
    i = (i + dir + n) % n;
    if (cards[i].enabled) return i;
  }
  return from;
}
