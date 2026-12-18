import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SermonIndexEntry } from './messagesRepo'
import { transcriptFromPdf, type Transcript } from './messagePdf'

export interface SermonPayload {
  paragraphs: { label: string; text: string }[]
  timing: { ord: number; tStart: number; tEnd: number }[] // [] in slice 4; aeneas fills in 4b
}

export interface MessageSource {
  fetchIndex(): Promise<SermonIndexEntry[]>
  fetchSermon(entry: SermonIndexEntry): Promise<SermonPayload>
  audioUrl(entry: SermonIndexEntry): Promise<string>
}

// ---------------------------------------------------------------------------
// Pure normalizers — validate + shape untrusted payloads. Mirrors the
// normalizeGetBible discipline in bibleSource.ts: throw a clear Error on
// anything malformed rather than silently produce a broken record.
// ---------------------------------------------------------------------------

interface RawIndexEntry {
  id?: unknown
  tapeNo?: unknown
  title?: unknown
  date?: unknown
  durationS?: unknown
  pdfUrl?: unknown
  audioUrl?: unknown
}

export function normalizeIndex(raw: unknown): SermonIndexEntry[] {
  if (!Array.isArray(raw)) {
    throw new Error('normalizeIndex: expected an array of sermon index entries')
  }
  return raw.map((entryRaw, i) => {
    const e = (entryRaw ?? {}) as RawIndexEntry
    if (typeof e.id !== 'string' || e.id.length === 0) {
      throw new Error(`normalizeIndex: entry ${i} is missing a string "id"`)
    }
    if (typeof e.tapeNo !== 'string' || e.tapeNo.length === 0) {
      throw new Error(`normalizeIndex: entry ${i} ("${e.id}") is missing a string "tapeNo"`)
    }
    return {
      id: e.id,
      tapeNo: e.tapeNo,
      title: typeof e.title === 'string' ? e.title : '',
      date: typeof e.date === 'string' ? e.date : '',
      durationS: typeof e.durationS === 'number' ? e.durationS : 0,
      ...(typeof e.pdfUrl === 'string' && e.pdfUrl ? { pdfUrl: e.pdfUrl } : {}),
      ...(typeof e.audioUrl === 'string' && e.audioUrl ? { audioUrl: e.audioUrl } : {})
    }
  })
}

interface RawParagraph {
  label?: unknown
  text?: unknown
}
interface RawTiming {
  ord?: unknown
  tStart?: unknown
  tEnd?: unknown
}
interface RawSermon {
  paragraphs?: unknown
  timing?: unknown
}

export function normalizeSermon(raw: unknown): SermonPayload {
  const data = (raw ?? {}) as RawSermon
  if (!Array.isArray(data.paragraphs)) {
    throw new Error('normalizeSermon: expected an object with a "paragraphs" array')
  }

  const paragraphs = data.paragraphs.map((pRaw, i) => {
    const p = (pRaw ?? {}) as RawParagraph
    if (typeof p.text !== 'string') {
      throw new Error(`normalizeSermon: paragraph ${i} is missing a string "text"`)
    }
    // Coerce label to a string — some transcript sources emit numeric labels.
    const label = typeof p.label === 'string' ? p.label : String(p.label ?? '')
    return { label, text: p.text }
  })

  const timing = Array.isArray(data.timing)
    ? data.timing.map((tRaw, i) => {
        const t = (tRaw ?? {}) as RawTiming
        if (
          typeof t.ord !== 'number' ||
          typeof t.tStart !== 'number' ||
          typeof t.tEnd !== 'number'
        ) {
          throw new Error(`normalizeSermon: timing entry ${i} has a non-numeric ord/tStart/tEnd`)
        }
        return { ord: t.ord, tStart: t.tStart, tEnd: t.tEnd }
      })
    : []

  return { paragraphs, timing }
}

// ---------------------------------------------------------------------------
// Fixture-backed source for development and tests: reads the same structural fixtures the
// normalizer tests exercise, and never touches the network.
// ---------------------------------------------------------------------------

export function createFixtureMessageSource(): MessageSource {
  const indexPath = join(__dirname, '__fixtures__/message-index.sample.json')
  const sermonPath = join(__dirname, '__fixtures__/message-sermon.sample.json')

  return {
    async fetchIndex(): Promise<SermonIndexEntry[]> {
      const raw = JSON.parse(readFileSync(indexPath, 'utf-8')) as unknown
      return normalizeIndex(raw)
    },
    // Interim dev/fake source: any id resolves to the same fixture sermon (param unused).
    async fetchSermon(): Promise<SermonPayload> {
      const raw = JSON.parse(readFileSync(sermonPath, 'utf-8')) as unknown
      return normalizeSermon(raw)
    },
    async audioUrl(entry: SermonIndexEntry): Promise<string> {
      return `file://interim-fixture/${entry.tapeNo}.m4a`
    }
  }
}

// ---------------------------------------------------------------------------
// Real source: the public sermon list and "Download PDF" / "Download Audio" files on
// branham.org (Voice of God Recordings). Checked against the live site on 2026-12-16:
//   - https://branham.org/en/MessageAudio lists the sermons a year at a time. Picking a year
//     posts to messageaudio.aspx/wmSearchByYear and gets that year's rows back as HTML.
//   - each row carries the tape number, title, place, length in minutes, and direct links to
//     the transcript PDF and the .m4a audio (both on CloudFront).
// The pure parsers below are unit-tested on captured markup; the fetching around them is thin.
// ---------------------------------------------------------------------------

