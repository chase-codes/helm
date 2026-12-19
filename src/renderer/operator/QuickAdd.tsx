import { RADIUS, TYPE } from './scale';
import { useContext, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type CSSProperties, type JSX, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ThemeCtx } from './ThemeCtx';
import { ModalShell } from './ModalShell';
import { splitToSlides } from '../../shared/songs/splitToSlides';
import { sectionsToText } from '../../shared/songs/sectionsToText';
import { parseSongSelectPaste } from '../../shared/songs/songSelectPaste';
import type { NewSongInput, Song, SongWebCandidate, UpdateSongInput } from '../../shared/types';
import { MONO } from '../shared/fonts';
import { KeyPickerPopover } from './KeyPicker';
import { modalCancelStyle, modalPrimaryStyle, segBtnStyle, segWrapStyle } from './controls';

export interface QuickAddProps {
  open: boolean;
  /** Prefill for the title field (e.g. the rail's search query). When non-blank,
   *  initial focus lands in the lyrics textarea instead of the title input. */
  initialTitle?: string;
  /** Edit mode: prefill from this song and save via songs:update instead of add.
   *  The search-online tab is hidden — editing starts from what's stored. */
  editSong?: Song;
  onClose: () => void;
  onSaved: (song: Song) => void;
}

const fmtDur = (d: number): string =>
  `${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}`;

const stanzaLabel = (t: string): string => {
  const n = t.split(/\n\s*\n/).filter((s) => s.trim()).length;
  return `${n} ${n === 1 ? 'stanza' : 'stanzas'}`;
};

type QaTab = 'search' | 'paste';

