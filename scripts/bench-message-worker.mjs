/* eslint-disable @typescript-eslint/explicit-function-return-type -- plain JS script */
// Run via ELECTRON_RUN_AS_NODE=1 against a benchmark snapshot. See docs/message-search.md.
// This measures the actual worker + main scheduling and structured clone round trip.
// Typing simulates the renderer's trailing debounce. No browser or paint time is included.
import Database from 'better-sqlite3'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setTimeout as wait } from 'node:timers/promises'
import { Worker } from 'node:worker_threads'

const [snapshot, bundle, debounce = '45'] = process.argv.slice(2)
const debounceMs = Number(debounce)
const paceMs = 90
if (!snapshot || !bundle || !(debounceMs >= 0 && debounceMs < paceMs))
  throw Error('Expected library.db, worker bundle directory and optional debounce in ms (0–89)')
const { createSearchRunner } = createRequire(import.meta.url)(
  resolve(bundle, 'messageSearchPool.js')
)
const queries = [
  'god',
  'the word of god',
  'the holy ghost',
  '65-1204',
  'as the eagle stirreth her nest',
  'spoken word original seed',
  'every promise that god',
  'seven thunders uttered voices',
  'the baptism of the holy gh',
  'when the eveing light',
  'jesus christ the same yesterday today and forever',
  'the angel of the lord'
]

function stats(values) {
  values.sort((a, b) => a - b)
  const at = (p) => +values[Math.ceil(p * values.length) - 1].toFixed(2)
  return { n: values.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) }
}

async function measure(db, dbPath) {
  const writes = db.prepare("INSERT OR REPLACE INTO settings VALUES ('benchmark:session', ?)")
  let worker
  const spawn = () => {
    worker = new Worker(resolve(bundle, 'messageSearchWorker.js'), { workerData: { dbPath } })
    return worker
  }
  // The baseline returns a function and accepts a fallback. Never benchmark a broken worker.
  const runner = createSearchRunner(spawn, () => {
    throw Error('Worker lost')
  })
  const search = runner.search ?? runner
  const timed = async (q) => {
    const start = performance.now()
    await search(q, null)
    return performance.now() - start
  }
  const loop = monitorEventLoopDelay({ resolution: 2 })
  loop.enable()
  try {
    const cold = await timed('warm up the words')
    const warm = []
    for (let i = 0; i < 10; i++) for (const q of queries) warm.push(await timed(q))
    const afterSave = []
    for (let i = 0; i < 12; i++) {
      writes.run(String(i))
      afterSave.push(await timed('the holy ghost'))
    }

    // A new key makes all older results ineligible immediately, even before
    // its own debounce expires. Count only responses still usable on arrival.
    const usable = []
    let keys = 0,
      late = 0
    const finishes = []
    for (const phrase of [
      'the holy ghost',
      'seven thunders uttered voices',
      '65-1204',
      'word of god'
    ]) {
      const pending = []
      for (let j = 1; j <= phrase.length; j++) {
        const start = performance.now()
        const key = ++keys
        pending.push(
          wait(debounceMs).then(async () => {
            await search(phrase.slice(0, j), null)
            const elapsed = performance.now() - start
            if (keys === key) usable.push(elapsed)
            else late++
            if (j === phrase.length) finishes.push(elapsed)
          })
        )
        if (j < phrase.length) await wait(paceMs)
      }
      await Promise.all(pending)
    }
    return {
      coldStartMs: +cold.toFixed(2),
      warmMs: stats(warm),
      afterSessionWriteMs: stats(afterSave),
      typing: { paceMs, debounceMs, keys, late, usableMs: stats(usable), finalMs: stats(finishes) },
      mainLoopIntervalMs: { resolution: 2, p99: loop.percentile(99) / 1e6, max: loop.max / 1e6 },
      peakMiB: process.resourceUsage().maxRSS / 1024
    }
  } finally {
    loop.disable()
    await worker?.terminate()
  }
}

// Only the private copy receives simulated settings writes.
const dir = mkdtempSync(resolve(tmpdir(), 'helm-search-worker-'))
const dbPath = resolve(dir, 'bench.db')
const source = new Database(snapshot, { readonly: true, fileMustExist: true })
try {
  await source.backup(dbPath)
  const db = new Database(dbPath, { fileMustExist: true })
  try {
    db.pragma('journal_mode = WAL')
    console.log(JSON.stringify(await measure(db, dbPath), null, 2))
  } finally {
    db.close()
  }
} finally {
  source.close()
  rmSync(dir, { recursive: true, force: true })
}
