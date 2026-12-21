import { beforeEach, describe, expect, test } from 'vitest'
import type Database from 'better-sqlite3'
import { openTestDb } from './testDb'
import { createBiblesRepo, type BiblesRepo } from './biblesRepo'
import { createMessagesRepo } from './messagesRepo'
import { createScheduleRepo, type ScheduleRepo } from './scheduleRepo'
import { createMessagesScheduleRepo, type MessagesScheduleRepo } from './messagesScheduleRepo'
import { createNotesImport, type NotesImport } from './notesImport'
import type { NotesRow } from '../shared/notes/review'

const JOHN1 = [
  'In the beginning was the Word, and the Word was with God, and the Word was God.',
  'The same was in the beginning with God.',
  'All things were made by him; and without him was not any thing made that was made.',
  'In him was life; and the life was the light of men.',
  'And the light shineth in darkness; and the darkness comprehended it not.',
  'There was a man sent from God, whose name was John.',
  'The same came for a witness, to bear witness of the Light, that all men through him might believe.',
  'He was not that Light, but was sent to bear witness of that Light.'
]
const GEN1 = [
  'In the beginning God created the heaven and the earth.',
  'And the earth was without form, and void; and darkness was upon the face of the deep.',
  'And God said, Let there be light: and there was light.',
  'And God saw the light, that it was good: and God divided the light from the darkness.',
  'And God called the light Day, and the darkness he called Night. And the evening and the morning were the first day.',
  'And God said, Let there be a firmament in the midst of the waters.',
  'And God made the firmament, and divided the waters which were under the firmament.',
  'And God called the firmament Heaven. And the evening and the morning were the second day.'
]
const ROM8_28 =
  'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.'

const chapter = (
  n: number,
  texts: string[],
  first = 1
): { n: number; verses: { n: number; text: string }[] } => ({
  n,
  verses: texts.map((text, i) => ({ n: first + i, text }))
})

let db: Database.Database
let bibles: BiblesRepo
let schedule: ScheduleRepo
let quoteSchedule: MessagesScheduleRepo
let notes: NotesImport

const P76 =
  'Now, the Rapture is made up of three things. First is a shout, then a voice, and then a trump. Let us study each of them tonight.'
const P77 =
  'A shout means a message going forth. It is the living Bread of Life bringing forth the Bride.'

beforeEach(() => {
  db = openTestDb()
  bibles = createBiblesRepo(db)
  bibles.install({
    id: 'kjv',
    abbr: 'KJV',
    name: 'King James Version',
    language: 'en',
    books: [
      { name: 'Genesis', chapters: [chapter(1, GEN1)] },
      {
        name: 'John',
        chapters: [
          chapter(1, JOHN1),
          chapter(2, ['And the third day there was a marriage in Cana of Galilee.'])
        ]
      },
      {
        name: 'Romans',
        chapters: [
          ...[1, 2, 3, 4, 5, 6, 7].map((n) => chapter(n, [`Placeholder for Romans chapter ${n}.`])),
          chapter(8, [
            ...Array.from({ length: 27 }, (_, i) => `Placeholder for Romans eight verse ${i + 1}.`),
            ROM8_28
          ])
        ]
      }
    ]
  })
  const messages = createMessagesRepo(db)
  messages.installIndex([
    { id: 'rapture', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 }
  ])
  messages.installSermon(
    'rapture',
    [
      { label: '75', text: 'Let us bow our heads for a word of prayer before we open the Book.' },
      { label: '76', text: P76 },
      { label: '77', text: P77 }
    ],
  )
  schedule = createScheduleRepo(db)
  quoteSchedule = createMessagesScheduleRepo(db)
  notes = createNotesImport({ bibles, messages, schedule, quoteSchedule })
})

const rows = async (text: string): Promise<NotesRow[]> => (await notes.review(text)).rows
const titles = (r: NotesRow): string[] => r.choices.map((c) => `${c.label}|${c.title}`)

