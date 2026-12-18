import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  KEEP,
  applyPendingRestore,
  backupBeforeUpdate,
  backupLive,
  listBackups,
  localDay,
  requestRestore,
  resolveBackup,
  restoreBackup,
  setAsideDamaged,
  type BackupPaths,
} from './dbBackup';
import { openDbAtStartup, type OpenFailure } from './dbStartup';

let root: string;
let p: BackupPaths;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'helm-backup-'));
  p = { dbPath: path.join(root, 'helm.db'), dir: path.join(root, 'backups') };
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (f: string, s: string): void => fs.writeFileSync(f, s);
const read = (f: string): string => fs.readFileSync(f, 'utf8');
/** Stand-in for db.backup(): copies the live file's text. */
const copyLive = (dest: string): Promise<void> => Promise.resolve(fs.copyFileSync(p.dbPath, dest));
const day = (d: number): Date => new Date(2026, 11, d, 9, 0, 0);

describe('backupBeforeUpdate', () => {
  it('copies the database, with its WAL, on the first launch of a version', () => {
    write(p.dbPath, 'v1 data');
    write(`${p.dbPath}-wal`, 'wal pages');
    const made = backupBeforeUpdate(p, '0.9.1', day(18));
    expect(made).toBe('helm-update-0.9.1-2026-12-18.db');
    expect(read(path.join(p.dir, made!))).toBe('v1 data');
    expect(read(path.join(p.dir, `${made}-wal`))).toBe('wal pages');
  });

  it('does nothing on later launches of the same version', () => {
    write(p.dbPath, 'v1 data');
    backupBeforeUpdate(p, '0.9.1', day(18));
    expect(backupBeforeUpdate(p, '0.9.1', day(19))).toBeNull();
    expect(listBackups(p.dir)).toHaveLength(1);
  });

  it('has nothing to copy on a brand new install', () => {
    expect(backupBeforeUpdate(p, '0.9.1', day(18))).toBeNull();
    expect(listBackups(p.dir)).toEqual([]);
  });
});

describe('backupLive', () => {
  it('makes one daily copy per day', async () => {
    write(p.dbPath, 'songs');
    expect(await backupLive(p, 'daily', copyLive, day(18))).toBe('helm-daily-2026-12-18.db');
    expect(await backupLive(p, 'daily', copyLive, day(18))).toBeNull();
    expect(await backupLive(p, 'daily', copyLive, day(19))).toBe('helm-daily-2026-12-19.db');
  });

  it('keeps only the newest daily copies', async () => {
    write(p.dbPath, 'songs');
    for (let d = 1; d <= KEEP.daily + 3; d++) {
      await backupLive(p, 'daily', copyLive, day(d));
      // mtime orders the list; make each copy newer than the last.
      const f = path.join(p.dir, `helm-daily-${localDay(day(d))}.db`);
      fs.utimesSync(f, day(d), day(d));
    }
    const kept = listBackups(p.dir).map((b) => b.label);
    expect(kept).toHaveLength(KEEP.daily);
    expect(kept[0]).toBe(localDay(day(KEEP.daily + 3)));
  });

  it('leaves no half-written copy when the copy fails', async () => {
    write(p.dbPath, 'songs');
    const failing = (dest: string): Promise<void> => {
      write(dest, 'half');
      return Promise.reject(new Error('disk full'));
    };
    await expect(backupLive(p, 'manual', failing, day(18))).rejects.toThrow('disk full');
    expect(fs.readdirSync(p.dir)).toEqual([]);
  });
});

