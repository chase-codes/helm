// Ranking fixture for #53: a small fixed library plus queries with the expected
// top result asserted. Drives the REAL pipeline (createSongsRepo over node:sqlite's
// in-memory database) so any scorer or repo change that regresses lyric ranking
// fails here as a diff, not as a hunch.
import { beforeAll, expect, test } from 'vitest';
import { openTestDb } from './testDb';
import { createSongsRepo, type SongsRepo } from './songsRepo';

let repo: SongsRepo;
const ids = new Map<string, string>();

const add = (key: string, title: string, text: string): void => {
  ids.set(key, repo.add({ title, author: '', text, source: 'seed' }).id);
};
const addBy = (key: string, title: string, author: string, text: string): void => {
  ids.set(key, repo.add({ title, author, text, source: 'seed' }).id);
};
const rankOf = (q: string, field: 'all' | 'title' | 'lyric', key: string): number => {
  const idx = repo.search(q, field).findIndex((r) => r.song.id === ids.get(key));
  return idx < 0 ? -1 : idx + 1;
};

beforeAll(() => {
  repo = createSongsRepo(openTestDb());

  // Target of the stopword-heavy collapse: contiguous phrase "the love of god",
  // deliberately given a LONG, alphabetically LATE title so that today's
  // titleLen-then-alphabetical ordering buries it behind the scatter songs.
  add('love-of-god', 'Wondrous Boundless Anthem', [
    'Verse 1', 'The love of God is greater far', 'Than tongue or pen can ever tell', '',
    'Chorus', 'O love of God how rich and pure', 'How measureless and strong',
  ].join('\n'));
  // Scatter competitors: contain every token of "the love of god" spread across
  // lines — with short, alphabetically early titles that win under today's ordering.
  add('scatter-a', 'Abide', [
    'Verse 1', 'In the morning we rise', 'Your love will find us here', '',
    'Chorus', 'Sing of mercy again', 'For god is near to all',
  ].join('\n'));
  add('scatter-b', 'Arise', [
    'Verse 1', 'Lift the banner on high', 'A love so deep and wide', '',
    'Chorus', 'King of every heart', 'Our god forever reigns',
  ].join('\n'));

  // Non-stopword phrase collapse, 'all' field: no query token in any title, so
  // title signals stay neutral and phrase adjacency must decide.
  add('never-fails', 'Zion Anthem Divine', [
    'Verse 1', 'When the night is long', 'You are with me still', '',
    'Chorus', 'Your love never fails and never gives up', 'Never runs out on me',
  ].join('\n'));
  add('fails-scatter', 'Anchor', [
    'Verse 1', 'Your grace goes before me', 'My strength never wavers', '',
    'Chorus', 'This hope never fails me now', 'Love has made a way',
  ].join('\n'));

  // Cross-line phrase target: "sweet the sound that saved a wretch" spans the
  // line break inside Verse 1.
  add('amazing-grace', 'Amazing Grace', [
    'Verse 1', 'Amazing grace how sweet the sound', 'That saved a wretch like me',
    'I once was lost but now am found', 'Was blind but now I see',
  ].join('\n'));
  add('sound-scatter', 'Echo', [
    'Verse 1', 'The sound of praise is rising', 'Sweet is your name to me', '',
    'Chorus', 'Saved by grace alone', 'A wretch no more I stand',
  ].join('\n'));

  // Section-boundary pair: "wonderful grace" contiguous within a line vs split
  // across a section boundary (end of Verse 1 → start of Verse 2).
  add('contiguous', 'Contiguous', [
    'Verse 1', 'Wonderful grace of Jesus', 'Reaching the most defiled',
  ].join('\n'));
  add('split', 'Splitline', [
    'Verse 1', 'We sing for you are wonderful', '',
    'Verse 2', 'Grace abounds where sin has been', 'Mercy flows forever more',
  ].join('\n'));

  // Term-frequency pair: "hallelujah" and "glory" never adjacent in either song;
  // 'repeat' carries them many times, 'once' a single time each. 'Aaron Hymn'
  // sorts before 'Zebulon Hymn' so alphabetical order is adversarial to the fix.
  add('tf-once', 'Aaron Hymn', [
    'Verse 1', 'Hallelujah sing to him', 'All the glory shines above',
  ].join('\n'));
  add('tf-repeat', 'Zebulon Hymn', [
    'Verse 1', 'Hallelujah to the king', 'Bring the glory in the highest', '',
    'Chorus', 'Hallelujah every heart', 'See the glory of his face',
    'Hallelujah once again', 'Crown him glory evermore',
  ].join('\n'));

  // Substring false positive: contains "standing" but never the word "and".
  add('standing', 'Standing Firm', [
    'Verse 1', 'Standing on the promises', 'Upheld forever by his word',
  ].join('\n'));

  // W8 (#122): the canonical typed form "10000" must beat the nearer numeric
  // title "1000 Tongues" — norm() joins the digit-group comma so the real title
  // carries a whole word "10000" (title-startsWith band), while "1000" only
  // fuzz-matches at distance 1.
  add('ten-thousand', '10,000 Reasons (Bless the Lord)', [
    'Chorus', 'Bless the Lord O my soul', 'Worship His holy name',
  ].join('\n'));
  add('thousand-tongues', '1000 Tongues', [
    'Verse 1', 'A thousand tongues could never say', 'How good you are to me',
  ].join('\n'));

  // W6 (#121): "asbury worship" — the exact-author match must win the partial band
  // over both title matchers ("Heart of Worship") and an author whose NAME contains
  // the common token ("Hillsong Worship").
  addBy('reckless', 'Reckless Love', 'Cory Asbury', [
    'Chorus', 'Oh the overwhelming never ending reckless love of God',
  ].join('\n'));
  addBy('heart-of-worship', 'Heart of Worship', 'Matt Redman', [
    'Verse 1', 'When the music fades all is stripped away',
  ].join('\n'));
  addBy('king-of-kings', 'King of Kings', 'Hillsong Worship', [
    'Verse 1', 'In the darkness we were waiting',
  ].join('\n'));

  // #14: the seeded Blessed Assurance lyric. A bare inflected query has no FTS prefix
  // hit and no nearest-tier expansion within edit tolerance, so the song never reached
  // the scorer at all — the retrieval gate has to open, not just the band.
  add('blessed-assurance', 'Blessed Assurance', [
    'Chorus', 'This is my story this is my song', 'Praising my Saviour all the day long',
  ].join('\n'));
});

