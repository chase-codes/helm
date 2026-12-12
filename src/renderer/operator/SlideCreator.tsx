import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type JSX } from 'react';
import { ThemeCtx } from './ThemeCtx';
import { ModalShell } from './ModalShell';
import { ListEmpty } from './ListEmpty';
import { SlideCanvas } from '../shared/SlideCanvas';
import { MONO } from '../shared/fonts';
import { IS_MAC } from '../../shared/hotkeys/match';
import { mediaSrc } from '../../shared/media/slides';
import {
  CANVAS_ACCENTS,
  CANVAS_PRESETS,
  STANDARD_STYLE,
  canMatch,
  createdBlocked,
  createdToSlide,
  styleFromItem
} from '../../shared/media/created';
import type { CreateSlideResult, CreatedSlide, CreatedSlideStyle, MediaItem } from '../../shared/types';

export interface SlideCreatorProps {
  /** The media library, for "Match a presentation". */
  items: MediaItem[];
  /** The item cued on the Slides track when the creator opened. A made presentation here
   * opens the creator matching it, ready to add the next slide to it. */
  selectedId?: string;
  /** After a slide is added: the page selects it. */
  onAdded: (res: CreateSlideResult) => void;
  /** Cancel, Escape and a click beside the creator. The page keeps a draft with something
   * typed in it behind a five-second Undo (rule 4), so this never asks. */
  onCancel: () => void;
  /** Mounted but not shown: a cancelled draft, kept for Undo. */
  hidden?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}

type StyleMode = 'standard' | 'match';

const SAVE_KEYS = IS_MAC ? '⌘↵' : 'Ctrl+Enter';

/** Slides track → + Add a slide. Write a title slide or a list on the left of the preview,
 * in Helm's standard look or in the look of a presentation already in the library. */
