import { HOTKEY_ACTIONS, type HotkeyOverrides } from '../../../shared/hotkeys/actions';
import { bindingsFor, formatBinding } from '../../../shared/hotkeys/match';
import type { TourKey } from './tours';

/**
 * The key caps for one row of a step's `keys`: what the action is bound to now, or the
 * keys the step wrote out. A digit block is one cap, `1–9`, as in Settings → Shortcuts.
 * Empty when the action has no key at all; the row is then left out.
 */
export function keyCaps(k: TourKey, overrides: HotkeyOverrides): string[] {
  if ('keys' in k) return k.keys.map((b) => formatBinding(b));
  if (HOTKEY_ACTIONS.find((a) => a.id === k.action)?.digitBlock) return ['1–9'];
  return bindingsFor(k.action, overrides).map((b) => formatBinding(b));
}
