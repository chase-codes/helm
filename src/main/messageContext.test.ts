import { describe, expect, it } from 'vitest'
import { messageHit } from '../renderer/operator/messageHit'
import { buildQuoteSlide } from '../shared/message/slides'
import { paragraphScreens } from '../shared/message/screens'
import type { QuoteRow } from '../shared/search/messageScore'
import { contextIds, contextPassages } from './messageContext'
import { createMessagesRepo, UNSCOPED_SCAN_MAX } from './messagesRepo'
import { openTestDb } from './testDb'

const terms = new Map(
  ['violet', 'cedar', 'amber'].map((token, order) => [token, { token, weight: 6, order }])
)
const row = (ord: number, text: string, msgId = 'M'): QuoteRow => ({
  ord,
  text,
  msgId,
  tapeNo: '63-0324M',
  label: String(ord + 1),
  title: 'Test'
})

describe('cross-paragraph search', () => {
  it('finds clues in either order and respects both distance limits, gaps and tape boundaries', () => {
    const first = row(0, 'Amber')
    const last = row(1, 'Violet')
    const [near] = contextPassages([last, first], terms)
    expect(near).toMatchObject({ row: first, words: ['amber'], anchor: 0 })
    expect(
      contextPassages([first, row(1, 'word '.repeat(200)), row(2, 'Violet')], terms)[0].score
    ).toBeLessThan(near.score)
    expect(contextPassages([first, row(1, 'word '.repeat(400)), row(2, 'Violet')], terms)).toEqual(
      []
    )
    expect(contextPassages([first, row(2, 'Violet')], terms)).toEqual([])
    expect(contextPassages([first, row(1, 'Violet', 'N')], terms)).toEqual([])
    const filler = Array.from({ length: 4 }, (_, i) => row(i + 1, 'other'))
    expect(contextPassages([first, ...filler, row(5, 'Violet')], terms)).toEqual([])
    expect(contextPassages([first, ...filler.slice(0, 3), row(4, 'Violet')], terms)).toHaveLength(1)
  })

  it('counts a repeated clue once and caps the global fetch without losing a stronger late window', () => {
    const forms = new Map(terms)
    forms.set('cedars', { token: 'cedar', weight: 5, order: 1 })
    expect(contextPassages([row(0, 'Cedars'), row(1, 'Cedar')], forms)).toEqual([])
    const masks = new Uint32Array(1000)
    const ids: number[] = []
    for (let i = 0; i < 100; i++) {
      ids.push(i * 10, i * 10 + 1)
      masks[i * 10] = 1
      masks[i * 10 + 1] = i === 99 ? 4 : 2
    }
    const shortlist = contextIds(ids, masks, [5, 5, 7], [])
    expect(shortlist).toHaveLength(48)
    expect(shortlist).toContain(991)
    expect(shortlist).not.toContain(981)
  })

  it('does not spend the shortlist on rowid neighbors from different tapes', () => {
    const db = openTestDb()
    const repo = createMessagesRepo(db)
    const add = (id: string, texts: string[]): void =>
      repo.installTape(
        { id, tapeNo: id, title: 'Tape', date: '', durationS: 0 },
        texts.map((text, i) => ({ label: String(i), text }))
      )
    add('filler', Array(15000).fill('Filler'))
    for (let i = 0; i < 32; i++) add(String(i), [i % 2 ? 'Cedar' : 'Violet'])
    const q = 'cedar forgotten travelling violet'
    expect(repo.search(q, null).quotes).toEqual([])
    add('wanted', ['Cedar', 'filler', 'Violet'])
    expect(repo.search(q, null).quotes).toEqual(repo.search(q, 'wanted').quotes)
    expect(repo.search(q, null).quotes[0]).toMatchObject({ msgId: 'wanted', ord: 2 })
    db.close()
  })

  it('returns only original text, offsets and screen from the selected paragraph in either search path', () => {
    const db = openTestDb()
    const repo = createMessagesRepo(db)
    function install(id: string, texts: string[]): void {
      repo.installTape(
        { id, tapeNo: '63-0324' + id, title: 'Test', date: '', durationS: 0 },
        texts.map((text, i) => ({ label: 'P-' + (i + 1), text }))
      )
    }
    install('M', Array(UNSCOPED_SCAN_MAX + 1).fill('Filler'))
    const target = 'We were waiting at the station for the train. '.repeat(9) + 'The violet arrived at last.'
    const q = 'cedar forgotten amber travelling violet'
    install('E', ['The cedar.', 'On his way.', 'He carried amber.', target])
    const hits = repo.search(q, null).quotes
    expect(hits).toHaveLength(1)
    expect(hits[0]).toEqual({
      ...row(3, target, 'E'),
      label: 'P-4',
      tapeNo: '63-0324E',
      matchStart: target.indexOf('violet'),
      matchWords: ['violet']
    })
    expect(repo.search(q, 'E').quotes).toEqual(hits)
    expect(repo.search(q, 'M').quotes).toEqual([])
    expect(repo.search('63-0324M ' + q, null).quotes).toEqual([])
    const { target: cue } = messageHit(hits[0], q.split(' '))
    expect(cue.screen).toBeGreaterThan(0)
    expect(cue.sentence).toBe(9)
    const msg = repo.get('E')!
    expect(buildQuoteSlide(msg, hits[0].ord).text).toBe(target)
    expect(buildQuoteSlide(msg, hits[0].ord, paragraphScreens(target)[cue.screen]).text).toBe(
      cue.text
    )
    expect(buildQuoteSlide(msg, hits[0].ord, { from: 9, to: 9 }).text).toBe(
      'The violet arrived at last.'
    )
    // A duplicate word far outside the local match must not hide a
    // close pair at the boundary, whichever side contains the duplicate.
    for (const texts of [
      ['The cedar.', 'The violet. ' + 'filler '.repeat(100) + 'Cedar.'],
      ['Violet. ' + 'filler '.repeat(100) + 'The cedar.', 'The violet.']
    ]) {
      install('E', texts)
      const repeated = 'cedar forgotten travelling violet'
      const results = repo.search(repeated, null).quotes
      expect(results[0]).toMatchObject({ msgId: 'E', ord: 1, matchWords: ['violet'] })
      expect(results).toEqual(repo.search(repeated, 'E').quotes)
    }
    const long =
      'Amber violet scarlet ivory ' +
      'filler '.repeat(30) +
      'jade. Amber violet ' +
      'other '.repeat(45) +
      'end.'
    install('E', ['The cedar.', long])
    const query = 'cedar travelling amber scarlet lodging violet ivory bathroom jade'
    const [hit] = repo.search(query, null).quotes
    expect(hit.matchStart).toBe(long.indexOf('jade'))
    expect(messageHit(hit, query.split(' ')).target).toMatchObject({ screen: 0, sentence: 0 })

    install('M', [q])
    expect(repo.search(q, null).quotes[0].msgId).toBe('M')
    install('E', ['Only the cedar.'])
    install('M', ['Just amber.'])
    expect(repo.search(q, null).quotes).toEqual([])
    db.close()
  })
})
