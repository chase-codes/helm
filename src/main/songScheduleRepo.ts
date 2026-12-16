import type Database from 'better-sqlite3';
import type { SongScheduleItem } from '../shared/types';
import { createServiceItemsStore } from './serviceItemsStore';

export interface SongScheduleRepo {
  list(): SongScheduleItem[];
  add(songId: string): SongScheduleItem[];
  removeMany(ids: string[]): SongScheduleItem[];
  /** Moves one row to `index` in the schedule (clamped). Order only. */
  move(id: string, index: number): SongScheduleItem[];
}

interface RefJson { songId: string }

/**
 * This Sunday's songs: the 'song' kind of the default service (see serviceItemsStore).
 * A row only points at a song, so deleting the song from the library drops it from the
 * schedule on the next read, the same way messagesScheduleRepo drops a missing paragraph.
 * A song appears once: adding it again is a no-op.
 */
export function createSongScheduleRepo(db: Database.Database): SongScheduleRepo {
  const store = createServiceItemsStore(db, 'song');
  const songExists = db.prepare('SELECT 1 FROM songs WHERE id = ?');

  const list = (): SongScheduleItem[] =>
    store.listRows().flatMap((row) => {
      const ref = JSON.parse(row.ref_json) as RefJson;
      return songExists.get(ref.songId) ? [{ id: row.id, songId: ref.songId }] : [];
    });

  return {
    list,
    add(songId) {
      if (songExists.get(songId)) {
        store.addRow(JSON.stringify({ songId }), (existing) => (JSON.parse(existing) as RefJson).songId === songId);
      }
      return list();
    },
    removeMany(ids) {
      store.removeMany(ids);
      return list();
    },
    move(id, index) {
      // `index` counts visible rows; a row whose song is gone holds no visible slot, so
      // translate through the visible list to the store's own index.
      const visible = list();
      const target = visible[Math.max(0, Math.min(visible.length - 1, index))];
      if (target) {
        const all = store.listRows().map((r) => r.id);
        store.move(id, all.indexOf(target.id));
      }
      return list();
    }
  };
}
