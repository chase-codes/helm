// Reads a Voice of God Recordings sermon transcript PDF (the "Download PDF" file on
// branham.org) into numbered paragraphs. The layout this relies on was checked against the
// live files on 2026-12-16:
//   - body text is set at one size; the title, running heads, the closing colophon and the
//     copyright page are set at other sizes;
//   - a paragraph number is a small digit run in the left margin just before the paragraph's
//     first line, counting up by one. Paragraph 1 has no number (it opens with a drop cap);
//   - an indented line without a number is a sub-paragraph of the numbered one above it;
//   - the text ends with a closing ornament (a private-use glyph), then a colophon line that
//     starts with the tape number, then the copyright notice. Not every file has all three,
//     and a tape printed in two parts has a closing ornament in the middle.

export interface PdfTextItem {
  str: string
  x: number
  y: number
  height: number
}
export type PdfPage = PdfTextItem[]

export interface Transcript {
  title: string
  paragraphs: { label: string; text: string }[]
}

interface Line {
  text: string
  /** Paragraph number printed in the margin beside this line, if any. */
  marker: number | null
  body: boolean
  height: number
}

const SAME_LINE_Y = 1
const BODY_HEIGHT_TOLERANCE = 0.25
const MARGIN_SLACK = 2
const COLOPHON_RE = /^\d{2}-\d{4}[A-Z]?\s/
const COPYRIGHT_RE = /^copyright notice$/i
/** Private-use glyphs: the transcripts use one as the ornament that closes the text. */
const ORNAMENT_RE = /[\uE000-\uF8FF]/g
/** A row of stars marks a break in the recording; it is not part of any paragraph. */
const STAR_ROW_RE = /^[\u2729\u2605\u2606*\s]+$/

function bodyHeightOf(pages: PdfPage[]): number {
  const weight = new Map<number, number>()
  for (const page of pages) {
    for (const it of page) {
      const chars = it.str.trim().length
      if (chars === 0 || it.height <= 0) continue
      const h = Math.round(it.height * 10) / 10
      weight.set(h, (weight.get(h) ?? 0) + chars)
    }
  }
  let best = 0
  let bestWeight = -1
  for (const [h, w] of weight) {
    if (w > bestWeight) {
      best = h
      bestWeight = w
    }
  }
  return best
}

/** The left edge of the body text on a page: paragraph numbers sit there, nothing else small does. */
function leftEdgeOf(page: PdfPage, bodyHeight: number): number {
  let left = Infinity
  for (const it of page) {
    if (it.str.trim() && Math.abs(it.height - bodyHeight) <= BODY_HEIGHT_TOLERANCE)
      left = Math.min(left, it.x)
  }
  return left
}

function linesOf(page: PdfPage, bodyHeight: number): Line[] {
  const lines: Line[] = []
  const left = leftEdgeOf(page, bodyHeight)
  let current: {
    y: number
    parts: string[]
    body: boolean
    height: number
    marker: number | null
  } | null = null
  let pendingMarker: number | null = null
  const flush = (): void => {
    if (!current) return
    const text = current.parts.join('').replace(/\s+/g, ' ').trim()
    if (text)
      lines.push({ text, marker: current.marker, body: current.body, height: current.height })
    current = null
  }
  for (const it of page) {
    if (it.str === '') continue
    const str = it.str.trim()
    if (str === '') {
      // Spaces carry no reliable position (zero height); they only ever extend a line.
      if (current) current.parts.push(' ')
      continue
    }
    const small = it.height > 0 && it.height < bodyHeight * 0.8
    if (small && /^\d+$/.test(str) && it.x <= left + MARGIN_SLACK) {
      // A margin paragraph number: it belongs to the line that follows it.
      flush()
      pendingMarker = Number(str)
      continue
    }
    if (!current || Math.abs(it.y - current.y) > SAME_LINE_Y) {
      flush()
      current = { y: it.y, parts: [], body: false, height: it.height, marker: pendingMarker }
      pendingMarker = null
    }
    current.parts.push(it.str)
    if (Math.abs(it.height - bodyHeight) <= BODY_HEIGHT_TOLERANCE) {
      current.body = true
      current.height = it.height
    }
  }
  flush()
  return lines
}

