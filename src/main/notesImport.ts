// Reads the pastor's notes against what Helm holds: the installed Bibles and the tape
// library. The scanner (src/shared/notes/scan.ts) says where each reference, tape number
// and quoted line is; this decides what each one files, and it does not take the notes'
// word for it. A header that says "John 1:1-3" over four printed verses is listed as the
// four verses that are really there, with a flag and the header's reading one click away.
//
// Nothing here changes a schedule until `file` is called with the rows the operator kept.
import type { BiblesRepo } from './biblesRepo'
import type { MessagesRepo } from './messagesRepo'
import type { ScheduleRepo } from './scheduleRepo'
import type { MessagesScheduleRepo } from './messagesScheduleRepo'
import type { ChapterData, Message, MessageMeta, QuoteRow } from '../shared/types'
import {
  scanNotes,
  TO_END,
  type ScanSaid,
  type ScanTape,
  type ScanVerse
} from '../shared/notes/scan'
import {
  align,
  claim,
  hitHolds,
  indexBlock,
  isPrinted,
  wordsOf,
  type Block,
  type Hit
} from '../shared/notes/textMatch'
import {
  formatReadings,
  runsOf,
  type NotesChoice,
  type NotesFiled,
  type NotesPicks,
  type NotesQuote,
  type NotesReading,
  type NotesReview,
  type NotesRow
} from '../shared/notes/review'
import { clampPart, partText, splitSentences, type QuotePart } from '../shared/message/sentences'

export interface NotesImportDeps {
  bibles: Pick<BiblesRepo, 'installed' | 'getChapter' | 'bookExtentAnyVersion' | 'search'>
  messages: Pick<MessagesRepo, 'list' | 'get' | 'search'>
  /** Quote search off the main process, when the app has it. */
  searchMessages?: (q: string, scope: string | null) => Promise<{ quotes: QuoteRow[] }>
  schedule: ScheduleRepo
  quoteSchedule: MessagesScheduleRepo
}

export interface NotesImport {
  review(text: string): Promise<NotesReview>
  file(picks: NotesPicks): NotesFiled
}

/** Notes longer than this are cut before reading: a whole book pasted by mistake must not
 * hold the main process. A long sermon outline is a tenth of it. */
export const NOTES_MAX_CHARS = 400_000
/** Quoted lines with no reference are looked up by their words; each lookup is a search. */
const SAID_LOOKUPS_MAX = 80
const PREVIEW_CHARS = 160

const clip = (s: string, n = PREVIEW_CHARS): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}
const readingKey = (r: NotesReading): string => `${r.book}|${r.ch}|${r.from}|${r.to}`
const quoteKey = (q: { msgId: string; ord: number; endOrd?: number; part?: QuotePart | null }): string =>
  `${q.msgId}|${q.ord}|${q.endOrd ?? ''}|${q.part ? `${q.part.from}-${q.part.to}` : ''}`
const sameReadings = (a: NotesReading[], b: NotesReading[]): boolean =>
  a.length === b.length && a.every((r, i) => readingKey(r) === readingKey(b[i]))
const bareLabel = (label: string): string => label.replace(/^E-/i, '').trim()

/** Verse numbers printed in the notes, counting up from the header's first verse: the
 * evidence left when the wording is a translation Helm does not have. */
