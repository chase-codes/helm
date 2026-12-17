import { expect, test } from 'vitest'
import { transcriptFromPages, type PdfPage, type PdfTextItem } from './messagePdf'

// Item shapes mirror what pdfjs returns for the live transcripts (sizes and positions taken
// from tape 65-1204, checked 2026-12-16): body 10.9, margin numbers 7.1, running head 10 / 7,
// title 21.9 / 15.3, colophon 10, copyright 11.
const BODY = 10.9
const LEFT = 32.6
let y = 0
const item = (str: string, height: number, x = LEFT): PdfTextItem => ({ str, x, y, height })
const line = (str: string, x = LEFT): PdfTextItem[] => {
  y -= 12
  return [item(str, BODY, x)]
}
const numbered = (n: number, str: string): PdfTextItem[] => {
  y -= 14
  const marker = { ...item(String(n), 7.1), y: y + 2.5 }
  return [marker, item(' ', 0), item(str, BODY, LEFT + 18)]
}
const page = (...rows: PdfTextItem[][]): PdfPage => {
  y = 600
  return rows.flat()
}
const title = (): PdfTextItem[] => {
  y -= 40
  return [
    item('T', 21.9, 130),
    item('HE', 15.3, 145),
    item(' ', 0),
    item('R', 21.9, 174),
    item('APTURE', 15.3, 190)
  ]
}
const runningHead = (pageNo: number): PdfTextItem[] => {
  y -= 20
  return [
    item(String(pageNo), 10),
    item(' ', 0),
    item('T', 10, 271),
    item('HE', 7, 277),
    item(' S', 10, 289),
    item('POKEN', 7, 298)
  ]
}
const ORNAMENT = ''

test('reads numbered paragraphs, naming the unnumbered opening paragraph 1', () => {
  const t = transcriptFromPages([
    page(
      title(),
      (() => {
        y -= 40
        return [item(ORNAMENT, 11)]
      })(),
      line('…the chapter here at Yuma, it’s a grand privilege', LEFT + 22),
      line('to come back again.'),
      numbered(2, 'I believe Brother Art Wilson used to be there.'),
      numbered(3, 'Now, I seen many ministers here.')
    )
  ])
  expect(t.title).toBe('THE RAPTURE')
  expect(t.paragraphs).toEqual([
    { label: '1', text: '…the chapter here at Yuma, it’s a grand privilege to come back again.' },
    { label: '2', text: 'I believe Brother Art Wilson used to be there.' },
    { label: '3', text: 'Now, I seen many ministers here.' }
  ])
})

test('keeps an indented line with no number in the paragraph above it', () => {
  const t = transcriptFromPages([
    page(
      line('Opening.'),
      numbered(2, 'He said, “What’s…Put on a two-hour tape?”'),
      line('I said, “No, Terry.”', LEFT + 18)
    )
  ])
  expect(t.paragraphs[1].text).toBe(
    'He said, “What’s…Put on a two-hour tape?” I said, “No, Terry.”'
  )
})

test('carries a paragraph across a page break and drops the running head and page number', () => {
  const t = transcriptFromPages([
    page(line('Opening.'), numbered(2, 'see, “today I cast out—')),
    page(
      runningHead(2),
      line('cast out devils; tomorrow I’m made perfect.”'),
      numbered(3, 'And now it’s a little late.')
    )
  ])
  expect(t.paragraphs.map((p) => p.text)).toEqual([
    'Opening.',
    'see, “today I cast out—cast out devils; tomorrow I’m made perfect.”',
    'And now it’s a little late.'
  ])
})

test('a later part of a series carries on from the numbers of the part before', () => {
  const t = transcriptFromPages([
    page(line('Good morning.'), numbered(506, 'Now, in Hebrews.'), numbered(507, 'Then.'))
  ])
  expect(t.paragraphs.map((p) => p.label)).toEqual(['505', '506', '507'])
})

test('a small number that is not the next paragraph number does not start a paragraph', () => {
  const t = transcriptFromPages([
    page(
      line('Opening.'),
      numbered(2, 'Second.'),
      // "#4" in a running head, away from the margin.
      (() => {
        y -= 20
        return [item('4', 5.6, 157)]
      })(),
      // A margin number out of order.
      numbered(9, 'still the second paragraph.'),
      numbered(3, 'Third.')
    )
  ])
  expect(t.paragraphs).toEqual([
    { label: '1', text: 'Opening.' },
    { label: '2', text: 'Second. still the second paragraph.' },
    { label: '3', text: 'Third.' }
  ])
})

test('stops at the closing ornament, the colophon or the copyright notice, whichever comes first', () => {
  const colophon = (): PdfTextItem[] => {
    y -= 200
    return [item('65-1204 The Rapture', 10, 152)]
  }
  const copyright = (): PdfTextItem[] => {
    y -= 30
    return [item('Copyright notice', 14, 146)]
  }
  const notice = (): PdfTextItem[] => {
    y -= 14
    return [item('All rights reserved. This book may be printed', 11)]
  }
  const body = [line('Opening.'), numbered(2, 'God bless you.')]
  const expected = [
    { label: '1', text: 'Opening.' },
    { label: '2', text: 'God bless you.' }
  ]
  const withOrnament = transcriptFromPages([
    page(...body, [{ ...item(ORNAMENT, BODY, 341), y }], copyright(), notice())
  ])
  const withColophon = transcriptFromPages([
    page(...body),
    page(colophon()),
    page(copyright(), notice())
  ])
  const withCopyrightOnly = transcriptFromPages([page(...body), page(copyright(), notice())])
  expect(withOrnament.paragraphs).toEqual(expected)
  expect(withColophon.paragraphs).toEqual(expected)
  expect(withCopyrightOnly.paragraphs).toEqual(expected)
})

test('leaves a row of stars (a break in the recording) out of the text', () => {
  const t = transcriptFromPages([
    page(line('Before the break.'), line('✩ ✩ ✩ ✩', 120), line('After it.'))
  ])
  expect(t.paragraphs).toEqual([{ label: '1', text: 'Before the break. After it.' }])
})

test('a PDF with no text is an error, not an empty tape', () => {
  expect(() => transcriptFromPages([[]])).toThrow('The transcript has no readable text')
})

test('a tape printed in two parts keeps reading after the first closing ornament', () => {
  const t = transcriptFromPages([
    page(
      line('Part one opens.'),
      numbered(2, 'Part one closes.'),
      [{ ...item(ORNAMENT, BODY, 341), y }],
      line('Part two opens.', LEFT + 22),
      numbered(4, 'Part two goes on.')
    )
  ])
  expect(t.paragraphs).toEqual([
    { label: '1', text: 'Part one opens.' },
    { label: '2', text: 'Part one closes.' },
    { label: '3', text: 'Part two opens.' },
    { label: '4', text: 'Part two goes on.' }
  ])
})
