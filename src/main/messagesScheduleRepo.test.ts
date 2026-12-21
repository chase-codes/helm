import { beforeEach, expect, test } from 'vitest';
import type Database from 'better-sqlite3';
import { openTestDb } from './testDb';
import { createMessagesRepo } from './messagesRepo';
import { createMessagesScheduleRepo, type MessagesScheduleRepo } from './messagesScheduleRepo';

let db: Database.Database;
let repo: MessagesScheduleRepo;

beforeEach(() => {
  db = openTestDb();
  const messages = createMessagesRepo(db);
  messages.installIndex([{ id: 'rapture', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 }]);
  messages.installSermon('rapture', [
    { label: 'E-1', text: 'Let us pray.' },
    { label: '76', text: 'Now, the Rapture is made up of three things.' },
    { label: '77', text: 'A shout. A voice. A trump.' },
  ]);
  repo = createMessagesScheduleRepo(db);
});

test('add appends a quote with stable position ordering', () => {
  repo.add('rapture', 0);
  const list = repo.add('rapture', 1);
  expect(list).toHaveLength(2);
  expect(list.map((r) => r.label)).toEqual(['E-1', '76']);
  expect(list[0]).toMatchObject({ msgId: 'rapture', ord: 0, tapeNo: '65-1204', title: 'The Rapture' });
});

test('exact-duplicate add is a no-op', () => {
  repo.add('rapture', 0);
  const list = repo.add('rapture', 0);
  expect(list).toHaveLength(1);
});

test('a paragraph range survives reopening as one removable row with the tape’s actual labels', () => {
  const [saved] = repo.add('rapture', 0, null, { endOrd: 2 });
  const reopened = createMessagesScheduleRepo(db);
  expect(reopened.list()).toEqual([{
    id: saved.id, msgId: 'rapture', ord: 0, endOrd: 2, label: 'E-1–77',
    tapeNo: '65-1204', title: 'The Rapture', text: 'Let us pray.'
  }]);
  expect(reopened.removeMany([saved.id])).toEqual([]);
});

test('ranges dedupe by both endpoints and can share a start with a single paragraph', () => {
  repo.add('rapture', 0, null, { endOrd: 1 });
  repo.add('rapture', 0);
  repo.add('rapture', 0, null, { endOrd: 0 });
  repo.add('rapture', 0, null, { endOrd: 2 });
  repo.add('rapture', 0, null, { endOrd: 2 });
  const list = repo.add('rapture', 1, null, { endOrd: 2 });
  expect(list.map((q) => q.label)).toEqual(['E-1–76', 'E-1', 'E-1–77', '76–77']);
});

test('a malformed range never adds a stray single paragraph', () => {
  repo.add('rapture', 1, null, { endOrd: 0 });
  repo.add('rapture', 1, null, { endOrd: 1.5 });
  repo.add('rapture', 1, null, { endOrd: 3 });
  repo.add('rapture', 1, { from: 0, to: 0 }, { endOrd: 2 });
  expect(repo.list()).toEqual([]);
});

test('a range disappears if a re-import removes its end, without hiding the starting paragraph', () => {
  repo.add('rapture', 0, null, { endOrd: 2 });
  createMessagesRepo(db).installSermon('rapture', [{ label: 'E-1', text: 'Let us pray.' }]);
  expect(repo.list()).toEqual([]);
  expect(repo.add('rapture', 0).map((q) => q.label)).toEqual(['E-1']);
});

test('a repeat that is meant is added a second time, with its own id', () => {
  repo.add('rapture', 0);
  const list = repo.add('rapture', 0, null, { repeat: true });
  expect(list).toHaveLength(2);
  expect(list[0].id).not.toBe(list[1].id);
});

test('remove drops one row and leaves the rest in order', () => {
  repo.add('rapture', 0);
  const both = repo.add('rapture', 1);
  const after = repo.remove(both[0].id);
  expect(after).toHaveLength(1);
  expect(after[0].label).toBe('76');
});

test('removeMany drops a batch in one call', () => {
  repo.add('rapture', 0);
  const both = repo.add('rapture', 1);
  expect(repo.removeMany(both.map((r) => r.id))).toHaveLength(0);
});

test('removeMany ignores ids that are not in the schedule', () => {
  const one = repo.add('rapture', 0);
  expect(repo.removeMany([one[0].id, 'nope'])).toHaveLength(0);
});

test('removeMany with no ids is a no-op', () => {
  repo.add('rapture', 0);
  expect(repo.removeMany([])).toHaveLength(1);
});

test('list round-trips after reopening a repo on the same db handle', () => {
  repo.add('rapture', 0);
  const repo2 = createMessagesScheduleRepo(db);
  const list = repo2.list();
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ msgId: 'rapture', ord: 0 });
});

test('a part is filed with its quote and survives a reopen', () => {
  repo.add('rapture', 2, { from: 1, to: 2 });
  const list = createMessagesScheduleRepo(db).list();
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ msgId: 'rapture', ord: 2, label: '77', part: { from: 1, to: 2 } });
});

test('the same paragraph files once per distinct part', () => {
  repo.add('rapture', 2);
  repo.add('rapture', 2, { from: 0, to: 0 });
  repo.add('rapture', 2, { from: 0, to: 0 });
  const list = repo.add('rapture', 2);
  expect(list.map((r) => r.part ?? null)).toEqual([null, { from: 0, to: 0 }]);
});

test('a row carries the words it puts on screen', () => {
  repo.add('rapture', 2, { from: 1, to: 1 });
  const list = repo.add('rapture', 2);
  expect(list.map((r) => r.text)).toEqual(['A voice.', 'A shout. A voice. A trump.']);
});

test('a part that no longer fits the paragraph is clamped, and a malformed one is dropped', () => {
  repo.add('rapture', 2, { from: 1, to: 40 });
  expect(repo.add('rapture', 2, { from: 1, to: 99 })).toHaveLength(1);
  // @ts-expect-error: the part arrives over IPC and may be anything.
  const list = repo.add('rapture', 1, { from: 'x', to: 2 });
  expect(list.map((r) => r.part ?? null)).toEqual([{ from: 1, to: 2 }, null]);
});
