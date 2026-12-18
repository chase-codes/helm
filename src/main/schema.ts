// SQLite schema, kept in its own dependency-free module (no better-sqlite3 import)
// so tests can apply it via node:sqlite without transitively loading the native
// better-sqlite3 binary. See testDb.ts for why that matters (ABI dance avoidance).
// Single source of truth for song_fts column order — songsRepo's bm25() weights are
// positional, so the DDL and the weight table must agree; both derive from this list.
export const SONG_FTS_COLUMNS = ['title', 'author', 'lyrics'] as const;
// verse_fts column order — biblesRepo's INSERT is positional against this list.
export const VERSE_FTS_COLUMNS = ['version_id', 'book', 'chapter', 'verse', 'text'] as const;
// Columns added to `songs` after it first shipped. Single source of truth for both the
// fresh-DB CREATE TABLE below and the ALTER TABLE upgrade in songMigrations.ts, so a
// fresh install and an upgraded one end up with the same columns.
export const SONG_ADDED_COLUMNS: readonly { column: string; ddl: string }[] = [
  { column: 'music_key', ddl: "TEXT NOT NULL DEFAULT ''" },
  // Song keys (docs/superpowers/specs/2026-11-17-song-keys-design.md, Phase 1a).
  { column: 'music_key_source', ddl: "TEXT NOT NULL DEFAULT ''" },
  { column: 'key_skipped_at', ddl: 'INTEGER' },
  { column: 'ccli_no', ddl: "TEXT NOT NULL DEFAULT ''" },
  { column: 'last_live_at', ddl: 'INTEGER' },
  { column: 'live_days', ddl: 'INTEGER NOT NULL DEFAULT 0' },
];

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  sections_json TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'local',
  created_at INTEGER NOT NULL,
${SONG_ADDED_COLUMNS.map((c) => `  ${c.column} ${c.ddl}`).join(',\n')}
);
CREATE VIRTUAL TABLE IF NOT EXISTS song_fts USING fts5(
  ${SONG_FTS_COLUMNS.join(', ')}, tokenize='unicode61 remove_diacritics 2'
);
CREATE VIRTUAL TABLE IF NOT EXISTS song_vocab USING fts5vocab(song_fts, 'row');
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bible_versions (
  id TEXT PRIMARY KEY, abbr TEXT NOT NULL, name TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en', installed_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS verses (
  version_id TEXT NOT NULL, book TEXT NOT NULL, chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (version_id, book, chapter, verse)
);
CREATE INDEX IF NOT EXISTS idx_verses_chapter ON verses (book, chapter, version_id);
CREATE VIRTUAL TABLE IF NOT EXISTS verse_fts USING fts5(
  version_id UNINDEXED, book UNINDEXED, chapter UNINDEXED, verse UNINDEXED, text,
  tokenize='unicode61 remove_diacritics 2'
);
CREATE VIRTUAL TABLE IF NOT EXISTS verse_vocab USING fts5vocab(verse_fts, 'row');
CREATE TABLE IF NOT EXISTS services (id TEXT PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS service_items (
  id TEXT PRIMARY KEY, service_id TEXT NOT NULL, kind TEXT NOT NULL,
  ref_json TEXT NOT NULL, position INTEGER NOT NULL
);
-- audio_path and audio_url are unused: Helm no longer plays tapes. They stay so a library
-- opened by this Helm still opens in an older one.
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, tape_no TEXT NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL DEFAULT '',
  duration_s INTEGER NOT NULL DEFAULT 0, audio_path TEXT, audio_url TEXT,
  source TEXT NOT NULL DEFAULT 'vgr', installed_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS paragraphs (
  message_id TEXT NOT NULL, ord INTEGER NOT NULL, label TEXT NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (message_id, ord)
);
CREATE VIRTUAL TABLE IF NOT EXISTS paragraph_fts USING fts5(
  text, tokenize='unicode61 remove_diacritics 2'
);
CREATE VIRTUAL TABLE IF NOT EXISTS paragraph_vocab USING fts5vocab(paragraph_fts, 'row');
DROP TABLE IF EXISTS paragraph_timings;
CREATE TABLE IF NOT EXISTS pre_cards (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS media_items (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  file_path TEXT,
  slides_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);
`;
