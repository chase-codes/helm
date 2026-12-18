import { beforeEach, expect, test, vi } from 'vitest'
import { openTestDb } from './testDb'
import { createMessageInstaller } from './messageInstaller'
import { createMessagesRepo, type MessagesRepo, type SermonIndexEntry } from './messagesRepo'
import { TapeUnreadableError, type MessageSource, type SermonPayload } from './messageSource'
import type { MessageInstallProgress } from '../shared/types'

function repo(): MessagesRepo {
  const db = openTestDb()
  return createMessagesRepo(db)
}

const FIXTURE_INDEX: SermonIndexEntry[] = [
  { id: 'a', tapeNo: '65-1204', title: 'The Rapture', date: 'December 4, 1965', durationS: 9430 },
  { id: 'b', tapeNo: '47-0412', title: 'Faith', date: 'April 12, 1947', durationS: 3600 }
]

const FIXTURE_SERMON: SermonPayload = {
  paragraphs: [
    { label: 'E-1', text: 'Let us pray.' },
    { label: '76', text: 'Now, the Rapture is made up of three things.' }
  ]
}

const noPause = async (): Promise<void> => {}

function fakeSource(): MessageSource & { fetchSermonCalls: string[] } {
  const fetchSermonCalls: string[] = []
  return {
    fetchIndex: async (): Promise<SermonIndexEntry[]> => FIXTURE_INDEX,
    fetchSermon: async (entry: SermonIndexEntry): Promise<SermonPayload> => {
      fetchSermonCalls.push(entry.id)
      return FIXTURE_SERMON
    },
    fetchSermonCalls
  }
}

let broadcasts: MessageInstallProgress[]
function capture(): (p: MessageInstallProgress) => void {
  broadcasts = []
  return (p) => broadcasts.push(p)
}

beforeEach(() => {
  broadcasts = []
})

test('installCorpus() broadcasts downloading -> installing (per entry) -> done, and installs the index + sermons', async () => {
  const r = repo()
  const broadcast = capture()
  const source = fakeSource()
  const installer = createMessageInstaller(r, broadcast, { source, pause: noPause })

  installer.installCorpus()
  await vi.waitFor(() => expect(broadcasts.at(-1)?.phase).toBe('done'))

  expect(broadcasts.map((p) => p.phase)).toEqual(['downloading', 'installing', 'installing', 'done'])
  expect(source.fetchSermonCalls).toEqual(['a', 'b'])
  expect(r.count()).toBe(2)
  const msg = r.get('a')
  expect(msg?.paragraphs.length).toBeGreaterThan(0)
  expect(msg?.paragraphs).toEqual([
    { ord: 0, label: 'E-1', text: 'Let us pray.' },
    { ord: 1, label: '76', text: 'Now, the Rapture is made up of three things.' }
  ])
})

test('installCorpus() rejects a double-install while in flight', async () => {
  const r = repo()
  const broadcast = capture()
  let resolveIndex: (entries: SermonIndexEntry[]) => void
  const source: MessageSource = {
    fetchIndex: () =>
      new Promise((resolve) => {
        resolveIndex = resolve
      }),
    fetchSermon: async () => FIXTURE_SERMON
  }
  const fetchIndexSpy = vi.spyOn(source, 'fetchIndex')
  const installer = createMessageInstaller(r, broadcast, { source, pause: noPause })

  installer.installCorpus()
  installer.installCorpus() // should be a no-op: install already in flight

  expect(fetchIndexSpy).toHaveBeenCalledTimes(1)
  resolveIndex!(FIXTURE_INDEX)
  await vi.waitFor(() => expect(r.count()).toBe(2))
})

test('installCorpus() broadcasts an error phase instead of throwing when the index fetch fails', async () => {
  const r = repo()
  const broadcast = capture()
  const source: MessageSource = {
    fetchIndex: async () => {
      throw new Error('network down')
    },
    fetchSermon: async () => FIXTURE_SERMON
  }
  const installer = createMessageInstaller(r, broadcast, { source, pause: noPause })

  expect(() => installer.installCorpus()).not.toThrow()
  await vi.waitFor(() => expect(broadcasts.at(-1)?.phase).toBe('error'))

  expect(broadcasts.map((p) => p.phase)).toEqual(['downloading', 'error'])
  expect(r.count()).toBe(0)
})

