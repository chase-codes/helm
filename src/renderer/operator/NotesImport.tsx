import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type JSX
} from 'react'
import { ThemeCtx } from './ThemeCtx'
import { ModalShell } from './ModalShell'
import { RADIUS, TYPE } from './scale'
import { MONO } from '../shared/fonts'
import {
  modalCancelStyle,
  modalFooterStyle,
  modalPrimaryStyle,
  segBtnStyle,
  segWrapStyle
} from './controls'
import { listScrollStyle } from './listRows'
import { ListEmpty } from './ListEmpty'
import { INSTALL_HINT } from '../../shared/scripture/labels'
import {
  addLabel,
  type NotesFiled,
  type NotesReview,
  type NotesRow
} from '../../shared/notes/review'

export interface NotesImportProps {
  open: boolean
  onClose: () => void
  /** The ticked rows are in the schedules. `label` says how many, for the Undo toast. */
  onFiled: (filed: NotesFiled, label: string) => void
}

/** How long after the last change (a paste, a file, a keystroke) the notes are read. */
export const NOTES_REVIEW_DEBOUNCE_MS = 300

export const NOTES_FILE_HINT = 'Word, PDF, text or Markdown'
export const NOTES_EMPTY =
  'Verses, tape numbers and quotes from the notes show up here, in order, ready to add.'
export const NOTES_NONE = 'No verses, tape numbers or quotes found in these notes.'

/** A row's tick and choice survive the notes being read again (a typo fixed on the left),
 * so they are kept by what the row is, not by where it is. */
function rowKeys(rows: NotesRow[]): string[] {
  const seen = new Map<string, number>()
  return rows.map((r) => {
    const base = `${r.kind}|${r.source}`
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return `${base}#${n}`
  })
}

interface Override {
  checked?: boolean
  chosen?: number
}