export function QuickAdd({ open, initialTitle, editSong, onClose, onSaved }: QuickAddProps): JSX.Element | null {
  const T = useContext(ThemeCtx);
  // The parent only mounts this component while `open` is true, so a fresh
  // mount (and therefore fresh field state) happens on every open.
  const editing = !!editSong;
  const prefilled = !!initialTitle?.trim();
  const [title, setTitle] = useState(editSong?.title ?? initialTitle?.trim() ?? '');
  const [author, setAuthor] = useState(editSong?.author ?? '');
  const [songKey, setSongKey] = useState(editSong?.key ?? '');
  const [text, setText] = useState(editSong ? sectionsToText(editSong.sections) : '');
  // The CCLI number a SongSelect paste carried; saved with a new song.
  const [ccli, setCcli] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [tab, setTab] = useState<QaTab>('paste');
  const [query, setQuery] = useState(initialTitle?.trim() ?? '');
  const [results, setResults] = useState<SongWebCandidate[]>([]);
  const [highlighted, setHighlighted] = useState(0);
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'empty' | 'error' | 'url-error' | 'done'>('idle');
  const [fromWeb, setFromWeb] = useState(false);
  const searchSeq = useRef(0);
  // The key button's element, held in state while its picker is open (null when closed).
  const [keyAnchor, setKeyAnchor] = useState<HTMLElement | null>(null);

  // Escape is handled by App's global keydown delegate (Task 12), which asks the active
  // mode's ModeKeyHandler.onEscape() to close any open modal — SongsMode owns
  // `quickAddOpen`/`setQuickAddOpen(false)` for that. No local listener here: a second
  // one would double-handle the same keypress (harmless since onClose is idempotent, but
  // redundant), and this component doesn't otherwise need to know about keyboard input.

  const previewText = tab === 'search' ? (results[highlighted]?.text ?? '') : text;
  const slides = useMemo(() => splitToSlides(previewText), [previewText]);

  if (!open) return null;

  const canSave = !!text.trim() && !saving;

  const isUrl = (s: string): boolean => /^https?:\/\//i.test(s.trim());

  const pick = (c: SongWebCandidate): void => {
    setTitle(c.title);
    setAuthor(c.author);
    setText(c.text);
    setFromWeb(true);
    setTab('paste');
  };

  const runUrl = (url: string): void => {
    const mySeq = ++searchSeq.current;
    setSearchState('loading');
    window.helm.songSources.fromUrl(url.trim()).then(
      (r) => {
        if (searchSeq.current !== mySeq) return;
        if ('candidate' in r) { pick(r.candidate); setSearchState('done'); }
        else setSearchState(r.error === 'network' ? 'error' : 'url-error');
      },
      () => { if (searchSeq.current === mySeq) setSearchState('error'); }
    );
  };

  const runSearch = (q: string): void => {
    const trimmed = q.trim();
    if (!trimmed) return;
    if (isUrl(trimmed)) { runUrl(trimmed); return; }
    const mySeq = ++searchSeq.current;
    setSearchState('loading');
    window.helm.songSources.search(trimmed).then(
      (r) => {
        if (searchSeq.current !== mySeq) return;
        if ('error' in r) { setSearchState('error'); return; }
        setResults(r.candidates);
        setHighlighted(0);
        setSearchState(r.candidates.length === 0 ? 'empty' : 'done');
      },
      () => { if (searchSeq.current === mySeq) setSearchState('error'); }
    );
  };

  const openSearchTab = (): void => {
    setTab('search');
    // Eager: arriving from the rail chip with a title in play, results should be waiting.
    if (searchState === 'idle' && query.trim() && !isUrl(query)) runSearch(query);
  };

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      if (searchState === 'done' && results[highlighted] && !isUrl(query)) pick(results[highlighted]);
      else runSearch(query);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlighted((h) => Math.min(h + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlighted((h) => Math.max(h - 1, 0));
    }
  };

  // A paste from SongSelect drops its licence footer and fills the empty title and author
  // fields from it, so neither the title nor the footer turns into a slide. Any other paste
  // goes through untouched.
  const onLyricsPaste = (e: ReactClipboardEvent<HTMLTextAreaElement>): void => {
    const parsed = parseSongSelectPaste(e.clipboardData.getData('text/plain'));
    if (!parsed) return;
    e.preventDefault();
    const el = e.currentTarget;
    const before = text.slice(0, el.selectionStart);
    const after = text.slice(el.selectionEnd);
    setText(before + parsed.text + after);
    if (parsed.title && !title.trim()) setTitle(parsed.title);
    if (parsed.author && !author.trim()) setAuthor(parsed.author);
    if (parsed.ccli) setCcli(parsed.ccli);
  };

  const save = (): void => {
    if (!canSave) return;
    setSaving(true);
    setSaveError(false);
    const done = (song: Song): void => {
      onClose();
      onSaved(song);
    };
    const fail = (): void => {
      // Keep the modal (and the user's text) intact; let them retry.
      setSaving(false);
      setSaveError(true);
    };
    if (editSong) {
      const input: UpdateSongInput = { title: title.trim() || 'Untitled Song', sections: splitToSlides(text) };
      if (author.trim()) input.author = author.trim();
      if (songKey.trim()) input.key = songKey.trim();
      window.helm.songs.update(editSong.id, input).then(done, fail);
      return;
    }
    const input: NewSongInput = { title: title.trim() || 'Untitled Song', text };
    if (author.trim()) input.author = author.trim();
    if (songKey.trim()) input.key = songKey.trim();
    if (fromWeb) input.source = 'web';
    if (ccli) input.ccli = ccli;
    window.helm.songs.add(input).then(done, fail);
  };

  const tabsWrapStyle = segWrapStyle(T);
  const qaTab = (active: boolean, disabled: boolean): CSSProperties => ({
    ...segBtnStyle(T, active),
    opacity: disabled ? 0.5 : 1,
    cursor: disabled ? 'not-allowed' : 'pointer'
  });
  const titleStyle: CSSProperties = {
    height: '44px',
    padding: '0 14px',
    background: T.inputBg,
    borderRadius: RADIUS.lg,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    fontSize: TYPE.title,
    fontWeight: 600,
    color: T.text
  };
  const textStyle: CSSProperties = {
    flex: 1,
    minWidth: 0,
    minHeight: '300px',
    padding: '14px',
    background: T.inputBg,
    borderRadius: RADIUS.lg,
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    fontSize: TYPE.lead,
    lineHeight: 1.55,
    color: T.text,
    resize: 'none',
    fontFamily: "'Hanken Grotesk', system-ui"
  };
  const previewPanelStyle: CSSProperties = { width: '320px', flexShrink: 0, display: 'flex', flexDirection: 'column', background: T.appBg };
  const cardStyle: CSSProperties = { background: T.panel2, borderRadius: RADIUS.lg, padding: '11px 13px', boxShadow: `inset 0 0 0 1px ${T.hairline}` };
  const cancelStyle = modalCancelStyle(T);
  const saveStyle = modalPrimaryStyle(T, canSave);

  return (
    <ModalShell onClose={onClose} width="860px" maxWidth="96vw" height="88vh">
      <div style={{ padding: '16px 22px 0', borderBottom: `1px solid ${T.hairline}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ fontWeight: 700, fontSize: TYPE.heading, flex: 1 }}>{editing ? 'Edit song' : 'Add a song'}</div>
          {!editing && (
            <div style={tabsWrapStyle}>
              <button style={qaTab(tab === 'search', false)} onClick={openSearchTab}>
                Search online
              </button>
              <button
                style={qaTab(tab === 'paste', false)}
                // Cancelling the request (seq bump) and cancelling its UI state are one
                // act: leaving 'loading' behind stranded the tab on "Searching…" forever,
                // since openSearchTab only re-runs from 'idle' (#32).
                onClick={() => { searchSeq.current++; setSearchState('idle'); setTab('paste'); }}
              >
                Paste lyrics
              </button>
            </div>
          )}
        </div>
        <div style={{ fontSize: TYPE.body, color: T.dim, margin: '6px 0 14px', lineHeight: 1.4 }}>
          {tab === 'search'
            ? 'Search the web for lyrics, or paste a lyrics-page URL. You review before anything is saved.'
            : 'Leave a blank line between each verse or chorus. Helm splits and labels them automatically.'}
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {tab === 'paste' ? (
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px', padding: '18px 20px', borderRight: `1px solid ${T.hairline}` }}>
            <div style={{ display: 'flex', gap: '10px' }}>
              <input
                style={{ ...titleStyle, flex: 3, minWidth: 0 }}
                autoFocus={!prefilled}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Song title"
              />
              <input
                style={{ ...titleStyle, flex: 2, minWidth: 0, fontWeight: 500 }}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Author (optional)"
              />
              {/* The key is picked, never typed free-form, so "capo 2 G" cannot reach the
                  leader view. The picker only fills the field; Save changes saves the song. */}
              <button
                style={{
                  ...titleStyle,
                  width: '90px',
                  flex: 'none',
                  fontWeight: 500,
                  color: songKey ? T.text : T.faint,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
                data-key-button
                aria-haspopup="dialog"
                aria-expanded={!!keyAnchor}
                onClick={(e) => {
                  const el = e.currentTarget;
                  setKeyAnchor((a) => (a ? null : el));
                }}
                title={songKey ? `Key ${songKey}. Click to change it` : 'The key the church plays it in (optional)'}
              >
                {songKey ? `Key ${songKey}` : 'Set key'}
              </button>
            </div>
            <textarea
              style={textStyle}
              autoFocus={prefilled}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={onLyricsPaste}
              placeholder={'Paste lyrics here…\n\nVerse 1\nLine one\nLine two\n\nChorus\nThe chorus'}
            />
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '10px', padding: '18px 20px', borderRight: `1px solid ${T.hairline}` }}>
            <input
              style={titleStyle}
              autoFocus
              value={query}
              onChange={(e) => { setQuery(e.target.value); setSearchState('idle'); }}
              onKeyDown={onSearchKey}
              placeholder="Search by title and artist, or paste a lyrics-page URL"
            />
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {searchState === 'loading' && <div style={{ fontSize: TYPE.body, color: T.dim, padding: '8px 2px' }}>Searching…</div>}
              {searchState === 'empty' && (
                <div style={{ fontSize: TYPE.body, color: T.dim, padding: '8px 2px' }}>No matches — paste lyrics or try a URL.</div>
              )}
              {searchState === 'url-error' && (
                <div style={{ fontSize: TYPE.body, color: T.live, padding: '8px 2px' }}>
                  Couldn&rsquo;t read lyrics from that page — copy them and use Paste lyrics.
                </div>
              )}
              {searchState === 'error' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 2px' }}>
                  <div style={{ fontSize: TYPE.body, color: T.live }}>Couldn&rsquo;t reach the lyrics service — try again.</div>
                  <button
                    style={{ height: '28px', padding: '0 12px', borderRadius: RADIUS.md, background: T.panel2, boxShadow: `inset 0 0 0 1px ${T.border}`, fontSize: TYPE.body, color: T.dim }}
                    onClick={() => runSearch(query)}
                  >
                    Retry
                  </button>
                </div>
              )}
              {(searchState === 'done' || searchState === 'idle') &&
                results.map((c, i) => (
                  <button
                    key={`${c.title}-${c.author}-${i}`}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: RADIUS.lg,
                      background: i === highlighted ? `${T.accent}22` : T.panel2,
                      boxShadow: `inset 0 0 0 1px ${i === highlighted ? T.accent : T.hairline}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '3px',
                    }}
                    onMouseEnter={() => setHighlighted(i)}
                    onClick={() => pick(c)}
                  >
                    <div style={{ fontSize: TYPE.lead, fontWeight: 600, color: T.text }}>{c.title}</div>
                    <div style={{ fontSize: TYPE.small, color: T.dim }}>
                      {c.author}
                      {c.album ? ` · ${c.album}` : ''}
                      {c.duration != null ? ` · ${fmtDur(c.duration)}` : ''}
                      {` · ${stanzaLabel(c.text)}`}
                    </div>
                  </button>
                ))}
            </div>
          </div>
        )}
        <div style={previewPanelStyle}>
          <div style={{ padding: '14px 18px 10px', fontSize: TYPE.small, letterSpacing: '0.06em', color: T.faint, fontWeight: 600 }}>
            PREVIEW · {slides.length} slides
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {slides.map((s, i) => (
              <div key={i} style={cardStyle}>
                <div style={{ fontFamily: MONO, fontSize: TYPE.caps, letterSpacing: '0.06em', color: T.accent, marginBottom: '6px' }}>
                  {s.label}
                </div>
                <div style={{ fontSize: TYPE.body, color: T.dim, lineHeight: 1.5, whiteSpace: 'pre-line' }}>{s.lines.join('\n')}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'center',
          gap: '10px',
          padding: '15px 22px',
          borderTop: `1px solid ${T.hairline}`
        }}
      >
        {saveError && <div style={{ fontSize: TYPE.body, color: T.live }}>Couldn&rsquo;t save — try again</div>}
        <button style={cancelStyle} onClick={onClose}>
          Cancel
        </button>
        <button style={saveStyle} onClick={save} disabled={!canSave}>
          {editing ? 'Save changes' : 'Add to library'}
        </button>
      </div>
      {keyAnchor && (
        <KeyPickerPopover
          anchor={keyAnchor}
          anchorToggles
          value={songKey}
          songTitle={title.trim()}
          onPick={(k) => setSongKey(k ?? '')}
          onClose={() => setKeyAnchor(null)}
        />
      )}
    </ModalShell>
  );
}
