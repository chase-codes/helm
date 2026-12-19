// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QuickAdd } from './QuickAdd'
import { ThemeCtx } from './ThemeCtx'
import { themeFor } from '../../shared/theme'

afterEach(cleanup)

const renderQuickAdd = (initialTitle?: string): ReturnType<typeof render> =>
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <QuickAdd open initialTitle={initialTitle} onClose={vi.fn()} onSaved={vi.fn()} />
    </ThemeCtx.Provider>
  )

describe('QuickAdd initialTitle', () => {
  it('prefills the title and focuses the lyrics box when initialTitle is given', () => {
    renderQuickAdd('Way Maker')
    const title = screen.getByPlaceholderText('Song title') as HTMLInputElement
    expect(title.value).toBe('Way Maker')
    const lyrics = screen.getByPlaceholderText(/Paste lyrics here/) as HTMLTextAreaElement
    expect(document.activeElement).toBe(lyrics)
  })

  it('starts blank with focus on the title field without initialTitle', () => {
    renderQuickAdd()
    const title = screen.getByPlaceholderText('Song title') as HTMLInputElement
    expect(title.value).toBe('')
    expect(document.activeElement).toBe(title)
  })
})

describe('QuickAdd author field', () => {
  it('renders an optional author input, blank by default', () => {
    renderQuickAdd();
    const author = screen.getByPlaceholderText('Author (optional)') as HTMLInputElement;
    expect(author.value).toBe('');
  });

  it('passes the typed author to songs.add on save', async () => {
    const add = vi.fn().mockResolvedValue({
      id: 's1', title: 'Way Maker', author: 'Sinach', sections: [], source: 'web', createdAt: 1,
    });
    (window as unknown as { helm: unknown }).helm = { songs: { add } };
    renderQuickAdd('Way Maker');
    fireEvent.change(screen.getByPlaceholderText('Author (optional)'), { target: { value: 'Sinach' } });
    fireEvent.change(screen.getByPlaceholderText(/Paste lyrics here/), { target: { value: 'Some line\nAnother line' } });
    fireEvent.click(screen.getByText('Add to library'));
    await waitFor(() =>
      expect(add).toHaveBeenCalledWith({
        title: 'Way Maker', author: 'Sinach', text: 'Some line\nAnother line',
      })
    );
  });
});

describe('QuickAdd key field', () => {
  const keyButton = (): HTMLElement => document.querySelector('[data-key-button]') as HTMLElement

  it('is a key button that opens the picker; a picked key goes through to songs.add', async () => {
    const add = vi.fn().mockResolvedValue({
      id: 's1', title: 'Way Maker', author: '', sections: [], source: 'local', createdAt: 1,
    });
    (window as unknown as { helm: unknown }).helm = { songs: { add } };
    renderQuickAdd('Way Maker');
    expect(screen.queryByPlaceholderText('Key')).toBeNull(); // no free-text box any more
    expect(keyButton().textContent).toBe('Set key');
    fireEvent.change(screen.getByPlaceholderText(/Paste lyrics here/), { target: { value: 'Some line\nAnother line' } });
    fireEvent.click(keyButton());
    fireEvent.click(screen.getByRole('button', { name: 'Key Bb' }));
    // Picking fills the field and closes the picker; nothing is saved yet.
    expect(document.querySelector('[data-key-picker]')).toBeNull();
    expect(keyButton().textContent).toBe('Key Bb');
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Add to library'));
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ key: 'Bb' })));
  });

  it('omits the key when none is picked', async () => {
    const add = vi.fn().mockResolvedValue({
      id: 's1', title: 'Way Maker', author: '', sections: [], source: 'local', createdAt: 1,
    });
    (window as unknown as { helm: unknown }).helm = { songs: { add } };
    renderQuickAdd('Way Maker');
    fireEvent.change(screen.getByPlaceholderText(/Paste lyrics here/), { target: { value: 'Some line\nAnother line' } });
    fireEvent.click(screen.getByText('Add to library'));
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(add.mock.calls[0][0].key).toBeUndefined();
  });

  it('typing and Enter in the picker fill the key without saving the song', () => {
    const add = vi.fn();
    (window as unknown as { helm: unknown }).helm = { songs: { add } };
    renderQuickAdd('Way Maker');
    fireEvent.click(keyButton());
    for (const key of ['f', '#', 'm', 'Enter']) fireEvent.keyDown(document.activeElement!, { key });
    expect(keyButton().textContent).toBe('Key F#m');
    expect(add).not.toHaveBeenCalled();
  });

  it('Escape closes the picker, and only the picker', () => {
    const onClose = vi.fn();
    render(
      <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
        <QuickAdd open onClose={onClose} onSaved={vi.fn()} />
      </ThemeCtx.Provider>
    );
    const doc = vi.fn();
    document.addEventListener('keydown', doc);
    try {
      fireEvent.click(keyButton());
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(document.querySelector('[data-key-picker]')).toBeNull();
      expect(doc).not.toHaveBeenCalled(); // App's ladder never saw it, so QuickAdd stays open
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', doc);
    }
  });
});