test('#14: a bare inflected token reaches the song whose lyric has the other form', () => {
  // "praising" has an exact hit here; the point is that a sibling inflection with NO
  // prefix hit anywhere ("praises") now expands to it through the stem tier and the
  // song is retrieved at all (it scored -1 before). Rank is not asserted for the
  // sibling: "The sound of praise is rising" is one edit away and a fair competitor.
  expect(rankOf('praising', 'all', 'blessed-assurance')).toBe(1);
  expect(rankOf('praises', 'all', 'blessed-assurance')).toBeGreaterThan(0);
});

test('stopword-heavy phrase outranks scattered stopword matches (lyric field)', () => {
  expect(rankOf('the love of god', 'lyric', 'love-of-god')).toBe(1);
});

test('verbatim phrase outranks scattered matches in all-field search', () => {
  expect(rankOf('your love never fails', 'all', 'never-fails')).toBe(1);
});

test('phrase spanning a line break wins and yields a cross-line snippet', () => {
  const results = repo.search('sweet the sound that saved a wretch', 'lyric');
  expect(results[0].song.id).toBe(ids.get('amazing-grace'));
  expect(results[0].snippet).toContain('sweet the sound');
  expect(results[0].snippet).toContain('saved a wretch');
});

test('adjacency across a section boundary does not count as a phrase', () => {
  expect(rankOf('wonderful grace', 'lyric', 'contiguous')).toBe(1);
});