describe('restore', () => {
  it('puts a backup in place and keeps what was in use', async () => {
    write(p.dbPath, 'old songs');
    const made = await backupLive(p, 'manual', copyLive, day(18));
    write(p.dbPath, 'songs after a bad delete');
    write(`${p.dbPath}-wal`, 'stale wal');
    restoreBackup(p, made!, {}, day(19));
    expect(read(p.dbPath)).toBe('old songs');
    expect(fs.existsSync(`${p.dbPath}-wal`)).toBe(false);
    const kept = listBackups(p.dir).find((b) => b.kind === 'restore')!;
    expect(read(path.join(p.dir, kept.file))).toBe('songs after a bad delete');
  });

  it('refuses a file that is not a listed backup', () => {
    write(p.dbPath, 'x');
    fs.mkdirSync(p.dir);
    expect(resolveBackup(p.dir, '../helm.db')).toBeNull();
    expect(() => restoreBackup(p, '../helm.db')).toThrow();
    expect(() => requestRestore(p, 'helm-daily-nope.db')).toThrow();
  });

  it('runs a restore asked for from Settings on the next launch', async () => {
    write(p.dbPath, 'old songs');
    const made = await backupLive(p, 'manual', copyLive, day(18));
    write(p.dbPath, 'new songs');
    requestRestore(p, made!);
    expect(applyPendingRestore(p, day(19))).toBe(made);
    expect(read(p.dbPath)).toBe('old songs');
    expect(applyPendingRestore(p, day(19))).toBeNull();
  });

  it('moves a damaged file aside rather than deleting it', () => {
    write(p.dbPath, 'garbage');
    const name = setAsideDamaged(p, day(18));
    expect(fs.existsSync(p.dbPath)).toBe(false);
    expect(read(path.join(p.dir, name))).toBe('garbage');
  });
});

describe('openDbAtStartup', () => {
  // A database "opens" unless its text says BROKEN.
  const open = (f: string): string => {
    const s = fs.existsSync(f) ? read(f) : '';
    if (s.includes('BROKEN')) throw new Error('file is not a database');
    if (!fs.existsSync(f)) write(f, '');
    return s;
  };
  const quiet = (): void => {};

  it('opens a healthy database without asking', () => {
    write(p.dbPath, 'songs');
    const asked: OpenFailure[] = [];
    const db = openDbAtStartup({ paths: p, version: '1', open, ask: (f) => (asked.push(f), 'quit'), log: quiet });
    expect(db).toBe('songs');
    expect(asked).toEqual([]);
  });

  it('restores the newest backup when the operator picks it', async () => {
    write(p.dbPath, 'good songs');
    backupBeforeUpdate(p, '1', day(17));
    write(p.dbPath, 'BROKEN');
    const asked: OpenFailure[] = [];
    const db = openDbAtStartup({ paths: p, version: '1', open, ask: (f) => (asked.push(f), 'restore'), log: quiet });
    expect(db).toBe('good songs');
    expect(asked[0].backup?.kind).toBe('update');
    expect(listBackups(p.dir).some((b) => b.kind === 'damaged')).toBe(true);
  });

  it('offers an older backup when the newest one is damaged too', async () => {
    write(p.dbPath, 'oldest good');
    await backupLive(p, 'daily', copyLive, day(16));
    fs.utimesSync(path.join(p.dir, 'helm-daily-2026-12-16.db'), day(16), day(16));
    write(p.dbPath, 'BROKEN copy');
    await backupLive(p, 'daily', copyLive, day(17));
    fs.utimesSync(path.join(p.dir, 'helm-daily-2026-12-17.db'), day(17), day(17));
    write(p.dbPath, 'BROKEN');
    const offered: string[] = [];
    const db = openDbAtStartup({
      paths: p, version: '1', open, log: quiet,
      ask: (f) => (offered.push(f.backup?.file ?? 'none'), 'restore'),
    });
    expect(offered).toEqual(['helm-daily-2026-12-17.db', 'helm-daily-2026-12-16.db']);
    expect(db).toBe('oldest good');
  });

  it('starts with an empty library and keeps the damaged file', () => {
    write(p.dbPath, 'BROKEN');
    const db = openDbAtStartup({ paths: p, version: '1', open, ask: () => 'fresh', log: quiet });
    expect(db).toBe('');
    expect(listBackups(p.dir).filter((b) => b.kind === 'damaged')).toHaveLength(1);
  });

  it('returns null when the operator quits, and leaves the file alone', () => {
    write(p.dbPath, 'BROKEN');
    expect(openDbAtStartup({ paths: p, version: '1', open, ask: () => 'quit', log: quiet })).toBeNull();
    expect(read(p.dbPath)).toBe('BROKEN');
  });

  it('applies a pending restore before opening', async () => {
    write(p.dbPath, 'old songs');
    const made = await backupLive(p, 'manual', copyLive, day(18));
    write(p.dbPath, 'new songs');
    requestRestore(p, made!);
    expect(openDbAtStartup({ paths: p, version: '1', open, ask: () => 'quit', log: quiet })).toBe('old songs');
  });
});
