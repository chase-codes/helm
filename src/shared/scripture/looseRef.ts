// A second, forgiving reading of what was typed, for when the entry has given up on it as
// a reference and is searching verse text instead: a misspelt book ("phillipians 4 13"),
// a spoken form ("first john 4 8", "john chapter 3 verse 16"), a Roman numeral ("ii kings
// 2"). The keystroke machine in refBuilder stays strict, because it commits as it goes;
// this only ever OFFERS a reference, as the first row of the results, so a wrong guess
// costs one glance. It needs a number after the book: a misspelt word alone is a search.
import { norm } from '../search/fuzzy'
import { BOOKS, RANKED_BOOKS } from './books'
import { matchBook, type ParsedRef } from './refs'

/** Edit distance where swapping two neighbouring letters is one edit ("duet" for "deut",
 * "jeremaih"), since that is the commonest slip at speed. */
export function typoDistance(a: string, b: string): number {
  const m = a.length, n = b.length
  if (!m) return n
  if (!n) return m
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array<number>(n).fill(0)])
  for (let j = 0; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[m][n]
}

/** How many slips a book name of this length is allowed: none under four letters (every
 * three-letter word is one slip from some abbreviation), one up to seven, two beyond. */
const tolerance = (len: number): number => (len < 4 ? 0 : len < 8 ? 1 : 2)

const RANK = new Map(RANKED_BOOKS.map((name, i) => [name, i]))
const ORDER = new Map<string, number>(BOOKS.map((b, i) => [b.name, i]))
const before = (a: string, b: string): boolean => {
  const ra = RANK.get(a) ?? 1000, rb = RANK.get(b) ?? 1000
  return ra !== rb ? ra < rb : (ORDER.get(a) ?? 0) < (ORDER.get(b) ?? 0)
}

/** Each book's spellings to measure a slip against: its name and its longer abbreviations,
 * split into the number in front (0 for none) and the letters. Short abbreviations are
 * left out: nothing is "nearly" jn. */
const SPELLINGS: { book: string; num: number; letters: string }[] = BOOKS.flatMap((b) =>
  b.aliases
    .map((a) => {
      const m = a.match(/^([123]) ?(.+)$/)
      return m ? { book: b.name, num: Number(m[1]), letters: m[2] } : { book: b.name, num: 0, letters: a }
    })
    .filter((x) => x.letters.length >= 4 && /^[a-z ]+$/.test(x.letters))
)

/** The book a typed name means, allowing for a slip. `num` is the number said in front of
 * it (0 for none), so "1 thessolonians" is never 2 Thessalonians. */
export function nearBook(letters: string, num: number): string | null {
  const exact = matchBook(num ? `${num} ${letters}` : letters)
  if (exact !== null) return exact
  const tol = tolerance(letters.length)
  if (tol === 0) return null
  let best: string | null = null
  let bestD = tol + 1
  for (const s of SPELLINGS) {
    if (s.num !== num) continue
    let d = typoDistance(letters, s.letters)
    // Or the first part of the name, misspelt: "phillip" for Philippians. Five letters at
    // least, so a short word is never one slip from the start of something.
    if (d > tol && letters.length >= 5 && s.letters.length > letters.length) {
      for (const cut of [letters.length - 1, letters.length, letters.length + 1])
        d = Math.min(d, typoDistance(letters, s.letters.slice(0, cut)))
    }
    if (d < bestD || (d === bestD && best !== null && before(s.book, best))) {
      best = s.book
      bestD = d
    }
  }
  return best
}

const ORDINAL: Record<string, number> = {
  first: 1, '1st': 1, i: 1, one: 1,
  second: 2, '2nd': 2, ii: 2, two: 2,
  third: 3, '3rd': 3, iii: 3, three: 3,
}
const CHAPTER_WORD = new Set(['chapter', 'chapters', 'chap', 'ch'])
const VERSE_WORD = new Set(['verse', 'verses', 'vs', 'vv', 'v', 'ver'])
const TO_WORD = new Set(['to', 'through', 'thru', 'and'])

export interface LooseRef {
  book: string
  ch: number
  /** Null when only a chapter was named. */
  from: number | null
  to: number | null
}

/** The numbers after the book: `[chapter] 3 [verse] 16 [to] 18`. Null if anything is left
 * over, or a word that is not one of the few that belong there. */
