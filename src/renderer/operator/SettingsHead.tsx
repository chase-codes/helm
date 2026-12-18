import { useContext, type CSSProperties, type JSX } from 'react'
import { ThemeCtx } from './ThemeCtx'
import { settingsHintStyle, settingsTitleStyle } from './controls'

export interface SettingsHeadProps {
  title: string
  /** One of `SETTINGS_HINT`: two lines at most. */
  hint: string
  /** The second part of a section (Fade between slides, Song schedule). */
  sub?: boolean
  /** Space under the hint, where what follows brings its own. */
  gap?: CSSProperties['marginBottom']
}

/** The top of every Settings section: its title and the quiet lines under it. */
export function SettingsHead({ title, hint, sub = false, gap }: SettingsHeadProps): JSX.Element {
  const T = useContext(ThemeCtx)
  return (
    <>
      <div style={settingsTitleStyle(sub)}>{title}</div>
      <div data-settings-hint style={{ ...settingsHintStyle(T), ...(gap === undefined ? null : { marginBottom: gap }) }}>
        {hint}
      </div>
    </>
  )
}
