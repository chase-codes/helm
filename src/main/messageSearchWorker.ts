// The worker thread that answers quote searches (Message search box). A search over the
// whole tape library takes 50 to 300 ms, and on the main process it ran in the same queue as
// Go live, so typing a search could hold up a take by that long. Here it reads the library
// through its own read-only connection; SQLite's WAL lets it read while the main process
// writes an install.
import { parentPort, workerData } from 'node:worker_threads'
import Database from 'better-sqlite3'
import { createMessagesRepo } from './messagesRepo'
import type { QuoteRow, TapeRow } from '../shared/search/messageScore'

export interface SearchJob {
  id: number
  q: string
  scope: string | null
}
export type SearchJobResult =
  | { id: number; ok: true; result: { tapes: TapeRow[]; quotes: QuoteRow[] } }
  | { id: number; ok: false; error: string }

const db = new Database((workerData as { dbPath: string }).dbPath, {
  readonly: true,
  fileMustExist: true
})
// The gate reads rowids, then the scorer fetches the paragraphs. Keep both on one
// snapshot: an install can replace a tape (and reuse its rowids) between statements.
const search = db.transaction(createMessagesRepo(db).search)

parentPort?.on('message', (job: SearchJob) => {
  try {
    parentPort?.postMessage({
      id: job.id,
      ok: true,
      result: search(job.q, job.scope)
    } satisfies SearchJobResult)
  } catch (err) {
    parentPort?.postMessage({
      id: job.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    } satisfies SearchJobResult)
  }
})
