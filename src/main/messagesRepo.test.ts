import { beforeEach, describe, expect, it } from 'vitest';
import { openTestDb } from './testDb';
import { createMessagesRepo, UNSCOPED_SCAN_MAX, type MessagesRepo } from './messagesRepo';

function repo(): MessagesRepo {
  const db = openTestDb();
  return createMessagesRepo(db);
}

describe('messagesRepo', () => {
  let r: MessagesRepo;
  beforeEach(() => {
    r = repo();
  });

  it('installTape files the row and its paragraphs together', () => {
    r.installTape(
      { id: '65-1204', tapeNo: '65-1204', title: 'The Rapture', date: 'December 4, 1965', durationS: 6120 },
      [{ label: '1', text: 'Opening.' }, { label: '2', text: 'Now, the Rapture.' }],
    );
    expect(r.get('65-1204')?.paragraphs.map((p) => p.label)).toEqual(['1', '2']);
    expect(r.search('rapture', null).quotes[0].label).toBe('2');
  });

  it('installedTapeIds lists downloaded tapes that have text, not bare index rows or hand imports', () => {
    r.installIndex([{ id: 'bare', tapeNo: '47-0412', title: 'Faith', date: '', durationS: 0 }]);
    r.installTape({ id: 'full', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 0 }, [{ label: '1', text: 'Opening.' }]);
    r.addImported({ tapeNo: '63-0318', title: 'The First Seal', date: '', paragraphs: [{ label: '1', text: 'Let us bow.' }] });
    expect(r.installedTapeIds()).toEqual(['full']);
  });

  it('installs an index then a sermon and reads it back', () => {
    r.installIndex([{ id: 'rapture', tapeNo: '65-1204', title: 'The Rapture', date: 'December 4, 1965', durationS: 9430 }]);
    r.installSermon('rapture', [
      { label: 'E-1', text: 'Let us pray.' },
      { label: '76', text: 'Now, the Rapture is made up of three things.' },
    ]);
    const msg = r.get('rapture');
    expect(msg?.paragraphs).toHaveLength(2);
    expect(msg?.paragraphs[1]).toEqual({ ord: 1, label: '76', text: 'Now, the Rapture is made up of three things.' });
    expect(r.list()[0]).toMatchObject({ id: 'rapture', tapeNo: '65-1204' });
  });

  it('searches tapes and quotes (FTS + fuzzy)', () => {
    r.installIndex([{ id: 'rapture', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 }]);
    r.installSermon('rapture', [{ label: '76', text: 'Now, the Rapture is made up of three things.' }]);
    const res = r.search('rapture', null);
    expect(res.tapes[0].id).toBe('rapture');
    expect(res.quotes[0].label).toBe('76');
  });

  it('an unscoped search rescues a typo in a small library, but never scans a large one', () => {
    r.installIndex([{ id: 'T', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 }]);
    r.installSermon('T', [{ label: '76', text: 'you must beleive, for beleive is the victory' }]);
    // Small library: no FTS hit for "believe", so the scan finds the misspelling.
    expect(r.search('believe', null).quotes.map((q) => q.label)).toEqual(['76']);

    // Past the scan limit the same query ranks FTS hits only: the misspelt paragraph is out
    // of reach unscoped, an exact hit is still found, and a tape scope brings the scan back.
    r.installIndex([{ id: 'big', tapeNo: '63-0318', title: 'The First Seal', date: '', durationS: 1 }]);
    const filler = Array.from({ length: UNSCOPED_SCAN_MAX + 1 }, (_, i) => ({ label: String(i + 1), text: `filler paragraph number ${i}` }));
    filler[10] = { label: '11', text: 'only believe, all things are possible' };
    r.installSermon('big', filler);
    expect(r.search('believe', null).quotes.map((q) => `${q.msgId}:${q.label}`)).toEqual(['big:11']);
    expect(r.search('believe', 'T').quotes.map((q) => q.label)).toEqual(['76']);
    expect(r.search('zzzzqq', null).quotes).toEqual([]);
  });

  it('inside a tape, a quote typed with a typo and a word off is still found first', () => {
    r.installIndex([{ id: 'a', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 }]);
    r.installSermon('a', [
      { label: '1', text: 'Now, the Rapture is made up of three things.' },
      { label: '2', text: 'A shout, a voice, a trumpet must take place before Jesus appears.' },
      { label: '3', text: 'The trumpet is the feast of trumpets.' }
    ]);
    expect(r.search('a shuot a voice and trumpet must take', 'a').quotes[0].label).toBe('2');
  });

  it('scopes quote search to one tape', () => {
    r.installIndex([
      { id: 'a', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 },
      { id: 'b', tapeNo: '47-0412', title: 'Faith', date: '', durationS: 1 },
    ]);
    r.installSermon('a', [{ label: '1', text: 'grace abounds' }]);
    r.installSermon('b', [{ label: '1', text: 'grace and faith' }]);
    expect(r.search('grace', 'a').quotes.every((q) => q.msgId === 'a')).toBe(true);
  });

  it('scoped search still finds a typo in the scoped tape even when the corpus has many exact hits elsewhere', () => {
    // 35 paragraphs across other messages contain the exact word "believe" -> >=30 global FTS hits.
    r.installIndex(Array.from({ length: 35 }, (_, i) => ({
      id: `x${i}`, tapeNo: `60-000${i % 10}`, title: `Other ${i}`, date: '', durationS: 1,
    })));
    for (let i = 0; i < 35; i++) {
      r.installSermon(`x${i}`, [{ label: '1', text: 'you must believe the word' }]);
    }
    // Target tape T has ONLY a misspelling of "believe" (no exact FTS hit).
    r.installIndex([{ id: 'T', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 }]);
    r.installSermon('T', [{ label: '76', text: 'you must beleive, for beleive is the victory' }]);

    const res = r.search('believe', 'T');
    expect(res.quotes.length).toBeGreaterThanOrEqual(1);
    expect(res.quotes.every((q) => q.msgId === 'T')).toBe(true);
  });

  it('bm25 ranks the paragraph that uses the term more, either install order', () => {
    const heavy = { label: '1', text: 'grace upon grace, for grace abounds in grace' };
    const light = { label: '1', text: 'grace alone remains' };
    for (const [first, second] of [[heavy, light], [light, heavy]] as const) {
      const fresh = repo();
      fresh.installIndex([
        { id: 'first', tapeNo: '65-0001', title: 'First', date: '', durationS: 1 },
        { id: 'second', tapeNo: '65-0002', title: 'Second', date: '', durationS: 1 },
      ]);
      fresh.installSermon('first', [first]);
      fresh.installSermon('second', [second]);
      const heavyId = first === heavy ? 'first' : 'second';
      expect(fresh.search('grace', null).quotes[0].msgId).toBe(heavyId);
    }
  });

  it('a substring inside a longer word does not surface a quote', () => {
    r.installIndex([{ id: 'a', tapeNo: '65-1204', title: 'Peace', date: '', durationS: 1 }]);
    r.installSermon('a', [{ label: '1', text: 'a person of peace came near' }]);
    expect(r.search('son', null).quotes).toHaveLength(0);
  });

  it('search survives more FTS hits than the SQL bound-variable limit', () => {
    r.installIndex([{ id: 'big', tapeNo: '65-0001', title: 'Big', date: '', durationS: 1 }]);
    r.installSermon('big', Array.from({ length: 2100 }, (_, i) => ({ label: String(i), text: `grace portion ${i}` })));
    expect(() => r.search('grace', null)).not.toThrow();
    expect(r.search('grace', null).quotes).toHaveLength(12);
  });

  it('re-running installSermon replaces paragraphs and fts rows cleanly', () => {
    r.installIndex([{ id: 'rapture', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 }]);
    r.installSermon('rapture', [{ label: '1', text: 'first version text' }]);
    r.installSermon('rapture', [
      { label: '1', text: 'second version alpha' },
      { label: '2', text: 'second version beta' },
    ]);
    const msg = r.get('rapture');
    expect(msg?.paragraphs).toHaveLength(2);
    expect(r.search('first', null).quotes).toHaveLength(0);
    expect(r.search('second', null).quotes.length).toBeGreaterThan(0);
  });

  it('addImported creates a new local message and returns the updated list', () => {
    const list = r.addImported({
      tapeNo: '65-1204E',
      title: 'The Rapture',
      date: 'December 4, 1965',
      paragraphs: [{ label: '1', text: 'imported paragraph text' }],
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ tapeNo: '65-1204E', title: 'The Rapture' });
    const msg = r.get(list[0].id);
    expect(msg?.paragraphs).toHaveLength(1);
    expect(msg?.source).toBe('local');
  });

  it('count reflects installed messages', () => {
    expect(r.count()).toBe(0);
    r.installIndex([{ id: 'a', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 }]);
    expect(r.count()).toBe(1);
  });

  describe('a large library (index gates, no scan)', () => {
    const big = (planted: Record<number, string>): void => {
      r.installIndex([{ id: 'big', tapeNo: '63-0318', title: 'The First Seal', date: '', durationS: 1 }]);
      const paras = Array.from({ length: UNSCOPED_SCAN_MAX + 1 }, (_, i) => ({
        label: String(i + 1),
        text: planted[i] ?? `the lord spoke of house and filler number ${i}`
      }));
      r.installSermon('big', paras);
    };

    it('finds a remembered phrase even when its words are common across the library', () => {
      big({ 4000: 'and the lord is in the house tonight' });
      expect(r.search('the lord is in the house', null).quotes[0].label).toBe('4001');
    });

    it('finds a half-remembered quote with one word wrong', () => {
      big({ 77: 'as the eagle stirreth her nest and fluttereth over her young' });
      expect(r.search('the eagle stirreth her bed', null).quotes.map((q) => q.label)).toEqual(['78']);
    });

    it('finds a remembered quote with a wrong word ending and a word left out', () => {
      big({ 300: 'for the seed of the serpent shall not be heir with the seed of the woman' });
      expect(r.search('seeds of serpent shall not be heir', null).quotes[0].label).toBe('301');
    });

    it('finds a remembered quote with one word wrong in the middle of it', () => {
      big({ 512: 'god is bringing his sons into manifestation in these last days' });
      expect(r.search('god is bringing his children into manifestation', null).quotes[0].label).toBe('513');
    });

    it('still puts the words as typed, in a row, above the same words spread out', () => {
      big({ 40: 'faith is the substance of things hoped for', 41: 'the substance of faith is things hoped for' });
      expect(r.search('faith is the substance', null).quotes[0].label).toBe('41');
    });

    it('returns no quotes for the first letters, but still finds tapes', () => {
      big({});
      const res = r.search('th', null);
      expect(res.quotes).toEqual([]);
      expect(res.tapes.map((t) => t.id)).toEqual(['big']);
    });

    it('a word too common to rank still draws from the whole library, not the first tapes', () => {
      // Ten tapes in install order, every paragraph holding "lord": far past RANK_MAX_HITS.
      // The later tapes say it twice, so they win whenever they are among the candidates.
      r.installIndex(Array.from({ length: 10 }, (_, t) => ({ id: `t${t}`, tapeNo: `5${t}-0101`, title: `Tape ${t}`, date: '', durationS: 1 })));
      for (let t = 0; t < 10; t++) {
        const text = t >= 5 ? 'the lord, the lord spoke' : 'the lord spoke';
        r.installSermon(`t${t}`, Array.from({ length: 600 }, (_, i) => ({ label: String(i + 1), text: `${text} ${t} ${i}` })));
      }
      const quotes = r.search('lord', null).quotes;
      expect(quotes.length).toBeGreaterThan(0);
      expect(quotes.every((q) => Number(q.msgId.slice(1)) >= 5)).toBe(true);
    });

    it('finds a paraphrase: the small words left out and two words the wrong way round', () => {
      big({ 512: 'god is bringing his sons into manifestation in these last days', 900: 'manifestation is a word, and sons are sons' });
      expect(r.search('god bringing sons manifestation days last', null).quotes[0].label).toBe('513');
    });

    it('finds a quote through a word the library does not hold (a typo) and another ending', () => {
      big({ 77: 'as the eagle stirreth her nest and fluttereth over her young' });
      expect(r.search('the eagel stirring her nest', null).quotes[0].label).toBe('78');
    });

    it('puts the quote itself above a very long paragraph that holds the same words apart', () => {
      const pad = Array.from({ length: 40 }, (_, i) => `padding${i}`).join(' ');
      big({
        30: `the eagle flew ${pad} and something stirreth ${pad} over her own ${pad} in the nest`,
        77: 'as the eagle stirreth her nest and fluttereth over her young'
      });
      expect(r.search('the eagle stirreth her nest', null).quotes[0].label).toBe('78');
    });

    it('a last word of one or two letters is still being typed and is left out', () => {
      big({ 77: 'as the eagle stirreth her nest and fluttereth over her young' });
      const labels = (q: string): string[] => r.search(q, null).quotes.map((x) => x.label);
      expect(labels('the eagle stirreth he')).toEqual(labels('the eagle stirreth'));
      expect(labels('the eagle stirreth he')[0]).toBe('78');
      // A space after it says the short word is finished.
      expect(labels('the eagle stirreth up ')).toEqual(labels('the eagle stirreth up x'));
    });

    it('sees a tape installed after the first search (its own write resets what it remembers)', () => {
      big({});
      expect(r.search('seven thunders uttered voices', null).quotes).toEqual([]);
      r.installIndex([{ id: 'new', tapeNo: '63-0324', title: 'The Seventh Seal', date: '', durationS: 1 }]);
      r.installSermon('new', [{ label: '1', text: 'when the seven thunders uttered their voices' }]);
      const res = r.search('seven thunders uttered voices', null);
      expect(res.quotes[0]?.msgId).toBe('new');
      expect(r.search('seventh seal', null).tapes[0]?.id).toBe('new');
    });

    it('hands the renderer plain rows, without the scorer\'s working columns', () => {
      big({ 77: 'as the eagle stirreth her nest and fluttereth over her young' });
      expect(Object.keys(r.search('the eagle stirreth her nest', null).quotes[0]).sort()).toEqual(['label', 'matchStart', 'matchWords', 'msgId', 'ord', 'tapeNo', 'text', 'title']);
    });

    it('ranks the exact word above longer words that start with it', () => {
      big({ 10: 'the trumpets and trumpets sounded, trumpets', 20: 'with the trump of God' });
      expect(r.search('trump', null).quotes[0].label).toBe('21');
    });
  });

  it('a typed tape number finds that tape first and not its near neighbours', () => {
    r.installIndex([
      { id: 'a', tapeNo: '64-1209', title: 'A', date: '', durationS: 1 },
      { id: 'b', tapeNo: '65-1204', title: 'The Rapture', date: '', durationS: 1 },
      { id: 'c', tapeNo: '60-1204', title: 'B', date: '', durationS: 1 },
    ]);
    expect(r.search('65-1204', null).tapes.map((t) => t.id)).toEqual(['b']);
    expect(r.search('65-12', null).tapes.map((t) => t.id)).toEqual(['b']);
  });
});

