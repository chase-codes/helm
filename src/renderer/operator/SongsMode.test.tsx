// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, act, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_SECTION_TIP, LAST_SECTION_TIP, NOW_SINGING, SongsMode } from './SongsMode';
import { LIBRARY_DELETE, LIBRARY_DELETE_ARMED } from './useLibraryDelete';
import { ThemeCtx } from './ThemeCtx';
import { themeFor } from '../../shared/theme';
import { dispatchModeKey } from './keyDispatch';
import { settleAndClear } from '../../test/mocks';
import type { ModeKeyHandlerRef } from './App';
import type {
  ImportReviewRow,
  PresentationState,
  Song,
  SongImportResult,
  SongImportScanResult,
  SongSearchResult
} from '../../shared/types';

// This project's vitest config does not set `globals: true`, so
// @testing-library/react's auto afterEach(cleanup) never registers; without
// this, DOM from one test leaks into the next.
afterEach(cleanup);

const NOTHING_LIVE: PresentationState = { output: 'black', liveKey: null, liveSnap: null, cuedKey: null, cuedSnap: null };

const SONGS: Song[] = [
  {
    id: 's1',
    title: 'Amazing Grace',
    author: 'John Newton',
    sections: [{ label: 'Verse 1', lines: ['Amazing grace'] }],
    source: 'manual',
    createdAt: 0
  }
];

function installHelmStub(
  searchImpl?: (q: string, field: string) => Promise<SongSearchResult[]>,
  songs: Song[] = SONGS
): {
  scan: ReturnType<typeof vi.fn>;
  commit: ReturnType<typeof vi.fn>;
  search: ReturnType<typeof vi.fn>;
  list: ReturnType<typeof vi.fn>;
} {
  const search = vi.fn(searchImpl ?? (() => Promise.resolve([])));
  const scan = vi.fn();
  const commit = vi.fn();
  const list = vi.fn(() => Promise.resolve(songs));
  (window as unknown as { helm: unknown }).helm = {
    songs: {
      list,
      search,
      update: vi.fn(),
      remove: vi.fn(() => Promise.resolve([]))
    },
    presentation: {
      get: () => Promise.resolve(NOTHING_LIVE),
      onState: () => () => {},
      cue: vi.fn(),
      goLive: vi.fn(),
      take: vi.fn(),
      setOutput: vi.fn()
    },
    songImport: {
      sources: () => Promise.resolve([{ id: 'easyworship', label: 'EasyWorship' }]),
      scan,
      commit,
      onProgress: () => () => {}
    }
  };
  return { scan, commit, search, list };
}

const renderMode = (keyHandlerRef: ModeKeyHandlerRef, libraryRevision?: number): ReturnType<typeof render> =>
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <SongsMode keyHandlerRef={keyHandlerRef} active libraryRevision={libraryRevision} />
    </ThemeCtx.Provider>
  );

/** The hero's label line: the cued section's name, led by `NOW SINGING` only while live. */
const heroLabel = (): HTMLElement => document.querySelector('[data-hero-label]') as HTMLElement;
/** Wait until the hero shows this section, live or not: the mount and navigation marker.
 * Tests about the `NOW SINGING` words themselves read `heroLabel().textContent` instead. */
const heroShows = (section: string): Promise<void> =>
  waitFor(() => expect(heroLabel()?.textContent?.replace(`${NOW_SINGING} · `, '')).toBe(section));

const CHORUS_SONG: Song = {
  id: 's2',
  title: 'With Chorus',
  author: 'A',
  sections: [
    { label: 'Verse 1', lines: ['v1'] },
    { label: 'Chorus', lines: ['c1'] },
    { label: 'Verse 2', lines: ['v2'] },
    { label: 'Chorus 2', lines: ['c2'] }
  ],
  source: 'manual',
  createdAt: 0
};

// Like installHelmStub but with configurable songs + live state, spies on every
// presentation call, and a pushState seam to drive onState mid-test.
function installHelmStubWith(
  songs: Song[],
  state: PresentationState
): {
  goLive: ReturnType<typeof vi.fn>;
  cue: ReturnType<typeof vi.fn>;
  take: ReturnType<typeof vi.fn>;
  setOutput: ReturnType<typeof vi.fn>;
  add: ReturnType<typeof vi.fn>;
  search: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  pushState: (s: PresentationState) => void;
} {
  const goLive = vi.fn();
  const cue = vi.fn();
  const take = vi.fn();
  const setOutput = vi.fn();
  const add = vi.fn();
  const search = vi.fn(() => Promise.resolve([]));
  const update = vi.fn((id: string, input: { title: string; sections: { label: string; lines: string[] }[] }) =>
    Promise.resolve({ ...songs.find((s) => s.id === id)!, title: input.title, sections: input.sections })
  );
  const remove = vi.fn((id: string) => Promise.resolve(songs.filter((s) => s.id !== id)));
  let stateCb: (s: PresentationState) => void = () => {};
  (window as unknown as { helm: unknown }).helm = {
    songs: { list: () => Promise.resolve(songs), search, add, update, remove },
    presentation: {
      get: () => Promise.resolve(state),
      onState: (cb: (s: PresentationState) => void) => {
        stateCb = cb;
        return () => {};
      },
      cue,
      goLive,
      take,
      setOutput
    },
    songImport: {
      sources: () => Promise.resolve([]),
      scan: vi.fn(),
      commit: vi.fn(),
      onProgress: () => () => {}
    }
  };
  return { goLive, cue, take, setOutput, add, search, update, remove, pushState: (s) => stateCb(s) };
}

describe('SongsMode', () => {
  // CRITICAL: the import wizard (Task 7) must be wired into the same isModalOpen/onEscape
  // contract as QuickAdd. Without it, keyDispatch's typing guard never trips inside the
  // wizard (it has no <input>/<textarea>) so a focused button's Enter falls through
  // to onGoLive instead of being suppressed, and Escape does nothing.
  // The page's own wizard opens only from the empty library's invitation (#5); with songs in
  // the library, import lives in Settings → Songs (SettingsModal.test.tsx).
  it('reports isModalOpen true while the import wizard is open, and Escape closes it', async () => {
    installHelmStub(undefined, []);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);

    await screen.findByText(/No songs yet/);
    expect(keyHandlerRef.current?.isModalOpen()).toBe(false);

    fireEvent.click(screen.getByText('+ Import a song library'));
    expect(await screen.findByText('Import songs')).toBeTruthy();

    expect(keyHandlerRef.current?.isModalOpen()).toBe(true);

    let handled: boolean | undefined;
    act(() => {
      handled = keyHandlerRef.current?.onEscape();
    });
    expect(handled).toBe(true);
    expect(screen.queryByText('Import songs')).toBeNull();
    expect(keyHandlerRef.current?.isModalOpen()).toBe(false);
  });

  it('does not report a modal open, and onEscape is a no-op, when neither modal is up', async () => {
    installHelmStub();
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);

    await screen.findByText(/John Newton ·/);
    expect(keyHandlerRef.current?.isModalOpen()).toBe(false);
    expect(keyHandlerRef.current?.onEscape()).toBe(false);
  });

  const NEW_ROW: ImportReviewRow = { title: 'New Song', author: '', stanzas: 1, status: 'new' };
  const SCAN_ONE_NEW: SongImportScanResult = { token: 'tok', rows: [NEW_ROW] };

  // The commit keeps running in main and still writes every song even if the wizard is
  // dismissed, so losing the screen mid-import loses the operator's only view of the
  // done-step summary and the list naming which songs could not be read.
  it('does not close the import wizard on Escape while a commit is in flight', async () => {
    const helm = installHelmStub(undefined, []);
    helm.scan.mockResolvedValue(SCAN_ONE_NEW);
    let resolveCommit: (r: SongImportResult) => void = () => {};
    helm.commit.mockImplementation(
      () =>
        new Promise<SongImportResult>((resolve) => {
          resolveCommit = resolve;
        })
    );
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await screen.findByText(/No songs yet/);

    fireEvent.click(screen.getByText('+ Import a song library'));
    fireEvent.click(await screen.findByText('EasyWorship'));
    fireEvent.click(await screen.findByText(/Import 1 song/));
    await screen.findByText(/Importing…/);

    let handled: boolean | undefined;
    act(() => {
      handled = keyHandlerRef.current?.onEscape();
    });
    // Handled (so it doesn't fall through to some other key action), but the wizard stays up.
    expect(handled).toBe(true);
    expect(screen.queryByText('Import songs')).toBeTruthy();
    expect(screen.getByText(/Importing…/)).toBeTruthy();

    await act(async () => {
      resolveCommit({ imported: 1, skipped: 0, unreadable: [] });
      // Reaching the done step and SongsMode noticing (onImportingChange -> setImportInFlight)
      // are two separate, cross-component render passes; give the second one a tick to land
      // before asserting on it, same as a real Escape press well after the promise settles.
      await new Promise((r) => setTimeout(r, 0));
    });
    await screen.findByText(/Imported 1 song/);

    act(() => {
      handled = keyHandlerRef.current?.onEscape();
    });
    expect(handled).toBe(true);
    expect(screen.queryByText('Import songs')).toBeNull();
  });

  it('fills an empty library once the invitation\'s import completes', async () => {
    const helm = installHelmStub(undefined, []);
    helm.list.mockResolvedValueOnce([]).mockResolvedValue(SONGS); // mount, then after the import
    helm.scan.mockResolvedValue(SCAN_ONE_NEW);
    helm.commit.mockResolvedValue({ imported: 1, skipped: 0, unreadable: [] });
    renderMode({ current: null });
    await screen.findByText(/No songs yet/);

    fireEvent.click(screen.getByText('+ Import a song library'));
    fireEvent.click(await screen.findByText('EasyWorship'));
    fireEvent.click(await screen.findByText(/Import 1 song/));
    await screen.findByText(/Imported 1 song/);
    fireEvent.click(screen.getByText('Done'));

    await screen.findByText(/John Newton ·/);
    expect(screen.queryByText(/No songs yet/)).toBeNull();
    expect(screen.queryByText(/Import a song library/)).toBeNull();
  });

  // An import run from Settings → Songs reaches this page as a `libraryRevision` bump (App
  // owns the counter). It must refresh exactly like the page's own import did: the library,
  // AND the active search — displayedRows reads `results` whenever a query is typed, so a
  // library refresh alone would leave the just-imported songs unfindable until the next
  // keystroke.
  it('re-runs the active search, not just the library refresh, when songs are imported from Settings', async () => {
    const NEW_RESULT: SongSearchResult = {
      song: { ...SONGS[0], id: 's2', title: 'Newly Imported Song' },
      score: 1,
      snippet: ''
    };
    const search = vi
      .fn<(q: string, field: string) => Promise<SongSearchResult[]>>()
      .mockResolvedValueOnce([]) // the keystroke search, before the import
      .mockResolvedValueOnce([NEW_RESULT]); // the re-run search, after the import completes
    const helm = installHelmStub(search);

    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const { rerender } = renderMode(keyHandlerRef, 0);
    await screen.findByText(/John Newton ·/);
    await settleAndClear(helm.list);

    const input = screen.getByPlaceholderText(/Title or a lyric line/);
    fireEvent.change(input, { target: { value: 'amazing' } });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));

    rerender(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <SongsMode keyHandlerRef={keyHandlerRef} active libraryRevision={1} />
      </ThemeCtx.Provider>
    );

    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    expect(search).toHaveBeenNthCalledWith(2, 'amazing', 'all');
    expect(helm.list).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByText('Newly Imported Song')).toBeTruthy());
  });

  it('does not refresh the library on mount from a non-zero revision, or on a keystroke', async () => {
    const helm = installHelmStub();
    renderMode({ current: null }, 3);
    await screen.findByText(/John Newton ·/);
    await settleAndClear(helm.list);

    fireEvent.change(screen.getByPlaceholderText(/Title or a lyric line/), { target: { value: 'grace' } });
    await waitFor(() => expect(helm.search).toHaveBeenCalled());
    await act(async () => {});
    expect(helm.list).not.toHaveBeenCalled();
  });

  it('rapid keystrokes coalesce into a single search for the final query', async () => {
    const { search } = installHelmStub();
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await screen.findByText(/John Newton ·/);
    const input = screen.getByPlaceholderText('Title or a lyric line…');
    // synchronous burst — no timer can fire between these, so a trailing debounce
    // must collapse them into exactly one IPC call for the final value
    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.change(input, { target: { value: 'am' } });
    fireEvent.change(input, { target: { value: 'ama' } });
    await waitFor(() => expect(search).toHaveBeenCalledWith('ama', 'all'));
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('switching the search field re-searches immediately, not behind the keystroke debounce (#15)', async () => {
    const { search } = installHelmStub();
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await screen.findByText(/John Newton ·/);
    fireEvent.change(screen.getByPlaceholderText('Title or a lyric line…'), { target: { value: 'ama' } });
    await waitFor(() => expect(search).toHaveBeenCalledWith('ama', 'all'));
    // A field switch is a click, not a keystroke burst: the re-search fires in the same
    // commit, with no timer in between.
    fireEvent.click(screen.getByText('Title'));
    expect(search).toHaveBeenCalledWith('ama', 'title');
  });

  it('title mode skips the lyric-hint search when title results are not thin', async () => {
    const rows: SongSearchResult[] = ['t1', 't2', 't3'].map((id, i) => ({
      song: { ...SONGS[0], id, title: `Grace ${i}` }, score: 1000, snippet: ''
    }));
    const { search } = installHelmStub((_q, field) => Promise.resolve(field === 'lyric' ? [] : rows));
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await screen.findByText(/John Newton ·/);
    fireEvent.click(screen.getByText('Title'));
    const input = screen.getByPlaceholderText('Search titles…');
    fireEvent.change(input, { target: { value: 'grace' } });
    await waitFor(() => expect(screen.getByText('Grace 0')).toBeTruthy());
    expect(search.mock.calls.filter((c) => c[1] === 'lyric')).toHaveLength(0);
  });

  it('title mode still fetches the lyric hint when title results are thin', async () => {
    const HINT: SongSearchResult = { song: { ...SONGS[0], id: 'h1', title: 'Hidden Gem' }, score: 400, snippet: 'a lyric line' };
    installHelmStub((_q, field) => Promise.resolve(field === 'lyric' ? [HINT] : []));
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await screen.findByText(/John Newton ·/);
    fireEvent.click(screen.getByText('Title'));
    fireEvent.change(screen.getByPlaceholderText('Search titles…'), { target: { value: 'gem' } });
    await waitFor(() => expect(screen.getByText('Hidden Gem')).toBeTruthy());
  });
});