describe('the header against what is printed under it', () => {
  test('header and printed verses agree: one row, no flag', async () => {
    const [r, ...rest] = await rows(`John 1:1-3\n${JOHN1.slice(0, 3).join(' ')}\n\nMy first point.`)
    expect(rest).toEqual([])
    expect(r).toMatchObject({ kind: 'verse', flag: null, checked: true, line: 1 })
    expect(titles(r)).toEqual(['|John 1:1–3'])
    expect(r.choices[0].preview).toMatch(/^In the beginning was the Word/)
  })

  test('an extra verse printed under the header is included, and flagged', async () => {
    const [r] = await rows(`John 1:1-3\n${JOHN1.slice(0, 4).join('\n')}`)
    expect(r.flag).toEqual({
      tone: 'check',
      text: 'The header says John 1:1–3. Printed under it: John 1:1–4.'
    })
    expect(titles(r)).toEqual(['As printed|John 1:1–4', 'As headed|John 1:1–3'])
    expect(r.chosen).toBe(0)
    expect(r.checked).toBe(true)
  })

  test('verse numbers in the pasted text do not hide the verses', async () => {
    const printed = JOHN1.slice(0, 4)
      .map((t, i) => `${i + 1} ${t}`)
      .join(' ')
    const [r] = await rows(`St. John 1:1-3 ${printed}`)
    expect(titles(r)).toEqual(['As printed|John 1:1–4', 'As headed|John 1:1–3'])
  })

  test('fewer verses printed than the header names: the header stands, flagged', async () => {
    const [r] = await rows(`John 1:1-5\n${JOHN1.slice(0, 2).join(' ')}`)
    expect(r.flag?.tone).toBe('check')
    expect(titles(r)).toEqual(['As headed|John 1:1–5', 'As printed|John 1:1–2'])
  })

  test('header and printed verses that only overlap offer both', async () => {
    const [r] = await rows(`John 1:1-2\n${JOHN1.slice(1, 4).join(' ')}`)
    expect(titles(r)).toEqual(['Both|John 1:1–4', 'As headed|John 1:1–2', 'As printed|John 1:2–4'])
  })

  test('a refrain is claimed by the verse printed, not by every verse that shares it', async () => {
    // Genesis 1:8 ends with the same words as 1:5 but for one.
    const [r] = await rows(`Genesis 1:3-5\n${GEN1.slice(2, 5).join(' ')}`)
    expect(r.flag).toBeNull()
    expect(titles(r)).toEqual(['|Genesis 1:3–5'])
  })

  test('a changed word or two still matches', async () => {
    const loose =
      'In the beginning was the Word and the Word was with God and the word was God. The same was in the begining with God.'
    const [r] = await rows(`John 1:1\n${loose}`)
    expect(titles(r)).toEqual(['As printed|John 1:1–2', 'As headed|John 1:1'])
  })

  test('a bare chapter over printed verses means those verses', async () => {
    const [r] = await rows(`John 1\n${JOHN1.slice(0, 2).join(' ')}`)
    expect(r.flag).toBeNull()
    expect(titles(r)).toEqual(['|John 1:1–2'])
  })

  test('a bare chapter with nothing printed is the whole chapter, and says so', async () => {
    const [r] = await rows('Scripture reading: John 1\n\nMy first point is about beginnings.')
    expect(titles(r)).toEqual(['|John 1:1–8'])
    expect(r.flag).toEqual({ tone: 'info', text: 'The whole chapter: the notes name no verses.' })
  })

  test('the words under a header that points somewhere else are named', async () => {
    const [r] = await rows(`John 1:1\n${ROM8_28}`)
    expect(r.flag).toEqual({
      tone: 'check',
      text: 'The header says John 1:1. The words under it are Romans 8:28.'
    })
    expect(titles(r)).toEqual([
      'Both|John 1:1; Romans 8:28',
      'As headed|John 1:1',
      'As printed|Romans 8:28'
    ])
  })

  test('a verse mentioned far down in the sermon is not printed under the header', async () => {
    const filler = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ')
    const [r] = await rows(`John 1:1\n${JOHN1[0]}\n${filler}\n${JOHN1[4]}`)
    expect(r.flag).toBeNull()
    expect(titles(r)).toEqual(['|John 1:1'])
  })

  test('a numbered outline under a reference is not a run of verses', async () => {
    const [r] = await rows(
      'John 1:1\n1. The Word is eternal\n2. The Word is personal\n3. The Word is God'
    )
    expect(r.flag).toBeNull()
    expect(titles(r)).toEqual(['|John 1:1'])
  })

  test('another translation is read from its verse numbers', async () => {
    const text =
      'John 1:1-2\n1 At the start the Word already was. 2 He was with God at the start. 3 Everything came to be through him.'
    const [r] = await rows(text)
    expect(titles(r)).toEqual(['As printed|John 1:1–3', 'As headed|John 1:1–2'])
    expect(r.flag?.text).toMatch(/Read from the verse numbers/)
  })

  test('a chapter or verse the Bible does not have is flagged', async () => {
    const [a, b] = await rows('John 9:1 and John 1:4-99')
    expect(a).toMatchObject({ kind: 'note', choices: [], checked: false })
    expect(a.flag?.text).toBe('John has 2 chapters, so there is no chapter 9.')
    expect(titles(b)).toEqual(['|John 1:4–8'])
    expect(b.flag).toEqual({ tone: 'check', text: 'John 1 has 8 verses.' })
  })

  test('each verse under its own header joins into one reading', async () => {
    const text = JOHN1.slice(0, 3)
      .map((t, i) => `John 1:${i + 1} ${t}`)
      .join('\n')
    const got = await rows(text)
    expect(got).toHaveLength(1)
    expect(titles(got[0])).toEqual(['|John 1:1–3'])
  })

  test('everything comes back in the order of the notes', async () => {
    const got = await rows(`Romans 8:28\nThen 65-1204 par. 76\nThen John 1:1, 3 and Genesis 1:1`)
    expect(got.map((r) => r.choices[0].title)).toEqual([
      'Romans 8:28',
      '¶76',
      'John 1:1, 3',
      'Genesis 1:1'
    ])
    expect(got[2].choices[0].readings).toEqual([
      { book: 'John', ch: 1, from: 1, to: 1 },
      { book: 'John', ch: 1, from: 3, to: 3 }
    ])
  })
})

