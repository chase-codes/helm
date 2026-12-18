import { RADIUS, TYPE } from './scale';
import { useContext, useEffect, useState, type CSSProperties, type JSX } from 'react'
import { ThemeCtx } from './ThemeCtx'
import {
  HOTKEY_ACTIONS,
  type HotkeyAction,
  type HotkeyOverrides,
  type HotkeyScope
} from '../../shared/hotkeys/actions'
import { bindingConflict, eventToBinding, formatBinding } from '../../shared/hotkeys/match'
import { MONO } from '../shared/fonts'
import { settingsBtnStyle } from './controls'
import { SettingsHead } from './SettingsHead'
import { SETTINGS_HINT } from './settingsCopy'

export interface ShortcutsSettingsProps {
  overrides: HotkeyOverrides
  onChange: (next: HotkeyOverrides) => void
}

// Page names are the Header tab names (docs/ux-vocabulary.md); a track is named under
// its page.
const GROUPS: { scope: HotkeyScope; title: string }[] = [
  { scope: 'global', title: 'Everywhere' },
  { scope: 'songs', title: 'Songs page' },
  { scope: 'scripture', title: 'Sermon page · Scripture track' }
]

/** Settings → Shortcuts. Renders straight from HOTKEY_ACTIONS so the pane can never
 * disagree with what the dispatcher resolves. Rebinds live in `overrides` (owned by App,
 * persisted to the settings store) — this component is a pure editor over that map. */
export function ShortcutsSettings({ overrides, onChange }: ShortcutsSettingsProps): JSX.Element {
  const T = useContext(ThemeCtx)
  const [capturingId, setCapturingId] = useState<string | null>(null)
  const [conflict, setConflict] = useState<{ binding: string; holder: HotkeyAction } | null>(null)

  // Window-level capture-phase listener while a chip is armed: it must see the key
  // before App's document dispatcher does, and swallow it entirely.
  useEffect(() => {
    if (!capturingId) return
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setCapturingId(null)
        setConflict(null)
        return
      }
      const binding = eventToBinding(e)
      if (!binding) return // bare modifier — keep capturing
      const holder = bindingConflict(binding, capturingId, overrides)
      if (holder) {
        setConflict({ binding, holder })
        return
      }
      const action = HOTKEY_ACTIONS.find((a) => a.id === capturingId)
      const current = action ? (overrides[action.id] ?? action.defaults) : []
      // Rebinding to a key the action already holds is a no-op — recording it anyway would
      // write a redundant single-binding override (dropping any OTHER synonym default holds)
      // and mark the row "customized" for a rebind that changed nothing.
      if (!current.includes(binding)) {
        onChange({ ...overrides, [capturingId]: [binding] })
      }
      setCapturingId(null)
      setConflict(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [capturingId, overrides, onChange])

  const resetOne = (id: string): void => {
    const next = { ...overrides }
    delete next[id]
    onChange(next)
  }

  const rowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '9px 4px',
    borderBottom: `1px solid ${T.hairline}`
  }
  const chipStyle = (fixed: boolean, capturing: boolean): CSSProperties => ({
    fontFamily: MONO,
    fontSize: TYPE.meta,
    fontWeight: 600,
    padding: '5px 9px',
    borderRadius: RADIUS.sm,
    background: capturing ? `${T.accent}22` : T.panel3,
    boxShadow: `inset 0 0 0 1px ${capturing ? T.accent : T.border}`,
    color: fixed ? T.faint : T.text,
    cursor: fixed ? 'default' : 'pointer',
    whiteSpace: 'nowrap'
  })
  const groupTitleStyle: CSSProperties = {
    fontSize: TYPE.meta,
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    color: T.faint,
    fontWeight: 700,
    margin: '18px 0 4px'
  }
  // Reset turns a key back, so it is outlined (grammar rule 11); the small size keeps a
  // row its height when its Reset appears.
  const resetBtnStyle = settingsBtnStyle(T, 'outline', { size: 'sm' })

  return (
    <div>
      <SettingsHead title="Shortcuts" hint={SETTINGS_HINT.shortcuts} gap="4px" />
      {GROUPS.filter((g) => HOTKEY_ACTIONS.some((a) => a.scope === g.scope)).map((g) => (
        <div key={g.scope}>
          <div style={groupTitleStyle}>{g.title}</div>
          {HOTKEY_ACTIONS.filter((a) => a.scope === g.scope).map((a) => {
            const bindings = a.fixed ? a.defaults : (overrides[a.id] ?? a.defaults)
            const overridden = !a.fixed && a.id in overrides
            const capturing = capturingId === a.id
            // Each synonym renders as its own text node (not one joined string) so a
            // single-binding action's chip text stays independently queryable in tests
            // and screen readers, even when a sibling action ships multiple synonyms.
            const chipText: JSX.Element | string = a.digitBlock ? (
              '1–9'
            ) : capturing ? (
              'Press a key…'
            ) : (
              <>
                {bindings.map((b, i) => (
                  <span key={b}>
                    {i > 0 && ' / '}
                    {formatBinding(b)}
                  </span>
                ))}
              </>
            )
            return (
              <div key={a.id} style={rowStyle}>
                <span
                  style={{
                    flex: 1,
                    fontSize: TYPE.body,
                    fontWeight: 500,
                    color: a.fixed ? T.dim : T.text
                  }}
                >
                  {a.label}
                  {overridden && <span style={{ color: T.accent }}> •</span>}
                  {a.note && (
                    <span
                      data-note
                      style={{ display: 'block', marginTop: '2px', fontSize: TYPE.small, fontWeight: 400, color: T.faint }}
                    >
                      {a.note}
                    </span>
                  )}
                </span>
                {capturing && conflict && (
                  <span data-conflict style={{ fontSize: TYPE.small, color: T.live }}>
                    {formatBinding(conflict.binding)} is used by “{conflict.holder.label}”
                  </span>
                )}
                {overridden && (
                  <button
                    aria-label={`reset ${a.label}`}
                    style={resetBtnStyle}
                    onClick={() => resetOne(a.id)}
                  >
                    Reset
                  </button>
                )}
                {a.fixed ? (
                  <span style={chipStyle(true, false)} title="Not rebindable">
                    {chipText}
                  </span>
                ) : (
                  <button
                    aria-label={`rebind ${a.label}`}
                    style={chipStyle(false, capturing)}
                    onClick={() => {
                      setConflict(null)
                      setCapturingId(capturing ? null : a.id)
                    }}
                  >
                    {chipText}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      ))}
      <div style={{ marginTop: '16px' }}>
        <button aria-label="reset all shortcuts" style={resetBtnStyle} onClick={() => onChange({})}>
          Reset all to defaults
        </button>
      </div>
    </div>
  )
}
