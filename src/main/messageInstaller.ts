import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MessagesRepo, SermonIndexEntry } from './messagesRepo'
import { createMessageSource, TapeUnreadableError, type MessageSource, type SermonPayload } from './messageSource'
import type { AudioDownloadProgress, MessageInstallProgress } from '../shared/types'

export interface MessageInstaller {
  installCorpus(): void
  downloadAudio(id: string): void
}

// A single broadcast callback carries both progress shapes — MessageInstallProgress for the
// corpus install, AudioDownloadProgress (identified by its `msgId` field) for per-tape audio
// downloads — mirroring the one-broadcast-per-installer shape of bibleInstaller.
export type MessageInstallerBroadcast = (p: MessageInstallProgress | AudioDownloadProgress) => void

// Injected so the installer's control flow (in-flight guards, progress phases, error handling)
// can be unit-tested with fakes — no real network fetch or Electron `app` required. Production
// callers rely on the defaults below.
export interface MessageInstallerDeps {
  source: MessageSource
  writeAudio: (tapeNo: string, bytes: ArrayBuffer) => Promise<string>
  /** Waits between requests, so the install stays a polite guest on the source's servers. */
  pause: (ms: number) => Promise<void>
}

/** Pause between tapes. */
const TAPE_PAUSE_MS = 150
/** A failed tape is tried this many times in all, waiting longer each time. */
const TAPE_ATTEMPTS = 3
const RETRY_PAUSE_MS = 2000
/** This many tapes failing in a row means the connection or the site is down: stop. */
const MAX_FAILURES_IN_A_ROW = 5

function libraryDir(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { app } = require('electron') as typeof import('electron')
  return join(app.getPath('userData'), 'library')
}

async function defaultWriteAudio(tapeNo: string, bytes: ArrayBuffer): Promise<string> {
  const dir = libraryDir()
  await mkdir(dir, { recursive: true })
  const path = join(dir, `${tapeNo}.m4a`)
  await writeFile(path, Buffer.from(bytes))
  return path
}

const defaultDeps: MessageInstallerDeps = {
  source: createMessageSource(),
  writeAudio: defaultWriteAudio,
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
}

export function createMessageInstaller(
  repo: MessagesRepo,
  broadcast: MessageInstallerBroadcast,
  deps: Partial<MessageInstallerDeps> = {}
): MessageInstaller {
  const { source, writeAudio, pause } = { ...defaultDeps, ...deps }
  let corpusInFlight = false
  const audioInFlight = new Set<string>()

  const message = (err: unknown): string => (err instanceof Error ? err.message : String(err))

  // A dropped connection or a busy server is worth another try; a PDF that would not read
  // is not (the same bytes come back), so it fails at once.
  async function withRetry<T>(get: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await get()
      } catch (err) {
        if (err instanceof TapeUnreadableError || attempt >= TAPE_ATTEMPTS) throw err
        await pause(RETRY_PAUSE_MS * attempt)
      }
    }
  }
  const fetchWithRetry = (entry: SermonIndexEntry): Promise<SermonPayload> => withRetry(() => source.fetchSermon(entry))

  // Each tape is filed whole (its row and its paragraphs in one transaction) as soon as it is
  // read, and a tape whose text is already in the library is skipped. So the install can be
  // interrupted at any point (quit, lost connection, a failed tape) without leaving a tape
  // with no text behind, and running it again picks up where it stopped.
  function installCorpus(): void {
    if (corpusInFlight) return
    corpusInFlight = true
    void (async () => {
      try {
        broadcast({ phase: 'downloading' })
        // The list is many requests (one a year): one that blips must not stop the install.
        const index = await withRetry(() => source.fetchIndex())
        const have = new Set(repo.installedTapeIds())
        const todo = index.filter((e) => !have.has(e.id))
        const total = index.length
        let count = total - todo.length
        const failed: string[] = []
        let failuresInARow = 0
        for (const entry of todo) {
          count++
          broadcast({ phase: 'installing', count, total })
          try {
            const payload = await fetchWithRetry(entry)
            repo.installTape(entry, payload.paragraphs, payload.timing)
            failuresInARow = 0
          } catch (err) {
            failed.push(entry.tapeNo)
            // An unreadable tape says nothing about the connection: it is listed at the
            // end, and never counts toward stopping the install.
            if (!(err instanceof TapeUnreadableError) && ++failuresInARow >= MAX_FAILURES_IN_A_ROW) {
              throw new Error(`The download stopped at tape ${entry.tapeNo}: ${message(err)}. Retry picks up where it stopped.`)
            }
          }
          await pause(TAPE_PAUSE_MS)
        }
        if (failed.length > 0) {
          const names = failed.length <= 3 ? failed.join(', ') : `${failed.slice(0, 3).join(', ')} and ${failed.length - 3} more`
          throw new Error(`${failed.length === 1 ? 'Tape' : 'Tapes'} ${names} could not be downloaded. Retry tries ${failed.length === 1 ? 'it' : 'them'} again.`)
        }
        broadcast({ phase: 'done' })
      } catch (err) {
        broadcast({ phase: 'error', error: message(err) })
      } finally {
        corpusInFlight = false
      }
    })()
  }

  function downloadAudio(id: string): void {
    if (audioInFlight.has(id)) return
    audioInFlight.add(id)
    void (async () => {
      try {
        broadcast({ msgId: id, phase: 'downloading' })
        const entry = repo.list().find((m) => m.id === id)
        if (!entry) {
          throw new Error(`downloadAudio: unknown message id "${id}"`)
        }
        const url = repo.audioUrl(id) ?? (await source.audioUrl(entry))
        const res = await fetch(url)
        if (!res.ok) {
          throw new Error(`downloadAudio: failed to fetch audio (${res.status})`)
        }
        const bytes = await res.arrayBuffer()
        const path = await writeAudio(entry.tapeNo, bytes)
        repo.setAudioPath(id, path)
        broadcast({ msgId: id, phase: 'done' })
      } catch (err) {
        broadcast({
          msgId: id,
          phase: 'error',
          error: err instanceof Error ? err.message : String(err)
        })
      } finally {
        audioInFlight.delete(id)
      }
    })()
  }

  return { installCorpus, downloadAudio }
}