const CANDIDATES = [
  {
    title: 'Way Maker', author: 'Sinach', album: 'Way Maker', duration: 300,
    text: 'You are here, moving in our midst\nI worship You\n\nChorus\nWay Maker, Miracle Worker\nPromise Keeper',
  },
  {
    title: 'Way Maker (Live)', author: 'Leeland', album: 'Better Word', duration: 322,
    text: 'Leeland first line here\nLeeland second line\n\nChorus\nLeeland chorus line\nLeeland chorus two',
  },
];

const stubSources = (over: Partial<Record<'search' | 'fromUrl', ReturnType<typeof vi.fn>>> = {}): {
  search: ReturnType<typeof vi.fn>; fromUrl: ReturnType<typeof vi.fn>; add: ReturnType<typeof vi.fn>;
} => {
  const search = over.search ?? vi.fn().mockResolvedValue({ candidates: CANDIDATES });
  const fromUrl = over.fromUrl ?? vi.fn().mockResolvedValue({ candidate: CANDIDATES[0] });
  const add = vi.fn().mockResolvedValue({ id: 's1', title: 'Way Maker', author: 'Sinach', sections: [], source: 'web', createdAt: 1 });
  (window as unknown as { helm: unknown }).helm = { songs: { add }, songSources: { search, fromUrl } };
  return { search, fromUrl, add };
};

