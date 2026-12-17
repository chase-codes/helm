import { useEffect, useState, type JSX, type ReactNode } from 'react';
import { DEFAULT_SCREEN_LOOK, sanitizeScreenLook, type ScreenLook } from '../../shared/screenLook';
import { ScreenLookCtx } from './ScreenLookCtx';

/**
 * Fetch-then-subscribe to main's screen look, for the operator window and each output
 * window alike, so the previews and the projector change together. A push is always at
 * least as fresh as the in-flight fetch, so once one arrives the fetch's result is ignored
 * (the same rule as useMainState in useHelm.ts).
 *
 * A missing or failing bridge leaves Helm's own look up: the projector must never go
 * blank over a look it could not read.
 */
export function ScreenLookProvider({ children }: { children: ReactNode }): JSX.Element {
  const [look, setLook] = useState<ScreenLook>(DEFAULT_SCREEN_LOOK);
  useEffect(() => {
    const api = window.helm?.screenLook;
    if (!api) return;
    let gotPush = false;
    const off = api.onChange((v) => {
      gotPush = true;
      setLook(sanitizeScreenLook(v));
    });
    void api
      .get()
      .then((v) => {
        if (!gotPush) setLook(sanitizeScreenLook(v));
      })
      .catch(console.error);
    return () => {
      gotPush = true;
      off();
    };
  }, []);
  return <ScreenLookCtx.Provider value={look}>{children}</ScreenLookCtx.Provider>;
}