const BRANHAM_ORIGIN = 'https://branham.org'
const YEAR_LIST_URL = `${BRANHAM_ORIGIN}/branham/messageaudio.aspx/wmSearchByYear`
/** The sermon tapes run from 1947 to 1965. */
export const SERMON_YEARS = Array.from({ length: 19 }, (_, i) => 47 + i)
const USER_AGENT = 'Helm (church presentation app)'

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'
] // prettier-ignore

/** "65-1204" reads as December 4, 1965. A tape with no known day or month keeps what it has. */
export function dateFromTapeNo(tapeNo: string): string {
  const m = /^(\d{2})-(\d{2})(\d{2})/.exec(tapeNo)
  if (!m) return ''
  const year = `19${m[1]}`
  const month = MONTHS[Number(m[2]) - 1]
  const day = Number(m[3])
  if (!month) return year
  return day > 0 ? `${month} ${day}, ${year}` : `${month} ${year}`
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

const cell = (s: string): string => decodeEntities(s.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()

/** Parses one year's rows from the sermon list into index entries. */
export function parseYearListing(html: string): SermonIndexEntry[] {
  const entries: SermonIndexEntry[] = []
  for (const block of html.split(/class="messagebox"/).slice(1)) {
    const tapeNo = cell(/class="prodtext">([\s\S]*?)<\/div>/.exec(block)?.[1] ?? '').toUpperCase()
    if (!/^\d{2}-\d{4}[A-Z]?$/.test(tapeNo)) continue
    const title = cell(/class="prodtexttitle">([\s\S]*?)<\/span>/.exec(block)?.[1] ?? '')
    const minutes = /class="prodtext2">\s*(\d+)\s*min\s*</.exec(block)?.[1]
    const pdfUrl = /href="(https:\/\/[^"]+\.pdf)"/i.exec(block)?.[1]
    const audioUrl = /href="(https:\/\/[^"]+\.m4a)"/i.exec(block)?.[1]
    entries.push({
      id: tapeNo,
      tapeNo,
      title,
      date: dateFromTapeNo(tapeNo),
      durationS: minutes ? Number(minutes) * 60 : 0,
      ...(pdfUrl ? { pdfUrl } : {}),
      ...(audioUrl ? { audioUrl } : {})
    })
  }
  return entries
}

async function fetchYear(year: number): Promise<SermonIndexEntry[]> {
  const res = await fetch(YEAR_LIST_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({ formVars: [{ name: 'year', value: `${year}-` }] }),
    signal: AbortSignal.timeout(60_000)
  })
  if (!res.ok) throw new Error(`Could not read the 19${year} sermon list (${res.status})`)
  const body = (await res.json()) as { d?: unknown }
  const html = Array.isArray(body.d) ? body.d[0] : undefined
  if (typeof html !== 'string') throw new Error(`The 19${year} sermon list came back in an unexpected shape`)
  return parseYearListing(html)
}

/** A transcript that downloaded but could not be read. Trying again gets the same bytes, so
 *  the installer does not retry it, and it says nothing about the connection. */
export class TapeUnreadableError extends Error {}

export interface MessageSourceOptions {
  /** Reads one PDF into a transcript. The app passes a worker-thread reader (messagePdfPool)
   *  so an install never stalls the main process; tests read in-process. */
  readTranscript?: (data: Uint8Array) => Promise<Transcript>
}

export function createMessageSource(options: MessageSourceOptions = {}): MessageSource {
  const readTranscript = options.readTranscript ?? transcriptFromPdf
  return {
    async fetchIndex(): Promise<SermonIndexEntry[]> {
      const seen = new Set<string>()
      const all: SermonIndexEntry[] = []
      for (const year of SERMON_YEARS) {
        for (const entry of await fetchYear(year)) {
          // A listed tape with no transcript (one audio-only entry, as of 2026-12-16) has
          // nothing to read into the library.
          if (!entry.pdfUrl || seen.has(entry.id)) continue
          seen.add(entry.id)
          all.push(entry)
        }
      }
      if (all.length === 0) throw new Error('The sermon list on branham.org came back empty')
      return all
    },
    async fetchSermon(entry: SermonIndexEntry): Promise<SermonPayload> {
      if (!entry.pdfUrl) throw new Error(`Tape ${entry.tapeNo} has no transcript to download`)
      const res = await fetch(entry.pdfUrl, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(120_000)
      })
      if (!res.ok) throw new Error(`Could not download the transcript for tape ${entry.tapeNo} (${res.status})`)
      const bytes = new Uint8Array(await res.arrayBuffer())
      let transcript: Transcript
      try {
        transcript = await readTranscript(bytes)
      } catch (err) {
        throw new TapeUnreadableError(`The transcript for tape ${entry.tapeNo} could not be read (${err instanceof Error ? err.message : String(err)})`)
      }
      return { paragraphs: transcript.paragraphs, timing: [] }
    },
    async audioUrl(entry: SermonIndexEntry): Promise<string> {
      if (entry.audioUrl) return entry.audioUrl
      const year = Number(entry.tapeNo.slice(0, 2))
      const found = (await fetchYear(year)).find((e) => e.id === entry.id)?.audioUrl
      if (!found) throw new Error(`Tape ${entry.tapeNo} has no audio to download`)
      return found
    }
  }
}
