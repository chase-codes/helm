import type { QuoteCandidate } from '../shared/search/messageScore'
import { norm } from '../shared/search/fuzzy'
import { MIN_STORY_WEIGHT, type Passage, type StoryTerm } from './messageStory'

const MAX_GAP = 4
const MAX_WORDS = 400
const MAX_WINDOWS = 24

// An inexpensive shortlist only. Helm writes a tape in ordinal order in one
// transaction, so successive rowids usually mean successive paragraphs.
// Never infer actual adjacency from rowids when scoring or returning a hit.
export function contextIds(
  touched: number[],
  masks: Uint32Array,
  weights: number[],
  starts: number[]
): number[] {
  // Masks are scratch space, cleared before each use. The query uses
  // bits 0..29. A boundary must not spend any of the 24 shortlist slots.
  const boundary = 1 << 30
  for (const start of starts) masks[start] |= boundary
  const windows: { from: number; gap: number; score: number }[] = []
  for (const from of touched) {
    let mask = masks[from] & ~boundary
    for (let gap = 1; gap <= MAX_GAP; gap++) {
      const next = masks[from + gap]
      if (next & boundary) break
      if (!next) continue
      // A clue repeated at the far end of a long paragraph might lie
      // outside the local match. Prefer complementary lists, but allow
      // a subsumed pair through to the actual word-distance check.
      const redundant = !(next & ~mask) || !(mask & ~next)
      mask |= next
      if (!(mask & (mask - 1))) continue
      let total = 0
      for (let bits = mask; bits; bits &= bits - 1) total += weights[31 - Math.clz32(bits & -bits)]
      if (total < MIN_STORY_WEIGHT) continue
      const score = ((redundant ? 0.5 : 1) * total) / (1 + gap * 0.05)
      // Bound work even when thousands of windows share the same two clues.
      let index = windows.length
      while (index > 0) {
        const prior = windows[index - 1]
        if (prior.score > score || (prior.score === score && prior.from <= from)) break
        index--
      }
      if (index === MAX_WINDOWS) continue
      windows.splice(index, 0, { from, gap, score })
      if (windows.length > MAX_WINDOWS) windows.pop()
    }
  }
  const ids = new Set<number>()
  for (const { from, gap } of windows) {
    for (let i = 0; i <= gap; i++) ids.add(from + i)
  }
  return [...ids]
}

interface Detail extends StoryTerm {
  word: string
  at: number
  position: number
  row: QuoteCandidate
}

// Score the incident separately from the paragraph the operator can select.
// Neither offsets nor words in a result may refer to another paragraph.
export function contextPassages(rows: QuoteCandidate[], terms: Map<string, StoryTerm>): Passage[] {
  if (rows.length < 2) return []
  const ordered = rows
    .slice()
    .sort((a, b) => (a.msgId < b.msgId ? -1 : a.msgId > b.msgId ? 1 : a.ord - b.ord))
  const hits: Detail[] = []
  let position = 0
  let prev: QuoteCandidate | undefined
  for (const row of ordered) {
    // A missing paragraph or a change of tape breaks every open window.
    if (prev && (prev.msgId !== row.msgId || prev.ord + 1 !== row.ord)) position += MAX_WORDS
    const body = (row.ntext ?? norm(row.text)).split(' ')
    for (let at = 0; at < body.length; at++) {
      // In a long import, the middle cannot be near a paragraph boundary.
      if (at >= MAX_WORDS && body.length - at >= MAX_WORDS) continue
      const term = terms.get(body[at])
      if (term) hits.push({ ...term, word: body[at], at, position: position + at, row })
    }
    position += body.length
    prev = row
  }
  const best = new Map<QuoteCandidate, Passage>()
  const seen = new Map<string, number>()
  const local = new Set<string>()
  for (let i = 0; i < hits.length; i++) {
    const first = hits[i]
    if (first.row === hits[hits.length - 1].row) break
    seen.clear()
    let total = 0
    let anchor = first
    let localRow = first.row
    local.clear()
    for (let j = i; j < hits.length; j++) {
      const hit = hits[j]
      const distance = hit.position - first.position
      if (distance >= MAX_WORDS || hit.row.ord - first.row.ord > MAX_GAP) break
      if (hit.row !== localRow) {
        local.clear()
        localRow = hit.row
      }
      local.add(hit.token)
      const prior = seen.get(hit.token) ?? 0
      if (hit.weight <= prior) continue
      seen.set(hit.token, hit.weight)
      total += hit.weight - prior
      // The last remembered clue often names the desired line. Choose
      // that occurrence, even when the operator gave events in reverse.
      if ((hit.order ?? 0) >= (anchor.order ?? 0)) anchor = hit
      if (hit.row === first.row || prior || local.size === seen.size) continue
      const score = total / (1 + distance / 1000)
      if (score < MIN_STORY_WEIGHT || score <= (best.get(anchor.row)?.score ?? 0)) continue
      // The screen picker scans forward from the anchor. Other clues
      // repeated on a later screen must not pull the cue off this line.
      best.set(anchor.row, {
        row: anchor.row,
        evidence: total,
        score,
        anchor: anchor.at,
        words: [anchor.word]
      })
    }
  }
  return [...best.values()]
}
