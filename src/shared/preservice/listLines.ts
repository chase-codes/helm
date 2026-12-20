import { cleanListPoints } from './listPoints';

/**
 * What one line of a list card is. A list is still typed as plain lines; the shape comes
 * from how a line is typed, never from a mode the operator has to set:
 *
 *   - a short line that ends in a colon is a section ("This week:"), drawn without the
 *     colon. This is TaskPaper's rule for a project, and how a list is introduced in
 *     ordinary writing. "# This week", the markdown habit, is read the same way;
 *   - a line that starts with a tab (or two or more spaces) is a sub-item of the line above;
 *   - a blank line between two lines leaves a gap;
 *   - anything else is an item, exactly as before.
 */
export type ListLineKind = 'item' | 'sub' | 'section' | 'gap';
export interface ListLine {
  kind: ListLineKind;
  text: string;
}

const INDENT = /^(?:\t| {2,})/;
/** Past this a line ending in a colon is a sentence ("Please remember to bring the
 *  following with you on Sunday:"), not the name of a section. */
export const SECTION_MAX = 40;

/** Reads typed (or stored) lines into list lines. Markers are stripped as cleanListPoints
 *  strips them, empty lines at either end and runs of them collapse, and a section or a
 *  sub-item with nothing in it is dropped. */
