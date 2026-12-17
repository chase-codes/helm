import { randomUUID } from 'crypto';
import { copyFile, mkdir, unlink } from 'fs/promises';
import { extname, join } from 'path';
import type { SettingsRepo } from './settingsRepo';
import { LOOK_PICTURE, sanitizeScreenLook, type ScreenLook } from '../shared/screenLook';

export const SCREEN_LOOK_KEY = 'screenLook';
export const LOOK_PICTURE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];

export interface ScreenLookStore {
  get(): ScreenLook;
  /** Saves the operator's choices and tells every window. The picture itself only ever
   *  changes through `importPicture`, so a renderer cannot point the look at another file. */
  set(next: unknown): ScreenLook;
  /** Asks for a picture, copies it into the library and makes it the background. A
   *  cancelled dialog changes nothing. */
  importPicture(): Promise<ScreenLook>;
}

export interface ScreenLookOptions {
  /** The file dialog: resolves the picked absolute path, or null when cancelled. */
  pickPicture: () => Promise<string | null>;
  onChange?: (look: ScreenLook) => void;
  copy?: (from: string, to: string) => Promise<void>;
  remove?: (abs: string) => Promise<void>;
}

export function createScreenLookStore(settings: SettingsRepo, libRoot: string, options: ScreenLookOptions): ScreenLookStore {
  const copy = options.copy ?? (async (from, to) => {
    await mkdir(join(libRoot, 'look'), { recursive: true });
    await copyFile(from, to);
  });
  const remove = options.remove ?? ((abs) => unlink(abs));
  const get = (): ScreenLook => sanitizeScreenLook(settings.get<unknown>(SCREEN_LOOK_KEY, null));
  const save = (look: ScreenLook): ScreenLook => {
    settings.set(SCREEN_LOOK_KEY, look);
    options.onChange?.(look);
    return look;
  };

  return {
    get,
    set(next) {
      const o = (typeof next === 'object' && next !== null ? next : {}) as Record<string, unknown>;
      return save(sanitizeScreenLook({ ...o, picture: get().picture }));
    },
    async importPicture() {
      const picked = await options.pickPicture();
      if (!picked) return get();
      const ext = extname(picked).toLowerCase().replace('.', '');
      if (!LOOK_PICTURE_EXTENSIONS.includes(ext)) return get();
      const rel = `look/${randomUUID()}.${ext}`;
      await copy(picked, join(libRoot, rel));
      const before = get();
      const look = save(sanitizeScreenLook({ ...before, background: LOOK_PICTURE, picture: rel }));
      // The old picture is no longer reachable from any setting. Best effort: a file that
      // will not delete is only wasted disk, never a reason to fail the import.
      if (before.picture && before.picture !== rel) await remove(join(libRoot, before.picture)).catch(() => {});
      return look;
    }
  };
}
