import type { Worker } from 'node:worker_threads'
import type { Transcript } from './messagePdf'
import type { PdfJob, PdfJobResult } from './messagePdfWorker'

/** Reads transcripts off the main process, on one worker thread that is started on first
 *  use and stopped once it has sat idle, so it costs nothing outside an install.
 *
 *  A worker that dies hands the PDFs it was reading to `fallback` (reading in-process), and
 *  the next read starts a fresh worker. One that dies before it has answered anything could
 *  not start at all (a packaging problem, say): from then on every read uses the fallback,
 *  so the install is slower but never broken by the worker. */
export function createPdfReader(
  spawn: () => Worker,
  fallback: (data: Uint8Array) => Promise<Transcript>,
  idleMs = 30_000
): (data: Uint8Array) => Promise<Transcript> {
  let worker: Worker | null = null
  let broken = false
  let nextId = 1
  let idle: ReturnType<typeof setTimeout> | null = null
  const pending = new Map<number, { data: Uint8Array; resolve: (t: Transcript) => void; reject: (e: Error) => void }>()

  const handOver = (): void => {
    for (const p of pending.values()) fallback(p.data).then(p.resolve, p.reject)
    pending.clear()
  }
  const stopWhenIdle = (): void => {
    if (idle) clearTimeout(idle)
    idle = null
    if (pending.size > 0 || !worker) return
    const w = worker
    idle = setTimeout(() => {
      if (worker === w && pending.size === 0) {
        worker = null
        void w.terminate()
      }
    }, idleMs)
    idle.unref?.()
  }
  const start = (): Worker => {
    const w = spawn()
    let answered = false
    w.on('message', (r: PdfJobResult) => {
      answered = true
      const p = pending.get(r.id)
      if (!p) return
      pending.delete(r.id)
      if (r.ok) p.resolve(r.transcript)
      else p.reject(new Error(r.error))
      stopWhenIdle()
    })
    const lost = (err: unknown): void => {
      if (worker !== w) return
      worker = null
      if (!answered) broken = true
      console.error('[helm] transcript reader stopped; reading in-process:', err)
      handOver()
    }
    w.on('error', lost)
    w.on('exit', (code) => lost(`exit code ${code}`))
    return w
  }

  return (data) => {
    if (broken) return fallback(data)
    return new Promise<Transcript>((resolve, reject) => {
      if (idle) clearTimeout(idle)
      idle = null
      try {
        worker ??= start()
      } catch (err) {
        broken = true
        console.error('[helm] transcript reader would not start; reading in-process:', err)
        fallback(data).then(resolve, reject)
        return
      }
      const id = nextId++
      // Copied, not transferred: the bytes stay here for the fallback if the worker dies.
      pending.set(id, { data, resolve, reject })
      worker.postMessage({ id, data } satisfies PdfJob)
    })
  }
}
