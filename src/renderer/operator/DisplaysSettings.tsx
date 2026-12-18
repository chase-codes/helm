import { RADIUS, TYPE } from './scale';
import { useContext, type CSSProperties, type JSX } from 'react'
import { ThemeCtx } from './ThemeCtx'
import { useDisplayStatus } from '../shared/useHelm'
import { OUTPUT_ROLES, OUTPUT_VIEWS } from '../../shared/displays/roles'
import type { OutputRole, OutputViewMode } from '../../shared/types'
import { MONO } from '../shared/fonts'
import { segBtnStyle as segBtnStyleFor, segWrapStyle as segWrapStyleFor, settingsHintStyle } from './controls'
import { SettingsHead } from './SettingsHead'
import { SETTINGS_HINT, SETTINGS_TIP } from './settingsCopy'

const VIEW_LABEL: Record<OutputViewMode, string> = {
  slides: 'Slides',
  leader: 'Leader',
  mirror: 'Mirror'
}

export function DisplaysSettings(): JSX.Element {
  const T = useContext(ThemeCtx)
  const { displays } = useDisplayStatus()

  const rowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '12px 4px',
    borderBottom: `1px solid ${T.hairline}`
  }
  const nameStyle: CSSProperties = { fontSize: TYPE.body, fontWeight: 600, color: T.text }
  const specChipStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: TYPE.meta,
    color: T.faint
  }
  const operatorTagStyle: CSSProperties = {
    fontSize: TYPE.body,
    fontWeight: 600,
    color: T.accentInk,
    background: T.accent,
    padding: '4px 10px',
    borderRadius: RADIUS.sm,
    whiteSpace: 'nowrap'
  }
  const roleSelectStyle: CSSProperties = {
    height: '30px',
    padding: '0 8px',
    borderRadius: RADIUS.md,
    background: T.panel2,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    fontSize: TYPE.body,
    fontWeight: 600,
    color: T.text
  }
  // Two identical monitors with no name share one fingerprint, and so one role and view.
  // That changes what a click does, so it is said on the page while it is true.
  const twins = new Set(displays.map((d) => d.fingerprint)).size < displays.length
  const segWrapStyle = segWrapStyleFor(T, 'sm')
  const segStyle = (active: boolean): CSSProperties => segBtnStyleFor(T, active, 'sm')

  return (
    <>
      <SettingsHead title="Displays" hint={SETTINGS_HINT.displays} />
      {twins && (
        <div data-twins style={{ ...settingsHintStyle(T), color: T.text, marginBottom: '8px' }}>
          {SETTINGS_TIP.twins}
        </div>
      )}
      {displays.map((d, i) => {
        const name = d.label || `${d.width}×${d.height}`
        return (
          <div key={`${d.fingerprint}-${i}`} style={rowStyle}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={nameStyle}>{name}</div>
              <div style={specChipStyle}>{`${d.width}×${d.height} @${d.scaleFactor}x`}</div>
            </div>
            {d.isOperator ? (
              <span style={operatorTagStyle}>Operator screen</span>
            ) : (
              <>
                <select
                  style={roleSelectStyle}
                  title={SETTINGS_TIP.role}
                  value={d.role ?? 'audience'}
                  data-testid={`role-${d.fingerprint}`}
                  onChange={(e) =>
                    window.helm.displays.setRole(d.fingerprint, e.target.value as OutputRole)
                  }
                >
                  {OUTPUT_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
                {d.role !== 'off' && (
                  <div style={segWrapStyle}>
                    {OUTPUT_VIEWS.map((v) => (
                      <button
                        key={v}
                        style={segStyle(d.view === v)}
                        title={SETTINGS_TIP.view[v]}
                        data-testid={`view-${d.fingerprint}-${v}`}
                        onClick={() => window.helm.displays.setView(d.fingerprint, v)}
                      >
                        {VIEW_LABEL[v]}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )
      })}
    </>
  )
}
