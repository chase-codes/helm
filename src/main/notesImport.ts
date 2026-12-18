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
const SAID_LOOKUPS_MAX = 40
const PREVIEW_CHARS = 160

const clip = (s: string, n = PREVIEW_CHARS): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}
const readingKey = (r: NotesReading): string => `${r.book}|${r.ch}|${r.from}|${r.to}`
const quoteKey = (q: { msgId: string; ord: number; part?: QuotePart | null }): string =>
  `${q.msgId}|${q.ord}|${q.part ? `${q.part.from}-${q.part.to}` : ''}`
const sameReadings = (a: NotesReading[], b: NotesReading[]): boolean =>
  a.length === b.length && a.every((r, i) => readingKey(r) === readingKey(b[i]))
const bareLabel = (label: string): string => label.replace(/^E-/i, '').trim()

/** Verse numbers printed in the notes, counting up from the header's first verse: the
 * evidence left when the wording is a translation Helm does not have. */
function numberedVerses(block: string, first: number, max: number): number[] {
  const marks: number[] = []
  // "1 In the beginning" or "[1] In the beginning". Not "1." or "1)": that is an outline.
  for (const m of block.matchAll(/(?:^|[\s[])(\d{1,3})\]?\s+(?=["“‘']?[A-Za-z])/g))
    marks.push(Number(m[1]))
  let at = marks.findIndex((n) => n === first || n === first + 1)
  if (at < 0) return []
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
    const printedVerses = (block: Block, book: string, ch: number): number[] => {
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
      return underHeader(claim(cands))
        .map((c) => c.item)
        .sort((a, b) => a - b)
    }

    /** The paragraphs whose sentences are in the block, each with the part that is there. */
    const printedParas = (
      block: Block,
      paragraphs: { ord: number; label: string; text: string }[]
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
      for (const { item } of underHeader(claim(cands))) {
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
    const seenReadings = new Set<string>()
    const seenQuotes = new Set<string>()

    interface Built {
      row: NotesRow
      /** The Bible or tape words this row found printed, so a quoted line inside it is not
       * looked up a second time. */
      matched: Block | null
      /** A one-verse header with its verse printed: may join the next one like it. */
      joinable: boolean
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

    const verseRow = (it: ScanVerse, idx: number): Built => {
      const block = indexBlock(it.block)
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

      const chs = [...new Set(it.segs.map((s) => s.ch))]
      for (const ch of chs) {
        const count = hasBible ? extent.verseCounts[ch - 1] : undefined
        if (hasBible && count === undefined) {
          problems.push(
            `${it.book} has ${extent.chapters} ${extent.chapters === 1 ? 'chapter' : 'chapters'}, so there is no chapter ${ch}.`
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
            problems.push(`${it.book} ${ch} has ${count} verses.`)
          }
          for (let v = s.from; v <= Math.min(to, top); v++) h.add(v)
        }
        let p: number[] = []
        if (hasBible) {
          p = printedVerses(block, it.book, ch)
          if (p.length === 0 && h.size > 0) {
            p = numberedVerses(it.block, Math.min(...h), top)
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
          flag = {
            tone: 'check',
            text:
              `The header says ${formatReadings(header)}. Printed under it: ${formatReadings(printed)}.` +
              (byNumber
                ? ' Read from the verse numbers: the wording is not an installed translation.'
                : '')
          }
          if (sameReadings(both, printed))
            choices = [readingChoice('As printed', printed), readingChoice('As headed', header)]
          else if (sameReadings(both, header))
            choices = [readingChoice('As headed', header), readingChoice('As printed', printed)]
          else
            choices = [
              readingChoice('Both', both),
              readingChoice('As headed', header),
              readingChoice('As printed', printed)
            ]
        } else {
          choices = [readingChoice('', header)]
        }
      }

      // A header that points at one place over words from another: a slip of the number.
      if (hasBible && !anyPrinted && explicit && header.length > 0) {
        const other = elsewhere(it.block, it.book, chs)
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
        }
      }
      if (!flag && whole)
        flag = { tone: 'info', text: 'The whole chapter: the notes name no verses.' }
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
          checked: choices.length > 0
        },
        matched: matchedText.length > 0 ? indexBlock(matchedText.join(' ')) : null,
        joinable: choices.length === 1 && choices[0].readings.length === 1 && anyPrinted && !flag
      }
    }

    /** The words straight under a header, looked up in the whole Bible. Only what is
     * printed right there counts: commentary that quotes another verse further down is not
     * the header's text. */
    function elsewhere(
      blockText: string,
      book: string,
      chs: number[]
    ): { readings: NotesReading[]; texts: string[] } | null {
      const lead = blockText.replace(/^[\s\-–—:;,.)"“”'(\]]+/, '').split(/\n\s*\n/)[0] ?? ''
      const leadWords = lead.split(/\s+/).filter(Boolean)
      if (leadWords.length < 8) return null
      const block = indexBlock(lead)
      const q = leadWords.slice(0, 8).join(' ')
      for (const versionId of versions.slice(0, 3)) {
        for (const hit of bibles.search(q, versionId, 3).hits) {
          if (hit.book === book && chs.includes(hit.chapter)) continue
          const h = align(block, wordsOf(hit.text))
          if (!isPrinted(h) || h.start > 6) continue
          const vs = printedVerses(block, hit.book, hit.chapter)
          if (vs.length === 0) continue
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

    const tapeRow = (it: ScanTape, idx: number): Built => {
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
      const meta = tapeByNo.get(it.tapeNo)
      const tape = meta ? tapeOf(meta.id) : null
      if (!meta || !tape || tape.paragraphs.length === 0) {
        return note(
          hasTapes
            ? `Tape ${it.tapeNo} is not in the library.`
            : `Tape ${it.tapeNo} is not in the library. Install the tapes in Settings → Message.`,
          'check'
        )
      }
      const tapeName = `${tape.title} · ${tape.tapeNo}`
      const withId = (q: NotesQuote): NotesQuote => ({ ...q, msgId: tape.id })
      const printed = printedParas(indexBlock(it.block), tape.paragraphs).map(withId)
      const byLabel = (label: string): NotesQuote | null => {
        const p = tape.paragraphs.find((x) => bareLabel(x.label) === label)
        return p ? { msgId: tape.id, ord: p.ord, label: p.label, part: null } : null
      }
      // A number that opens the line under the tape number names a paragraph only when the
      // words beside it are that tape's: otherwise it is the pastor's own numbered point.
      const named = [...new Set([...it.cited, ...(printed.length > 0 ? it.leading : [])])]
      const missing = it.cited.filter((l) => !byLabel(l))
      const cited = named.map(byLabel).filter((q): q is NotesQuote => q !== null)

      if (cited.length === 0 && printed.length === 0) {
        if (missing.length > 0)
          return note(`Tape ${it.tapeNo} has no ¶${missing.join(', ¶')}.`, 'check', tapeName)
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
        const said = `Tape ${it.tapeNo} has no ¶${missing.join(', ¶')}.`
        flag = { tone: 'check', text: flag ? `${flag.text} ${said}` : said }
      }
      const matchedText = printed.map(
        (q) => tape.paragraphs.find((p) => p.ord === q.ord)?.text ?? ''
      )
      return {
        row: { ...base, kind: 'quote', meta: tapeName, flag, choices, checked: true },
        matched: matchedText.length > 0 ? indexBlock(matchedText.join(' ')) : null,
        joinable: false
      }
    }

    let lookups = 0
    const saidRow = async (it: ScanSaid, idx: number): Promise<Built | null> => {
      const tokens = wordsOf(it.text)
      const owner = it.owner !== null ? built[it.owner] : null
      // Already accounted for: it is the verse or the quote printed under its own header.
      if (owner?.matched && isPrinted(align(owner.matched, tokens))) return null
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

    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      if (it.kind === 'verse') built.push(verseRow(it, i))
      else if (it.kind === 'tape') built.push(tapeRow(it, i))
      else built.push(await saidRow(it, i))
    }

    // "John 1:1 ... John 1:2 ... John 1:3 ...", each verse under its own header, is one
    // reading. Only headers that follow each other directly join.
    const firstSaid = items.findIndex((x) => x.kind === 'said')
    const mainCount = firstSaid < 0 ? items.length : firstSaid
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
        const joined = { ...ra, to: rb.to }
        a.row.choices = [readingChoice('', [joined])]
        a.row.end = b.row.end
        a.row.source = `${a.row.source.split(' to ')[0]} to ${b.row.source}`
        built[j] = null
      }
      i = j - 1
    }

    const rows = built
      .filter((b): b is Built => b !== null)
      .map((b) => b.row)
      .sort((a, b) => a.start - b.start)

    // A row that would add nothing starts unticked and says why.
    for (const row of rows) {
      const c = row.choices[row.chosen]
      if (!c) continue
      const keys = [...c.readings.map(readingKey), ...c.quotes.map(quoteKey)]
      const inSchedule = keys.every((k) => existingReadings.has(k) || existingQuotes.has(k))
      const repeated = keys.every(
        (k) =>
          existingReadings.has(k) ||
          existingQuotes.has(k) ||
          seenReadings.has(k) ||
          seenQuotes.has(k)
      )
      if (repeated) {
        row.checked = false
        if (!row.flag)
          row.flag = {
            tone: 'info',
            text: inSchedule ? 'Already in the schedule.' : 'Same as an earlier line.'
          }
      }
      for (const r of c.readings) seenReadings.add(readingKey(r))
      for (const q of c.quotes) seenQuotes.add(quoteKey(q))
    }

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
      schedule.add({ book: r.book, ch: r.ch, from: r.from, to: r.to })
    }
    for (const q of Array.isArray(picks?.quotes) ? picks.quotes : []) {
      if (typeof q?.msgId !== 'string' || !whole(q.ord)) continue
      quoteSchedule.add(q.msgId, q.ord, q.part ?? null)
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
