/* eslint-disable @typescript-eslint/explicit-function-return-type -- plain JS script */
// An independent set of known-item searches. Reserve every fifth tape by ID
// before drawing development examples. No scorer, ranking or search results
// influence which words are chosen. Only SELECTs against the benchmark copy.
// prettier-ignore
const refrains = [
  'the word of god', 'in the name of jesus', 'the holy ghost', 'the son of god',
  'the lord jesus christ', 'the spirit of god', 'god bless you', 'the church of the',
  'the kingdom of god', 'the grace of god', 'the blood of jesus', 'jesus christ is',
  'in the bible', 'the children of israel', 'the baptism of the holy ghost',
  'in the days of', 'do you believe', 'i want you to', 'the presence of god',
  'the angel of the lord', 'if you believe', 'i believe that', 'the power of god',
  'the coming of the lord', 'thus saith the lord', 'the name of the lord'
]
// prettier-ignore
const expand = new Map([
  ['dont', 'do not'], ['cant', 'cannot'], ['didnt', 'did not'], ['youre', 'you are'],
  ['isnt', 'is not'], ['doesnt', 'does not'], ['couldnt', 'could not'], ['wont', 'will not'],
  ['ive', 'i have'], ['im', 'i am'], ['thats', 'that is'], ['theyre', 'they are']
])
// prettier-ignore
const forms = new Map([
  ['said', 'says'], ['came', 'come'], ['saw', 'see'], ['was', 'is'], ['went', 'goes'],
  ['believed', 'believe'], ['believing', 'believe'], ['told', 'tell'], ['knew', 'know']
])
// prettier-ignore
const synonyms = new Map([
  ['said', 'told'], ['spoke', 'talked'], ['see', 'look'], ['lord', 'god'], ['man', 'fellow'],
  ['little', 'small'], ['great', 'big'], ['church', 'assembly'], ['know', 'understand']
])

function typo(word) {
  // Challenge spelling rescue with a slip at the start of the word.
  return word.replace(/([a-z])(?!\1)([a-z])/i, '$2$1')
}

