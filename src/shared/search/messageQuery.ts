import { norm, stemsPair } from './fuzzy'

// Tape dates use YY-MMDD. Keep numeric lookups literal, including a session suffix.
// A full date can be followed by a paragraph label or a quote in the same box.
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
function suffix(s: string): string {
  return s === 'morning' || s === 'am' ? 'm' : s === 'evening' || s === 'pm' ? 'e' : s
}
export function tapeLookup(raw: string): { number: string; rest: string } | null {
  const text = raw.trim().toLowerCase()
  const tape = /^(?:19)?(\d\d)[-–— ]?(\d{4})([a-z]?)(?=$|[\s:#¶])/.exec(text)
  let number: string
  let rest: string
  if (tape) {
    number = tape[1] + tape[2] + tape[3]
    rest = text.slice(tape[0].length)
  } else {
    const iso = /^(?:19)?([3-9]\d)[-/](\d{1,2})[-/](\d{1,2})\b/.exec(text)
    const us = /^(\d{1,2})[/-](\d{1,2})[/-](?:19)?(\d{2})\b/.exec(text)
    const named = /^([a-z]+)\.?\s+(\d{1,2}),?\s+(?:19)?(\d{2})\b/.exec(text)
    const date = iso ?? us ?? named
    if (!date) return null
    const month = named ? months.indexOf(named[1].slice(0, 3)) + 1 : Number(iso ? iso[2] : date[1])
    const day = Number(iso ? iso[3] : date[2])
    if (!month || month > 12 || !day || day > 31) return null
    number =
      (iso ? iso[1] : date[3]) + String(month).padStart(2, '0') + String(day).padStart(2, '0')
    rest = text.slice(date[0].length)
  }
  const session = /^\s+(morning|evening|am|pm|m|e)(?=$|[\s:#¶])/.exec(rest)
  // "am glad" can be the beginning of a quote. Only consume AM/PM
  // as a suffix at the end of the date or before a paragraph reference.
  if (
    session &&
    number.length === 6 &&
    (!/^[ap]m$/.test(session[1]) || !/[a-z]/.test(rest.slice(session[0].length)))
  ) {
    number += suffix(session[1])
    rest = rest.slice(session[0].length)
  }
  return { number, rest: rest.replace(/^\s*:\s*/, '').trim() }
}

export function paragraphLabel(input: string): string | null {
  const label = /^(?:¶|#|para(?:graph)?\.?)?\s*((?:[a-z]-)?\d+)$/i.exec(input.trim())
  return label?.[1].toLowerCase() ?? null
}

// Only distances 0, 1 and 2 affect the scorer. Trim a common prefix and branch at
// most twice instead of allocating a DP matrix per pair. Adjacent swapped keys
// are a single typo, even in a four-letter word.
function edits(a: string, b: string, i: number, j: number, left: number): number {
  while (i < a.length && a[i] === b[j]) {
    i++
    j++
  }
  if (i === a.length || j === b.length) return a.length - i + b.length - j
  if (!left || Math.abs(a.length - i - b.length + j) > left) return 3
  const swap = a[i] === b[j + 1] && a[i + 1] === b[j]
  return (
    1 +
    Math.min(
      swap ? edits(a, b, i + 2, j + 2, left - 1) : 3,
      edits(a, b, i + 1, j + 1, left - 1),
      edits(a, b, i + 1, j, left - 1),
      edits(a, b, i, j + 1, left - 1)
    )
  )
}

export function messageDistance(token: string, word: string): number {
  if (token === word) return 0
  if (token.length < 3 || /\d/.test(token)) return 99
  if (word.startsWith(token)) return 1
  if (token[0] === word[0] && stemsPair(token, word)) return 1
  const max = token.length <= 4 ? 1 : 2
  return Math.abs(token.length - word.length) > max ? 99 : edits(token, word, 0, 0, max)
}

// Retain the literal query as the strongest signal. This alternative lets both
// “I'm” and “I am” reach the other spelling without changing the on-disk index.
const expansions = new Map(
  Object.entries({
    im: 'i am',
    ive: 'i have',
    youre: 'you are',
    theyre: 'they are',
    thats: 'that is',
    isnt: 'is not',
    arent: 'are not',
    wasnt: 'was not',
    werent: 'were not',
    dont: 'do not',
    doesnt: 'does not',
    didnt: 'did not',
    cant: 'cannot',
    couldnt: 'could not',
    wont: 'will not',
    wouldnt: 'would not',
    shouldnt: 'should not',
    havent: 'have not',
    hasnt: 'has not'
  })
)
const contractions = new Map(Array.from(expansions, ([short, long]) => [long, short]))
export function alternateWording(tokens: string[]): string[] | null {
  const out: string[] = []
  let changed = false
  for (let i = 0; i < tokens.length; i++) {
    const long = expansions.get(tokens[i])
    const short = contractions.get(tokens[i] + ' ' + tokens[i + 1]) ?? contractions.get(tokens[i])
    if (long) {
      out.push(...long.split(' '))
      changed = true
    } else if (short) {
      out.push(short)
      if (tokens[i] !== 'cannot') i++
      changed = true
    } else out.push(tokens[i])
  }
  return changed ? out : null
}

export const MESSAGE_WORD_RE = /[\p{L}\p{M}0-9]+(?:['’`][\p{L}\p{M}0-9]+|(?<=\d),(?=\d)[0-9]+)*/gu

// Translate a word index in the FTS text to the original UTF-16 offset. Keep
// apostrophes and digit separators within words just as norm() does.
export function rawWordStart(text: string, index: number): number {
  for (const m of text.matchAll(MESSAGE_WORD_RE)) {
    const token = norm(m[0])
    if (!token) continue
    if (index === 0) return m.index
    index -= token.split(' ').length
  }
  return 0
}
