// Finding known text (a Bible verse, a sentence of a tape) inside a stretch of the pastor's
// notes. The notes are typed by hand around pasted text, so the match has to survive verse
// numbers, missing punctuation and a changed word, and it has to know WHERE in the notes
// the text sits: Genesis 1 says "And the evening and the morning were the ... day" six
// times, and only one verse may claim each printing of it.
import { norm } from '../search/fuzzy'

export const wordsOf = (s: string): string[] => norm(s).split(' ').filter(Boolean)

/** A stretch of notes, indexed by where each run of three words starts. */
export interface Block {
  tokens: string[]
  /** Character offset, in the text the block was made from, of the word each token is in. */
  pos: number[]
  at: Map<string, number[]>
}

const GRAM = 3

export function indexBlock(text: string): Block {
  const tokens: string[] = []
  const pos: number[] = []
  // Word by word, so every token knows where it came from. `norm` can make two tokens of
  // one word ("him;and"): both keep the word's offset.
  for (const m of text.matchAll(/\S+/g)) {
    // A verse number stuck to its first word ("35Jesus wept", as a superscript comes out
    // of Word or a PDF) is a number and a word. "1st" and "2nd" are left whole.
    const word = m[0].replace(/^(\W{0,2})(\d{1,3})(?=[A-Za-z])(?!(?:st|nd|rd|th)\b)/i, '$1$2 ')
    for (const t of wordsOf(word)) {
      tokens.push(t)
      pos.push(m.index ?? 0)
    }
  }
  const at = new Map<string, number[]>()
  for (let i = 0; i + GRAM <= tokens.length; i++) {
    const g = `${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`
    const list = at.get(g)
    if (list) list.push(i)
    else at.set(g, [i])
  }
  return { tokens, pos, at }
}

/** True when the character offset falls inside the hit: after its first word, and no
 * later than its last. What tells a verse number in pasted text ("...whose name was
 * John. 7 The same...") from a real reference that follows the text. */
export function hitHolds(block: Block, hit: Hit, offset: number): boolean {
  return offset > block.pos[hit.start] && offset <= block.pos[hit.end - 1]
}

export interface Hit {
  /** Share of the text's words that sit in the block inside a run of three, in order.
   * 0 to 1. Counted in words, not runs, so one changed word in a short verse costs one
   * word and not half the verse. */
  score: number
  /** How many three-word runs of the text were found. */
  aligned: number
  /** Where in the block the text sits: token positions, end exclusive. */
  start: number
  end: number
}

/** How far a run may drift from the line the rest sit on: a verse number or a dropped word
 * in the notes shifts everything after it by one. */
const DRIFT = 2

/** Where `tokens` best sits in the block, or null when not one run of it is there. */
export function align(block: Block, tokens: string[]): Hit | null {
  if (tokens.length === 0) return null
  if (tokens.length < GRAM) {
    // Too short for a run of three ("Jesus wept."): the words, side by side, or nothing.
    for (let p = 0; p + tokens.length <= block.tokens.length; p++) {
      if (tokens.every((t, i) => block.tokens[p + i] === t))
        return { score: 1, aligned: 1, start: p, end: p + tokens.length }
    }
    return null
  }
  const grams = tokens.length - GRAM + 1
  // offset -> the runs of the text found at that offset in the block
  const byOffset = new Map<number, number[]>()
  for (let i = 0; i < grams; i++) {
    const ps = block.at.get(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`)
    if (!ps) continue
    for (const p of ps) {
      const d = p - i
      const list = byOffset.get(d)
      if (list) list.push(i)
      else byOffset.set(d, [i])
    }
  }
  let best: Hit | null = null
  for (const d of byOffset.keys()) {
    const seen = new Set<number>()
    let lo = Infinity
    let hi = -Infinity
    for (let k = d - DRIFT; k <= d + DRIFT; k++) {
      const list = byOffset.get(k)
      if (!list) continue
      for (const i of list) {
        seen.add(i)
        if (i + k < lo) lo = i + k
        if (i + k + GRAM > hi) hi = i + k + GRAM
      }
    }
    if (best && seen.size <= best.aligned) continue
    const covered = new Set<number>()
    for (const i of seen) for (let k = 0; k < GRAM; k++) covered.add(i + k)
    best = { score: covered.size / tokens.length, aligned: seen.size, start: lo, end: hi }
  }
  return best
}

/** Printed in full, near enough: three words in five, in order, survive a typo or two. */
export const FULL = 0.6
/** Or a good long run of it: the pastor printed part of a long verse or sentence. */
export const LONG_RUN = 6

export const isPrinted = (h: Hit | null): h is Hit =>
  h !== null && (h.score >= FULL || h.aligned >= LONG_RUN)

/**
 * The candidates that are really printed in the block, best first, each owning its own
 * stretch of it: a candidate that sits mostly inside a stretch a better one already took
 * is that one's echo (a refrain, a repeated opening), not a second printing.
 */
export function claim<T>(cands: { item: T; hit: Hit | null }[]): { item: T; hit: Hit }[] {
  const good = cands.filter((c): c is { item: T; hit: Hit } => isPrinted(c.hit))
  good.sort((a, b) => b.hit.score - a.hit.score || b.hit.aligned - a.hit.aligned)
  const taken: Hit[] = []
  const out: { item: T; hit: Hit }[] = []
  for (const c of good) {
    const len = Math.max(1, c.hit.end - c.hit.start)
    let overlap = 0
    for (const t of taken)
      overlap += Math.max(0, Math.min(t.end, c.hit.end) - Math.max(t.start, c.hit.start))
    if (overlap * 2 > len) continue
    taken.push(c.hit)
    out.push(c)
  }
  return out
}
