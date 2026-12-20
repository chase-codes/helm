/* eslint-disable @typescript-eslint/explicit-function-return-type -- plain JS script */
// Fresh paragraph targets from the reserved fifth of tapes. This runs against
// the isolated snapshot, before scoring. It never calls the repo or examines ranks.

// Manually phrased queries for passages selected directly from the transcript. A pair
// of clues identifies each source even when two imports number it differently.
// prettier-ignore
const recollections = [
  ['47-1207', 'vandalia', 'visitation', 'visit of the angel in vandalia illinois'],
  ['61-0101', 'supermarket', 'rattlesnake', 'buy locusts and rattlesnakes at the grocery store'],
  ['60-1127E', 'squirrels', 'ministry', 'story about squirrels a new ministry'],
  ['54-1114', 'wedding', 'possessor', 'isaac and rebecca came out of the wedding'],
  ['64-0830M', 'eagle', 'coyote', 'brown eagle and the coyote howling'],
  ['60-0802', 'lion', 'paw', 'lion with his paw stuck in my side'],
  ['59-1001', 'eraser', 'pencil', 'pencil without an eraser i never make mistakes'],
  ['60-0401M', 'postage', 'attic', 'little boy found a yellow stamp in the attic'],
  ['55-0224', 'telephone', 'eternity', 'telephone plugged into eternity'],
  ['61-0123', 'thunder', 'prophet', 'still small voice not the thunder that got the prophet'],
  ['59-0612', 'blanket', 'baby', 'woman with the baby wrapped in a blanket']
]

// Spoken substitutions, including irregular verbs and expanded contractions.
// prettier-ignore
const changed = new Map([
  ['said', 'told'], ['told', 'said'], ['says', 'said'], ['speaking', 'talking'],
  ['saw', 'seen'], ['came', 'come'], ['believing', 'believe'], ['knew', 'know'],
  ['little', 'small'], ['boy', 'child'], ['children', 'kids'], ['man', 'fellow'],
  ['spirit', 'ghost'], ['ghost', 'spirit'], ['preacher', 'minister'], ['church', 'assembly'],
  ['ive', 'i have'], ['didnt', 'did not'], ['wont', 'will not'], ['wasnt', 'was not'],
  ['dont', 'do not'], ['couldnt', 'could not'], ['cant', 'cannot'], ['youre', 'you are']
])

// Fixed before sampling. The full refrain is shared across at least twenty
// tapes. A nearby word distinguishes a single paragraph among those repeats.
// prettier-ignore
const refrains = [
  'jesus christ the same yesterday', 'in the name of the lord jesus christ',
  'the baptism of the holy ghost', 'the lord bless you', 'the kingdom of heaven',
  'with all your heart', 'in the last days', 'the pillar of fire',
  'the angel of the lord', 'the blood of jesus christ', 'the son of man',
  'the laying on of hands', 'i want you to notice', 'the word was made flesh',
  'the lord jesus christ', 'by the grace of god'
]

