// Verse-text search over one translation, held in memory.
//
// A Bible is small: 31,000 verses, 790,000 words, 13,000 different ones. Held as arrays it
// is a few megabytes and every verse can be weighed on every keystroke in a few
// milliseconds, which an FTS candidate gate could not do: the gate had to agree with the
// scorer word for word, and where it did not ("if god IS for us", against "if God be for
// us") the right verse was never looked at and the rail said nothing matched.
//
// What a query finds:
//  - a verse that holds every word typed (the count in the header), best first;
//  - for three words or more, verses that hold MOST of it, weighed by how rare each word
//    is, so a misquote or another translation's wording still lands ("the truth will set
//    you free" against "the truth shall make you free"). These are flagged `near`.
// One score orders both: the weight of the words a verse holds, plus the weight of each
// neighbouring pair of typed words it says in the same order. So a verse that says the
// phrase outranks one that merely contains its words, even one word short.
import { matchDist, matchTol, norm, stem, stemsPair } from './fuzzy'
import { foldCompoundNames, parseVerseQuery, type VerseHit } from './verseScore'
import { modernWord } from './wording'
import { canonicalBookIndex } from '../scripture/books'
import { fameRank } from '../scripture/famous'

export interface VerseRow { book: string; chapter: number; verse: number; text: string }

export interface VerseIndex {
  /** Verses in the order of the Bible. */
  rows: VerseRow[]
  bookOf: Uint8Array
  books: string[]
  /** `words[off[i] .. off[i+1])` are verse i's words, as ids into `vocab`. */
  off: Uint32Array
  words: Uint32Array
  /** Every different word, sorted, in modern spelling (see wording.ts). */
  vocab: string[]
  /** `post[postOff[w] .. postOff[w+1])` are the verses holding word w, ascending. */
  postOff: Uint32Array
  post: Uint32Array
  fame: Uint16Array
  /** Scratch, sized to the index and cleared after each search. */
  wmask: Uint32Array
  wexact: Uint32Array
  vmask: Uint32Array
  cache: Map<string, TokenMatch>
}

/** The vocabulary words one typed word stands for. */
interface TokenMatch { ids: number[]; exact: number; verses: number; guessed: boolean }


export function buildVerseIndex(input: VerseRow[]): VerseIndex {
  const rows = [...input].sort(
    (a, b) => canonicalBookIndex(a.book) - canonicalBookIndex(b.book) || a.chapter - b.chapter || a.verse - b.verse
  )
  const n = rows.length
  // modernWord is a dozen string tests; a Bible says 13,000 different words 790,000 times.
  const modern = new Map<string, string>()
  const split = rows.map((r) =>
    norm(foldCompoundNames(r.text)).split(' ').filter(Boolean).map((w) => {
      let m = modern.get(w)
      if (m === undefined) modern.set(w, (m = modernWord(w)))
      return m
    })
  )
  const vocab = [...new Set(split.flat())].sort()
  const idOf = new Map(vocab.map((w, i) => [w, i]))
  const off = new Uint32Array(n + 1)
  for (let i = 0; i < n; i++) off[i + 1] = off[i] + split[i].length
  const words = new Uint32Array(off[n])
  const count = new Uint32Array(vocab.length + 1)
  const seen = new Int32Array(vocab.length).fill(-1)
  for (let i = 0; i < n; i++) {
    let k = off[i]
    for (const w of split[i]) {
      const id = idOf.get(w) as number
      words[k++] = id
      if (seen[id] !== i) { seen[id] = i; count[id + 1]++ }
    }
  }
  const postOff = new Uint32Array(vocab.length + 1)
  for (let w = 0; w < vocab.length; w++) postOff[w + 1] = postOff[w] + count[w + 1]
  const post = new Uint32Array(postOff[vocab.length])
  const fill = postOff.slice(0, vocab.length)
  seen.fill(-1)
  for (let i = 0; i < n; i++) {
    for (let k = off[i]; k < off[i + 1]; k++) {
      const id = words[k]
      if (seen[id] !== i) { seen[id] = i; post[fill[id]++] = i }
    }
  }
  const books: string[] = []
  const bookOf = new Uint8Array(n)
  const fame = new Uint16Array(n)
  rows.forEach((r, i) => {
    if (books[books.length - 1] !== r.book) books.push(r.book)
    bookOf[i] = books.length - 1
    fame[i] = fameRank(r.book, r.chapter, r.verse)
  })
  return {
    rows, bookOf, books, off, words, vocab, postOff, post, fame,
    wmask: new Uint32Array(vocab.length), wexact: new Uint32Array(vocab.length), vmask: new Uint32Array(n),
    cache: new Map()
  }
}

