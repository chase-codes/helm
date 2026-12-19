// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChapterData, VerseHit, VerseSearchResult } from '../../shared/types'
import { SEARCH_VERSE_ROWS } from './ScriptureSearchResults'
import { useVerseSearch, type VerseSearchOptions } from './useVerseSearch'

afterEach(cleanup)

type Reply = Omit<VerseSearchResult, 'versionId'>
const hit = (book: string, chapter: number, verse: number, text = '', near = false): VerseHit => ({ book, chapter, verse, text, ...(near ? { near } : {}) })
const NONE: Reply = { hits: [], total: 0 }

/** `search(q, versionId, book?)` and `getChapter(book, ch)` as main answers them. A chapter
 * not listed has no verses, which is how main answers for a chapter that does not exist. */
function stub(search: (q: string, book?: string) => Reply, chapters: ChapterData[] = []): { search: ReturnType<typeof vi.fn>; getChapter: ReturnType<typeof vi.fn> } {
  const searchFn = vi.fn((q: string, versionId: string, book?: string) => Promise.resolve({ ...search(q, book), versionId }))
  const getChapter = vi.fn((book: string, ch: number) =>
    Promise.resolve(chapters.find((c) => c.book === book && c.chapter === ch) ?? { book, chapter: ch, verseCount: 0, verses: {} })
  )
  ;(window as unknown as { helm: unknown }).helm = { bibles: { search: searchFn, getChapter } }
  return { search: searchFn, getChapter }
}

const run = (query: string | null, opts?: VerseSearchOptions): ReturnType<typeof renderHook<ReturnType<typeof useVerseSearch>, { q: string | null }>> =>
  renderHook(({ q }) => useVerseSearch(q, 'kjv', opts), { initialProps: { q: query } })

const rows = (r: { current: ReturnType<typeof useVerseSearch> }): string[] =>
  r.current.items.map((it) => `${it.heading ? `[${it.heading}] ` : ''}${it.title}`)

/** The verse rows alone, for tests that are not about which stories a word happens to name. */
const verseRowsOf = (r: { current: ReturnType<typeof useVerseSearch> }): string[] =>
  r.current.items.filter((it) => it.kind === 'verse').map((it) => `${it.heading ? `[${it.heading}] ` : ''}${it.title}`)

const PHIL_4: ChapterData = { book: 'Philippians', chapter: 4, verseCount: 23, verses: { 13: { kjv: 'I can do all things through Christ' }, 23: { kjv: 'The grace of our Lord' } } }

describe('useVerseSearch: a reference the entry gave up on', () => {
  it('a misspelt reference is the first row, with the verse under it, and no passages', async () => {
    stub(() => NONE, [PHIL_4])
    const { result } = run('phillipians 4 13')
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(rows(result)).toEqual(['[REFERENCE] Philippians 4:13'])
    expect(result.current.items[0]).toMatchObject({ kind: 'reference', text: 'I can do all things through Christ' })
    expect(result.current.resultRef(0)).toEqual({ book: 'Philippians', ch: 4, from: 13, to: 13 })
  })

  it('a verse past the end of the chapter is its last verse, as a typed reference is', async () => {
    stub(() => NONE, [PHIL_4])
    const { result } = run('phillipians 4 99')
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(rows(result)).toEqual(['[REFERENCE] Philippians 4:23'])
  })

  it('a chapter alone is titled as the chapter and opens on its first verse', async () => {
    stub(() => NONE, [PHIL_4])
    const { result } = run('phillipians chapter 4')
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(rows(result)).toEqual(['[REFERENCE] Philippians 4'])
    expect(result.current.resultRef(0)).toEqual({ book: 'Philippians', ch: 4, from: 1, to: 1 })
  })

  it('a chapter the book does not have is not offered', async () => {
    stub(() => NONE, [PHIL_4])
    const { result } = run('phillipians 9 1')
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current.items).toEqual([])
  })

  it('"verse 3" means the chapter on the rail', async () => {
    stub(() => NONE, [{ book: 'John', chapter: 3, verseCount: 36, verses: { 3: { kjv: 'Except a man be born again' } } }])
    const { result } = run('verse 3', { here: { book: 'John', ch: 3 } })
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(rows(result)).toEqual(['[REFERENCE] John 3:3'])
  })

  it('never holds a reference over from the text before: the row belongs to what is typed now', async () => {
    stub((q) => (q.includes('grace') ? { hits: [hit('Ephesians', 2, 8, 'For by grace are ye saved')], total: 1 } : NONE), [PHIL_4])
    const { result, rerender } = run('phillipians 4 13')
    await waitFor(() => expect(rows(result)).toEqual(['[REFERENCE] Philippians 4:13']))
    rerender({ q: 'phillipians 4 13 grace' })
    // At once, before any reply: Enter must not be able to take the old reference.
    expect(result.current.items.some((it) => it.kind === 'reference')).toBe(false)
    expect(result.current.settled).toBe(false)
  })
})