describe('SongsMode hotkey jumps', () => {
  it('chorus jump moves the selection without going live when output is not live', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    act(() => keyHandlerRef.current?.onAction?.({ id: 'song.chorus' }));
    await heroShows('Chorus');
  });

  it('chorus jump goes live in the same press when this song is already live', async () => {
    const live: PresentationState = { output: 'live', liveKey: 'song:s2:0', liveSnap: null, cuedKey: null, cuedSnap: null };
    const { goLive } = installHelmStubWith([CHORUS_SONG], live);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    // Wait on rendered proof that the library AND presentation state have both loaded —
    // onAction is registered (truthy) on the very first render, before either promise
    // resolves, so waiting on it alone races the closure below against stale pre-load state
    // (no active song / output still 'black'), and the live-follow branch never fires.
    await heroShows('Verse 1');
    act(() => keyHandlerRef.current?.onAction?.({ id: 'song.chorus' }));
    await waitFor(() => expect(goLive).toHaveBeenCalledWith('song:s2:1', expect.objectContaining({ label: 'With Chorus · Chorus' })));
  });

  it('chorus jump onto the already-live section does not fire a same-key take-down', async () => {
    // liveKey sits on the Chorus (index 1) up front; selection starts at Verse 1 (index 0)
    // as usual. The chorus jump below lands exactly on that already-live section — a no-op
    // jump. Regression check for the guard's `liveKey !== key` clause: without it, this would
    // call goLive on the key that's already live, which main reads as "take down" and would
    // black the screen out from under the operator instead of leaving it alone.
    const live: PresentationState = { output: 'live', liveKey: 'song:s2:1', liveSnap: null, cuedKey: null, cuedSnap: null };
    const { goLive } = installHelmStubWith([CHORUS_SONG], live);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    act(() => keyHandlerRef.current?.onAction?.({ id: 'song.chorus' }));
    await heroShows('Chorus');
    expect(goLive).not.toHaveBeenCalled();
  });

  it('stepping sections while this song is live keeps Go live ghosted during the broadcast gap', async () => {
    // The projector follows the cue within the live song (main's applyCue / sameFlow), so
    // a section change while live leaves the button with nothing to do. Between our cue
    // send and the state broadcast returning, liveKey still names the OLD section — the
    // verb must not light green for that round trip and then blank again (the flash).
    const live: PresentationState = { output: 'live', liveKey: 'song:s2:0', liveSnap: null, cuedKey: null, cuedSnap: null };
    installHelmStubWith([CHORUS_SONG], live);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByTitle('Next section'));
    await heroShows('Chorus');
    // No pushState: the broadcast is still in flight.
    const btn = screen.getByText('Go live').closest('button') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it('repeat chorus press cycles to Chorus 2; verse digit matches label', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    // Same load-timing wait as above — let the library land (and render) before firing.
    await heroShows('Verse 1');
    act(() => keyHandlerRef.current?.onAction?.({ id: 'song.chorus' }));
    act(() => keyHandlerRef.current?.onAction?.({ id: 'song.chorus' }));
    await heroShows('Chorus 2');
    act(() => keyHandlerRef.current?.onAction?.({ id: 'song.verse', digit: 2 }));
    await heroShows('Verse 2');
  });

  it('opens QuickAdd with the search query prefilled as the title', async () => {
    installHelmStub();
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await screen.findByText(/John Newton ·/);

    fireEvent.change(screen.getByPlaceholderText('Title or a lyric line…'), {
      target: { value: 'Way Maker' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Add.*Way Maker.*new song/ }));

    const title = (await screen.findByPlaceholderText('Song title')) as HTMLInputElement;
    expect(title.value).toBe('Way Maker');
  });

  it('field.clear empties the search query', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await waitFor(() => expect(keyHandlerRef.current?.onAction).toBeTruthy());
    const input = screen.getByPlaceholderText(/Title or a lyric line/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'grace' } });
    act(() => keyHandlerRef.current?.onAction?.({ id: 'field.clear' }));
    await waitFor(() => expect(input.value).toBe(''));
  });

  it('focus.search and field.clear still work before any song has loaded', async () => {
    installHelmStubWith([], NOTHING_LIVE);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await waitFor(() => expect(keyHandlerRef.current?.onAction).toBeTruthy());
    const input = screen.getByPlaceholderText(/Title or a lyric line/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'grace' } });
    act(() => keyHandlerRef.current?.onAction?.({ id: 'field.clear' }));
    expect(input.value).toBe('');
    act(() => keyHandlerRef.current?.onAction?.({ id: 'focus.search' }));
    expect(document.activeElement).toBe(input);
  });
});

describe('SongsMode — the song-search hotkey (App bumps searchNonce, #52)', () => {
  // App wires Mod+L to setMode('songs') + a searchNonce bump in one batch, so by the time
  // the effect runs the page is on screen; a bump focuses the search box once per press.
  const renderWith = (searchNonce: number, keyHandlerRef: ModeKeyHandlerRef): ReturnType<typeof render> =>
    render(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <SongsMode keyHandlerRef={keyHandlerRef} active searchNonce={searchNonce} />
      </ThemeCtx.Provider>
    );

  it('focuses the search input when searchNonce bumps, and not on a rerender with the same nonce', async () => {
    installHelmStubWith([], NOTHING_LIVE);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const { rerender } = renderWith(0, keyHandlerRef);
    await waitFor(() => expect(keyHandlerRef.current?.onAction).toBeTruthy());
    const input = screen.getByPlaceholderText(/Title or a lyric line/) as HTMLInputElement;
    expect(document.activeElement).not.toBe(input);

    rerender(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <SongsMode keyHandlerRef={keyHandlerRef} active searchNonce={1} />
      </ThemeCtx.Provider>
    );
    expect(document.activeElement).toBe(input);

    input.blur();
    expect(document.activeElement).not.toBe(input);
    rerender(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <SongsMode keyHandlerRef={keyHandlerRef} active searchNonce={1} />
      </ThemeCtx.Provider>
    );
    expect(document.activeElement).not.toBe(input);
  });
});

const NEXT_SONG: Song = {
  id: 's3',
  title: 'Blessed Assurance',
  author: 'Fanny Crosby',
  sections: [{ label: 'Verse 1', lines: ['Blessed assurance'] }],
  source: 'manual',
  createdAt: 1
};
const LIVE_ON_S2: PresentationState = {
  output: 'live', liveKey: 'song:s2:0',
  liveSnap: { kind: 'lyrics', label: 'With Chorus · Verse 1', lines: ['v1'] },
  cuedKey: 'song:s2:0', cuedSnap: null
};

