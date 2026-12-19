// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import type { JSX } from 'react';
import { AppErrorBoundary } from './AppErrorBoundary';

function Boom(): JSX.Element { throw new Error('header broke'); }

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('AppErrorBoundary', () => {
  it('shows its children while nothing has failed', () => {
    render(<AppErrorBoundary><div>the app</div></AppErrorBoundary>);
    expect(screen.getByText('the app')).toBeTruthy();
  });

  it('a throw outside every page boundary leaves a way back, not a blank window', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<AppErrorBoundary><Boom /></AppErrorBoundary>);
    expect(screen.getByText(/The screens are still showing what they were/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload Helm' })).toBeTruthy();
  });
});