describe('useVerseSearch: what leads the list', () => {
  const JOHN_3_16 = hit('John', 3, 16, 'For God so loved the world')

  it('a verse that says the words outright goes above a passage matched by a line from it', async () => {
    stub(() => ({ hits: [JOHN_3_16], total: 1, phrase: true }))
    const { result } = run('for god so loved')
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(rows(result)[0]).toBe('John 3:16')
    expect(rows(result).some((r) => r.startsWith('[PASSAGES] '))).toBe(true)
  })

  it('a passage named by the words still leads', async () => {
    stub(() => ({ hits: [hit('Luke', 15, 13, 'the younger son wasted his substance')], total: 1, phrase: true }))
    const { result } = run('prodigal son')
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(rows(result)[0]).toBe('[PASSAGES] The Prodigal Son')
    expect(rows(result)).toContain('[VERSES] Luke 15:13')
  })

  it('close matches that trail the list get their own heading; one that outranks an exact verse does not', async () => {
    stub(() => ({ hits: [hit('A', 1, 1, 'x', true), hit('B', 1, 1, 'x'), hit('C', 1, 1, 'x', true), hit('D', 1, 1, 'x', true)], total: 1 }))
    const { result } = run('xyzzy plugh quux')
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(rows(result)).toEqual(['A 1:1', 'B 1:1', '[CLOSE MATCHES] C 1:1', 'D 1:1'])
    expect(result.current.total).toBe(1)
  })

  it('lists at most SEARCH_VERSE_ROWS verses; the total is what main counted', async () => {
    const many = Array.from({ length: SEARCH_VERSE_ROWS + 20 }, (_, i) => hit('Psalm', i + 1, 1, 'xyzzy'))
    stub(() => ({ hits: many, total: 400 }))
    const { result } = run('xyzzy')
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current.items.filter((it) => it.kind === 'verse')).toHaveLength(SEARCH_VERSE_ROWS)
    expect(result.current.total).toBe(400)
  })
})

