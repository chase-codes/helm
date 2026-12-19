import type Database from 'better-sqlite3'
import type { BookExtent, ChapterData, InstalledVersion, NormalizedBible, VerseSearchResult } from '../shared/types'
import { buildVerseIndex, searchVerseIndex, type VerseIndex, type VerseRow } from '../shared/search/verseIndex'

export interface BiblesRepo {
  installed(): InstalledVersion[]
  install(bible: NormalizedBible): void
  uninstall(id: string): void
  getChapter(book: string, chapter: number): ChapterData
  isInstalled(id: string): boolean
  bookExtent(book: string, versionId: string): BookExtent
  /** Version-agnostic to the caller: chapter/verse counts are canonically stable across
   * the KJV-family translations for clamping, so resolve to the first installed version
   * (or return {0, []} when none is installed — the builder then can't advance past book). */
  bookExtentAnyVersion(book: string): BookExtent
  /** Read a version's verses into the in-memory search index now, so the first search of a
   * service does not pay for it (about a third of a second per translation). Called once
   * after startup for the translation on screen; a search builds it on demand otherwise. */
  warmSearch(versionId: string): void
  /** Ranked verse-text search over one version: see `shared/search/verseIndex.ts`. Verses
   * holding every word, best first, then (three words or more) the few that hold most of
   * it, flagged `near`. `total` counts the first kind only. `book` keeps it to one book. */
  search(q: string, versionId: string, limit?: number, book?: string): VerseSearchResult
}

interface ChapterRow {
  version_id: string
  verse: number
  text: string
}

export function createBiblesRepo(db: Database.Database): BiblesRepo {
  const insertVersion = db.prepare(
    'INSERT INTO bible_versions (id, abbr, name, language, installed_at) VALUES (?,?,?,?,?)'
  )
  const insertVerse = db.prepare(
    'INSERT INTO verses (version_id, book, chapter, verse, text) VALUES (?,?,?,?,?)'
  )
  const deleteVerses = db.prepare('DELETE FROM verses WHERE version_id = ?')
  const deleteVersion = db.prepare('DELETE FROM bible_versions WHERE id = ?')
  const selectChapter = db.prepare(
    'SELECT version_id, verse, text FROM verses WHERE book = ? AND chapter = ?'
  )
  const selectExtent = db.prepare(
    'SELECT chapter, MAX(verse) AS mv FROM verses WHERE version_id = ? AND book = ? GROUP BY chapter ORDER BY chapter'
  )
  const selectVersion = db.prepare('SELECT book, chapter, verse, text FROM verses WHERE version_id = ?')

  // One search index per translation, built the first time it is searched (or warmed) and
  // dropped when that translation is installed again or removed.
  const indexes = new Map<string, VerseIndex>()
  const indexFor = (versionId: string): VerseIndex => {
    let ix = indexes.get(versionId)
    if (!ix) indexes.set(versionId, (ix = buildVerseIndex(selectVersion.all(versionId) as VerseRow[])))
    return ix
  }

  const installed = (): InstalledVersion[] =>
    db.prepare('SELECT id, abbr, name, language FROM bible_versions').all() as InstalledVersion[]
  const bookExtent = (book: string, versionId: string): BookExtent => {
    const rows = selectExtent.all(versionId, book) as { chapter: number; mv: number }[]
    return { chapters: rows.length, verseCounts: rows.map((r) => r.mv) }
  }

  return {
    installed,
    isInstalled: (id) => !!db.prepare('SELECT 1 FROM bible_versions WHERE id = ?').get(id),
    install(bible) {
      db.transaction(() => {
        insertVersion.run(bible.id, bible.abbr, bible.name, bible.language, Date.now())
        for (const book of bible.books) {
          for (const chapter of book.chapters) {
            for (const verse of chapter.verses) {
              insertVerse.run(bible.id, book.name, chapter.n, verse.n, verse.text)
            }
          }
        }
      })()
      indexes.delete(bible.id)
    },
    uninstall(id) {
      db.transaction(() => {
        deleteVerses.run(id)
        deleteVersion.run(id)
      })()
      indexes.delete(id)
    },
    getChapter(book, chapter) {
      const rows = selectChapter.all(book, chapter) as ChapterRow[]
      const verses: Record<number, Record<string, string>> = {}
      let verseCount = 0
      for (const r of rows) {
        ;(verses[r.verse] ??= {})[r.version_id] = r.text
        if (r.verse > verseCount) verseCount = r.verse
      }
      return { book, chapter, verseCount, verses }
    },
    bookExtent,
    bookExtentAnyVersion(book) {
      const versionId = installed()[0]?.id
      return versionId ? bookExtent(book, versionId) : { chapters: 0, verseCounts: [] }
    },
    warmSearch(versionId) {
      indexFor(versionId)
    },
    search(q, versionId, limit = 50, book) {
      const { hits, total, phrase } = searchVerseIndex(indexFor(versionId), q, { limit, book })
      return phrase ? { hits, total, versionId, phrase } : { hits, total, versionId }
    }
  }
}