describe('SongsMode search from the keyboard', () => {
  const hit = (song: Song): SongSearchResult => ({ song, score: 400, snippet: '' });
  const highlighted = (): HTMLElement | null => document.querySelector('[data-song-result][data-highlighted]');

  it('arrows move without cueing, Enter cues and Shift+Enter takes the highlighted song', async () => {
    const { cue, take, goLive, search } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], NOTHING_LIVE);
    search.mockResolvedValue([hit(CHORUS_SONG), hit(NEXT_SONG)]);
    renderMode({ current: null });
    await settleAndClear(cue, 'song:s2:0', expect.anything());
    const input = screen.getByPlaceholderText(/Title or a lyric line/);
    fireEvent.change(input, { target: { value: 'song' } });
    await waitFor(() => expect(highlighted()?.textContent).toContain('With Chorus'));
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(highlighted()?.textContent).toContain('Blessed Assurance');
    expect(cue).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(cue).toHaveBeenCalledWith('song:s3:0', expect.anything());
    expect(take).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(take).toHaveBeenCalledWith('song:s3:0', expect.anything());
    expect(goLive).not.toHaveBeenCalled();
  });

  it('Enter queues a lyric suggestion behind a live song and shows QUEUED there', async () => {
    const { cue, take, goLive, search } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    search.mockResolvedValueOnce([hit(CHORUS_SONG)]).mockResolvedValueOnce([hit(NEXT_SONG)]);
    renderMode({ current: null });
    await settleAndClear(cue, 'song:s2:0', expect.anything());
    fireEvent.click(screen.getByText('Title'));
    const input = screen.getByPlaceholderText('Search titles…');
    fireEvent.change(input, { target: { value: 'chorus' } });
    await screen.findByText('ALSO IN LYRICS');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(highlighted()?.textContent).toContain('QUEUED');
    expect(screen.getByTitle('Go live with Blessed Assurance')).toBeTruthy();
    expect(cue).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    expect(goLive).not.toHaveBeenCalled();
  });

  it('keeps the rail inert and ignores search shortcuts while Quick Add owns the keyboard', async () => {
    const { cue, take, search } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], NOTHING_LIVE);
    search.mockResolvedValue([hit(NEXT_SONG)]);
    const ref: ModeKeyHandlerRef = { current: null };
    renderMode(ref);
    await settleAndClear(cue, 'song:s2:0', expect.anything());
    const input = screen.getByPlaceholderText(/Title or a lyric line/);
    fireEvent.change(input, { target: { value: 'bless' } });
    await waitFor(() => expect(highlighted()?.textContent).toContain('Blessed Assurance'));
    fireEvent.click(screen.getByText(/Add “bless” as a new song/));
    expect(ref.current!.isModalOpen()).toBe(true);
    expect(input.closest('[inert]')).toBeTruthy();
    // Also guard events already targeted at the input when the dialog opens.
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(cue).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    act(() => { ref.current!.onEscape(); });
    expect(input.closest('[inert]')).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(take).toHaveBeenCalledWith('song:s3:0', expect.anything());
  });

  it('blocks an existing highlight when an app dialog opens', async () => {
    const { search, take } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], NOTHING_LIVE);
    search.mockResolvedValue([hit(NEXT_SONG)]);
    const ref: ModeKeyHandlerRef = { current: null };
    const { rerender } = renderMode(ref);
    const input = screen.getByPlaceholderText(/Title or a lyric line/);
    fireEvent.change(input, { target: { value: 'bless' } });
    await waitFor(() => expect(highlighted()?.textContent).toContain('Blessed Assurance'));
    rerender(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <SongsMode keyHandlerRef={ref} active appModalOpen />
      </ThemeCtx.Provider>
    );
    expect(input.closest('[inert]')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(take).not.toHaveBeenCalled();
  });

  it('neither a fast Enter nor a double click can act on the last query while a new one is pending', async () => {
    const { cue, take, search } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], NOTHING_LIVE);
    let finish!: (r: SongSearchResult[]) => void;
    search.mockResolvedValueOnce([hit(NEXT_SONG)]).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    renderMode({ current: null });
    await settleAndClear(cue, 'song:s2:0', expect.anything());
    const input = screen.getByPlaceholderText(/Title or a lyric line/);
    fireEvent.change(input, { target: { value: 'bless' } });
    await waitFor(() => expect(highlighted()?.textContent).toContain('Blessed Assurance'));
    fireEvent.change(input, { target: { value: 'missing' } });
    expect(highlighted()).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    fireEvent.doubleClick(screen.getByText('Blessed Assurance').closest('button')!);
    await waitFor(() => expect(search).toHaveBeenCalledWith('missing', 'all'));
    expect(cue).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    expect(screen.queryByText(/No match for/)).toBeNull();
    await act(async () => finish([]));
    expect(screen.getByText(/No match for “missing”/)).toBeTruthy();
  });

  it('drops the previous lyric hint and waits for the new hint before declaring a miss', async () => {
    let finish!: (r: SongSearchResult[]) => void;
    const pending = new Promise<SongSearchResult[]>((resolve) => { finish = resolve; });
    const { search } = installHelmStub((text, field) =>
      field === 'title' ? Promise.resolve([]) : text === 'one' ? Promise.resolve([hit(NEXT_SONG)]) : pending
    );
    renderMode({ current: null });
    fireEvent.click(screen.getByText('Title'));
    const input = screen.getByPlaceholderText('Search titles…');
    fireEvent.change(input, { target: { value: 'one' } });
    await screen.findByText('ALSO IN LYRICS');
    expect(screen.queryByText(/No match for/)).toBeNull();
    fireEvent.change(input, { target: { value: 'two' } });
    await waitFor(() => expect(search).toHaveBeenCalledWith('two', 'lyric'));
    expect(screen.queryByText('Blessed Assurance')).toBeNull();
    expect(screen.queryByText(/No match for/)).toBeNull();
    await act(async () => finish([hit(CHORUS_SONG)]));
    expect(highlighted()?.textContent).toContain('With Chorus');
    expect(screen.queryByText(/No match for/)).toBeNull();
  });
});