function readNumbers(parts: string[], chapterKnown: boolean): { ch: number | null; from: number | null; to: number | null } | null {
  const nums: number[] = []
  let sawVerseWord = false
  let sawChapterWord = false
  for (const p of parts) {
    if (/^\d+$/.test(p)) {
      if (nums.length === 3) return null
      nums.push(Number(p))
    } else if (CHAPTER_WORD.has(p)) {
      if (nums.length || sawChapterWord) return null
      sawChapterWord = true
    } else if (VERSE_WORD.has(p)) {
      if (sawVerseWord) return null
      sawVerseWord = true
    } else if (TO_WORD.has(p)) {
      if (nums.length < 2 - (chapterKnown && !sawChapterWord ? 1 : 0)) return null
    } else return null
  }
  if (!nums.length || nums.some((n) => n < 1)) return null
  // "verse 16" with no chapter said: the numbers are verses of the chapter on the rail.
  if (chapterKnown && sawVerseWord && !sawChapterWord) {
    if (nums.length > 2) return null
    return { ch: null, from: nums[0], to: nums[1] ?? nums[0] }
  }
  const [ch, from, to] = nums
  if (to !== undefined && to < from) return null
  return { ch, from: from ?? null, to: from === undefined ? null : to ?? from }
}

/**
 * Read `raw` as a reference, forgivingly. `here` is the chapter on the rail: with it,
 * "verse 16" and "chapter 4" mean this chapter and this book.
 *
 * Empty unless the WHOLE text reads as a reference: one stray word and it is a search.
 * More than one only for a numbered book named without its number ("timothy 3 16"), which
 * is each of them in turn; the caller drops the ones that have no such chapter.
 */
export function looseRefs(raw: string, here?: { book: string; ch: number }): LooseRef[] {
  const text = (raw || '').toLowerCase()
  // A leading quote is the entry's "I mean these words" escape.
  if (text.trimStart().startsWith('"')) return []
  const parts = norm(text.replace(/(\d)(?=[a-z])|([a-z])(?=\d)/g, '$1$2 ').replace(/(\d)\s+(st|nd|rd)\b/g, '$1$2'))
    .split(' ')
    .filter(Boolean)
  if (!parts.length) return []

  // The book: an optional number in front, then words up to the first number.
  let i = 0
  let num = 0
  const isWord = (p: string | undefined): boolean => p !== undefined && /^[a-z]+$/.test(p)
  // ("2 ch 7 14": after a number, "ch" is Chronicles before it is "chapter".)
  if (isWord(parts[1]) && !VERSE_WORD.has(parts[1]) && !TO_WORD.has(parts[1])) {
    const n = ORDINAL[parts[0]] ?? (/^[123]$/.test(parts[0]) ? Number(parts[0]) : 0)
    if (n) {
      num = n
      i = 1
    }
  }
  const words: string[] = []
  while (isWord(parts[i])) words.push(parts[i++])
  const rest = parts.slice(i)

  // Words that belong to the numbers, not the book, are tried both ways: "2 ch 7 14" is
  // 2 Chronicles, "john ch 3" is John.
  for (let cut = words.length; cut >= 0; cut--) {
    const tail = words.slice(cut)
    if (tail.some((w) => !CHAPTER_WORD.has(w) && !VERSE_WORD.has(w))) break
    const name = words.slice(0, cut).join(' ')
    if (!name) {
      // No book said: "verse 16", "chapter 4". Only with a rail to mean.
      if (num || !here || !tail.length) continue
      const n = readNumbers([...tail, ...rest], true)
      if (n) return [{ book: here.book, ch: n.ch ?? here.ch, from: n.from, to: n.to }]
      continue
    }
    const n = readNumbers([...tail, ...rest], false)
    if (!n || n.ch === null) continue
    const ch = n.ch
    const book = nearBook(name, num)
    if (book !== null) return [{ book, ch, from: n.from, to: n.to }]
    // "timothy 3 16": no number said, and the name is only a numbered book's.
    if (num === 0) {
      const books = [1, 2, 3].map((k) => nearBook(name, k)).filter((b): b is string => b !== null)
      if (books.length) return books.map((b) => ({ book: b, ch, from: n.from, to: n.to }))
    }
  }
  return []
}

/** A LooseRef as the reference the rest of the app passes around. Chapter only is its
 * first verse, as a typed "John 3" is. */
export function looseToParsed(r: LooseRef): ParsedRef {
  const from = r.from ?? 1
  return { book: r.book, ch: r.ch, from, to: r.to ?? from }
}