describe('tapes', () => {
  test('a paragraph named beside the tape number files that paragraph', async () => {
    const [r] = await rows('65-1204 The Rapture ¶76')
    expect(r).toMatchObject({ kind: 'quote', meta: 'The Rapture · 65-1204', flag: null })
    expect(r.choices[0].quotes).toEqual([{ msgId: 'rapture', ord: 1, label: '76', part: null }])
  })

  test('a pasted quote is found by its words, and only the sentences that are there', async () => {
    const [r] = await rows(
      '65-1204 - The Rapture\nRev. William Marrion Branham\n\n76 Now, the Rapture is made up of three things. First is a shout, then a voice, and then a trump.'
    )
    expect(r.flag).toBeNull()
    expect(titles(r)).toEqual(['|¶76 (part)'])
    expect(r.choices[0].quotes).toEqual([
      { msgId: 'rapture', ord: 1, label: '76', part: { from: 0, to: 1 } }
    ])
  })

  test('a paragraph pasted whole is filed whole, short sentences and all', async () => {
    const messages = createMessagesRepo(db)
    messages.installIndex([
      { id: 'seal', tapeNo: '63-0318', title: 'The First Seal', date: '', durationS: 1 }
    ])
    const text =
      'See? Now watch what the Lamb does when He takes the Book in His hand. He opens it. Amen.'
    messages.installSermon('seal', [{ label: '12', text }])
    const [r] = await rows(`63-0318 The First Seal\n12 ${text}`)
    expect(r.choices[0].quotes).toEqual([{ msgId: 'seal', ord: 0, label: '12', part: null }])
  })

  test('the number beside the quote disagrees with the words printed: both, flagged', async () => {
    const [r] = await rows(`65-1204 The Rapture\n76 ${P77}`)
    expect(r.flag).toEqual({
      tone: 'check',
      text: 'The notes say ¶76. The words printed are from ¶77.'
    })
    expect(titles(r)).toEqual(['Both|¶76–77', 'As numbered|¶76', 'As printed|¶77'])
  })

  test('a quote that runs on into the next paragraph files both', async () => {
    const [r] = await rows(`65-1204 par. 76\n${P76} ${P77}`)
    expect(titles(r)).toEqual(['As printed|¶76–77', 'As numbered|¶76'])
  })

  test("the pastor's own numbered points under a tape number are not paragraphs", async () => {
    const [r] = await rows('65-1204 The Rapture\n1. A shout\n2. A voice\n3. A trump')
    expect(r).toMatchObject({ kind: 'note', choices: [] })
    expect(r.flag?.tone).toBe('info')
  })

  test('a tape that is not in the library, and a paragraph the tape does not have', async () => {
    const [a, b] = await rows('63-0318 ¶12\n65-1204 ¶400')
    expect(a.flag).toEqual({ tone: 'check', text: 'Tape 63-0318 is not in the library.' })
    expect(b.flag).toEqual({ tone: 'check', text: 'Tape 65-1204 has no ¶400.' })
  })
})

