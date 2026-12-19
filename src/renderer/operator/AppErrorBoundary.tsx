import React from 'react';
import { RADIUS, TYPE } from './scale';
import { SANS } from '../shared/fonts';
import { DARK as T } from '../../shared/theme';

interface State { failed: boolean }

/** The last boundary, above App itself. Each page has its own (ModeErrorBoundary), but the
 * header, Settings, Feedback and the walkthrough sit outside those: a throw there used to
 * unmount the whole window to a blank page with no way back but quitting Helm. The window
 * is not crashed in Chromium's eyes, so main's recovery never reloads it either.
 *
 * What is on screen lives in the main process, so reloading this window changes nothing
 * the room sees. Drawn in the default dark
 * theme: the provider that knows the operator's own theme is inside what failed. */
export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State { return { failed: true }; }
  componentDidCatch(error: unknown): void {
    console.error('[helm] operator window crashed:', error);
  }
  render(): React.ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        data-app-crash
        style={{
          height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 12, background: T.appBg, color: T.text, fontFamily: SANS, fontSize: TYPE.lead, textAlign: 'center'
        }}
      >
        <div>Helm hit a problem. The screens are still showing what they were.</div>
        <button
          autoFocus
          onClick={() => window.location.reload()}
          style={{
            padding: '8px 16px', borderRadius: RADIUS.md, border: `1px solid ${T.accent}`, background: 'transparent',
            color: T.accent, fontFamily: SANS, fontSize: TYPE.body, fontWeight: 600, cursor: 'pointer'
          }}
        >
          Reload Helm
        </button>
      </div>
    );
  }
}
