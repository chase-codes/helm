import { beforeEach, expect, test } from 'vitest';
import type Database from 'better-sqlite3';
import { openTestDb } from './testDb';
import { createSongsRepo, type SongsRepo } from './songsRepo';
import { createScheduleRepo } from './scheduleRepo';
import { createSongScheduleRepo, type SongScheduleRepo } from './songScheduleRepo';

let db: Database.Database;
let songs: SongsRepo;
let repo: SongScheduleRepo;
let a: string;
let b: string;
let c: string;

const add = (title: string): string =>
  songs.add({ title, text: 'la la' }).id;
const order = (): string[] => repo.list().map((r) => r.songId);

beforeEach(() => {
  db = openTestDb();
  songs = createSongsRepo(db);
  repo = createSongScheduleRepo(db);
  a = add('Alpha');
  b = add('Bravo');
  c = add('Charlie');
});

test('add appends in order and a song appears once', () => {
  repo.add(a);
  repo.add(b);
  expect(repo.add(a).map((r) => r.songId)).toEqual([a, b]);
});

test('adding a song that is not in the library is a no-op', () => {
  expect(repo.add('nope')).toEqual([]);
});

test('removeMany drops the batch and keeps the rest in order', () => {
  repo.add(a);
  repo.add(b);
  const all = repo.add(c);
  expect(repo.removeMany([all[0].id, all[2].id]).map((r) => r.songId)).toEqual([b]);
});

test('move reorders, clamps, and leaves other kinds where they were', () => {
  const scripture = createScheduleRepo(db);
  repo.add(a);
  scripture.add({ book: 'John', ch: 3, from: 16, to: 16 });
  repo.add(b);
  const all = repo.add(c);
  repo.move(all[2].id, 0);
  expect(order()).toEqual([c, a, b]);
  repo.move(all[2].id, 99);
  expect(order()).toEqual([a, b, c]);
  repo.move(all[0].id, 1);
  expect(order()).toEqual([b, a, c]);
  expect(scripture.list()).toHaveLength(1);
});

test('a song deleted from the library drops out of the schedule', () => {
  repo.add(a);
  repo.add(b);
  const all = repo.add(c);
  songs.remove(b);
  expect(order()).toEqual([a, c]);
  // Moving counts the rows the operator can see.
  repo.move(all[2].id, 0);
  expect(order()).toEqual([c, a]);
});
