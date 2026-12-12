import type Database from 'better-sqlite3';
import { randomUUID } from 'crypto';
import type { CreatedSlide, MediaItem } from '../shared/types';

export type { MediaItem };

export interface MediaRepo {
  list(): MediaItem[];
  add(item: Omit<MediaItem, 'id' | 'createdAt'>): MediaItem;
  remove(id: string): MediaItem[];
  get(id: string): MediaItem | null;
  /** Replace a `created` item's slides. */
  setCreated(id: string, slides: CreatedSlide[]): MediaItem | null;
}

interface Row {
  id: string;
  type: string;
  title: string;
  file_path: string | null;
  slides_json: string;
  created_at: number;
}

function toItem(r: Row): MediaItem {
  // A `created` item keeps its slides (objects, not image paths) in the same column.
  if (r.type === 'created') {
    return {
      id: r.id,
      type: 'created',
      title: r.title,
      filePath: null,
      slides: [],
      createdAt: r.created_at,
      created: JSON.parse(r.slides_json) as CreatedSlide[]
    };
  }
  return {
    id: r.id,
    type: r.type as MediaItem['type'],
    title: r.title,
    filePath: r.file_path,
    slides: JSON.parse(r.slides_json) as string[],
    createdAt: r.created_at
  };
}

export function createMediaRepo(db: Database.Database, nowFn?: () => number): MediaRepo {
  const now = nowFn ?? (() => Date.now());

  // Order by created_at DESC (most recently added first), tie-broken by
  // rowid DESC so items added within the same millisecond still list in
  // reverse-insertion order deterministically.
  const selectAll = db.prepare('SELECT * FROM media_items ORDER BY created_at DESC, rowid DESC');
  const selectOne = db.prepare('SELECT * FROM media_items WHERE id = ?');
  const insert = db.prepare(
    'INSERT INTO media_items (id, type, title, file_path, slides_json, created_at) VALUES (?,?,?,?,?,?)'
  );
  const del = db.prepare('DELETE FROM media_items WHERE id = ?');
  const setSlides = db.prepare('UPDATE media_items SET slides_json = ? WHERE id = ?');

  const list = (): MediaItem[] => (selectAll.all() as Row[]).map(toItem);

  return {
    list,
    add(item) {
      const id = randomUUID();
      const createdAt = now();
      const stored = item.type === 'created' ? (item.created ?? []) : item.slides;
      insert.run(id, item.type, item.title, item.filePath, JSON.stringify(stored), createdAt);
      return { id, ...item, createdAt };
    },
    remove(id) {
      del.run(id);
      return list();
    },
    setCreated(id, slides) {
      setSlides.run(JSON.stringify(slides), id);
      const row = selectOne.get(id) as Row | undefined;
      return row ? toItem(row) : null;
    },
    get(id) {
      const row = selectOne.get(id) as Row | undefined;
      return row ? toItem(row) : null;
    }
  };
}