describe('QuickAdd Search online tab', () => {
  it('runs the search eagerly when opening the tab with a prefilled title', async () => {
    const { search } = stubSources();
    renderQuickAdd('Way Maker');
    fireEvent.click(screen.getByText('Search online'));
    expect(search).toHaveBeenCalledWith('Way Maker');
    // Query by result titles — the author renders inside a concatenated metadata line
    // ("Sinach · Way Maker · 5:00 · 2 stanzas"), which exact-match getByText won't hit.
    expect(await screen.findByText('Way Maker (Live)')).toBeTruthy();
    expect(screen.getByText('Way Maker')).toBeTruthy();
  });

  it('does not search eagerly without a query', () => {
    const { search } = stubSources();
    renderQuickAdd();
    fireEvent.click(screen.getByText('Search online'));
    expect(search).not.toHaveBeenCalled();
  });

  it('previews the highlighted result as slides and moves highlight with arrow keys', async () => {
    stubSources();
    renderQuickAdd('Way Maker');
    fireEvent.click(screen.getByText('Search online'));
    await screen.findByText('Way Maker (Live)');
    // First result highlighted by default — its chorus is in the preview panel.
    expect(screen.getByText(/Way Maker, Miracle Worker/)).toBeTruthy();
    // Keyboard drives the highlight (deterministic in jsdom, unlike mouseEnter
    // delegation); ArrowDown moves to the second result and the preview follows.
    fireEvent.keyDown(screen.getByPlaceholderText(/Search by title/), { key: 'ArrowDown' });
    expect(await screen.findByText(/Leeland chorus line/)).toBeTruthy();
  });

  it('Enter picks the highlighted result', async () => {
    stubSources();
    renderQuickAdd('Way Maker');
    fireEvent.click(screen.getByText('Search online'));
    await screen.findByText('Way Maker (Live)');
    const box = screen.getByPlaceholderText(/Search by title/);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect((screen.getByPlaceholderText('Song title') as HTMLInputElement).value).toBe('Way Maker (Live)');
    expect((screen.getByPlaceholderText('Author (optional)') as HTMLInputElement).value).toBe('Leeland');
  });

  it('pick fills the editor, flips to Paste lyrics, and saves with source web', async () => {
    const { add } = stubSources();
    renderQuickAdd('Way Maker');
    fireEvent.click(screen.getByText('Search online'));
    // Click the first result's title row (Sinach's "Way Maker") — the click bubbles
    // from the title div to the result button.
    fireEvent.click(await screen.findByText('Way Maker'));
    const titleInput = screen.getByPlaceholderText('Song title') as HTMLInputElement;
    const authorInput = screen.getByPlaceholderText('Author (optional)') as HTMLInputElement;
    const lyrics = screen.getByPlaceholderText(/Paste lyrics here/) as HTMLTextAreaElement;
    expect(titleInput.value).toBe('Way Maker');
    expect(authorInput.value).toBe('Sinach');
    expect(lyrics.value).toContain('Chorus\nWay Maker, Miracle Worker');
    fireEvent.click(screen.getByText('Add to library'));
    await waitFor(() =>
      expect(add).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Way Maker', author: 'Sinach', source: 'web' })
      )
    );
  });

  it('routes URL input to fromUrl and fills the editor from the parse', async () => {
    const { search, fromUrl } = stubSources();
    renderQuickAdd();
    fireEvent.click(screen.getByText('Search online'));
    const box = screen.getByPlaceholderText(/Search by title/) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'https://genius.com/Sinach-way-maker-lyrics' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(fromUrl).toHaveBeenCalledWith('https://genius.com/Sinach-way-maker-lyrics');
    expect(search).not.toHaveBeenCalled();
    await waitFor(() =>
      expect((screen.getByPlaceholderText('Song title') as HTMLInputElement).value).toBe('Way Maker')
    );
  });

  it('shows the empty-state copy when the search has no matches', async () => {
    stubSources({ search: vi.fn().mockResolvedValue({ candidates: [] }) });
    renderQuickAdd('zzz unfindable');
    fireEvent.click(screen.getByText('Search online'));
    expect(await screen.findByText('No matches — paste lyrics or try a URL.')).toBeTruthy();
  });

  it('shows the network error with a retry that re-runs the search', async () => {
    const search = vi.fn()
      .mockResolvedValueOnce({ error: 'network' })
      .mockResolvedValueOnce({ candidates: CANDIDATES });
    stubSources({ search });
    renderQuickAdd('Way Maker');
    fireEvent.click(screen.getByText('Search online'));
    expect(await screen.findByText('Couldn’t reach the lyrics service — try again.')).toBeTruthy();
    fireEvent.click(screen.getByText('Retry'));
    expect(await screen.findByText('Way Maker (Live)')).toBeTruthy();
  });

  it('shows the page-error copy when a URL yields no lyrics', async () => {
    stubSources({ fromUrl: vi.fn().mockResolvedValue({ error: 'no-lyrics' }) });
    renderQuickAdd();
    fireEvent.click(screen.getByText('Search online'));
    const box = screen.getByPlaceholderText(/Search by title/) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'https://somesite.com/x' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByText('Couldn’t read lyrics from that page — copy them and use Paste lyrics.')).toBeTruthy();
  });

  it('does not let a late URL fetch clobber lyrics typed after manually switching to Paste', async () => {
    let resolveFn: ((r: { candidate: typeof CANDIDATES[0] }) => void) | undefined;
    const fromUrl = vi.fn(() => new Promise((r) => { resolveFn = r; }));
    stubSources({ fromUrl: fromUrl as unknown as ReturnType<typeof vi.fn> });
    renderQuickAdd();
    fireEvent.click(screen.getByText('Search online'));
    const box = screen.getByPlaceholderText(/Search by title/) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'https://genius.com/Sinach-way-maker-lyrics' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(fromUrl).toHaveBeenCalled();

    // Manual switch away from Search online before the fetch resolves.
    fireEvent.click(screen.getByText('Paste lyrics'));
    const lyrics = screen.getByPlaceholderText(/Paste lyrics here/) as HTMLTextAreaElement;
    fireEvent.change(lyrics, { target: { value: 'My own typed lyrics' } });

    // Now the stale fetch resolves — it must not clobber the user's typed text.
    resolveFn?.({ candidate: CANDIDATES[0] });
    await new Promise((r) => setTimeout(r, 50));

    expect(lyrics.value).toBe('My own typed lyrics');
    const titleInput = screen.getByPlaceholderText('Song title') as HTMLInputElement;
    expect(titleInput.value).toBe('');
  });

  it('switching tabs mid-search does not leave the tab stuck on "Searching…" (#32)', async () => {
    const search = vi.fn(() => new Promise(() => {})); // never resolves
    stubSources({ search: search as unknown as ReturnType<typeof vi.fn> });
    renderQuickAdd();
    fireEvent.click(screen.getByText('Search online'));
    const box = screen.getByPlaceholderText(/Search by title/) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'way maker' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.getByText('Searching…')).toBeTruthy();

    fireEvent.click(screen.getByText('Paste lyrics'));
    fireEvent.click(screen.getByText('Search online'));
    // Coming back re-runs the search (the eager path) instead of showing a dead "Searching…"
    // with no request behind it — the request count proves the state was reset.
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('the modal is a fixed frame, so hovering results cannot resize it under the pointer (#31)', async () => {
    stubSources();
    renderQuickAdd();
    fireEvent.click(screen.getByText('Search online'));
    const box = screen.getByPlaceholderText(/Search by title/) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'way maker' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await screen.findByText(CANDIDATES[0].title);
    // The card is the first ancestor of the title that carries a height (the overlay has none).
    let el: HTMLElement | null = screen.getByText('Add a song');
    while (el && !el.style.height) el = el.parentElement;
    expect(el?.style.height).toBe('88vh');
  });
});