describe('SongsMode armed switching', () => {
  it('clicking another song while live queues it: center stays, no cue, Go live names it', async () => {
    const { cue, goLive } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    // The initial-selection cue of s2:0 is a passive effect of the same commit that renders
    // the hero, and waitFor's MutationObserver can resolve on the DOM before that effect
    // flushes (it did, on the loaded Windows release runner) — so wait for the cue itself
    // before dropping it, or the late cue lands after the clear and fails the no-cue assert.
    await waitFor(() => expect(cue).toHaveBeenCalledWith('song:s2:0', expect.anything()));
    cue.mockClear(); // drop the initial-selection cue of s2:0

    fireEvent.click(screen.getByText('Blessed Assurance'));
    // Center unchanged: hero still shows the live song (title appears twice — rail row + hero header).
    expect(screen.getAllByText('With Chorus').length).toBeGreaterThan(1);
    expect(screen.getByTitle('Go live with Blessed Assurance')).toBeTruthy();
    expect(screen.getByText('QUEUED')).toBeTruthy();
    // Arming is silent: no cue, no goLive.
    expect(cue).not.toHaveBeenCalled();
    expect(goLive).not.toHaveBeenCalled();
  });

  it('Go live commits the queued song: it goes live at section 0 and becomes the selection', async () => {
    const { goLive } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));
    fireEvent.click(screen.getByTitle('Go live with Blessed Assurance'));
    expect(goLive).toHaveBeenCalledWith('song:s3:0', expect.objectContaining({ label: 'Blessed Assurance · Verse 1' }));
    // Selection followed the commit; arm cleared.
    await waitFor(() => expect(screen.getAllByText('Blessed Assurance').length).toBeGreaterThan(1)); // rail row + hero header
    expect(screen.queryByTitle(/^Go live with /)).toBeNull();
  });

  it('re-arming the just-committed song before its broadcast lands, then switching, disarms without a second goLive', async () => {
    const { goLive, pushState } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');

    // Arm and commit: goLive fires, selection moves to s3, but the stub's live state
    // (liveKey) hasn't been pushed yet — the broadcast round-trip is still in flight.
    fireEvent.click(screen.getByText('Blessed Assurance'));
    fireEvent.click(screen.getByTitle('Go live with Blessed Assurance'));
    expect(goLive).toHaveBeenCalledTimes(1);

    // Click the same (now-selected) row again before the broadcast lands: still `locked`
    // on the OLD liveKey (song:s2:0), so this arms s3 rather than treating it as the live
    // row. "Blessed Assurance" now also appears in the (unclickable) hero header — target
    // the rail row specifically.
    const s3RowBtn = screen
      .getAllByText('Blessed Assurance')
      .map((el) => el.closest('button'))
      .find((b): b is HTMLButtonElement => !!b)!;
    fireEvent.click(s3RowBtn);
    expect(screen.getByTitle('Go live with Blessed Assurance')).toBeTruthy();

    // Now the broadcast lands: liveKey catches up to the song that was already re-armed.
    act(() => pushState({ ...LIVE_ON_S2, liveKey: 'song:s3:0', cuedKey: 'song:s3:0' }));
    await waitFor(() => expect(screen.getByTitle('Go live with Blessed Assurance')).toBeTruthy());

    // Pressing Go live now must NOT send a second goLive on the already-live key (main
    // reads a same-key goLive as take-down) — it just disarms.
    fireEvent.click(screen.getByTitle('Go live with Blessed Assurance'));
    expect(goLive).toHaveBeenCalledTimes(1);
    expect(screen.queryByTitle(/^Go live with /)).toBeNull();
    // Selection landed on (stayed on) the armed song — rail row + hero header.
    expect(screen.getAllByText('Blessed Assurance').length).toBeGreaterThan(1);
  });

  it('re-arming and re-committing the same song before its broadcast lands sends only one goLive', async () => {
    const { goLive } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');

    // Arm and commit: goLive fires once, pendingSwitchRef latches to s3. The stub's live
    // state is never pushed in this test, so liveParsed stays on the OLD key (song:s2:0)
    // throughout — this is the pre-broadcast window the pendingSwitchRef guard covers.
    fireEvent.click(screen.getByText('Blessed Assurance'));
    fireEvent.click(screen.getByTitle('Go live with Blessed Assurance'));
    expect(goLive).toHaveBeenCalledTimes(1);

    // Re-arm the same (now-selected) song and commit again, still before any broadcast.
    const s3RowBtn = screen
      .getAllByText('Blessed Assurance')
      .map((el) => el.closest('button'))
      .find((b): b is HTMLButtonElement => !!b)!;
    fireEvent.click(s3RowBtn);
    expect(screen.getByTitle('Go live with Blessed Assurance')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Go live with Blessed Assurance'));

    // Guarded by pendingSwitchRef (liveParsed is still stale): no second goLive.
    expect(goLive).toHaveBeenCalledTimes(1);
    expect(screen.queryByTitle(/^Go live with /)).toBeNull();
  });

  it('Enter (onGoLive) commits the switch while armed', async () => {
    const { goLive } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));
    act(() => keyHandlerRef.current?.onGoLive());
    expect(goLive).toHaveBeenCalledWith('song:s3:0', expect.anything());
  });

  it('clicking the armed row again, or the live row, disarms', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));
    expect(screen.getByText('QUEUED')).toBeTruthy();
    fireEvent.click(screen.getByText('Blessed Assurance')); // armed row toggles off
    expect(screen.queryByText('QUEUED')).toBeNull();
    fireEvent.click(screen.getByText('Blessed Assurance')); // re-arm
    // "With Chorus" also appears in the (unclickable) hero header — target the rail row specifically.
    const liveRowBtn = screen
      .getAllByText('With Chorus')
      .map((el) => el.closest('button'))
      .find((b): b is HTMLButtonElement => !!b)!;
    fireEvent.click(liveRowBtn); // live row disarms
    expect(screen.queryByText('QUEUED')).toBeNull();
  });

  it('both Take down and Go live render while a song is queued; Take down sends output black', async () => {
    const { setOutput } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));
    expect(screen.getByText('Take down')).toBeTruthy();
    expect(screen.getByTitle('Go live with Blessed Assurance')).toBeTruthy();
    fireEvent.click(screen.getByText('Take down'));
    expect(setOutput).toHaveBeenCalledWith('black');
  });

  it('take-down while armed converts the arm to the selection', async () => {
    const { pushState, cue } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));
    cue.mockClear();
    act(() => pushState({ ...LIVE_ON_S2, output: 'black' }));
    // Hero transitions to the armed song, the arm clears, and the cue effect stages it.
    await waitFor(() => expect(screen.getByText('Fanny Crosby')).toBeTruthy());
    expect(screen.queryByTitle(/^Go live with /)).toBeNull();
    await waitFor(() => expect(cue).toHaveBeenCalledWith('song:s3:0', expect.anything()));
  });

  it('a cross-kind takeover (scripture live) plain-disarms without moving the selection', async () => {
    const { pushState } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));
    act(() => pushState({ ...LIVE_ON_S2, liveKey: 'scr:kjv:John:3', liveSnap: { kind: 'scripture' } }));
    await waitFor(() => expect(screen.queryByTitle(/^Go live with /)).toBeNull());
    expect(screen.getAllByText('With Chorus').length).toBeGreaterThan(1); // rail row + hero header — selection untouched
  });

  it('an external live-song change (nothing armed) snaps the center to the new live song', async () => {
    const { pushState } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    // Someone else (or another view) puts a different song live — nothing was armed here.
    act(() => pushState({ ...LIVE_ON_S2, liveKey: 'song:s3:0', cuedKey: 'song:s3:0' }));
    // The reconciler follows: the center snaps to the new live song without any click here.
    await waitFor(() => expect(screen.getByText('Fanny Crosby')).toBeTruthy());
  });

  it('clicks while output is down select exactly as before (no arming)', async () => {
    const { cue } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], NOTHING_LIVE);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));
    await waitFor(() => expect(screen.getByText('Fanny Crosby')).toBeTruthy());
    expect(screen.queryByTitle(/^Go live with /)).toBeNull();
    await waitFor(() => expect(cue).toHaveBeenCalledWith('song:s3:0', expect.anything()));
  });

  it('the primary keeps its Go live label while a song is queued (rule 2)', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));
    const primary = screen.getByTitle('Go live with Blessed Assurance') as HTMLButtonElement;
    expect(primary.textContent).toContain('Go live');
    expect(primary.disabled).toBe(false);
    expect(screen.queryByText(/Switch/)).toBeNull();
  });

  it('QuickAdd save while live arms the new song instead of selecting it', async () => {
    const { add } = installHelmStubWith([CHORUS_SONG], LIVE_ON_S2);
    add.mockResolvedValue(NEXT_SONG);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('+ Add a song'));
    fireEvent.change(await screen.findByPlaceholderText(/Paste lyrics here/), { target: { value: 'Blessed assurance' } });
    fireEvent.click(screen.getByText('Add to library'));
    // The new song lands armed; the center never left the live song.
    await waitFor(() => expect(screen.getByTitle('Go live with Blessed Assurance')).toBeTruthy());
    expect(screen.getAllByText('With Chorus').length).toBeGreaterThan(1); // rail row + hero header
  });
});

describe('SongsMode escape chain', () => {
  it('Escape disarms first, then takes the screen down on a second press', async () => {
    const { setOutput } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));

    let handled: boolean | undefined;
    act(() => { handled = keyHandlerRef.current?.onEscape(); });
    expect(handled).toBe(true);
    expect(screen.queryByTitle(/^Go live with /)).toBeNull();
    expect(setOutput).not.toHaveBeenCalled();

    act(() => { handled = keyHandlerRef.current?.onEscape(); });
    expect(handled).toBe(true);
    expect(setOutput).toHaveBeenCalledWith('black');
  });

  it('Escape in the search field is one key, one action: clears the query without also disarming', async () => {
    const { setOutput } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));
    expect(screen.getByTitle('Go live with Blessed Assurance')).toBeTruthy();

    // Wire a REAL document-level keydown listener via dispatchModeKey, mirroring App.tsx's
    // own wiring exactly. This is the only way to actually prove e.stopPropagation() in the
    // input's React handler stops the native bubble from reaching the document dispatcher
    // (React 19 delegates its synthetic events at the root container — a DOM descendant of
    // document — so a stopPropagation() there does stop the native bubble past it) rather
    // than just assuming it based on the render tree.
    const onKeyDown = (e: KeyboardEvent): void =>
      dispatchModeKey(e, {
        settingsOpen: false,
        closeSettings: () => {},
        handler: keyHandlerRef.current,
        scope: 'songs',
        overrides: {},
        onAppAction: () => {}
      });
    document.addEventListener('keydown', onKeyDown);
    try {
      const input = screen.getByPlaceholderText(/Title or a lyric line/) as HTMLInputElement;
      input.focus();
      fireEvent.change(input, { target: { value: 'abc' } });

      // First Escape: query non-empty, so the field consumes it (clears only) and stops
      // propagation — the document dispatcher's onEscape must never run, so the arm survives.
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(input.value).toBe('');
      expect(screen.getByTitle('Go live with Blessed Assurance')).toBeTruthy();
      expect(setOutput).not.toHaveBeenCalled();

      // Second Escape: query already empty, so the field is a no-op and the press reaches
      // the global chain, which disarms (progressive back-out, next step).
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(screen.queryByTitle(/^Go live with /)).toBeNull();
      expect(setOutput).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', onKeyDown);
    }
  });

  it('Escape while typing blurs the field and never takes the screen down', async () => {
    const { setOutput } = installHelmStubWith([CHORUS_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    const input = screen.getByPlaceholderText(/Title or a lyric line/) as HTMLInputElement;
    input.focus();
    let handled: boolean | undefined;
    act(() => { handled = keyHandlerRef.current?.onEscape(); });
    expect(handled).toBe(true);
    expect(document.activeElement).not.toBe(input);
    expect(setOutput).not.toHaveBeenCalled();
  });

  it('Escape with output down and nothing armed stays unhandled (App fallthrough)', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    expect(keyHandlerRef.current?.onEscape()).toBe(false);
  });
});

