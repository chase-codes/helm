import { beforeEach, describe, expect, it, vi } from 'vitest';
import type Database from 'better-sqlite3';
import { openTestDb } from './testDb';
import { createMessagesRepo } from './messagesRepo';
import { createCoverage, type Coverage } from './messageCoverage';

let db: Database.Database;
let cover: Coverage;
/** Rowid of the paragraph at `ord` (paragraphs are filed in order from rowid 1). */
const rowid = (ord: number): number => ord + 1;

const install = (planted: Record<number, string>, n = 400): void => {
  const repo = createMessagesRepo(db);
  repo.installIndex([{ id: 't', tapeNo: '63-0318', title: 'The First Seal', date: '', durationS: 1 }]);
  repo.installSermon('t', Array.from({ length: n }, (_, i) => ({ label: String(i + 1), text: planted[i] ?? `the lord spoke of the house and filler number ${i}` })));
};

beforeEach(() => {
  db = openTestDb();
  cover = createCoverage(db);
});

describe('the forgiving quote gate', () => {
  it('keeps the word list across session saves but sees replacements and imports from another repo', () => {
    const writer = createMessagesRepo(db);
    writer.installTape({ id: 't', tapeNo: '63-0318', title: 'Seal', date: '', durationS: 1 }, [{ label: '1', text: 'eagle' }]);
    const prepare = vi.spyOn(db, 'prepare');
    const reader = createCoverage(db);
    const index = prepare.mock.calls.findIndex(([sql]) => sql.includes('FROM paragraph_vocab'));
    const reads = vi.spyOn(prepare.mock.results[index].value as Database.Statement, 'all');
    expect(reader.openEnded('eagle')).toBe(false);
    db.exec("INSERT INTO settings VALUES ('session:live', '{}')");
    const other = createMessagesRepo(db);
    expect(other.search('63-0318', null).tapes[0].title).toBe('Seal');
    writer.installIndex([{ id: 't', tapeNo: '63-0318', title: 'First Seal', date: '', durationS: 1 }]);
    expect(other.search('63-0318', null).tapes[0].title).toBe('First Seal');
    expect(reader.openEnded('eagle')).toBe(false);
    expect(reads).toHaveBeenCalledTimes(1);

    // Row count and rowids are unchanged, but the word list must refresh.
    writer.installSermon('t', [{ label: '1', text: 'lion' }]);
    expect(reader.openEnded('eagle')).toBe(true);
    expect(reader.openEnded('lion')).toBe(false);
    writer.addImported({ tapeNo: '', title: 'Import', date: '', paragraphs: [{ label: '1', text: 'dove' }] });
    expect(reader.openEnded('dove')).toBe(false);
    expect(reads).toHaveBeenCalledTimes(3);
  });

  it('finds the paragraph that holds most of the rarer words, small words or not', () => {
    install({ 50: 'god is bringing his sons into manifestation in these last days', 60: 'manifestation came', 70: 'his sons were there' });
    const hits = cover.find('bringing sons manifestation'.split(' '), 10);
    expect(hits?.[0].rowid).toBe(rowid(50));
    expect(hits?.map((h) => h.rowid)).toContain(rowid(60));
  });

  it('puts the words side by side, as typed, above the same words apart', () => {
    install({ 50: 'the eagle saw her young and stirreth the water by the nest', 60: 'as the eagle stirreth her nest' });
    expect(cover.find('eagle stirreth her nest'.split(' '), 10)?.[0].rowid).toBe(rowid(60));
  });

  it('reaches another ending of a word, and the nearest word to one the library does not hold', () => {
    install({ 50: 'as the eagle stirreth her nest' });
    expect(cover.find('the eagel stirring nests'.split(' '), 10)?.[0].rowid).toBe(rowid(50));
  });

  it('takes the last word as the start of a longer one', () => {
    install({ 50: 'god is bringing his sons into manifestation' });
    expect(cover.find('bringing sons into manif'.split(' '), 10)?.[0].rowid).toBe(rowid(50));
  });

  it('weighs the common words by reading the rows when the index cannot tell them apart', () => {
    // Every row holds "sons" and "house"; only one holds the small words in between as typed.
    const planted: Record<number, string> = {};
    for (let i = 0; i < 1500; i++) planted[i] = `sons ${i} house`;
    planted[1400] = 'the sons of the lord were in the house';
    install(planted, 1500);
    expect(cover.find('sons of the lord were in the house'.split(' '), 5)?.[0].rowid).toBe(rowid(1400));
  });

  it('answers null when every word is common, and for fewer than three words', () => {
    install({});
    expect(cover.find('spoke the of lord'.split(' '), 10)).toBeNull();
    expect(cover.find(['eagle', 'nest'], 10)).toBeNull();
  });

  it('but still finds common words exactly as typed', () => {
    install({ 50: 'and the house of the lord spoke' });
    expect(cover.find('house of the lord'.split(' '), 10)?.map((h) => h.rowid)).toEqual([rowid(50)]);
  });

  it('weighs a rare word above a common one, about 1 on average', () => {
    install({ 50: 'as the eagle stirreth her nest' });
    const [the, eagle, unknown] = cover.weights(['the', 'eagle', 'zzzz']);
    expect(eagle).toBeGreaterThan(the);
    expect(unknown).toBeGreaterThan(the);
    expect((the + eagle + unknown) / 3).toBeCloseTo(1, 0);
  });

  it('a very common whole word is not taken as the start of a longer one', () => {
    install({ 50: 'as the eagle stirreth her nest' });
    expect(cover.openEnded('the')).toBe(false);
    expect(cover.openEnded('eag')).toBe(true);
  });
});
