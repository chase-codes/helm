import { norm } from '../shared/search/fuzzy'
import { rawWordStart } from '../shared/search/messageQuery'
import { QUOTE_ROWS, type QuoteCandidate, type QuoteRow } from '../shared/search/messageScore'

// A story can have a different word order and several sentences between
// clues. Keep the search local even in a transcript filed as one paragraph.
const STORY_WORDS = 80
export const MIN_STORY_WEIGHT = 8
export interface StoryTerm {
  token: string
  weight: number
  order?: number
}

interface Hit extends StoryTerm {
  word: string
  at: number
}

export interface Passage {
  row: QuoteCandidate
  evidence: number
  score: number
  anchor: number
  words: string[]
}

function passage(row: QuoteCandidate, terms: Map<string, StoryTerm>): Passage | null {
  const words = (row.ntext ?? norm(row.text)).split(' ')
  const hits: Hit[] = []
  for (let at = 0; at < words.length; at++) {
    const term = terms.get(words[at])
    if (term) hits.push({ ...term, at, word: words[at] })
  }
  let best = 0
  let evidence = 0
  let start = 0
  let end = 0
  const seen = new Map<string, number>()
  for (let i = 0; i < hits.length; i++) {
    seen.clear()
    let total = 0
    for (let j = i; j < hits.length; j++) {
      const { token, at, weight } = hits[j]
      const distance = at - hits[i].at
      if (distance >= STORY_WORDS) break
      const prior = seen.get(token) ?? 0
      if (weight <= prior) continue
      seen.set(token, weight)
      total += weight - prior
      if (seen.size < 2) continue
      evidence = Math.max(evidence, total)
      const score = total / (1 + distance / 150)
      if (score > best) {
        best = score
        start = i
        end = j
      }
    }
  }
  if (best < MIN_STORY_WEIGHT) return null
  // Land on the most distinctive detail, with a preference for clues
  // appearing together on the same line. Keep the original text intact.
  const group = hits.slice(start, end + 1)
  const spellings = [...new Set(group.map((h) => h.word))]
  // The screen picker counts only this many words past matchStart.
  const budget = spellings.length + 3
  let high = 0
  let anchor = 0
  for (const hit of group) {
    seen.clear()
    for (const other of group) {
      if (other.at < hit.at || other.at - hit.at >= budget) continue
      seen.set(other.token, Math.max(other.weight, seen.get(other.token) ?? 0))
    }
    let score = 0
    for (const weight of seen.values()) score += weight
    if (score > high) {
      high = score
      anchor = hit.at
    }
  }
  return { row, evidence, score: best, anchor, words: spellings }
}

export function rankStories(
  quotes: QuoteRow[],
  rows: QuoteCandidate[],
  terms: Map<string, StoryTerm>,
  context: Passage[] = [],
  possible = 0
): QuoteRow[] {
  const stories = rows.map((row) => passage(row, terms)).filter((x) => x !== null)
  const base = singleStories(quotes, stories)
  if (!context.length) return base
  const strongest = stories.reduce((s, p) => Math.max(s, p.evidence), 0)
  // A longer passage gets more chances to match by accident. Require
  // most of the available clue weight and a clear win over even the
  // *undiscounted* evidence in any one strong paragraph. Promote only
  // one new row. Other readings can fill empty slots.
  context.sort((a, b) => b.score - a.score)
  const high = context[0]
  const promote =
    high.score >= 11 && high.evidence >= possible * 0.8 && high.score > strongest * 1.1
  const options = context
    .filter((c) => c.score >= high.score * 0.8 && c.score >= strongest * 0.8)
    .slice(0, QUOTE_ROWS)
    .map(detail)
  const ordered = promote ? [options[0], ...base, ...options.slice(1)] : [...base, ...options]
  return unique(ordered)
}

const key = (row: QuoteRow): string => row.msgId + ':' + row.ord
const detail = (x: Passage): QuoteRow => ({
  ...x.row,
  matchStart: rawWordStart(x.row.text, x.anchor),
  matchWords: x.words
})

function singleStories(quotes: QuoteRow[], stories: Passage[]): QuoteRow[] {
  if (!stories.length) return quotes
  stories.sort(
    (a, b) =>
      b.score - a.score ||
      (a.row.msgId < b.row.msgId ? -1 : a.row.msgId > b.row.msgId ? 1 : 0) ||
      a.row.ord - b.row.ord
  )
  const high = stories[0].score
  // When both readings point to the same story, preserve the ordering
  // based on the operator's wording. Fill spare slots with other readings.
  const current = quotes.length ? stories.find((x) => key(x.row) === key(quotes[0])) : undefined
  const promote = high >= 9 && (!current || current.score < high * 0.75)
  const matches = stories.filter((x) => x.score >= high * 0.65)
  // Preserve the first three wording hits even if there are dozens of
  // retellings. Where the two rankings agree on the paragraph, use the
  // clue cluster for its preview and cue rather than a weak fuzzy match.
  const suggested = matches.slice(0, QUOTE_ROWS).map(detail)
  const ordered = promote
    ? [...suggested.slice(0, 5), ...quotes.slice(0, 3), ...suggested.slice(5), ...quotes.slice(3)]
    : [...quotes.map((q, i) => (i === 0 && current ? detail(current) : q)), ...suggested]
  return unique(ordered)
}

function unique(ordered: QuoteRow[]): QuoteRow[] {
  const seen = new Set<string>()
  return ordered
    .filter((row) => {
      const id = key(row)
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    .slice(0, QUOTE_ROWS)
}