describe('section quick-edit', () => {
  const openSectionEditor = async (): Promise<HTMLTextAreaElement> => {
    // SONGS has one section, 'Verse 1' / ['Amazing grace']. The line renders twice at
    // once (the hero panel + the SectionRail row) — findAllByText, not
    // findByText, since a singular query throws on that pre-existing duplicate.
    await screen.findAllByText('Amazing grace');
    fireEvent.contextMenu(screen.getAllByText('Amazing grace').at(-1)!);
    fireEvent.click(screen.getByText('Edit'));
    return (await screen.findByDisplayValue('Amazing grace')) as HTMLTextAreaElement;
  };

  it('right-click → Edit swaps the card lines for a textarea, without cueing elsewhere', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    const box = await openSectionEditor();
    expect(box.value).toBe('Amazing grace');
    expect(document.activeElement).toBe(box);
  });

  it('Enter saves: songs.update gets the patched section and the fresh slide is re-cued', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const h = installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    const box = await openSectionEditor();
    fireEvent.change(box, { target: { value: 'Amazing grace fixed\nsecond line' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() =>
      expect(h.update).toHaveBeenCalledWith('s1', {
        title: 'Amazing Grace',
        author: 'John Newton',
        sections: [{ label: 'Verse 1', lines: ['Amazing grace fixed', 'second line'] }]
      })
    );
    // re-cue carries the corrected lines; goLive is never used from a save path
    await waitFor(() =>
      expect(h.cue).toHaveBeenCalledWith(
        'song:s1:0',
        expect.objectContaining({ lines: ['Amazing grace fixed', 'second line'] })
      )
    );
    expect(h.goLive).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByDisplayValue(/fixed/)).toBeNull());
  });

  it('Shift+Enter does not save', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const h = installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    const box = await openSectionEditor();
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(h.update).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Amazing grace')).toBeTruthy();
  });

  it('Escape cancels the edit, keeps the old lines, and never blacks the screen', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const h = installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    const box = await openSectionEditor();
    fireEvent.change(box, { target: { value: 'half-typed junk' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByDisplayValue('half-typed junk')).toBeNull();
    expect(h.update).not.toHaveBeenCalled();
    expect(h.setOutput).not.toHaveBeenCalled();
    expect(screen.getAllByText('Amazing grace').length).toBeGreaterThan(0);
  });

  it('a blank-only draft cancels instead of saving', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const h = installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    const box = await openSectionEditor();
    fireEvent.change(box, { target: { value: '   \n  ' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(h.update).not.toHaveBeenCalled();
    // Not queryByRole('textbox') — the search <input> is a textbox too, so that query
    // never goes null; the section editor's <textarea> is what actually has to close.
    await waitFor(() => expect(document.querySelector('textarea')).toBeNull());
  });

  it('a failed save keeps the editor and the draft, and shows an error', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const h = installHelmStubWith(SONGS, NOTHING_LIVE);
    h.update.mockImplementation(() => Promise.reject(new Error('boom')));
    renderMode(keyHandlerRef);
    const box = await openSectionEditor();
    fireEvent.change(box, { target: { value: 'Amazing grace fixed' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await screen.findByText(/Couldn’t save/);
    expect(screen.getByDisplayValue('Amazing grace fixed')).toBeTruthy();
  });

  it('saving refreshes an active search so results reflect the edit', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const h = installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    fireEvent.change(await screen.findByPlaceholderText('Title or a lyric line…'), { target: { value: 'grace' } });
    await waitFor(() => expect(h.search).toHaveBeenCalledWith('grace', 'all'));
    h.search.mockClear();
    const box = await openSectionEditor();
    fireEvent.change(box, { target: { value: 'Amazing grace fixed' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(h.search).toHaveBeenCalledWith('grace', 'all'));
  });
});

describe('whole-song edit', () => {
  it('right-click a song row → Edit opens the edit modal prefilled, with no console stub', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    installHelmStubWith(SONGS, NOTHING_LIVE);
    const info = vi.spyOn(console, 'info');
    renderMode(keyHandlerRef);
    // 'Amazing Grace' renders in the rail row AND the center header; the rail comes
    // first in DOM order, so [0] is the row.
    fireEvent.contextMenu((await screen.findAllByText('Amazing Grace'))[0]);
    fireEvent.click(screen.getByText('Edit'));
    expect(await screen.findByText('Edit song')).toBeTruthy();
    expect((screen.getByPlaceholderText('Song title') as HTMLInputElement).value).toBe('Amazing Grace');
    expect(info).not.toHaveBeenCalled();
    info.mockRestore();
  });

  it('saving from the modal updates the library row in place', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    fireEvent.contextMenu((await screen.findAllByText('Amazing Grace'))[0]); // [0] = rail row (rail precedes the center header in DOM order)
    fireEvent.click(screen.getByText('Edit'));
    await screen.findByText('Edit song');
    fireEvent.change(screen.getByPlaceholderText('Song title'), { target: { value: 'Amazing Grace (2nd ed.)' } });
    fireEvent.click(screen.getByText('Save changes'));
    // modal closes and the retitled song is in the rail + header
    await waitFor(() => expect(screen.queryByText('Edit song')).toBeNull());
    expect((await screen.findAllByText('Amazing Grace (2nd ed.)')).length).toBeGreaterThan(0);
  });

  // Regression for a CI flake (SongsMode chorus-jump / edit-modal Escape, SermonMode
  // deck-fallback): the mode key handler is an imperative handle, so it has to be attached
  // with layout timing. Registered in a passive effect it runs one commit behind, and a
  // MutationObserver callback — the microtask right after a commit, exactly where RTL's
  // waitFor resolves and where a real keypress can land — still gets the previous render's
  // closure. That is App.tsx's stated contract ("always reflects current state") broken:
  // Escape would keep answering for a modal that is already off screen.
  it('answers isModalOpen for the commit on screen, not the previous one', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    fireEvent.contextMenu((await screen.findAllByText('Amazing Grace'))[0]);
    fireEvent.click(screen.getByText('Edit'));
    await screen.findByText('Edit song');

    const disagreements: string[] = [];
    const observer = new MutationObserver(() => {
      const onScreen = screen.queryByText('Edit song') !== null;
      const handlerSays = keyHandlerRef.current?.isModalOpen() ?? false;
      if (onScreen !== handlerSays) disagreements.push(`dom=${onScreen} handler=${handlerSays}`);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    // songs.update resolves outside act(), so the close commits with no surrounding act()
    // to force an effect flush — the same shape as the real IPC round-trip.
    fireEvent.click(screen.getByText('Save changes'));
    await waitFor(() => expect(screen.queryByText('Edit song')).toBeNull());
    observer.disconnect();
    expect(disagreements).toEqual([]);
  });

  it('Escape closes the edit modal before touching anything else', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const h = installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    fireEvent.contextMenu((await screen.findAllByText('Amazing Grace'))[0]); // [0] = rail row (rail precedes the center header in DOM order)
    fireEvent.click(screen.getByText('Edit'));
    await screen.findByText('Edit song');
    expect(keyHandlerRef.current?.onEscape()).toBe(true);
    await waitFor(() => expect(screen.queryByText('Edit song')).toBeNull());
    expect(h.setOutput).not.toHaveBeenCalled();
    expect(keyHandlerRef.current?.isModalOpen()).toBe(false);
  });
});

describe('double-click to go live (#58)', () => {
  it('takes a section on double-click', async () => {
    const { take } = installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    renderMode({ current: null });
    await heroShows('Verse 1');
    fireEvent.doubleClick(within(screen.getByTestId('rail-wrap')).getByText('Chorus'));
    await waitFor(() =>
      expect(take).toHaveBeenCalledWith('song:s2:1', expect.objectContaining({ kind: 'lyrics' }))
    );
  });

  it('never blacks the screen when that section is already live', async () => {
    const live: PresentationState = { output: 'live', liveKey: 'song:s2:0', liveSnap: null, cuedKey: null, cuedSnap: null };
    const { take, goLive, setOutput } = installHelmStubWith([CHORUS_SONG], live);
    renderMode({ current: null });
    await heroShows('Verse 1');
    fireEvent.doubleClick(within(screen.getByTestId('rail-wrap')).getByText('Verse 1'));
    await waitFor(() => expect(take).toHaveBeenCalledWith('song:s2:0', expect.anything()));
    expect(goLive).not.toHaveBeenCalled();
    expect(setOutput).not.toHaveBeenCalledWith('black');
  });

  // #77: main skips the broadcast when the taken key is already live (state comes back by
  // identity), so nothing ever arrives to clear a latch set for that take. A latched
  // pendingSwitchRef makes the reconciler skip its next pass — here, an external switch to
  // s3 would leave the center stuck on s2. The take must not latch when it cannot change
  // what is live.
  it('a no-op take of the live section does not leave the reconciler latched', async () => {
    const { take, pushState } = installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');
    fireEvent.doubleClick(within(screen.getByTestId('rail-wrap')).getByText('Verse 1'));
    await waitFor(() => expect(take).toHaveBeenCalledWith('song:s2:0', expect.anything()));
    // No broadcast for that take. The next live change is external; the center must follow.
    act(() => pushState({ ...LIVE_ON_S2, liveKey: 'song:s3:0', cuedKey: 'song:s3:0' }));
    await waitFor(() => expect(screen.getByText('Fanny Crosby')).toBeTruthy());
  });

  it('takes a search result live at section 0 instead of arming it', async () => {
    const live: PresentationState = { output: 'live', liveKey: 'song:s1:0', liveSnap: null, cuedKey: null, cuedSnap: null };
    const { take } = installHelmStubWith([...SONGS, CHORUS_SONG], live);
    renderMode({ current: null });
    const row = (await screen.findAllByText('With Chorus'))[0];
    fireEvent.doubleClick(row);
    await waitFor(() => expect(take).toHaveBeenCalledWith('song:s2:0', expect.anything()));
    expect(screen.queryByText('QUEUED')).toBeNull(); // took it, did not merely arm it
  });

  // #76: the live song's own row re-takes the section that is already on screen. Section 0
  // would be a different key, so the take would NOT be a no-op — the projector would jump
  // back to the top mid-song.
  it("double-clicking the live song's search row re-takes its live section, not section 0", async () => {
    const live: PresentationState = {
      ...LIVE_ON_S2,
      liveKey: 'song:s2:2',
      cuedKey: 'song:s2:2',
      liveSnap: { kind: 'lyrics', label: 'With Chorus · Verse 2', lines: ['v2'] }
    };
    const { take } = installHelmStubWith([...SONGS, CHORUS_SONG], live);
    renderMode({ current: null });
    const row = (await screen.findAllByText('With Chorus')).find((el) => el.closest('button'));
    if (!row) throw new Error('no search row for With Chorus');
    fireEvent.doubleClick(row);
    await waitFor(() => expect(take).toHaveBeenCalledWith('song:s2:2', expect.anything()));
    expect(take).not.toHaveBeenCalledWith('song:s2:0', expect.anything());
  });

  // The divergence window: `take` is sent and the selection moves in one commit, but
  // `liveParsed` keeps naming the OLD song until main's broadcast lands. The live-lock
  // reconciliation effect fires a 0ms timer, which always beats that round trip — so
  // without the pendingSwitchRef latch it snaps the selection back to the previous song
  // and re-cues it. On the leader display that is the WRONG SONG (cuedKey = the old song
  // while liveKey = the new one), plus a center-panel flicker.
  it('does not re-cue the previous song after taking another one live', async () => {
    const live: PresentationState = { output: 'live', liveKey: 'song:s1:0', liveSnap: null, cuedKey: null, cuedSnap: null };
    const { take, cue } = installHelmStubWith([...SONGS, CHORUS_SONG], live);
    renderMode({ current: null });
    const row = (await screen.findAllByText('With Chorus'))[0];
    fireEvent.doubleClick(row);
    await waitFor(() => expect(take).toHaveBeenCalledWith('song:s2:0', expect.anything()));

    // Well past the reconciliation effect's setTimeout(…, 0), still before any broadcast.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(cue.mock.calls.map((c) => c[0])).toEqual(['song:s1:0', 'song:s2:0']);
  });
});

describe('SongsMode — Delete from library confirms rather than undoing (#90)', () => {
  const TWO: Song[] = [
    { id: 's1', title: 'Amazing Grace', author: 'Newton', sections: [{ label: 'Verse 1', lines: ['a'] }], source: 'manual', createdAt: 0 },
    { id: 's2', title: 'Only Believe', author: 'Rader', sections: [{ label: 'Verse 1', lines: ['b'] }], source: 'manual', createdAt: 1 }
  ];
  // The big preview header repeats the selected song's bare title, so matching on text
  // alone is ambiguous — only the search rail renders its rows as buttons.
  const rowFor = (title: string): HTMLElement => {
    const match = screen.getAllByText(title).find((el) => el.closest('button'));
    if (!match) throw new Error(`no song row found for "${title}"`);
    return match.closest('button') as HTMLElement;
  };
  const awaitRow = async (title: string): Promise<void> => {
    await waitFor(() => rowFor(title));
  };
  // Right-click the row and arm the confirm, then step past the arm-guard window (which
  // exists to swallow the tail of a double-click) so the NEXT click is a real decision.
  // Fake timers must be installed before arming, since that is when the guard timer starts.
  const armRemoveConfirm = (title: string): void => {
    vi.useFakeTimers();
    try {
      fireEvent.contextMenu(rowFor(title));
      fireEvent.click(screen.getByText(LIBRARY_DELETE));
      act(() => {
        vi.advanceTimersByTime(400); // > CONFIRM_ARM_GUARD_MS
      });
    } finally {
      vi.useRealTimers();
    }
  };

  it('offers Delete from library on the row menu, alongside Edit', async () => {
    installHelmStubWith(TWO, NOTHING_LIVE);
    renderMode({ current: null });
    await awaitRow('Only Believe');
    fireEvent.contextMenu(rowFor('Only Believe'));

    expect(await screen.findByText('Edit')).toBeTruthy();
    expect(screen.getByText(LIBRARY_DELETE)).toBeTruthy();
  });

  it('the first click only arms — the song survives and the menu stays open', async () => {
    const { remove } = installHelmStubWith(TWO, NOTHING_LIVE);
    renderMode({ current: null });
    await awaitRow('Only Believe');
    fireEvent.contextMenu(rowFor('Only Believe'));
    fireEvent.click(await screen.findByText(LIBRARY_DELETE));

    // The library is precious: no single click may take a song out of it.
    expect(remove).not.toHaveBeenCalled();
    expect(await screen.findByText(LIBRARY_DELETE_ARMED)).toBeTruthy();
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(screen.getByText('Only Believe')).toBeTruthy();
  });

  it('the second click removes the song and drops it from the rail', async () => {
    const { remove } = installHelmStubWith(TWO, NOTHING_LIVE);
    renderMode({ current: null });
    await awaitRow('Only Believe');
    armRemoveConfirm('Only Believe');
    fireEvent.click(screen.getByText(LIBRARY_DELETE_ARMED));

    expect(remove).toHaveBeenCalledWith('s2');
    await waitFor(() => expect(screen.queryByText('Only Believe')).toBeNull());
    expect(rowFor('Amazing Grace')).toBeTruthy();
    // Confirm-grammar surfaces do not also offer an undo.
    expect(screen.queryByText(/Deleted/)).toBeNull();
  });

  it('the arm lapses back to the plain label after the confirm window', async () => {
    installHelmStubWith(TWO, NOTHING_LIVE);
    renderMode({ current: null });
    await awaitRow('Only Believe');

    vi.useFakeTimers();
    try {
      fireEvent.contextMenu(rowFor('Only Believe'));
      fireEvent.click(screen.getByText(LIBRARY_DELETE));
      expect(screen.getByText(LIBRARY_DELETE_ARMED)).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(screen.queryByText(LIBRARY_DELETE_ARMED)).toBeNull();
      expect(screen.getByText(LIBRARY_DELETE)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('right-clicking another row disarms a confirm left armed on the first', async () => {
    const { remove } = installHelmStubWith(TWO, NOTHING_LIVE);
    renderMode({ current: null });
    await awaitRow('Only Believe');

    fireEvent.contextMenu(rowFor('Only Believe'));
    fireEvent.click(await screen.findByText(LIBRARY_DELETE));
    fireEvent.contextMenu(rowFor('Amazing Grace'));

    // The fresh menu must open disarmed, or one click would remove a song the operator
    // never confirmed.
    expect(await screen.findByText(LIBRARY_DELETE)).toBeTruthy();
    expect(screen.queryByText(LIBRARY_DELETE_ARMED)).toBeNull();
    fireEvent.click(screen.getByText(LIBRARY_DELETE));
    expect(remove).not.toHaveBeenCalled();
  });

  it('moves the selection to a neighbour when the selected song is removed', async () => {
    installHelmStubWith(TWO, NOTHING_LIVE);
    renderMode({ current: null });
    await awaitRow('Amazing Grace');

    // Amazing Grace is selected on load (first song); remove it.
    armRemoveConfirm('Amazing Grace');
    fireEvent.click(screen.getByText(LIBRARY_DELETE_ARMED));

    await waitFor(() => expect(screen.queryByText('Amazing Grace')).toBeNull());
    // The heading tracks the selection, so it having moved on is what proves it.
    await waitFor(() => expect(screen.getAllByText('Only Believe').length).toBeGreaterThan(1));
  });

  // The confirm re-labels in place, so without a guard the second half of a double-click
  // lands on the armed label at the same coordinates and deletes in one gesture.
  it('a double-click arms without also confirming', async () => {
    const { remove } = installHelmStubWith(TWO, NOTHING_LIVE);
    renderMode({ current: null });
    await awaitRow('Only Believe');

    vi.useFakeTimers();
    try {
      fireEvent.contextMenu(rowFor('Only Believe'));
      fireEvent.click(screen.getByText(LIBRARY_DELETE));
      // The very next click, landing immediately on the re-labelled item, is the tail of
      // the double-click — not a decision.
      fireEvent.click(screen.getByText(LIBRARY_DELETE_ARMED));
      expect(remove).not.toHaveBeenCalled();
      expect(screen.getByText(LIBRARY_DELETE_ARMED)).toBeTruthy();

      // A deliberate click after the guard elapses still works.
      act(() => {
        vi.advanceTimersByTime(400);
      });
      fireEvent.click(screen.getByText(LIBRARY_DELETE_ARMED));
      expect(remove).toHaveBeenCalledWith('s2');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a confirm timer left running never rewrites a different menu', async () => {
    installHelmStubWith(TWO, NOTHING_LIVE);
    renderMode({ current: null });
    await awaitRow('Only Believe');

    vi.useFakeTimers();
    try {
      fireEvent.contextMenu(rowFor('Only Believe'));
      fireEvent.click(screen.getByText(LIBRARY_DELETE));
      // Escape out, then open the SECTION menu, which offers only Edit.
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      fireEvent.contextMenu(within(screen.getByTestId('rail-wrap')).getByText('Verse 1').closest('button') as HTMLElement);
      expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(4000);
      });
      // The lapsing song-confirm must not turn this into the song menu.
      expect(screen.queryByText(LIBRARY_DELETE)).toBeNull();
      expect(screen.queryByText(LIBRARY_DELETE_ARMED)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses to remove the song currently on screen, and says why', async () => {
    const LIVE_S2: PresentationState = {
      output: 'live',
      liveKey: 'song:s2:0',
      liveSnap: { kind: 'lyrics', label: 'Only Believe', lines: ['b'] },
      cuedKey: null,
      cuedSnap: null
    };
    const { remove } = installHelmStubWith(TWO, LIVE_S2);
    renderMode({ current: null });
    await awaitRow('Only Believe');

    fireEvent.contextMenu(rowFor('Only Believe'));
    const item = await screen.findByRole('menuitem', { name: /take it down first/i });
    expect(item.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(item);
    expect(remove).not.toHaveBeenCalled();
    expect(screen.queryByText(LIBRARY_DELETE)).toBeNull();
  });

  it('still offers removal for songs that are not the live one', async () => {
    const LIVE_S2: PresentationState = {
      output: 'live',
      liveKey: 'song:s2:0',
      liveSnap: { kind: 'lyrics', label: 'Only Believe', lines: ['b'] },
      cuedKey: null,
      cuedSnap: null
    };
    installHelmStubWith(TWO, LIVE_S2);
    renderMode({ current: null });
    await awaitRow('Amazing Grace');

    fireEvent.contextMenu(rowFor('Amazing Grace'));
    expect(await screen.findByText(LIBRARY_DELETE)).toBeTruthy();
  });

  it('never answers the Delete key — no keystroke removes a library song', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const { remove } = installHelmStubWith(TWO, NOTHING_LIVE);
    renderMode(keyHandlerRef);
    await awaitRow('Only Believe');

    fireEvent.click(rowFor('Only Believe'));
    act(() => keyHandlerRef.current?.onDelete?.());
    expect(remove).not.toHaveBeenCalled();
  });
});

describe('SongsMode — empty library invites the operator to fill it (#88)', () => {
  it('names both affordances when the library holds nothing', async () => {
    installHelmStubWith([], NOTHING_LIVE);
    renderMode({ current: null });

    const empty = await screen.findByText(/No songs yet/);
    expect(empty.textContent).toMatch(/\+ Add a song/);
    expect(empty.textContent).toMatch(/\+ Import a song library/);
    // The invitation carries the one import button on the page (#5).
    expect(screen.getAllByRole('button', { name: '+ Import a song library' })).toHaveLength(1);
  });

  it('shows no empty state once the library has songs', async () => {
    installHelmStubWith(
      [{ id: 's1', title: 'Amazing Grace', author: 'Newton', sections: [{ label: 'Verse 1', lines: ['a'] }], source: 'manual', createdAt: 0 }],
      NOTHING_LIVE
    );
    renderMode({ current: null });
    await waitFor(() => expect(screen.getAllByText('Amazing Grace').length).toBeGreaterThan(0));
    expect(screen.queryByText(/No songs yet/)).toBeNull();
    // And no import control on the page at all: its home is Settings → Songs now (#5).
    expect(screen.queryByText(/Import a song library/)).toBeNull();
  });
});

// #85. Same contract SermonCenter holds, verified here because Songs has the extra state
// the issue was written about: an armed switch used to grow the bar by the width of a song
// title, and shove Take down sideways on its way in.
describe('SongsMode — the transport is stable ground (#85)', () => {
  const bar = (): HTMLElement => document.querySelector('[data-transport-bar]') as HTMLElement;
  const verb = (name: RegExp): HTMLButtonElement =>
    within(bar()).getByRole('button', { name }) as HTMLButtonElement;

  it('renders Take down in every state, ghosted while nothing is on screen', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    renderMode({ current: null });
    await heroShows('Verse 1');
    expect(verb(/Take down/).disabled).toBe(true);
  });

  it('keeps the primary slot saying Go live once the cued section is on screen', async () => {
    const { goLive } = installHelmStubWith([CHORUS_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');
    const primary = verb(/Go live/);
    expect(primary.disabled).toBe(true);
    fireEvent.click(primary);
    expect(goLive).not.toHaveBeenCalled();
  });

  // Enter is the button's keyboard twin, so it stops where the button stops. Escape is
  // still the way down — see the onEscape ladder.
  it('makes Enter a no-op — not a take-down — when the cued section is already live', async () => {
    const { goLive, setOutput } = installHelmStubWith([CHORUS_SONG], LIVE_ON_S2);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');

    act(() => keyHandlerRef.current?.onGoLive());
    expect(goLive).not.toHaveBeenCalled();
    expect(setOutput).not.toHaveBeenCalled();
  });

  it('carries no logo toggle', async () => {
    installHelmStubWith([CHORUS_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');
    expect(screen.queryByRole('button', { name: /logo/i })).toBeNull();
  });

  it('ends with Take down then the primary slot, at a fixed width, armed or not', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');

    const order = (): (string | undefined)[] =>
      within(bar())
        .getAllByRole('button')
        .map((b) => b.textContent?.trim());
    expect(order().slice(-2)).toEqual(['Take down', 'Go live']);
    const idleWidth = verb(/Go live/).style.width;
    expect(idleWidth).toBeTruthy();

    // Arming used to insert a second button AND size the primary by the song's title.
    fireEvent.click(screen.getByText('Blessed Assurance'));
    expect(order().slice(-2)).toEqual(['Take down', 'Go live']);
    expect(verb(/Go live/).style.width).toBe(idleWidth);
  });

  it('names the armed song in the tooltip, never in the button width', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');
    fireEvent.click(screen.getByText('Blessed Assurance'));

    const primary = verb(/Go live/);
    expect(primary.textContent?.trim()).toBe('Go live');
    expect(primary.title).toBe('Go live with Blessed Assurance');
  });

  it('steps with ‹ Previous / Next ›, the unit only in the tooltip (decision 5)', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    renderMode({ current: null });
    await heroShows('Verse 1');
    fireEvent.click(verb(/^Next/));
    await heroShows('Chorus');
    expect(verb(/Previous/).textContent?.trim()).toBe('‹ Previous');
    expect(verb(/Previous/).getAttribute('title')).toBe('Previous section');
    expect(verb(/^Next/).textContent?.trim()).toBe('Next ›');
    expect(verb(/^Next/).getAttribute('title')).toBe('Next section');
  });

  it('fades Next › on the last section and ‹ Previous on the first, and the rail says LAST', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    expect(verb(/Previous/).disabled).toBe(true);
    expect(verb(/Previous/).getAttribute('title')).toBe(FIRST_SECTION_TIP);
    expect(verb(/^Next/).disabled).toBe(false);
    // Only the last card carries LAST.
    const marks = document.querySelectorAll('[data-last-section]');
    expect(marks).toHaveLength(1);
    expect(marks[0].closest('button')?.textContent).toContain('Chorus 2');

    act(() => keyHandlerRef.current?.onAction?.({ id: 'song.verse', digit: 2 }));
    await heroShows('Verse 2');
    fireEvent.click(verb(/^Next/));
    await heroShows('Chorus 2');
    const next = verb(/^Next/);
    expect(next.disabled).toBe(true);
    expect(next.getAttribute('title')).toBe(LAST_SECTION_TIP);
    expect(next.style.cursor).toBe('default');
    expect(verb(/Previous/).disabled).toBe(false);
  });

  it('titles Take down "Black the audience screen"', async () => {
    installHelmStubWith([CHORUS_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');
    expect(verb(/Take down/).getAttribute('title')).toBe('Black the audience screen');
  });
});

describe('SongsMode: status chip names the page that owns the screen (decision 6)', () => {
  const T = themeFor('classic', 'dark');
  const rgb = (hex: string): string => {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  };
  const SCRIPTURE_LIVE: PresentationState = { output: 'live', liveKey: 'scr:John:3:16', liveSnap: null, cuedKey: null, cuedSnap: null };

  it('reads LIVE FROM SERMON, faint, while scripture is up', async () => {
    installHelmStubWith([CHORUS_SONG], SCRIPTURE_LIVE);
    renderMode({ current: null });
    const label = await screen.findByText('LIVE FROM SERMON');
    expect((label.parentElement as HTMLElement).style.color).toBe(rgb(T.faint));
    expect(screen.queryByText('LIVE ON SCREEN')).toBeNull();
  });

  it('reads LIVE ON SCREEN while one of its own songs is up', async () => {
    installHelmStubWith([CHORUS_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    expect(await screen.findByText('LIVE ON SCREEN')).toBeTruthy();
  });

  it('reads NOTHING ON SCREEN when black', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    renderMode({ current: null });
    expect(await screen.findByText('NOTHING ON SCREEN')).toBeTruthy();
  });
});

describe('SongsMode — the rail forecasts what a click will do (#89)', () => {
  it('offers NEXT? on hover only while a song holds the screen', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');

    const railRow = screen.getByText('Blessed Assurance').closest('button') as HTMLButtonElement;
    fireEvent.mouseEnter(railRow);
    expect(screen.getByText('QUEUE?')).toBeTruthy();

    // Committing the arm replaces the forecast with the real badge.
    fireEvent.click(railRow);
    expect(screen.queryByText('QUEUE?')).toBeNull();
    expect(screen.getByText('QUEUED')).toBeTruthy();
  });

  it('stays quiet when nothing is live — a click there only moves the cue', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], NOTHING_LIVE);
    renderMode({ current: null });
    await heroShows('Verse 1');

    fireEvent.mouseEnter(screen.getByText('Blessed Assurance').closest('button') as HTMLButtonElement);
    expect(screen.queryByText('QUEUE?')).toBeNull();
  });
});

describe('SongsMode hero: the real slide (rule 10)', () => {
  it('draws the cued section as its slide, one authored line to a line', async () => {
    installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode({ current: null });
    await screen.findAllByText('Amazing grace');

    const hero = screen.getByTestId('song-hero');
    // The 16:9 box, in the hero card every page shares.
    const box = hero.querySelector('[data-slide-box]') as HTMLElement;
    expect(box.style.aspectRatio).toBe('16/9');
    expect(hero.closest('[data-hero-card]')).toBeTruthy();
    const line = within(box).getByText('Amazing grace') as HTMLElement;
    // nowrap is the projector's contract, and distinguishes the slide from the rail copy.
    expect(line.style.whiteSpace).toBe('nowrap');
  });

  it('the rail copy of the same line does NOT get nowrap (cards keep wrapping)', async () => {
    installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode({ current: null });
    const copies = await screen.findAllByText('Amazing grace');
    expect(copies.some((el) => (el as HTMLElement).style.whiteSpace !== 'nowrap')).toBe(true);
  });
});

describe('SongsMode — collapsible section rail', () => {
  afterEach(() => {
    localStorage.removeItem('helmSectionRailCollapsed');
  });

  it('collapses to a stub, restores on stub click, and never loses the hero', async () => {
    installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode({ current: null });
    await screen.findAllByText('Amazing grace');

    fireEvent.click(screen.getByTitle('Hide sections — bigger lyrics'));
    expect(screen.queryByText(/Click a section to cue it/)).toBeNull();
    // The hero (the confidence monitor) is untouched.
    expect(within(screen.getByTestId('song-hero')).getByText('Amazing grace')).toBeTruthy();
    // The wrapper GLIDES shut rather than snapping — the width transition is what lets
    // the hero's auto-fit (re-measured per frame via its ResizeObserver) scale smoothly.
    const wrap = screen.getByTestId('rail-wrap');
    expect(wrap.style.width).toBe('30px');
    expect(wrap.style.transition).toContain('width');

    fireEvent.click(screen.getByTitle('Show sections'));
    expect(screen.getByText(/Click a section to cue it/)).toBeTruthy();
    // Default rail width (380) + the divider's 12px hit area.
    expect(screen.getByTestId('rail-wrap').style.width).toBe('392px');
  });

  it('persists the collapsed state across a remount', async () => {
    installHelmStubWith(SONGS, NOTHING_LIVE);
    const first = renderMode({ current: null });
    await screen.findAllByText('Amazing grace');
    fireEvent.click(screen.getByTitle('Hide sections — bigger lyrics'));
    first.unmount();

    installHelmStubWith(SONGS, NOTHING_LIVE);
    renderMode({ current: null });
    await screen.findAllByText('Amazing grace');
    expect(screen.queryByText(/Click a section to cue it/)).toBeNull();
    expect(screen.getByTitle('Show sections')).toBeTruthy();
  });

  it('section hotkey jumps still work while the rail is collapsed', async () => {
    localStorage.setItem('helmSectionRailCollapsed', '1');
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const h = installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');

    act(() => keyHandlerRef.current?.onAction?.({ id: 'song.chorus' }));
    await heroShows('Chorus');
    expect(h.cue).toHaveBeenCalledWith('song:s2:1', expect.objectContaining({ sectionLabel: 'Chorus' }));
  });
});

// #47: the section label must stay readable while cued-but-not-live —
// `dim` clears 4.5:1 on panel in every palette; `faint` fails in 8 of 10.
describe('song section label readable when not live (#47)', () => {
  it('uses dim, not faint, when the song is not live', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    renderMode(keyHandlerRef);
    await heroShows('Verse 1');
    const T = themeFor('classic', 'dark');
    const n = parseInt(T.dim.slice(1), 16);
    expect(heroLabel().style.color).toBe(`rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`);
  });
});

// Polish review #5: the hero said NOW SINGING with a black screen. It names what the
// congregation is singing, so it shows only while the cued section is the live one.
describe('SongsMode: NOW SINGING only while live', () => {
  it('a cued section with nothing on screen shows its name alone', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    renderMode({ current: null });
    await heroShows('Verse 1');
    expect(heroLabel().textContent).toBe('Verse 1');
    expect(screen.queryByText(new RegExp(NOW_SINGING))).toBeNull();
  });

  it('the live section says NOW SINGING, in the accent colour', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await waitFor(() => expect(heroLabel()?.textContent).toBe(`${NOW_SINGING} · Verse 1`));
    const n = parseInt(themeFor('classic', 'dark').accent.slice(1), 16);
    expect(heroLabel().style.color).toBe(`rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`);
  });

  // Within the live song a section change hot-updates the screen (main's applyCue follows
  // same-flow keys), so the section the hero moves to is the one being sung.
  it('stepping to another section of the live song keeps the words', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await waitFor(() => expect(heroLabel()?.textContent).toBe(`${NOW_SINGING} · Verse 1`));
    fireEvent.click(within(screen.getByTestId('rail-wrap')).getByText('Chorus'));
    await waitFor(() => expect(heroLabel().textContent).toBe(`${NOW_SINGING} · Chorus`));
  });

  it('the label is one line, so the longer live text cannot wrap and move the lyric (rule 5)', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    renderMode({ current: null });
    await heroShows('Verse 1');
    expect(heroLabel().style.whiteSpace).toBe('nowrap');
    expect(heroLabel().style.overflow).toBe('hidden');
    // Too narrow for both: the section name is the last thing to give way.
    const name = heroLabel().querySelector('[data-hero-section]') as HTMLElement;
    expect(name.textContent).toBe('Verse 1');
    expect(name.style.textOverflow).toBe('ellipsis');
  });

  it('another page owning the screen is not singing', async () => {
    installHelmStubWith([CHORUS_SONG], {
      output: 'live', liveKey: 'scr:Genesis:1:1',
      liveSnap: null, cuedKey: null, cuedSnap: null
    });
    renderMode({ current: null });
    await heroShows('Verse 1');
    expect(heroLabel().textContent).toBe('Verse 1');
  });
});

