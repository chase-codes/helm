import { describe, expect, it } from 'vitest'
import { rankQuotesLoose } from '../../shared/search/messageScore'
import { messageHighlights, messageHit } from './messageHit'

describe('Message search previews', () => {
  it('marks the words actually found without fuzzy neighbours or changes to the transcript', () => {
    const text = 'Trust the trumpet—don’t count 10,000 names.'
    const segments = messageHighlights(text, ['trumpet', 'dont', '10000'])
    expect(segments.filter((s) => s.hit).map((s) => s.text)).toEqual(['trumpet', 'don’t', '10,000'])
    expect(segments.map((s) => s.text).join('')).toBe(text)
  })

  it('uses the exact occurrence even when another sentence has the same words', () => {
    const first = 'Faith is the substance. ' + 'Some other words follow. '.repeat(20)
    const text = first + '  \n  Faith is the substance of things hoped for.'
    const row = {
      text,
      msgId: '1',
      tapeNo: '47-0412',
      title: 'Faith',
      ord: 0,
      label: '1',
      matchStart: text.lastIndexOf('Faith'),
      matchWords: ['faith', 'substance']
    }
    const hit = messageHit(row, ['fiath', 'substance'])
    expect(hit.target.sentence).toBe(21)
    expect(hit.target.screen).toBe(1)
    expect(hit.target.text).toContain('things hoped for')
    expect(hit.preview.map((s) => s.text).join('')).toMatch(
      /^… .*Faith is the substance of things hoped for\.$/s
    )
  })
})

it('lands on the screen with most of a phrase spanning a break', () => {
  const text = `Here ${'are '.repeat(40)}the sayings of that day. The eagle stirreth her nest. Then ${'more '.repeat(34)}signs.`
  const matchWords = 'day the eagle stirreth her nest'.split(' ')
  const hit = messageHit(
    {
      text,
      matchWords,
      matchStart: text.indexOf('day.'),
      msgId: 'a',
      ord: 0,
      label: '1',
      title: 'Test',
      tapeNo: '65-1204'
    },
    matchWords
  )
  expect(hit.target.screen).toBe(1)
  expect(hit.target.sentence).toBe(1)
  expect(hit.target.text).toContain('The eagle stirreth her nest')
})

it('lands on the fuller repetition when an earlier screen has the refrain alone', () => {
  const text =
    'Word '.repeat(38) +
    'Jesus Christ the same. Now Now Now Jesus Christ was the same today as yesterday.' +
    ' Word '.repeat(38) +
    '.'
  const query = 'jesus christ the same yesterday'
  const [row] = rankQuotesLoose(query, [
    { text, msgId: 'a', ord: 0, label: '1', title: 'Test', tapeNo: '65-1204' }
  ])
  const { target } = messageHit(row, query.split(' '))
  expect(target.screen).toBe(1)
  expect(target.sentence).toBe(1)
  expect(target.text).toContain('yesterday')
})

it('keeps an earlier pair outside the winning window from taking the cue', () => {
  const text =
    'filler '.repeat(45) +
    'faith healing. Now faith for healing must be born out of prayer ' +
    'filler '.repeat(25) +
    '.'
  const query = 'faith healing prayer'
  const [row] = rankQuotesLoose(query, [
    { text, msgId: 'a', ord: 0, label: '1', title: 'Test', tapeNo: '65-1204' }
  ])
  const { target } = messageHit(row, query.split(' '))
  expect(row.matchStart).toBe(text.lastIndexOf('faith'))
  expect(target.screen).toBe(1)
  expect(target.sentence).toBe(1)
  expect(target.text).toContain('prayer')
})
