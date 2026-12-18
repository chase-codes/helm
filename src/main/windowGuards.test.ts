import { describe, it, expect } from 'vitest';
import { isExternalUrlAllowed, shouldBlockNavigation } from './windowGuards';

describe('isExternalUrlAllowed', () => {
  it('allows web and mail links', () => {
    expect(isExternalUrlAllowed('https://github.com/chase-codes/helm/issues/1')).toBe(true);
    expect(isExternalUrlAllowed('http://example.com')).toBe(true);
    expect(isExternalUrlAllowed('mailto:someone@example.com')).toBe(true);
  });

  it('refuses files, scripts and anything unparseable', () => {
    expect(isExternalUrlAllowed('file:///C:/Windows/System32/calc.exe')).toBe(false);
    expect(isExternalUrlAllowed('javascript:alert(1)')).toBe(false);
    expect(isExternalUrlAllowed('smb://server/share')).toBe(false);
    expect(isExternalUrlAllowed('not a url')).toBe(false);
  });
});

describe('shouldBlockNavigation', () => {
  const page = 'file:///app/out/renderer/operator/index.html';

  it('blocks a dropped file replacing the page', () => {
    expect(shouldBlockNavigation(page, 'file:///Users/me/Desktop/slides.pdf')).toBe(true);
  });

  it('blocks navigating to a website', () => {
    expect(shouldBlockNavigation(page, 'https://example.com/')).toBe(true);
  });

  it('allows a reload of the same page and fragment changes', () => {
    expect(shouldBlockNavigation(page, page)).toBe(false);
    expect(shouldBlockNavigation(page, `${page}#songs`)).toBe(false);
  });

  it('allows the first load of a window', () => {
    expect(shouldBlockNavigation('', page)).toBe(false);
  });
});