// The FTS gate must tokenize the way norm() does: "I'd" is one term "id", not "i"/"d".
// A pre-norm index split it, so the gate only found apostrophe words via the sparse-hit
// full scan — correct but O(all paragraphs) on every such keystroke.
it('indexes paragraphs norm()-tokenized so apostrophe words hit the FTS gate', () => {
  const db = openTestDb();
  const r = createMessagesRepo(db);
  r.installSermon('m1', [{ label: '1', text: "I'd rather have Jesus in my heart" }]);
  const n = (db.prepare(`SELECT count(*) AS n FROM paragraph_fts WHERE paragraph_fts MATCH '"id"*'`).get() as { n: number }).n;
  expect(n).toBe(1);
});

describe('Message operator lookups', () => {
  function setup(large = false): MessagesRepo {
    const r = repo();
    for (const suffix of ['M', 'E']) {
      r.installTape({ id: suffix, tapeNo: '63-0324' + suffix, title: 'Heavenly Restoration', date: 'March 24, 1963', durationS: 1 }, [
        { label: 'E-1', text: 'He is risen. I am that I am.' },
        { label: '76', text: 'The congregation assembled. I don’t believe that story.' },
        { label: '77', text: 'Heavenly restoration. I do not believe otherwise.' },
      ]);
    }
    if (large) r.installTape({ id: 'old', tapeNo: '50-0311', title: 'Other', date: '', durationS: 1 },
      Array.from({length: UNSCOPED_SCAN_MAX + 1}, (_, i) => ({ label: String(i), text: 'A different voice.' })));
    return r;
  }

  it('looks up printed labels, including imports and non-ordinal numbers, without escaping a chip', () => {
    const r = setup();
    for (const q of ['76', '#76', '¶76', 'paragraph 76', '63-0324M:76']) {
      expect(r.search(q, 'M')).toMatchObject({ quotes: [expect.objectContaining({msgId: 'M', ord: 1, matchWords: []})] });
    }
    expect(r.search('63', 'M').tapes).toHaveLength(2);
    expect(r.search('63-0324 E-1', null).quotes).toHaveLength(2);
    expect(r.search('e-1', 'E').quotes[0].ord).toBe(0);
    expect(r.search('63-0324E ¶76', 'M').quotes).toEqual([]);
    expect(r.search('63-0324 #76', null).quotes.map(p => p.msgId).sort()).toEqual(['E', 'M']);
    expect(r.search('63-0324E congregation', null).quotes.map(p => p.msgId)).toEqual(['E']);
    expect(r.search('63-0324E', null).quotes).toEqual([]);
    expect(r.search('heavenly restoration', 'M').quotes.map(p => p.label)).toEqual(['77']);
  });

  it('finds short quotes and contractions in either direction on both candidate paths', () => {
    const r = setup(true);
    r.installTape({ id: 'short', tapeNo: '65-1112', title: 'Also', date: '', durationS: 1 }, [{ label:'2',text:'I am that I do.' }]);
    for (const scope of [null, 'E']) {
      for (const q of ['he is risen', 'i am that i am', 'he is ris']) expect(r.search(q, scope).quotes[0].label).toBe('E-1');
      const expanded = r.search('i do not believe that story', scope).quotes[0];
      expect(expanded.label).toBe('76');
      expect(expanded.matchWords).toContain('dont');
      expect(expanded.matchStart).toBe(expanded.text.indexOf('I don'));
      expect(r.search("I don't believe otherwise", scope).quotes[0].label).toBe('77');
    }
  });

  it('rescues a missing term even for a short global search, without allowing other words to disappear', () => {
    const r = setup(true);
    for (const q of ['congregtion', 'congregation assembeld', 'ocngregation assembled', 'the congregation assembeld']) {
      expect(r.search(q, null).quotes[0].label).toBe('76');
    }
    r.installTape({ id: 'short', tapeNo: '50-0312', title: 'Short', date: '', durationS: 1 }, [
      ...Array.from({length: 400}, (_, i) => ({ label: String(i), text: 'God bless her.' })),
      { label: 'later', text: 'God bless us. I am he.' }
    ]);
    expect(r.search('god bless us', null).quotes[0].label).toBe('later');
    expect(r.search('i am he', null).quotes[0].label).toBe('later');
    expect(r.search('congregtion xyzzy', null).quotes).toEqual([]);
  });
});
