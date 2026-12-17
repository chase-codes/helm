import { EventEmitter } from 'node:events'
import type { Worker } from 'node:worker_threads'
import { describe, expect, it, vi } from 'vitest'
import { createPdfReader } from './messagePdfPool'
import type { PdfJob } from './messagePdfWorker'
import type { Transcript } from './messagePdf'

class FakeWorker extends EventEmitter {
  jobs: PdfJob[] = []
  terminate = vi.fn(async () => 0)
  postMessage(job: PdfJob): void {
    this.jobs.push(job)
  }
}

const transcript: Transcript = { title: 'Tape', paragraphs: [{ label: '1', text: 'Shall we bow our heads' }] }

describe('createPdfReader', () => {
  it('reads on the worker and matches each answer to its PDF', async () => {
    const w = new FakeWorker()
    const read = createPdfReader(() => w as unknown as Worker, vi.fn())
    const a = read(new Uint8Array([1]))
    const b = read(new Uint8Array([2]))
    expect(w.jobs.map((j) => j.id)).toEqual([1, 2])
    w.emit('message', { id: 2, ok: false, error: 'not a PDF' })
    w.emit('message', { id: 1, ok: true, transcript })
    await expect(a).resolves.toEqual(transcript)
    await expect(b).rejects.toThrow('not a PDF')
  })

  it('a worker that dies mid-install hands its PDF to the fallback, and the next read starts a new one', async () => {
    const workers = [new FakeWorker(), new FakeWorker()]
    const spawn = vi.fn(() => workers[spawn.mock.calls.length - 1] as unknown as Worker)
    const fallback = vi.fn<(data: Uint8Array) => Promise<Transcript>>(async () => transcript)
    const read = createPdfReader(spawn, fallback)
    const a = read(new Uint8Array([1]))
    workers[0].emit('message', { id: 1, ok: true, transcript })
    await a
    const b = read(new Uint8Array([2]))
    workers[0].emit('exit', 1)
    await expect(b).resolves.toEqual(transcript)
    expect(fallback).toHaveBeenCalledWith(new Uint8Array([2]))
    const c = read(new Uint8Array([3]))
    expect(spawn).toHaveBeenCalledTimes(2)
    workers[1].emit('message', { id: workers[1].jobs[0].id, ok: true, transcript })
    await expect(c).resolves.toEqual(transcript)
  })

  it('a worker that cannot start at all leaves every read to the fallback', async () => {
    const w = new FakeWorker()
    const spawn = vi.fn(() => w as unknown as Worker)
    const fallback = vi.fn<(data: Uint8Array) => Promise<Transcript>>(async () => transcript)
    const read = createPdfReader(spawn, fallback)
    const a = read(new Uint8Array([1]))
    w.emit('error', new Error('Cannot find module'))
    await expect(a).resolves.toEqual(transcript)
    await expect(read(new Uint8Array([2]))).resolves.toEqual(transcript)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(fallback).toHaveBeenCalledTimes(2)
  })

  it('stops the worker once it has sat idle', async () => {
    vi.useFakeTimers()
    try {
      const w = new FakeWorker()
      const read = createPdfReader(() => w as unknown as Worker, vi.fn(), 1000)
      const a = read(new Uint8Array([1]))
      w.emit('message', { id: 1, ok: true, transcript })
      await a
      vi.advanceTimersByTime(999)
      expect(w.terminate).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(w.terminate).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
