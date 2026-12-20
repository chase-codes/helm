import { describe, expect, it } from 'vitest'
import { messageHit } from '../renderer/operator/messageHit'
import type { QuoteRow } from '../shared/search/messageScore'
import { createCoverage } from './messageCoverage'
import { rankStories } from './messageStory'
import { createMessagesRepo, type SermonIndexEntry, UNSCOPED_SCAN_MAX } from './messagesRepo'
import { openTestDb } from './testDb'

const terms = new Map(['amber', 'violet', 'cedar'].map((token) => [token, { token, weight: 6 }]))
const row = (ord: number, text: string): QuoteRow => ({
  msgId: 'M',
  tapeNo: '63-0324M',
  title: 'A Message',
  ord,
  label: String(ord + 1),
  text
})

describe('story clues', () => {
  it('requires distinct clues in the same passage, regardless of word order', () => {
    const forms = new Map(terms)
    forms.set('cedars', { token: 'cedar', weight: 5 })
    const hits = rankStories(
      [],
      [
        row(0, 'Cedar and cedars, again cedar.'),
        row(1, 'Violet ' + 'more '.repeat(100) + 'amber'),
        row(2, 'Cedar ' + 'more '.repeat(25) + 'amber'),
        row(3, 'Amber beside the cedar')
      ],
      forms
    )
    expect(hits.map((x) => x.ord)).toEqual([3, 2])
  })

  it('preserves the first three wording results among repeated retellings', () => {
    const wording = [row(21, 'Other text'), row(22, 'Other words'), row(23, 'Other passage')]
    const repeated = Array.from({ length: 20 }, (_, i) => row(i, 'Violet amber cedar'))
    const hits = rankStories([...wording, repeated[1]], repeated.reverse(), terms)
    expect(hits).toHaveLength(12)
    expect(new Set(hits.map((x) => x.ord)).size).toBe(12)
    expect(hits.slice(5, 8)).toEqual(wording)
    expect(hits[0].ord).toBe(0)
  })

  it('keeps a near-tied wording result and cues the screen with the two strongest clues', () => {
    const text =
      'word '.repeat(36) + 'amber. Now he came there with violet cedar ' + 'word '.repeat(36) + '.'
    const current = { ...row(0, text), matchStart: 0, matchWords: ['word'] }
    const [hit] = rankStories([current], [row(1, 'Amber violet cedar'), row(0, text)], terms)
    expect(hit.ord).toBe(0)
    expect(hit.matchStart).toBe(text.indexOf('violet'))
    const { target } = messageHit(hit, ['amber', 'violet', 'cedar'])
    expect(target.screen).toBe(1)
    expect(target.text).toContain('violet cedar')
  })

  it('uses the full index for a paraphrase while respecting scope, literal hits and replacement', () => {
    const db = openTestDb()
    const repo = createMessagesRepo(db)
    const tape = (id: string): SermonIndexEntry => ({
      id,
      tapeNo: '63-0324' + id,
      title: 'Title',
      date: '',
      durationS: 1
    })
    repo.installTape(
      tape('M'),
      Array.from({ length: UNSCOPED_SCAN_MAX + 1 }, (_, i) => ({
        label: String(i + 1),
        text: 'The same filler.'
      }))
    )
    const text =
      'A suitcase. ' + 'He waited. '.repeat(16) + 'Then he reached the platform at Birmingham.'
    repo.installTape(tape('E'), [{ label: '57', text }])
    const query = 'Birmingham traveller forgot his luggage and lost two suitcases'
    const before = repo.search(query, null).quotes
    expect(before).toHaveLength(1)
    expect(before[0]).toMatchObject({ msgId: 'E', label: '57', text })
    expect(before[0].matchWords).toEqual(['suitcase', 'birmingham'])
    expect(before[0]).not.toHaveProperty('ntext')
    expect(before[0]).not.toHaveProperty('rid')
    expect(repo.search(query, 'E').quotes).toEqual(before)
    expect(repo.search(query, 'M').quotes).toEqual([])
    expect(repo.search('63-0324M ' + query, null).quotes).toEqual([])
    repo.installIndex([{ ...tape('M'), title: query }])
    expect(repo.search(query, null).quotes).toEqual([])
    expect(repo.search(query, 'E').quotes).toEqual(before)
    repo.installSermon('M', [{ label: '1', text: query }])
    expect(repo.search(query, null).quotes[0].msgId).toBe('M')
    repo.installSermon('E', [{ label: '57', text: 'This has been replaced.' }])
    expect(repo.search(query, 'E').quotes).toEqual([])
    db.close()
  })

  it('does not expand a single clue into a story or use a fuzzy neighbour as evidence', () => {
    const db = openTestDb()
    const repo = createMessagesRepo(db)
    repo.installTape(
      { id: 't', tapeNo: '63-0324', title: 'Title', date: '', durationS: 1 },
      Array.from({ length: 500 }, (_, i) => ({
        label: String(i),
        text: i ? 'The same filler and more.' : 'Eagle and eagles saw a cart.'
      }))
    )
    const coverage = createCoverage(db)
    expect(coverage.story(['the', 'same', 'eagle'], false).terms.size).toBe(0)
    expect(coverage.story(['eagle', 'and', 'eagles'], true).terms.size).toBe(0)
    expect(coverage.story(['eagle', 'the', 'cast'], false).ids).toEqual([])
    db.close()
  })
})
