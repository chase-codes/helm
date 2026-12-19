// The quality guard for verse search: real KJV, real index, ~25 operator queries with the
// verse an operator means. Keep this green when touching verseIndex / biblesRepo.search.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, expect, test } from 'vitest'
import { openTestDb } from './testDb'
import { createBiblesRepo, type BiblesRepo } from './biblesRepo'
import { BIBLE_MANIFEST, normalizeGetBible } from './bibleSource'
import { verseKey } from '../shared/search/verseScore'

let repo: BiblesRepo

beforeAll(() => {
  const entry = BIBLE_MANIFEST.find((e) => e.id === 'kjv')!
  const raw = JSON.parse(readFileSync(join(__dirname, '../../resources/bibles/kjv.json'), 'utf-8'))
  repo = createBiblesRepo(openTestDb())
  repo.install(normalizeGetBible(raw, entry))
}, 60_000)

const top = (q: string, n = 3): string[] => repo.search(q, 'kjv').hits.slice(0, n).map(verseKey)

// [query, expected top-1]  — famous phrases, names, places, typos
const TOP1: [string, string][] = [
  ['for god so loved', 'John:3:16'],
  ['god so loved the world', 'John:3:16'],
  ['jesus wept', 'John:11:35'],
  ['the lord is my shepherd', 'Psalm:23:1'],
  ['"in the beginning"', 'Genesis:1:1'],
  ['in the beginning was the word', 'John:1:1'],
  ['be still and know', 'Psalm:46:10'],
  ['faith hope charity', '1 Corinthians:13:13'],
  ['blessed are the poor in spirit', 'Matthew:5:3'],
  ['our father which art in heaven', 'Matthew:6:9'],
  ['new heaven and a new earth', 'Revelation:21:1'],
  ['zaccheus', 'Luke:19:2'],
  ['zacchaeus', 'Luke:19:2'],           // modern spelling → vocab expansion
  ['jesus wepts', 'John:11:35'],        // typo expansion; nearest-tier only ("wept", not "went")
  ['emmaus', 'Luke:24:13'],
  ['nicodemus', 'John:3:1'],
  ['goliath', '1 Samuel:17:4'],
  ['bethlehem of judaea', 'Matthew:2:1'],
  ['armour of god', 'Ephesians:6:11'],
  ['fruit of the spirit', 'Galatians:5:22'],
  ['fiery furnace', 'Daniel:3:17'],     // eight verses say it; the one people quote leads (famous.ts)
  ['lazarus come forth', 'John:11:43'],
  // what the pastor SAID, against what the KJV prints (wording.ts)
  ['love your neighbor as yourself', 'Matthew:22:39'],
  ['trust in the lord with all your heart', 'Proverbs:3:5'],
  ['ask and you shall receive', 'John:16:24'],
  ['greater love has no man than this', 'John:15:13'],
  ['god loves a cheerful giver', '2 Corinthians:9:7'],
  ['be still and know that i am god', 'Psalm:46:10'],
  // many verses say it: the well-known one leads, not the first in the Bible
  ['trust in the lord', 'Proverbs:3:5'],
  ['wait upon the lord', 'Isaiah:40:31'],
  ['this is the day', 'Psalm:118:24'],
  ['judge not', 'Matthew:7:1'],
  ['hear o israel', 'Deuteronomy:6:4'],
  ['go ye therefore', 'Matthew:28:19'],
  ['make a joyful noise', 'Psalm:100:1'],
  ['be strong and of a good courage', 'Joshua:1:9'],
  ['the just shall live by faith', 'Romans:1:17'],
  ['shepherd', 'Psalm:23:1'],
  // "if" is not "of": Exodus 22:25 says "of my people"
  ['if my people', '2 Chronicles:7:14'],
  // a small word wrong or extra, which the old all-words gate answered with nothing
  ['if god is for us who can be against us', 'Romans:8:31'],
  ['present your bodies as a living sacrifice', 'Romans:12:1'],
  ['this is the day that the lord has made', 'Psalm:118:24'],
  ['jesus christ is the same yesterday today and forever', 'Hebrews:13:8'],
  ['on this rock i will build my church', 'Matthew:16:18'],
  ['ask and it will be given to you', 'Matthew:7:7'],
  ['rejoice in the lord always', 'Philippians:4:4'],
  ['for all have sinned and fall short', 'Romans:3:23'],
  ['do not be conformed to this world', 'Romans:12:2'],
  ['for by grace you have been saved', 'Ephesians:2:8'],
  ['greater is he who is in you than he who is in the world', '1 John:4:4'],
  ['man looks at the outward appearance but the lord looks at the heart', '1 Samuel:16:7'],
  ['be anxious for nothing', 'Philippians:4:6'],
  ['the truth will set you free', 'John:8:32'],
  ['come to me all who are weary', 'Matthew:11:28'],
]