/** First index in the sorted vocabulary that is >= `s`. */
function lowerBound(vocab: string[], s: string): number {
  let lo = 0, hi = vocab.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (vocab[mid] < s) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * The words of this translation a typed word stands for, most certain first:
 *  - the word itself, and its other endings ("praising" for "praise");
 *  - a longer word it starts. Always for the word still being typed; for a finished word
 *    only when the translation has no such word of its own, so "zacch" finds Zaccheus but
 *    "you" is never "young";
 *  - only when none of those exists is it taken for a typo and matched to the nearest
 *    spellings in the vocabulary ("zacchaeus" finds Zaccheus; "los" never drifts to "son").
 * The tiers and distances are `matchDist`'s.
 */
function matchToken(ix: VerseIndex, t: string, typing: boolean): TokenMatch {
  const key = `${t}|${typing ? 1 : 0}`
  const hit = ix.cache.get(key)
  if (hit) return hit
  const { vocab } = ix
  const ids: number[] = []
  let exact = -1
  let guessed = false
  const at = lowerBound(vocab, t)
  if (vocab[at] === t) { exact = at; ids.push(at) }
  // Other endings: every word sharing a stem starts with most of that stem.
  if (t.length >= 4) {
    const st = stem(t)
    const head = st.slice(0, Math.max(3, st.length - 1))
    for (let i = lowerBound(vocab, head); i < vocab.length && vocab[i].startsWith(head); i++) {
      if (i !== exact && stemsPair(t, vocab[i])) ids.push(i)
    }
  }
  const digits = /^[0-9]+$/.test(t)
  if (typing || (exact === -1 && (t.length >= 3 || digits))) {
    for (let i = exact === -1 ? at : at + 1; i < vocab.length && vocab[i].startsWith(t); i++) if (!ids.includes(i)) ids.push(i)
  }
  if (!ids.length && t.length >= 3 && !digits) {
    const tol = matchTol(t.length)
    let best = tol + 1
    for (let i = 0; i < vocab.length; i++) {
      const d = matchDist(t, vocab[i])
      if (d > tol || d > best) continue
      if (d < best) { best = d; ids.length = 0 }
      ids.push(i)
    }
    guessed = ids.length > 0
  }
  const verses = new Set<number>()
  for (const id of ids) for (let p = ix.postOff[id]; p < ix.postOff[id + 1]; p++) verses.add(ix.post[p])
  const m: TokenMatch = { ids, exact, verses: verses.size, guessed }
  if (ix.cache.size > 4000) ix.cache.clear()
  ix.cache.set(key, m)
  return m
}

/** How many close matches a search may add. They are a rescue for a misquote or another
 * translation's wording, not a second list: if the verse is not among the first few, more
 * rows of near-misses will not find it. */
export const NEAR_ROWS = 5
/** A close match scores at least this share of the query's weight, counting what it says
 * in order: "come to me all" is worth having though "weary" is missing. */
const NEAR_SHARE = 0.6
/** What each further word of an unbroken run adds, on top of its pair. */
const RUN_BONUS = 1
/** ...and holds at least this share of it in words alone. */
const NEAR_FLOOR = 0.4
/** The weight of a typed word this translation does not have at all. It cannot tell one
 * verse from another, so it must not drown the words that can ("be ANXIOUS for nothing"):
 * an ordinary word's worth, and never more than the query's own words average. */
const UNKNOWN_WEIGHT = 2
/** The most a word counts for when it was only matched by guessing at a typo: the guess
 * may be wrong ("anxious" is not "envious"), so it cannot be what a verse stands or falls on. */
const GUESSED_WEIGHT = 3
/** The most any word counts for. Past this, rarer is not more telling. */
const MAX_WEIGHT = 6
const MAX_TOKENS = 30

export interface VerseSearchOptions {
  limit?: number
  /** Only verses of this book. */
  book?: string
}

export interface VerseIndexResult {
  hits: VerseHit[]
  /** Verses holding every word typed. Close matches are not counted. */
  total: number
  /** A verse says the whole query (two words or more), in order with nothing between. */
  phrase: boolean
}

const popcount = (x: number): number => {
  x -= (x >>> 1) & 0x55555555
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

export function searchVerseIndex(ix: VerseIndex, q: string, { limit = 50, book }: VerseSearchOptions = {}): VerseIndexResult {
  const none: VerseIndexResult = { hits: [], total: 0, phrase: false }
  const parsed = parseVerseQuery(q)
  const tokens = parsed.tokens.slice(0, MAX_TOKENS).map(modernWord)
  const n = tokens.length
  if (!n) return none
  const bookId = book === undefined ? -1 : ix.books.indexOf(book)
  if (book !== undefined && bookId === -1) return none
  // The last word is still being typed unless a space (or the closing quote) follows it.
  const typing = !/[\s"]$/.test(q)
  // One or two letters with nothing longer beside them match half the Bible and mean
  // nothing yet; answer at once instead of weighing 31,000 verses for it.
  if (!tokens.some((t) => t.length >= 3)) return none

  const N = ix.rows.length
  const matches = tokens.map((t, j) => matchToken(ix, t, typing && j === n - 1))
  // How telling each word is: the fewer verses say it, the more it counts.
  const weight = matches.map((m) =>
    m.verses === 0 ? -1 : Math.min(m.guessed ? GUESSED_WEIGHT : MAX_WEIGHT, Math.max(0.15, Math.log((N + 1) / (m.verses + 1))))
  )
  const known = weight.filter((w) => w >= 0)
  const unknown = known.length ? Math.min(UNKNOWN_WEIGHT, known.reduce((a, b) => a + b, 0) / known.length) : UNKNOWN_WEIGHT
  for (let j = 0; j < n; j++) if (weight[j] < 0) weight[j] = unknown
  const total = weight.reduce((a, b) => a + b, 0)
  const all = n === 32 ? 0xffffffff : (1 << n) - 1
  // Two typed neighbours said as neighbours. The mean, not the smaller: "come to me" is
  // three small words, and saying them in that order is still telling.
  const pairWeight = (a: number, b: number): number => (weight[a] + weight[b]) / 2

  const { wmask, wexact, vmask, off, words, post, postOff } = ix
  const touched: number[] = []
  matches.forEach((m, j) => {
    const bit = 1 << j
    for (const id of m.ids) {
      if (wmask[id] === 0) touched.push(id)
      wmask[id] |= bit
      if (id === m.exact) wexact[id] |= bit
      for (let p = postOff[id]; p < postOff[id + 1]; p++) vmask[post[p]] |= bit
    }
  })

  // Close matches: only for three words or more, never for a quoted phrase.
  const nearTier = !parsed.phrase && n >= 3
  // Words of three letters or more: a close match needs two of them, or "the … is my" would
  // admit a verse on its small words alone.
  let strong = 0
  tokens.forEach((t, j) => { if (t.length >= 3) strong |= 1 << j })

  interface Scored { i: number; s: number; near: boolean; lead: number }
  const exactHits: Scored[] = []
  const nearHits: Scored[] = []
  let answered = false
  const last = 1 << (n - 1)
  for (let i = 0; i < N; i++) {
    const have = vmask[i]
    if (have === 0) continue
    vmask[i] = 0
    if (bookId !== -1 && ix.bookOf[i] !== bookId) continue
    const isAll = have === all
    let s = total
    if (!isAll) {
      if (!nearTier || popcount(have & strong) < 2) continue
      s = 0
      for (let j = 0; j < n; j++) if ((have >>> j) & 1) s += weight[j]
      // Not worth the walk below: even with every pair it holds in order it would fall short.
      if (s < total * NEAR_FLOOR) continue
    }
    // One walk over the verse's words, a bitmask of typed words per verse word:
    //  adj    typed neighbours said as neighbours
    //  gapV   typed neighbours with one verse word between them
    //  gapQ   typed words two apart said as neighbours (the query has a word too many)
    //  swap   typed words two apart with one word between (one word said differently)
    //  run    bit j: the words up to here say typed words 0..j, in order, with no gap
    let m1 = 0, m2 = 0, adj = 0, gapV = 0, gapQ = 0, swap = 0, run = 0, exactSeen = 0, lead = 0, phrase = false
    const start = off[i], end = off[i + 1]
    for (let k = start; k < end; k++) {
      const id = words[k]
      const m = wmask[id]
      exactSeen |= wexact[id]
      adj |= (m1 << 1) & m
      gapV |= (m2 << 1) & m
      gapQ |= (m1 << 2) & m
      swap |= (m2 << 2) & m
      run = ((run << 1) | 1) & m
      if (run & last) phrase = true
      // The typed words open the verse (after at most one word: "For God so loved").
      if (run & 2 && k - start <= 2) lead = 1
      m2 = m1
      m1 = m
    }
    if (parsed.phrase && !phrase) continue
    for (let j = 1; j < n; j++) {
      const bit = 1 << j
      if (adj & bit) {
        s += pairWeight(j - 1, j)
        // Three in a row is far rarer than two pairs: "come to me" against a verse that
        // merely has "come to" and "to me" somewhere.
        if (j >= 2 && adj & (bit >>> 1)) s += RUN_BONUS
      } else if (gapV & bit) s += 0.5 * pairWeight(j - 1, j)
      else if (j >= 2 && !(adj & (bit >>> 1)) && (gapQ | swap) & bit) s += 0.5 * pairWeight(j - 2, j)
    }
    // A word matched only by a longer word, another ending or a near spelling counts a
    // little less than the word itself.
    s -= 0.15 * popcount(have & ~exactSeen)
    if (!isAll && s < total * NEAR_SHARE) continue
    if (isAll && phrase && n >= 2) answered = true
    ;(isAll ? exactHits : nearHits).push({ i, s: Math.round(s * 100), near: !isAll, lead })
  }
  for (const id of touched) { wmask[id] = 0; wexact[id] = 0 }

  const order = (a: Scored, b: Scored): number =>
    b.s - a.s || ix.fame[a.i] - ix.fame[b.i] || b.lead - a.lead || a.i - b.i
  exactHits.sort(order)
  // A verse that says the whole phrase has answered the search; near-misses under it are
  // noise. Otherwise the best few join the list wherever their score puts them.
  const near = answered ? [] : nearHits.sort(order).slice(0, NEAR_ROWS)
  const merged = [...exactHits.slice(0, limit), ...near].sort(order).slice(0, limit)
  return {
    total: exactHits.length,
    phrase: answered,
    hits: merged.map(({ i, near: isNear }) => {
      const r = ix.rows[i]
      return isNear ? { book: r.book, chapter: r.chapter, verse: r.verse, text: r.text, near: true } : { book: r.book, chapter: r.chapter, verse: r.verse, text: r.text }
    })
  }
}

