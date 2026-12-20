// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, act, waitFor, within, createEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JSX } from 'react';
import { SongsMode } from './SongsMode';
import { SONG_SCHEDULE_HINT } from './SongSearchRail';
import { ThemeCtx } from './ThemeCtx';
import { themeFor } from '../../shared/theme';
import { dispatchModeKey } from './keyDispatch';
import { keyForSong } from '../../shared/presentation/core';
import { settleAndClear } from '../../test/mocks';
import type { ModeKeyHandlerRef } from './App';
import type { PresentationState, Song, SongScheduleItem, SongSearchResult } from '../../shared/types';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const NOTHING_LIVE: PresentationState = { output: 'black', liveKey: null, liveSnap: null, cuedKey: null, cuedSnap: null };

const song = (id: string, title: string): Song => ({
  id,
  title,
  author: 'A',
  sections: [
    { label: 'Verse 1', lines: [`${title} one`] },
    { label: 'Verse 2', lines: [`${title} two`] }
  ],
  source: 'manual',
  createdAt: 0
});
const SONGS = [song('s1', 'Amazing Grace'), song('s2', 'Blessed Assurance'), song('s3', 'Come Thou Fount'), song('s4', 'Doxology')];

interface Stub {
  cue: ReturnType<typeof vi.fn>;
  goLive: ReturnType<typeof vi.fn>;
  take: ReturnType<typeof vi.fn>;
  list: ReturnType<typeof vi.fn>;
  add: ReturnType<typeof vi.fn>;
  removeMany: ReturnType<typeof vi.fn>;
  move: ReturnType<typeof vi.fn>;
  pushState: (s: PresentationState) => void;
}

/** A schedule that behaves like main's: one row per song, add appends, move splices. */
function installStub(scheduled: string[] = [], state: PresentationState = NOTHING_LIVE, results: SongSearchResult[] = []): Stub {
  let rows: SongScheduleItem[] = scheduled.map((songId) => ({ id: `row-${songId}`, songId }));
  const minted = new Set(scheduled);
  let seq = 0;
  const list = vi.fn(() => Promise.resolve(rows));
  const add = vi.fn((songId: string) => {
    // Main mints a new row id on every add; the first for a song keeps the readable one.
    if (!rows.some((r) => r.songId === songId)) rows = [...rows, { id: minted.has(songId) ? `row-${songId}-${++seq}` : `row-${songId}`, songId }];
    minted.add(songId);
    return Promise.resolve(rows);
  });
  const removeMany = vi.fn((ids: string[]) => {
    rows = rows.filter((r) => !ids.includes(r.id));
    return Promise.resolve(rows);
  });
  const move = vi.fn((id: string, index: number) => {
    const next = [...rows];
    next.splice(index, 0, ...next.splice(next.findIndex((r) => r.id === id), 1));
    rows = next;
    return Promise.resolve(rows);
  });
  const cue = vi.fn();
  const goLive = vi.fn();
  const take = vi.fn();
  let stateCb: (s: PresentationState) => void = () => {};
  (window as unknown as { helm: unknown }).helm = {
    songs: { list: () => Promise.resolve(SONGS), search: vi.fn(() => Promise.resolve(results)) },
    songSchedule: { list, add, removeMany, move },
    presentation: {
      get: () => Promise.resolve(state),
      onState: (cb: (s: PresentationState) => void) => {
        stateCb = cb;
        return () => {};
      },
      cue,
      goLive,
      take,
      setOutput: vi.fn()
    }
  };
  return { cue, goLive, take, list, add, removeMany, move, pushState: (s) => act(() => stateCb(s)) };
}

function renderMode(scheduleEnabled = true): ModeKeyHandlerRef {
  const keyHandlerRef: ModeKeyHandlerRef = { current: null };
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <SongsMode keyHandlerRef={keyHandlerRef} active scheduleEnabled={scheduleEnabled} />
    </ThemeCtx.Provider>
  );
  return keyHandlerRef;
}

