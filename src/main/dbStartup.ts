// Opening helm.db at launch, with a way out when it won't open (production review item 4).
//
// Before this, a damaged or unreadable helm.db threw inside app.whenReady: no window, no
// message, and Helm simply looked like it wouldn't start. Now the operator is told, and
// can restore the newest backup, start with an empty library, or quit. The file that
// wouldn't open is always kept in the backups folder, never deleted.

import {
  applyPendingRestore,
  backupBeforeUpdate,
  listBackups,
  restoreBackup,
  setAsideDamaged,
  type BackupPaths,
} from './dbBackup';
import type { BackupInfo } from '../shared/types';
import fs from 'node:fs';

export type OpenFailureChoice = 'restore' | 'fresh' | 'quit';

export interface OpenFailure {
  error: unknown;
  /** The newest backup Helm could restore, or null when there is none. */
  backup: BackupInfo | null;
  /** False when there is no file to set aside, so an empty library can't help. */
  canStartFresh: boolean;
}

export interface StartupDeps<Db> {
  paths: BackupPaths;
  version: string;
  open: (dbPath: string) => Db;
  ask: (failure: OpenFailure) => OpenFailureChoice;
  log?: (msg: string, err?: unknown) => void;
}

/** Returns the open database, or null when the operator chose to quit. */
export function openDbAtStartup<Db>(deps: StartupDeps<Db>): Db | null {
  const log = deps.log ?? ((m: string, e?: unknown) => console.error(m, e ?? ''));
  const p = deps.paths;

  // Neither of these may stop Helm opening: a failed copy is logged and start-up goes on.
  try {
    const restored = applyPendingRestore(p);
    if (restored) log(`[backup] restored ${restored}`);
  } catch (err) {
    log('[backup] pending restore failed', err);
  }
  let madeNow: string | null = null;
  try {
    madeNow = backupBeforeUpdate(p, deps.version);
    if (madeNow) log(`[backup] saved ${madeNow} before opening with ${deps.version}`);
  } catch (err) {
    log('[backup] copy before update failed', err);
  }

  // A backup that also fails to open is set aside like the first file, so each pass
  // offers the next older one, and the loop ends when they run out.
  // The copy just taken is of the very file being opened: no use if that file won't open.
  const tried = new Set<string>(madeNow ? [madeNow] : []);
  for (;;) {
    try {
      return deps.open(p.dbPath);
    } catch (error) {
      log('[db] could not open the library', error);
      const backup = listBackups(p.dir).find((b) => b.kind !== 'damaged' && !tried.has(b.file)) ?? null;
      const canStartFresh = fs.existsSync(p.dbPath);
      const choice = deps.ask({ error, backup: backup, canStartFresh });
      if (choice === 'restore' && backup) {
        // Offered once: if this copy won't open either, the next pass offers an older one.
        tried.add(backup.file);
        restoreBackup(p, backup.file, { currentIsDamaged: canStartFresh });
        continue;
      }
      if (choice === 'fresh' && canStartFresh) {
        setAsideDamaged(p);
        continue;
      }
      return null;
    }
  }
}