export function NotesImport({ open, onClose, onFiled }: NotesImportProps): JSX.Element | null {
  const T = useContext(ThemeCtx)
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [review, setReview] = useState<NotesReview | null>(null)
  // The text the review on screen was read from. While it trails the box, the list is a
  // beat old: it dims, and nothing can be added from it.
  const [reviewedText, setReviewedText] = useState('')
  const [overrides, setOverrides] = useState<Record<string, Override>>({})
  const [saving, setSaving] = useState(false)
  const [dragging, setDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textRef = useRef<HTMLTextAreaElement | null>(null)
  const reviewSeq = useRef(0)

  // Read the notes a beat after they stop changing. Each read carries a number so a slow
  // answer for old text can never replace the answer for what is on screen now.
  useEffect(() => {
    if (!open) return
    const seq = ++reviewSeq.current
    if (text.trim() === '') {
      const t = setTimeout(() => setReview(null), 0)
      return () => clearTimeout(t)
    }
    const t = setTimeout(() => {
      window.helm.notes
        .review(text)
        .then((r) => {
          if (reviewSeq.current !== seq) return
          setReview(r)
          setReviewedText(text)
        })
        .catch((err: unknown) => {
          console.error(err)
          if (reviewSeq.current === seq) setError("Couldn't read the notes. Try again.")
        })
    }, NOTES_REVIEW_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [open, text])

  const rows = useMemo(() => review?.rows ?? [], [review])
  const keys = useMemo(() => rowKeys(rows), [rows])
  const state = (i: number): { checked: boolean; chosen: number } => {
    const o = overrides[keys[i]]
    const row = rows[i]
    const chosen = o?.chosen !== undefined && o.chosen < row.choices.length ? o.chosen : row.chosen
    return { checked: row.choices.length > 0 && (o?.checked ?? row.checked), chosen }
  }
  const patch = (i: number, o: Override): void =>
    setOverrides((prev) => ({ ...prev, [keys[i]]: { ...prev[keys[i]], ...o } }))

  const picks = {
    readings: [] as NotesRow['choices'][number]['readings'],
    quotes: [] as NotesRow['choices'][number]['quotes']
  }
  let toCheck = 0
  // Counted in schedule rows, ticked or not, so the line and the button speak one unit.
  let verses = 0
  let quotes = 0
  rows.forEach((row, i) => {
    const s = state(i)
    if (row.flag?.tone === 'check') toCheck += 1
    verses += row.choices[s.chosen]?.readings.length ?? 0
    quotes += row.choices[s.chosen]?.quotes.length ?? 0
    if (!s.checked) return
    picks.readings.push(...row.choices[s.chosen].readings)
    picks.quotes.push(...row.choices[s.chosen].quotes)
  })
  const label = addLabel(picks.readings.length, picks.quotes.length)
  const stale = review !== null && reviewedText !== text
  const canAdd = !saving && !stale && picks.readings.length + picks.quotes.length > 0

  const commit = useCallback((): void => {
    if (!canAdd) return
    setSaving(true)
    setError(null)
    window.helm.notes
      .file({
        readings: picks.readings,
        quotes: picks.quotes.map((q) => ({ msgId: q.msgId, ord: q.ord, part: q.part }))
      })
      .then((filed) => {
        onClose()
        onFiled(filed, label.replace(/^Add /, 'Added '))
      })
      .catch((err: unknown) => {
        console.error(err)
        setSaving(false)
        setError("Couldn't add them. Try again.")
      })
    // `picks` and `label` are derived from the state below on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAdd, rows, overrides, onClose, onFiled])

  // The dialog owns the keyboard while it is up: Escape closes it, Mod+Enter adds, and no
  // plain key reaches the page behind it (an arrow there would step the live verse). Keys
  // with Ctrl, Cmd or Alt pass, so the screens can still be released from here.
  useLayoutEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        // Not while the rows are being added: the toast with Undo follows the close.
        if (!saving) onClose()
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        e.stopPropagation()
        commit()
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose, commit, saving])

  if (!open) return null

  const takeFile = (file: File | undefined): void => {
    if (!file || reading) return
    setError(null)
    setReading(true)
    file
      .arrayBuffer()
      .then((data) => window.helm.notes.readFile(file.name, data))
      .then((res) => {
        if (res.ok) {
          setFileName(file.name)
          setText(res.text)
          // Another document: ticks and choices made on the last one do not carry over.
          setOverrides({})
        } else {
          setError(res.error)
        }
      })
      .catch((err: unknown) => {
        console.error(err)
        setError("Couldn't read that file. Paste the notes instead.")
      })
      .finally(() => setReading(false))
  }

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setDragging(false)
    takeFile(e.dataTransfer.files?.[0])
  }

  /** Show where a row came from: select it in the notes and bring it into view. */
  const showInNotes = (row: NotesRow): void => {
    const el = textRef.current
    if (!el) return
    el.focus()
    el.setSelectionRange(row.start, row.end)
    const lines = el.value.slice(0, row.start).split('\n').length - 1
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 20
    el.scrollTop = Math.max(0, lines * lineHeight - el.clientHeight / 3)
  }

  const summary = [
    verses ? `${verses} ${verses === 1 ? 'verse' : 'verses'}` : '',
    quotes ? `${quotes} ${quotes === 1 ? 'quote' : 'quotes'}` : '',
    toCheck ? `${toCheck} to check` : ''
  ].filter(Boolean)

  const headStyle: CSSProperties = {
    padding: '16px 22px',
    borderBottom: `1px solid ${T.hairline}`,
    flexShrink: 0
  }
  const bodyStyle: CSSProperties = {
    flex: 1,
    minHeight: 0,
    display: 'flex',
    gap: '1px',
    background: T.hairline
  }
  const paneStyle: CSSProperties = {
    background: T.panel,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    minWidth: 0
  }
  const capsStyle: CSSProperties = {
    fontSize: TYPE.caps,
    letterSpacing: '0.1em',
    color: T.faint,
    fontWeight: 600
  }
  const pickBtnStyle: CSSProperties = {
    height: '30px',
    padding: '0 12px',
    borderRadius: RADIUS.md,
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    fontSize: TYPE.body,
    fontWeight: 600,
    color: T.text,
    flexShrink: 0
  }
  const textStyle: CSSProperties = {
    flex: 1,
    minHeight: 0,
    margin: '0 16px 16px',
    padding: '12px 14px',
    resize: 'none',
    background: T.inputBg,
    color: T.text,
    borderRadius: RADIUS.md,
    boxShadow: `inset 0 0 0 ${dragging ? 2 : 1}px ${dragging ? T.accent : T.border}`,
    border: 'none',
    outline: 'none',
    fontSize: TYPE.body,
    lineHeight: 1.55,
    fontFamily: 'inherit'
  }
  const rowStyle = (dim: boolean): CSSProperties => ({
    display: 'flex',
    gap: '10px',
    padding: '10px 12px',
    borderRadius: RADIUS.md,
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.hairline}`,
    opacity: dim ? 0.62 : 1
  })
  const tagStyle = (color: string): CSSProperties => ({
    fontSize: TYPE.micro,
    letterSpacing: '0.08em',
    fontWeight: 700,
    color,
    background: `${color}22`,
    borderRadius: RADIUS.sm,
    padding: '2px 6px',
    flexShrink: 0
  })
  const lineBtnStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: TYPE.meta,
    color: T.faint,
    flexShrink: 0,
    padding: '0 2px'
  }
  const oneLine: CSSProperties = {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  }

  return (
    <ModalShell onClose={saving ? undefined : onClose} width="1080px" maxWidth="96vw" height="86vh">
      <div
        style={{ display: 'contents' }}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <div style={headStyle}>
          <div style={{ fontWeight: 700, fontSize: TYPE.heading }}>Import notes</div>
          <div style={{ fontSize: TYPE.body, color: T.dim, marginTop: '4px', lineHeight: 1.4 }}>
            Paste the pastor’s notes, or choose a file. Helm reads the verses printed under each
            reference as well as the reference, and flags where they disagree.
          </div>
        </div>

        <div style={bodyStyle}>
          <div style={{ ...paneStyle, flex: '0 0 44%' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '12px 16px 10px',
                flexShrink: 0
              }}
            >
              <span style={{ ...capsStyle, flex: 1 }}>THE NOTES</span>
              <span style={{ fontSize: TYPE.small, color: T.faint, ...oneLine, minWidth: 0 }}>
                {reading ? 'Reading…' : fileName || NOTES_FILE_HINT}
              </span>
              <button
                style={pickBtnStyle}
                onClick={() => fileInputRef.current?.click()}
                disabled={reading}
              >
                Choose file…
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.pdf,.txt,.md,.markdown,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  // So choosing the same file twice in a row reads it again.
                  e.target.value = ''
                  takeFile(file)
                }}
              />
            </div>
            <textarea
              ref={textRef}
              style={textStyle}
              value={text}
              autoFocus
              spellCheck={false}
              aria-label="The notes"
              placeholder="Paste the notes here, or drop a file."
              onChange={(e) => {
                setText(e.target.value)
                setError(null)
              }}
            />
          </div>

          <div style={{ ...paneStyle, flex: 1 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '12px 16px 10px',
                flexShrink: 0,
                minHeight: '52px'
              }}
            >
              <span style={{ ...capsStyle, flex: 1 }}>FOUND IN THE NOTES</span>
              <span
                style={{ fontSize: TYPE.small, color: toCheck ? T.accent : T.faint }}
                data-notes-summary
              >
                {summary.join(' · ')}
              </span>
            </div>
            {error && (
              <div
                role="alert"
                style={{
                  padding: '0 16px 10px',
                  fontSize: TYPE.body,
                  color: T.accent,
                  flexShrink: 0
                }}
              >
                {error}
              </div>
            )}
            {review && !review.hasBible && rows.length > 0 && (
              <div
                style={{
                  padding: '0 16px 10px',
                  fontSize: TYPE.small,
                  color: T.dim,
                  flexShrink: 0
                }}
              >
                {INSTALL_HINT} so Helm can check the printed verses. Until then references are
                listed as written.
              </div>
            )}
            <div
              style={{
                ...listScrollStyle(),
                padding: '0 16px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                opacity: stale ? 0.62 : 1
              }}
              data-notes-stale={stale || undefined}
            >
              {text.trim() === '' && <ListEmpty>{NOTES_EMPTY}</ListEmpty>}
              {text.trim() !== '' && review && rows.length === 0 && (
                <ListEmpty>{NOTES_NONE}</ListEmpty>
              )}
              {rows.map((row, i) => {
                const s = state(i)
                const choice = row.choices[s.chosen]
                const color =
                  row.kind === 'verse' ? T.scripture : row.kind === 'quote' ? T.message : T.faint
                return (
                  <div key={keys[i]} style={rowStyle(!s.checked)} data-notes-row={row.kind}>
                    <input
                      type="checkbox"
                      checked={s.checked}
                      disabled={row.choices.length === 0}
                      aria-label={choice ? `Add ${choice.title}` : row.source}
                      style={{
                        margin: '2px 0 0',
                        alignSelf: 'flex-start',
                        accentColor: T.accent,
                        visibility: row.choices.length === 0 ? 'hidden' : 'visible',
                        flexShrink: 0
                      }}
                      onChange={(e) => patch(i, { checked: e.target.checked })}
                    />
                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={tagStyle(color)}>
                          {row.kind === 'verse' ? 'VERSE' : row.kind === 'quote' ? 'QUOTE' : 'NOTE'}
                        </span>
                        <span
                          style={{
                            fontSize: TYPE.body,
                            fontWeight: 700,
                            color: T.text,
                            ...oneLine,
                            flex: 1,
                            minWidth: 0
                          }}
                        >
                          {choice ? choice.title : row.source}
                          {row.meta && (
                            <span style={{ fontWeight: 400, color: T.dim }}> · {row.meta}</span>
                          )}
                        </span>
                        <button
                          style={lineBtnStyle}
                          title={`Show “${row.source}” in the notes`}
                          onClick={() => showInNotes(row)}
                        >
                          line {row.line}
                        </button>
                      </div>
                      {choice?.preview && (
                        <div style={{ fontSize: TYPE.small, color: T.dim, ...oneLine }}>
                          {choice.preview}
                        </div>
                      )}
                      {row.flag && (
                        <div
                          data-notes-flag={row.flag.tone}
                          style={{
                            fontSize: TYPE.small,
                            lineHeight: 1.45,
                            color: row.flag.tone === 'check' ? T.accent : T.faint
                          }}
                        >
                          {row.flag.text}
                        </div>
                      )}
                      {row.choices.length > 1 && (
                        <div
                          style={{
                            ...segWrapStyle(T, 'sm'),
                            alignSelf: 'flex-start',
                            background: T.panel3
                          }}
                        >
                          {row.choices.map((c, ci) => (
                            <button
                              key={c.label}
                              style={segBtnStyle(T, ci === s.chosen, 'sm')}
                              title={c.title}
                              aria-pressed={ci === s.chosen}
                              onClick={() => patch(i, { chosen: ci, checked: true })}
                            >
                              {c.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        <div style={modalFooterStyle(T)}>
          <span style={{ flex: 1, fontSize: TYPE.small, color: T.faint }}>
            Verses go to the Scripture schedule and quotes to the Message schedule, in the order of
            the notes.
          </span>
          <button style={modalCancelStyle(T)} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button style={modalPrimaryStyle(T, canAdd)} onClick={commit} disabled={!canAdd}>
            {saving ? 'Adding…' : label}
          </button>
        </div>
      </div>
    </ModalShell>
  )
}