function numberedVerses(block: string, first: number, max: number): number[] {
  const marks: number[] = []
  const where: number[] = []
  // "1 In the beginning" or "[1] In the beginning". Not "1." or "1)": that is an outline.
  for (const m of block.matchAll(/(?:^|[\s[])(\d{1,3})\]?\s+(?=["“‘']?[A-Za-z])/g)) {
    marks.push(Number(m[1]))
    where.push(m.index ?? 0)
  }
  let at = marks.findIndex((n) => n === first || n === first + 1)
  if (at < 0) return []
  // The numbers have to open what is under the header. Further down they are the
  // pastor's own numbered points.
  const lead = block.slice(0, where[at]).split(/\s+/).filter(Boolean).length
  if (lead > (marks[at] === first ? 3 : 40)) return []
  // A first verse printed without its number still counts: the run starts at the second.
  const out = marks[at] === first ? [first] : [first, first + 1]
  let want = marks[at] + 1
  for (at += 1; at < marks.length && want <= max; at++) {
    if (marks[at] !== want) continue
    out.push(want)
    want += 1
  }
  return out.length >= 2 ? out : []
}

/** How many of the pastor's own words may sit between the header and its text, or between
 * two printed verses, before what follows stops being "printed under the header" and is
 * just the sermon mentioning a verse. */
const ZONE_GAP = 80

/** The claimed finds that sit under the header in one stretch, starting at the top. */
function underHeader<T>(claimed: { item: T; hit: Hit }[]): { item: T; hit: Hit }[] {
  const out: { item: T; hit: Hit }[] = []
  let end = 0
  for (const c of [...claimed].sort((a, b) => a.hit.start - b.hit.start)) {
    if (c.hit.start - end > ZONE_GAP) break
    end = Math.max(end, c.hit.end)
    out.push(c)
  }
  return out
}

/** Two rows that file the same thing this close together, with nothing filed between
 * them, are one mention. Further apart, he has come back to it. About a hundred words. */
const SAME_SPOT_CHARS = 600

/** Readings merged by chapter into runs of verses, chapters in the order first named. */
function unionReadings(readings: NotesReading[]): NotesReading[] {
  const by = new Map<string, { book: string; ch: number; vs: number[] }>()
  for (const r of readings) {
    const key = `${r.book}|${r.ch}`
    const e = by.get(key) ?? { book: r.book, ch: r.ch, vs: [] }
    by.set(key, e)
    for (let v = r.from; v <= r.to; v++) e.vs.push(v)
  }
  return [...by.values()].flatMap((e) =>
    runsOf(e.vs).map(([from, to]) => ({ book: e.book, ch: e.ch, from, to }))
  )
}

/** How many words may sit between text and the reference written after it:
 * "...was God. (This is St. John 1:1)". */
const PRE_GAP = 12

/** The claimed finds that end right before the reference, in one stretch, read backwards. */
function beforeHeader<T>(claimed: { item: T; hit: Hit }[], total: number): { item: T; hit: Hit }[] {
  const out: { item: T; hit: Hit }[] = []
  let start = total
  let gap = PRE_GAP
  for (const c of [...claimed].sort((a, b) => b.hit.end - a.hit.end)) {
    if (start - c.hit.end > gap) break
    start = Math.min(start, c.hit.start)
    gap = ZONE_GAP
    out.push(c)
  }
  return out
}

/** Which of the claimed finds count as this header's text. */
type Zone = <T>(claimed: { item: T; hit: Hit }[], block: Block) => { item: T; hit: Hit }[]
const UNDER: Zone = (claimed) => underHeader(claimed)
const BEFORE: Zone = (claimed, block) => beforeHeader(claimed, block.tokens.length)
const ANYWHERE: Zone = (claimed) => claimed

/** What a row is read from, when it is not simply the scanner's block. */
interface RowText {
  /** The text after the reference: its own block, grown over verse numbers the scanner
   * took for references, or the block a line of several references shares. */
  text: string
  /** Where `text` starts in the notes. */
  textAt: number
  /** The text before the reference that no earlier row has claimed. */
  pre: string
  /** One of several references on a line: whether another of them names this verse of
   * "book|ch". */
  others: ((key: string, v: number) => boolean) | null
  /** The last (or only) reference before the text. */
  last: boolean
  /** Whether "book|ch" is named by a reference beside or after this one: words found
   * under this header that belong to those are theirs. */
  near: (key: string) => boolean
  /** The verses the next reference names, by "book|ch". */
  nextNames: Map<string, Set<number>>
}

export function createNotesImport(deps: NotesImportDeps): NotesImport {
  const { bibles, messages, schedule, quoteSchedule } = deps

  async function review(raw: string): Promise<NotesReview> {
    const text = (raw || '').slice(0, NOTES_MAX_CHARS)
    const items = scanNotes(text)
    const versions = bibles.installed().map((v) => v.id)
    const hasBible = versions.length > 0
    const tapes = messages.list()
    const hasTapes = tapes.length > 0
    const tapeByNo = new Map<string, MessageMeta>()
    for (const t of tapes)
      if (!tapeByNo.has(t.tapeNo.toUpperCase())) tapeByNo.set(t.tapeNo.toUpperCase(), t)

    const chapters = new Map<string, ChapterData>()
    const chapterOf = (book: string, ch: number): ChapterData => {
      const key = `${book}|${ch}`
      let c = chapters.get(key)
      if (!c) chapters.set(key, (c = bibles.getChapter(book, ch)))
      return c
    }
    const verseText = (book: string, ch: number, v: number): string => {
      const by = chapterOf(book, ch).verses[v] ?? {}
      for (const id of versions) if (by[id]) return by[id]
      return Object.values(by)[0] ?? ''
    }
    const tapeCache = new Map<string, Message | null>()
    const tapeOf = (id: string): Message | null => {
      if (!tapeCache.has(id)) tapeCache.set(id, messages.get(id))
      return tapeCache.get(id) ?? null
    }

    /** The verses of one chapter whose words are in the block, in any installed translation. */
    const printedVerses = (
      block: Block,
      book: string,
      ch: number,
      zone: Zone = UNDER,
      hits?: Hit[]
    ): number[] => {
      if (block.tokens.length < 2) return []
      const data = chapterOf(book, ch)
      const cands: { item: number; hit: ReturnType<typeof align> }[] = []
      for (let v = 1; v <= data.verseCount; v++) {
        let best: ReturnType<typeof align> = null
        for (const t of Object.values(data.verses[v] ?? {})) {
          const h = align(block, wordsOf(t))
          if (h && (!best || h.score > best.score)) best = h
        }
        if (best) cands.push({ item: v, hit: best })
      }
      const kept = zone(claim(cands), block)
      if (hits) for (const c of kept) hits.push(c.hit)
      return kept.map((c) => c.item).sort((a, b) => a - b)
    }

    /** The paragraphs whose sentences are in the block, each with the part that is there. */
    const printedParas = (
      block: Block,
      paragraphs: { ord: number; label: string; text: string }[],
      zone: Zone = UNDER,
      hits?: Hit[]
    ): NotesQuote[] => {
      if (block.tokens.length < 4) return []
      const cands: {
        item: { p: number; s: number; words: number }
        hit: ReturnType<typeof align>
      }[] = []
      const counts: { sentences: number; long: number }[] = []
      // Sentences too short to place on their own ("See?", "Amen."), by paragraph.
      const short: Map<number, string[]>[] = []
      paragraphs.forEach((para, p) => {
        const sentences = splitSentences(para.text)
        const shorts = new Map<number, string[]>()
        let long = 0
        sentences.forEach((sentence, s) => {
          const tokens = wordsOf(sentence)
          if (tokens.length < 4) {
            shorts.set(s, tokens)
            return
          }
          long += 1
          const hit = align(block, tokens)
          if (hit) cands.push({ item: { p, s, words: tokens.length }, hit })
        })
        counts.push({ sentences: sentences.length, long })
        short.push(shorts)
      })
      const found = new Map<number, { from: number; to: number; words: number; n: number }>()
      for (const { item, hit } of zone(claim(cands), block)) {
        hits?.push(hit)
        const f = found.get(item.p)
        if (!f) found.set(item.p, { from: item.s, to: item.s, words: item.words, n: 1 })
        else {
          f.from = Math.min(f.from, item.s)
          f.to = Math.max(f.to, item.s)
          f.words += item.words
          f.n += 1
        }
      }
      // A short sentence beside the ones found belongs with them when its words are in the
      // notes too, so a paragraph pasted whole is filed whole.
      const there = (p: number, s: number): boolean => {
        const tokens = short[p].get(s)
        return tokens !== undefined && (tokens.length === 0 || align(block, tokens)?.score === 1)
      }
      for (const [p, f] of found) {
        while (f.from > 0 && there(p, f.from - 1)) f.from -= 1
        while (f.to < counts[p].sentences - 1 && there(p, f.to + 1)) f.to += 1
      }
      const out: NotesQuote[] = []
      for (const [p, f] of [...found].sort((a, b) => a[0] - b[0])) {
        // One short sentence is not a quote: it takes eight words, or every sentence there is.
        if (f.words < 8 && f.n < counts[p].long) continue
        const para = paragraphs[p]
        out.push({
          msgId: '',
          ord: para.ord,
          label: para.label,
          part: clampPart({ from: f.from, to: f.to }, counts[p].sentences)
        })
      }
      return out
    }

    const existingReadings = new Set(schedule.list().map(readingKey))
    const existingQuotes = new Set(quoteSchedule.list().map(quoteKey))

    interface Built {
      row: NotesRow
      /** The Bible or tape words this row found printed, so a quoted line inside it is not
       * looked up a second time. */
      matched: Block | null
      /** A one-verse header with its verse printed: may join the next one like it. */
      joinable: boolean
      /** The words were found before the reference, not after it. */
      fromPre?: boolean
      /** Where in the notes the words this row found after its reference end. */
      claimedTo?: number
      /** A plain header with no words under it: what it names. */
      bare?: NotesReading[]
      /** ...and it named a chapter alone. */
      bareWhole?: boolean
      /** A plain reference with its words printed after it: the verses printed. */
      under?: NotesReading[]
      /** The row found its words in the notes, not only its reference. */
      withText?: boolean
    }
    const built: (Built | null)[] = []

    const readingChoice = (label: string, readings: NotesReading[]): NotesChoice => ({
      label,
      title: formatReadings(readings),
      preview: readings[0]
        ? clip(verseText(readings[0].book, readings[0].ch, readings[0].from))
        : '',
      readings,
      quotes: []
    })

    const verseRow = (it: ScanVerse, idx: number, src: RowText): Built => {
      const block = indexBlock(src.text)
      const extent = bibles.bookExtentAnyVersion(it.book)
      const problems: string[] = []
      const header: NotesReading[] = []
      const printed: NotesReading[] = []
      const both: NotesReading[] = []
      let mismatch = false
      let anyPrinted = false
      let whole = false
      let explicit = false
      let byNumber = false
      const matchedText: string[] = []
      const hits: Hit[] = []

      const chs = [...new Set(it.segs.map((s) => s.ch))]
      const known = (ch: number): boolean => extent.verseCounts[ch - 1] !== undefined
      // Where the words are: under the reference, or, when nothing is, right before it
      // ("...and the Word was God." John 1:1).
      const after = new Map<number, number[]>()
      if (hasBible)
        for (const ch of chs)
          if (known(ch))
            after.set(ch, printedVerses(block, it.book, ch, src.others ? ANYWHERE : UNDER, hits))
      // The verses the header names outright, by chapter.
      const named = (ch: number): Set<number> => {
        const out = new Set<number>()
        for (const s of it.segs)
          if (s.ch === ch && s.from !== null && s.to !== null)
            for (let v = s.from; v <= Math.min(s.to, s.from + 200); v++) out.add(v)
        return out
      }
      // "Hebrews 11:1 ... without faith it is impossible to please him (Heb 11:6)": words
      // that run up to the next reference, for verses it names, are that reference's text,
      // written before it. Taken from the end backwards, and only verses this header does
      // not name itself, unless the next reference stands in brackets or after a dash,
      // which is how a citation is hung on the end of its text.
      let handed = false
      if (hasBible && src.last && !src.others) {
        const trails = /[([–—-]\s*$/.test(src.text)
        const cands: { ch: number; v: number; hit: Hit }[] = []
        for (const [ch, p] of after) {
          const theirs = src.nextNames.get(`${it.book}|${ch}`)
          if (!theirs || named(ch).size === 0) continue
          for (const v of p) {
            if (!theirs.has(v) || (named(ch).has(v) && !trails)) continue
            const hit = align(block, wordsOf(verseText(it.book, ch, v)))
            if (hit) cands.push({ ch, v, hit })
          }
        }
        let edge = block.tokens.length
        let gap = PRE_GAP
        for (const c of cands.sort((x, y) => y.hit.end - x.hit.end)) {
          if (edge - c.hit.end > gap) break
          edge = Math.min(edge, c.hit.start)
          gap = ZONE_GAP
          after.set(
            c.ch,
            (after.get(c.ch) ?? []).filter((v) => v !== c.v)
          )
          for (let k = hits.length - 1; k >= 0; k--)
            if (hits[k].end > c.hit.start && hits[k].start < c.hit.end) hits.splice(k, 1)
          handed = true
        }
      }
      let fromPre = false
      if (hasBible && src.last) {
        // The words sit before the reference when nothing is after it, or when what is
        // after it is another verse and this one's own is right before.
        const afterNone = [...after.values()].every((p) => p.length === 0)
        const afterOwn = [...after].some(
          ([ch, p]) => p.length > 0 && (named(ch).size === 0 || p.some((v) => named(ch).has(v)))
        )
        if (afterNone || !afterOwn) {
          const pre = indexBlock(src.pre)
          const found = new Map<number, number[]>()
          for (const ch of chs) {
            if (!known(ch)) continue
            const p = printedVerses(pre, it.book, ch, BEFORE)
            if (p.length > 0) found.set(ch, p)
          }
          const preOwn = [...found].some(
            ([ch, p]) => named(ch).size === 0 || p.some((v) => named(ch).has(v))
          )
          if (found.size > 0 && (afterNone || preOwn)) {
            for (const ch of chs) after.set(ch, found.get(ch) ?? [])
            hits.length = 0
            fromPre = true
          }
        }
      }

      for (const ch of chs) {
        const count = hasBible ? extent.verseCounts[ch - 1] : undefined
        if (hasBible && count === undefined) {
          problems.push(
            extent.chapters === 0
              ? `${it.book} is not in the installed Bible.`
              : `${it.book} has ${extent.chapters} ${extent.chapters === 1 ? 'chapter' : 'chapters'}, so there is no chapter ${ch}.`
          )
          continue
        }
        const top = count ?? TO_END
        let wholeCh = false
        const h = new Set<number>()
        for (const s of it.segs) {
          if (s.ch !== ch) continue
          if (s.from === null || s.to === null) {
            wholeCh = true
            continue
          }
          explicit = true
          const to = s.to === TO_END ? (count ?? s.from) : s.to
          if (count !== undefined && (s.from > count || to > count)) {
            problems.push(`${it.book} ${ch} has ${count} ${count === 1 ? 'verse' : 'verses'}.`)
          }
          for (let v = s.from; v <= Math.min(to, top); v++) h.add(v)
        }
        let p: number[] = after.get(ch) ?? []
        if (hasBible) {
          if (src.others) {
            // Several references share this text. A verse another of them names is that
            // one's, and only verses that run on from this header's own are its extras.
            const key = `${it.book}|${ch}`
            p = p.filter((v) => !src.others?.(key, v) || h.has(v))
            if (h.size > 0) {
              const keep = new Set<number>()
              for (const [from, to] of runsOf([...h, ...p])) {
                let mine = false
                for (let v = from; v <= to; v++) if (h.has(v)) mine = true
                if (mine) for (let v = from; v <= to; v++) keep.add(v)
              }
              p = p.filter((v) => keep.has(v))
            }
          }
          if (p.length === 0 && h.size > 0 && src.last && !fromPre) {
            p = numberedVerses(src.text, Math.min(...h), top)
            if (p.length > 0) byNumber = true
          }
          // A bare chapter with nothing printed under it is the whole chapter. With verses
          // printed, those are the ones meant.
          if (wholeCh && p.length === 0 && count !== undefined) {
            if (h.size === 0) whole = true
            for (let v = 1; v <= count; v++) h.add(v)
          }
        } else if (wholeCh && h.size === 0) {
          h.add(1)
        }
        if (p.length > 0) {
          anyPrinted = true
          for (const v of p) matchedText.push(verseText(it.book, ch, v))
        }
        const hEff = h.size > 0 ? [...h] : p
        const pEff = p.length > 0 ? p : hEff
        if (h.size > 0 && p.length > 0 && (h.size !== p.length || p.some((v) => !h.has(v))))
          mismatch = true
        const toReadings = (vs: Iterable<number>): NotesReading[] =>
          runsOf(vs).map(([from, to]) => ({ book: it.book, ch, from, to }))
        header.push(...toReadings(hEff))
        printed.push(...toReadings(pEff))
        both.push(...toReadings([...hEff, ...pEff]))
      }

      let flag: NotesRow['flag'] = null
      let choices: NotesChoice[] = []
      if (header.length > 0) {
        if (mismatch) {
          const cmp = headedOrPrinted(
            header,
            printed,
            both,
            fromPre ? 'Printed before it' : 'Printed under it'
          )
          flag = cmp.flag
          if (byNumber)
            flag.text +=
              ' Read from the verse numbers: the wording is not an installed translation.'
          choices = cmp.choices
        } else {
          choices = [readingChoice('', header)]
        }
      }
      let slip = false

      // A header that points at one place over words from another: a slip of the number.
      if (hasBible && !anyPrinted && explicit && header.length > 0 && src.last && !handed) {
        const other = elsewhere(src.text, it.book, chs, src.near, hits)
        if (other) {
          flag = {
            tone: 'check',
            text: `The header says ${formatReadings(header)}. The words under it are ${formatReadings(other.readings)}.`
          }
          choices = [
            readingChoice('Both', [...header, ...other.readings]),
            readingChoice('As headed', header),
            readingChoice('As printed', other.readings)
          ]
          matchedText.push(...other.texts)
          anyPrinted = true
          slip = true
        }
      }
      let checked = choices.length > 0
      const plain = problems.length === 0 && !it.passing && !slip && !byNumber
      // A header with nothing under it, which the row after it may turn out to print.
      const bare =
        plain && !flag && !anyPrinted && src.last && !src.others && choices.length === 1
          ? header
          : undefined
      // The verses found printed after the reference, when that is all there is to say.
      const under = plain && anyPrinted && !fromPre && !it.guessed ? printed : undefined
      if (!flag && whole) {
        if (it.passing) {
          flag = { tone: 'info', text: 'A whole chapter, named in passing. Tick it to add.' }
          checked = false
        } else flag = { tone: 'info', text: 'The whole chapter: the notes name no verses.' }
      }
      if (!flag && it.guessed && choices.length > 0)
        flag = { tone: 'info', text: `Read as ${it.book}.` }
      if (problems.length > 0) {
        const said = [...new Set(problems)].join(' ')
        flag = { tone: 'check', text: flag ? `${flag.text} ${said}` : said }
      }

      return {
        row: {
          id: `n${idx}`,
          kind: choices.length > 0 ? 'verse' : 'note',
          line: it.line,
          start: it.start,
          end: it.end,
          source: it.raw.replace(/\s+/g, ' '),
          meta: '',
          flag,
          choices,
          chosen: 0,
          checked
        },
        matched: matchedText.length > 0 ? indexBlock(matchedText.join(' ')) : null,
        joinable: choices.length === 1 && choices[0].readings.length === 1 && anyPrinted && !flag,
        fromPre,
        claimedTo: fromPre ? undefined : claimedTo(block, hits, src),
        bare,
        bareWhole: bare !== undefined && whole,
        under,
        withText: anyPrinted
      }
    }

    /** The flag and the choices for a header that names other verses than the printed ones. */
    function headedOrPrinted(
      header: NotesReading[],
      printed: NotesReading[],
      both: NotesReading[],
      place: string
    ): { flag: NonNullable<NotesRow['flag']>; choices: NotesChoice[] } {
      const flag = {
        tone: 'check' as const,
        text: `The header says ${formatReadings(header)}. ${place}: ${formatReadings(printed)}.`
      }
      if (sameReadings(both, printed))
        return {
          flag,
          choices: [readingChoice('As printed', printed), readingChoice('As headed', header)]
        }
      if (sameReadings(both, header))
        return {
          flag,
          choices: [readingChoice('As headed', header), readingChoice('As printed', printed)]
        }
      return {
        flag,
        choices: [
          readingChoice('Both', both),
          readingChoice('As headed', header),
          readingChoice('As printed', printed)
        ]
      }
    }

    /** Where in the notes the last of the hits ends. */
    function claimedTo(block: Block, hits: Hit[], src: RowText): number | undefined {
      if (hits.length === 0) return undefined
      const end = Math.max(...hits.map((h) => h.end))
      return src.textAt + (end < block.pos.length ? block.pos[end] : src.text.length)
    }

    /** The words straight under a header, looked up in the whole Bible. Only what is
     * printed right there counts: commentary that quotes another verse further down is not
     * the header's text. */
    function elsewhere(
      blockText: string,
      book: string,
      chs: number[],
      near: (key: string) => boolean,
      hits: Hit[]
    ): { readings: NotesReading[]; texts: string[] } | null {
      const lead = blockText.replace(/^[\s\-–—:;,.)"“”'(\]]+/, '').split(/\n\s*\n/)[0] ?? ''
      const leadWords = lead.split(/\s+/).filter(Boolean)
      if (leadWords.length < 8) return null
      const block = indexBlock(lead)
      const q = leadWords.slice(0, 8).join(' ')
      for (const versionId of versions.slice(0, 3)) {
        for (const hit of bibles.search(q, versionId, 3).hits) {
          if (hit.book === book && chs.includes(hit.chapter)) continue
          // Words that belong to the reference written beside or after them are not a slip.
          if (near(`${hit.book}|${hit.chapter}`)) continue
          const h = align(block, wordsOf(hit.text))
          if (!isPrinted(h) || h.start > 6) continue
          const found: Hit[] = []
          const vs = printedVerses(block, hit.book, hit.chapter, UNDER, found)
          if (vs.length === 0) continue
          hits.push(...found)
          return {
            readings: runsOf(vs).map(([from, to]) => ({
              book: hit.book,
              ch: hit.chapter,
              from,
              to
            })),
            texts: vs.map((v) => verseText(hit.book, hit.chapter, v))
          }
        }
      }
      return null
    }

    const quoteTitle = (quotes: NotesQuote[]): string => {
      const labels = quotes.map((q) => Number(bareLabel(q.label)))
      const prefix = quotes.some((q) => /^E-/i.test(q.label)) ? 'E-' : ''
      const named = labels.every((n) => Number.isInteger(n))
        ? runsOf(labels)
            .map(([a, b]) => (b > a ? `${prefix}${a}–${prefix}${b}` : `${prefix}${a}`))
            .join(', ')
        : quotes.map((q) => q.label).join(', ')
      return `¶${named}${quotes.length === 1 && quotes[0].part ? ' (part)' : ''}`
    }
    const quoteChoice = (label: string, quotes: NotesQuote[], tape: Message): NotesChoice => {
      const first = quotes[0]
      const para = first ? tape.paragraphs.find((p) => p.ord === first.ord) : undefined
      return {
        label,
        title: quoteTitle(quotes),
        preview: para ? clip(partText(para.text, first.part)) : '',
        readings: [],
        quotes
      }
    }

    /** The tapes a number in the notes can mean. "64-0823" is two tapes in the library,
     * 64-0823M and 64-0823E; "63-0318E" may be written for a day with one tape. */
    const tapesFor = (tapeNo: string): MessageMeta[] => {
      const exact = tapeByNo.get(tapeNo)
      if (exact) return [exact]
      const day = tapeNo.slice(0, 7)
      const lettered = tapeNo.length > 7
      return tapes.filter((t) => {
        const no = t.tapeNo.toUpperCase()
        return lettered ? no === day : no.length === 8 && no.startsWith(day)
      })
    }

    const tapeRow = (it: ScanTape, idx: number, src: RowText): Built => {
      const base = {
        id: `n${idx}`,
        line: it.line,
        start: it.start,
        end: it.end,
        source: it.tapeNo,
        chosen: 0
      }
      const note = (text: string, tone: 'check' | 'info', meta = ''): Built => ({
        row: { ...base, kind: 'note', meta, flag: { tone, text }, choices: [], checked: false },
        matched: null,
        joinable: false
      })
      const metas = tapesFor(it.tapeNo)
      if (metas.length === 0) {
        return note(
          hasTapes
            ? `Tape ${it.tapeNo} is not in the library.`
            : `Tape ${it.tapeNo} is not in the library. Install the tapes in Settings → Message.`,
          'check'
        )
      }
      if (metas.length === 1) {
        const built = oneTape(it, idx, src, metas[0])
        if (metas[0].tapeNo.toUpperCase() !== it.tapeNo && built.row.kind === 'quote')
          addFlag(built.row, 'info', `Read as ${metas[0].tapeNo}.`)
        return built
      }
      // The day has more than one tape and the notes do not say which. The words say it,
      // when they are printed; if not, the operator picks.
      const names = metas.map((m) => m.tapeNo)
      const said = `The notes say ${it.tapeNo}. The library has ${names.join(' and ')}.`
      const tries = metas.map((m) => oneTape(it, idx, src, m))
      const withWords = tries.find((t) => t.matched)
      if (withWords) {
        const no = metas[tries.indexOf(withWords)].tapeNo
        addFlag(withWords.row, 'info', `${said} The words are from ${no}.`)
        return withWords
      }
      const usable = tries.filter((t) => t.row.kind === 'quote')
      if (usable.length === 0)
        return note(`${said} The notes name no paragraph and none of its words.`, 'check')
      return {
        row: {
          ...base,
          kind: 'quote',
          meta: usable.length === 1 ? usable[0].row.meta : '',
          flag: { tone: 'check', text: said },
          choices: usable.map((t) => ({
            ...t.row.choices[0],
            label: metas[tries.indexOf(t)].tapeNo
          })),
          checked: true
        },
        matched: null,
        joinable: false
      }
    }

    const addFlag = (row: NotesRow, tone: 'check' | 'info', text: string): void => {
      row.flag = row.flag
        ? { tone: row.flag.tone === 'check' ? 'check' : tone, text: `${text} ${row.flag.text}` }
        : { tone, text }
    }

    const oneTape = (it: ScanTape, idx: number, src: RowText, meta: MessageMeta): Built => {
      const base = {
        id: `n${idx}`,
        line: it.line,
        start: it.start,
        end: it.end,
        source: it.tapeNo,
        chosen: 0
      }
      const note = (text: string, tone: 'check' | 'info', meta = ''): Built => ({
        row: { ...base, kind: 'note', meta, flag: { tone, text }, choices: [], checked: false },
        matched: null,
        joinable: false
      })
      const tape = tapeOf(meta.id)
      if (!tape || tape.paragraphs.length === 0)
        return note(`Tape ${meta.tapeNo} is not in the library.`, 'check')
      const tapeName = `${tape.title} · ${tape.tapeNo}`
      const withId = (q: NotesQuote): NotesQuote => ({ ...q, msgId: tape.id })
      const block = indexBlock(src.text)
      const hits: Hit[] = []
      let printed = printedParas(block, tape.paragraphs, UNDER, hits).map(withId)
      // Words right before the number that no earlier row took are this number's quote,
      // written first: when nothing is under it, or when what is under it is not the
      // paragraph the notes cite and what is before it is (or they cite none).
      let fromPre = false
      const before = printedParas(indexBlock(src.pre), tape.paragraphs, BEFORE).map(withId)
      const labels = new Set(it.cited)
      const own = (qs: NotesQuote[]): boolean =>
        labels.size === 0 || qs.some((q) => labels.has(bareLabel(q.label)))
      if (
        before.length > 0 &&
        (printed.length === 0 || (own(before) && (labels.size === 0 || !own(printed))))
      ) {
        printed = before
        hits.length = 0
        fromPre = true
      }
      const byLabel = (label: string): NotesQuote | null => {
        const p = tape.paragraphs.find((x) => bareLabel(x.label) === label)
        return p ? { msgId: tape.id, ord: p.ord, label: p.label, part: null } : null
      }
      // A number that opens the line under the tape number names a paragraph only when the
      // words beside it are that tape's: otherwise it is the pastor's own numbered point.
      const named = [
        ...new Set([...it.cited, ...(printed.length > 0 && !fromPre ? it.leading : [])])
      ]
      const missing = it.cited.filter((l) => !byLabel(l))
      const cited = named.map(byLabel).filter((q): q is NotesQuote => q !== null)

      if (cited.length === 0 && printed.length === 0) {
        if (missing.length > 0)
          return note(`Tape ${tape.tapeNo} has no ¶${missing.join(', ¶')}.`, 'check', tapeName)
        return note(
          'The notes name this tape, but no paragraph and none of its words.',
          'info',
          tapeName
        )
      }

      const citedOrds = new Set(cited.map((q) => q.ord))
      const printedOrds = new Set(printed.map((q) => q.ord))
      const mismatch =
        cited.length > 0 &&
        printed.length > 0 &&
        (citedOrds.size !== printedOrds.size || [...printedOrds].some((o) => !citedOrds.has(o)))
      let flag: NotesRow['flag'] = null
      let choices: NotesChoice[]
      if (mismatch) {
        const both = [...printed, ...cited.filter((q) => !printedOrds.has(q.ord))].sort(
          (a, b) => a.ord - b.ord
        )
        flag = {
          tone: 'check',
          text: `The notes say ${quoteTitle(cited)}. The words printed are from ${quoteTitle(printed.map((q) => ({ ...q, part: null })))}.`
        }
        choices =
          both.length === printed.length
            ? [quoteChoice('As printed', printed, tape), quoteChoice('As numbered', cited, tape)]
            : [
                quoteChoice('Both', both, tape),
                quoteChoice('As numbered', cited, tape),
                quoteChoice('As printed', printed, tape)
              ]
      } else {
        // Printed wins over cited when they agree: it knows which sentences are there.
        choices = [quoteChoice('', printed.length > 0 ? printed : cited, tape)]
      }
      if (missing.length > 0) {
        const said = `Tape ${tape.tapeNo} has no ¶${missing.join(', ¶')}.`
        flag = { tone: 'check', text: flag ? `${flag.text} ${said}` : said }
      }
      const matchedText = printed.map(
        (q) => tape.paragraphs.find((p) => p.ord === q.ord)?.text ?? ''
      )
      return {
        row: { ...base, kind: 'quote', meta: tapeName, flag, choices, checked: true },
        matched: matchedText.length > 0 ? indexBlock(matchedText.join(' ')) : null,
        joinable: false,
        fromPre,
        claimedTo: fromPre ? undefined : claimedTo(block, hits, src),
        withText: printed.length > 0
      }
    }

    let lookups = 0
    const saidRow = async (it: ScanSaid, idx: number): Promise<Built | null> => {
      const tokens = wordsOf(it.text)
      // Already accounted for: it is the verse or the quote printed under its own header,
      // under a header it shares a line with, or right before the reference that follows.
      const holders: (Built | null)[] = []
      if (it.owner !== null) {
        const owner = swallowedBy.get(it.owner) ?? it.owner
        for (const m of groupOf.get(owner) ?? [owner]) holders.push(built[m])
      }
      for (let n = 0; n < mainCount; n++) {
        if (items[n].start <= it.start || swallowedBy.has(n)) continue
        if (built[n]?.fromPre) holders.push(built[n])
        break
      }
      if (holders.some((b) => b?.matched && isPrinted(align(b.matched, tokens)))) return null
      if (lookups >= SAID_LOOKUPS_MAX) return null
      lookups += 1
      const block = indexBlock(it.text)
      const base = {
        id: `n${idx}`,
        line: it.line,
        start: it.start,
        end: it.end,
        source: clip(`“${it.text}”`, 60),
        chosen: 0
      }
      const firstWords = (n: number): string =>
        it.text.split(/\s+/).filter(Boolean).slice(0, n).join(' ')
      const found: NotesRow['flag'] = {
        tone: 'info',
        text: 'No reference in the notes. Found by its words.'
      }

      for (const versionId of versions.slice(0, 3)) {
        for (const hit of bibles.search(firstWords(8), versionId, 3).hits) {
          if (!isPrinted(align(block, wordsOf(hit.text)))) continue
          const vs = printedVerses(block, hit.book, hit.chapter)
          if (vs.length === 0) continue
          const readings = runsOf(vs).map(([from, to]) => ({
            book: hit.book,
            ch: hit.chapter,
            from,
            to
          }))
          return {
            row: {
              ...base,
              kind: 'verse',
              meta: '',
              flag: found,
              choices: [readingChoice('', readings)],
              checked: true
            },
            matched: null,
            joinable: false
          }
        }
      }
      if (hasTapes && tokens.length >= 8) {
        const q = firstWords(14)
        const res = deps.searchMessages
          ? await deps.searchMessages(q, null)
          : messages.search(q, null)
        for (const hit of res.quotes.slice(0, 5)) {
          const quotes = printedParas(block, [hit]).map((x) => ({ ...x, msgId: hit.msgId }))
          if (quotes.length === 0) continue
          const tape = tapeOf(hit.msgId)
          if (!tape) continue
          return {
            row: {
              ...base,
              kind: 'quote',
              meta: `${hit.title} · ${hit.tapeNo}`,
              flag: found,
              choices: [quoteChoice('', quotes, tape)],
              checked: true
            },
            matched: null,
            joinable: false
          }
        }
      }
      return {
        row: {
          ...base,
          kind: 'note',
          meta: '',
          flag: {
            tone: 'info',
            text: 'In quotation marks, but not found in the Bible or the tapes.'
          },
          choices: [],
          checked: false
        },
        matched: null,
        joinable: false
      }
    }

    const firstSaid = items.findIndex((x) => x.kind === 'said')
    const mainCount = firstSaid < 0 ? items.length : firstSaid

    // A verse number inside printed text can look like a reference: "...whose name was
    // John. 7 The same came for a witness". When the words of this row run straight
    // through the next find, that find is part of the text, and the text goes on past it.
    const texts = items.map((x) => x.block)
    const swallowedBy = new Map<number, number>()
    const runsThrough = (it: ScanVerse | ScanTape, text: string, offset: number): boolean => {
      const block = indexBlock(text)
      const hits: Hit[] = []
      if (it.kind === 'verse') {
        const extent = bibles.bookExtentAnyVersion(it.book)
        for (const ch of new Set(it.segs.map((s) => s.ch)))
          if (extent.verseCounts[ch - 1] !== undefined)
            printedVerses(block, it.book, ch, UNDER, hits)
      } else {
        for (const meta of tapesFor(it.tapeNo)) {
          const tape = tapeOf(meta.id)
          if (tape) printedParas(block, tape.paragraphs, UNDER, hits)
        }
      }
      return hits.some((h) => hitHolds(block, h, offset))
    }
    for (let i = 0; i < mainCount; i++) {
      const it = items[i]
      if (swallowedBy.has(i) || it.kind === 'said') continue
      if (it.kind === 'verse' ? !hasBible : !hasTapes) continue
      for (let j = i + 1; j < mainCount; j++) {
        const next = items[j]
        if (it.end + texts[i].length !== next.start || next.raw.length !== next.end - next.start)
          break
        const grown = texts[i] + next.raw + next.block
        if (!runsThrough(it, grown, texts[i].length)) break
        texts[i] = grown
        swallowedBy.set(j, i)
      }
    }

    // "John 1:1; Romans 8:28" on one line, the text of both underneath: every reference
    // on the line reads the text under the last one.
    const groupOf = new Map<number, number[]>()
    const nextLive = (i: number): number => {
      let n = i + 1
      while (n < mainCount && swallowedBy.has(n)) n += 1
      return n
    }
    const sharesLine = (i: number): boolean => {
      const n = nextLive(i)
      return (
        n < mainCount &&
        items[i].kind === 'verse' &&
        items[n].kind === 'verse' &&
        !texts[i].includes('\n') &&
        wordsOf(texts[i]).length < 2
      )
    }
    for (let i = 0; i < mainCount; i++) {
      if (swallowedBy.has(i)) continue
      const members = [i]
      let k = i
      while (sharesLine(k)) members.push((k = nextLive(k)))
      if (members.length > 1) for (const m of members) groupOf.set(m, members)
      i = k
    }
    const namedBy = (it: ScanVerse): Map<string, Set<number>> => {
      const out = new Map<string, Set<number>>()
      for (const s of it.segs) {
        const key = `${it.book}|${s.ch}`
        const set = out.get(key) ?? new Set<number>()
        out.set(key, set)
        if (s.from === null || s.to === null) continue
        for (let v = s.from; v <= Math.min(s.to, s.from + 200); v++) set.add(v)
      }
      return out
    }

    // How many of a line's references name each verse, by "book|ch": worked out once for
    // the line, so a line of a thousand references costs a thousand, not a billion.
    const groupCounts = new Map<number, Map<string, Map<number, number>>>()
    const groupNames = (last: number, members: number[]): Map<string, Map<number, number>> => {
      let counts = groupCounts.get(last)
      if (counts) return counts
      counts = new Map()
      for (const m of members) {
        const other = items[m]
        if (other.kind !== 'verse') continue
        for (const [key, set] of namedBy(other)) {
          const by = counts.get(key) ?? new Map<number, number>()
          counts.set(key, by)
          for (const v of set) by.set(v, (by.get(v) ?? 0) + 1)
        }
      }
      groupCounts.set(last, counts)
      return counts
    }

    let claimed = 0
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      if (it.kind === 'said') {
        built.push(await saidRow(it, i))
        continue
      }
      if (swallowedBy.has(i)) {
        built.push(null)
        continue
      }
      const members = groupOf.get(i)
      const last = members ? members[members.length - 1] : i
      const group = members ? groupNames(last, members) : null
      const own = it.kind === 'verse' ? namedBy(it) : new Map<string, Set<number>>()
      const others = group
        ? (key: string, v: number): boolean =>
            (group.get(key)?.get(v) ?? 0) - (own.get(key)?.has(v) ? 1 : 0) > 0
        : null
      const after = items[nextLive(last)]
      const nextNames =
        nextLive(last) < mainCount && after.kind === 'verse'
          ? namedBy(after)
          : new Map<string, Set<number>>()
      const near = (key: string): boolean => nextNames.has(key) || (group?.has(key) ?? false)
      // What an earlier row found under its own reference is not this one's to find again.
      const preAt = it.start - it.pre.length
      const src: RowText = {
        text: texts[last],
        textAt: items[last].end,
        pre: it.pre.slice(Math.min(it.pre.length, Math.max(0, claimed - preAt))),
        others,
        last: i === last,
        near,
        nextNames
      }
      const b = it.kind === 'verse' ? verseRow(it, i, src) : tapeRow(it, i, src)
      if (b.claimedTo !== undefined) claimed = Math.max(claimed, b.claimedTo)
      built.push(b)
    }

    const endOf = (b: Built): number => Math.max(b.row.end, b.claimedTo ?? 0)

    // "John 1:1 ... John 1:2 ... John 1:3 ...", each verse under its own header, is one
    // reading. Only headers that follow each other directly join.
    for (let i = 0; i + 1 < mainCount; i++) {
      const a = built[i]
      if (!a?.joinable) continue
      let j = i + 1
      for (; j < mainCount; j++) {
        const b = built[j]
        if (!b?.joinable) break
        const ra = a.row.choices[0].readings[0]
        const rb = b.row.choices[0].readings[0]
        if (rb.book !== ra.book || rb.ch !== ra.ch || rb.from !== ra.to + 1) break
        // Thirty lines of sermon between two verses: two readings, not one.
        if (b.row.start - endOf(a) > SAME_SPOT_CHARS) break
        const joined = { ...ra, to: rb.to }
        a.row.choices = [readingChoice('', [joined])]
        a.under = [joined]
        a.claimedTo = b.claimedTo
        a.row.end = b.row.end
        a.row.source = `${a.row.source.split(' to ')[0]} to ${b.row.source}`
        built[j] = null
      }
      i = j - 1
    }

    // A header, and right under it the same verses printed with a reference of their own:
    //   Malachi 4:5-6
    //   Malachi 4:5 Behold, I will send you Elijah...
    //   Malachi 4:6 And he shall turn the heart...
    // That is one reading, the header with its text, not two.
    for (let i = 0; i + 1 < mainCount; i++) {
      const a = built[i]
      const b = built[i + 1]
      if (!a?.bare || !b?.under || b.row.kind !== 'verse') continue
      if (!texts[i].includes('\n') || wordsOf(texts[i]).length >= 2) continue
      const places = new Set(a.bare.map((r) => `${r.book}|${r.ch}`))
      if (!b.under.every((r) => places.has(`${r.book}|${r.ch}`))) continue
      const header = unionReadings(a.bare)
      const printed = unionReadings(b.under)
      if (a.bareWhole || sameReadings(header, printed)) {
        a.row.choices = [readingChoice('', printed)]
        a.row.flag = null
      } else {
        const cmp = headedOrPrinted(
          header,
          printed,
          unionReadings([...a.bare, ...b.under]),
          'Printed under it'
        )
        a.row.choices = cmp.choices
        a.row.flag = cmp.flag
      }
      a.row.chosen = 0
      a.row.checked = true
      a.row.end = b.row.end
      a.matched = b.matched
      a.claimedTo = b.claimedTo
      a.withText = true
      a.joinable = false
      built[i + 1] = null
    }

    const kept = built
      .filter((b): b is Built => b !== null)
      .sort((a, b) => a.row.start - b.row.start)
    const rows = kept.map((b) => b.row)

    // He comes back to a verse or a quote later in the notes: that is meant, and it files
    // again. The same thing twice in one spot is one thing, and what the schedule already
    // holds is not added over: those start unticked and say why.
    const lastAt = new Map<string, number>()
    const firstLine = new Map<string, number>()
    let prev = -1
    const versesOf = (readings: NotesReading[]): string[] =>
      readings.flatMap((r) =>
        Array.from({ length: r.to - r.from + 1 }, (_, n) => `${r.book}|${r.ch}|${r.from + n}`)
      )
    kept.forEach((b, idx) => {
      const row = b.row
      const c = row.choices[row.chosen]
      // A row that arrives unticked (a chapter named in passing) is not a mention the next
      // one can be the same as.
      if (!c || !row.checked) return
      const keys = [...c.readings.map(readingKey), ...c.quotes.map(quoteKey)]
      const say = (text: string): void => {
        row.flag = row.flag
          ? { tone: row.flag.tone, text: `${row.flag.text} ${text}` }
          : { tone: 'info', text }
      }
      const before = prev >= 0 ? kept[prev] : null
      const close = (earlier: Built): boolean => row.start - endOf(earlier) <= SAME_SPOT_CHARS
      // The same spot: straight after the row that filed it, or the text, a few lines
      // down, of a header that stood with others on its line.
      const sameSpot = (k: string): boolean => {
        const at = lastAt.get(k)
        if (at === undefined) return false
        const earlier = kept[at]
        return close(earlier) && (at === prev || (!earlier.withText && b.withText === true))
      }
      if (keys.every((k) => existingReadings.has(k) || existingQuotes.has(k))) {
        row.checked = false
        say('Already in the schedule.')
      } else if (keys.every(sameSpot)) {
        row.checked = false
        say('Same as the one just above.')
      } else if (
        before &&
        close(before) &&
        c.readings.length > 0 &&
        c.quotes.length === 0 &&
        (() => {
          const above = new Set(before.row.choices.flatMap((x) => versesOf(x.readings)))
          return versesOf(c.readings).every((v) => above.has(v))
        })()
      ) {
        // "John 1:1-3" with its text, then "notice John 1:3": on screen already.
        row.checked = false
        say('Part of the one just above.')
      } else if (keys.every((k) => firstLine.has(k))) {
        say(
          `Also on line ${Math.min(...keys.map((k) => firstLine.get(k) ?? row.line))}. Filed again here.`
        )
      }
      // A row unticked as part of the spot above leaves that row as the spot: the next
      // sub-point is measured against it too.
      const spot = row.checked || prev < 0 ? idx : prev
      for (const k of keys) {
        lastAt.set(k, spot)
        if (row.checked && !firstLine.has(k)) firstLine.set(k, row.line)
      }
      prev = spot
    })

    return { rows, hasBible, hasTapes }
  }

  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n)

  function file(picks: NotesPicks): NotesFiled {
    const beforeR = new Set(schedule.list().map((r) => r.id))
    const beforeQ = new Set(quoteSchedule.list().map((q) => q.id))
    // Crosses IPC: take only well-formed rows, and only the fields a schedule stores.
    for (const r of Array.isArray(picks?.readings) ? picks.readings : []) {
      if (typeof r?.book !== 'string' || !whole(r.ch) || !whole(r.from) || !whole(r.to)) continue
      if (r.ch < 1 || r.from < 1 || r.to < r.from) continue
      // The operator ticked it: a repeat is meant (the notes come back to it).
      schedule.add({ book: r.book, ch: r.ch, from: r.from, to: r.to }, { repeat: true })
    }
    for (const q of Array.isArray(picks?.quotes) ? picks.quotes : []) {
      if (typeof q?.msgId !== 'string' || !whole(q.ord)) continue
      quoteSchedule.add(q.msgId, q.ord, q.part ?? null, { repeat: true })
    }
    return {
      readingIds: schedule
        .list()
        .map((r) => r.id)
        .filter((id) => !beforeR.has(id)),
      quoteIds: quoteSchedule
        .list()
        .map((q) => q.id)
        .filter((id) => !beforeQ.has(id))
    }
  }

  return { review, file }
}