test('repeated terms outrank a single scattered occurrence', () => {
  expect(rankOf('hallelujah glory', 'lyric', 'tf-repeat')).toBe(1);
});

test('typo in a lyric token still ranks the song first, with a snippet', () => {
  const results = repo.search('swet the sound', 'lyric');
  expect(results[0].song.id).toBe(ids.get('amazing-grace'));
  expect(results[0].snippet).not.toBe('');
});

test('type-ahead: a mid-word lyric prefix keeps the song in the full-match band', () => {
  const rs = repo.search('sweet the sou', 'lyric');
  expect(rs[0].song.id).toBe(ids.get('amazing-grace'));
  expect(rs[0].score).toBeGreaterThanOrEqual(380); // "sou" counts as a match, not a lucky partial
});

test('a stopword-only match returns an honest empty list, not 50 junk rows', () => {
  expect(repo.search('zephaniah of', 'lyric')).toHaveLength(0);
});

test('an out-of-range search field does not reach SQL text', () => {
  expect(() => repo.search('grace', 'constructor' as never)).not.toThrow();
});

test('a bare substring inside a longer word does not put a song in results', () => {
  const hits = repo.search('and', 'lyric').map((r) => r.song.id);
  expect(hits).not.toContain(ids.get('standing'));
});

test('a word-interior title substring does not put a song in ALL-field results (W3)', () => {
  // the existing 'and' guard at the end of this file only proves the LYRIC field;
  // 'all' is what operators actually use, and pre-fix "Standing Firm" scored 998 here
  const hits = repo.search('and', 'all').map((r) => r.song.id);
  expect(hits).not.toContain(ids.get('standing'));
});

test('W8 (#122): "10000" ranks 10,000 Reasons above the nearer numeric collision', () => {
  expect(rankOf('10000', 'all', 'ten-thousand')).toBe(1);
  expect(rankOf('10000', 'all', 'thousand-tongues')).toBeGreaterThan(1);
});

test('W6 (#121): exact author match wins the partial band over common-token matchers', () => {
  expect(rankOf('asbury worship', 'all', 'reckless')).toBe(1);
});

test('an exact title survives even a thousand shorter prefix matches', () => {
  const library = createSongsRepo(openTestDb());
  library.addBatch(Array.from({ length: 1001 }, (_, i) => ({ title: 'Grace ' + i, text: 'grace' })));
  const target = library.add({ title: 'Grace', text: 'A long arrangement with many verses\n'.repeat(80) });
  for (const field of ['title', 'all'] as const) {
    const hits = library.search('grace', field);
    expect(hits).toHaveLength(50);
    expect(hits[0].song.id).toBe(target.id);
  }
});

test('spelling corrections use only the field being searched and follow edits and deletes', () => {
  const library = createSongsRepo(openTestDb());
  const title = library.add({ title: 'Only Believe', text: 'I trust' });
  const lyric = library.add({ title: 'Trust', text: 'Only beleive' });
  expect(library.search('beleive', 'title')[0].song.id).toBe(title.id);
  expect(library.search('believe', 'lyric')[0].song.id).toBe(lyric.id);
  const other = library.add({ title: 'Beleive', text: 'Other' });
  expect(library.search('beleive', 'title')[0].song.id).toBe(other.id);
  library.remove(other.id);
  expect(library.search('beleive', 'title')[0].song.id).toBe(title.id);
  library.update(title.id, { title: 'Another Title', sections: [{ label: 'Verse', lines: ['other'] }] });
  expect(library.search('beleive', 'title')).toEqual([]);
});

test('a typo can be a real word in another song, including a transposed short word', () => {
  const library = createSongsRepo(openTestDb());
  library.add({ title: 'Graves Into Gardens', text: 'Morning' });
  library.add({ title: 'Live Forever', text: 'Love' });
  library.add({ title: 'Amazing Grace', text: 'Wonderful' });
  library.add({ title: 'Reckless Love', text: 'Reckless love' });
  for (const field of ['title', 'all'] as const) {
    expect(library.search('amazing grave', field)[0].song.title).toBe('Amazing Grace');
    expect(library.search('reckless live', field)[0].song.title).toBe('Reckless Love');
    expect(library.search('lvoe', field)[0].song.title).toBe('Reckless Love');
  }
});

