// Turns a notes file into plain text, one line per line of the document, for the notes
// scanner. Word (.docx), PDF, text and Markdown. Nothing is kept: the bytes come in, the
// words go back, and the review dialog shows them so the operator sees what was read.
import { strFromU8, unzipSync } from 'fflate'
import type { NotesFileResult } from '../shared/notes/review'

/** Bigger than any outline with pictures in it; smaller than a mistake. */
export const NOTES_FILE_MAX_BYTES = 40 * 1024 * 1024

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decodeXml = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m
  })

/** The text of a Word document's main part: a line per paragraph, table cells included,
 * tabs and line breaks kept. Deleted text under tracked changes is left out; so is the
 * fallback copy Word stores of every text box. */
export function docxXmlToText(xml: string): string {
  const body = xml.replace(/<mc:Fallback[\s>][\s\S]*?<\/mc:Fallback>/g, '')
  let out = ''
  let inText = false
  const re = /<(\/?)w:([A-Za-z]+)\b[^>]*?(\/?)>|([^<]+)/g
  let inTabs = false
  for (let m = re.exec(body); m; m = re.exec(body)) {
    if (m[4] !== undefined) {
      if (inText) out += decodeXml(m[4])
      continue
    }
    const closing = m[1] === '/'
    const selfClosed = m[3] === '/'
    switch (m[2]) {
      case 't':
        inText = !closing && !selfClosed
        break
      case 'p':
        if (closing) out += '\n'
        break
      case 'tabs':
        // <w:tabs> holds tab stop settings, each one a <w:tab>: not tabs in the text.
        inTabs = !closing && !selfClosed
        break
      case 'tab':
        if (!inTabs) out += '\t'
        break
      case 'br':
      case 'cr':
        out += '\n'
        break
      case 'noBreakHyphen':
        out += '-'
        break
    }
  }
  return out
}

const DOCX_PARTS = ['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml']

function docxToText(data: Uint8Array): string {
  const files = unzipSync(data, { filter: (f) => DOCX_PARTS.includes(f.name) })
  const doc = files['word/document.xml']
  if (!doc) throw new Error('not a Word document')
  // Footnotes and endnotes hold references too ("See also 1 Peter 1:18-19"). They are
  // read after the notes themselves, as they sit at the foot of the page.
  return DOCX_PARTS.map((name) =>
    files[name] ? docxXmlToText(strFromU8(files[name])).replace(/\n+$/, '') : ''
  )
    .filter((t) => t.trim() !== '')
    .join('\n\n')
}

function decodeText(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe)
    return new TextDecoder('utf-16le').decode(data.subarray(2))
  if (data[0] === 0xfe && data[1] === 0xff)
    return new TextDecoder('utf-16be').decode(data.subarray(2))
  const text = new TextDecoder('utf-8').decode(data)
  // An old Windows text file: its curly quotes and dashes are single bytes that are not
  // valid UTF-8. Reading it as Windows-1252 keeps them.
  return text.includes('\ufffd') ? new TextDecoder('windows-1252').decode(data) : text
}

/** Markdown with its marks taken off, so "**John 3:16**" and "> 76 Now..." read as text.
 * Line for line: the review points back at lines of what was read. */