const scheduleRows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-song-schedule-row]')];
const scheduleTitles = (): string[] => scheduleRows().map((r) => r.querySelector('div > div')?.textContent ?? '');
const scheduleRow = (songId: string): HTMLElement =>
  document.querySelector(`[data-song-schedule-row="row-${songId}"]`) as HTMLElement;
const addSlot = (songId: string): HTMLButtonElement =>
  document.querySelector(`[data-add-to-schedule="${songId}"]`) as HTMLButtonElement;
const openTab = (id: 'schedule' | 'library'): void => {
  fireEvent.click(document.querySelector(`[data-rail-tab="${id}"]`) as HTMLElement);
};
const press = (ref: ModeKeyHandlerRef, key: string): void => {
  act(() => {
    dispatchModeKey(new KeyboardEvent('keydown', { key }), {
      settingsOpen: false,
      closeSettings: () => {},
      handler: ref.current,
      scope: 'songs',
      overrides: {},
      onAppAction: () => {},
      isMac: false
    });
  });
};
const live = (songId: string, section = 0): PresentationState => ({
  output: 'live',
  liveKey: keyForSong(songId, section),
  liveSnap: null,
  cuedKey: null,
  cuedSnap: null
});

describe('song schedule: a mode the operator turns on', () => {
  it('is off unless turned on: no schedule, no + slots, no schedule call', async () => {
    const stub = installStub(['s2']);
    renderMode(false);
    await screen.findAllByText('Amazing Grace');
    await act(async () => {});
    expect(screen.queryByText('SONG SCHEDULE')).toBeNull();
    expect(document.querySelector('[data-add-to-schedule]')).toBeNull();
    expect(stub.list).not.toHaveBeenCalled();
  });

  it('opens on the Schedule tab: the set alone, numbered, one line a song, with its hint and Clear all', async () => {
    installStub(['s3', 's1']);
    renderMode();
    await waitFor(() => expect(scheduleTitles()).toEqual(['Come Thou Fount', 'Amazing Grace']));
    expect(screen.getByText('SONG SCHEDULE')).toBeTruthy();
    // The library is the other tab, so a long set has the rail to itself.
    expect(document.querySelector('[data-add-to-schedule]')).toBeNull();
    expect(screen.getByRole('tab', { name: /Schedule/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Schedule/ }).textContent).toBe('Schedule2');
    for (const r of scheduleRows()) {
      expect(r.style.height).toBe('32px');
      expect(within(r).queryByText(/stanzas/)).toBeNull();
    }
    // A library chore steps aside while the set has the rail.
    expect(document.querySelector('[data-fill-keys]')).toBeNull();
    expect(screen.getByText(SONG_SCHEDULE_HINT)).toBeTruthy();
    expect(screen.getByText('Clear all')).toBeTruthy();
    // Its place in the set, on every row; not the digit that clicks a row (digits are Verse N here).
    expect(scheduleRows().map((r) => r.firstElementChild?.textContent)).toEqual(['1', '2']);
    expect(document.querySelector('[data-song-schedule-row] [data-row-number]')).toBeNull();
  });

  it('has the first song of the set cued at launch, not the first song of the library', async () => {
    const stub = installStub(['s3', 's1']);
    renderMode();
    await waitFor(() => expect(stub.cue).toHaveBeenLastCalledWith(keyForSong('s3', 0), expect.anything()));
    expect(screen.queryByText('NOT IN THE SCHEDULE')).toBeNull();
  });

  it('gives a long set the room: the hint moves to the label tooltip past three songs', async () => {
    installStub(['s1', 's2', 's3', 's4']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(4));
    // The section rail has its own hint, so look for this sentence, not for any hint.
    expect(screen.queryByText(SONG_SCHEDULE_HINT)).toBeNull();
    expect(screen.getByText('SONG SCHEDULE').getAttribute('title')).toBe(SONG_SCHEDULE_HINT);
  });

  it('invites the first song with the control that adds it', async () => {
    installStub();
    renderMode();
    const empty = await screen.findByText(/No songs in the schedule yet/);
    expect(within(empty).getByText('+').tagName).toBe('B');
    expect(within(empty).getByText('Library').tagName).toBe('B');
    expect(screen.queryByText('Clear all')).toBeNull();
  });

  it('the Library tab lists every song with its + slot; a new launch opens on Schedule again', async () => {
    installStub(['s1']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(1));
    openTab('library');
    expect(scheduleRows()).toHaveLength(0);
    expect(screen.queryByText('SONG SCHEDULE')).toBeNull();
    expect(document.querySelectorAll('[data-add-to-schedule]')).toHaveLength(SONGS.length);
    expect(document.querySelector('[data-fill-keys]')).toBeTruthy();
    cleanup();
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(1));
    expect(screen.getByRole('tab', { name: /Schedule/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps the queued song in view in a set longer than the rail', async () => {
    const scrolled: string[] = [];
    const proto = HTMLElement.prototype as unknown as { scrollIntoView?: () => void };
    const had = proto.scrollIntoView;
    proto.scrollIntoView = function (this: HTMLElement): void {
      scrolled.push(this.getAttribute('data-song-schedule-row') ?? '');
    };
    try {
      installStub(['s1', 's2', 's3'], live('s1'));
      renderMode();
      await waitFor(() => expect(scrolled).toContain('row-s1'));
      fireEvent.click(scheduleRow('s3'));
      await waitFor(() => expect(scrolled.at(-1)).toBe('row-s3'));
    } finally {
      proto.scrollIntoView = had;
    }
  });
});

describe('song schedule: adding', () => {
  it('+ files the song at the end and its slot turns to a tick that does nothing', async () => {
    const stub = installStub(['s1']);
    renderMode();
    await waitFor(() => expect(scheduleTitles()).toEqual(['Amazing Grace']));
    openTab('library');
    expect(addSlot('s1').disabled).toBe(true);
    expect(addSlot('s1').textContent).toBe('✓');
    // A fixed slot: same width whether it adds or ticks (rule 5).
    expect(addSlot('s1').style.width).toBe(addSlot('s3').style.width);

    fireEvent.click(addSlot('s3'));
    expect(stub.add).toHaveBeenCalledWith('s3');
    await waitFor(() => expect(addSlot('s3').disabled).toBe(true));
    // Adding leaves the operator in the library, ready for the next song.
    expect(scheduleRows()).toHaveLength(0);
    openTab('schedule');
    expect(scheduleTitles()).toEqual(['Amazing Grace', 'Come Thou Fount']);
    // Adding is filing, not cueing: nothing was cued by it.
    expect(stub.cue).not.toHaveBeenCalledWith(keyForSong('s3', 0), expect.anything());
  });

  it('Mod+Enter in the search adds the top match and clears the field for the next title', async () => {
    const stub = installStub([], NOTHING_LIVE, [{ song: SONGS[2], snippet: '' } as SongSearchResult]);
    renderMode();
    await screen.findByText(/No songs in the schedule yet/);
    const input = screen.getByPlaceholderText('Title or a lyric line…') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'come' } });
    // While a query is typed the list is the search alone.
    await waitFor(() => expect(addSlot('s3')).toBeTruthy());
    expect(screen.queryByText('SONG SCHEDULE')).toBeNull();

    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(stub.add).toHaveBeenCalledWith('s3');
    await waitFor(() => expect(input.value).toBe(''));
    await waitFor(() => expect(scheduleTitles()).toEqual(['Come Thou Fount']));
    // The add says so, and can be taken straight back.
    expect(screen.getByText('Added Come Thou Fount')).toBeTruthy();
    fireEvent.click(screen.getByText('Undo'));
    expect(stub.removeMany).toHaveBeenCalledWith(['row-s3']);
    await waitFor(() => expect(scheduleRows()).toHaveLength(0));
  });

  it('Mod+Enter adds the highlighted match without erasing the next title typed during the add', async () => {
    const stub = installStub([], NOTHING_LIVE, SONGS.map((song) => ({ song, score: 400, snippet: '' })));
    renderMode();
    await screen.findByText(/No songs in the schedule yet/);
    const input = screen.getByPlaceholderText('Title or a lyric line…') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'a' } });
    await waitFor(() => expect(addSlot('s2')).toBeTruthy());
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
    expect(stub.add).toHaveBeenCalledWith('s2');
    fireEvent.change(input, { target: { value: 'dox' } });
    await screen.findByText('Added Blessed Assurance');
    expect(input.value).toBe('dox');
  });

  it.each(['before debounce', 'while lyrics load', 'after lyrics load'])(
    'Mod+Enter files the same lyric-only Title match %s',
    async (when) => {
      const stub = installStub();
      let finish!: (rows: SongSearchResult[]) => void;
      const lyrics = new Promise<SongSearchResult[]>((resolve) => { finish = resolve; });
      const search = vi.fn((_text: string, field: string) => field === 'title' ? Promise.resolve([]) : lyrics);
      window.helm.songs.search = search;
      renderMode();
      await screen.findByText(/No songs in the schedule yet/);
      fireEvent.click(screen.getByText('Title'));
      const input = screen.getByPlaceholderText('Search titles…') as HTMLInputElement;
      fireEvent.change(input, { target: { value: 'assurance' } });
      if (when !== 'before debounce') await waitFor(() => expect(search).toHaveBeenCalledWith('assurance', 'lyric'));
      if (when !== 'after lyrics load') fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
      await act(async () => finish([{ song: SONGS[1], score: 400, snippet: 'Blessed assurance' }]));
      if (when === 'after lyrics load') {
        await screen.findByText('ALSO IN LYRICS');
        fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
      }
      await screen.findByText('Added Blessed Assurance');
      expect(input.value).toBe('');
      expect(stub.add).toHaveBeenCalledExactlyOnceWith('s2');
      expect(search.mock.calls).toEqual([['assurance', 'title'], ['assurance', 'lyric']]);
    }
  );

  it('Mod+Enter on a song already in the set adds nothing and keeps the words', async () => {
    const stub = installStub(['s3'], NOTHING_LIVE, [{ song: SONGS[2], snippet: '' } as SongSearchResult]);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(1));
    const input = screen.getByPlaceholderText('Title or a lyric line…') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'come' } });
    await waitFor(() => expect(addSlot('s3')).toBeTruthy());
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    await settleAndClear(stub.add, 's3');
    await act(async () => {});
    expect(input.value).toBe('come');
    expect(screen.queryByText(/^Added/)).toBeNull();
  });
});

