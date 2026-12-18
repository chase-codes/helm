import { describe, expect, test } from 'vitest'
import { scanNotes, TO_END, type ScanTape, type ScanVerse } from './scan'

const verses = (text: string): ScanVerse[] =>
  scanNotes(text).filter((x): x is ScanVerse => x.kind === 'verse')
const tapes = (text: string): ScanTape[] =>
  scanNotes(text).filter((x): x is ScanTape => x.kind === 'tape')
const one = (text: string): [string, ...unknown[]] => {
  const v = verses(text)
  expect(v).toHaveLength(1)
  return [v[0].book, ...v[0].segs.map((s) => [s.ch, s.from, s.to])]
}

describe('references, the ways notes write them', () => {
  test.each([
    ['John 1:1-3', ['John', [1, 1, 3]]],
    ['John 1:1–3', ['John', [1, 1, 3]]],
    ['JOHN 3:16', ['John', [3, 16, 16]]],
    ['St. John 14:12', ['John', [14, 12, 12]]],
    ['Saint John 14:12', ['John', [14, 12, 12]]],
    ['Jn. 3:16', ['John', [3, 16, 16]]],
    ['john 3:16', ['John', [3, 16, 16]]],
    ['John 3.16', ['John', [3, 16, 16]]],
    ['John 1 verses 1 through 3', ['John', [1, 1, 3]]],
    ['John chapter 1, verses 1 to 3', ['John', [1, 1, 3]]],
    ['John 1 v. 14', ['John', [1, 14, 14]]],
    ['John 1:1-3, 14', ['John', [1, 1, 3], [1, 14, 14]]],
    ['John 1:1-3 and 14', ['John', [1, 1, 3], [1, 14, 14]]],
    ['John 3:16; 4:1-2', ['John', [3, 16, 16], [4, 1, 2]]],
    ['John 1:50-2:2', ['John', [1, 50, TO_END], [2, 1, 2]]],
    ['John 3:16a', ['John', [3, 16, 16]]],
    ['1 Cor. 13:4-8', ['1 Corinthians', [13, 4, 8]]],
    ['1Cor 13:4', ['1 Corinthians', [13, 4, 4]]],
    ['I Corinthians 13:4', ['1 Corinthians', [13, 4, 4]]],
    ['II Timothy 3:16', ['2 Timothy', [3, 16, 16]]],
    ['First John 1:9', ['1 John', [1, 9, 9]]],
    ['Song of Solomon 2:1', ['Song of Solomon', [2, 1, 1]]],
    ['Psalms 23', ['Psalm', [23, null, null]]],
    ['Rev. 3:20', ['Revelation', [3, 20, 20]]],
    ['Heb 13:8', ['Hebrews', [13, 8, 8]]],
    ['Rom 8', ['Romans', [8, null, null]]],
    ['Jude 3-4', ['Jude', [1, 3, 4]]],
    ['Jude 1:3', ['Jude', [1, 3, 3]]]
  ])('%s', (text, want) => {
    expect(one(`Read ${text} today.`)).toEqual(want)
  })

  test('two references on one line stay two', () => {
    const v = verses('John 3:16, 2 Cor 5:17 and Romans 8:28, 1 John 4:8')
    expect(v.map((x) => x.raw)).toEqual(['John 3:16', '2 Cor 5:17', 'Romans 8:28', '1 John 4:8'])
  })

  test('ordinary words and numbers are not references', () => {
    const text =
      'There is 1 way. I am 5 minutes late so 3 of us left. He was re 3 times. In 1963 we met. ' +
      'Point 2 is 4 lines. The job 2 men did. See page 12, verse 3. John 3rd came. At 10:30 we pray. Call 555-0312.'
    expect(scanNotes(text)).toEqual([])
  })

  test('a bare chapter and verse later on the line is the same book', () => {
    const v = verses(
      'Luke 17:30 (read 17:26-30) at 10:30 am\nThen 3:16 on its own line is nothing.'
    )
    expect(v.map((x) => [x.book, x.raw, x.segs])).toEqual([
      ['Luke', 'Luke 17:30', [{ ch: 17, from: 30, to: 30 }]],
      ['Luke', '17:26-30', [{ ch: 17, from: 26, to: 30 }]]
    ])
  })

  test('a year after a reference is not a verse', () => {
    expect(one('Romans 8:28, 1963 was the year')).toEqual(['Romans', [8, 28, 28]])
  })

  test('what is printed under a find is its block, up to the next find', () => {
    const [a, b] = verses('John 1:1-3\nIn the beginning was the Word.\n\nRomans 8:28 And we know.')
    expect(a.block).toBe('\nIn the beginning was the Word.\n\n')
    expect(b.block).toBe(' And we know.')
    expect([a.line, b.line]).toEqual([1, 4])
  })
})

describe('tape numbers', () => {
  test('found anywhere, with the paragraph named beside them', () => {
    const t = tapes('From 65-1204 The Rapture, par. 76-77\nand ¶12 of 63-0318E')
    expect(t.map((x) => [x.tapeNo, x.cited])).toEqual([
      ['65-1204', ['76', '77']],
      ['63-0318E', ['12']]
    ])
  })

  test('a pasted quote opens with its paragraph number', () => {
    const [t] = tapes(
      '65-1204 - The Rapture\nRev. William Marrion Branham\n\n76 Now, the Rapture.\n77 A shout.'
    )
    expect(t.leading).toEqual(['76', '77'])
  })

  test('dates and phone numbers that only look like tape numbers are left alone', () => {
    expect(tapes('Ring 12-0318 or 63-1340, or 2063-0318.')).toEqual([])
  })
})

test('a line in quotation marks is tied to the find it sits under', () => {
  const items = scanNotes(
    'John 3:16 “For God so loved the world, that he gave his only begotten Son”\n"short one"'
  )
  expect(items.map((x) => x.kind)).toEqual(['verse', 'said'])
  expect(items[1]).toMatchObject({
    owner: 0,
    text: 'For God so loved the world, that he gave his only begotten Son'
  })
})
