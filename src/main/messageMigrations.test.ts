import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { forgetTapeAudio } from './messageMigrations';
import { openTestDb } from './testDb';

const LIB = join('/data', 'library');

function dbWith(paths: (string | null)[]): ReturnType<typeof openTestDb> {
  const db = openTestDb();
  const insert = db.prepare('INSERT INTO messages (id, tape_no, title, installed_at, audio_path) VALUES (?, ?, ?, 0, ?)');
  paths.forEach((p, i) => insert.run(`t${i}`, `65-120${i}`, 'Tape', p));
  return db;
}

test('deletes the audio an older Helm downloaded and forgets it', () => {
  const db = dbWith([join(LIB, '65-1204.m4a'), null]);
  const remove = vi.fn();
  expect(forgetTapeAudio(db, LIB, remove)).toBe(1);
  expect(remove).toHaveBeenCalledWith(join(LIB, '65-1204.m4a'));
  expect(db.prepare('SELECT count(*) AS n FROM messages WHERE audio_path IS NOT NULL').get()).toEqual({ n: 0 });
  // Nothing left to do on the next launch.
  expect(forgetTapeAudio(db, LIB, remove)).toBe(0);
});

test('never deletes a file outside the library folder, or one that is not tape audio', () => {
  const db = dbWith([join('/home', 'me', 'song.m4a'), join(LIB, 'helm.db'), join(LIB, 'sub', 'a.m4a')]);
  const remove = vi.fn();
  expect(forgetTapeAudio(db, LIB, remove)).toBe(3);
  expect(remove).not.toHaveBeenCalled();
});

test('a file that will not delete does not stop the rest', () => {
  const db = dbWith([join(LIB, 'a.m4a'), join(LIB, 'b.m4a')]);
  const remove = vi.fn(() => {
    throw new Error('in use');
  });
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(forgetTapeAudio(db, LIB, remove)).toBe(2);
  expect(remove).toHaveBeenCalledTimes(2);
  quiet.mockRestore();
});