test('installCorpus() files each tape whole, so a tape that fails leaves no row without text', async () => {
  const r = repo()
  const broadcast = capture()
  const source = fakeSource()
  source.fetchSermon = async (entry) => {
    if (entry.id === 'b') throw new Error('bad transcript')
    return FIXTURE_SERMON
  }
  const installer = createMessageInstaller(r, broadcast, { source, pause: noPause })

  installer.installCorpus()
  await vi.waitFor(() => expect(broadcasts.at(-1)?.phase).toBe('error'))

  expect(r.list().map((m) => m.id)).toEqual(['a'])
  expect(r.installedTapeIds()).toEqual(['a'])
  const last = broadcasts.at(-1)!
  expect(last.error).toBe('Tape 47-0412 could not be downloaded. Retry tries it again.')
})

test('installCorpus() tries a failed tape again before giving up on it', async () => {
  const r = repo()
  const broadcast = capture()
  const source = fakeSource()
  let calls = 0
  source.fetchSermon = async () => {
    calls++
    if (calls === 1) throw new Error('timed out')
    return FIXTURE_SERMON
  }
  const pause = vi.fn(noPause)
  const installer = createMessageInstaller(r, broadcast, { source, pause })

  installer.installCorpus()
  await vi.waitFor(() => expect(broadcasts.at(-1)?.phase).toBe('done'))

  expect(calls).toBe(3) // tape a twice, tape b once
  expect(r.installedTapeIds().sort()).toEqual(['a', 'b'])
})

test('installCorpus() run again skips tapes already in the library and counts on from them', async () => {
  const r = repo()
  r.installTape(FIXTURE_INDEX[0], FIXTURE_SERMON.paragraphs)
  const broadcast = capture()
  const source = fakeSource()
  const installer = createMessageInstaller(r, broadcast, { source, pause: noPause })

  installer.installCorpus()
  await vi.waitFor(() => expect(broadcasts.at(-1)?.phase).toBe('done'))

  expect(source.fetchSermonCalls).toEqual(['b'])
  expect(broadcasts).toEqual([
    { phase: 'downloading' },
    { phase: 'installing', count: 2, total: 2 },
    { phase: 'done' }
  ])
})

test('installCorpus() stops after five tapes fail in a row and says where', async () => {
  const r = repo()
  const broadcast = capture()
  const many: SermonIndexEntry[] = Array.from({ length: 8 }, (_, i) => ({
    id: `t${i}`, tapeNo: `50-010${i}`, title: `Tape ${i}`, date: '', durationS: 0
  }))
  const fetchSermon = vi.fn(async (): Promise<SermonPayload> => {
    throw new Error('offline')
  })
  const source: MessageSource = { fetchIndex: async () => many, fetchSermon }
  const installer = createMessageInstaller(r, broadcast, { source, pause: noPause })

  installer.installCorpus()
  await vi.waitFor(() => expect(broadcasts.at(-1)?.phase).toBe('error'))

  expect(fetchSermon).toHaveBeenCalledTimes(15) // five tapes, three tries each
  expect((broadcasts.at(-1)!).error).toBe(
    'The download stopped at tape 50-0104: offline. Retry picks up where it stopped.'
  )
  expect(r.count()).toBe(0)
})

test('installCorpus() tries the tape list again when a request blips', async () => {
  const r = repo()
  const broadcast = capture()
  const source = fakeSource()
  let calls = 0
  source.fetchIndex = async () => {
    if (++calls === 1) throw new Error('503')
    return FIXTURE_INDEX
  }
  const installer = createMessageInstaller(r, broadcast, { source, pause: noPause })
  installer.installCorpus()
  await vi.waitFor(() => expect(broadcasts.at(-1)?.phase).toBe('done'))
  expect(calls).toBe(2)
  expect(r.count()).toBe(2)
})

test('installCorpus() does not retry an unreadable tape, nor stop the install over it', async () => {
  const r = repo()
  const broadcast = capture()
  const many: SermonIndexEntry[] = Array.from({ length: 7 }, (_, i) => ({
    id: `t${i}`, tapeNo: `50-010${i}`, title: `Tape ${i}`, date: '', durationS: 0
  }))
  const fetchSermon = vi.fn(async (e: SermonIndexEntry): Promise<SermonPayload> => {
    if (e.id !== 't6') throw new TapeUnreadableError('could not be read')
    return FIXTURE_SERMON
  })
  const source: MessageSource = { fetchIndex: async () => many, fetchSermon }
  const installer = createMessageInstaller(r, broadcast, { source, pause: noPause })
  installer.installCorpus()
  await vi.waitFor(() => expect(broadcasts.at(-1)?.phase).toBe('error'))
  expect(fetchSermon).toHaveBeenCalledTimes(7) // once each, all seven reached
  expect(r.count()).toBe(1)
  expect((broadcasts.at(-1)!).error).toContain('and 3 more could not be downloaded')
})
