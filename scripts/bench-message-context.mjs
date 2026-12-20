/* eslint-disable @typescript-eslint/explicit-function-return-type -- bundled benchmark */
// Bundle with esbuild as CommonJS. See docs/message-search.md.
import Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { messageHit } from '../src/renderer/operator/messageHit'
import { paragraphScreens } from '../src/shared/message/screens'
import { norm } from '../src/shared/search/fuzzy'
import cases from './message-context.json'

const [action, ...args] = process.argv.slice(2)
const metrics = ['story', 'tape', 'paragraph', 'sentence', 'screen']
const save = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const round = (v) => +v.toFixed(4)
function distribution(xs) {
  const sorted = xs.slice().sort((a, b) => a - b)
  return [0.5, 0.95, 0.99].map((p) =>
    sorted.length ? round(sorted[Math.ceil(p * sorted.length) - 1]) : null
  )
}

function generate(db) {
  const lookup = db.prepare(
    'SELECT text FROM paragraphs WHERE message_id=? AND ord BETWEEN ? AND ? ORDER BY ord'
  )
  const splits = new Map()
  const seen = new Set()
  return cases.flatMap(
    ([tag, family, split, name, id, start, end, ord, sentence, hash, ...queries]) => {
      if (splits.has(family) && splits.get(family) !== split)
        throw Error('Split incident ' + family)
      splits.set(family, split)
      const negative = name === 'negative'
      const rows = negative
        ? [...lookup.all(id, start, start), ...lookup.all(end, ord, ord)]
        : lookup.all(id, start, end)
      const actual = createHash('sha256')
        .update(JSON.stringify(rows.map((r) => r.text)))
        .digest('hex')
        .slice(0, 16)
      if (actual !== hash || (!negative && (start >= end || ord < start || ord > end)))
        throw Error('Source changed ' + tag)
      const screen = negative
        ? null
        : paragraphScreens(rows[ord - start].text).findIndex(
            (s) => s.from <= sentence && s.to >= sentence
          )
      if (screen === -1) throw Error('Invalid sentence ' + tag)
      return queries.map((q, i) => {
        if (seen.has(norm(q))) throw Error('Duplicate ' + q)
        seen.add(norm(q))
        return {
          tag,
          family,
          split,
          q,
          kind: negative ? 'negative' : i ? 'paraphrase' : 'clues',
          ...(negative ? {} : { id, start, end, ord, sentence, screen }),
          typing: !negative && Number(tag.slice(1)) % 5 === 0
        }
      })
    }
  )
}

const loadRepo = (bundle) => createRequire(resolve(bundle))(resolve(bundle)).createMessagesRepo

function run(db, bundle, dev) {
  const createMessagesRepo = loadRepo(bundle)
  const search = db.transaction(createMessagesRepo(db).search)
  const queries = generate(db).filter((c) => !dev || c.split === 'development')
  search('warm up the words', null)
  function measure(c, q) {
    const t = performance.now()
    const { quotes } = search(q, null)
    const ms = performance.now() - t
    const hits = quotes.map((r) => r.msgId + ':' + r.ord)
    const sameTape = (r) => r.msgId === c.id
    const paragraph = quotes.findIndex((r) => sameTape(r) && r.ord === c.ord) + 1
    const target = paragraph ? messageHit(quotes[paragraph - 1], norm(q).split(' ')).target : null
    return {
      ms,
      hits,
      duplicates: hits.length - new Set(hits).size,
      nearby: quotes.filter((r, i) =>
        quotes.slice(0, i).some((x) => x.msgId === r.msgId && Math.abs(x.ord - r.ord) <= 3)
      ).length,
      story: quotes.findIndex((r) => sameTape(r) && r.ord >= c.start && r.ord <= c.end) + 1,
      tape: quotes.findIndex(sameTape) + 1,
      paragraph,
      sentence: target?.sentence === c.sentence ? paragraph : 0,
      screen: target?.screen === c.screen ? paragraph : 0
    }
  }
  const rows = queries.map((c) => {
    const steps =
      !dev && c.typing
        ? Array.from({ length: c.q.length - 1 }, (_, k) => measure(c, c.q.slice(0, k + 1)))
        : []
    return { ...c, wantedSentence: c.sentence, wantedScreen: c.screen, steps, ...measure(c, c.q) }
  })
  return { rows, peakMiB: process.resourceUsage().maxRSS / 1024 }
}