describe('song schedule: running the service from it', () => {
  it('a click cues the song; a double-click takes it live', async () => {
    const stub = installStub(['s1', 's2', 's3']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));
    await settleAndClear(stub.cue, keyForSong('s1', 0), expect.anything());

    fireEvent.click(scheduleRow('s2'));
    await waitFor(() => expect(stub.cue).toHaveBeenCalledWith(keyForSong('s2', 0), expect.anything()));
    expect(stub.take).not.toHaveBeenCalled();
    expect(stub.goLive).not.toHaveBeenCalled();

    fireEvent.doubleClick(scheduleRow('s3'));
    expect(stub.take).toHaveBeenCalledWith(keyForSong('s3', 0), expect.anything());
  });

  it('while a song is live a click queues the next one, and Enter takes it', async () => {
    const stub = installStub(['s1', 's2'], live('s1'));
    const ref = renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(2));
    await waitFor(() => expect(within(scheduleRow('s1')).getByText('LIVE')).toBeTruthy());

    fireEvent.click(scheduleRow('s2'));
    expect(within(scheduleRow('s2')).getByText('QUEUED')).toBeTruthy();
    expect(stub.goLive).not.toHaveBeenCalled();
    expect(stub.take).not.toHaveBeenCalled();

    press(ref, 'Enter');
    expect(stub.goLive).toHaveBeenCalledWith(keyForSong('s2', 0), expect.anything());
  });

  it('N and P step through the schedule as clicks: cue when nothing is live, queue when a song is', async () => {
    const stub = installStub(['s3', 's1', 's4']);
    const ref = renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));
    // The set's first song (s3) is cued at launch: the step is from its row.
    await settleAndClear(stub.cue, keyForSong('s3', 0), expect.anything());
    press(ref, 'n');
    press(ref, 'n');
    await waitFor(() => expect(stub.cue).toHaveBeenCalledWith(keyForSong('s4', 0), expect.anything()));
    press(ref, 'p');
    press(ref, 'p');
    await waitFor(() => expect(stub.cue).toHaveBeenLastCalledWith(keyForSong('s3', 0), expect.anything()));
    // Off the top of the list: nothing to step to.
    await settleAndClear(stub.cue, keyForSong('s3', 0), expect.anything());
    press(ref, 'p');
    await act(async () => {});
    expect(stub.cue).not.toHaveBeenCalled();

    stub.pushState(live('s3'));
    await waitFor(() => expect(within(scheduleRow('s3')).getByText('LIVE')).toBeTruthy());
    press(ref, 'n');
    expect(within(scheduleRow('s1')).getByText('QUEUED')).toBeTruthy();
    expect(stub.goLive).not.toHaveBeenCalled();
  });

  it('an unplanned song shows under the set, and N carries on from where the set was left', async () => {
    const stub = installStub(['s1', 's2', 's3'], live('s2'));
    const ref = renderMode();
    await waitFor(() => expect(within(scheduleRow('s2')).getByText('LIVE')).toBeTruthy());
    // The centre has caught up with the live song (hero title and its row).
    await waitFor(() => expect(screen.getAllByText('Blessed Assurance')).toHaveLength(2));

    // The leader calls a song that is not in the set, and it goes live.
    stub.pushState(live('s4'));
    const off = await waitFor(() => {
      const el = document.querySelector('[data-off-schedule]') as HTMLElement;
      expect(el).toBeTruthy();
      return el;
    });
    expect(screen.getByText('NOT IN THE SCHEDULE')).toBeTruthy();
    expect(within(off).getByText('Doxology')).toBeTruthy();
    expect(within(off).getByText('LIVE')).toBeTruthy();

    // Not back to song 1: the song after the last one sung from the set.
    press(ref, 'n');
    expect(within(scheduleRow('s3')).getByText('QUEUED')).toBeTruthy();
    expect(within(scheduleRow('s1')).queryByText('QUEUED')).toBeNull();
  });

  it('dims the songs that have been on screen', async () => {
    const stub = installStub(['s1', 's2', 's3'], live('s1'));
    renderMode();
    await waitFor(() => expect(within(scheduleRow('s1')).getByText('LIVE')).toBeTruthy());
    stub.pushState(live('s2'));
    await waitFor(() => expect(within(scheduleRow('s2')).getByText('LIVE')).toBeTruthy());
    const titleColor = (id: string): string => (scheduleRow(id).querySelector('div > div') as HTMLElement).style.color;
    expect(titleColor('s1')).not.toBe(titleColor('s3'));
  });

  it('no dragging while a song is live: a click that slips must still queue', async () => {
    installStub(['s1', 's2'], live('s1'));
    renderMode();
    await waitFor(() => expect(within(scheduleRow('s1')).getByText('LIVE')).toBeTruthy());
    expect(scheduleRow('s2').getAttribute('draggable')).toBeNull();
  });

  it('N and P still step after the cued song and the rows above it are deleted', async () => {
    const stub = installStub(['s1', 's2', 's3', 's4']);
    const ref = renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(4));
    fireEvent.click(scheduleRow('s3'));
    fireEvent.click(scheduleRow('s1'), { shiftKey: true });
    press(ref, 'Delete');
    expect(scheduleTitles()).toEqual(['Doxology']);
    await settleAndClear(stub.cue, keyForSong('s3', 0), expect.anything());
    press(ref, 'n');
    await waitFor(() => expect(stub.cue).toHaveBeenCalledWith(keyForSong('s4', 0), expect.anything()));
  });

  it('P goes to the song above when the cued song and the rest of the set are deleted', async () => {
    const stub = installStub(['s1', 's2', 's3']);
    const ref = renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));
    await settleAndClear(stub.cue, keyForSong('s1', 0), expect.anything());
    fireEvent.click(scheduleRow('s3'));
    fireEvent.click(scheduleRow('s2'), { shiftKey: true });
    press(ref, 'Delete');
    expect(scheduleTitles()).toEqual(['Amazing Grace']);
    await settleAndClear(stub.cue, keyForSong('s3', 0), expect.anything());
    press(ref, 'p');
    await waitFor(() => expect(stub.cue).toHaveBeenCalledWith(keyForSong('s1', 0), expect.anything()));
  });

  it('turning the schedule on after the operator has stepped leaves the cue alone', async () => {
    const stub = installStub(['s3']);
    const keyHandlerRef: ModeKeyHandlerRef = { current: null };
    const ui = (on: boolean): JSX.Element => (
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <SongsMode keyHandlerRef={keyHandlerRef} active scheduleEnabled={on} />
      </ThemeCtx.Provider>
    );
    const { rerender } = render(ui(false));
    await settleAndClear(stub.cue, keyForSong('s1', 0), expect.anything());
    press(keyHandlerRef, 'ArrowDown');
    await settleAndClear(stub.cue, keyForSong('s1', 1), expect.anything());
    rerender(ui(true));
    await waitFor(() => expect(scheduleRows()).toHaveLength(1));
    await act(async () => {});
    expect(stub.cue).not.toHaveBeenCalled();
  });

  it('the step keys do nothing while the schedule is off', async () => {
    const stub = installStub(['s3', 's1']);
    const ref = renderMode(false);
    await settleAndClear(stub.cue, keyForSong('s1', 0), expect.anything());
    press(ref, 'n');
    await act(async () => {});
    expect(stub.cue).not.toHaveBeenCalled();
  });
});

