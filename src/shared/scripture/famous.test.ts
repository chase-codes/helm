import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { BOOKS } from './books'
import { FAMOUS_REFS, UNRANKED, fameRank } from './famous'
import { formatRef } from './refs'

test('every listed verse is a real one: books, chapters and verses inside the bundled KJV', () => {
  const raw = JSON.parse(readFileSync(join(__dirname, '../../../resources/bibles/kjv.json'), 'utf-8')) as {
    books: { nr: number; chapters: { chapter: number; verses: { verse: number }[] }[] }[]
  }
  const byBook = new Map(raw.books.map((b) => [BOOKS[b.nr - 1].name, b]))
  const seen = new Set<string>()
  for (const r of FAMOUS_REFS) {
    // A misspelt book or a verse past the chapter's end would rank nothing, silently.
    const chapter = byBook.get(r.book)?.chapters.find((c) => c.chapter === r.ch)
    expect(chapter, formatRef(r)).toBeTruthy()
    const last = chapter!.verses[chapter!.verses.length - 1].verse
    expect(r.from >= 1 && r.from <= r.to && r.to <= last, `${formatRef(r)} (max ${last})`).toBe(true)
    expect(seen.has(formatRef(r)), `listed twice: ${formatRef(r)}`).toBe(false)
    seen.add(formatRef(r))
  }
  expect(FAMOUS_REFS.length).toBeGreaterThanOrEqual(500)
})

test('fameRank: the list order is the rank, a range ranks each verse, the rest share one rank', () => {
  expect(fameRank('John', 3, 16)).toBe(0)
  expect(fameRank('Jeremiah', 29, 11)).toBe(1)
  // Proverbs 3:5-6 is one entry: both verses rank, in order.
  expect(fameRank('Proverbs', 3, 6)).toBe(fameRank('Proverbs', 3, 5) + 1)
  expect(fameRank('Numbers', 7, 42)).toBe(UNRANKED)
  expect(fameRank('Nowhere', 1, 1)).toBe(UNRANKED)
  expect(fameRank('John', 3, 16)).toBeLessThan(fameRank('John', 3, 17))
})