// [query, expected top CLOSE match] — no verse holds every word; the nearest one leads.
const NEAR1: [string, string][] = [
  ['for god so loved the earth', 'John:3:16'],                                  // a misquote
  ['i can do all things through christ who strengthens me', 'Philippians:4:13'], // "which strengtheneth"
  ['let the little children come to me', 'Mark:10:14'],  // "Suffer the little children to come unto me"
  ['wipe away every tear', 'Revelation:21:4'],
]

for (const [q, want] of NEAR1) {
  test(`close match: "${q}" → ${want}`, () => {
    const r = repo.search(q, 'kjv')
    expect(r.total).toBe(0)
    expect(r.hits.length).toBeGreaterThan(0)
    expect(r.hits.every((h) => h.near)).toBe(true)
    expect(verseKey(r.hits[0])).toBe(want)
  })
}

for (const [q, want] of TOP1) {
  test(`top-1: "${q}" → ${want}`, () => {
    expect(top(q, 1)[0]).toBe(want)
  })
}

// [query, one of these in top-3]
const TOP3: [string, string[]][] = [
  // single names list canonically — first mention leads
  ['lazarus', ['Luke:16:20']],
  ['mustard seed', ['Matthew:13:31', 'Matthew:17:20']],
]

test('a plain place name returns every mention: the best-known verse, then the order of the Bible', () => {
  const r = repo.search('bethlehem', 'kjv')
  expect(r.total).toBeGreaterThanOrEqual(50)
  expect(verseKey(r.hits[0])).toBe('Micah:5:2')
  // Genesis 35:19, the first mention — this getbible KJV writes it "Beth–lehem" (en dash);
  // foldCompoundNames joins it before indexing so it's found like any other verse.
  expect(verseKey(r.hits[1])).toBe('Genesis:35:19')
})

for (const [q, any] of TOP3) {
  test(`top-3: "${q}" contains one of ${any.join(' | ')}`, () => {
    const got = top(q, 3)
    expect(got.some((k) => any.includes(k))).toBe(true)
  })
}

test('a word the KJV never uses returns nothing (passages layer covers it)', () => {
  expect(repo.search('prodigal', 'kjv').total).toBe(0)
})

test('a verse that says most of it in order outranks one that merely holds every word', () => {
  // Jeremiah 46:10 holds all nine words, scattered; Psalm 118:24 is what was meant.
  const r = repo.search('this is the day that the lord has made', 'kjv')
  expect(r.total).toBe(1)
  expect(r.hits.slice(0, 2).map((h) => [verseKey(h), h.near ?? false])).toEqual([
    ['Psalm:118:24', true],
    ['Jeremiah:46:10', false],
  ])
})

test('a finished word is not the start of a longer one: "you" is not "young"', () => {
  expect(repo.search('young men shall see visions', 'kjv').hits.map(verseKey)).toContain('Acts:2:17')
  const texts = repo.search('you free', 'kjv').hits.map((h) => h.text.toLowerCase())
  expect(texts.length).toBeGreaterThan(0)
  expect(texts.every((t) => /\b(you|ye|thee|thou)\b/.test(t))).toBe(true)
})

test('one book only: the words, among that book\'s verses', () => {
  const r = repo.search('repent and be baptized', 'kjv', 50, 'Acts')
  expect(verseKey(r.hits[0])).toBe('Acts:2:38')
  expect(r.hits.every((h) => h.book === 'Acts')).toBe(true)
  expect(repo.search('faith', 'kjv', 50, 'Romans').total).toBeGreaterThan(20)
})

test('a query that finds its verse never carries close matches', () => {
  expect(repo.search('jesus wept', 'kjv').hits.some((h) => h.near)).toBe(false)
  expect(repo.search('for god so loved the world', 'kjv').hits.some((h) => h.near)).toBe(false)
})

test('the close-match pass is fast enough for a keystroke, even on a long or stopword-only query', () => {
  const t0 = performance.now()
  repo.search('i can do all things through christ who strengthens me', 'kjv')
  repo.search('for god so loved the earth', 'kjv')
  repo.search('and the of zzzz', 'kjv')
  repo.search('and the lord said unto', 'kjv')
  expect(performance.now() - t0).toBeLessThan(400) // CI-safe; ~1 ms each on a laptop
})

test('a single-word query over 31k verses is fast enough for a keystroke', () => {
  const t0 = performance.now()
  repo.search('love', 'kjv')
  repo.search('lord', 'kjv')
  repo.search('zacchaeus', 'kjv')
  expect(performance.now() - t0).toBeLessThan(300) // CI-safe; ~1 ms each on a laptop
})