const EDIT_SONG = {
  id: 's9',
  title: 'Amazing Grace',
  author: 'John Newton',
  key: 'G',
  sections: [
    { label: 'Verse 1', lines: ['Amazing grace! how sweet the sound'] },
    { label: 'Chorus', lines: ['Praise God'] }
  ],
  source: 'web',
  createdAt: 5
};

const renderEdit = (onSaved = vi.fn(), onClose = vi.fn()): ReturnType<typeof render> =>
  render(
    <ThemeCtx.Provider value={themeFor('classic', 'dark')}>
      <QuickAdd open editSong={EDIT_SONG} onClose={onClose} onSaved={onSaved} />
    </ThemeCtx.Provider>
  );

describe('QuickAdd edit mode', () => {
  it('prefills title, author, key and round-tripped lyrics; hides the search tab', () => {
    renderEdit();
    expect(screen.getByText('Edit song')).toBeTruthy();
    expect((screen.getByPlaceholderText('Song title') as HTMLInputElement).value).toBe('Amazing Grace');
    expect((screen.getByPlaceholderText('Author (optional)') as HTMLInputElement).value).toBe('John Newton');
    expect((document.querySelector('[data-key-button]') as HTMLElement).textContent).toBe('Key G');
    expect((screen.getByPlaceholderText(/Paste lyrics here/) as HTMLTextAreaElement).value).toBe(
      'Verse 1\nAmazing grace! how sweet the sound\n\nChorus\nPraise God'
    );
    expect(screen.queryByText('Search online')).toBeNull();
    expect(screen.getByText('Save changes')).toBeTruthy();
  });

  it('save calls songs.update (never add) with re-split sections', async () => {
    const update = vi.fn().mockResolvedValue({ ...EDIT_SONG, title: 'Amazing Grace (fixed)' });
    const add = vi.fn();
    (window as unknown as { helm: unknown }).helm = { songs: { update, add } };
    const onSaved = vi.fn();
    renderEdit(onSaved);
    fireEvent.change(screen.getByPlaceholderText('Song title'), { target: { value: 'Amazing Grace (fixed)' } });
    fireEvent.change(screen.getByPlaceholderText(/Paste lyrics here/), {
      target: { value: 'Verse 1\nAmazing grace! fixed sound\n\nChorus\nPraise God' }
    });
    fireEvent.click(screen.getByText('Save changes'));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('s9', {
        title: 'Amazing Grace (fixed)',
        author: 'John Newton',
        key: 'G',
        sections: [
          { label: 'Verse 1', lines: ['Amazing grace! fixed sound'] },
          { label: 'Chorus', lines: ['Praise God'] }
        ]
      })
    );
    expect(add).not.toHaveBeenCalled();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ ...EDIT_SONG, title: 'Amazing Grace (fixed)' }));
  });

  it('Clear key in the picker saves the song with no key', async () => {
    const update = vi.fn().mockResolvedValue({ ...EDIT_SONG, key: undefined });
    (window as unknown as { helm: unknown }).helm = { songs: { update } };
    renderEdit();
    fireEvent.click(document.querySelector('[data-key-button]') as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Clear key' }));
    fireEvent.click(screen.getByText('Save changes'));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][1].key).toBeUndefined();
  });

  it('a failed update keeps the modal open with the text intact', async () => {
    const update = vi.fn().mockRejectedValue(new Error('boom'));
    (window as unknown as { helm: unknown }).helm = { songs: { update } };
    const onClose = vi.fn();
    renderEdit(vi.fn(), onClose);
    fireEvent.click(screen.getByText('Save changes'));
    await screen.findByText(/Couldn’t save/);
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByPlaceholderText(/Paste lyrics here/) as HTMLTextAreaElement).value).toContain('Amazing grace');
  });
});

