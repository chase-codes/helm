// Reads the pastor's notes as plain text and finds, in the order they appear, every Bible
// reference, every tape number and every line in quotation marks. Pure text in, positions
// out: it knows nothing of the Bible's wording or the tape library. What is printed UNDER
// each find (`block`) is handed on untouched, because the header alone is not to be
// trusted: the caller compares it with the installed text (src/main/notesImport.ts).
//
// It is written for notes nobody has seen yet, so it reads many ways of writing the same
// thing ("John 1:1-3", "St. John 1 verses 1 through 3", "Jn. 1:1–3, 14", "I Cor 13",
// "JOHN 1:1-2:5") and leans on the operator's review for the rest.
import { BOOKS } from '../scripture/books'
import { matchBook, matchBookExact } from '../scripture/refs'
import { lev, norm } from '../search/fuzzy'

/** Verses of one chapter. `from`/`to` null means the notes name the chapter alone. `to`
 * of `TO_END` means "to the end of the chapter" (the first half of "1:40-2:5"). */
export interface RefSeg {
  ch: number
  from: number | null
  to: number | null
}
export const TO_END = 999

interface Found {
  /** Character offsets of the find itself in the notes; `end` exclusive. */
  start: number
  end: number
  /** The find as the notes write it. */
  raw: string
  /** 1-based line the find starts on. */
  line: number
  /** Everything between this find and the next one: where its words are printed, if they are. */
  block: string
  /** The end of what comes before the find, back to the find before it: where its words
   * are when the reference is written after them ("...was God. (John 1:1)"). */
  pre: string
}
export interface ScanVerse extends Found {
  kind: 'verse'
  book: string
  segs: RefSeg[]
  /** The book was not written a way Helm knows ("Phillipians", "Lu"): this is the nearest. */
  guessed: boolean
  /** A bare chapter named mid-sentence ("Revelation 10 said..."), not standing as a header. */
  passing: boolean
}
export interface ScanTape extends Found {
  kind: 'tape'
  tapeNo: string
  /** Paragraph labels the notes name outright: "¶76", "par. 76-78", "paragraph E-12". */
  cited: string[]
  /** Numbers that open a line under the tape number. A pasted quote starts with its
   * paragraph number, but so does a numbered outline, so these only count once the words
   * beside them are found in the tape. */
  leading: string[]
}
export interface ScanSaid extends Found {
  kind: 'said'
  /** The words inside the quotation marks. */
  text: string
  /** Index, in the scan's list, of the verse or tape find whose block holds this line. */
  owner: number | null
}
export type ScanItem = ScanVerse | ScanTape | ScanSaid

const SINGLE_CHAPTER = new Set(['Obadiah', 'Philemon', '2 John', '3 John', 'Jude'])
const FULL_NAMES = new Set(BOOKS.map((b) => norm(b.name.replace(/^[1-3] /, ''))))
const NUMBER_WORD: Record<string, string> = {
  i: '1',
  ii: '2',
  iii: '3',
  '1st': '1',
  '2nd': '2',
  '3rd': '3',
  first: '1',
  second: '2',
  third: '3'
}

// A word (or "Song of Solomon"), then a chapter number. Every "word number" pair in the
// notes passes through here; the book list decides which are references.
// Every gap is bounded: an unbounded one makes a line of a thousand spaces cost a second.
const REF_RE =
  /(?<![A-Za-z0-9])(?:(?:St\.?|Saint)\s{1,3})?(?:([1-3])\s{0,3}|(I{1,3}|1st|2nd|3rd|First|Second|Third|FIRST|SECOND|THIRD)\s{1,3})?([A-Za-z]+(?:\s{1,3}[Oo][Ff]\s{1,3}[A-Za-z]+)?)(\.?)\s{0,3}(?:,?\s{0,3}(?:chapter|chap\.?|ch\.?)\s{0,3})?(\d{1,3})(?!\d)/g
// "63-0318", "63-0318E", and "63-0318 M" (morning) or "E" (evening) written apart.
const TAPE_RE =
  /(?<![\d-])(\d{2})-(\d{2})(\d{2})(?:([A-Za-z])(?![A-Za-z])| ([ME])(?=[\s,.;:)]|$))?(?![\d-]|[A-Za-z])/g

