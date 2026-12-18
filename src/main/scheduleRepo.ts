import type Database from 'better-sqlite3'
import type { ScriptureReading } from '../shared/types'
import { createServiceItemsStore } from './serviceItemsStore'

export interface ScheduleRepo {
  list(): ScriptureReading[]
  /** A reading already in the schedule is not added twice, unless `repeat` says the
   * second one is meant: notes that come back to a verse later file it again. */
  add(r: Omit<ScriptureReading, 'id'>, opts?: { repeat?: boolean }): ScriptureReading[]
  remove(id: string): ScriptureReading[]
  removeMany(ids: string[]): ScriptureReading[]
}

interface RefJson {
  book: string
  ch: number
  from: number
  to: number
}

export function createScheduleRepo(db: Database.Database): ScheduleRepo {
  const store = createServiceItemsStore(db, 'scripture')

  const list = (): ScriptureReading[] =>
    store.listRows().map((row) => {
      const ref = JSON.parse(row.ref_json) as RefJson
      return { id: row.id, book: ref.book, ch: ref.ch, from: ref.from, to: ref.to }
    })

  return {
    list,
    add(r, opts) {
      store.addRow(JSON.stringify(r), (existingRefJson) => {
        if (opts?.repeat) return false
        const x = JSON.parse(existingRefJson) as RefJson
        return x.book === r.book && x.ch === r.ch && x.from === r.from && x.to === r.to
      })
      return list()
    },
    remove(id) {
      store.remove(id)
      return list()
    },
    removeMany(ids) {
      store.removeMany(ids)
      return list()
    }
  }
}