function report({ rows, peakMiB }) {
  const positives = rows.filter((r) => r.kind !== 'negative')
  function stats(group) {
    const stats = { n: group.length }
    for (const k of metrics) {
      const ranks = group.map((r) => r[k])
      stats[k] = [
        ...[1, 3, 5, 12].map((n) => ranks.filter((v) => v && v <= n).length),
        round(ranks.reduce((sum, v) => sum + (v ? 1 / v : 0), 0) / group.length)
      ]
    }
    return stats
  }
  const typed = positives.filter((r) => r.steps.length)
  let flips = 0,
    lost = 0
  const keys = []
  for (const row of typed) {
    const seq = [...row.steps, row]
    const at = seq.findIndex((r) => r.story)
    if (at !== -1) keys.push(at + 1)
    row.steps.forEach((r, i) => {
      if (r.hits[0] !== seq[i + 1].hits[0]) flips++
      if (r.story && !seq[i + 1].story) lost++
    })
  }
  const prefixes = typed.flatMap((r) => r.steps)
  const negatives = rows.filter((r) => r.kind === 'negative')
  return {
    all: stats(positives),
    // Sensitivity check excluding potential overlap with the old story
    // and generated sets, including the complete Davis family.
    strict: stats(
      positives.filter(
        (r) => r.split === 'heldout' && !['e31', 'm12', 'l8', 'l15', 'l16', 'l35'].includes(r.tag)
      )
    ),
    ...Object.fromEntries(
      ['development', 'heldout', 'clues', 'paraphrase'].map((k) => [
        k,
        stats(positives.filter((r) => r.kind === k || r.split === k))
      ])
    ),
    empty: positives.filter((r) => !r.hits.length).length,
    negatives: negatives.length,
    negativeHits: negatives.filter((r) => r.hits.length).length,
    adjacentHits: negatives.filter((r) => r.tag.startsWith('a') && r.hits.length).length,
    duplicates: rows.reduce((s, r) => s + r.duplicates, 0),
    nearby: rows.reduce((s, r) => s + r.nearby, 0),
    hits: rows.reduce((s, r) => s + r.hits.length, 0),
    typing: {
      n: typed.length,
      prefixes: prefixes.length,
      flips,
      lost,
      found: keys.length,
      keys: distribution(keys),
      ms: distribution(prefixes.map((r) => r.ms))
    },
    ms: distribution(rows.map((r) => r.ms)),
    peakMiB
  }
}

function compare(a, b) {
  const worse = []
  const transitions = []
  const negativeChanges = []
  function check(x, y, c, key) {
    const losses = metrics.filter((k) => (y[k] || Infinity) > (x[k] || Infinity))
    if (y.duplicates > x.duplicates) losses.push('duplicates')
    if (y.nearby > x.nearby) losses.push('nearby')
    if (c.kind === 'negative' && !x.hits.length && y.hits.length) losses.push('negative')
    if (losses.length)
      worse.push({
        tag: c.tag,
        q: c.q,
        key,
        losses,
        before: metrics.map((k) => x[k]),
        after: metrics.map((k) => y[k]),
        first: [x.hits[0], y.hits[0]]
      })
  }
  if (a.rows.length !== b.rows.length) throw Error('Different sets')
  a.rows.forEach((x, i) => {
    const y = b.rows[i]
    if (
      [
        'q',
        'id',
        'ord',
        'start',
        'end',
        'split',
        'kind',
        'tag',
        'wantedSentence',
        'wantedScreen'
      ].some((k) => x[k] !== y[k]) ||
      x.steps.length !== y.steps.length
    )
      throw Error('Different queries ' + i)
    check(x, y, x)
    if (x.kind === 'negative' && x.hits[0] !== y.hits[0])
      negativeChanges.push({ q: x.q, before: x.hits, after: y.hits })
    x.steps.forEach((s, j) => {
      check(s, y.steps[j], x, j + 1)
      const next = x.steps[j + 1] ?? x
      const updated = y.steps[j + 1] ?? y
      const flip = s.hits[0] === next.hits[0] && y.steps[j].hits[0] !== updated.hits[0]
      const lost = !(s.story && !next.story) && y.steps[j].story && !updated.story
      if (flip || lost) transitions.push({ q: x.q, key: j + 2, flip, lost: !!lost })
    })
  })
  return { before: report(a), after: report(b), worse, transitions, negativeChanges }
}

// Alternate builds for each query. Keep query selection independent
// of hits and misses. Cold samples include opening the read-only DB.
function timing(snapshot, before, after, out) {
  const create = [before, after].map(loadRepo)
  const open = () => new Database(snapshot, { readonly: true, fileMustExist: true })
  const db = open()
  const cases = generate(db).filter((r) => r.kind !== 'negative')
  const cold = [[], []]
  const warm = [[], []]
  const search = create.map((make) => db.transaction(make(db).search))
  for (const { q } of cases) for (const run of search) run(q, null)
  for (let round = 0; round < 4; round++)
    cases.forEach(({ q }, i) => {
      const first = (round + i) % 2
      for (const j of [first, 1 - first]) {
        const start = performance.now()
        search[j](q, null)
        warm[j].push(performance.now() - start)
      }
    })
  db.close()
  for (let i = 0; i < 100; i++) {
    const { q } = cases[(i * 37) % cases.length]
    for (const j of [i % 2, 1 - (i % 2)]) {
      globalThis.gc?.()
      const start = performance.now()
      const fresh = open()
      fresh.transaction(create[j](fresh).search)(q, null)
      cold[j].push(performance.now() - start)
      fresh.close()
    }
  }
  save(out, { cold: cold.map(distribution), warm: warm.map(distribution), samples: { cold, warm } })
}

if (action === 'timing') timing(...args)
else if (action === 'run') {
  const [snapshot, bundle, out, flag] = args
  const db = new Database(snapshot, { readonly: true, fileMustExist: true })
  const result = run(db, bundle, flag === '--dev')
  db.close()
  save(out, result)
  console.log(JSON.stringify(report(result)))
} else if (action === 'compare') {
  save(args[2], compare(read(args[0]), read(args[1])))
} else throw Error('Expected run, compare or timing')