export function memoryCases(db, previous, seed = 0x51d3ce1) {
  const tapes = db.prepare('SELECT id, tape_no AS no FROM messages ORDER BY id').all()
  const held = tapes.filter((_, i) => i % 5 === 4)
  const reserved = new Set(held.map((t) => t.id))
  const priorTargets = new Set(previous.map((r) => JSON.stringify([r.id, r.ord])))
  const priorQueries = new Set(previous.map((r) => r.q.trim().toLowerCase()))
  const out = []
  function add(kind, q, { id, ord }, scope = null) {
    const key = JSON.stringify([id, ord])
    if (!reserved.has(id) || priorTargets.has(key) || priorQueries.has(q.toLowerCase()))
      return false
    priorTargets.add(key)
    priorQueries.add(q.toLowerCase())
    out.push({ q, id, ord, scope, kind: 'memory-' + kind, split: 'heldout' })
    return true
  }

  const pick = (items) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return items[Math.floor((seed / 2 ** 32) * items.length)]
  }
  const rows = db.prepare(`
    SELECT message_id AS id, ord, f.text FROM paragraphs p JOIN paragraph_fts f ON f.rowid=p.rowid
    WHERE message_id=? ORDER BY ord`)
  for (const [id, a, b, q] of recollections) {
    const source = rows.all(id).filter((r) => r.text.includes(a) && r.text.includes(b))
    if (source.length === 1) add('manual', q, source[0])
  }

  const freq = new Map(
    db
      .prepare('SELECT term,doc FROM paragraph_vocab')
      .all()
      .map((r) => [r.term, r.doc])
  )
  const distinctive = (w) => /^[a-z]{4,}$/.test(w) && freq.get(w) <= 2000
  const overlap = db.prepare(`
    SELECT p.message_id AS id, p.ord, f.text FROM paragraph_fts f JOIN paragraphs p ON p.rowid=f.rowid
    WHERE paragraph_fts MATCH ? ORDER BY p.message_id,p.ord`)
  const used = new Set()
  for (const phrase of refrains) {
    const hits = overlap.all('"' + phrase + '"')
    if (new Set(hits.map((r) => r.id)).size < 20) continue
    const counts = new Map()
    for (const r of hits) {
      for (const word of new Set(r.text.split(' '))) counts.set(word, (counts.get(word) ?? 0) + 1)
    }
    const options = hits.filter((r) => reserved.has(r.id) && !used.has(r.id))
    let taken = 0
    while (options.length && taken < 5) {
      const r = pick(options)
      options.splice(options.indexOf(r), 1)
      if (used.has(r.id)) continue
      const tail = (' ' + r.text + ' ')
        .split(' ' + phrase + ' ')[1]
        ?.trim()
        .split(' ')
        .slice(0, 10)
      const clue = tail?.find((w) => distinctive(w) && counts.get(w) === 1)
      if (!clue) continue
      const shorter = phrase.replace(/\b(the|of|to|your|all) /, '')
      if (add('contrast', shorter + ' ' + clue, r)) {
        taken++
        used.add(r.id)
      }
    }
  }

  // Spread the rest across the entire reserved population. Every example has
  // a different source paragraph, even across the scoped and global trials.
  for (const [i, { id, no }] of held.entries()) {
    const paragraphs = rows.all(id).filter((r) => r.text.length >= 80)
    const tasks = [i % 2 ? 'substitute-gap' : 'misspell-gap', i % 2 ? 'short' : 'short-slip']
    if (!used.has(id)) tasks.push(i % 3 ? 'keywords' : 'scoped')
    if (/[ME]$/.test(no) && tapes.some((t) => t.no !== no && t.no.slice(0, 7) === no.slice(0, 7))) {
      tasks.push('session')
    }
    for (const kind of tasks) {
      for (let trial = 0; trial < 50 && paragraphs.length; trial++) {
        const p = pick(paragraphs)
        if (priorTargets.has(JSON.stringify([p.id, p.ord]))) continue
        const words = p.text.split(' ')
        const swap = (w) => w.replace(/^(.{2})([a-z])(?!\2)([a-z])/, '$1$3$2')
        const j = pick(
          words
            .map((_, k) => k)
            .filter((k) => k >= 4 && k + 6 < words.length && distinctive(words[k]))
        )
        if (j === undefined) continue
        const w = words.slice(j - 4, j + 7)
        let q
        if (kind === 'substitute-gap') {
          const at = w.findIndex(
            (s, k) => changed.has(s) && (k === 1 || k === 2 || k === 3 || k === 5)
          )
          if (at < 0) continue
          w[at] = changed.get(w[at])
          w.splice(6, 2)
          q = w.slice(1).join(' ')
        } else if (kind === 'misspell-gap') {
          if (swap(w[4]) === w[4]) continue
          w[4] = swap(w[4])
          w.splice(1, 2)
          q = w.slice(0, 7).join(' ')
        } else if (kind === 'short' || kind === 'short-slip') {
          // A two-word fragment, separated by one or two forgotten words.
          const other = w.slice(6, 8).find((s) => s.length >= 4 && s !== w[4])
          if (!other || (kind === 'short-slip' && swap(w[4]) === w[4])) continue
          q = (kind === 'short-slip' ? swap(w[4]) : w[4]) + ' ' + other
        } else if (kind === 'keywords') {
          const keys = [...new Set(w.filter((s) => s.length >= 4 && freq.get(s) <= 8000))]
          if (keys.length < 3) continue
          q = [w[4], ...keys.filter((s) => s !== w[4])].slice(0, 4).join(' ')
        } else {
          // The operator knows the tape but remembers only the two ends of a passage.
          q = [...w.slice(0, 2), ...w.slice(4, 6), ...w.slice(8, 10)].join(' ')
          if (kind === 'session') {
            const date = no.slice(0, 7)
            q = date + (no.endsWith('M') ? ' morning ' : ' evening ') + q
          }
        }
        if (add(kind, q, p, kind === 'scoped' ? id : null)) break
      }
    }
  }
  return out
}
