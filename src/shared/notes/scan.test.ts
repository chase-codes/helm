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

describe('found in review', () => {
  test.each([
    ['Phillipians 4:13', 'Philippians', true],
    ['Isiah 53:5', 'Isaiah', true],
    ['Galations 2:20', 'Galatians', true],
    ['Proverb 3:5', 'Proverbs', true],
    ['Hebrew 11:1', 'Hebrews', true],
    ['Lu 17:30', 'Luke', true],
    ['1Thes 4:16', '1 Thessalonians', true],
    ['1Pt 2:9', '1 Peter', false],
    ['Rv 3:20', 'Revelation', true]
  ])('a book written another way: %s', (text, book, guessed) => {
    const [v] = verses(`See ${text}.`)
    expect([v.book, v.guessed]).toEqual([book, guessed])
  })

  test.each([
    ['Ezekiel 38-39', [38, 39]],
    ['Matthew 24–25', [24, 25]],
    ['Rev 6 & 7', [6, 7]],
    ['Psalms 22, 23 and 24', [22, 23, 24]],
    ['Judges 1 through 3', [1, 2, 3]]
  ])('whole chapters: %s', (text, chs) => {
    expect(verses(`${text}.`)[0].segs).toEqual(chs.map((ch) => ({ ch, from: null, to: null })))
  })

  test('the book written again after the dash, and odd hyphens, are still one range', () => {
    expect(one('Mark 1:1-Mark 1:8')).toEqual(['Mark', [1, 1, 8]])
    expect(one('John 3:16\u201118')).toEqual(['John', [3, 16, 18]])
    expect(one('John 3:16\u221218')).toEqual(['John', [3, 16, 18]])
  })

  test('a count after a number is not a verse or a chapter', () => {
    expect(
      verses('He told Mark 3 times. John 2 fish. Luke 10 minutes. Acts 2 of the play.')
    ).toEqual([])
    expect(one('Rom 8:1 - 3 points')).toEqual(['Romans', [8, 1, 1]])
    expect(one('Acts 2:4, 38 members')).toEqual(['Acts', [2, 4, 4]])
    expect(one('Acts 2:4, 38 and 39 says')).toEqual(['Acts', [2, 4, 4], [2, 38, 38], [2, 39, 39]])
  })

  test('a bare chapter mid-sentence is marked as named in passing; a header is not', () => {
    expect(verses('Revelation 10 said his Message').map((v) => v.passing)).toEqual([true])
    expect(verses('Psalm 23\nThe Lord is my shepherd').map((v) => v.passing)).toEqual([false])
    expect(verses('Psalm 23 KJV').map((v) => v.passing)).toEqual([false])
  })

  test('a bare chapter and verse is only the same book straight after it', () => {
    const got = (t: string): string[] =>
      verses(t).map((v) => `${v.book} ${v.segs[0].ch}:${v.segs[0].from}`)
    expect(got('Eph 2:8, Phillipians 4:13')).toEqual(['Ephesians 2:8', 'Philippians 4:13'])
    expect(got('John 1:1 - service starts 6:30')).toEqual(['John 1:1'])
    expect(got('John 3:16 KJV, pg 12:30')).toEqual(['John 3:16'])
    expect(got('Luke 17:30, see also 17:26')).toEqual(['Luke 17:30', 'Luke 17:26'])
  })

  test('the words between two short quoted words are not a quote', () => {
    const text =
      'He said "Amen" and then all of the people went home rejoicing in the Lord their God and "Hallelujah" was heard.'
    expect(scanNotes(text)).toEqual([])
  })

  test('a quote inside a quote is part of it', () => {
    const [q] = scanNotes(
      '“In Isaiah, it says, “Arise, and shine.” Gross darkness is upon this people.”'
    )
    expect(q).toMatchObject({
      kind: 'said',
      text: 'In Isaiah, it says, “Arise, and shine.” Gross darkness is upon this people.'
    })
  })

  test.each([
    ['65-1204 The Rapture, 76', ['76']],
    ['65-1204 E-76', ['76']],
    ['65-1204 #76', ['76']],
    ['65-1204 p.76', ['76']],
    ['65-1204 The Rapture (76-77)', ['76', '77']]
  ])('paragraphs named in other house styles: %s', (text, cited) => {
    expect(tapes(text)[0].cited).toEqual(cited)
  })

  test('a morning or evening letter written apart belongs to the tape number', () => {
    expect(tapes('63-0318 M, then 65-1204 A man').map((t) => t.tapeNo)).toEqual([
      '63-0318M',
      '65-1204'
    ])
  })

  test('what comes before a find is kept, for a reference written after its words', () => {
    const [v] = verses('In the beginning was the Word. (John 1:1)')
    expect(v.pre).toBe('In the beginning was the Word. (')
  })

  test('a long run of spaces or blank lines does not stall the scan', () => {
    const t0 = Date.now()
    scanNotes(`Word${' '.repeat(200_000)}John 3:16${'\n'.repeat(200_000)}end`)
    expect(Date.now() - t0).toBeLessThan(1500)
  })
})

