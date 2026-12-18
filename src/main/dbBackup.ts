// Copies of helm.db, so a damaged file or a bad update never costs a church its library
// (production review item 4).
//
// Kinds of copy, each kept to its own count:
// - daily:   one a day, taken in the background after Helm opens (SQLite's online backup).
// - update:  taken before the database is opened by a new version of Helm, so a schema
//            change can always be walked back. A plain file copy: nothing has it open yet.
// - manual:  Settings → Backups → Back up now.
// - restore: what was in use just before a restore, so a restore can itself be undone.
// - damaged: a file Helm could not open, moved aside rather than deleted.
//
// Everything here is file work with no database handle, except the daily copy, which is
// given a `copyLive` that runs better-sqlite3's db.backup().

import fs from 'node:fs';
import path from 'node:path';
import type { BackupInfo, BackupKind } from '../shared/types';

export const KEEP: Record<BackupKind, number> = { daily: 5, update: 2, manual: 3, restore: 2, damaged: 2 };
const KINDS = Object.keys(KEEP) as BackupKind[];
const STATE_FILE = 'state.json';
const PENDING_RESTORE = 'restore-pending.json';
const SIDECARS = ['-wal', '-shm'] as const;

export interface BackupPaths {
  /** The live database, e.g. <userData>/helm.db */
  dbPath: string;
  /** Where copies live, e.g. <userData>/backups */
  dir: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');
/** Local calendar day, e.g. 2026-12-18. */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Local time to the second, safe in a file name, e.g. 2026-12-18_17-42-05. */
function localStamp(d: Date): string {
  return `${localDay(d)}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

const NAME_RE = /^helm-(daily|update|manual|restore|damaged)-(.+)\.db$/;

export function listBackups(dir: string): BackupInfo[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out: BackupInfo[] = [];
  for (const file of names) {
    const m = NAME_RE.exec(file);
    if (!m) continue;
    try {
      const st = fs.statSync(path.join(dir, file));
      let bytes = st.size;
      for (const s of SIDECARS) {
        try { bytes += fs.statSync(path.join(dir, file + s)).size; } catch { /* none */ }
      }
      out.push({ file, kind: m[1] as BackupKind, label: m[2], at: st.mtimeMs, bytes });
    } catch {
      /* vanished between readdir and stat */
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

function removeWithSidecars(file: string): void {
  for (const f of [file, ...SIDECARS.map((s) => file + s)]) fs.rmSync(f, { force: true });
}

/** Drop the oldest copies of each kind beyond its KEEP count. */
export function prune(dir: string): void {
  const all = listBackups(dir);
  for (const kind of KINDS) {
    for (const b of all.filter((x) => x.kind === kind).slice(KEEP[kind])) removeWithSidecars(path.join(dir, b.file));
  }
}

/** File copy of a closed database, with its WAL if the last run left one. Written under a
 *  temporary name first, so a copy cut short by a full disk is never listed. */
function copyClosed(dbPath: string, dest: string): void {
  const tmp = `${dest}.partial`;
  fs.copyFileSync(dbPath, tmp);
  const wal = `${dbPath}-wal`;
  if (fs.existsSync(wal)) fs.copyFileSync(wal, `${dest}-wal`);
  fs.renameSync(tmp, dest);
}

function readState(dir: string): { lastVersion?: string } {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, STATE_FILE), 'utf8')) as { lastVersion?: string };
  } catch {
    return {};
  }
}
function writeState(dir: string, state: { lastVersion?: string }): void {
  fs.writeFileSync(path.join(dir, STATE_FILE), JSON.stringify(state));
}

/** Before the database is opened: copy it if this is the first launch of a new version
 *  (or the first launch with backups at all). Returns the copy's name, if one was made. */
export function backupBeforeUpdate(p: BackupPaths, version: string, now = new Date()): string | null {
  fs.mkdirSync(p.dir, { recursive: true });
  const state = readState(p.dir);
  if (state.lastVersion === version) return null;
  let made: string | null = null;
  if (fs.existsSync(p.dbPath)) {
    made = `helm-update-${version}-${localDay(now)}.db`;
    copyClosed(p.dbPath, path.join(p.dir, made));
    prune(p.dir);
  }
  writeState(p.dir, { ...state, lastVersion: version });
  return made;
}

/** Copy the open database with `copyLive` (SQLite's online backup), unless `kind` is
 *  daily and today already has one. Returns the copy's name, or null when skipped. */
export async function backupLive(
  p: BackupPaths,
  kind: 'daily' | 'manual',
  copyLive: (dest: string) => Promise<unknown>,
  now = new Date(),
): Promise<string | null> {
  fs.mkdirSync(p.dir, { recursive: true });
  const name = kind === 'daily' ? `helm-daily-${localDay(now)}.db` : `helm-manual-${localStamp(now)}.db`;
  const dest = path.join(p.dir, name);
  if (kind === 'daily' && fs.existsSync(dest)) return null;
  const tmp = `${dest}.partial`;
  try {
    await copyLive(tmp);
    fs.renameSync(tmp, dest);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
  prune(p.dir);
  return name;
}

/** Move a database Helm could not open into the backups folder, out of the way. */
export function setAsideDamaged(p: BackupPaths, now = new Date()): string {
  fs.mkdirSync(p.dir, { recursive: true });
  const name = `helm-damaged-${localStamp(now)}.db`;
  const dest = path.join(p.dir, name);
  fs.renameSync(p.dbPath, dest);
  for (const s of SIDECARS) {
    if (fs.existsSync(p.dbPath + s)) fs.renameSync(p.dbPath + s, dest + s);
  }
  prune(p.dir);
  return name;
}

/** Only a file that listBackups() would show, so a renderer can't name any other path. */
export function resolveBackup(dir: string, file: string): string | null {
  return listBackups(dir).some((b) => b.file === file) ? path.join(dir, file) : null;
}

/** Put a backup in place of the database. The database must be closed. What was in use
 *  is kept as a `restore` copy first (or as `damaged`, when it couldn't be opened). */
export function restoreBackup(p: BackupPaths, file: string, opts: { currentIsDamaged?: boolean } = {}, now = new Date()): void {
  const src = resolveBackup(p.dir, file);
  if (!src) throw new Error(`No backup named ${file}`);
  if (fs.existsSync(p.dbPath)) {
    if (opts.currentIsDamaged) setAsideDamaged(p, now);
    else {
      const dest = path.join(p.dir, `helm-restore-${localStamp(now)}.db`);
      fs.renameSync(p.dbPath, dest);
      for (const s of SIDECARS) if (fs.existsSync(p.dbPath + s)) fs.renameSync(p.dbPath + s, dest + s);
    }
  }
  for (const s of SIDECARS) fs.rmSync(p.dbPath + s, { force: true });
  fs.copyFileSync(src, p.dbPath);
  if (fs.existsSync(`${src}-wal`)) fs.copyFileSync(`${src}-wal`, `${p.dbPath}-wal`);
  prune(p.dir);
}

/** A restore asked for from Settings happens on the next launch, before the database is
 *  open, so nothing is holding the file. */
export function requestRestore(p: BackupPaths, file: string): void {
  if (!resolveBackup(p.dir, file)) throw new Error(`No backup named ${file}`);
  fs.writeFileSync(path.join(p.dir, PENDING_RESTORE), JSON.stringify({ file }));
}

/** Run a pending restore, if any. Returns the backup restored, or null. */
export function applyPendingRestore(p: BackupPaths, now = new Date()): string | null {
  const marker = path.join(p.dir, PENDING_RESTORE);
  let file: string;
  try {
    file = (JSON.parse(fs.readFileSync(marker, 'utf8')) as { file: string }).file;
  } catch {
    return null;
  }
  fs.rmSync(marker, { force: true });
  restoreBackup(p, file, {}, now);
  return file;
}
