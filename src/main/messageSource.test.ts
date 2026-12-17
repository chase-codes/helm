import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import {
  createFixtureMessageSource,
  dateFromTapeNo,
  normalizeIndex,
  normalizeSermon,
  parseYearListing
} from './messageSource'

const indexFixture = JSON.parse(
  readFileSync(join(__dirname, '__fixtures__/message-index.sample.json'), 'utf-8')
) as unknown
const sermonFixture = JSON.parse(
  readFileSync(join(__dirname, '__fixtures__/message-sermon.sample.json'), 'utf-8')
) as unknown

test('normalizeIndex maps the sample index fixture to SermonIndexEntry[]', () => {
  const entries = normalizeIndex(indexFixture)
  expect(entries).toHaveLength(2)
  expect(entries[0]).toEqual({
    id: '65-1204',
    tapeNo: '65-1204',
    title: 'The Rapture',
    date: 'December 4, 1965',
    durationS: 9430
  })
  expect(typeof entries[0].tapeNo).toBe('string')
})

test('normalizeIndex throws when raw is not an array', () => {
  expect(() => normalizeIndex(null)).toThrow(/expected an array/)
  expect(() => normalizeIndex({})).toThrow(/expected an array/)
})

test('normalizeIndex throws when an entry is missing id or tapeNo', () => {
  expect(() => normalizeIndex([{ tapeNo: '65-1204' }])).toThrow(/missing a string "id"/)
  expect(() => normalizeIndex([{ id: '65-1204' }])).toThrow(/missing a string "tapeNo"/)
})

test('normalizeSermon maps the sample sermon fixture to SermonPayload', () => {
  const sermon = normalizeSermon(sermonFixture)
  expect(sermon.paragraphs.length).toBeGreaterThan(0)
  expect(typeof sermon.paragraphs[0].label).toBe('string')
  expect(sermon.paragraphs[0].label).toBe('E-1')
  expect(sermon.timing).toEqual([])
})

test('normalizeSermon throws on malformed payloads', () => {
  expect(() => normalizeSermon({})).toThrow(/paragraphs/)
  expect(() => normalizeSermon(null)).toThrow(/paragraphs/)
  expect(() => normalizeSermon({ paragraphs: [{ label: 'E-1' }] })).toThrow(
    /missing a string "text"/
  )
})

test('normalizeSermon coerces a non-string label to a string', () => {
  const sermon = normalizeSermon({ paragraphs: [{ label: 76, text: 'Now, the Rapture...' }] })
  expect(sermon.paragraphs[0].label).toBe('76')
})

test('createFixtureMessageSource().fetchSermon resolves the fixture regardless of id', async () => {
  const source = createFixtureMessageSource()
  const sermon = await source.fetchSermon({ id: 'anything', tapeNo: '65-1204', title: '', date: '', durationS: 0 })
  expect(sermon.paragraphs[0].label).toBe('E-1')
  expect(sermon.timing).toEqual([])
})

test('createFixtureMessageSource().fetchIndex resolves the fixture index', async () => {
  const source = createFixtureMessageSource()
  const entries = await source.fetchIndex()
  expect(entries.map((e) => e.tapeNo)).toContain('65-1204')
})

test('createFixtureMessageSource().audioUrl returns a stable placeholder string', async () => {
  const source = createFixtureMessageSource()
  const url = await source.audioUrl({
    id: '65-1204',
    tapeNo: '65-1204',
    title: 'The Rapture',
    date: 'December 4, 1965',
    durationS: 9430
  })
  expect(url).toContain('65-1204')
})

// Two rows captured from the live 1947 list on branham.org (2026-12-16).
test('parseYearListing reads tape number, title, length and both download links from the live row markup', () => {
  const html = readFileSync(join(__dirname, '__fixtures__/message-year-listing.sample.html'), 'utf-8')
  const entries = parseYearListing(html)
  expect(entries.map((e) => e.id)).toEqual(['47-0412', '47-1100X'])
  expect(entries[0]).toMatchObject({
    tapeNo: '47-0412',
    title: 'Faith Is The Substance',
    date: 'April 12, 1947',
    durationS: 103 * 60
  })
  expect(entries[0].pdfUrl).toMatch(/^https:\/\/[a-z0-9]+\.cloudfront\.net\/repo\/.+\.pdf$/)
  expect(entries[0].audioUrl).toMatch(/^https:\/\/[a-z0-9]+\.cloudfront\.net\/repo\/.+\.m4a$/)
})

test('parseYearListing decodes entities in a title and skips markup that is not a sermon row', () => {
  const row = (tape: string, title: string): string =>
    `<div class="messagebox"><div class="prodtext"> ${tape}</div><span class="prodtexttitle">${title}</span></div>`
  const entries = parseYearListing(`<p>intro</p>${row('62-0211', 'Oneness &amp; God&#39;s Way')}${row('Total', 'x')}`)
  expect(entries).toEqual([
    { id: '62-0211', tapeNo: '62-0211', title: "Oneness & God's Way", date: 'February 11, 1962', durationS: 0 }
  ])
})

test('dateFromTapeNo reads the date out of a tape number, keeping only what the number knows', () => {
  expect(dateFromTapeNo('65-1204')).toBe('December 4, 1965')
  expect(dateFromTapeNo('63-0318E')).toBe('March 18, 1963')
  expect(dateFromTapeNo('47-1100X')).toBe('November 1947')
  expect(dateFromTapeNo('48-0000')).toBe('1948')
  expect(dateFromTapeNo('not a tape')).toBe('')
})
