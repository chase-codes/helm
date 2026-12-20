import type { Worker } from 'node:worker_threads'
import type { QuoteRow, TapeRow } from '../shared/search/messageScore'
import type { SearchJob, SearchJobResult } from './messageSearchWorker'

type Result = { tapes: TapeRow[]; quotes: QuoteRow[] }
type Search = (q: string, scope: string | null) => Promise<Result>
type Job = SearchJob & {
  background: boolean
  retried: boolean
  resolve: (r: Result) => void
  reject: (e: Error) => void
}

const EMPTY: Result = { tapes: [], quotes: [] }

/** One worker owns the read-only connection and its warm index. Between searches, run
 *  the latest keystroke first. A notes import needs every answer, so keep those requests
 *  separate: neither an import nor the startup warm-up may evict the operator's query.
 *
 *  On worker loss, retry once on a new worker. Even a broken install must never put a
 *  full-library search on the main process in front of Go live. */
export function createSearchRunner(spawn: () => Worker): {
  search: Search
  background: Search
  warmUp: () => void
} {
  let worker: Worker | null = null
  let nextId = 1
  let running: Job | null = null
  let waiting: Job | null = null
  const background: Job[] = []

  function lost(err: unknown): void {
    worker = null
    const job = running
    running = null
    if (!job) return
    if (!job.background && waiting) job.resolve(EMPTY)
    else if (job.retried) job.reject(err instanceof Error ? err : new Error(String(err)))
    else {
      job.retried = true
      if (job.background) background.unshift(job)
      else waiting = job
    }
    send()
  }

  function start(): Worker {
    const w = spawn()
    w.on('message', (r: SearchJobResult) => {
      const job = running
      if (worker !== w || job?.id !== r.id) return
      running = null
      if (r.ok) job.resolve(r.result)
      else job.reject(new Error(r.error))
      send()
    })
    // A worker can report both an error and an exit. Neither a late event nor a
    // late reply from the old worker belongs to the retry, which has the same id.
    w.on('error', (err) => {
      if (worker === w) lost(err)
    })
    w.on('exit', (code) => {
      if (worker === w) lost(new Error(`Search worker exited (${code})`))
    })
    return w
  }

  function send(): void {
    if (running) return
    const job = waiting ?? background.shift()
    if (!job) return
    waiting = null
    running = job
    try {
      worker ??= start()
      worker.postMessage({ id: job.id, q: job.q, scope: job.scope } satisfies SearchJob)
    } catch (err) {
      void worker?.terminate()
      lost(err)
    }
  }

  const enqueue =
    (isBackground: boolean): Search =>
    (q, scope) =>
      new Promise<Result>((resolve, reject) => {
        const job: Job = {
          id: nextId++,
          q,
          scope,
          resolve,
          reject,
          background: isBackground,
          retried: false
        }
        if (isBackground) background.push(job)
        else {
          waiting?.resolve(EMPTY)
          waiting = job
        }
        send()
      })

  const search = enqueue(false)
  return {
    search,
    background: enqueue(true),
    warmUp() {
      if (!worker) void search('warm up the words', null).catch(() => {})
    }
  }
}