describe('found in the second review', () => {
  test.each([
    ['ACTS 2:38 - 3 POINTS', ['Acts', [2, 38, 38]]],
    ['Acts 2:38 - 3 Points', ['Acts', [2, 38, 38]]],
    ['ACTS 2:4, 38 MEMBERS CAME', ['Acts', [2, 4, 4]]],
    ['Luke 15\nparables of the lost', ['Luke', [15, null, null]]],
    ['John 3\nnicodemus comes by night', ['John', [3, null, null]]],
    ['Psalm 23\nPsalms are songs', ['Psalm', [23, null, null]]],
    ['Ps 23', ['Psalm', [23, null, null]]],
    ['Ps. 91 is next', ['Psalm', [91, null, null]]],
    ['(Jn 3)', ['John', [3, null, null]]],
    ['Acts 2:38-3', ['Acts', [2, 38, 38]]]
  ])('%s', (text, want) => {
    expect(one(text)).toEqual(want)
  })

  test.each([
    'LUKE 10 MINUTES',
    'MARK 3 POINTS',
    'Dan 7:00 PM',
    'Titus 2:00 nap',
    'Mark 6:30 pm',
    'James 5:15pm',
    'So 3, then 4',
    'Is 5 enough',
    'He 3 times said it'
  ])('not a reference: %s', (text) => {
    expect(verses(text)).toEqual([])
  })

  test.each([
    ['65-1204 ¶84 & 85', ['84', '85']],
    ['65-1204 pars. 86, 87, 88', ['86', '87', '88']],
    ['65-1204 paragraphs 80 and 81', ['80', '81']],
    ['64-0112 #46-47', ['46', '47']],
    ['65-0725M - 200, 201', ['200', '201']],
    ['65-1204 - The Rapture - 79', ['79']],
    ['65-1204 ¶76 and 2 Timothy 3:16', ['76']]
  ])('paragraph lists: %s', (text, cited) => {
    expect([...tapes(text)[0].cited].sort()).toEqual(cited)
  })

  test('two tapes on a line each keep their own paragraph', () => {
    expect(tapes('65-1204 ¶76; 63-0318 ¶100').map((t) => t.cited)).toEqual([['76'], ['100']])
    expect(tapes('65-0725M ¶40\n¶45 of 65-0725M').map((t) => t.cited)).toEqual([['40'], ['45']])
  })

  test('a list number after the pasted quote is not its paragraph number', () => {
    const quote =
      'Now, the Rapture is made up of three things. First is a shout, then a voice, and then a trump.'
    expect(tapes(`1. He said in 65-1204:\n"${quote}"\n2. My next point.`)[0].leading).toEqual([])
  })

  test('a quote of several paragraphs opens each one and closes only the last', () => {
    const a = 'He said many things that day to all of the people who came'
    const b = 'For God so loved the world, that he gave his only begotten Son'
    const said = scanNotes(`“${a}\n“${b}”\nMy point.`).filter((x) => x.kind === 'said')
    expect(said.map((x) => (x.kind === 'said' ? x.text : ''))).toEqual([a, b])
  })

  test('a quotation mark left open mid-line does not swallow the quote on the next line', () => {
    const b = 'For God so loved the world, that he gave his only begotten Son'
    const said = scanNotes(`He said "Amen and went on.\n"${b}"\nMy point.`).filter(
      (x) => x.kind === 'said'
    )
    expect(said.map((x) => (x.kind === 'said' ? x.text : ''))).toEqual([b])
  })
})