describe('song schedule: delete with undo (rule 4)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it('right-click Delete takes the song out at once; Undo puts it back where it was', async () => {
    const stub = installStub(['s1', 's2', 's3']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));

    fireEvent.contextMenu(scheduleRow('s2'));
    fireEvent.click(screen.getByText('Delete'));
    expect(scheduleTitles()).toEqual(['Amazing Grace', 'Come Thou Fount']);
    expect(screen.getByText('Deleted Blessed Assurance')).toBeTruthy();
    // Only the schedule row went: the song is still in the library, and addable again.
    openTab('library');
    expect(addSlot('s2').disabled).toBe(false);
    openTab('schedule');
    expect(stub.removeMany).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Undo'));
    await waitFor(() => expect(scheduleTitles()).toEqual(['Amazing Grace', 'Blessed Assurance', 'Come Thou Fount']));
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(stub.removeMany).not.toHaveBeenCalled();
  });

  it('commits the delete once the undo window closes', async () => {
    const stub = installStub(['s1', 's2']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(2));
    fireEvent.contextMenu(scheduleRow('s1'));
    fireEvent.click(screen.getByText('Delete'));
    act(() => {
      vi.advanceTimersByTime(5100);
    });
    await waitFor(() => expect(stub.removeMany).toHaveBeenCalledWith(['row-s1']));
    expect(scheduleTitles()).toEqual(['Blessed Assurance']);
  });

  it('Clear all empties the schedule in one undoable batch', async () => {
    installStub(['s1', 's2', 's3']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));
    fireEvent.click(screen.getByText('Clear all'));
    expect(scheduleRows()).toHaveLength(0);
    expect(screen.getByText('Deleted 3 songs')).toBeTruthy();
    fireEvent.click(screen.getByText('Undo'));
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));
  });

  it('the Delete key takes a Shift-click range, never a single clicked song', async () => {
    installStub(['s1', 's2', 's3']);
    const ref = renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));

    fireEvent.click(scheduleRow('s2'));
    press(ref, 'Backspace');
    expect(scheduleRows()).toHaveLength(3);

    fireEvent.click(scheduleRow('s3'), { shiftKey: true });
    expect(scheduleRows().filter((r) => r.hasAttribute('data-selected'))).toHaveLength(2);
    // Escape drops the range before it can touch the screen.
    act(() => {
      ref.current?.onEscape();
    });
    expect(scheduleRows().filter((r) => r.hasAttribute('data-selected'))).toHaveLength(0);

    fireEvent.click(scheduleRow('s2'));
    fireEvent.click(scheduleRow('s3'), { shiftKey: true });
    press(ref, 'Delete');
    expect(scheduleTitles()).toEqual(['Amazing Grace']);
    expect(screen.getByText('Deleted 2 songs')).toBeTruthy();
  });

  it('a range out of sight is dropped: the Delete key cannot reach a hidden list', async () => {
    installStub(['s1', 's2', 's3']);
    const ref = renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));
    fireEvent.click(scheduleRow('s2'));
    fireEvent.click(scheduleRow('s3'), { shiftKey: true });
    openTab('library');
    press(ref, 'Delete');
    openTab('schedule');
    expect(scheduleRows()).toHaveLength(3);
    expect(scheduleRows().filter((r) => r.hasAttribute('data-selected'))).toHaveLength(0);
  });

  it('deleting the queued song drops the queue with it', async () => {
    const stub = installStub(['s1', 's2', 's3'], live('s1'));
    const ref = renderMode();
    await waitFor(() => expect(within(scheduleRow('s1')).getByText('LIVE')).toBeTruthy());
    fireEvent.click(scheduleRow('s2'));
    fireEvent.click(scheduleRow('s3'), { shiftKey: true });
    press(ref, 'Delete');
    expect(scheduleTitles()).toEqual(['Amazing Grace']);
    expect(screen.queryByText('QUEUED')).toBeNull();
    press(ref, 'Enter');
    expect(stub.goLive).not.toHaveBeenCalled();
  });

  it('Undo on Added drops the queue with the row', async () => {
    const stub = installStub(['s1'], live('s1'));
    const ref = renderMode();
    await waitFor(() => expect(within(scheduleRow('s1')).getByText('LIVE')).toBeTruthy());
    openTab('library');
    fireEvent.click(addSlot('s2'));
    await screen.findByText('Added Blessed Assurance');
    openTab('schedule');
    fireEvent.click(scheduleRow('s2'));
    expect(within(scheduleRow('s2')).getByText('QUEUED')).toBeTruthy();
    fireEvent.click(screen.getByText('Undo'));
    expect(screen.queryByText('QUEUED')).toBeNull();
    press(ref, 'Enter');
    expect(stub.goLive).not.toHaveBeenCalled();
  });

  it('the newer action owns the toast: Added shows over an older Deleted', async () => {
    installStub(['s1', 's2']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(2));
    fireEvent.contextMenu(scheduleRow('s1'));
    fireEvent.click(screen.getByText('Delete'));
    expect(screen.getByText('Deleted Amazing Grace')).toBeTruthy();
    openTab('library');
    fireEvent.click(addSlot('s3'));
    expect(await screen.findByText('Added Come Thou Fount')).toBeTruthy();
    expect(screen.queryByText('Deleted Amazing Grace')).toBeNull();
  });

  it('adding back a song inside its undo window is a real add at the end', async () => {
    const stub = installStub(['s1', 's2', 's3']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));
    fireEvent.contextMenu(scheduleRow('s1'));
    fireEvent.click(screen.getByText('Delete'));
    openTab('library');
    fireEvent.click(addSlot('s1'));
    // The pending delete commits first, so main no longer sees a duplicate.
    expect(stub.removeMany).toHaveBeenCalledWith(['row-s1']);
    expect(stub.removeMany.mock.invocationCallOrder[0]).toBeLessThan(stub.add.mock.invocationCallOrder[0]);
    openTab('schedule');
    await waitFor(() => expect(scheduleTitles()).toEqual(['Blessed Assurance', 'Come Thou Fount', 'Amazing Grace']));
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    await act(async () => {});
    expect(scheduleTitles()).toEqual(['Blessed Assurance', 'Come Thou Fount', 'Amazing Grace']);
  });

  it('a reorder inside an undo window commits the delete first, so both sides count the same list', async () => {
    const stub = installStub(['s1', 's2', 's3', 's4']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(4));
    fireEvent.contextMenu(scheduleRow('s1'));
    fireEvent.click(screen.getByText('Delete'));
    fireEvent.contextMenu(scheduleRow('s4'));
    fireEvent.click(screen.getByText('Move up'));
    expect(stub.removeMany.mock.invocationCallOrder[0]).toBeLessThan(stub.move.mock.invocationCallOrder[0]);
    expect(stub.move).toHaveBeenCalledWith('row-s4', 1);
    await waitFor(() => expect(scheduleTitles()).toEqual(['Blessed Assurance', 'Doxology', 'Come Thou Fount']));
    expect(screen.queryByText('Undo')).toBeNull();
  });
});

