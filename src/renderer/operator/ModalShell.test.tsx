// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ModalShell } from './ModalShell';
import { TourOpenCtx } from './tour/TourOpenCtx';

afterEach(cleanup);

const overlay = (): HTMLElement => screen.getByText('Inside').parentElement!.parentElement!;

describe('ModalShell while a walkthrough is up', () => {
  it('hides a dialog the operator had open, and keeps it mounted', () => {
    render(
      <TourOpenCtx.Provider value={true}>
        <ModalShell>
          <div>Inside</div>
        </ModalShell>
      </TourOpenCtx.Provider>
    );
    expect(overlay().style.visibility).toBe('hidden');
  });

  it('keeps Settings up, moved over to leave the card room', () => {
    render(
      <TourOpenCtx.Provider value={true}>
        <ModalShell inWalkthrough>
          <div>Inside</div>
        </ModalShell>
      </TourOpenCtx.Provider>
    );
    expect(overlay().style.visibility).toBe('');
    expect(overlay().style.paddingRight).toContain('380px');
  });

  it('is an ordinary dialog otherwise', () => {
    render(
      <ModalShell inWalkthrough>
        <div>Inside</div>
      </ModalShell>
    );
    expect(overlay().style.visibility).toBe('');
    expect(overlay().style.paddingRight).not.toContain('380px');
  });
});