describe('lines in quotation marks with no reference', () => {
  test('scripture is found by its words', async () => {
    const [r] = await rows(`He said, “${ROM8_28}” and sat down.`)
    expect(r.kind).toBe('verse')
    expect(titles(r)).toEqual(['|Romans 8:28'])
    expect(r.flag).toEqual({ tone: 'info', text: 'No reference in the notes. Found by its words.' })
  })

  test('a tape quote is found by its words', async () => {
    const [r] = await rows(`The prophet said, "${P77}"`)
    expect(r).toMatchObject({ kind: 'quote', meta: 'The Rapture · 65-1204' })
    expect(titles(r)).toEqual(['|¶77'])
  })

  test('the verse printed in quotation marks under its header is not listed twice', async () => {
    const got = await rows(`John 1:1 “${JOHN1[0]}”`)
    expect(got).toHaveLength(1)
  })

  test('words found nowhere are listed, and file nothing', async () => {
    const [r] = await rows('My grandmother always said, "A stitch in time saves nine, young man."')
    expect(r).toMatchObject({ kind: 'note', choices: [], checked: false })
  })
})

describe('filing', () => {
  test('rows already in the schedule, or said twice in one spot, start unticked', async () => {
    schedule.add({ book: 'Romans', ch: 8, from: 28, to: 28 })
    const got = await rows('Romans 8:28, John 1:1, then John 1:1 again')
    expect(got.map((r) => [r.checked, r.flag?.text ?? null])).toEqual([
      [false, 'Already in the schedule.'],
      [true, null],
      [false, 'Same as the one just above.']
    ])
  })

  test('a verse he comes back to later in the notes is filed again', async () => {
    const between =
      'He walks through what this means for the church today, point by point. '.repeat(12)
    const got = await rows(
      `John 1:1\n${JOHN1[0]}\n\n${between}\n\nRomans 8:28\n\nNow back to John 1:1 to close.`
    )
    expect(got.map((r) => [titles(r)[0], r.checked, r.flag?.text ?? null])).toEqual([
      ['|John 1:1', true, null],
      ['|Romans 8:28', true, null],
      ['|John 1:1', true, 'Also on line 1. Filed again here.']
    ])
  })

  test('the same verse far further down counts as coming back, even with nothing between', async () => {
    const between =
      'He walks through what this means for the church today, point by point. '.repeat(12)
    const got = await rows(`John 1:1\n${JOHN1[0]}\n\n${between}\n\nJohn 1:1`)
    expect(got.map((r) => r.checked)).toEqual([true, true])
  })

  test('a single quote in the notes is distinct from a scheduled range starting there', async () => {
    quoteSchedule.add('rapture', 1, null, { endOrd: 2 })
    expect((await rows('65-1204 ¶76'))[0].checked).toBe(true)
    quoteSchedule.add('rapture', 1)
    expect((await rows('65-1204 ¶76'))[0].checked).toBe(false)
  })

  test('a quote he comes back to later is filed again', async () => {
    const got = await rows(`65-1204 ¶76\n\nRomans 8:28\n\n65-1204 ¶76`)
    expect(got.map((r) => [r.kind, r.checked])).toEqual([
      ['quote', true],
      ['verse', true],
      ['quote', true]
    ])
  })

  test('a header and the same verses right under it, each with its own reference, are one row', async () => {
    const got = await rows(
      `John 1:1-3\nJohn 1:1 ${JOHN1[0]}\nJohn 1:2 ${JOHN1[1]}\nJohn 1:3 ${JOHN1[2]}\n\nMy first point.`
    )
    expect(got).toHaveLength(1)
    expect(titles(got[0])).toEqual(['|John 1:1–3'])
    expect(got[0]).toMatchObject({ flag: null, checked: true, source: 'John 1:1-3' })
  })

  test('...and an extra verse printed that way is still flagged against the header', async () => {
    const got = await rows(
      `John 1:1-2\nJohn 1:1 ${JOHN1[0]}\nJohn 1:2 ${JOHN1[1]}\nJohn 1:3 ${JOHN1[2]}`
    )
    expect(got).toHaveLength(1)
    expect(titles(got[0])).toEqual(['As printed|John 1:1–3', 'As headed|John 1:1–2'])
    expect(got[0].flag?.text).toBe('The header says John 1:1–2. Printed under it: John 1:1–3.')
  })

  test('a bare chapter over verses printed with their own references means those verses', async () => {
    const got = await rows(`John 1\nJohn 1:1 ${JOHN1[0]}\nJohn 1:2 ${JOHN1[1]}`)
    expect(got).toHaveLength(1)
    expect(titles(got[0])).toEqual(['|John 1:1–2'])
  })

  test('a header followed by a different reading keeps both rows', async () => {
    const got = await rows(`John 1:1-3\nGenesis 1:1 ${GEN1[0]}`)
    expect(got.map((r) => titles(r))).toEqual([['|John 1:1–3'], ['|Genesis 1:1']])
  })

  test('file adds to both schedules in order and reports what it made', () => {
    schedule.add({ book: 'Romans', ch: 8, from: 28, to: 28 })
    const filed = notes.file({
      readings: [
        { book: 'John', ch: 1, from: 1, to: 4 },
        { book: 'Romans', ch: 8, from: 28, to: 28 },
        { book: 'Genesis', ch: 1, from: 1, to: 1 }
      ],
      quotes: [{ msgId: 'rapture', ord: 1, part: { from: 0, to: 1 } }]
    })
    // Romans 8:28 was there already and was ticked all the same: it files again.
    expect(schedule.list().map((r) => `${r.book} ${r.ch}:${r.from}-${r.to}`)).toEqual([
      'Romans 8:28-28',
      'John 1:1-4',
      'Romans 8:28-28',
      'Genesis 1:1-1'
    ])
    expect(filed.readingIds).toHaveLength(3)
    expect(filed.quoteIds).toEqual(quoteSchedule.list().map((q) => q.id))
    expect(quoteSchedule.list()[0]).toMatchObject({ label: '76', part: { from: 0, to: 1 } })
  })

  test('file adds a reading and a quote named twice in the picks twice', () => {
    const filed = notes.file({
      readings: [
        { book: 'John', ch: 1, from: 1, to: 1 },
        { book: 'Genesis', ch: 1, from: 1, to: 1 },
        { book: 'John', ch: 1, from: 1, to: 1 }
      ],
      quotes: [
        { msgId: 'rapture', ord: 1, part: null },
        { msgId: 'rapture', ord: 1, part: null }
      ]
    })
    expect(filed.readingIds).toHaveLength(3)
    expect(filed.quoteIds).toHaveLength(2)
  })

  test('file ignores malformed rows', () => {
    const filed = notes.file({
      readings: [
        { book: 'John', ch: 1, from: 3, to: 1 },
        { book: 5, ch: 1, from: 1, to: 1 } as never
      ],
      quotes: [{ msgId: 'rapture', ord: 'x' } as never]
    })
    expect(filed).toEqual({ readingIds: [], quoteIds: [] })
  })
})

