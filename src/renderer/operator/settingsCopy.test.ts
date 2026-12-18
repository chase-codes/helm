import { describe, expect, it } from 'vitest'
import { SETTINGS_HINT, SETTINGS_HINT_MAX } from './settingsCopy'

describe('Settings copy (grammar rule 11)', () => {
  it.each(Object.entries(SETTINGS_HINT))('the %s hint fits in two lines', (_id, hint) => {
    expect(hint.length).toBeLessThanOrEqual(SETTINGS_HINT_MAX)
    // A sentence, not a fragment and not a list.
    expect(hint.endsWith('.')).toBe(true)
    expect(hint).not.toMatch(/[—–;]/)
  })
})