const DASH = '(?:[-–—]|to|through|thru)'
const VERSE_WORD_RE = /^\s*,?\s*(?:verses?|vv?s?\.?|v\.)\s*(?=\d)/i
const RANGE_RE = new RegExp(
  `^(\\d{1,3})(?!\\d)[ab]?(?:\\s*${DASH}\\s*(?:(\\d{1,3}):)?(\\d{1,3})(?!\\d)[ab]?)?`,
  'i'
)
const MORE_RE = /^\s*(?:[,;&]|and)\s*/i
/** "8:1 - 3 points", "2:4, 38 members", "Luke 10 minutes": the number counts something.
 * A plural after a number is a count; a few verbs and names end in s and are not. */
const NOT_A_COUNT =
  /^(?:says?|is|was|has|does|his|this|thus|us|as|jesus|christ|moses|tells|shows|reads|speaks|verses?|vs)$/i
const counts = (after: string): boolean => {
  // On the same line only, in any case, and never a book's own name ("Psalm 23 Psalms...").
  const w = /^[ \t]+([a-z]{2,})/i.exec(after)
  if (!w || NOT_A_COUNT.test(w[1]) || matchBookExact(norm(w[1]))) return false
  return /s$/i.test(w[1]) || /^(?:people|men|women|children|fish|of)$/i.test(w[1])
}

const NEXT_BOOK_RE = /^\d\s*([A-Za-z]+)\.?\s*\d/

const BOOK_NAMES = BOOKS.map((b) => ({ name: b.name, plain: norm(b.name) }))
const EVERYDAY = new Set([
  'is',
  'so',
  'am',
  'he',
  're',
  'no',
  'do',
  'to',
  'we',
  'me',
  'of',
  'on',
  'in',
  'at',
  'it',
  'la',
  'mi',
  'ho'
])
const EXTRA: Record<string, string> = { rv: 'Revelation', phlm: 'Philemon', hebr: 'Hebrews' }

/** A book written a way the list does not hold: a shortened name ("Lu", "1 Thes") or a
 * misspelt one ("Phillipians", "Isiah"). Only ever tried on a capital with a verse after
 * it, where there is little else it could be. */
function nearBook(key: string): string | null {
  if (EXTRA[key]) return EXTRA[key]
  const bare = key.replace(/^[1-3] /, '')
  if (bare.length < 2) return null
  const prefix = matchBook(key)
  if (prefix) return prefix
  if (bare.length < 5) return null
  let best: string | null = null
  let bestD = 3
  for (const b of BOOK_NAMES) {
    if (Math.abs(b.plain.length - key.length) > 2) continue
    const d = lev(b.plain, key)
    if (d < bestD) {
      best = b.name
      bestD = d
    } else if (d === bestD) best = null
  }
  return best
}

function bookOf(
  num: string | undefined,
  word: string,
  hasVerse: boolean,
  dotted: boolean,
  alone = false
): { book: string; guessed: boolean } | null {
  const w = norm(word)
  const capital = /^[A-Z]/.test(word)
  if (num) {
    const book = matchBookExact(`${num} ${w}`) ?? matchBookExact(`${num}${w}`)
    // "1 John 4" is a reference; "3 in 1" is not, and the numbered aliases are all real names.
    if (book) return hasVerse || capital ? { book, guessed: false } : null
    const near = hasVerse && capital ? nearBook(`${num} ${w}`) : null
    return near && /^[1-3] /.test(near) ? { book: near, guessed: true } : null
  }
  const book = matchBookExact(w)
  if (!book || /^[1-3] /.test(book)) {
    const near = hasVerse && capital ? nearBook(w) : null
    return near && !/^[1-3] /.test(near) ? { book: near, guessed: true } : null
  }
  if (FULL_NAMES.has(w)) return hasVerse || capital ? { book, guessed: false } : null
  // Abbreviations. Two letters ("Is", "So", "Am") are words first: they need a capital and
  // a verse. Longer ones need one or the other, or the full stop that marks them ("Rom.").
  // "Ps. 23" and a "Jn 3" that ends its line or its item pass too, unless the two letters
  // are an everyday word.
  if (w.length <= 2)
    return capital && (hasVerse || ((dotted || alone) && !EVERYDAY.has(w)))
      ? { book, guessed: false }
      : null
  return hasVerse || capital || dotted ? { book, guessed: false } : null
}