export function parseListLines(lines: string[], opts: { sections?: boolean } = {}): ListLine[] {
  // A list saved before sections existed (PreCard.shaped unset) reads every line as typed.
  const sections = opts.sections ?? true;
  const out: ListLine[] = [];
  let gapPending = false;
  for (const raw of lines) {
    const indented = INDENT.test(raw);
    // "# Name" is a section however long it is; the marker comes off like any other.
    const hash = sections && !indented && /^\s*#+\s+\S/.test(raw);
    const [text] = cleanListPoints([hash ? raw.replace(/^\s*#+\s+/, '') : raw]);
    if (!text) {
      // Only a truly blank line is a gap: a lone "-" is a marker with nothing after it.
      if (raw.trim() === '') gapPending = out.length > 0;
      continue;
    }
    const section = text.replace(/:+$/, '').trim();
    // A colon with nothing in front of it names no section.
    if (sections && section === '') continue;
    if (gapPending) out.push({ kind: 'gap', text: '' });
    gapPending = false;
    if (indented) out.push({ kind: 'sub', text });
    else if (hash) out.push({ kind: 'section', text: section });
    else if (sections && text.endsWith(':') && section.length <= SECTION_MAX && !/[.!?,;]$/.test(section)) out.push({ kind: 'section', text: section });
    else out.push({ kind: 'item', text });
  }
  return out;
}

/** The stored form: the same lines the operator typed, cleaned. Round-trips through
 *  parseListLines, and a list with no sections, sub-items or gaps stores exactly what
 *  cleanListPoints always stored. */
export function serializeListLines(list: ListLine[]): string[] {
  return list.map((l) => (l.kind === 'gap' ? '' : l.kind === 'sub' ? `\t${l.text}` : l.kind === 'section' ? (l.text.length <= SECTION_MAX && !/[.!?,;:]$/.test(l.text) ? `${l.text}:` : `# ${l.text}`) : l.text));
}

/** True when the list is more than plain items, so the slide needs to carry its shape. */
export function hasListShape(list: ListLine[]): boolean {
  return list.some((l) => l.kind !== 'item');
}

/** The words only, for a one-line summary of the card. */
export function listTexts(list: ListLine[]): string[] {
  return list.filter((l) => l.kind !== 'gap').map((l) => l.text);
}

// ---- Editing the typed text -------------------------------------------------------------

/** One replacement in the items field: put `insert` where [from, to) was, then select
 *  [selStart, selEnd). null means "nothing to do, let the key do what it normally does". */
export interface ListEdit {
  from: number;
  to: number;
  insert: string;
  selStart: number;
  selEnd: number;
}

function lineSpan(value: string, start: number, end: number): { from: number; to: number } {
  const from = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  // A selection that ends at the very start of a line does not include that line.
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const nl = value.indexOf('\n', last);
  return { from, to: nl === -1 ? value.length : nl };
}

function rewriteLines(value: string, start: number, end: number, fn: (line: string) => string): ListEdit | null {
  const { from, to } = lineSpan(value, start, end);
  const before = value.slice(from, to);
  const lines = before.split('\n');
  const after = lines.map(fn);
  const insert = after.join('\n');
  if (insert === before) return null;
  if (start === end) {
    // A caret keeps its place in the line's words: it moves with the indent, and never
    // past the end of the line (a section's colon comes off when it is indented).
    const lead = (l: string): number => (/^\s*/.exec(l) as RegExpExecArray)[0].length;
    const delta = lead(after[0]) - lead(lines[0]);
    const at = Math.min(from + after[0].length, Math.max(from, start + delta));
    return { from, to, insert, selStart: at, selEnd: at };
  }
  return { from, to, insert, selStart: from, selEnd: from + insert.length };
}

const isSubLine = (line: string): boolean => INDENT.test(line);
const outdentLine = (line: string): string => line.replace(/^(?:\t+| {2,})/, '');

/** Tab: the caret's line (or every selected line) becomes a sub-item. */
export function indentLines(value: string, start: number, end: number): ListEdit | null {
  // A blank line at the caret is where the next item goes. Inside a selection it is a gap.
  return rewriteLines(value, start, end, (line) => {
    if (isSubLine(line) || (start !== end && !line.trim())) return line;
    return `\t${line.replace(/:+\s*$/, '')}`;
  });
}

/** Shift+Tab: back to a main item. */
export function outdentLines(value: string, start: number, end: number): ListEdit | null {
  return rewriteLines(value, start, end, outdentLine);
}

/** The button reflects the indent even before the new sub-item has any words to preview. */
export function isSubSelection(value: string, start: number, end: number): boolean {
  const { from, to } = lineSpan(value, start, end);
  const span = value.slice(from, to);
  if (start === end) return isSubLine(span);
  const lines = span.split('\n').filter((l) => l.trim() !== '');
  return lines.length > 0 && lines.every(isSubLine);
}

/** The Sub-item button: indents, or outdents when every line it covers already is one. */
export function toggleSubLines(value: string, start: number, end: number): ListEdit | null {
  return isSubSelection(value, start, end) ? outdentLines(value, start, end) : indentLines(value, start, end);
}

/** The Section button: the caret's line becomes a section (a colon on the end), or goes
 *  back to an item when it already is one. On an empty line it starts a section to type. */
export function toggleSectionLine(value: string, start: number): ListEdit | null {
  const { from, to } = lineSpan(value, start, start);
  const line = value.slice(from, to);
  const bare = outdentLine(line).trimEnd();
  const lead = line.length - outdentLine(line).length;
  const hashed = /^\s*#+\s+/.exec(bare);
  if (hashed || parseListLines([bare])[0]?.kind === 'section') {
    // Already a section, however it was typed: back to an item, colon and "# " both off.
    const insert = bare.replace(/^\s*#+\s+/, '').replace(/:+$/, '').trimEnd();
    const cut = hashed ? hashed[0].length : 0;
    const at = Math.min(from + insert.length, Math.max(from, start - lead - cut));
    return { from, to, insert, selStart: at, selEnd: at };
  }
  // A long line, or one that ends a sentence, would not read as a section with a colon
  // on the end (SECTION_MAX): it is marked "# Name" instead, which always does.
  const name = bare.replace(/:+$/, '').trimEnd();
  if (name && (name.length > SECTION_MAX || /[.!?,;]$/.test(name))) {
    const insert = `# ${name}`;
    const at = Math.min(from + insert.length, Math.max(from, start - lead) + 2);
    return { from, to, insert, selStart: at, selEnd: at };
  }
  const insert = `${bare}:`;
  // The caret sits before the colon, so the section's name is typed straight in.
  const at = from + bare.length;
  return { from, to, insert, selStart: at, selEnd: at };
}

/** Enter inside a sub-item carries on with another sub-item; Enter on an empty sub-item
 *  steps back out to a main item, the way every outline editor does. */
export function enterInLines(value: string, start: number, end: number): ListEdit | null {
  if (start !== end) return null;
  const { from, to } = lineSpan(value, start, start);
  const line = value.slice(from, to);
  if (!isSubLine(line)) return null;
  if (line.trim() === '') return { from, to, insert: '', selStart: from, selEnd: from };
  const at = start + 2;
  return { from: start, to: start, insert: '\n\t', selStart: at, selEnd: at };
}

export function applyListEdit(value: string, edit: ListEdit): string {
  return value.slice(0, edit.from) + edit.insert + value.slice(edit.to);
}
