/* eslint-disable @typescript-eslint/explicit-function-return-type -- plain JS script */
// Run with ELECTRON_RUN_AS_NODE=1 and an isolated snapshot. See docs/message-search.md.
import Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { memoryCases } from './message-memory.mjs'
import { heldOut } from './message-heldout.mjs'

const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const save = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
const open = (path) => new Database(path, { readonly: true, fileMustExist: true })

// Three independent authors, one tape per story. Keep the third batch
// out of tuning. Never silently score a different paragraph after an import.
function stories(db) {
  const lookup = db.prepare(`
    SELECT m.id, f.text FROM messages m
    JOIN paragraphs p ON p.message_id=m.id JOIN paragraph_fts f ON f.rowid=p.rowid
    WHERE m.tape_no=? AND p.ord=? AND m.source='vgr'`)
  const seen = new Set()
  const rows = read(new URL('./message-stories.json', import.meta.url))
  if (rows.length !== 180) throw Error('Expected three batches of 60 stories')
  return rows.map(([tape, ord, q, fingerprint], i) => {
    const matches = lookup.all(tape, ord)
    if (
      seen.has(tape) ||
      matches.length !== 1 ||
      createHash('sha256').update(matches[0].text).digest('hex').slice(0, 16) !== fingerprint
    ) {
      throw Error('Check story source for ' + tape + ' at ordinal ' + ord)
    }
    seen.add(tape)
    const batch = Math.floor(i / 60)
    return {
      id: matches[0].id,
      ord,
      q,
      scope: null,
      kind: 'story-' + batch,
      split: batch === 2 ? 'heldout' : 'development'
    }
  })
}

