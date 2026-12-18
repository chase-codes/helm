import { useContext, useEffect, useState, type CSSProperties, type JSX } from 'react'
import { ThemeCtx } from './ThemeCtx'
import {
  DEFAULT_FADE_MS,
  FADE_CHOICES,
  FADE_SETTING,
  normalizeFadeMs
} from '../../shared/presentation/fade'
import { segBtnStyle as segBtnStyleFor, segWrapStyle as segWrapStyleFor } from './controls'
import { SettingsHead } from './SettingsHead'
import { SETTINGS_HINT, SETTINGS_TIP } from './settingsCopy'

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

  // The Appearance section's segmented control, value for value.
  const segWrapStyle = segWrapStyleFor(T)
  const segBtnStyle = (active: boolean): CSSProperties => segBtnStyleFor(T, active)

  return (
    <>
      <SettingsHead sub title="Fade between slides" hint={SETTINGS_HINT.fade} />
      <div role="group" aria-label="Fade between slides" style={segWrapStyle}>
        {FADE_CHOICES.map((c) => (
          <button
            key={c.ms}
            style={segBtnStyle(fadeMs === c.ms)}
            title={SETTINGS_TIP.fade[c.ms]}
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
