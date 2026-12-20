import { MESSAGE_WORD_RE } from '../../shared/search/messageQuery'
import { norm } from '../../shared/search/fuzzy'
import { highlightTokens, snippetAround, type HighlightSeg } from '../../shared/search/highlight'
import { splitSentences } from '../../shared/message/sentences'
import { quoteScreens, screenHolding } from '../../shared/message/screens'
import type { QuoteRow } from '../../shared/types'

export interface QuoteTarget {
  screen: number
  sentence: number
  text: string
}

// Use the words actually found by the ranker, even for a contraction, typo or
// unfinished word. Fuzzy matching afresh in every sentence bolded unrelated words
// in sentences that didn't contain the query (e.g. "trust" for "trump").
export function messageHighlights(text: string, words: string[]): HighlightSeg[] {
  if (!words.length) return [{ text, hit: false }]
  const hits = new Set(words)
  const pieces: HighlightSeg[] = []
  let end = 0
  for (const m of text.matchAll(MESSAGE_WORD_RE)) {
    if (!hits.has(norm(m[0]))) continue
    if (m.index > end) pieces.push({ text: text.slice(end, m.index), hit: false })
    pieces.push({ text: m[0], hit: true })
    end = m.index + m[0].length
  }
  if (end < text.length) pieces.push({ text: text.slice(end), hit: false })
  return pieces
}

// The cue, preview and sentence picker all follow the same match. The offset is
// into the original transcript, so don't assume single spaces between sentences.
export function messageHit(
  row: QuoteRow,
  tokens: string[]
): { target: QuoteTarget; preview: HighlightSeg[] } {
  const { text, matchStart, matchWords } = row
  const sentences = splitSentences(text)
  const screens = quoteScreens(sentences)
  let sentence = 0
  let screen = 0
  let snippet = text
  if (matchStart !== undefined) {
    // A match can start at the end of one screen and continue on the
    // next. Count the actual hit words around that occurrence only.
    const remaining = new Set(matchWords)
    const scores = screens.map(() => 0)
    let from = 0
    let budget = (matchWords?.length ?? 0) + 3
    let best = -1
    let at = 0
    for (let i = 0; i < sentences.length; i++) {
      const end = text.indexOf(sentences[i], from) + sentences[i].length
      if (end > matchStart) {
        while (screens[at].to < i) at++
        const before = scores[at]
        for (const word of text.slice(Math.max(from, matchStart), end).matchAll(MESSAGE_WORD_RE)) {
          if (remaining.delete(norm(word[0]))) scores[at]++
          if (--budget <= 0 || !remaining.size) break
        }
        if (scores[at] > best) {
          if (at !== screen || !before) sentence = i
          screen = at
          best = scores[at]
        }
        if (budget <= 0 || !remaining.size) break
      }
      from = end
    }
    if (matchStart > 20) {
      const gap = text.indexOf(' ', matchStart - 20)
      snippet = '… ' + text.slice(gap >= 0 && gap < matchStart ? gap + 1 : matchStart)
    }
  } else if (matchWords?.length !== 0) {
    screen = screenHolding(text, tokens)
    sentence = screens[screen].from
    snippet = snippetAround(text, tokens, 20, { modern: false })
  }
  // A rail row shows three lines. Bound the invisible DOM and highlighting work.
  if (snippet.length > 320) {
    const gap = snippet.lastIndexOf(' ', 320)
    snippet = snippet.slice(0, gap > 200 ? gap : 320) + '…'
  }
  const sc = screens[screen]
  return {
    target: {
      screen,
      sentence,
      text: screens.length > 1 ? sentences.slice(sc.from, sc.to + 1).join(' ') : text
    },
    preview: matchWords
      ? messageHighlights(snippet, matchWords)
      : highlightTokens(snippet, tokens, { modern: false, strict: true, whole: true })
  }
}
