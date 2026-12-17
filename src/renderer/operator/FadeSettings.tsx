import { useContext, useEffect, useState, type CSSProperties, type JSX } from 'react'
import { ThemeCtx } from './ThemeCtx'
import {
  DEFAULT_FADE_MS,
  FADE_CHOICES,
  FADE_SETTING,
  normalizeFadeMs
} from '../../shared/presentation/fade'

/** Settings › Displays: the fade between slides. Saving the setting is the whole job: main
 *  pushes it to the screens as it is stored (ipc.ts), so a change shows on the very next
 *  slide. */
export function FadeSettings(): JSX.Element {
  const T = useContext(ThemeCtx)
  const [fadeMs, setFadeMs] = useState(DEFAULT_FADE_MS)

  useEffect(() => {
    let live = true
    void window.helm.settings
      .get<unknown>(FADE_SETTING, DEFAULT_FADE_MS)
      .then((v) => {
        if (live) setFadeMs(normalizeFadeMs(v))
      })
      .catch(console.error)
    return () => {
      live = false
    }
  }, [])

  const choose = (ms: number): void => {
    setFadeMs(ms)
    window.helm.settings.set(FADE_SETTING, ms)
  }

  const titleStyle: CSSProperties = { fontSize: '15px', fontWeight: 700, margin: '26px 0 4px' }
  const hintStyle: CSSProperties = {
    fontSize: '12.5px',
    color: T.dim,
    lineHeight: 1.4,
    marginBottom: '16px'
  }
  // The Appearance section's segmented control, value for value.
  const segWrapStyle: CSSProperties = {
    display: 'inline-flex',
    gap: '4px',
    background: T.panel2,
    padding: '4px',
    borderRadius: '10px'
  }
  const segBtnStyle = (active: boolean): CSSProperties => ({
    padding: '7px 16px',
    borderRadius: '7px',
    fontSize: '13px',
    fontWeight: active ? 700 : 600,
    color: active ? T.accentInk : T.dim,
    background: active ? T.accent : 'transparent'
  })

  return (
    <>
      <div style={titleStyle}>Fade between slides</div>
      <div style={hintStyle}>
        Each change on the audience screen fades into the next instead of cutting, and Take
        down fades to black. Quick is a fifth of a second, Medium half a second, Slow a full
        second. The stage screen and the Leader view always cut, so the people leading are
        never behind, and so does the livestream, whose lower thirds sit over the video.
      </div>
      <div role="group" aria-label="Fade between slides" style={segWrapStyle}>
        {FADE_CHOICES.map((c) => (
          <button
            key={c.ms}
            style={segBtnStyle(fadeMs === c.ms)}
            aria-pressed={fadeMs === c.ms}
            onClick={() => choose(c.ms)}
          >
            {c.label}
          </button>
        ))}
      </div>
    </>
  )
}