function development(db) {
  const tapes = db.prepare('SELECT id,title,tape_no AS no,date FROM messages ORDER BY id').all()
  const paragraphs = db.prepare(
    'SELECT ord,label,f.text FROM paragraphs p JOIN paragraph_fts f ON f.rowid=p.rowid WHERE message_id=? ORDER BY ord'
  )
  let seed = 258259
  const pick = (items) =>
    items[(seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % items.length]
  const rows = []
  const seen = new Set()
  function add(kind, q, id, ord, scope = null) {
    const key = JSON.stringify([q, scope])
    if (!q || seen.has(key)) return
    seen.add(key)
    rows.push({ kind, q, id, ord, scope })
  }
  const kinds = [
    'exact',
    'omit',
    'swap',
    'typo',
    'substitute',
    'unfinished',
    'keywords',
    'scoped',
    'short',
    'two-errors',
    'tape-quote',
    'scoped-typo'
  ]
  const titles = [
    'number',
    'compact',
    'date',
    'title',
    'partial-title',
    'title-typo',
    'reference',
    'tape-reference'
  ]
  for (const [i, { id, no, date, title }] of tapes.entries()) {
    if (i % 5 === 4) continue
    const ps = paragraphs.all(id).filter((p) => p.text.split(' ').length >= 15)
    if (!ps.length) continue
    const p = pick(ps)
    const session = /M$/.test(no) ? ' morning' : /E$/.test(no) ? ' evening' : ''
    const queries = [
      no,
      no.replace('-', ''),
      date + session,
      title,
      title.slice(0, Math.ceil(title.length * 0.7)),
      title.replace(/([a-z]{2})([a-z])([a-z])([a-z])/i, '$1$3$2$4'),
      p.label,
      no + ' #' + p.label
    ]
    const k = i % titles.length
    add(titles[k], queries[k], id, k >= 6 ? p.ord : undefined, k === 6 ? id : null)
    for (let draw = 0; draw < 2; draw++) {
      const kind = kinds[(i * 2 + draw) % kinds.length]
      const { ord, text } = pick(ps)
      const words = text.split(' ')
      const j = pick(
        words.map((_, j) => j).filter((j) => j >= 4 && j + 5 < words.length && words[j].length >= 5)
      )
      if (j === undefined) continue
      let w = words.slice(j - 3, j + 4)
      if (kind === 'omit' || kind === 'two-errors') w.splice(2, 1)
      if (kind === 'swap') [w[2], w[3]] = [w[3], w[2]]
      if (kind === 'typo' || kind === 'scoped-typo' || kind === 'two-errors')
        w[3] = w[3].slice(0, 2) + w[3].slice(3)
      if (kind === 'substitute') w[3] = w[3] === 'said' ? 'spoke' : 'said'
      if (kind === 'unfinished') w = [...w.slice(0, 3), w[3].slice(0, 4)]
      if (kind === 'keywords')
        w = words
          .slice(j - 4, j + 6)
          .filter((t) => t.length >= 4)
          .slice(0, 5)
      if (kind === 'short') w = w.slice(2, 4)
      if (kind === 'tape-quote') w.unshift(no)
      add(kind, w.join(' '), id, ord, kind.startsWith('scoped') ? id : null)
    }
  }
  for (const kind of [...kinds, ...titles]) {
    const group = rows.filter((r) => r.kind === kind)
    for (let i = 0; i < 2 && group.length; i++) pick(group).typing = true
  }
  return rows
}

function measure(path, bundle, cases) {
  const db = open(path)
  const create = createRequire(import.meta.url)(resolve(bundle)).createMessagesRepo
  const fresh = () => db.transaction(create(db).search)
  const timed = (search, { q, id, ord, scope }) => {
    const start = performance.now()
    const { tapes, quotes } = search(q, scope)
    const ms = performance.now() - start
    const tape = ord === undefined
    const hits = tape ? tapes : quotes
    const tapeRank = hits.findIndex((r) => (tape ? r.id : r.msgId) === id) + 1
    const rank = tape ? tapeRank : quotes.findIndex((r) => r.msgId === id && r.ord === ord) + 1
    const first = tape ? tapes[0]?.id : quotes.length ? quotes[0].msgId + ':' + quotes[0].ord : null
    return { rank, tapeRank, first: first ?? null, alongsideQuotes: tape && quotes.length > 0, ms }
  }
  const cold = cases
    .filter((c) => c.kind === 'exact')
    .slice(0, 10)
    .map((c) => timed(fresh(), c).ms)
  const search = fresh()
  search('warm up the words', null)
  const results = cases.map((c, i) => {
    if (i % 200 === 0) console.error(i, cases.length)
    const steps = c.typing
      ? Array.from({ length: c.q.length - 1 }, (_, k) =>
          timed(search, { ...c, q: c.q.slice(0, k + 1) })
        )
      : undefined
    return { ...c, ...timed(search, c), steps }
  })
  db.close()
  return { cold, peakMiB: process.resourceUsage().maxRSS / 1024, results }
}

const round = (n) => Math.round(n * 1000) / 1000
function lat(values) {
  values.sort((a, b) => a - b)
  return [0.5, 0.95, 0.99, 1].map((p) => round(values[Math.ceil(values.length * p) - 1]))
}
// Distinguish a common rank cutoff from rows available without Show more.
// Neither is a claim about the number of rows fitting a particular monitor.
const available = (r, paged) => r.rank > 0 && (!paged || r.rank <= (r.alongsideQuotes ? 3 : 12))
function summarize({ results, cold, peakMiB }, paged = true) {
  function stats(rows) {
    const at = (n) => round(rows.filter((r) => r.rank && r.rank <= n).length / rows.length)
    return {
      n: rows.length,
      tape1: round(rows.filter((r) => r.tapeRank === 1).length / rows.length),
      top1: at(1),
      top3: at(3),
      top5: at(5),
      top12: at(12),
      initialPage: round(rows.filter((r) => available(r, paged)).length / rows.length),
      mrr: round(rows.reduce((s, r) => s + (r.rank ? 1 / r.rank : 0), 0) / rows.length),
      ms: lat(rows.map((r) => r.ms))
    }
  }
  const typed = results.filter((c) => c.steps)
  const keys = [],
    pageKeys = [],
    flips = [],
    lost = [],
    steps = []
  for (const r of typed) {
    const seq = [...r.steps, r]
    steps.push(...r.steps)
    const hit = (s) => s.rank > 0 && s.rank <= 12
    const k = seq.findIndex(hit)
    if (k >= 0) keys.push(k + 1)
    const page = seq.findIndex((s) => available(s, paged))
    if (page >= 0) pageKeys.push(page + 1)
    flips.push(...seq.slice(1).map((s, i) => Number(s.first !== seq[i].first)))
    lost.push(...seq.slice(1).map((s, i) => Number(hit(seq[i]) && !hit(s))))
  }
  const rate = (xs) => round(xs.reduce((a, b) => a + b, 0) / xs.length)
  return {
    cold: lat(cold),
    peakMiB,
    all: stats(results),
    tapes: stats(results.filter((c) => c.ord === undefined)),
    quotes: stats(results.filter((c) => c.ord !== undefined)),
    typing: {
      ...stats(steps),
      sequences: typed.length,
      everTop12: keys.length,
      keysToTop12: lat(keys),
      everOnPage: pageKeys.length,
      keysToPage: lat(pageKeys),
      topChange: rate(flips),
      lost: rate(lost)
    },
    ...Object.fromEntries(
      ['development', 'heldout', ...new Set(results.map((c) => c.kind))].map((k) => [
        k,
        stats(results.filter((c) => c.kind === k || c.split === k))
      ])
    )
  }
}
function compare(before, after, paged) {
  const worse = []
  const hidden = []
  const order = (n) => n || Infinity
  function check(a, b, query, key) {
    if (available(a, paged) && !available(b, true) && b.rank)
      hidden.push({ query, key, before: a.rank, after: b.rank })
    if (order(b.rank) > order(a.rank) || order(b.tapeRank) > order(a.tapeRank))
      worse.push({ query, key, before: [a.rank, a.tapeRank], after: [b.rank, b.tapeRank] })
  }
  if (before.length !== after.length) throw Error('Different query sets')
  before.forEach(({ steps, ...a }, i) => {
    const b = after[i]
    const { id, ord, scope, q, kind, split } = a
    const query = { id, ord, scope, q, kind, split }
    if (Object.keys(query).some((k) => query[k] !== b[k]) || steps?.length !== b.steps?.length)
      throw Error('Different queries at ' + i)
    check(a, b, query)
    steps?.forEach((s, j) => check(s, b.steps[j], query, j + 1))
  })
  return { worse, hidden }
}

const [action, ...args] = process.argv.slice(2)
if (action === 'stories') {
  const db = open(args[0])
  const rows = stories(db)
  db.close()
  save(args[1], rows)
  console.log(rows.length, 'story queries')
} else if (action === 'memory') {
  const db = open(args[0])
  // Exclude the first sample's queries and paragraphs for a second,
  // reproducible evaluation after choosing the ranking parameters.
  const previous = read(args[1])
  const rows = args[3]
    ? memoryCases(db, previous.concat(read(args[3])), 0x47e3b9)
    : memoryCases(db, previous)
  db.close()
  save(args[2], rows)
  console.log(rows.length, 'fresh quote queries')
} else if (action === 'generate') {
  const db = open(args[0])
  const rows = [
    ...development(db).map((c) => ({ ...c, split: 'development' })),
    ...heldOut(db).map((c) => ({ ...c, split: 'heldout' }))
  ]
  db.close()
  console.log(rows.length, 'queries,', rows.filter((c) => c.typing).length, 'typing sequences')
  save(args[1], rows)
} else if (action === 'run') {
  const data = measure(args[0], args[1], read(args[2]))
  save(args[3], data)
  console.log(JSON.stringify(summarize(data), null, 2))
} else if (action === 'cold') {
  // Alternate builds, recreating the SQLite connection, repo and vocabulary
  // each time. The host OS file cache and JS runtime stay warm.
  const [path, before, after, queries, output] = args
  const pairs = [before, after].map(
    (bundle) => createRequire(import.meta.url)(resolve(bundle)).createMessagesRepo
  )
  const samples = [[], []]
  const cases = read(queries)
    .filter((c) => c.kind === 'exact')
    .slice(0, 100)
  function once(index, q) {
    const start = performance.now()
    const db = open(path)
    db.transaction(pairs[index](db).search)(q, null)
    samples[index].push(performance.now() - start)
    db.close()
  }
  cases.forEach(({ q }, i) => {
    for (const index of [i % 2, 1 - (i % 2)]) {
      globalThis.gc?.()
      once(index, q)
    }
  })
  save(output, { before: lat(samples[0].slice()), after: lat(samples[1].slice()), samples })
} else if (action === 'compare') {
  const [a, b] = args.slice(0, 2).map(read)
  const paged = args[3] === '--paged-before'
  const { worse, hidden } = compare(a.results, b.results, paged)
  save(args[2], { before: summarize(a, paged), after: summarize(b), worse, hidden })
  console.log(worse.length, 'regressions including prefixes')
} else throw Error('See docs/message-search.md for generate/memory/stories/run/compare usage')