describe('useVerseSearch: words typed after a book', () => {
  const scope = { book: 'Acts', words: 'repent' }
  const inActs = { hits: [hit('Acts', 2, 38, 'Repent, and be baptized'), hit('Acts', 3, 19, 'Repent ye therefore')], total: 2 }
  const everywhere = { hits: [hit('Acts', 2, 38, 'Repent, and be baptized'), hit('Matthew', 4, 17, 'Repent: for the kingdom')], total: 9 }

  it('asks for the words in the book as well, and the book leads', async () => {
    const { search } = stub((_q, book) => (book === 'Acts' ? inActs : everywhere))
    const { result } = run('acts repent', { scope })
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(search).toHaveBeenCalledWith('acts repent', 'kjv')
    expect(search).toHaveBeenCalledWith('repent', 'kjv', 'Acts')
    // A verse in both lists shows once, under the book.
    expect(verseRowsOf(result)).toEqual(['[IN ACTS] Acts 2:38', 'Acts 3:19', '[VERSES] Matthew 4:17'])
    // Stories for the words come from that book too.
    expect(result.current.items.filter((it) => it.kind === 'passage').every((it) => it.meta?.startsWith('Acts '))).toBe(true)
    expect(result.current.total).toBe(2)
    expect(result.current.scopeBook).toBe('Acts')
    // The book's rows bold the words after its name, not the name.
    expect(result.current.items.find((it) => it.kind === 'verse')?.tokens).toEqual(['repent'])
  })

  it('when the whole text is said outright somewhere, that reading leads instead', async () => {
    stub((_q, book) => (book === 'John' ? { hits: [hit('John', 1, 28, 'where John was baptizing')], total: 1 } : { hits: [hit('Matthew', 3, 1, 'In those days came John the Baptist')], total: 14, phrase: true }))
    const { result } = run('john the baptist', { scope: { book: 'John', words: 'the baptist' } })
    await waitFor(() => expect(result.current.settled).toBe(true))
    const list = rows(result)
    expect(list.indexOf('[VERSES] Matthew 3:1')).toBeLessThan(list.indexOf('[IN JOHN] John 1:28'))
    expect(list[0]).toBe('[PASSAGES] John the Baptist') // the story by name still leads
    expect(result.current.total).toBe(14)
    expect(result.current.scopeBook).toBeNull()
  })

  it('a surer reading drops the guesses: no close matches under a reference or a book\'s own verses', async () => {
    const guess = hit('Mark', 10, 38, 'and be baptized with the baptism', true)
    stub((_q, book) => (book === 'Acts' ? inActs : { hits: [guess], total: 0 }), [PHIL_4])
    const scoped = run('acts repent', { scope })
    await waitFor(() => expect(scoped.result.current.settled).toBe(true))
    expect(verseRowsOf(scoped.result)).toEqual(['[IN ACTS] Acts 2:38', 'Acts 3:19'])
    const reference = run('phillipians 4 13')
    await waitFor(() => expect(reference.result.current.settled).toBe(true))
    expect(rows(reference.result)).toEqual(['[REFERENCE] Philippians 4:13'])
  })

  it('nothing in the book: the list is the whole Bible, counted as such', async () => {
    stub((_q, book) => (book ? NONE : everywhere))
    const { result } = run('acts repent', { scope })
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(verseRowsOf(result)).toEqual(['[VERSES] Acts 2:38', 'Matthew 4:17'])
    expect(result.current.total).toBe(9)
    expect(result.current.scopeBook).toBeNull()
  })

  it('a story is looked for where that book tells it; a chance likeness to the book\'s name is not a story', async () => {
    stub(() => NONE)
    const told = run('luke prodigal', { scope: { book: 'Luke', words: 'prodigal' } })
    await waitFor(() => expect(told.result.current.settled).toBe(true))
    expect(rows(told.result)).toEqual(['[PASSAGES] The Prodigal Son'])
    expect(told.result.current.resultRef(0)).toMatchObject({ book: 'Luke', ch: 15 })
    const chance = run('luke haste', { scope: { book: 'Luke', words: 'haste' } })
    await waitFor(() => expect(chance.result.current.settled).toBe(true))
    expect(chance.result.current.items).toEqual([])
  })
})

describe('useVerseSearch: the highlight', () => {
  it('starts on the first row of each new text and clamps to the list', async () => {
    stub(() => ({ hits: [hit('A', 1, 1), hit('B', 1, 1)], total: 2 }))
    const { result, rerender } = run('xyzzy')
    await waitFor(() => expect(result.current.resultCount).toBe(2))
    expect(result.current.hi).toBe(0)
    result.current.setHighlighted(1)
    await waitFor(() => expect(result.current.hi).toBe(1))
    rerender({ q: 'xyzzyx' })
    expect(result.current.hi).toBe(0)
  })

  it('no text search: nothing listed, nothing asked', async () => {
    const { search } = stub(() => NONE)
    const { result } = run(null)
    expect(result.current).toMatchObject({ settled: false, items: [], total: 0, resultCount: 0 })
    expect(result.current.resultRef(0)).toBeNull()
    await new Promise((r) => setTimeout(r, 100))
    expect(search).not.toHaveBeenCalled()
  })
})
