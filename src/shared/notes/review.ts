// What the notes review shows and what it files: the wire shapes between main (which
// reads the notes against the Bible and the tapes) and the review dialog.
import type { QuotePart } from '../message/sentences'

export interface NotesReading {
  book: string
  ch: number
  from: number
  to: number
}
export interface NotesQuote {
  msgId: string
  ord: number
  part: QuotePart | null
  label: string
}

/** One way to file a row. A row has more than one only when the notes disagree with
 * themselves (the header names other verses than the ones printed under it). */
export interface NotesChoice {
  /** The button's words when there is a choice to make: "Both", "As headed", "As printed". */
  label: string
  /** What this choice files, as the row's title: "John 1:1–4", "¶76–77". */
  title: string
  /** The first words it would put on screen. */
  preview: string
  readings: NotesReading[]
  quotes: NotesQuote[]
}

export interface NotesRow {
  id: string
  /** `verse` files to Scripture, `quote` to Message, `note` files nothing and says why. */
  kind: 'verse' | 'quote' | 'note'
  /** Where it is in the notes: 1-based line, and character offsets of the find. */
  line: number
  start: number
  end: number
  /** The find as the notes write it. */
  source: string
  /** Under the title: the tape's name on a quote. */
  meta: string
  /** `check`: the notes disagree with themselves or with the library, look before adding.
   * `info`: something worth knowing that needs no decision. */
  flag: { tone: 'check' | 'info'; text: string } | null
  choices: NotesChoice[]
  chosen: number
  /** Whether the row starts ticked. A row already in the schedule starts unticked. */
  checked: boolean
}

export interface NotesReview {
  rows: NotesRow[]
  /** No Bible installed: references are listed as written and nothing printed is checked. */
  hasBible: boolean
  hasTapes: boolean
}

export interface NotesPicks {
  readings: NotesReading[]
  quotes: { msgId: string; ord: number; part: QuotePart | null }[]
}

export interface NotesFiled {
  /** Ids of the schedule rows this filing made, for Undo. */
  readingIds: string[]
  quoteIds: string[]
}

export type NotesFileResult = { ok: true; text: string } | { ok: false; error: string }

const run = (from: number, to: number): string => (to > from ? `${from}–${to}` : `${from}`)

/** "John 1:1–3, 5" for readings of one chapter; chapters are joined with "; ". */
export function formatReadings(readings: NotesReading[]): string {
  const parts: string[] = []
  let last: NotesReading | null = null
  for (const r of readings) {
    if (last && last.book === r.book && last.ch === r.ch)
      parts[parts.length - 1] += `, ${run(r.from, r.to)}`
    else if (last && last.book === r.book) parts.push(`${r.ch}:${run(r.from, r.to)}`)
    else parts.push(`${r.book} ${r.ch}:${run(r.from, r.to)}`)
    last = r
  }
  return parts.join('; ')
}

/** "verses 1–3, 5" / "verse 4": a set of one chapter's verses, said in a sentence. */
export function sayVerses(verses: number[]): string {
  const runs = runsOf(verses).map(([a, b]) => run(a, b))
  return `${verses.length === 1 ? 'verse' : 'verses'} ${runs.join(', ')}`
}

/** Sorted, de-duplicated numbers as inclusive runs. */
export function runsOf(nums: Iterable<number>): [number, number][] {
  const sorted = [...new Set(nums)].sort((a, b) => a - b)
  const out: [number, number][] = []
  for (const n of sorted) {
    const last = out[out.length - 1]
    if (last && n === last[1] + 1) last[1] = n
    else out.push([n, n])
  }
  return out
}

/** The button that files the ticked rows: "Add 9 verses and 3 quotes". Counts are rows of
 * each schedule, which is what the operator will see arrive. */
export function addLabel(readings: number, quotes: number): string {
  const v = readings ? `${readings} ${readings === 1 ? 'verse' : 'verses'}` : ''
  const q = quotes ? `${quotes} ${quotes === 1 ? 'quote' : 'quotes'}` : ''
  if (!v && !q) return 'Add'
  return `Add ${[v, q].filter(Boolean).join(' and ')}`
}