/** Reads "1-3, 14; 2:5" after a chapter's colon. Returns the segments and how much it read. */
function readVerses(s: string, ch: number): { segs: RefSeg[]; used: number } {
  const segs: RefSeg[] = []
  let i = 0
  let chapter = ch
  for (;;) {
    const m = RANGE_RE.exec(s.slice(i))
    if (!m) break
    const from = Number(m[1])
    // No chapter has a verse 0: "Dan 7:00 PM" is a time.
    if (from === 0) break
    if (m[2] !== undefined && Number(m[2]) > chapter) {
      // "1:40-2:5": to the end of this chapter, whole chapters between, then into the last.
      const lastCh = Number(m[2])
      segs.push({ ch: chapter, from, to: TO_END })
      for (let c = chapter + 1; c < lastCh && c - chapter < 8; c++)
        segs.push({ ch: c, from: null, to: null })
      segs.push({ ch: lastCh, from: 1, to: Number(m[3]) })
      chapter = lastCh
    } else {
      let to = m[3] !== undefined ? Number(m[3]) : from
      if (m[3] !== undefined && /\s-\s/.test(m[0]) && counts(s.slice(i + m[0].length))) {
        // "Rom 8:1 - 3 points": keep the verse, leave the count.
        to = from
        segs.push({ ch: chapter, from, to })
        i += /^\d{1,3}[ab]?/i.exec(m[0])?.[0].length ?? m[0].length
        break
      }
      // "Acts 2:38-3": a range that runs backwards is not a range. Keep the verse.
      segs.push({ ch: chapter, from, to: Math.max(from, to) })
    }
    i += m[0].length
    const more = MORE_RE.exec(s.slice(i))
    if (!more) break
    const rest = s.slice(i + more[0].length)
    // "John 3:16, 2 Cor 5:17": the 2 belongs to the next book.
    const nb = NEXT_BOOK_RE.exec(rest)
    if (nb && matchBookExact(`${rest[0]} ${norm(nb[1])}`)) break
    // "John 1:1-3 and 65-1204": a tape number, not verse 65.
    if (/^\d{2}-\d{4}/.test(rest)) break
    const next = /^(\d{1,3})(?!\d)(:)?(\d{1,3})?/.exec(rest)
    if (!next) break
    if (!next[2] && counts(rest.slice(next[1].length))) break
    if (next[2]) {
      if (next[3] === undefined) break
      chapter = Number(next[1])
      i += more[0].length + next[1].length + 1
    } else {
      i += more[0].length
    }
  }
  return { segs, used: i }
}

function lineStarts(text: string): number[] {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)
  return starts
}

