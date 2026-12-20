/* eslint-disable no-console */
// Download the UTF-8 text of The Christian Hymn Book outside the repo:
// https://www.gutenberg.org/cache/epub/46041/pg46041.txt
// HELM_HYMNAL=/path/to/pg46041.txt npx vitest run -c scratch/search-spike/vitest.config.ts scratch/search-spike/hymnal.test.ts
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createSongsRepo } from '../../src/main/songsRepo';
import { openTestDb } from '../../src/main/testDb';
import { SONG_RESULT_LIMIT } from '../../src/shared/songs/secondaryLyric';
import { openingWithDeletion, probes, readHymnal } from './hymnal';

const path = process.env.HELM_HYMNAL;

test.skipIf(!path)('song rail over the 1870 Christian Hymn Book', async () => {
  const corpus = readHymnal(readFileSync(path!, 'utf8'));
  expect(corpus).toHaveLength(1324);
  expect(corpus[202].title).toMatch(/^All hail the power/i);
  const db = openTestDb();
  const repo = createSongsRepo(db);
  const ids = repo.addBatch(corpus).map((result) => {
    if ('error' in result) throw new Error(result.error);
    return result.song.id;
  });

  // A few independently chosen operator queries, keyed by printed hymn number.
  for (const [number, q] of [
    [125, 'joy to the world'], [203, 'all hail the power'], [261, 'rock of ages'],
    [343, 'just as i am'], [403, 'amazing grace'], [403, 'was blind now i see'],
    [512, 'when i survey'], [792, 'how firm a foundation'], [928, 'nearer my god'],
    [1227, 'abide with me'],
  ] as const) {
    const hits = await repo.searchForRail(q, 'all');
    expect.soft(hits[0]?.song.id, q).toBe(ids[number - 1]);
  }

  // Count shared openings once per category and accept any hymn that
  // generated the query. Other hymns can also share a verse or refrain.
  const cases = new Map<string, { kind: string; q: string; targets: Set<string> }>();
  corpus.forEach((song, i) => {
    for (const [kind, q] of Object.entries(probes(song, i))) {
      if (!q) continue;
      const key = kind + ':' + q;
      const entry = cases.get(key) ?? { kind, q, targets: new Set<string>() };
      entry.targets.add(ids[i]);
      cases.set(key, entry);
    }
  });
  const counts: Record<string, { total: number; first: number; visible: number }> = {};
  const times: number[] = [];
  for (const { kind, q, targets } of cases.values()) {
    const start = performance.now();
    const hits = await repo.searchForRail(q, 'all');
    times.push(performance.now() - start);
    const index = hits.findIndex(({ song }) => targets.has(song.id));
    const row = counts[kind] ??= { total: 0, first: 0, visible: 0 };
    row.total++;
    if (index === 0) row.first++;
    if (index >= 0 && index < SONG_RESULT_LIMIT) row.visible++;
    else console.warn('Off first page', kind, q);
  }
  times.sort((a, b) => a - b);
  console.table(counts);
  console.log('Warm repository latency (ms)', {
    median: times[Math.floor(times.length / 2)], p95: times[Math.floor(times.length * 0.95)],
  });
  expect(cases.size).toBe(11702);
  expect(Object.values(counts).reduce((sum, row) => sum + row.first, 0)).toBeGreaterThanOrEqual(11665);
  for (const [kind, row] of Object.entries(counts)) {
    expect(row.first / row.total, kind).toBeGreaterThanOrEqual(kind === 'otherGap' ? 0.98 : 0.99);
    expect(row.visible, kind).toBe(row.total);
  }

  // Keep this additional typo test separate so the existing numbers and
  // timings remain comparable across runs.
  const openings = new Map<string, Set<string>>();
  corpus.forEach((song, i) => {
    const q = openingWithDeletion(song);
    if (!q) return;
    const targets = openings.get(q) ?? new Set<string>();
    targets.add(ids[i]);
    openings.set(q, targets);
  });
  expect(openings.size).toBe(1093);
  for (const field of ['title', 'all'] as const) {
    let first = 0;
    for (const [q, targets] of openings) {
      const [hit] = await repo.searchForRail(q, field);
      if (hit && targets.has(hit.song.id)) first++;
    }
    console.log('Dropped first letter', field, { first, total: openings.size });
    expect(first, field).toBeGreaterThanOrEqual(field === 'title' ? 1069 : 1066);
  }
  db.close();
}, 120000);
