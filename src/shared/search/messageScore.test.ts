import { describe, expect, it } from 'vitest';
import { rankQuotes, rankQuotesLoose, rankTapes, scoreQuoteLoose, scoreTape, type QuoteRow } from './messageScore';

const TAPES = [
  { id: 'rapture', tapeNo: '65-1204', title: 'The Rapture', date: 'December 4, 1965' },
  { id: 'faith', tapeNo: '47-0412', title: 'Faith Is The Substance', date: 'April 12, 1947' },
];
const QUOTES = [
  { msgId: 'rapture', tapeNo: '65-1204', title: 'The Rapture', ord: 2, label: '76', text: 'Now, the Rapture is made up of three things.', snippet: '' },
  { msgId: 'faith', tapeNo: '47-0412', title: 'Faith Is The Substance', ord: 0, label: '1', text: 'Faith is the substance of things hoped for.', snippet: '' },
];

describe('messageScore', () => {
  it('ranks tapes by title/tape number with typo tolerance', () => {
    const r = rankTapes('raptur', TAPES);
    expect(r[0].id).toBe('rapture');
  });
  it('matches a tape by its number', () => {
    expect(scoreTape('65-1204', TAPES[0])).toBeGreaterThan(0);
  });
  it('ranks quotes by paragraph text and caps at 12', () => {
    const r = rankQuotes('substance', QUOTES);
    expect(r[0].msgId).toBe('faith');
  });
  it('returns nothing for an empty query', () => {
    expect(rankTapes('', TAPES)).toEqual([]);
    expect(rankQuotes('', QUOTES)).toEqual([]);
  });

  it('tolerates a genuine typo via the fuzzy path (not a substring match)', () => {
    // 'raptdre' is not a substring of any tape blob, so this must go through lev()
    const r = rankTapes('raptdre', TAPES);
    expect(r[0].id).toBe('rapture');
  });

  it('caps quote results at 12 even when more match', () => {
    const many = Array.from({ length: 15 }, (_, i) => ({
      msgId: `m${i}`,
      tapeNo: `65-120${i % 10}`,
      title: 'The Rapture',
      ord: i,
      label: String(i),
      text: `grace and truth, portion number ${i}`,
      snippet: '',
    }));
    expect(rankQuotes('grace', many)).toHaveLength(12);
  });
});

// --- #53 cluster, message side: whole-word matching, real relevance, deterministic order ---
const quote = (msgId: string, ord: number, text: string): QuoteRow =>
  ({ msgId, tapeNo: '65-1204', title: 'The Rapture', ord, label: String(ord), text }) as QuoteRow;

describe('messageScore relevance', () => {
  it('a substring inside a longer word does not match a quote', () => {
    expect(rankQuotes('son', [quote('a', 0, 'A person of peace came near')])).toHaveLength(0);
  });

  it('a contiguous phrase outranks the same words scattered, either order', () => {
    const phrase = quote('p', 0, 'The love of God is greater far than tongue can tell');
    const scatter = quote('s', 0, 'God gives the morning and love flows out of every heart');
    for (const rows of [[phrase, scatter], [scatter, phrase]]) {
      expect(rankQuotes('love of god', rows)[0].msgId).toBe('p');
    }
  });

  it('bm25 relevance breaks ties between otherwise-equal quotes, either order', () => {
    const a = quote('a', 0, 'grace abounds tonight');
    const b = quote('b', 0, 'grace alone remains');
    const rel = new Map([['a:0', 3.5], ['b:0', 1.0]]);
    for (const rows of [[a, b], [b, a]]) {
      expect(rankQuotes('grace', rows, rel)[0].msgId).toBe('a');
    }
  });

  it('the 12-quote cap keeps the best matches, not the first twelve', () => {
    const filler = Array.from({ length: 14 }, (_, i) => quote(`f${i}`, i, `grace and mercy portion ${i}`));
    const best = quote('best', 99, 'grace upon grace forever');
    const r = rankQuotes('grace', [...filler, best]);
    expect(r.some((q) => q.msgId === 'best')).toBe(true);
  });

  it('tape ranking is insertion-order independent', () => {
    const a = { id: 'a', tapeNo: '65-1204', title: 'The Rapture', date: '' };
    const b = { id: 'b', tapeNo: '47-0412', title: 'The Seal', date: '' };
    expect(rankTapes('the', [a, b])[0].id).toBe(rankTapes('the', [b, a])[0].id);
  });

  it('a partial tape number keeps matching as the operator types', () => {
    // pins the digit-prefix path across the whole-word matching refactor
    expect(scoreTape('65-12', TAPES[0])).toBeGreaterThan(0);
  });
});