test('the actual line beats scattered title and lyric words even before the final word is finished', () => {
  const library = createSongsRepo(openTestDb());
  library.add({ title: 'Soul', text: 'O sing my song with all your soul' });
  const target = library.add({ title: 'Ten Thousand Reasons', text: 'My song and my soul\nBless the Lord O my soul' });
  for (const q of ['o my s', 'o my so', 'o my soul']) {
    const first = library.search(q, 'all')[0];
    expect(first.song.id).toBe(target.id);
    expect(first.snippet).toBe('Bless the Lord O my soul');
  }
});

test('a word with an exact hit can also find a different ending', () => {
  expect(rankOf('praise', 'lyric', 'blessed-assurance')).toBeGreaterThan(0);
});

test('a compressed title, initials and a CCLI number find the song in the right fields', () => {
  const library = createSongsRepo(openTestDb());
  const song = library.add({ title: 'How Great Thou Art', text: 'Then sings my soul', ccli: '123456' });
  for (const q of ['howgreat', 'hgta']) {
    expect(library.search(q, 'title')[0].song.id).toBe(song.id);
    expect(library.search(q, 'lyric')).toEqual([]);
  }
  expect(library.search('123456', 'all')[0].song.id).toBe(song.id);
  expect(library.search('CCLI #123456', 'all')[0].song.id).toBe(song.id);
  expect(library.search('123456', 'title')).toEqual([]);
  expect(library.search('123456', 'lyric')).toEqual([]);
});

test('BM25 still favors a concentrated match on a misspelt title over a long unrelated body', () => {
  const library = createSongsRepo(openTestDb());
  library.add({ title: 'A Faithfulness', text: 'Sing another song today\n'.repeat(60) });
  library.add({ title: 'Great Is Thy Faithfulness', text: 'Faithfulness forever' });
  expect(library.search('faithfullness', 'all')[0].song.title).toBe('Great Is Thy Faithfulness');
});

test('a shortened title beats an incidental lyric in All, but a direct title still wins', () => {
  const library = createSongsRepo(openTestDb());
  library.add({ title: 'Only Believe', text: 'From the cross to the throne' });
  library.add({ title: 'The Old Rugged Cross', text: 'An old rugged cross' });
  expect(library.search('the cross', 'all')[0].song.title).toBe('The Old Rugged Cross');
  expect(library.search('the cross', 'lyric')[0].song.title).toBe('Only Believe');
  library.add({ title: 'The Cross', text: 'A new arrangement' });
  expect(library.search('the cross', 'all')[0].song.title).toBe('The Cross');
});

test('one real-word typo in a remembered line keeps the phrase and its two-line preview', () => {
  const library = createSongsRepo(openTestDb());
  library.add({ title: 'My Soul', text: 'Ten voices rise and each one sings to my soul' });
  library.add({ title: 'How Great Thou Art', text: 'My soul sings today\nThen sings\nMy soul with joy' });
  for (const field of ['all', 'lyric'] as const) {
    const hit = library.search('ten sings my soul', field)[0];
    expect(hit.song.title).toBe('How Great Thou Art');
    expect(hit.snippet).toBe('Then sings / My soul with joy');
  }
  library.add({ title: 'Exact', text: 'Ten sings my soul' });
  expect(library.search('ten sings my soul', 'all')[0].song.title).toBe('Exact');
});

test('an exact word inside a phrase beats a prefix with the exact word elsewhere', () => {
  const library = createSongsRepo(openTestDb());
  library.add({ title: 'A', text: 'The stars in heaven I see' });
  library.add({ title: 'B', text: 'The stars in heaven\nThe stars I see' });
  const hit = library.search('the stars i', 'all')[0];
  expect(hit.song.title).toBe('B');
  expect(hit.snippet).toBe('The stars I see');
});

