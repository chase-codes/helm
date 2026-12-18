import type { Worker } from 'node:worker_threads'
import type { QuoteRow, TapeRow } from '../shared/search/messageScore'
import type { SearchJob, SearchJobResult } from './messageSearchWorker'

type Result = { tapes: TapeRow[]; quotes: QuoteRow[] }
type Search = (q: string, scope: string | null) => Result

const EMPTY: Result = { tapes: [], quotes: [] }

/** Runs quote searches on one worker thread, started on the first search, so a slow search
 *  never holds up Go live on the main process.
 *
 *  Latest wins: the box searches as the operator types, so while one search runs only the
 *  newest waiting one is kept; any it replaces answers empty at once (the search box has
 *  already moved on and ignores it). A worker that dies hands what it held to `fallback`
 *  (searching in-process) and the next search starts a fresh one; one that dies before
 *  answering anything could not start at all, and from then on every search is in-process,
 *  slower to share the main process but never broken. */
export function createSearchRunner(spawn: () => Worker, fallback: Search): (q: string, scope: string | null) => Promise<Result> {
  let worker: Worker | null = null
  let broken = false
  let nextId = 1
  type Job = SearchJob & { resolve: (r: Result) => void; reject: (e: Error) => void }
  let running: Job | null = null
  let waiting: Job | null = null

  const runFallback = (j: Job): void => {
    try {
      j.resolve(fallback(j.q, j.scope))
    } catch (err) {
      j.reject(err instanceof Error ? err : new Error(String(err)))
    }
  }
  const send = (): void => {
    if (running || !waiting || !worker) return
    running = waiting
    waiting = null
    worker.postMessage({ id: running.id, q: running.q, scope: running.scope } satisfies SearchJob)
  }
  const start = (): Worker => {
    const w = spawn()
    let answered = false
    w.on('message', (r: SearchJobResult) => {
      answered = true
      const j = running
      if (!j || j.id !== r.id) return
      running = null
      if (r.ok) j.resolve(r.result)
      else j.reject(new Error(r.error))
      send()
    })
    const lost = (err: unknown): void => {
      if (worker !== w) return
      worker = null
      if (!answered) broken = true
      console.error('[helm] search worker stopped; searching in-process:', err)
      const held = [running, waiting].filter((j): j is Job => j !== null)
      running = null
      waiting = null
      held.forEach(runFallback)
    }
    w.on('error', lost)
    w.on('exit', (code) => lost(`exit code ${code}`))
    return w
  }

  return (q, scope) =>
    new Promise<Result>((resolve, reject) => {
      const job: Job = { id: nextId++, q, scope, resolve, reject }
      if (broken) {
        runFallback(job)
        return
      }
      try {
        worker ??= start()
      } catch (err) {
        broken = true
        console.error('[helm] search worker would not start; searching in-process:', err)
        runFallback(job)
        return
      }
      waiting?.resolve(EMPTY)
      waiting = job
      send()
    })
}
