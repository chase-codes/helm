import type Database from 'better-sqlite3'

// SQLite's data_version changes on every session save or schedule edit and ignores
// writes on this connection. Instead bump the affected revision in the transaction
// that changes the library. Both the writer and read-only worker see the same stamp.
// Older installs start at zero. A title update needn't evict the entire vocabulary.
export function messageRevision(
  db: Database.Database,
  kind: 'tapes' | 'paragraphs'
): { get: () => string; bump: () => void } {
  const key = 'messageRevision:' + kind
  const read = db.prepare('SELECT value_json FROM settings WHERE key = ?')
  const write = db.prepare(`
    INSERT INTO settings (key, value_json) VALUES (?, '1')
    ON CONFLICT(key) DO UPDATE SET value_json = value_json + 1
  `)
  return {
    get: () => (read.get(key) as { value_json: string } | undefined)?.value_json ?? '0',
    bump: () => {
      write.run(key)
    }
  }
}
