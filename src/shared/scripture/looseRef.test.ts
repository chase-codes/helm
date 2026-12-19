import { expect, test } from 'vitest'
import { looseRefs, looseToParsed, nearBook, typoDistance } from './looseRef'
import { formatRef } from './refs'

/** What a text reads as, the way the results row would title it. */
const reads = (text: string, here?: { book: string; ch: number }): string[] =>
  looseRefs(text, here).map((r) => (r.from === null ? `${r.book} ${r.ch}` : formatRef(looseToParsed(r))))

test('typoDistance: a swap of two neighbours is one slip', () => {
  expect(typoDistance('duet', 'deut')).toBe(1)
  expect(typoDistance('jeremaih', 'jeremiah')).toBe(1)
  expect(typoDistance('john', 'john')).toBe(0)
  expect(typoDistance('', 'abc')).toBe(3)
  expect(typoDistance('romans', 'romams')).toBe(1)
})

test('a misspelt book with its numbers is that reference', () => {
  expect(reads('phillipians 4 13')).toEqual(['Philippians 4:13'])
  expect(reads('philipians 4:13')).toEqual(['Philippians 4:13'])
  expect(reads('revalation 21 4')).toEqual(['Revelation 21:4'])
  expect(reads('duet 6 4')).toEqual(['Deuteronomy 6:4'])
  expect(reads('jeremaih 29 11')).toEqual(['Jeremiah 29:11'])
  expect(reads('eclesiastes 3 1')).toEqual(['Ecclesiastes 3:1'])
  expect(reads('galations 5 22-23')).toEqual(['Galatians 5:22–23'])
})

test('a numbered book keeps its number, however the number is said', () => {
  expect(reads('first john 4 8')).toEqual(['1 John 4:8'])
  expect(reads('1st corinthians 13 4')).toEqual(['1 Corinthians 13:4'])
  expect(reads('ii kings 2 11')).toEqual(['2 Kings 2:11'])
  expect(reads('second timothy 3 16')).toEqual(['2 Timothy 3:16'])
  expect(reads('1 thessolonians 4 16')).toEqual(['1 Thessalonians 4:16'])
  expect(reads('2 thessolonians 2 3')).toEqual(['2 Thessalonians 2:3'])
})

test('a numbered book named without its number is each of them in turn', () => {
  expect(reads('timothy 3 16')).toEqual(['1 Timothy 3:16', '2 Timothy 3:16'])
  expect(reads('samuel 17 45')).toEqual(['1 Samuel 17:45', '2 Samuel 17:45'])
  // Where the entry itself already reads the bare name as one book, so does this.
  expect(reads('corinthians 13 13')).toEqual(['1 Corinthians 13:13'])
})

test('the spoken form: "chapter", "verse", "to"', () => {
  expect(reads('john chapter 3 verse 16')).toEqual(['John 3:16'])
  expect(reads('john 3 verse 16')).toEqual(['John 3:16'])
  expect(reads('romans chapter 8')).toEqual(['Romans 8'])
  expect(reads('john 3 16 to 18')).toEqual(['John 3:16–18'])
  expect(reads('psalm 23 verses 1 through 3')).toEqual(['Psalm 23:1–3'])
  expect(reads('2 ch 7 14')).toEqual(['2 Chronicles 7:14'])
})

test('numbers glued to the name still read', () => {
  expect(reads('phillipians4:13')).toEqual(['Philippians 4:13'])
  expect(reads('revalation21 4')).toEqual(['Revelation 21:4'])
})

test('with a chapter on the rail, "verse 16" and "chapter 4" mean here', () => {
  const here = { book: 'John', ch: 3 }
  expect(reads('verse 16', here)).toEqual(['John 3:16'])
  expect(reads('verses 16 to 18', here)).toEqual(['John 3:16–18'])
  expect(reads('v 16', here)).toEqual(['John 3:16'])
  expect(reads('chapter 4', here)).toEqual(['John 4'])
  expect(reads('chapter 4 verse 2', here)).toEqual(['John 4:2'])
  // Without a rail there is nothing for them to mean.
  expect(reads('verse 16')).toEqual([])
  expect(reads('chapter 4')).toEqual([])
})

test('it is a search, not a reference, unless the whole text reads as one', () => {
  expect(reads('love one another')).toEqual([]) // no number
  expect(reads('phillipians')).toEqual([]) // a book alone is not a place
  expect(reads('moses 40')).toEqual([]) // not a book, and not nearly one
  expect(reads('john 3 16 loved')).toEqual([]) // a word left over
  expect(reads('the 12 disciples')).toEqual([])
  expect(reads('"john 3 16')).toEqual([]) // a quote means these words
  expect(reads('')).toEqual([])
  expect(reads('john 0 4')).toEqual([])
  expect(reads('john 3 18 to 16')).toEqual([]) // a range that runs backwards
})

test('short names get no slack: three letters are one slip from something', () => {
  expect(nearBook('joh', 0)).toBe('John') // a prefix, as the entry itself reads it
  expect(nearBook('jab', 0)).toBeNull()
  expect(nearBook('lyke', 0)).toBe('Luke')
  expect(nearBook('thessolonians', 1)).toBe('1 Thessalonians')
  expect(nearBook('thessolonians', 2)).toBe('2 Thessalonians')
  expect(nearBook('thessolonians', 0)).toBeNull()
})