export function SlideCreator({ items, selectedId, onAdded, onCancel, hidden = false, onDirtyChange }: SlideCreatorProps): JSX.Element | null {
  const T = useContext(ThemeCtx);

  const matchable = useMemo(() => items.filter(canMatch), [items]);
  const opener = matchable.find((i) => i.id === selectedId) ?? null;
  const openedOnMade = opener?.type === 'created';

  const [mode, setMode] = useState<StyleMode>(openedOnMade ? 'match' : 'standard');
  const [presetId, setPresetId] = useState(
    STANDARD_STYLE.background.kind === 'preset' ? STANDARD_STYLE.background.id : 'helm'
  );
  const [matchId, setMatchId] = useState(opener?.id ?? matchable[0]?.id ?? '');
  const [page, setPage] = useState(0);
  const [dim, setDim] = useState(true);
  const [addToMatch, setAddToMatch] = useState(openedOnMade);
  const initialType = openedOnMade && opener ? styleFromItem(opener) : STANDARD_STYLE;
  const [accent, setAccent] = useState(initialType.accent);
  const [font, setFont] = useState(initialType.font);
  const [align, setAlign] = useState(initialType.align);

  const [layout, setLayout] = useState<CreatedSlide['layout']>('title');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [pointsText, setPointsText] = useState('');
  const [saving, setSaving] = useState(false);

  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const matched = matchable.find((i) => i.id === matchId) ?? null;
  const matchingMade = mode === 'match' && matched?.type === 'created';

  const pickMatch = (item: MediaItem): void => {
    setMatchId(item.id);
    setPage(0);
    if (item.type === 'created') {
      const st = styleFromItem(item);
      setAccent(st.accent);
      setFont(st.font);
      setAlign(st.align);
      setAddToMatch(true);
    } else {
      setAddToMatch(false);
    }
  };

  const style: CreatedSlideStyle = (() => {
    if (mode === 'standard' || !matched) {
      return { background: { kind: 'preset', id: presetId }, accent, font, align };
    }
    const bg = styleFromItem(matched, page).background;
    return {
      background: bg.kind === 'image' && matched.type !== 'created' ? { ...bg, dim } : bg,
      accent,
      font,
      align
    };
  })();

  const draft: CreatedSlide = {
    layout,
    title,
    subtitle: layout === 'title' ? subtitle : '',
    points: layout === 'list' ? pointsText.split('\n') : [],
    style
  };
  const blocked = createdBlocked(draft);
  const dirty = title.trim() !== '' || subtitle.trim() !== '' || pointsText.trim() !== '';
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const addTarget = matchingMade && addToMatch && matched ? matched : null;
  const addLabel = addTarget ? 'Add to presentation' : 'Add to library';

  const save = (): void => {
    if (blocked || saving) return;
    setSaving(true);
    void window.helm.media
      .createSlide({ itemId: addTarget?.id, title: title.trim(), slide: draft })
      .then((res) => {
        setSaving(false);
        onAdded(res);
      })
      .catch((err: unknown) => {
        setSaving(false);
        console.error(err);
      });
  };

  // Mod+Enter adds from anywhere in the creator (the items box needs plain Enter for its
  // new lines); plain Enter in the one-line title adds too. Heard on the document, like
  // PreCardEditor, so it works after a click drops focus to the body.
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      save();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (hidden) return null;

  const sectionLabel: CSSProperties = { fontSize: '10px', letterSpacing: '0.1em', color: T.faint, fontWeight: 600, marginBottom: '7px' };
  const tabStyle = (active: boolean): CSSProperties => ({
    flex: 1,
    height: '32px',
    borderRadius: '8px',
    fontSize: '12.5px',
    fontWeight: active ? 700 : 600,
    color: active ? T.accentInk : T.dim,
    background: active ? T.accent : T.panel2,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    whiteSpace: 'nowrap'
  });
  const pillsWrap: CSSProperties = { display: 'flex', gap: '4px', background: T.panel2, padding: '4px', borderRadius: '10px' };
  const pill = (active: boolean): CSSProperties => ({
    flex: 1,
    height: '28px',
    padding: '0 12px',
    borderRadius: '7px',
    fontSize: '12px',
    fontWeight: active ? 700 : 600,
    color: active ? T.accentInk : T.dim,
    background: active ? T.accent : 'transparent',
    whiteSpace: 'nowrap'
  });
  const ring = (on: boolean): string => (on ? `0 0 0 2px ${T.accent}` : `inset 0 0 0 1px ${T.border}`);
  const swatch = (bg: string, on: boolean): CSSProperties => ({
    width: '52px',
    height: '30px',
    borderRadius: '7px',
    background: bg,
    boxShadow: ring(on),
    flexShrink: 0
  });
  const dot = (color: string, on: boolean): CSSProperties => ({
    width: '26px',
    height: '26px',
    borderRadius: '50%',
    background: color,
    boxShadow: ring(on),
    flexShrink: 0
  });
  const inputStyle: CSSProperties = {
    width: '100%',
    height: '38px',
    padding: '0 12px',
    background: T.inputBg,
    borderRadius: '9px',
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    fontSize: '13.5px',
    flexShrink: 0
  };
  const areaStyle: CSSProperties = {
    ...inputStyle,
    height: 'auto',
    flex: 1,
    minHeight: '72px',
    padding: '10px 12px',
    lineHeight: 1.55,
    resize: 'none'
  };
  const matchRow = (on: boolean): CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: '9px',
    width: '100%',
    padding: '5px 6px',
    borderRadius: '9px',
    background: on ? T.selBg : 'transparent',
    boxShadow: on ? `inset 0 0 0 1px ${T.accent}66` : 'none',
    textAlign: 'left'
  });
  const thumb = (on: boolean, w: number): CSSProperties => ({
    width: `${w}px`,
    aspectRatio: '16/9',
    borderRadius: '5px',
    overflow: 'hidden',
    position: 'relative',
    flexShrink: 0,
    boxShadow: ring(on)
  });
  const column: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '16px' };
  const cancelBtn: CSSProperties = {
    height: '46px',
    padding: '0 14px',
    borderRadius: '11px',
    background: 'transparent',
    boxShadow: `inset 0 0 0 1px ${T.border}`,
    fontSize: '13px',
    fontWeight: 600,
    color: T.dim
  };
  const primaryBtn: CSSProperties = {
    height: '46px',
    padding: '0 22px',
    borderRadius: '11px',
    background: blocked ? T.panel2 : T.accent,
    color: blocked ? T.faint : T.accentInk,
    boxShadow: blocked ? `inset 0 0 0 1px ${T.border}` : 'none',
    fontSize: '14.5px',
    fontWeight: 700,
    whiteSpace: 'nowrap'
  };

  const preview = createdToSlide(draft, mediaSrc);

  const background =
    mode === 'standard' ? (
      <div>
        <div style={sectionLabel}>BACKGROUND</div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {CANVAS_PRESETS.map((p) => (
            <button
              key={p.id}
              title={p.label}
              aria-label={`${p.label} background`}
              aria-pressed={p.id === presetId}
              style={swatch(p.bg, p.id === presetId)}
              onClick={() => setPresetId(p.id)}
            />
          ))}
        </div>
      </div>
    ) : matchable.length === 0 ? (
      <ListEmpty>
        Nothing to match yet. Bring a presentation in with <b>+ Import</b>, or add a slide in the standard style first.
      </ListEmpty>
    ) : (
      <>
        <div style={{ minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={sectionLabel}>PRESENTATION</div>
          <div style={{ maxHeight: '172px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {matchable.map((item) => (
              <button key={item.id} style={matchRow(item.id === matchId)} onClick={() => pickMatch(item)} data-match-id={item.id}>
                <div style={thumb(false, 54)}>
                  <SlideCanvas slide={slidesOf0(item)} fill />
                </div>
                <div style={{ flex: 1, minWidth: 0, fontSize: '12.5px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {item.title}
                </div>
              </button>
            ))}
          </div>
        </div>
        {matched?.type === 'deck' && matched.slides.length > 1 && (
          <div>
            <div style={sectionLabel}>BACKGROUND PAGE</div>
            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
              {matched.slides.map((rel, i) => (
                <button key={rel} title={`Slide ${i + 1}`} aria-label={`Slide ${i + 1}`} style={thumb(i === page, 72)} onClick={() => setPage(i)}>
                  <img src={mediaSrc(rel)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                </button>
              ))}
            </div>
          </div>
        )}
        {matched && matched.type !== 'created' && (
          <div style={pillsWrap}>
            <button style={pill(dim)} onClick={() => setDim(true)}>Darken picture</button>
            <button style={pill(!dim)} onClick={() => setDim(false)}>As it is</button>
          </div>
        )}
        {matchingMade && matched && (
          <div>
            <div style={sectionLabel}>ADD TO</div>
            <div style={pillsWrap}>
              <button style={{ ...pill(addToMatch), minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }} onClick={() => setAddToMatch(true)} title={matched.title}>
                {matched.title}
              </button>
              <button style={pill(!addToMatch)} onClick={() => setAddToMatch(false)}>New presentation</button>
            </div>
          </div>
        )}
      </>
    );

  return (
    // A fixed frame (rule 5): switching style mode or layout never resizes the creator.
    <ModalShell onClose={onCancel} width="100%" maxWidth="940px" height="660px" maxHeight="90vh">
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '20px 24px 0', flexShrink: 0 }}>
          <div style={{ fontWeight: 700, fontSize: '18px' }}>Add a slide</div>
        </div>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: '22px', padding: '16px 24px 18px' }}>
          <div style={{ ...column, overflowY: 'auto', padding: '3px' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button style={tabStyle(mode === 'standard')} onClick={() => setMode('standard')}>
                Standard style
              </button>
              <button style={tabStyle(mode === 'match')} onClick={() => setMode('match')}>
                Match a presentation
              </button>
            </div>
            {background}
            <div>
              <div style={sectionLabel}>ACCENT</div>
              <div style={{ display: 'flex', gap: '10px' }}>
                {CANVAS_ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    title={a.label}
                    aria-label={`${a.label} accent`}
                    aria-pressed={a.color === accent}
                    style={dot(a.color, a.color === accent)}
                    onClick={() => setAccent(a.color)}
                  />
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '12px' }}>
              <div style={{ flex: 1 }}>
                <div style={sectionLabel}>TITLE FONT</div>
                <div style={pillsWrap}>
                  <button style={pill(font === 'sans')} onClick={() => setFont('sans')}>Sans</button>
                  <button style={{ ...pill(font === 'serif'), fontFamily: "'Newsreader', Georgia, serif" }} onClick={() => setFont('serif')}>Serif</button>
                </div>
              </div>
              <div style={{ flex: 1 }}>
                <div style={sectionLabel}>ALIGN</div>
                <div style={pillsWrap}>
                  <button style={pill(align === 'center')} onClick={() => setAlign('center')}>Center</button>
                  <button style={pill(align === 'left')} onClick={() => setAlign('left')}>Left</button>
                </div>
              </div>
            </div>
          </div>

          <div style={column}>
            <div style={pillsWrap}>
              <button style={pill(layout === 'title')} onClick={() => setLayout('title')}>Title</button>
              <button style={pill(layout === 'list')} onClick={() => setLayout('list')}>List</button>
            </div>
            <div>
              <div style={sectionLabel}>TITLE</div>
              <div data-field style={{ borderRadius: '9px' }}>
                <input
                  ref={titleRef}
                  aria-label="Title"
                  style={inputStyle}
                  value={title}
                  placeholder={layout === 'list' ? 'Sermon points' : 'Grace that is greater'}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                      e.preventDefault();
                      save();
                    }
                  }}
                />
              </div>
            </div>
            {layout === 'title' ? (
              <div>
                <div style={sectionLabel}>SUBTITLE</div>
                <input
                  aria-label="Subtitle"
                  style={inputStyle}
                  value={subtitle}
                  placeholder="Optional"
                  onChange={(e) => setSubtitle(e.target.value)}
                />
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                <div style={sectionLabel}>ITEMS · ONE PER LINE</div>
                <textarea
                  aria-label="Items"
                  style={areaStyle}
                  value={pointsText}
                  onChange={(e) => setPointsText(e.target.value)}
                />
              </div>
            )}
            <div style={{ marginTop: 'auto' }}>
              <div style={{ ...sectionLabel, display: 'flex', justifyContent: 'space-between' }}>
                <span>PREVIEW</span>
                <span style={{ fontFamily: MONO, letterSpacing: 0 }}>{addTarget ? `→ ${addTarget.title}` : 'New presentation'}</span>
              </div>
              <div style={{ borderRadius: '10px', overflow: 'hidden', boxShadow: `inset 0 0 0 1px ${T.border}` }} data-testid="slide-creator-preview">
                <SlideCanvas slide={preview} />
              </div>
            </div>
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            gap: '10px',
            alignItems: 'center',
            padding: '14px 24px',
            flexShrink: 0,
            borderTop: `1px solid ${T.hairline}`
          }}
        >
          <div style={{ flex: 1 }} />
          <button style={cancelBtn} onClick={onCancel}>
            Cancel
          </button>
          <button
            style={primaryBtn}
            onClick={save}
            disabled={blocked !== null}
            title={blocked ?? `${addLabel} (${SAVE_KEYS})`}
            data-save
          >
            {addLabel}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

/** A library item's first slide, for the match list's thumbnails. */
function slidesOf0(item: MediaItem): ReturnType<typeof createdToSlide> {
  if (item.type === 'created') {
    const list = item.created ?? [];
    return list.length ? createdToSlide(list[list.length - 1], mediaSrc) : { kind: 'logo' };
  }
  const rel = item.type === 'deck' ? item.slides[0] : item.filePath;
  return { kind: 'image', src: rel ? mediaSrc(rel) : '' };
}
