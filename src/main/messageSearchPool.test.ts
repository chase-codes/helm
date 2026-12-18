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
const result = (q: string): { tapes: never[]; quotes: { msgId: string; tapeNo: string; title: string; ord: number; label: string; text: string }[] } => ({ tapes: [], quotes: [{ msgId: 'm', tapeNo: '1', title: q, ord: 0, label: '1', text: q }] })

describe('createSearchRunner', () => {
  it('searches on the worker, one at a time, keeping only the newest waiting search', async () => {
    const w = new FakeWorker()
    const fallback = vi.fn()
    const search = createSearchRunner(() => w as unknown as Worker, fallback)
    const a = search('fa', null)
    const b = search('fai', null)
    const c = search('faith', 'm1')
    // One in flight; the newer of the two waiting replaced the older, which answers empty.
    expect(w.jobs.map((j) => j.q)).toEqual(['fa'])
    await expect(b).resolves.toEqual({ tapes: [], quotes: [] })
    w.emit('message', { id: w.jobs[0].id, ok: true, result: result('fa') })
    await expect(a).resolves.toEqual(result('fa'))
    expect(w.jobs.map((j) => [j.q, j.scope])).toEqual([['fa', null], ['faith', 'm1']])
    w.emit('message', { id: w.jobs[1].id, ok: true, result: result('faith') })
    await expect(c).resolves.toEqual(result('faith'))
    expect(fallback).not.toHaveBeenCalled()
  })

  it('a search the worker fails answers as an error, and the next one still runs', async () => {
    const w = new FakeWorker()
    const search = createSearchRunner(() => w as unknown as Worker, vi.fn())
    const a = search('x', null)
    w.emit('message', { id: w.jobs[0].id, ok: false, error: 'bad' })
    await expect(a).rejects.toThrow('bad')
    const b = search('y', null)
    w.emit('message', { id: w.jobs[1].id, ok: true, result: result('y') })
    await expect(b).resolves.toEqual(result('y'))
  })

  it('a worker that dies hands its searches to the fallback, and the next search starts a new one', async () => {
    const workers = [new FakeWorker(), new FakeWorker()]
    const spawn = vi.fn(() => workers[spawn.mock.calls.length - 1] as unknown as Worker)
    const fallback = vi.fn((q: string) => result(`in-process ${q}`))
    const search = createSearchRunner(spawn, fallback)
    const a = search('one', null)
    workers[0].emit('message', { id: 1, ok: true, result: result('one') })
    await a
    const b = search('two', null)
    workers[0].emit('exit', 1)
    await expect(b).resolves.toEqual(result('in-process two'))
    const c = search('three', null)
    expect(spawn).toHaveBeenCalledTimes(2)
    workers[1].emit('message', { id: workers[1].jobs[0].id, ok: true, result: result('three') })
    await expect(c).resolves.toEqual(result('three'))
  })

  it('a worker that cannot start at all leaves every search to the fallback', async () => {
    const w = new FakeWorker()
    const spawn = vi.fn(() => w as unknown as Worker)
    const fallback = vi.fn((q: string) => result(q))
    const search = createSearchRunner(spawn, fallback)
    const a = search('one', null)
    w.emit('error', new Error('cannot load'))
    await expect(a).resolves.toEqual(result('one'))
    await expect(search('two', null)).resolves.toEqual(result('two'))
    expect(spawn).toHaveBeenCalledTimes(1)
  })
})
