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
import { matchBookExact } from '../scripture/refs'
import { norm } from '../search/fuzzy'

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
}
export interface ScanVerse extends Found {
  kind: 'verse'
  book: string
  segs: RefSeg[]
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
const REF_RE =
  /(?<![A-Za-z0-9])(?:(?:St\.?|Saint)\s+)?(?:([1-3])\s*|(I{1,3}|1st|2nd|3rd|First|Second|Third|FIRST|SECOND|THIRD)\s+)?([A-Za-z]+(?:\s+[Oo][Ff]\s+[A-Za-z]+)?)(\.?)\s*(?:,?\s*(?:chapter|chap\.?|ch\.?)\s*)?(\d{1,3})(?!\d)/g
const TAPE_RE = /(?<![\d-])(\d{2})-(\d{2})(\d{2})([A-Za-z]?)(?![\d-]|[A-Za-z])/g
const SAID_RE = /[“"]([^“”"]{30,2000})[”"]/g

const DASH = '(?:[-–—]|to|through|thru)'
const VERSE_WORD_RE = /^\s*,?\s*(?:verses?|vv?s?\.?|v\.)\s*(?=\d)/i
const RANGE_RE = new RegExp(
  `^(\\d{1,3})(?!\\d)[ab]?(?:\\s*${DASH}\\s*(?:(\\d{1,3}):)?(\\d{1,3})(?!\\d)[ab]?)?`,
  'i'
)
const MORE_RE = /^\s*(?:[,;&]|and)\s*/i
const NEXT_BOOK_RE = /^\d\s*([A-Za-z]+)\.?\s*\d/

function bookOf(
  num: string | undefined,
  word: string,
  hasVerse: boolean,
  dotted: boolean
): string | null {
  const w = norm(word)
  const capital = /^[A-Z]/.test(word)
  if (num) {
    const book = matchBookExact(`${num} ${w}`)
    // "1 John 4" is a reference; "3 in 1" is not, and the numbered aliases are all real names.
    return book && (hasVerse || capital) ? book : null
  }
  const book = matchBookExact(w)
  if (!book || /^[1-3] /.test(book)) return null
  if (FULL_NAMES.has(w)) return hasVerse || capital ? book : null
  // Abbreviations. Two letters ("Is", "So", "Am") are words first: they need a capital and
  // a verse. Longer ones need one or the other, or the full stop that marks them ("Rom.").
  if (w.length <= 2) return capital && hasVerse ? book : null
  return hasVerse || capital || dotted ? book : null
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
    if (m[2] !== undefined && Number(m[2]) > chapter) {
      // "1:40-2:5": to the end of this chapter, whole chapters between, then into the last.
      const lastCh = Number(m[2])
      segs.push({ ch: chapter, from, to: TO_END })
      for (let c = chapter + 1; c < lastCh && c - chapter < 8; c++)
        segs.push({ ch: c, from: null, to: null })
      segs.push({ ch: lastCh, from: 1, to: Number(m[3]) })
      chapter = lastCh
    } else {
      const to = m[3] !== undefined ? Number(m[3]) : from
      segs.push({ ch: chapter, from: Math.min(from, to), to: Math.max(from, to) })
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

/** A paragraph named after the tape number: on the rest of its line, or opening the next. */
function citedAfter(block: string): string[] {
  const lines = block.split('\n')
  const next = lines.slice(1).find((l) => l.trim() !== '') ?? ''
  return labelsIn(lines[0] + (/^\s*(?:¶|§|par)/i.test(next) ? ` ${next}` : ''))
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
      else if (seen >= LEADING_WITHIN) break
    } else if (m && Number(m[1]) === out[out.length - 1] + 1) {
      out.push(Number(m[1]))
    }
  }
  return out.map(String)
}

function labelsIn(s: string): string[] {
  const out: string[] = []
  for (const m of s.matchAll(LABEL_RE)) {
    const a = Number(m[2])
    const b = m[3] !== undefined ? Number(m[3]) : a
    for (let n = Math.min(a, b); n <= Math.max(a, b) && n - Math.min(a, b) < 40; n++)
      out.push(String(n))
  }
  return out
}

/** A block longer than this is cut: nobody prints that much under one header, and the
 * rest is the sermon itself. */
const BLOCK_MAX = 20000

export function scanNotes(raw: string): ScanItem[] {
  const text = (raw || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ')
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
    Omit<ScanVerse, 'block' | 'line'> | Omit<ScanTape, 'block' | 'line' | 'cited' | 'leading'>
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
    finds.push({ kind: 'tape', start, end, raw: m[0], tapeNo: m[0].toUpperCase() })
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
    let book = bookOf(num, m[3], hasVerse, m[4] === '.')
    let refStart = start
    if (!book && num) {
      // "Point 2 Mark 5:1": the number is not part of the book, so read the word alone.
      book = bookOf(undefined, m[3], hasVerse, m[4] === '.')
      refStart = text.indexOf(m[3], start)
    }
    if (!book) {
      // Let a later, shorter reading start inside this one ("In 1 John 4:8").
      REF_RE.lastIndex = start + 1
      continue
    }
    let segs: RefSeg[]
    let end = chEnd
    if (hasVerse && colon) {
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
    }
    // No chapter has a verse 200: a year or a page number followed the colon.
    segs = segs.filter((g) => g.from === null || g.from <= 176)
    if (segs.length === 0) continue
    finds.push({ kind: 'verse', start: refStart, end, raw: text.slice(refStart, end), book, segs })
    REF_RE.lastIndex = end
  }

  finds.sort((a, b) => a.start - b.start)

  // "Luke 17:30 (read 17:26-30)": a bare chapter and verse later on the same line, before
  // the next find, is the same book. Not a time of day ("at 10:30 am").
  const bare: Draft[] = []
  finds.forEach((f, i) => {
    if (f.kind !== 'verse') return
    const lineEnd = text.indexOf('\n', f.end)
    const stop = Math.min(lineEnd < 0 ? text.length : lineEnd, finds[i + 1]?.start ?? text.length)
    const rest = text.slice(f.end, stop)
    const re = /(?<![\d:.\-–])(\d{1,3}):(?=\d)/g
    for (let m = re.exec(rest); m; m = re.exec(rest)) {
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
        segs: r.segs
      })
      re.lastIndex = end - f.end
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
    if (f.kind === 'verse') return { ...f, line, block }
    // A paragraph named just before the number, on its line ("¶76 of 65-1204"), or after it.
    const lineStart = starts[line - 1]
    const before = text.slice(Math.max(lineStart, f.start - 40), f.start)
    const cited = [...new Set([...labelsIn(before), ...citedAfter(block)])]
    return { ...f, line, block, cited, leading: leadingLabels(block) }
  })

  // Lines in quotation marks, each tied to the find whose block it sits in.
  const said: ScanSaid[] = []
  for (const m of text.matchAll(SAID_RE)) {
    const inner = m[1].trim()
    if (inner.split(/\s+/).length < 6) continue
    const start = m.index ?? 0
    const end = start + m[0].length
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
      raw: m[0],
      line: lineOf(start),
      block: '',
      text: inner,
      owner
    })
  }
  // Owners are indexes into `items`, which stay first and in order; the quoted lines follow.
  return [...items, ...said]
}
