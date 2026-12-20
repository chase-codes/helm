import { describe, it, expect } from 'vitest';
import {
  applyListEdit,
  enterInLines,
  indentLines,
  outdentLines,
  parseListLines,
  serializeListLines,
  toggleSectionLine,
  toggleSubLines
} from './listLines';
import { preSlideFor } from './cards';
import type { PreCard } from '../types';

describe('parseListLines', () => {
  it('reads plain lines as items, exactly as before', () => {
    expect(parseListLines(['- a', '• b', 'c', '-', ''])).toEqual([
      { kind: 'item', text: 'a' },
      { kind: 'item', text: 'b' },
      { kind: 'item', text: 'c' }
    ]);
  });

  it('a colon ends a section, a tab starts a sub-item, a blank line leaves a gap', () => {
    expect(parseListLines(['This week:', 'Dinner', '\tBring a dish', '   - Sign up', '', '', 'Coming up:', 'Campout'])).toEqual([
      { kind: 'section', text: 'This week' },
      { kind: 'item', text: 'Dinner' },
      { kind: 'sub', text: 'Bring a dish' },
      { kind: 'sub', text: 'Sign up' },
      { kind: 'gap', text: '' },
      { kind: 'section', text: 'Coming up' },
      { kind: 'item', text: 'Campout' }
    ]);
  });

  it('keeps a colon inside an item, and drops blank lines at either end', () => {
    expect(parseListLines(['', 'Youth night: 7:00 PM', '', ':', ''])).toEqual([{ kind: 'item', text: 'Youth night: 7:00 PM' }]);
  });

  it('reads "# Name" as a section too, and leaves a long sentence ending in a colon as an item', () => {
    const long = 'Please remember to bring the following with you on Sunday:';
    expect(parseListLines(['# This week', long, 'Thank you.:'])).toEqual([
      { kind: 'section', text: 'This week' },
      { kind: 'item', text: long },
      { kind: 'item', text: 'Thank you.:' }
    ]);
    const hashed = parseListLines([`# ${long}`]);
    expect(hashed[0].kind).toBe('section');
    expect(parseListLines(serializeListLines(hashed))).toEqual(hashed);
  });

  it('round-trips through the stored form', () => {
    const typed = ['This week:', 'Dinner', '\tBring a dish', '', 'Campout'];
    expect(serializeListLines(parseListLines(typed))).toEqual(typed);
  });
});

describe('preSlideFor with a shaped list', () => {
  const card = (points: string[]): PreCard => ({ id: 'x', type: 'list', title: 'Announcements', enabled: true, points, shaped: true });

  it('a list saved before sections keeps every line an item', () => {
    const old: PreCard = { id: 'x', type: 'list', title: 'Announcements', enabled: true, points: ['Bring a dish to share:', '# of helpers: 5'] };
    const slide = preSlideFor(old);
    expect(slide.points).toEqual(['Bring a dish to share:', '# of helpers: 5']);
    expect(slide.list).toBeUndefined();
  });

  it('carries the shape only when there is one', () => {
    expect(preSlideFor(card(['a', 'b'])).list).toBeUndefined();
    const slide = preSlideFor(card(['Soon:', 'a', '\tb']));
    expect(slide.points).toEqual(['Soon', 'a', 'b']);
    expect(slide.list?.map((l) => l.kind)).toEqual(['section', 'item', 'sub']);
  });
});

describe('editing the typed lines', () => {
  const run = (value: string, edit: ReturnType<typeof indentLines>): string => (edit ? applyListEdit(value, edit) : value);

  it('Tab tucks the caret line under the one above and keeps the caret in its words', () => {
    const v = 'Dinner\nBring a dish';
    const edit = indentLines(v, 12, 12);
    expect(run(v, edit)).toBe('Dinner\n\tBring a dish');
    expect(edit?.selStart).toBe(13);
  });

  it.each([
    ['Dinner\n', 7, 'Dinner\n\t'],
    ['Dinner\n\nPicnic', 7, 'Dinner\n\t\nPicnic'],
    ['\nPicnic', 0, '\t\nPicnic'],
    ['', 0, '\t']
  ] as const)('Tab starts a sub-item before typing at the blank line in %j', (value, at, expected) => {
    const edit = indentLines(value, at, at);
    expect(run(value, edit)).toBe(expected);
    expect(edit).toMatchObject({ selStart: at + 1, selEnd: at + 1 });
    expect(indentLines(expected, at + 1, at + 1)).toBeNull();
    expect(run(expected, outdentLines(expected, at + 1, at + 1))).toBe(value);
  });

  it('leaves gaps alone when indenting a selection', () => {
    const value = 'Dinner\n\nPicnic';
    const tucked = run(value, toggleSubLines(value, 0, value.length));
    expect(tucked).toBe('\tDinner\n\n\tPicnic');
    expect(run(tucked, toggleSubLines(tucked, 0, tucked.length))).toBe(value);
  });

  it('Tab over a selection tucks every line; Shift+Tab brings them back', () => {
    const v = 'a\nb\nc';
    const tucked = run(v, indentLines(v, 2, 5));
    expect(tucked).toBe('a\n\tb\n\tc');
    expect(run(tucked, outdentLines(tucked, 2, tucked.length))).toBe(v);
  });

  it('Shift+Tab on a main item does nothing, so the key keeps its usual job', () => {
    expect(outdentLines('a\nb', 2, 2)).toBeNull();
  });

  it('the Sub-item button toggles', () => {
    const v = 'a\nb';
    const tucked = run(v, toggleSubLines(v, 2, 2));
    expect(tucked).toBe('a\n\tb');
    expect(run(tucked, toggleSubLines(tucked, 3, 3))).toBe(v);
  });

  it('the Section button adds the colon and takes it off again', () => {
    const v = 'This week\nDinner';
    const on = run(v, toggleSectionLine(v, 3));
    expect(on).toBe('This week:\nDinner');
    expect(run(on, toggleSectionLine(on, 3))).toBe(v);
  });

  it('the Section button marks a long line "# Name", and takes "# " off again', () => {
    const v = 'Sunday School for all ages, 9:15 in the hall';
    const on = run(v, toggleSectionLine(v, 5));
    expect(on).toBe(`# ${v}`);
    expect(parseListLines([on])[0].kind).toBe('section');
    expect(run(on, toggleSectionLine(on, 5))).toBe(v);
    expect(run('# This week', toggleSectionLine('# This week', 4))).toBe('This week');
  });

  it('Tab keeps the caret in the same place in the words', () => {
    const v = 'a\nService';
    const edit = indentLines(v, 5, 5); // the caret in Ser|vice
    expect(run(v, edit)).toBe('a\n\tService');
    expect(edit?.selStart).toBe(6);
    const sec = 'a\nTimes:';
    const atEnd = indentLines(sec, sec.length, sec.length);
    expect(run(sec, atEnd)).toBe('a\n\tTimes');
    expect(atEnd?.selStart).toBe('a\n\tTimes'.length);
  });

  it('the Section button on an empty line starts a section with the caret before the colon', () => {
    const v = 'a\n';
    const edit = toggleSectionLine(v, 2);
    expect(run(v, edit)).toBe('a\n:');
    expect(edit?.selStart).toBe(2);
  });

  it('Enter in a sub-item starts another; Enter on an empty one steps back out', () => {
    const v = 'a\n\tb';
    const next = run(v, enterInLines(v, v.length, v.length));
    expect(next).toBe('a\n\tb\n\t');
    expect(run(next, enterInLines(next, next.length, next.length))).toBe('a\n\tb\n');
    expect(enterInLines('a', 1, 1)).toBeNull();
  });
});