describe('QuickAdd paste from SongSelect', () => {
  const SONGSELECT =
    'Amazing Grace (My Chains Are Gone)\n\nVerse 1\nAmazing grace\n\nChorus\nMy chains are gone\n\n' +
    'CCLI Song # 4768151\nChris Tomlin | John Newton\n© 2006 sixsteps Music\n' +
    'For use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com\nCCLI License # 1234567'
  const paste = (el: HTMLElement, text: string): void => {
    fireEvent.paste(el, { clipboardData: { getData: () => text } })
  }

  it('fills title and author, keeps only the sections, and saves the CCLI number', async () => {
    const add = vi.fn().mockResolvedValue({ id: 's1', title: 'x', author: '', sections: [], source: '', createdAt: 1 })
    ;(window as unknown as { helm: unknown }).helm = { songs: { add } }
    renderQuickAdd()
    const lyrics = screen.getByPlaceholderText(/Paste lyrics here/) as HTMLTextAreaElement
    paste(lyrics, SONGSELECT)
    expect(lyrics.value).toBe('Verse 1\nAmazing grace\n\nChorus\nMy chains are gone')
    expect((screen.getByPlaceholderText('Song title') as HTMLInputElement).value).toBe('Amazing Grace (My Chains Are Gone)')
    expect((screen.getByPlaceholderText('Author (optional)') as HTMLInputElement).value).toBe('Chris Tomlin, John Newton')
    expect(screen.getByText(/PREVIEW · 2 slides/)).toBeTruthy()
    fireEvent.click(screen.getByText('Add to library'))
    await waitFor(() =>
      expect(add).toHaveBeenCalledWith({
        title: 'Amazing Grace (My Chains Are Gone)',
        author: 'Chris Tomlin, John Newton',
        text: 'Verse 1\nAmazing grace\n\nChorus\nMy chains are gone',
        ccli: '4768151'
      })
    )
  })

  it('never overwrites a title or author already typed', () => {
    renderQuickAdd('My Title')
    fireEvent.change(screen.getByPlaceholderText('Author (optional)'), { target: { value: 'Me' } })
    paste(screen.getByPlaceholderText(/Paste lyrics here/), SONGSELECT)
    expect((screen.getByPlaceholderText('Song title') as HTMLInputElement).value).toBe('My Title')
    expect((screen.getByPlaceholderText('Author (optional)') as HTMLInputElement).value).toBe('Me')
  })

  it('lets an ordinary paste through untouched', () => {
    renderQuickAdd()
    const lyrics = screen.getByPlaceholderText(/Paste lyrics here/) as HTMLTextAreaElement
    const event = fireEvent.paste(lyrics, { clipboardData: { getData: () => 'Verse 1\nLine' } })
    // Not prevented: the browser's own paste puts the text in.
    expect(event).toBe(true)
    expect((screen.getByPlaceholderText('Song title') as HTMLInputElement).value).toBe('')
  })
})
