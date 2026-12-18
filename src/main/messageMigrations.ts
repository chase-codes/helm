// Startup clean-up for the Message library, run once per launch. Kept out of db.ts (which
// loads the native better-sqlite3 binary) so tests can run it on node:sqlite.
import { rmSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import type Database from 'better-sqlite3';

/** Helm used to download and play a tape's audio; it now only finds and shows quotes.
 * Deletes the audio files an older Helm downloaded and forgets where they were. Only a
 * `.m4a` directly inside `libraryDir` is ever deleted, whatever the stored path says.
 * Returns how many tapes were cleared; a library that never had audio is left untouched. */
export function forgetTapeAudio(
  db: Database.Database,
  libraryDir: string,
  remove: (path: string) => void = (path) => rmSync(path, { force: true })
): number {
  const cols = new Set((db.prepare('PRAGMA table_info(messages)').all() as { name: string }[]).map((c) => c.name));
  if (!cols.has('audio_path')) return 0;
  const rows = db.prepare('SELECT id, audio_path AS path FROM messages WHERE audio_path IS NOT NULL').all() as {
    id: string;
    path: string;
  }[];
  const forget = db.prepare('UPDATE messages SET audio_path = NULL WHERE id = ?');
  for (const { id, path } of rows) {
    if (extname(path).toLowerCase() === '.m4a' && resolve(dirname(path)) === resolve(libraryDir)) {
      try {
        remove(path);
      } catch (err) {
        console.error('[message] could not delete old tape audio', path, err);
      }
    }
    forget.run(id);
  }
  return rows.length;
}