test('with no Bible installed, references are listed as written', async () => {
  const empty = openTestDb()
  const n = createNotesImport({
    bibles: createBiblesRepo(empty),
    messages: createMessagesRepo(empty),
    schedule: createScheduleRepo(empty),
    quoteSchedule: createMessagesScheduleRepo(empty)
  })
  const res = await n.review('John 1:1-3 and 65-1204')
  expect(res).toMatchObject({ hasBible: false, hasTapes: false })
  expect(res.rows[0].choices[0].readings).toEqual([{ book: 'John', ch: 1, from: 1, to: 3 }])
  expect(res.rows[1].flag?.text).toBe(
    'Tape 65-1204 is not in the library. Install the tapes in Settings → Message.'
  )
})

describe('found in review', () => {
  const numbered = (from: number, to: number): string =>
    JOHN1.slice(from - 1, to)
      .map((t, i) => `${from + i} ${t}`)
      .join(' ')

  test('a verse number after a name in the printed text is not a new reference', async () => {
    // "...whose name was John. 7 The same came..." reads like "John 7".
    const all = await rows(`John 1:1-6\n${numbered(1, 8)}\n\nMy first point.`)
    expect(all).toHaveLength(1)
    expect(titles(all[0])).toEqual(['As printed|John 1:1–8', 'As headed|John 1:1–6'])
    expect(all[0].flag?.text).toBe('The header says John 1:1–6. Printed under it: John 1:1–8.')
  })

  test('a real reference after printed text still gets its own row', async () => {
    const all = await rows(
      `John 1:1-2\n${numbered(1, 2)}\nJohn 2:1\nAnd the third day there was a marriage in Cana of Galilee.`
    )
    expect(all.map((r) => titles(r))).toEqual([['|John 1:1–2'], ['|John 2:1']])
  })

  test('text written before its reference is read too', async () => {
    const all = await rows(
      `My text today.\n\n"${JOHN1.slice(0, 4).join(' ')}" (John 1:1-3)\n\nNext point.`
    )
    expect(all).toHaveLength(1)
    expect(all[0].flag?.text).toBe('The header says John 1:1–3. Printed before it: John 1:1–4.')
    expect(titles(all[0])).toEqual(['As printed|John 1:1–4', 'As headed|John 1:1–3'])
  })

  test('text under one header is not read again as text before the next', async () => {
    const all = await rows(
      `John 1:1-2\n${JOHN1.slice(0, 3).join(' ')}\n\nAs we saw in John 1:1, the Word.`
    )
    expect(titles(all[0])).toEqual(['As printed|John 1:1–3', 'As headed|John 1:1–2'])
    // Not read as its own text a second time; and, named again in the same spot, unticked.
    expect(titles(all[1])).toEqual(['|John 1:1'])
    expect(all[1]).toMatchObject({
      checked: false,
      flag: { tone: 'info', text: 'Part of the one just above.' }
    })
  })

  test('words that belong to the reference after them are not a slip under the one before', async () => {
    const all = await rows(`See John 1:1.\n\n${ROM8_28} (Romans 8:28)`)
    expect(all.map((r) => [titles(r), r.flag])).toEqual([
      [['|John 1:1'], null],
      [['|Romans 8:28'], null]
    ])
  })

  test('several references on one line share the text under the last', async () => {
    const all = await rows(
      `John 1:1-3; Romans 8:28; Genesis 1:1\n${JOHN1.slice(0, 4).join(' ')}\n${ROM8_28}\n${GEN1[0]}`
    )
    expect(all.map((r) => titles(r))).toEqual([
      ['As printed|John 1:1–4', 'As headed|John 1:1–3'],
      ['|Romans 8:28'],
      ['|Genesis 1:1']
    ])
    expect(all[1].flag).toBeNull()
    expect(all[2].flag).toBeNull()
  })

  test('two references to one chapter on a line each keep their own verses', async () => {
    const all = await rows(`John 1:1 and John 1:3\n${JOHN1[0]} ${JOHN1[2]}`)
    expect(all.map((r) => [titles(r), r.flag])).toEqual([
      [['|John 1:1'], null],
      [['|John 1:3'], null]
    ])
  })

  test('a misspelt book says how it was read', async () => {
    const [r] = await rows('Geneses 1:1')
    expect(titles(r)).toEqual(['|Genesis 1:1'])
    expect(r.flag).toEqual({ tone: 'info', text: 'Read as Genesis.' })
  })

  test('a whole chapter named in passing is listed but not ticked', async () => {
    const [r] = await rows('Now John 1 tells us where it all began.')
    expect(titles(r)).toEqual(['|John 1:1–8'])
    expect(r.checked).toBe(false)
    expect(r.flag).toEqual({
      tone: 'info',
      text: 'A whole chapter, named in passing. Tick it to add.'
    })
  })

  test('numbered points further down are not verse numbers', async () => {
    const [r] = await rows(
      'Romans 8:1\nPaul is writing to the church at Rome and he wants them to see something here today.\n1 Walk after the Spirit\n2 Be free from the law'
    )
    expect(r.flag).toBeNull()
    expect(titles(r)).toEqual(['|Romans 8:1'])
  })

  test('a book the installed Bible does not have says so', async () => {
    const [r] = await rows('Jude 1:3')
    expect(r.kind).toBe('note')
    expect(r.flag?.text).toBe('Jude is not in the installed Bible.')
  })

  describe('a tape number without its letter', () => {
    beforeEach(() => {
      const messages = createMessagesRepo(db)
      messages.installIndex([
        { id: 'rapture', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 },
        { id: 'am', tapeNo: '64-0823M', title: 'Questions And Answers', date: '', durationS: 1 },
        { id: 'pm', tapeNo: '64-0823E', title: 'Questions And Answers', date: '', durationS: 1 },
        { id: 'one', tapeNo: '63-0318', title: 'The First Seal', date: '', durationS: 1 }
      ])
      messages.installSermon(
        'am',
        [
          {
            label: '5',
            text: 'Good morning, friends. It is a privilege to be here again this morning in the tabernacle.'
          }
        ],
      )
      messages.installSermon(
        'pm',
        [
          {
            label: '5',
            text: 'The evening service is a time when we answer the questions the people have written out.'
          }
        ],
      )
      messages.installSermon(
        'one',
        [
          {
            label: '12',
            text: 'The first seal is opened and a thunder sounds out across the heavens tonight.'
          }
        ],
      )
      notes = createNotesImport({ bibles, messages, schedule, quoteSchedule })
    })

    test('the printed words say which tape of the day it is', async () => {
      const [r] = await rows(
        '64-0823\nThe evening service is a time when we answer the questions the people have written out.'
      )
      expect(r.kind).toBe('quote')
      expect(r.choices[0].quotes[0].msgId).toBe('pm')
      expect(r.flag).toEqual({
        tone: 'info',
        text: 'The notes say 64-0823. The library has 64-0823M and 64-0823E. The words are from 64-0823E.'
      })
    })

    test('with only a paragraph number, the operator picks the tape', async () => {
      const [r] = await rows('64-0823 ¶5')
      expect(titles(r)).toEqual(['64-0823M|¶5', '64-0823E|¶5'])
      expect(r.flag?.tone).toBe('check')
    })

    test('a letter the library does not use falls back to the day', async () => {
      const [r] = await rows('63-0318E ¶12')
      expect(titles(r)).toEqual(['|¶12'])
      expect(r.flag).toEqual({ tone: 'info', text: 'Read as 63-0318.' })
    })
  })

  test('a quote written before its tape number is read, once', async () => {
    const all = await rows(`Brother Branham said:\n"${P76}"\n(65-1204)\n\nMy next point.`)
    expect(all).toHaveLength(1)
    expect(all[0].kind).toBe('quote')
    expect(titles(all[0])).toEqual(['|¶76'])
  })

  test('a reference inside a printed quote is part of the quote', async () => {
    const messages = createMessagesRepo(db)
    messages.installIndex([
      { id: 'q', tapeNo: '63-0728', title: 'Christ Is The Mystery', date: '', durationS: 1 }
    ])
    messages.installSermon(
      'q',
      [
        {
          label: '40',
          text: 'Now we read in Saint John 1:1 that the Word was there from the start, and that same Word is here with us today.'
        }
      ],
    )
    notes = createNotesImport({ bibles, messages, schedule, quoteSchedule })
    const all = await rows(
      '63-0728\nNow we read in Saint John 1:1 that the Word was there from the start, and that same Word is here with us today.'
    )
    expect(all).toHaveLength(1)
    expect(all[0].kind).toBe('quote')
  })
})