const LABEL_RE = new RegExp(
  `(?:¶|§|\\bparagraphs?|\\bparas?\\.?|\\bpars?\\.?)\\s*#?\\s*(E-)?(\\d{1,4})(?:\\s*${DASH}\\s*(?:E-)?(\\d{1,4}))?`,
  'gi'
)
const LEADING_RE = /^[ \t]*[«([]?(?:E-)?(\d{1,4})[»)\].:]?[ \t]+(?=["“‘']?[A-Za-z])/i

// Looser ways a paragraph is named on the tape number's own line: "E-76", "#76", "p. 76",
// "(76-77)", and a number closing the line after a comma ("The Rapture, 76").
const LINE_LABEL_RE =
  /\bE-(\d{1,4})\b|#\s?(\d{1,4})\b|\bpp?\.\s?(\d{1,3})(?:\s?[-–]\s?(\d{1,3}))?(?!\d)|\((\d{1,3})(?:\s?[-–]\s?(\d{1,3}))?\)|,\s?(\d{1,3})(?:\s?[-–]\s?(\d{1,3}))?\s*$/gi

/** Numbers that close the tape number's line after a dash, a colon, a comma or a stroke:
 * "- The Rapture - 79", "- 200, 201", "/ 85", ", 76-78", "#46-47". */
const TAIL_LABELS_RE =
  /(?:[-–—:,/#]|^)\s*((?:E-)?\d{1,3}(?:\s*(?:,|&|and|[-–])\s*(?:E-)?\d{1,3})*)\s*[.)]?\s*$/i

function lineLabels(line: string): string[] {
  const out: string[] = []
  for (const m of line.matchAll(LINE_LABEL_RE)) {
    const a = Number(m[1] ?? m[2] ?? m[3] ?? m[5] ?? m[7])
    const b = Number(m[4] ?? m[6] ?? m[8] ?? a)
    pushRange(out, a, b)
  }
  const tail = TAIL_LABELS_RE.exec(line)
  if (tail) {
    for (const part of tail[1].split(/\s*(?:,|&|and)\s*/i)) {
      const [a, b] = part.split(/\s*[-–]\s*/).map((x) => Number(x.replace(/^E-/i, '')))
      if (Number.isInteger(a)) pushRange(out, a, Number.isInteger(b) ? b : a)
    }
  }
  return out
}

/** A paragraph named after the tape number: on the rest of its line, or opening the next. */
function citedAfter(block: string): string[] {
  const lines = block.split('\n')
  let next = lines.slice(1).find((l) => l.trim() !== '') ?? ''
  let first = lines[0]
  // "¶45 of" running into the next tape number is that tape's paragraph, not this one's.
  if (LEADS_ON_RE.test(next)) next = ''
  if (lines.length === 1 && LEADS_ON_RE.test(first)) first = first.slice(0, lastBreak(first))
  return [
    ...labelsIn(first + (/^\s*(?:¶|§|par)/i.test(next) ? ` ${next}` : '')),
    ...lineLabels(first)
  ]
}

const LEADS_ON_RE = /\b(?:of|from|in)\s*$/i
/** Where the last item of a line starts: after its last ";", ",", "&" or "and". */
function lastBreak(s: string): number {
  let at = 0
  for (const m of s.matchAll(/[;,&]|\band\b/gi)) at = (m.index ?? 0) + m[0].length
  return at
}

/** The lines in quotation marks: curly quotes by nesting (a quote inside a quote is part
 * of it), straight ones in pairs within a paragraph, so the words between two short quoted
 * words are never taken for a quote themselves. */
function quotedSpans(text: string): [number, number][] {
  const out: [number, number][] = []
  let depth = 0
  let open = 0
  let straight = -1
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '“') {
      if (depth === 0) open = i
      depth += 1
    } else if (c === '”') {
      if (depth > 0 && --depth === 0) out.push([open, i + 1])
    } else if (c === '"' && depth === 0) {
      if (straight < 0) straight = i
      else {
        out.push([straight, i + 1])
        straight = -1
      }
    } else if (c === '\n' && text[i + 1] === '\n') {
      // A quotation mark left open does not run on into the next paragraph.
      depth = 0
      straight = -1
    } else if (
      c === '\n' &&
      (depth > 0 || straight >= 0) &&
      /^[ \t]*["“]/.test(text.slice(i + 1, i + 12))
    ) {
      // The next line opens a quote of its own. A quote of several paragraphs opens each
      // one and closes only the last, so a mark that opened this line holds the line;
      // one left open in the middle of a line is a slip, and holds nothing.
      const from = depth > 0 ? open : straight
      const lineStart = text.lastIndexOf('\n', from - 1) + 1
      if (text.slice(lineStart, from).trim() === '') out.push([from, i + 1])
      depth = 0
      straight = -1
    }
  }
  return out.filter(([a, b]) => b - a >= 32 && b - a <= 2002)
}

/** How far under the tape number a pasted quote may start: its title, the preacher's name
 * and a link can come first. */
const LEADING_WITHIN = 4

/** The numbers that open the lines of a quote pasted under the tape number: the first one
 * found near the top, and the ones that count up from it. */
function leadingLabels(block: string): string[] {
  const out: number[] = []
  let seen = 0
  for (const line of block.split('\n').slice(1)) {
    if (line.trim() === '') continue
    const m = LEADING_RE.exec(line)
    if (out.length === 0) {
      seen += 1
      if (m) out.push(Number(m[1]))
      // A title, a name or a link may come first; a paragraph of text may not: after it, a
      // number that opens a line is the pastor's next point.
      else if (seen >= LEADING_WITHIN || line.trim().split(/\s+/).length > 12) break
    } else if (m && Number(m[1]) === out[out.length - 1] + 1) {
      out.push(Number(m[1]))
    }
  }
  return out.map(String)
}

/** More numbers after the first: "¶84 & 85", "pars. 86, 87, 88", "paragraphs 80 and 81". */
const MORE_LABELS_RE = new RegExp(
  `^\\s*(?:,|&|and)\\s*(?:E-)?(\\d{1,4})(?!\\d|:)(?:\\s*${DASH}\\s*(?:E-)?(\\d{1,4})(?!\\d))?`,
  'i'
)

function pushRange(out: string[], a: number, b: number): void {
  for (let n = Math.min(a, b); n <= Math.max(a, b) && n - Math.min(a, b) < 40; n++)
    out.push(String(n))
}

function labelsIn(s: string): string[] {
  const out: string[] = []
  for (const m of s.matchAll(LABEL_RE)) {
    const a = Number(m[2])
    pushRange(out, a, m[3] !== undefined ? Number(m[3]) : a)
    let at = (m.index ?? 0) + m[0].length
    for (;;) {
      const more = MORE_LABELS_RE.exec(s.slice(at))
      if (!more) break
      // "¶76 and 2 Timothy 3:16": the number belongs to the book after it.
      const word = /^\s*([A-Za-z]+)/.exec(s.slice(at + more[0].length))
      if (word && matchBookExact(`${more[1]} ${norm(word[1])}`)) break
      pushRange(out, Number(more[1]), more[2] !== undefined ? Number(more[2]) : Number(more[1]))
      at += more[0].length
    }
  }
  return out
}

/** A block longer than this is cut: nobody prints that much under one header, and the
 * rest is the sermon itself. */
const BLOCK_MAX = 20000
const PRE_MAX = 4000
/** What may stand between a book's reference and a bare "17:26-30" after it. */
const BARE_LINK_RE = /^[\s,;(–-]*(?:(?:read|see|also|and|cf\.?|compare|or|then|with)[\s,]*)*$/i
const SPAN_RE = new RegExp(`^\\s{0,2}(${DASH}|&|and|,)\\s{0,2}(\\d{1,3})(?![\\d:]|\\.\\d)`, 'i')

export function scanNotes(raw: string): ScanItem[] {
  // Same length out as in, so every offset still points into the text the operator sees.
  const text = (raw || '')
    .replace(/\r\n/g, ' \n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2010\u2011\u2212]/g, '-')
  const starts = lineStarts(text)
  const lineOf = (pos: number): number => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= pos) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }

  type Draft =
    | Omit<ScanVerse, 'block' | 'line' | 'pre'>
    | Omit<ScanTape, 'block' | 'line' | 'pre' | 'cited' | 'leading'>
  const finds: Draft[] = []

  const tapeSpans: [number, number][] = []
  for (const m of text.matchAll(TAPE_RE)) {
    const mm = Number(m[2])
    const dd = Number(m[3])
    // A tape number is a date: 63-0318 is 18 March 1963. (Day 00 is real: undated tapes.)
    const yy = Number(m[1])
    if (yy < 47 || yy > 65 || mm < 1 || mm > 12 || dd > 31) continue
    const start = m.index ?? 0
    const end = start + m[0].length
    tapeSpans.push([start, end])
    const tapeNo = `${m[1]}-${m[2]}${m[3]}${(m[4] ?? m[5] ?? '').toUpperCase()}`
    finds.push({ kind: 'tape', start, end, raw: m[0], tapeNo })
  }
  const inTape = (pos: number): boolean => tapeSpans.some(([a, b]) => pos >= a && pos < b)

  REF_RE.lastIndex = 0
  for (let m = REF_RE.exec(text); m; m = REF_RE.exec(text)) {
    const start = m.index
    const chEnd = start + m[0].length
    const chStart = chEnd - m[5].length
    if (inTape(chStart)) continue
    const after = text.slice(chEnd, chEnd + 80)
    // "John 3rd", "Mark 10%": a number that is not a chapter.
    if (/^(?:st|nd|rd|th)\b|^%/i.test(after)) continue
    let ch = Number(m[5])
    if (ch === 0) continue
    // "John 3. 16 people came": a full stop only counts tight against both numbers.
    const colon = /^\s*:\s*(?=\d)|^\.(?=\d)/.exec(after) ?? VERSE_WORD_RE.exec(after)
    const hasVerse = !!colon
    const num = m[1] ?? (m[2] ? NUMBER_WORD[m[2].toLowerCase()] : undefined)
    const alone = /^[ \t]*(?:[;,)]|\r?\n|$)/.test(after)
    let found = bookOf(num, m[3], hasVerse, m[4] === '.', alone)
    let refStart = start
    if (!found && num) {
      // "Point 2 Mark 5:1": the number is not part of the book, so read the word alone.
      found = bookOf(undefined, m[3], hasVerse, m[4] === '.', alone)
      refStart = text.indexOf(m[3], start)
    }
    if (!found) {
      // Let a later, shorter reading start inside this one ("In 1 John 4:8").
      REF_RE.lastIndex = start + 1
      continue
    }
    const book = found.book
    let segs: RefSeg[]
    let end = chEnd
    if (hasVerse && colon) {
      // "Dan 7:00 PM", "Titus 2:00": no chapter has a verse 0. A time, not a reference.
      if (/^0/.test(after.slice(colon[0].length))) continue
      const r = readVerses(after.slice(colon[0].length), ch)
      if (r.segs.length === 0) {
        segs = [{ ch, from: null, to: null }]
      } else {
        segs = r.segs
        end = chEnd + colon[0].length + r.used
      }
    } else if (SINGLE_CHAPTER.has(book)) {
      // "Jude 3-4": the one chapter is understood, so the number is a verse.
      const r = readVerses(text.slice(chStart, chStart + 80), 1)
      segs = r.segs
      end = chStart + r.used
      ch = 1
    } else {
      segs = [{ ch, from: null, to: null }]
      // "Ezekiel 38-39", "Rev 6 & 7", "Psalms 22, 23 and 24": more whole chapters.
      for (let last = ch; ;) {
        const more = SPAN_RE.exec(text.slice(end, end + 16))
        if (!more) break
        const n = Number(more[2])
        const tail = text.slice(end + more[0].length, end + more[0].length + 24)
        const nextBook = /^\s*([A-Za-z]+)\.?\s*\d/.exec(tail)
        if (n <= last || n - last > 12 || counts(tail)) break
        if (nextBook && matchBookExact(`${n} ${norm(nextBook[1])}`)) break
        const through = !/^[\s,&]*(?:and)?[\s,&]*$/i.test(more[1])
        for (let c = through ? last + 1 : n; c <= n; c++) segs.push({ ch: c, from: null, to: null })
        last = n
        end += more[0].length
      }
    }
    // "Mark 6:30 pm": a time of day.
    if (hasVerse && /^\s*[ap]\.?m\b/i.test(text.slice(end, end + 6))) continue
    // No chapter has a verse 200: a year or a page number followed the colon.
    segs = segs.filter((g) => g.from === null || g.from <= 176)
    if (segs.length === 0) continue
    // "He told Mark 3 times", "John 2 fish": a count, not a chapter.
    if (segs.every((g) => g.from === null) && counts(text.slice(end, end + 24))) continue
    // Mid-sentence when a small word or a number runs straight on from the chapter.
    const passing =
      segs.every((g) => g.from === null) && /^[ \t]+[a-z0-9]/.test(text.slice(end, end + 4))
    finds.push({
      kind: 'verse',
      start: refStart,
      end,
      raw: text.slice(refStart, end),
      book,
      segs,
      guessed: found.guessed,
      passing
    })
    REF_RE.lastIndex = end
  }

  finds.sort((a, b) => a.start - b.start)

  // "Mark 1:1-Mark 1:8": the book written again after the dash is one range.
  for (let i = 0; i + 1 < finds.length; i++) {
    const a = finds[i]
    const b = finds[i + 1]
    if (a.kind !== 'verse' || b.kind !== 'verse' || a.book !== b.book) continue
    if (a.segs.length !== 1 || b.segs.length !== 1) continue
    const [x] = a.segs
    const [y] = b.segs
    if (x.from === null || y.from === null || y.to === null || x.from !== x.to) continue
    if (!/^\s{0,2}[-–—]\s{0,2}$/.test(text.slice(a.end, b.start))) continue
    if (y.ch === x.ch && y.to >= x.from) a.segs = [{ ch: x.ch, from: x.from, to: y.to }]
    else if (y.ch > x.ch && y.ch - x.ch < 8) {
      a.segs = [{ ch: x.ch, from: x.from, to: TO_END }]
      for (let c = x.ch + 1; c < y.ch; c++) a.segs.push({ ch: c, from: null, to: null })
      a.segs.push({ ch: y.ch, from: 1, to: y.to })
    } else continue
    a.end = b.end
    a.raw = text.slice(a.start, a.end)
    finds.splice(i + 1, 1)
  }

  // "Luke 17:30 (read 17:26-30)": a bare chapter and verse later on the same line is the
  // same book, when nothing but a joining word stands between. Anything else between
  // ("Eph 2:8, Phillipians 4:13", "John 1:1, service starts 6:30") is not this book's.
  const bare: Draft[] = []
  finds.forEach((f, i) => {
    if (f.kind !== 'verse') return
    const lineEnd = text.indexOf('\n', f.end)
    const stop = Math.min(lineEnd < 0 ? text.length : lineEnd, finds[i + 1]?.start ?? text.length)
    const rest = text.slice(f.end, stop)
    const re = /(?<![\d:.\-–])(\d{1,3}):(?=\d)/g
    let from = 0
    for (let m = re.exec(rest); m; m = re.exec(rest)) {
      if (!BARE_LINK_RE.test(rest.slice(from, m.index))) break
      const at = f.end + m.index
      const r = readVerses(rest.slice(m.index + m[0].length), Number(m[1]))
      const end = at + m[0].length + r.used
      if (r.segs.length === 0 || /^\s*[ap]\.?m\b/i.test(text.slice(end, end + 6))) continue
      bare.push({
        kind: 'verse',
        start: at,
        end,
        raw: text.slice(at, end),
        book: f.book,
        segs: r.segs,
        guessed: f.guessed,
        passing: false
      })
      re.lastIndex = end - f.end
      from = re.lastIndex
    }
  })
  if (bare.length > 0) {
    finds.push(...bare)
    finds.sort((a, b) => a.start - b.start)
  }

  const items: ScanItem[] = finds.map((f, i) => {
    const next = finds[i + 1]?.start ?? text.length
    const block = text.slice(f.end, Math.min(next, f.end + BLOCK_MAX))
    const line = lineOf(f.start)
    const pre = text.slice(Math.max(i > 0 ? finds[i - 1].end : 0, f.start - PRE_MAX), f.start)
    if (f.kind === 'verse') return { ...f, line, block, pre }
    // A paragraph named just before the number, on its line ("¶76 of 65-1204"), or after it.
    const lineStart = starts[line - 1]
    let before = text.slice(
      Math.max(lineStart, f.start - 40, i > 0 ? finds[i - 1].end : 0),
      f.start
    )
    // "65-1204 ¶76; 63-0318 ¶100": what follows the tape before, up to the break, is its.
    if (i > 0 && finds[i - 1].kind === 'tape' && finds[i - 1].end > lineStart)
      before = before.slice(lastBreak(before))
    const cited = [...new Set([...labelsIn(before), ...citedAfter(block)])]
    return { ...f, line, block, pre, cited, leading: leadingLabels(block) }
  })

  // Lines in quotation marks, each tied to the find whose block it sits in.
  const said: ScanSaid[] = []
  for (const [start, end] of quotedSpans(text)) {
    const inner = text.slice(start + 1, end - 1).trim()
    if (inner.split(/\s+/).length < 6) continue
    let owner: number | null = null
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      if (it.start > start) break
      if (start >= it.end && start < it.end + it.block.length) owner = i
    }
    said.push({
      kind: 'said',
      start,
      end,
      raw: text.slice(start, end),
      line: lineOf(start),
      block: '',
      pre: '',
      text: inner,
      owner
    })
  }
  // Owners are indexes into `items`, which stay first and in order; the quoted lines follow.
  return [...items, ...said]
}