describe('song schedule: reordering', () => {
  it('Move up / Move down shift a song one place and cue nothing', async () => {
    const stub = installStub(['s1', 's2', 's3']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));
    await settleAndClear(stub.cue, keyForSong('s1', 0), expect.anything());

    fireEvent.contextMenu(scheduleRow('s1'));
    expect(screen.getByText('Move up').closest('[aria-disabled]')).toBeTruthy();
    fireEvent.click(screen.getByText('Move down'));
    expect(stub.move).toHaveBeenCalledWith('row-s1', 1);
    await waitFor(() => expect(scheduleTitles()).toEqual(['Blessed Assurance', 'Amazing Grace', 'Come Thou Fount']));
    await act(async () => {});
    expect(stub.cue).not.toHaveBeenCalled();
  });

  it('dragging a song shows where it will land and moves it there', async () => {
    const stub = installStub(['s1', 's2', 's3']);
    renderMode();
    await waitFor(() => expect(scheduleRows()).toHaveLength(3));
    // jsdom lays nothing out, so the rows are given boxes: 40px tall, one every 50px.
    const ORDER = ['row-s1', 'row-s2', 'row-s3'];
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = Math.max(0, ORDER.indexOf(this.getAttribute('data-song-schedule-row') ?? '')) * 50;
      return { top, bottom: top + 40, height: 40, left: 0, right: 250, width: 250, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    const list = document.querySelector('[data-song-schedule]') as HTMLElement;
    const over = (kind: 'dragOver' | 'drop', clientY: number): void => {
      const ev = createEvent[kind](list);
      Object.defineProperty(ev, 'clientY', { value: clientY });
      fireEvent(list, ev);
    };

    fireEvent.dragStart(scheduleRow('s1'));
    // Either side of the dragged row puts it back where it is: no line.
    over('dragOver', 10);
    expect(document.querySelector('[data-drop-line]')).toBeNull();
    over('dragOver', 140);
    expect(document.querySelector('[data-drop-line]')).toBeTruthy();
    over('drop', 140);
    expect(stub.move).toHaveBeenCalledWith('row-s1', 2);
    await waitFor(() => expect(scheduleTitles()).toEqual(['Blessed Assurance', 'Come Thou Fount', 'Amazing Grace']));
    expect(document.querySelector('[data-drop-line]')).toBeNull();
  });
});
