import { useContext, type CSSProperties, type JSX } from 'react'
import { ThemeCtx } from './ThemeCtx'
import { ScreenLookCtx } from '../shared/ScreenLookCtx'
import { SlideCanvas } from '../shared/SlideCanvas'
import { mediaSrc } from '../../shared/media/slides'
import { CANVAS_GOLD } from '../../shared/slideAccents'
import type { Slide } from '../../shared/types'
import {
  DEFAULT_SCREEN_LOOK,
  LOOK_ACCENTS,
  LOOK_BACKGROUNDS,
  LOOK_FONTS,
  LOOK_PICTURE,
  LOOK_TEXT_COLORS,
  isHelmLook,
  type LookColor,
  type ScreenLook
} from '../../shared/screenLook'

// What the two previews show. Fixed words, so the only thing that moves while the
// operator tries looks is the look.
const SAMPLE_SONG: Slide = {
  kind: 'lyrics',
  lines: ['Amazing grace', 'How sweet the sound']
}
const SAMPLE_SCRIPTURE: Slide = {
  kind: 'scripture',
  accent: CANVAS_GOLD,
  ref: 'Psalm 23:1',
  columns: [{ version: 'KJV', text: 'The LORD is my shepherd; I shall not want.' }]
}

/** Settings › Screen look: the background, fonts and colours of what the room sees. The
 *  look lives in main; a choice here is sent there and comes back through ScreenLookCtx to
 *  this window's previews and to every screen at once, so there is nothing to save. */