describe('forgiving quote ranking (three or more words)', () => {
  const row = (ord: number, text: string): QuoteRow => ({ msgId: 'm', tapeNo: '65-1204', title: 'T', ord, label: String(ord), text })
  it('puts the word-perfect phrase first, then the one with a word off, the same words shuffled last, and drops another quote', () => {
    const rows = [
      row(1, 'the seed of the woman shall bruise the serpent'),
      row(2, 'the seed shall not be heir with the shuck'),
      row(3, 'the seeds shall not be heir with the shuck'),
      row(4, 'not heir but seed of shuck shall be')
    ]
    expect(rankQuotesLoose('the seed shall not be heir', rows).map((r) => r.ord)).toEqual([2, 3, 4])
  })
  it('scores the best stretch, so a long paragraph holding the words far apart loses to the quote', () => {
    const pad = Array.from({ length: 30 }, (_, i) => `pad${i}`).join(' ')
    const rows = [row(1, `the seed ${pad} shall not ${pad} be heir ${pad}`), row(2, 'and the seed shall not be heir with the shuck')]
    expect(rankQuotesLoose('the seed shall not be heir', rows).map((r) => r.ord)).toEqual([2])
  })
  it('finds the quote later in a long paragraph that has the same words scattered early', () => {
    const pad = Array.from({ length: 12 }, (_, i) => `pad${i}`).join(' ')
    const long = row(1, `heir be not shall seed the ${pad} ${pad} and the seed shall not be heir with the shuck`)
    const other = row(2, 'the seed shall not be here')
    expect(rankQuotesLoose('the seed shall not be heir', [other, long])[0].ord).toBe(1)
  })
  it('a rare word found outweighs a common one found, when the repo passes weights', () => {
    const rows = [row(1, 'now the seed shall be planted'), row(2, 'so is the manifestation shall come')]
    // "the ... shall" holds both rows up; row 2 has the rare word, row 1 the common one.
    const q = 'the seed manifestation shall'
    expect(rankQuotesLoose(q, rows, undefined, 12, [0.4, 0.6, 2.4, 0.6])[0].ord).toBe(2)
    expect(rankQuotesLoose(q, rows, undefined, 12, [0.4, 2.4, 0.6, 0.6])[0].ord).toBe(1)
  })
  it('the word itself beats a close match, and of two equal the shorter paragraph comes first', () => {
    const rows = [row(1, 'the seeds shall not be heir'), row(2, 'now then the seed shall not be heir today'), row(3, 'the seed shall not be heir')]
    expect(rankQuotesLoose('the seed shall not be heir', rows).map((r) => r.ord)).toEqual([3, 2, 1])
  })
  it('needs three words', () => {
    expect(scoreQuoteLoose('seed heir', { title: '', tapeNo: '', text: 'seed heir' }).score).toBe(0)
  })
})

describe('Message search details', () => {
  it('keeps dates and session suffixes exact and accepts compact or separated tape numbers', () => {
    const tapes = ['M', 'E'].map(id => ({id, tapeNo: '65-1204' + id, title: 'Things That Are To Be', date: 'December 4, 1965'}));
    for (const q of ['651204m', '65 1204 M', '65-1204 morning', 'Dec 4, 1965 AM', '1965-12-04 morning', '12/4/1965 AM', '12/04/65 morning']) {
      expect(rankTapes(q, tapes).map(t => t.id)).toEqual(['M']);
    }
    expect(rankTapes('December 4, 1965 evening', tapes).map(t => t.id)).toEqual(['E']);
    expect(rankTapes('65-1204A', tapes)).toEqual([]);
    expect(rankTapes('65-12', tapes)).toHaveLength(2);
    expect(rankTapes('things that ar', tapes)).toHaveLength(2);
  });

  it('puts an actual phrase first even when the shorter near miss contains every word', () => {
    const long = quote('long', 1, "Café, 10,000. The son of God. " + 'Wait. '.repeat(120) + 'The sun of God shines.');
    const short = quote('short', 0, 'The son of God sun');
    const hits = rankQuotesLoose('the sun of god', [short, long]);
    expect(hits[0]).toMatchObject({ msgId: 'long', matchStart: long.text.indexOf('The sun'), matchWords: ['the', 'sun', 'of', 'god'] });
  });

  it('uses the strongest cluster, including the actual word behind a typo, for the preview', () => {
    const q = quote('long', 1, 'A voice. ' + 'Wait. '.repeat(110) + 'The eagle stirred her nest.');
    const hit = rankQuotesLoose('eagle stirerd her nest', [q])[0];
    expect(hit.matchStart).toBe(q.text.indexOf('eagle'));
    expect(hit.matchWords).toContain('stirred');
  });
});

it('uses the order of distinctive words across gaps and a dropped ending', () => {
  const wanted = quote('wanted', 0, "We’re the biggest nation. It’s all the same.")
  const other = quote('other', 1, 'The nation recognized it. And all the other nations were there.')
  for (const rows of [[wanted,other],[other,wanted]]) {
    expect(rankQuotesLoose('were the nation it all the', rows)[0].msgId).toBe('wanted')
  }
})