describe('SongsMode: red means live (rule 1)', () => {
  it('the live section card wears the red ring', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');
    const card = within(screen.getByTestId('rail-wrap')).getByText('LIVE').closest('button') as HTMLButtonElement;
    expect(card.style.boxShadow).toBe(`inset 0 0 0 2px ${themeFor('classic', 'dark').live}`);
  });

  it('the live hero wears the red ring and a LIVE badge; a merely cued hero does not', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], LIVE_ON_S2);
    renderMode({ current: null });
    await heroShows('Verse 1');
    const hero = document.querySelector('[data-hero-card]') as HTMLElement;
    await waitFor(() => expect(hero.style.boxShadow).toBe(`inset 0 0 0 2px ${themeFor('classic', 'dark').live}`));
    expect(within(hero).getByText('LIVE')).toBeTruthy();
  });

  it('no red on the hero while nothing is live', async () => {
    installHelmStubWith([CHORUS_SONG, NEXT_SONG], NOTHING_LIVE);
    renderMode({ current: null });
    await heroShows('Verse 1');
    const hero = document.querySelector('[data-hero-card]') as HTMLElement;
    expect(hero.style.boxShadow).not.toContain(themeFor('classic', 'dark').live);
    expect(within(hero).queryByText('LIVE')).toBeNull();
  });
});