export function ScreenLookSettings(): JSX.Element {
  const T = useContext(ThemeCtx)
  const look = useContext(ScreenLookCtx)

  const change = (patch: Partial<ScreenLook>): void => window.helm.screenLook.set({ ...look, ...patch })
  const importPicture = (): void => {
    void window.helm.screenLook.importPicture().catch(console.error)
  }
  const onPicture = look.background === LOOK_PICTURE

  const titleStyle: CSSProperties = { fontSize: '15px', fontWeight: 700, marginBottom: '4px' }
  const hintStyle: CSSProperties = { fontSize: '12.5px', color: T.dim, lineHeight: 1.4, marginBottom: '14px' }
  const groupLabelStyle: CSSProperties = {
    fontSize: '11px',
    fontWeight: 700,
    letterSpacing: '0.07em',
    textTransform: 'uppercase',
    color: T.dim,
    margin: '18px 0 10px'
  }
  const rowLabelStyle: CSSProperties = { fontSize: '12.5px', fontWeight: 600, color: T.text, marginBottom: '6px' }
  // Pinned while the section scrolls, so the operator sees what a choice does from any
  // control. The negative top pulls it over the pane's own 18px padding, and the panel
  // colour hides the controls sliding underneath.
  const previewRowStyle: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '10px',
    position: 'sticky',
    top: '-18px',
    zIndex: 1,
    background: T.panel,
    // 4px wider each side than the column: a chosen swatch's ring reaches 2px past it.
    padding: '18px 4px 10px',
    margin: '-18px -4px -10px'
  }
  const previewStyle: CSSProperties = { borderRadius: '8px', overflow: 'hidden', boxShadow: `inset 0 0 0 1px ${T.border}` }
  const ring = (on: boolean): string => (on ? `0 0 0 2px ${T.accent}` : `inset 0 0 0 1px ${T.border}`)
  const swatchRowStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: '10px 8px' }
  const swatchBtnStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '5px',
    width: '48px'
  }
  const swatchStyle = (bg: string, on: boolean): CSSProperties => ({
    width: '48px',
    height: '28px',
    borderRadius: '7px',
    background: bg,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    boxShadow: ring(on)
  })
  const swatchNameStyle = (on: boolean): CSSProperties => ({
    fontSize: '11px',
    fontWeight: on ? 700 : 500,
    color: on ? T.text : T.dim
  })
  const pillsWrapStyle: CSSProperties = {
    display: 'flex',
    gap: '4px',
    background: T.panel2,
    padding: '4px',
    borderRadius: '10px'
  }
  const pillStyle = (active: boolean, family?: string): CSSProperties => ({
    flex: 1,
    height: '30px',
    padding: '0 8px',
    borderRadius: '7px',
    fontSize: '12.5px',
    fontWeight: active ? 700 : 600,
    color: active ? T.accentInk : T.dim,
    background: active ? T.accent : 'transparent',
    whiteSpace: 'nowrap',
    ...(family ? { fontFamily: family } : null)
  })
  const pictureRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: '10px', marginTop: '12px' }
  const importBtnStyle: CSSProperties = {
    height: '30px',
    padding: '0 12px',
    borderRadius: '8px',
    fontSize: '12.5px',
    fontWeight: 600,
    color: T.text,
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    whiteSpace: 'nowrap'
  }
  const dotRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: '10px' }
  const dotStyle = (color: string, on: boolean): CSSProperties => ({
    width: '24px',
    height: '24px',
    borderRadius: '50%',
    background: color,
    boxShadow: ring(on),
    flexShrink: 0
  })
  const colourRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '12px' }
  const colourLabelStyle: CSSProperties = { ...rowLabelStyle, marginBottom: 0, width: '52px' }
  const resetStyle = (on: boolean): CSSProperties => ({
    ...importBtnStyle,
    marginTop: '20px',
    color: on ? T.text : T.faint,
    opacity: on ? 1 : 0.6,
    cursor: on ? 'pointer' : 'default'
  })

  const fontPills = (label: string, value: string, field: 'songFont' | 'scriptureFont'): JSX.Element => (
    <div style={{ marginBottom: '12px' }}>
      <div style={rowLabelStyle}>{label}</div>
      <div role="group" aria-label={`${label} font`} style={pillsWrapStyle}>
        {LOOK_FONTS.map((f) => (
          <button
            key={f.id}
            style={pillStyle(value === f.id, f.stack)}
            aria-pressed={value === f.id}
            data-testid={`${field}-${f.id}`}
            onClick={() => change({ [field]: f.id })}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  )
  const colourDots = (label: string, value: string, field: 'text' | 'accent', list: readonly LookColor[]): JSX.Element => (
    <div style={colourRowStyle}>
      <div style={colourLabelStyle}>{label}</div>
      <div role="group" aria-label={`${label} colour`} style={dotRowStyle}>
        {list.map((c) => (
          <button
            key={c.id}
            style={dotStyle(c.swatch, value === c.id)}
            title={c.label}
            aria-label={c.label}
            aria-pressed={value === c.id}
            data-testid={`${field}-${c.id}`}
            onClick={() => change({ [field]: c.id })}
          />
        ))}
      </div>
    </div>
  )

  const changed = !isHelmLook(look)

  return (
    <>
      <div style={titleStyle}>Screen look</div>
      <div style={hintStyle}>
        The background, fonts and colours for songs, scripture, quotes and announcements. A
        change shows on the screen at once, so set this up before the service. Slides made in
        Helm keep their own look.
      </div>
      <div style={previewRowStyle} data-testid="look-preview">
        <div style={previewStyle}>
          <SlideCanvas slide={SAMPLE_SONG} />
        </div>
        <div style={previewStyle}>
          <SlideCanvas slide={SAMPLE_SCRIPTURE} />
        </div>
      </div>

      <div style={groupLabelStyle}>Background</div>
      <div role="group" aria-label="Background" style={swatchRowStyle}>
        {LOOK_BACKGROUNDS.map((b) => {
          const on = look.background === b.id
          return (
            <button
              key={b.id}
              style={swatchBtnStyle}
              aria-pressed={on}
              data-testid={`background-${b.id}`}
              onClick={() => change({ background: b.id })}
            >
              <span style={swatchStyle(b.swatch, on)} />
              <span style={swatchNameStyle(on)}>{b.label}</span>
            </button>
          )
        })}
        {look.picture && (
          <button
            style={swatchBtnStyle}
            aria-pressed={onPicture}
            data-testid="background-picture"
            onClick={() => change({ background: LOOK_PICTURE })}
          >
            <span style={swatchStyle(`#000 url("${mediaSrc(look.picture)}")`, onPicture)} />
            <span style={swatchNameStyle(onPicture)}>Picture</span>
          </button>
        )}
      </div>
      {/* Always drawn, so choosing the picture moves nothing below it (grammar rule 5);
          the two pills ghost until the picture is the background. */}
      <div style={pictureRowStyle}>
        <button style={importBtnStyle} onClick={importPicture}>
          + Import a picture
        </button>
        <div
          role="group"
          aria-label="Picture brightness"
          style={{ ...pillsWrapStyle, flex: 1, opacity: onPicture ? 1 : 0.45 }}
        >
          <button
            style={pillStyle(onPicture && look.pictureDim)}
            aria-pressed={onPicture && look.pictureDim}
            disabled={!onPicture}
            onClick={() => change({ pictureDim: true })}
          >
            Darken picture
          </button>
          <button
            style={pillStyle(onPicture && !look.pictureDim)}
            aria-pressed={onPicture && !look.pictureDim}
            disabled={!onPicture}
            onClick={() => change({ pictureDim: false })}
          >
            As it is
          </button>
        </div>
      </div>

      <div style={groupLabelStyle}>Font</div>
      {fontPills('Songs and announcements', look.songFont, 'songFont')}
      {fontPills('Scripture and quotes', look.scriptureFont, 'scriptureFont')}

      <div style={groupLabelStyle}>Colour</div>
      {colourDots('Text', look.text, 'text', LOOK_TEXT_COLORS)}
      {colourDots('Accent', look.accent, 'accent', LOOK_ACCENTS)}

      <button
        style={resetStyle(changed)}
        disabled={!changed}
        onClick={() => change({ ...DEFAULT_SCREEN_LOOK, picture: look.picture, pictureDim: look.pictureDim })}
      >
        Back to Helm&rsquo;s look
      </button>
    </>
  )
}