export function markdownToText(md: string): string {
  return md
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?)+/, '')
        .replace(/^(\s*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?)/, '$1')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/(\*\*|__|~~|`)/g, '')
        .replace(/(?<![A-Za-z0-9])[*_](?=\S)|(?<=\S)[*_](?![A-Za-z0-9])/g, '')
        .replace(/^\s*(?:[-*_]\s*){3,}$/, '')
    )
    .join('\n')
}

export interface PdfRun {
  str: string
  x: number
  y: number
  width: number
  height: number
}

/** Lines of text from one page's runs, in the order the page gives them. A run that
 * starts well right of where the last one ended gets a space; a jump down of more than a
 * line and a half is a blank line. */
export function pdfRunsToText(runs: PdfRun[]): string {
  const lines: string[] = []
  let cur = ''
  let y: number | null = null
  let endX = 0
  let size = 0
  for (const r of runs) {
    if (r.str === '') continue
    const h = r.height > 0 ? r.height : size || 10
    if (y === null || Math.abs(r.y - y) > h * 0.5) {
      if (y !== null) {
        lines.push(cur.trimEnd())
        if (Math.abs(r.y - y) > Math.max(h, size) * 1.9) lines.push('')
      }
      cur = r.str
    } else {
      const gap = r.x - endX
      cur += (gap > h * 0.18 && !/\s$/.test(cur) && !/^\s/.test(r.str) ? ' ' : '') + r.str
    }
    if (r.str.trim() !== '') {
      y = r.y
      size = h
    } else if (y === null) {
      y = r.y
    }
    endX = r.x + r.width
  }
  if (cur.trim() !== '') lines.push(cur.trimEnd())
  return lines.join('\n')
}

/** A line that tops or foots most of the pages (a running header with the sermon's
 * title, a page number) is the page's furniture, not the notes: with a reference in it,
 * it would be listed once a page, and it cuts a quote that runs over the page in two.
 * The first one stays, so nothing in the file goes unread. */
export function dropRunningLines(pages: string[]): string[] {
  if (pages.length < 2) return pages
  const split = pages.map((p) => p.split('\n'))
  const same = (line: string): string => line.trim().replace(/\d+/g, '#')
  const edge = (lines: string[], top: boolean): number => {
    if (top) return lines.findIndex((l) => l.trim() !== '')
    for (let i = lines.length - 1; i >= 0; i--) if (lines[i].trim() !== '') return i
    return -1
  }
  for (const top of [true, false]) {
    const count = new Map<string, number>()
    for (const lines of split) {
      const i = edge(lines, top)
      if (i >= 0) count.set(same(lines[i]), (count.get(same(lines[i])) ?? 0) + 1)
    }
    const need = Math.max(2, Math.ceil(pages.length * 0.6))
    const seen = new Set<string>()
    for (const lines of split) {
      const i = edge(lines, top)
      if (i < 0) continue
      const key = same(lines[i])
      if ((count.get(key) ?? 0) < need) continue
      // A page number alone goes every time; a line with words is kept once.
      if (seen.has(key) || key === '#') lines.splice(i, 1)
      seen.add(key)
    }
  }
  return split.map((lines) => lines.join('\n'))
}

async function pdfToText(data: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0 }).promise
  try {
    const pages: string[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent()
      const runs: PdfRun[] = []
      for (const it of content.items) {
        if (!('str' in it)) continue
        runs.push({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          width: it.width,
          height: it.height
        })
      }
      pages.push(pdfRunsToText(runs))
    }
    return dropRunningLines(pages).join('\n\n')
  } finally {
    await doc.destroy()
  }
}

const tidy = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()

/** Reads a notes file by what it is (its first bytes), then by its name. */
export async function readNotesFile(
  name: string,
  bytes: ArrayBuffer | Uint8Array
): Promise<NotesFileResult> {
  // Crosses IPC: anything that is not bytes is not a file.
  if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes))
    return { ok: false, error: "Couldn't read that file. Paste the notes instead." }
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayBuffer)
  const ext = /\.([a-z0-9]+)$/i.exec(name || '')?.[1]?.toLowerCase() ?? ''
  if (data.length === 0) return { ok: false, error: 'That file is empty.' }
  if (data.length > NOTES_FILE_MAX_BYTES)
    return { ok: false, error: 'That file is too big to be notes.' }
  const head = (sig: number[]): boolean => sig.every((b, i) => data[i] === b)
  try {
    let text: string
    if (head([0x25, 0x50, 0x44, 0x46])) {
      text = await pdfToText(data)
      if (text.trim() === '')
        return {
          ok: false,
          error: 'That PDF is a picture of the notes, with no text in it. Paste the notes instead.'
        }
    } else if (head([0x50, 0x4b])) {
      if (ext === 'pages' || ext === 'odt')
        return {
          ok: false,
          error: 'Save it as a Word document (.docx) or a PDF first, then import that.'
        }
      text = docxToText(data)
    } else if (head([0xd0, 0xcf, 0x11, 0xe0]) || ext === 'doc') {
      return {
        ok: false,
        error:
          'That is an old Word file (.doc). Save it as .docx (File → Save As), then import that.'
      }
    } else if (head([0x7b, 0x5c, 0x72, 0x74, 0x66]) || ext === 'rtf') {
      return {
        ok: false,
        error: 'Save it as a Word document (.docx) or a PDF first, then import that.'
      }
    } else {
      text = decodeText(data)
      // A file that is not text at all (a picture, a program) is full of control bytes.
      // eslint-disable-next-line no-control-regex
      if ((text.match(/[\u0000-\u0008\u000e-\u001f]/g)?.length ?? 0) > text.length / 50)
        return {
          ok: false,
          error: 'Helm reads notes from Word (.docx), PDF, text and Markdown files.'
        }
      if (ext === 'md' || ext === 'markdown') text = markdownToText(text.replace(/\r\n?/g, '\n'))
    }
    text = tidy(text)
    if (text === '') return { ok: false, error: 'There are no words in that file.' }
    return { ok: true, text }
  } catch (err) {
    console.error('notes file', err)
    return { ok: false, error: "Couldn't read that file. Paste the notes instead." }
  }
}