test('a typo cannot join a phrase across sections', () => {
  const library = createSongsRepo(openTestDb());
  library.add({ title: 'My Soul', text: 'Verse 1\nThen sings\n\nChorus\nMy soul' });
  library.add({ title: 'Together', text: 'Then sings my soul' });
  expect(library.search('ten sings my soul', 'all')[0].song.title).toBe('Together');
});

test('an omitted lyric word keeps the line and preview together, below literal matches', () => {
  const library = createSongsRepo(openTestDb());
  const q = 'was blind now i see';
  library.add({ title: 'Now I See', text: 'Was blind\n\nNow I see' });
  library.add({ title: 'I Was Blind', text: 'Now I see how blind I was' });
  library.add({ title: 'Amazing Grace', text: 'Now I see\nWas blind but now I\nsee' });
  for (const field of ['all', 'lyric'] as const) {
    const first = library.search(q, field)[0];
    expect(first.song.title).toBe('Amazing Grace');
    expect(first.snippet).toBe('Was blind but now I / see');
  }
  library.add({ title: 'Literal', text: 'Was blind now I see' });
  expect(library.search(q, 'all')[0].song.title).toBe('Literal');
  library.add({ title: 'Was Blind Now I See', text: 'Other' });
  expect(library.search(q, 'all')[0].song.title).toBe('Was Blind Now I See');
});

test('a nonblank query with no searchable words cannot offer a song to take live', async () => {
  const library = createSongsRepo(openTestDb());
  const song = library.add({ title: 'Abide With Me', text: 'Evening' });
  for (const field of ['all', 'title', 'lyric'] as const) {
    expect((await library.searchForRail('  ', field))[0].song.id).toBe(song.id);
    for (const q of ['???', '#', '恩典']) expect(await library.searchForRail(q, field)).toEqual([]);
  }
});

test('an explicit CCLI lookup ignores numeric titles, lyrics and nearby numbers', async () => {
  const library = createSongsRepo(openTestDb());
  const title = library.add({ title: '123456', text: '123457' });
  const target = library.add({ title: 'Abide With Me', text: 'Evening', ccli: '123456' });
  for (const q of ['CCLI #123456', 'ccli Song No. 0123456']) {
    expect((await library.searchForRail(q, 'all')).map(r => r.song.id)).toEqual([target.id]);
  }
  for (const q of ['CCLI #123457', 'CCLI #123458', 'CCLI #123456789', 'CCLI #']) {
    expect(await library.searchForRail(q, 'all'), q).toEqual([]);
  }
  expect(library.search('123456', 'all')[0].song.id).toBe(title.id);
  expect(library.search('123456', 'all').map(r => r.song.id)).toContain(target.id);
});

test('two exact short words support a real-word typo as the next word is typed', () => {
  const library = createSongsRepo(openTestDb());
  library.add({ title: 'Till We Meet Again', text: 'Till we meet again' });
  const title = library.add({ title: 'Be Still My Soul', text: 'Awake my soul' });
  const lyric = library.add({ title: 'Anthem', text: 'Be still my soul' });
  for (const q of ['be till my', 'be till my s', 'be till my so', 'be till my sou']) {
    expect(library.search(q, 'title')[0]?.song.id, q).toBe(title.id);
    expect(library.search(q, 'all')[0]?.song.id, q).toBe(title.id);
    const first = library.search(q, 'lyric')[0];
    expect(first?.song.id, q).toBe(lyric.id);
    expect(first.snippet).toBe('Be still my soul');
  }
  expect(library.search('be till', 'title')).toEqual([]);
  const exact = library.add({ title: 'Be Till My', text: 'Be till my soul' });
  for (const field of ['all', 'title', 'lyric'] as const) {
    expect(library.search('be till my', field)[0].song.id).toBe(exact.id);
  }
});
