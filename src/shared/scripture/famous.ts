// The verses people quote, roughly best known first. Verse search uses it for ONE thing:
// when several verses match what was typed equally well ("trust in the lord" is in sixty),
// the one a congregation knows leads, instead of whichever comes first in the Bible.
// It never outranks a better match; it only settles a tie.
//
// Hand-kept, like the stories in passages.ts, and checked against the bundled KJV in
// famous.test.ts. A range lists each of its verses, in order.
import type { ParsedRef } from './refs'

const LIST = `
John 3:16; Jeremiah 29:11; Romans 8:28; Philippians 4:13; Genesis 1:1; Proverbs 3:5-6; Psalm 23:1-6;
Romans 12:1-2; Philippians 4:6-7; Matthew 28:19-20; Ephesians 2:8-9; Galatians 5:22-23; John 10:10;
Acts 1:8; 2 Timothy 3:16; Romans 3:23; Romans 6:23; John 14:6; Isaiah 40:31; Joshua 1:9; Hebrews 11:1;
Isaiah 41:10; Matthew 11:28-30; Romans 10:9-10; Hebrews 13:8; John 1:1; John 1:14; Matthew 6:33;
2 Corinthians 5:17; Isaiah 53:5-6; 1 John 1:9; Romans 5:8; Hebrews 12:1-2; Psalm 46:10; Psalm 46:1;
2 Chronicles 7:14; Acts 2:38; John 11:25-26; John 11:35; John 8:32; John 14:1-3; John 14:27; John 15:5;
John 15:13; John 16:33; John 1:12; John 3:3; John 3:7; John 3:17; John 4:24; John 5:24; John 6:35;
John 8:12; John 8:36; John 10:11; John 10:27-28; John 13:34-35; John 14:12; John 14:15; John 15:7;
John 19:30; John 20:29; Matthew 5:3-12; Matthew 5:13-16; Matthew 6:9-13; Matthew 7:7-8; Matthew 7:1;
Matthew 16:18; Matthew 18:20; Matthew 19:26; Matthew 22:37-39; Matthew 24:35; Matthew 4:4; Matthew 4:19;
Matthew 5:44; Matthew 6:19-21; Matthew 6:24; Matthew 6:34; Matthew 7:12; Matthew 7:13-14; Matthew 16:24-26;
Matthew 24:14; Matthew 24:27; Matthew 24:36; Matthew 25:21; Matthew 28:6; Matthew 28:18;
Mark 16:15-18; Mark 8:36; Mark 9:23; Mark 10:27; Mark 10:45; Mark 11:22-24; Mark 12:30-31; Mark 1:15;
Luke 1:37; Luke 2:10-14; Luke 6:38; Luke 6:31; Luke 9:23; Luke 10:27; Luke 11:9-10; Luke 12:32;
Luke 17:26-30; Luke 18:27; Luke 19:10; Luke 23:34; Luke 23:43; Luke 24:6; Luke 24:49; Luke 4:18;
Acts 2:1-4; Acts 2:17; Acts 2:21; Acts 2:39; Acts 4:12; Acts 16:31; Acts 17:11; Acts 20:35; Acts 3:19;
Acts 5:29; Acts 10:34; Acts 19:2;
Romans 1:16-17; Romans 5:1; Romans 8:1; Romans 8:31; Romans 8:37-39; Romans 10:13; Romans 10:17;
Romans 12:12; Romans 12:21; Romans 15:13; Romans 8:14; Romans 8:16-18; Romans 8:26; Romans 10:14-15;
Romans 13:8; Romans 14:8; Romans 3:10; Romans 5:12; Romans 6:4; Romans 6:14; Romans 8:11;
1 Corinthians 13:4-8; 1 Corinthians 13:13; 1 Corinthians 10:13; 1 Corinthians 15:55-58; 1 Corinthians 2:9;
1 Corinthians 6:19-20; 1 Corinthians 16:13-14; 1 Corinthians 1:18; 1 Corinthians 3:16; 1 Corinthians 13:1-3;
1 Corinthians 13:11-12; 1 Corinthians 15:51-52; 1 Corinthians 12:13; 1 Corinthians 11:23-26;
2 Corinthians 12:9; 2 Corinthians 5:7; 2 Corinthians 9:7; 2 Corinthians 4:17-18; 2 Corinthians 5:21;
2 Corinthians 1:3-4; 2 Corinthians 3:17; 2 Corinthians 10:4-5; 2 Corinthians 6:14; 2 Corinthians 13:14;
Galatians 2:20; Galatians 6:7-9; Galatians 5:1; Galatians 3:28; Galatians 6:2; Galatians 5:16; Galatians 1:8;
Ephesians 6:10-12; Ephesians 3:20; Ephesians 4:32; Ephesians 2:10; Ephesians 6:13-18; Ephesians 4:4-6;
Ephesians 5:25; Ephesians 1:3; Ephesians 4:11-13; Ephesians 5:18-20; Ephesians 6:1-4; Ephesians 4:30;
Philippians 4:4; Philippians 4:8; Philippians 4:19; Philippians 1:6; Philippians 1:21; Philippians 2:5-11;
Philippians 3:13-14; Philippians 2:3-4; Philippians 4:11;
Colossians 3:23; Colossians 3:2; Colossians 3:12-17; Colossians 1:16-17; Colossians 2:9;
1 Thessalonians 5:16-18; 1 Thessalonians 4:16-17; 1 Thessalonians 5:23; 2 Thessalonians 2:3;
2 Timothy 1:7; 2 Timothy 2:15; 2 Timothy 4:7-8; 2 Timothy 3:17; 2 Timothy 4:2; 1 Timothy 6:10;
1 Timothy 4:12; 1 Timothy 2:5; 1 Timothy 6:12; 1 Timothy 3:16; Titus 2:11-13; Titus 3:5;
Hebrews 4:12; Hebrews 11:6; Hebrews 4:16; Hebrews 10:23-25; Hebrews 12:11; Hebrews 13:5; Hebrews 9:27;
Hebrews 1:1-2; Hebrews 12:14; Hebrews 13:2; Hebrews 11:3; Hebrews 10:38; Hebrews 12:28-29; Hebrews 4:15;
James 1:2-5; James 4:7-8; James 1:12; James 1:17; James 1:19; James 1:22; James 2:17; James 2:26;
James 5:16; James 4:10; James 5:14-15; James 4:14; James 1:27;
1 Peter 5:7; 1 Peter 2:9; 1 Peter 2:24; 1 Peter 5:8; 1 Peter 3:15; 1 Peter 1:3; 1 Peter 4:8; 1 Peter 1:23;
2 Peter 3:9; 2 Peter 1:20-21; 2 Peter 3:8; 2 Peter 1:3-4;
1 John 4:8; 1 John 4:4; 1 John 4:18-19; 1 John 4:7; 1 John 3:1; 1 John 5:14; 1 John 2:15; 1 John 1:7;
1 John 3:16; 1 John 5:4; 1 John 4:16; 1 John 5:7; 1 John 3:2; 3 John 1:2; Jude 1:3; Jude 1:24-25;
Revelation 3:20; Revelation 21:4; Revelation 1:8; Revelation 22:13; Revelation 21:1; Revelation 22:20;
Revelation 1:7; Revelation 3:14-16; Revelation 10:7; Revelation 12:11; Revelation 22:17-19; Revelation 4:11;
Revelation 5:12; Revelation 19:16; Revelation 2:7; Revelation 2:10; Revelation 18:4; Revelation 19:7;
Revelation 20:12; Revelation 22:12; Revelation 1:18; Revelation 3:8; Revelation 7:17; Revelation 10:1;
Psalm 119:105; Psalm 119:11; Psalm 91:1-2; Psalm 91:11; Psalm 100:1-5; Psalm 118:24; Psalm 121:1-2;
Psalm 27:1; Psalm 27:4; Psalm 27:14; Psalm 34:8; Psalm 37:4-5; Psalm 51:10; Psalm 103:1-5; Psalm 139:14;
Psalm 139:23-24; Psalm 1:1-3; Psalm 19:1; Psalm 19:14; Psalm 24:1; Psalm 30:5; Psalm 34:1; Psalm 34:18;
Psalm 37:23-25; Psalm 40:1-3; Psalm 42:1; Psalm 55:22; Psalm 56:3; Psalm 84:10-11; Psalm 90:12;
Psalm 95:1; Psalm 107:1; Psalm 116:15; Psalm 122:1; Psalm 126:5-6; Psalm 127:1; Psalm 133:1; Psalm 136:1;
Psalm 145:18; Psalm 150:6; Psalm 8:3-4; Psalm 16:11; Psalm 18:2; Psalm 20:7; Psalm 22:1; Psalm 32:8;
Psalm 34:19; Psalm 37:3; Psalm 37:7; Psalm 51:1-2; Psalm 51:12; Psalm 62:1-2; Psalm 63:1; Psalm 66:1;
Psalm 73:26; Psalm 86:5; Psalm 91:4; Psalm 103:12; Psalm 118:8; Psalm 119:89; Psalm 138:2; Psalm 147:3;
Psalm 24:7-10; Psalm 34:7; Psalm 91:7; Psalm 96:1; Psalm 98:1; Psalm 115:1; Psalm 121:8; Psalm 144:15;
Proverbs 22:6; Proverbs 18:10; Proverbs 3:9-10; Proverbs 4:23; Proverbs 16:3; Proverbs 16:9; Proverbs 16:18;
Proverbs 18:21; Proverbs 27:17; Proverbs 29:18; Proverbs 1:7; Proverbs 9:10; Proverbs 15:1; Proverbs 17:17;
Proverbs 17:22; Proverbs 18:24; Proverbs 31:10; Proverbs 31:30; Proverbs 14:12; Proverbs 11:30; Proverbs 3:11-12;
Proverbs 4:7; Proverbs 10:22; Proverbs 13:24; Proverbs 14:34; Proverbs 22:1; Proverbs 23:7; Proverbs 28:13;
Ecclesiastes 3:1-8; Ecclesiastes 12:1; Ecclesiastes 12:13-14; Ecclesiastes 3:11; Ecclesiastes 4:9-12;
Ecclesiastes 11:1; Song of Solomon 2:1; Song of Solomon 2:4; Song of Solomon 8:7;
Isaiah 9:6-7; Isaiah 26:3; Isaiah 43:2; Isaiah 54:17; Isaiah 55:8-9; Isaiah 55:11; Isaiah 6:8; Isaiah 7:14;
Isaiah 1:18; Isaiah 40:8; Isaiah 53:3-4; Isaiah 6:1-3; Isaiah 40:28-30; Isaiah 43:18-19; Isaiah 55:6;
Isaiah 61:1-3; Isaiah 64:8; Isaiah 12:2; Isaiah 25:8; Isaiah 28:10-12; Isaiah 35:5-6; Isaiah 40:3-5;
Isaiah 43:1; Isaiah 45:22; Isaiah 53:1; Isaiah 55:1; Isaiah 58:6; Isaiah 59:1-2; Isaiah 59:19; Isaiah 60:1-2;
Isaiah 65:24; Isaiah 6:5; Isaiah 11:1-2; Isaiah 30:21; Isaiah 41:13; Isaiah 49:15-16; Isaiah 53:7;
Jeremiah 33:3; Jeremiah 1:5; Jeremiah 17:7-9; Jeremiah 31:3; Jeremiah 32:27; Jeremiah 29:12-13; Jeremiah 32:17;
Jeremiah 31:33; Jeremiah 23:29; Jeremiah 20:9; Jeremiah 8:20; Jeremiah 8:22;
Lamentations 3:22-23; Ezekiel 36:26; Ezekiel 37:1-4; Ezekiel 22:30; Ezekiel 18:4;
Daniel 3:17-18; Daniel 3:25; Daniel 6:10; Daniel 12:3-4; Daniel 2:44; Daniel 12:9-10; Daniel 5:27;
Hosea 4:6; Hosea 6:3; Joel 2:25; Joel 2:28-29; Joel 2:32; Amos 3:3; Amos 3:7; Amos 8:11; Jonah 2:9;
Micah 6:8; Micah 5:2; Nahum 1:7; Habakkuk 2:2-4; Habakkuk 2:14; Habakkuk 3:17-19; Zephaniah 3:17;
Haggai 2:9; Zechariah 4:6; Zechariah 14:7; Zechariah 9:9; Zechariah 13:6; Malachi 3:10; Malachi 4:5-6;
Malachi 3:6; Malachi 3:8; Malachi 4:1-2; Malachi 3:1; Malachi 3:16-17;
Genesis 1:26-27; Genesis 1:3; Genesis 2:7; Genesis 2:18; Genesis 2:24; Genesis 3:15; Genesis 12:1-3;
Genesis 50:20; Genesis 22:8; Genesis 22:14; Genesis 28:15; Genesis 6:8; Genesis 9:13; Genesis 15:6;
Genesis 18:14; Genesis 28:16; Genesis 32:26; Genesis 1:31; Genesis 3:6; Genesis 5:24;
Exodus 14:13-14; Exodus 20:1-17; Exodus 3:14; Exodus 15:26; Exodus 33:14; Exodus 12:13; Exodus 15:2;
Exodus 3:5; Exodus 4:12; Exodus 14:15; Exodus 19:5; Exodus 33:18;
Leviticus 19:18; Leviticus 17:11; Leviticus 20:26; Numbers 6:24-26; Numbers 23:19; Numbers 14:18;
Numbers 21:9; Numbers 13:30; Numbers 32:23;
Deuteronomy 6:4-9; Deuteronomy 31:6; Deuteronomy 31:8; Deuteronomy 8:3; Deuteronomy 28:1-2;
Deuteronomy 29:29; Deuteronomy 30:19; Deuteronomy 7:9; Deuteronomy 32:4; Deuteronomy 33:27; Deuteronomy 18:15;
Deuteronomy 28:13; Joshua 24:15; Joshua 1:8; Joshua 1:5; Judges 6:12; Judges 16:28; Ruth 1:16-17;
1 Samuel 16:7; 1 Samuel 15:22; 1 Samuel 17:45-47; 1 Samuel 3:10; 1 Samuel 2:2; 1 Samuel 12:24;
2 Samuel 22:2-3; 1 Kings 18:21; 1 Kings 19:12; 1 Kings 18:38-39; 1 Kings 17:14; 1 Kings 3:9;
2 Kings 2:9-11; 2 Kings 6:16-17; 2 Kings 5:14; 1 Chronicles 16:34; 1 Chronicles 4:10; 1 Chronicles 29:11;
2 Chronicles 20:15; 2 Chronicles 16:9; 2 Chronicles 20:20; 2 Chronicles 15:7; Ezra 7:10;
Nehemiah 8:10; Nehemiah 4:14; Nehemiah 6:3; Esther 4:14; Job 19:25-26; Job 1:21; Job 13:15; Job 23:10;
Job 42:2; Job 14:14; Job 38:4; Job 42:5-6; Job 2:10
`

const KEY = (book: string, ch: number, v: number): string => `${book}:${ch}:${v}`

/** Every listed reference, in the order listed. Exported for the test that checks each one
 * exists in the bundled KJV. */
export const FAMOUS_REFS: ParsedRef[] = LIST.split(';')
  .map((part) => part.trim())
  .filter(Boolean)
  .map((part) => {
    const m = part.match(/^(.+) (\d+):(\d+)(?:-(\d+))?$/)
    if (!m) throw new Error(`famous: bad reference "${part}"`)
    const from = Number(m[3])
    return { book: m[1], ch: Number(m[2]), from, to: m[4] ? Number(m[4]) : from }
  })

const RANK = new Map<string, number>()
for (const r of FAMOUS_REFS) for (let v = r.from; v <= r.to; v++) if (!RANK.has(KEY(r.book, r.ch, v))) RANK.set(KEY(r.book, r.ch, v), RANK.size)

/** Where a verse stands among the well-known ones: 0 is the best known. Verses not listed
 * all share `UNRANKED`, so they keep the order of the Bible among themselves. */
export const UNRANKED = 0xffff
export function fameRank(book: string, chapter: number, verse: number): number {
  return RANK.get(KEY(book, chapter, verse)) ?? UNRANKED
}