describe('SongsMode, the status chip sits top right', () => {
  it('ends the title row with the chip', async () => {
    installHelmStubWith([CHORUS_SONG], NOTHING_LIVE);
    renderMode({ current: null });
    await heroShows('Verse 1');
    const chip = document.querySelector('[data-status-chip]') as HTMLElement;
    expect(chip).toBeTruthy();
    expect(chip.parentElement?.lastElementChild).toBe(chip);
  });
});

// Song keys, Phase 1b: the picker from a rail row (right-click Set key) and from the hero.
describe('SongsMode — song keys', () => {
  const KEYED: Song = { id: 'k1', title: 'Cornerstone', author: 'Hillsong', sections: [{ label: 'Verse 1', lines: ['My hope'] }], source: 'manual', createdAt: 0, key: 'Eb', keySource: 'typed' };
  const BARE: Song = { id: 'k2', title: 'Goodness Of God', author: 'Bethel', sections: [{ label: 'Verse 1', lines: ['I love you Lord'] }], source: 'manual', createdAt: 1 };

  const install = (
    songs: Song[],
    state: PresentationState = NOTHING_LIVE
  ): ReturnType<typeof installHelmStubWith> & { list: ReturnType<typeof vi.fn>; setMusicKey: ReturnType<typeof vi.fn> } => {
    const stub = installHelmStubWith(songs, state);
    const helm = (window as unknown as { helm: { songs: Record<string, unknown> } }).helm;
    const list = vi.fn(() => Promise.resolve(songs));
    const setMusicKey = vi.fn((id: string, key: string | null, source: string) => {
      const s = songs.find((x) => x.id === id)!;
      const { key: _k, keySource: _s, ...rest } = s;
      void _k; void _s;
      return Promise.resolve(key ? { ...rest, key, keySource: source } : rest);
    });
    helm.songs.list = list;
    helm.songs.setMusicKey = setMusicKey;
    return { ...stub, list, setMusicKey };
  };
  const rowFor = (title: string): HTMLElement => {
    const match = screen.getAllByText(title).find((el) => el.closest('button')?.querySelector('[data-key-slot]'));
    if (!match) throw new Error(`no song row found for "${title}"`);
    return match.closest('button') as HTMLElement;
  };
  const slotOf = (title: string): string => rowFor(title).querySelector('[data-key-slot]')!.textContent!;
  const heroKey = (): HTMLButtonElement => document.querySelector('[data-hero-key]') as HTMLButtonElement;
  const picker = (): HTMLElement | null => document.querySelector('[data-key-picker]');

  it('shows each song key in its row slot, and nothing for a song without one', async () => {
    install([KEYED, BARE]);
    renderMode({ current: null });
    await waitFor(() => rowFor('Goodness Of God'));
    expect(slotOf('Cornerstone')).toBe('Eb');
    expect(slotOf('Goodness Of God')).toBe('');
  });

  it('right-click Set key opens the picker on that row; a click saves via setMusicKey and the row updates without a refetch', async () => {
    const { setMusicKey, list, cue, goLive, take } = install([KEYED, BARE]);
    renderMode({ current: null });
    await waitFor(() => rowFor('Goodness Of God'));
    await settleAndClear(cue, 'song:k1:0', expect.anything());

    fireEvent.contextMenu(rowFor('Goodness Of God'));
    const items = screen.getAllByRole('menuitem').map((b) => b.textContent);
    expect(items).toEqual(['Edit', 'Set key', LIBRARY_DELETE]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Set key' }));
    expect(picker()).toBeTruthy();
    expect(picker()!.textContent).toContain('Goodness Of God'); // says which song

    fireEvent.click(screen.getByRole('button', { name: 'Key A' }));
    expect(setMusicKey).toHaveBeenCalledWith('k2', 'A', 'typed');
    await waitFor(() => expect(slotOf('Goodness Of God')).toBe('A'));
    expect(picker()).toBeNull();
    expect(list).toHaveBeenCalledTimes(1); // the mount's load only
    expect(cue).not.toHaveBeenCalled();
    expect(goLive).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it('the hero meta line reads Key Eb, or a faint Set key, and keeps its height either way', async () => {
    install([KEYED, BARE]);
    renderMode({ current: null });
    await waitFor(() => expect(heroKey()).toBeTruthy());
    const meta = document.querySelector('[data-hero-meta]') as HTMLElement;
    expect(heroKey().textContent).toBe('Key Eb');
    const T = themeFor('classic', 'dark');
    const tone = (c: string): string => { const p = document.createElement('span'); p.style.color = c; return p.style.color; };
    expect(heroKey().style.color).toBe(tone(T.text));
    expect(heroKey().style.fontWeight).toBe('600');
    const height = meta.style.height;
    expect(height).toBe('22px');

    fireEvent.click(rowFor('Goodness Of God'));
    await waitFor(() => expect(heroKey().textContent).toBe('Set key'));
    expect(heroKey().style.color).toBe(tone(T.faint));
    expect(heroKey().style.fontWeight).toBe('500');
    expect(meta.style.height).toBe(height);
  });

  it('hero Set key opens the picker; typing then Enter saves the key and never goes live', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const { setMusicKey, cue, goLive, take } = install([BARE]);
    renderMode(keyHandlerRef);
    await waitFor(() => expect(heroKey()?.textContent).toBe('Set key'));
    await settleAndClear(cue, 'song:k2:0', expect.anything());

    // The real document dispatcher, wired the way App.tsx wires it.
    const onKeyDown = (e: KeyboardEvent): void =>
      dispatchModeKey(e, {
        settingsOpen: false,
        closeSettings: () => {},
        handler: keyHandlerRef.current,
        scope: 'songs',
        overrides: {},
        onAppAction: () => {}
      });
    document.addEventListener('keydown', onKeyDown);
    try {
      fireEvent.click(heroKey());
      expect(picker()).toBeTruthy();
      expect(keyHandlerRef.current?.isModalOpen()).toBe(true);
      // b and c are the bridge and chorus jumps on this page: here they spell a key.
      for (const key of ['b', 'b', 'Enter']) fireEvent.keyDown(document.activeElement!, { key });
      expect(setMusicKey).toHaveBeenCalledWith('k2', 'Bb', 'typed');
      await waitFor(() => expect(heroKey().textContent).toBe('Key Bb'));
      expect(picker()).toBeNull();
      expect(keyHandlerRef.current?.isModalOpen()).toBe(false);
      expect(goLive).not.toHaveBeenCalled();
      expect(take).not.toHaveBeenCalled();
      expect(cue).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', onKeyDown);
    }
  });

  it('the modal guard holds Enter even if a press slips past the picker', async () => {
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const { goLive } = install([BARE]);
    renderMode(keyHandlerRef);
    await waitFor(() => expect(heroKey()?.textContent).toBe('Set key'));
    fireEvent.click(heroKey());
    const onGoLive = vi.spyOn(keyHandlerRef.current!, 'onGoLive');
    // Straight to the dispatcher, as if the picker's own listener were not there.
    dispatchModeKey(new KeyboardEvent('keydown', { key: 'Enter' }), {
      settingsOpen: false,
      closeSettings: () => {},
      handler: keyHandlerRef.current,
      scope: 'songs',
      overrides: {},
      onAppAction: () => {}
    });
    expect(onGoLive).not.toHaveBeenCalled();
    expect(goLive).not.toHaveBeenCalled();
  });

  it('Escape closes the hero picker without touching the screen, and a second click on Key toggles it', async () => {
    const LIVE_K1: PresentationState = { output: 'live', liveKey: 'song:k1:0', liveSnap: null, cuedKey: null, cuedSnap: null };
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const { setOutput, setMusicKey } = install([KEYED], LIVE_K1);
    renderMode(keyHandlerRef);
    await waitFor(() => expect(heroKey()?.textContent).toBe('Key Eb'));
    const onKeyDown = (e: KeyboardEvent): void =>
      dispatchModeKey(e, {
        settingsOpen: false,
        closeSettings: () => {},
        handler: keyHandlerRef.current,
        scope: 'songs',
        overrides: {},
        onAppAction: () => {}
      });
    document.addEventListener('keydown', onKeyDown);
    try {
      fireEvent.click(heroKey());
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(picker()).toBeNull();
      expect(setOutput).not.toHaveBeenCalled();

      fireEvent.click(heroKey());
      expect(picker()).toBeTruthy();
      fireEvent.mouseDown(heroKey());
      fireEvent.click(heroKey());
      expect(picker()).toBeNull();
      expect(setMusicKey).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', onKeyDown);
    }
  });

  it('Clear key from the hero clears it everywhere on the page', async () => {
    const { setMusicKey } = install([KEYED]);
    renderMode({ current: null });
    await waitFor(() => expect(heroKey()?.textContent).toBe('Key Eb'));
    fireEvent.click(heroKey());
    fireEvent.click(screen.getByRole('button', { name: 'Clear key' }));
    expect(setMusicKey).toHaveBeenCalledWith('k1', null, 'typed');
    await waitFor(() => expect(heroKey().textContent).toBe('Set key'));
    expect(slotOf('Cornerstone')).toBe('');
  });
});
