import { RADIUS, TYPE } from './scale';
import { useContext, type CSSProperties, type JSX } from 'react'
import { ThemeCtx } from './ThemeCtx'
import { FAMILIES, type ThemeFamily, type ThemeMode } from '../../shared/theme'
import { segBtnStyle as segBtnStyleFor, segWrapStyle as segWrapStyleFor } from './controls'
import { SettingsHead } from './SettingsHead'
import { SETTINGS_HINT } from './settingsCopy'

export interface AppearanceSettingsProps {
  family: ThemeFamily
  onFamilyChange: (f: ThemeFamily) => void
  themeMode: ThemeMode
  onModeChange: (m: ThemeMode) => void
}

/** Settings › Appearance: theme-family cards + dark/light mode control. */
export function AppearanceSettings({
  family,
  onFamilyChange,
  themeMode,
  onModeChange
}: AppearanceSettingsProps): JSX.Element {
  const T = useContext(ThemeCtx)

  const groupLabelStyle: CSSProperties = {
    fontSize: TYPE.meta,
    fontWeight: 700,
    letterSpacing: '0.07em',
    textTransform: 'uppercase',
    color: T.dim,
    margin: '18px 0 10px'
  }
  const cardsRowStyle: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '12px'
  }
  const cardStyle = (active: boolean): CSSProperties => ({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: '8px',
    padding: '12px 14px',
    borderRadius: RADIUS.lg,
    background: T.panel2,
    boxShadow: `inset 0 0 0 ${active ? 2 : 1}px ${active ? T.accent : T.border}`,
    textAlign: 'left'
  })
  const swatchRowStyle: CSSProperties = { display: 'flex', gap: '6px' }
  const swatchStyle = (bg: string): CSSProperties => ({
    width: '18px',
    height: '18px',
    borderRadius: RADIUS.sm,
    background: bg,
    boxShadow: `inset 0 0 0 1px ${T.border}`
  })
  const segWrapStyle = segWrapStyleFor(T)
  const segBtnStyle = (active: boolean): CSSProperties => segBtnStyleFor(T, active)

  return (
    <>
      <SettingsHead title="Appearance" hint={SETTINGS_HINT.appearance} />
      <div style={groupLabelStyle}>Theme</div>
      <div style={cardsRowStyle}>
        {(Object.keys(FAMILIES) as ThemeFamily[]).map((f) => {
          const fam = FAMILIES[f]
          const active = f === family
          return (
            <button
              key={f}
              style={cardStyle(active)}
              onClick={() => onFamilyChange(f)}
              data-testid={`family-${f}`}
            >
              <span style={swatchRowStyle}>
                <span style={swatchStyle(fam[themeMode].appBg)} />
                <span style={swatchStyle(fam[themeMode].panel2)} />
                <span style={swatchStyle(fam[themeMode].accent)} />
              </span>
              <span style={{ fontSize: TYPE.body, fontWeight: 700, color: T.text }}>
                {fam.label} {active && <span style={{ color: T.accent }}>✓</span>}
              </span>
              <span style={{ fontSize: TYPE.small, color: T.dim }}>{fam.presetName[themeMode]}</span>
            </button>
          )
        })}
      </div>
      <div style={groupLabelStyle}>Mode</div>
      <div style={segWrapStyle}>
        {(['dark', 'light'] as ThemeMode[]).map((m) => (
          <button key={m} style={segBtnStyle(m === themeMode)} onClick={() => onModeChange(m)}>
            {m === 'dark' ? 'Dark' : 'Light'}
          </button>
        ))}
      </div>
    </>
  )
}