describe('found in the second review', () => {
  test('a chapter announced in a sentence, then given as a header, files once, ticked', async () => {
    const got = await rows('Now John 1 tells us where it all began.\nJohn 1\n\nMy first point.')
    expect(got.map((r) => [r.checked, r.flag?.text])).toEqual([
      [false, 'A whole chapter, named in passing. Tick it to add.'],
      [true, 'The whole chapter: the notes name no verses.']
    ])
  })

  test('verses written first, each with its reference after it, are read once', async () => {
    const got = await rows(`${JOHN1[0]} (John 1:1)\n${JOHN1[1]} (John 1:2)\n${JOHN1[2]} (John 1:3)`)
    expect(got.map((r) => [titles(r), r.flag, r.checked])).toEqual([[['|John 1:1–3'], null, true]])
  })

  test('a header, then its verses each with a reference hung on the end, is one ticked row', async () => {
    const got = await rows(`John 1:1-2\n${JOHN1[0]} (John 1:1)\n${JOHN1[1]} (John 1:2)`)
    expect(got.map((r) => [titles(r), r.checked, r.flag?.text ?? null])).toEqual([
      [['|John 1:1–2'], true, null],
      [['|John 1:1–2'], false, 'Same as the one just above.']
    ])
  })

  test("words that run up to the next reference are that reference's, not an extra verse", async () => {
    const got = await rows(`John 1:1\n\nHe goes on. ${JOHN1[2]} (John 1:3)`)
    expect(got.map((r) => [titles(r), r.flag])).toEqual([
      [['|John 1:1'], null],
      [['|John 1:3'], null]
    ])
  })

  test('quotes written first, the tape number after each, are both read', async () => {
    const got = await rows(`76 ${P76}\n65-1204 - The Rapture\n\n77 ${P77}\n65-1204 - The Rapture`)
    expect(got.map((r) => [r.kind, titles(r)])).toEqual([
      ['quote', ['|¶76']],
      ['quote', ['|¶77']]
    ])
  })

  test("the pastor's list numbers are not paragraph numbers", async () => {
    const got = await rows(`1. He said in 65-1204:\n"${P76}"\n2. My next point is the trump.`)
    expect(got.map((r) => titles(r))).toEqual([['|¶76']])
  })

  test('two references on a line, then each printed beneath under its own, do not double', async () => {
    const got = await rows(
      `Reading: John 1:1-2; Romans 8:28\nJohn 1:1 ${JOHN1[0]}\nJohn 1:2 ${JOHN1[1]}\nRomans 8:28 ${ROM8_28}`
    )
    expect(got.map((r) => [titles(r)[0], r.checked])).toEqual([
      ['|John 1:1–2', true],
      ['|Romans 8:28', true],
      ['|John 1:1–2', false],
      ['|Romans 8:28', false]
    ])
  })

  test('sub-points citing verses of the reading just above start unticked', async () => {
    const got = await rows(
      `John 1:1-3\n${JOHN1.slice(0, 3).join(' ')}\na. Notice John 1:3 here.\nb. And the Word (John 1:1).`
    )
    expect(got.map((r) => [titles(r)[0], r.checked, r.flag?.text ?? null])).toEqual([
      ['|John 1:1–3', true, null],
      ['|John 1:3', false, 'Part of the one just above.'],
      ['|John 1:1', false, 'Part of the one just above.']
    ])
  })

  test('a verse number stuck to its first word is still a verse number', async () => {
    const stuck = JOHN1.slice(0, 3)
      .map((t, i) => `${i + 1}${t}`)
      .join(' ')
    const [r] = await rows(`John 1:1-3\n${stuck}`)
    expect(r.flag).toBeNull()
    expect(titles(r)).toEqual(['|John 1:1–3'])
  })

  test('single verses far apart are two readings', async () => {
    const between =
      'He walks through what this means for the church today, point by point. '.repeat(12)
    const got = await rows(`John 1:1 ${JOHN1[0]}\n${between}\nJohn 1:2 ${JOHN1[1]}`)
    expect(got.map((r) => titles(r))).toEqual([['|John 1:1'], ['|John 1:2']])
  })

  test('why a row is unticked is said even when it has a flag already', async () => {
    const got = await rows(
      `John 1:1-2\n${JOHN1.slice(0, 3).join(' ')}\n\nJohn 1:1-2\n${JOHN1.slice(0, 3).join(' ')}`
    )
    expect(got[1].checked).toBe(false)
    expect(got[1].flag?.text).toMatch(
      /Printed under it: John 1:1–3\. Same as the one just above\.$/
    )
  })
})
