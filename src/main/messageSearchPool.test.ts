import { EventEmitter } from 'node:events'
import type { Worker } from 'node:worker_threads'
import { describe, expect, it, vi } from 'vitest'
import { createSearchRunner } from './messageSearchPool'
import type { SearchJob } from './messageSearchWorker'

class FakeWorker extends EventEmitter {
  jobs: SearchJob[] = []
  postMessage(job: SearchJob): void {
    this.jobs.push(job)
  }
}
const result = (
  q: string
): {
  tapes: never[]
  quotes: {
    msgId: string
    tapeNo: string
    title: string
    ord: number
    label: string
    text: string
  }[]
} => ({ tapes: [], quotes: [{ msgId: 'm', tapeNo: '1', title: q, ord: 0, label: '1', text: q }] })

describe('createSearchRunner', () => {
  it('searches on the worker, one at a time, keeping only the newest waiting search', async () => {
    const w = new FakeWorker()
    const { search } = createSearchRunner(() => w as unknown as Worker)
    const a = search('fa', null)
    const b = search('fai', null)
    const c = search('faith', 'm1')
    // One in flight; the newer of the two waiting replaced the older, which answers empty.
    expect(w.jobs.map((j) => j.q)).toEqual(['fa'])
    await expect(b).resolves.toEqual({ tapes: [], quotes: [] })
    w.emit('message', { id: w.jobs[0].id, ok: true, result: result('fa') })
    await expect(a).resolves.toEqual(result('fa'))
    expect(w.jobs.map((j) => [j.q, j.scope])).toEqual([
      ['fa', null],
      ['faith', 'm1']
    ])
    w.emit('message', { id: w.jobs[1].id, ok: true, result: result('faith') })
    await expect(c).resolves.toEqual(result('faith'))
  })

  it('a search the worker fails answers as an error, and the next one still runs', async () => {
    const w = new FakeWorker()
    const { search } = createSearchRunner(() => w as unknown as Worker)
    const a = search('x', null)
    w.emit('message', { id: w.jobs[0].id, ok: false, error: 'bad' })
    await expect(a).rejects.toThrow('bad')
    const b = search('y', null)
    w.emit('message', { id: w.jobs[1].id, ok: true, result: result('y') })
    await expect(b).resolves.toEqual(result('y'))
  })

  it('the startup timer and notes lookups never replace a waiting keystroke, and imports keep all answers', async () => {
    const w = new FakeWorker()
    const runner = createSearchRunner(() => w as unknown as Worker)
    const a = runner.search('first', null)
    const b = runner.search('second', 'tape')
    runner.warmUp()
    const c = runner.background('notes one', null)
    const d = runner.background('notes two', null)
    for (const q of ['first', 'second', 'notes one', 'notes two']) {
      const job = w.jobs.at(-1)!
      expect(job.q).toBe(q)
      w.emit('message', { id: job.id, ok: true, result: result(q) })
    }
    expect(w.jobs).toHaveLength(4)
    expect(await Promise.all([a, b, c, d])).toEqual(
      ['first', 'second', 'notes one', 'notes two'].map(result)
    )
  })

  it('a keystroke jumps ahead of pending notes lookups while warm-up runs', async () => {
    const w = new FakeWorker()
    const runner = createSearchRunner(() => w as unknown as Worker)
    runner.warmUp()
    const notes = runner.background('notes', null)
    const keystroke = runner.search('faith', null)
    w.emit('message', { id: w.jobs[0].id, ok: true, result: result('warm') })
    expect(w.jobs[1].q).toBe('faith')
    w.emit('message', { id: w.jobs[1].id, ok: true, result: result('faith') })
    expect(w.jobs[2].q).toBe('notes')
    w.emit('message', { id: w.jobs[2].id, ok: true, result: result('notes') })
    expect(await Promise.all([keystroke, notes])).toEqual([result('faith'), result('notes')])
  })

  it('retries a lost query on another worker, ignoring the old worker’s late events', async () => {
    const first = new FakeWorker()
    const next = new FakeWorker()
    const spawn = vi
      .fn(() => next as unknown as Worker)
      .mockReturnValueOnce(first as unknown as Worker)
    const { search } = createSearchRunner(spawn)
    const a = search('one', 'tape')
    first.emit('error', new Error('lost'))
    first.emit('exit', 1)
    first.emit('message', { id: first.jobs[0].id, ok: true, result: result('stale') })
    expect(next.jobs).toEqual(first.jobs)
    next.emit('message', { id: next.jobs[0].id, ok: true, result: result('one') })
    await expect(a).resolves.toEqual(result('one'))
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it('discards a superseded query instead of retrying it on worker loss', async () => {
    const first = new FakeWorker()
    const next = new FakeWorker()
    const { search } = createSearchRunner(
      vi.fn(() => next as unknown as Worker).mockReturnValueOnce(first as unknown as Worker)
    )
    const old = search('old', null)
    const latest = search('latest', null)
    first.emit('exit', 1)
    await expect(old).resolves.toEqual({ tapes: [], quotes: [] })
    expect(next.jobs[0].q).toBe('latest')
    next.emit('message', { id: next.jobs[0].id, ok: true, result: result('latest') })
    await expect(latest).resolves.toEqual(result('latest'))
  })

  it('limits retries on startup failure and can recover on the next keystroke', async () => {
    const spawn = vi.fn<() => Worker>(() => {
      throw new Error('cannot start')
    })
    const { search } = createSearchRunner(spawn)
    await expect(search('one', null)).rejects.toThrow('cannot start')
    expect(spawn).toHaveBeenCalledTimes(2)
    const w = new FakeWorker()
    spawn.mockReturnValueOnce(w as unknown as Worker)
    const b = search('two', null)
    w.emit('message', { id: w.jobs[0].id, ok: true, result: result('two') })
    await expect(b).resolves.toEqual(result('two'))
  })
})

it('keeps tape metadata and paragraph matches in one read transaction during an install', async () => {
  const { openTestDb } = await import('./testDb')
  const db = openTestDb()
  const sql = vi.spyOn(db, 'exec')
  const parentPort = Object.assign(new EventEmitter(), { postMessage: vi.fn() })
  vi.doMock('node:worker_threads', () => ({ parentPort, workerData: { dbPath: 'copy' } }))
  vi.doMock('better-sqlite3', () => ({
    default: class {
      constructor() {
        return db
      }
    }
  }))
  try {
    await import('./messageSearchWorker')
    parentPort.emit('message', { id: 1, q: 'faith', scope: null })
    expect(parentPort.postMessage).toHaveBeenCalledWith({
      id: 1,
      ok: true,
      result: { tapes: [], quotes: [] }
    })
    expect(sql.mock.calls).toEqual([['BEGIN'], ['COMMIT']])
  } finally {
    vi.doUnmock('node:worker_threads')
    vi.doUnmock('better-sqlite3')
    db.close()
  }
})
