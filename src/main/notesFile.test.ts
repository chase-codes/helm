import { describe, expect, test } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import {
  docxXmlToText,
  dropRunningLines,
  markdownToText,
  pdfRunsToText,
  readNotesFile
} from './notesFile'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const p = (...runs: string[]): string =>
  `<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr>${runs.join('')}</w:p>`
const r = (text: string): string =>
  `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
const docx = (body: string): Uint8Array =>
  zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(
      `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`
    ),
    'word/footnotes.xml': strToU8(`<w:footnotes ${W}>${p(r('a footnote'))}</w:footnotes>`)
  })

describe('Word', () => {
  test('tab stop settings are not tabs in the text', () => {
    const xml =
      '<w:document><w:body><w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/><w:tab w:val="right" w:pos="9000"/></w:tabs></w:pPr><w:r><w:t>John 1:1</w:t><w:tab/><w:t>The Word</w:t></w:r></w:p></w:body></w:document>'
    expect(docxXmlToText(xml)).toBe('John 1:1\tThe Word\n')
  })

  test('a line per paragraph, runs joined, entities decoded', () => {
    const xml =
      p(r('John 1:1'), r('-3')) + p(r('In the beginning &amp; &#8220;the Word&#8221;')) + p()
    expect(docxXmlToText(xml)).toBe('John 1:1-3\nIn the beginning & “the Word”\n\n')
  })

  test('tabs, line breaks and table cells are kept; deleted text and fallbacks are not', () => {
    const xml =
      p('<w:r><w:t>65-1204</w:t><w:tab/><w:t>The Rapture</w:t><w:br/><w:t>76 Now</w:t></w:r>') +
      `<w:tbl><w:tr><w:tc>${p(r('cell one'))}</w:tc><w:tc>${p(r('cell two'))}</w:tc></w:tr></w:tbl>` +
      p('<w:del><w:r><w:delText>gone</w:delText></w:r></w:del>', r('kept')) +
      `<mc:AlternateContent><mc:Choice>${p(r('in a box'))}</mc:Choice><mc:Fallback>${p(r('in a box'))}</mc:Fallback></mc:AlternateContent>`
    expect(docxXmlToText(xml)).toBe(
      '65-1204\tThe Rapture\n76 Now\ncell one\ncell two\nkept\nin a box\n'
    )
  })

  test('a .docx file is read whatever it is called, its footnotes after its main text', async () => {
    const res = await readNotesFile('Sunday notes', docx(p(r('Romans 8:28')) + p(r('And we know'))))
    expect(res).toEqual({ ok: true, text: 'Romans 8:28\nAnd we know\n\na footnote' })
  })

  test('files Helm cannot read say what to do instead', async () => {
    const old = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3])
    expect(await readNotesFile('notes.doc', old)).toEqual({
      ok: false,
      error: 'That is an old Word file (.doc). Save it as .docx (File → Save As), then import that.'
    })
    expect(
      await readNotesFile('notes.docx', zipSync({ 'other.xml': strToU8('<x/>') }))
    ).toMatchObject({ ok: false })
    expect(await readNotesFile('notes.txt', new Uint8Array(0))).toEqual({
      ok: false,
      error: 'That file is empty.'
    })
    expect(await readNotesFile('photo.jpg', new Uint8Array(400).fill(1))).toMatchObject({
      ok: false
    })
  })
})

describe('text and Markdown', () => {
  test('plain text keeps its lines; Windows line ends and trailing spaces go', async () => {
    const res = await readNotesFile(
      'n.txt',
      strToU8('John 3:16  \r\nFor God so loved\r\n\r\n\r\n\r\n\r\nNext')
    )
    expect(res).toEqual({ ok: true, text: 'John 3:16\nFor God so loved\n\n\nNext' })
  })

  test('an old Windows text file keeps its curly quotes', async () => {
    const res = await readNotesFile(
      'n.txt',
      new Uint8Array([0x93, 0x48, 0x69, 0x94, 0x20, 0x96, 0x20, 0x4a, 0x6f, 0x68, 0x6e])
    )
    expect(res).toEqual({ ok: true, text: '“Hi” – John' })
  })

  test('Markdown marks come off, line for line', () => {
    const md =
      '# Sunday\n\n**John 1:1-3**\n> 76 Now, the _Rapture_ is...\n- [ ] *65-1204* [The Rapture](https://x.test/a)\n1. First point\n---\nsnake_case stays'
    expect(markdownToText(md)).toBe(
      'Sunday\n\nJohn 1:1-3\n76 Now, the Rapture is...\n65-1204 The Rapture\n1. First point\n\nsnake_case stays'
    )
  })

  test('a .md file goes through it', async () => {
    expect(await readNotesFile('n.md', strToU8('## **Heb 13:8**'))).toEqual({
      ok: true,
      text: 'Heb 13:8'
    })
  })
})

test('PDF runs become lines, with spaces where the page left a gap and blank lines at a jump', () => {
  const run = (
    str: string,
    x: number,
    y: number,
    width = str.length * 5
  ): { str: string; x: number; y: number; width: number; height: number } => ({
    str,
    x,
    y,
    width,
    height: 10
  })
  const text = pdfRunsToText([
    run('John', 50, 700),
    run('1:1-3', 75, 700),
    run('In the beginning', 50, 688),
    run(' ', 130, 688, 3),
    run('was the Word,', 133, 688),
    run('65-1204', 50, 640)
  ])
  expect(text).toBe('John 1:1-3\nIn the beginning was the Word,\n\n65-1204')
})

describe('found in the second review', () => {
  test('Word footnotes and endnotes are read after the notes', async () => {
    const part = (tag: string, text: string): Uint8Array =>
      strToU8(
        `<w:${tag}><w:footnote><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:footnote></w:${tag}>`
      )
    const res = await readNotesFile(
      'notes.docx',
      zipSync({
        'word/document.xml': strToU8(
          '<w:document><w:body><w:p><w:r><w:t>John 1:1</w:t></w:r></w:p></w:body></w:document>'
        ),
        'word/footnotes.xml': part('footnotes', 'See also 1 Peter 1:18-19'),
        'word/endnotes.xml': part('endnotes', '65-1204 ¶76')
      })
    )
    expect(res).toEqual({ ok: true, text: 'John 1:1\n\nSee also 1 Peter 1:18-19\n\n65-1204 ¶76' })
  })

  test('a header that tops every page of a PDF is kept once, and page numbers go', () => {
    const pages = [
      'Sunday AM – Malachi 4:5-6\nBehold, I will send you Elijah\n1',
      'Sunday AM – Malachi 4:5-6\nthe prophet before the coming\n2',
      'Sunday AM – Malachi 4:5-6\nof the great and dreadful day\n3'
    ]
    expect(dropRunningLines(pages)).toEqual([
      'Sunday AM – Malachi 4:5-6\nBehold, I will send you Elijah',
      'the prophet before the coming',
      'of the great and dreadful day'
    ])
  })

  test('pages that only happen to start alike once are left alone', () => {
    const pages = ['John 1:1\ntext', 'Romans 8:28\nmore', 'John 1:1\nagain', 'Luke 2\nend']
    expect(dropRunningLines(pages)).toEqual(pages)
  })
})