/** Joins a paragraph's lines. A line that ends in a dash runs straight into the next one. */
function joinLines(lines: string[]): string {
  let out = ''
  for (const line of lines) {
    if (!out) out = line
    else if (/[—–-]$/.test(out)) out += line
    else out += ` ${line}`
  }
  return out.replace(/\s+/g, ' ').trim()
}

export function transcriptFromPages(pages: PdfPage[]): Transcript {
  const bodyHeight = bodyHeightOf(pages)
  if (bodyHeight === 0) throw new Error('The transcript has no readable text')

  const titleParts: string[] = []
  // `label` is null only for the opening paragraph, which carries no printed number: it is
  // named from the first number that follows (a series part carries on from the part before,
  // so it is not always 1).
  const paragraphs: { label: number | null; lines: string[] }[] = []
  let done = false
  let reopen = false
  for (let p = 0; p < pages.length && !done; p++) {
    for (const line of linesOf(pages[p], bodyHeight)) {
      const last = paragraphs[paragraphs.length - 1]
      if (!line.body) {
        if (!last && p === 0 && line.height > bodyHeight) titleParts.push(line.text)
        if (last && (COLOPHON_RE.test(line.text) || COPYRIGHT_RE.test(line.text))) {
          done = true
          break
        }
        continue // running head, page number, or other furniture
      }
      if (STAR_ROW_RE.test(line.text)) continue
      let closing = false
      if (/[\uE000-\uF8FF]/.test(line.text)) {
        // The ornament sits beside the drop cap that opens the text and again after its last
        // line. A tape printed in two parts (62-0318) has both twice: after a closing
        // ornament the next text opens a new unnumbered paragraph.
        line.text = line.text.replace(ORNAMENT_RE, '').trim()
        if (last) closing = true
        if (!line.text) {
          reopen ||= closing
          continue
        }
      }
      const startsParagraph =
        !last ||
        reopen ||
        (line.marker !== null && (last.label === null || line.marker === last.label + 1))
      if (!startsParagraph) {
        last.lines.push(line.text)
      } else {
        // An unnumbered opening paragraph is named from the number that follows it. Text
        // before a printed 1 keeps the label 0, so every printed number stays true.
        if (last && last.label === null && line.marker !== null) last.label = line.marker - 1
        paragraphs.push({ label: line.marker, lines: [line.text] })
      }
      reopen = closing
    }
  }
  // A text with no numbers at all, or one that ends on an unnumbered opening paragraph.
  paragraphs.forEach((para, i) => {
    if (para.label === null) para.label = i === 0 ? 1 : (paragraphs[i - 1].label as number) + 1
  })
  if (paragraphs.length === 0) throw new Error('The transcript has no paragraphs')
  return {
    // The title is set in spaced capitals ("T HE R A PTUR E"); the sermon list carries the
    // readable one, so this is only a fallback.
    title: titleParts.join(' ').replace(/\s+/g, ' ').trim(),
    paragraphs: paragraphs.map((para) => ({
      label: String(para.label),
      text: joinLines(para.lines)
    }))
  }
}

/** Pulls positioned text out of a PDF with pdfjs (already bundled for slide import). */
export async function readPdfPages(data: Uint8Array): Promise<PdfPage[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0 }).promise
  try {
    const pages: PdfPage[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      const items: PdfTextItem[] = []
      for (const it of content.items) {
        if (!('str' in it)) continue
        items.push({ str: it.str, x: it.transform[4], y: it.transform[5], height: it.height })
      }
      pages.push(items)
    }
    return pages
  } finally {
    await doc.destroy()
  }
}

export async function transcriptFromPdf(data: Uint8Array): Promise<Transcript> {
  return transcriptFromPages(await readPdfPages(data))
}
