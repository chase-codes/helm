// Keeps every Helm window on its own page (production review item 2).
//
// Dropping a file anywhere outside the two drop zones makes Chromium navigate the window
// to that file, which would replace the operator screen (or an output) mid-service.
// No Helm window ever navigates on purpose, so any navigation away from the loaded page
// is refused. Links meant for the browser go through the window-open handler instead,
// and only web and mail links are handed to the OS.

import type { App, WebContents } from 'electron';

const EXTERNAL_SCHEMES = new Set(['https:', 'http:', 'mailto:']);

/** Whether a link may be opened in the user's browser or mail app. */
export function isExternalUrlAllowed(url: string): boolean {
  try {
    return EXTERNAL_SCHEMES.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

/** A navigation is allowed only when it stays on the page already loaded (a reload, or a
 *  fragment change); anything else, a dropped file included, is refused. */
export function shouldBlockNavigation(currentUrl: string, targetUrl: string): boolean {
  if (!currentUrl) return false; // the window's first load
  const strip = (u: string): string => u.split('#')[0];
  return strip(currentUrl) !== strip(targetUrl);
}

export function installWindowGuards(
  app: App,
  openExternal: (url: string) => void,
  log: (msg: string) => void = (m) => console.warn(m),
): void {
  app.on('web-contents-created', (_e, contents: WebContents) => {
    contents.on('will-navigate', (event, url) => {
      if (!shouldBlockNavigation(contents.getURL(), url)) return;
      event.preventDefault();
      log(`[guard] blocked navigation to ${url.slice(0, 200)}`);
    });
    contents.setWindowOpenHandler(({ url }) => {
      if (isExternalUrlAllowed(url)) openExternal(url);
      else log(`[guard] refused to open ${url.slice(0, 200)}`);
      return { action: 'deny' };
    });
  });
}