export function heldOut(db) {
  let seed = 0x6d2b79f5
  const pick = (a) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return a[Math.floor((seed / 2 ** 32) * a.length)]
  }
  const tapes = db
    .prepare('SELECT id, tape_no AS no, title, date FROM messages ORDER BY id')
    .all()
    .filter((_, i) => i % 5 === 4)
  const paragraphs = db.prepare(`
    SELECT p.ord, p.label, f.text FROM paragraphs p JOIN paragraph_fts f ON p.rowid=f.rowid
    WHERE p.message_id=? ORDER BY p.ord`)
  const cases = []
  const used = new Set()
  const add = (kind, q, id, ord, scope = null) => {
    const key = JSON.stringify([scope, q])
    if (!q || used.has(key)) return
    used.add(key)
    cases.push({ kind, q, id, scope, ...(ord === undefined ? {} : { ord }) })
  }

  // One independently sampled memory error or exact excerpt per tape.
  for (const [i, { id, no, title, date }] of tapes.entries()) {
    const rows = paragraphs.all(id).filter((p) => p.text.length >= 80)
    if (!rows.length) continue
    const p = pick(rows)
    const words = p.text.split(' ')
    // prettier-ignore
    const kind = ['omit', 'swap', 'typo', 'substitute', 'contraction', 'form', 'long',
      'unfinished', 'scoped', 'short-typo', 'exact'][i % 11]
    const quote = (q, scoped = false) => add(kind, q, id, p.ord, scoped ? id : null)
    const map = { contraction: expand, form: forms, substitute: synonyms }[kind]
    if (kind === 'long') {
      const long = rows.reduce((a, b) => (a.text.length > b.text.length ? a : b))
      add(kind, long.text.split(' ').slice(-12, -4).join(' '), id, long.ord)
    } else if (map) {
      // Sample a real occurrence and change its inflection or wording in place.
      for (const row of [...rows.slice(rows.indexOf(p)), ...rows.slice(0, rows.indexOf(p))]) {
        const w = row.text.split(' ')
        const j = w.findIndex((s, k) => k >= 3 && k + 3 < w.length && map.has(s))
        if (j < 0) continue
        w[j] = map.get(w[j])
        add(kind, w.slice(j - 3, j + 4).join(' '), id, row.ord)
        break
      }
    } else {
      const starts = words.map((_, j) => j).filter((j) => j >= 3 && j + 4 < words.length)
      const j = pick(
        starts.filter(
          (k) => words[k].length >= 5 && words[k] !== words[k + 1] && typo(words[k]) !== words[k]
        )
      )
      if (j !== undefined) {
        const w = words.slice(j - 3, j + 5)
        if (kind === 'omit') w.splice(3, 2)
        if (kind === 'swap') [w[3], w[4]] = [w[4], w[3]]
        if (kind === 'typo' || kind === 'short-typo') w[3] = typo(w[3])
        if (kind === 'unfinished') quote(w.slice(0, 4).join(' ').slice(0, -2))
        else if (kind === 'short-typo') quote(w.slice(2, 4).join(' '))
        else quote(w.join(' '), kind === 'scoped')
      }
    }

    // Mix full and partial tape lookups with printed paragraph labels.
    const suffix = /M$/i.test(no) ? ' morning' : /E$/i.test(no) ? ' evening' : ''
    // prettier-ignore
    switch (i % 10) {
      case 0: add('reference', p.label, id, p.ord, id); break
      case 1: add('number', no, id); break
      case 2: add('compact', no.replace('-', '').toLowerCase(), id); break
      case 3: if (date) add('date', date + suffix, id); break
      case 4: add('title', title, id); break
      case 5: add('partial-title', title.slice(0, Math.max(5, title.length - 4)), id); break
      case 6: if (/[a-z]{5,}/i.test(title)) add('title-typo', title.replace(/[a-z]{5,}/i, typo), id); break
      case 7: add('tape-reference', no + ' ¶' + p.label, id, p.ord); break
    }
  }

  // Challenge pairs. For a refrain repeated across many tapes, choose a
  // continuation which identifies exactly one paragraph in the full library.
  // The bare refrain has a deliberately arbitrary target, scored separately.
  const eligible = new Set(tapes.map((t) => t.id))
  const occurrences = db.prepare(`
    SELECT p.message_id AS id, p.ord, f.text FROM paragraph_fts f
    JOIN paragraphs p ON p.rowid=f.rowid WHERE paragraph_fts MATCH ? ORDER BY p.message_id, p.ord`)
  const unique = db.prepare('SELECT rowid FROM paragraph_fts WHERE paragraph_fts MATCH ? LIMIT 2')
  for (const refrain of refrains) {
    const hits = occurrences.all('"' + refrain + '"')
    if (new Set(hits.map((h) => h.id)).size < 50) continue
    const held = hits.filter((h) => eligible.has(h.id))
    for (let i = 0; i < 20 && held.length; i++) {
      const { id, ord, text } = pick(held)
      const tail = (' ' + text + ' ')
        .split(' ' + refrain + ' ')[1]
        ?.trim()
        .split(' ')
      if (!tail || tail.length < 5 || !tail.slice(0, 5).some((s) => s.length >= 5)) continue
      const continuation = tail.slice(0, 5).join(' ')
      const q = refrain + ' ' + continuation
      if (unique.all('"' + q + '"').length !== 1) continue
      add('ambiguous', refrain, id, ord)
      add('scoped-refrain', refrain, id, ord, id)
      add('shared-context', q, id, ord)
      add('shared-omission', refrain + ' ' + tail.slice(1, 5).join(' '), id, ord)
      add('shared-typo', refrain + ' ' + continuation.replace(/[a-z]{5,}/, typo), id, ord)
      break
    }
  }
  // Include one typing sequence per task, keeping the exact same target.
  const kinds = new Set(cases.map((c) => c.kind))
  for (const kind of kinds) pick(cases.filter((c) => c.kind === kind)).typing = true
  return cases
}
