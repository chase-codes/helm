import { TYPE, TYPE_PX } from './scale';
import { useLayoutEffect, useMemo, useRef, type CSSProperties, type JSX } from 'react';
import type { Theme } from '../../shared/theme';
import { railLabelStyle, railRowStyle, railTextStyle } from './railTint';
import { CuedBadge, LiveBadge } from './StateBadge';
import type { MessageParagraph } from '../../shared/types';
import { MONO } from '../shared/fonts';
import { railHint } from './railHints';
import { RailHint } from './RailHint';
import { paragraphScreens } from '../../shared/message/screens';
import { scrollRailRow } from './scrollRailRow';

export interface ParagraphRailProps {
  theme: Theme;
  dark: boolean;
  width: number;
  title: string;
  plannedCount: number;
  paragraphs: MessageParagraph[];
  cuedOrd: number;
  isLive: (ord: number) => boolean;
  plannedSet: Set<number>;
  selectedRange?: { from: number; to: number } | null;
  scrollRequest?: { ord: number; align: 'start' | 'nearest' } | null;
  onSelect: (ord: number, shift: boolean) => void;
  onActivate: (ord: number, shift: boolean) => void;
}

const HINT = railHint('paragraph', { range: 'select a range' });

/** Right rail for the Message track: one card per paragraph in the current tape,
 * tinted by planned/cued/live tier, click jumps `msgIdx` (MessageMode's cue effect
 * handles cueing/hot-updating live output). Mirrors ChapterRail's tap-to-navigate
 * shape (Lectern.pretty.html:416-439, styles 1159/1171-1175). */
export function ParagraphRail({
  theme: T,
  dark,
  width,
  title,
  plannedCount,
  paragraphs,
  cuedOrd,
  isLive,
  plannedSet,
  selectedRange,
  scrollRequest,
  onSelect,
  onActivate
}: ParagraphRailProps): JSX.Element {
  // How many screens each long paragraph goes up in, so the operator sees before cueing it
  // that Next will walk through it. Once per tape, not per render.
  const screenCounts = useMemo(() => paragraphs.map((p) => paragraphScreens(p.text).length), [paragraphs]);
  const panelStyle: CSSProperties = { width: `${width}px`, flexShrink: 0, background: T.panel, display: 'flex', flexDirection: 'column', minHeight: 0 };

  // Each jump has a fresh request, even a second click on the same schedule row.
  // A tape change can leave the list empty until its paragraphs arrive.
  const listRef = useRef<HTMLDivElement>(null);
  const consumed = useRef<ParagraphRailProps['scrollRequest']>(null);
  useLayoutEffect(() => {
    if (!scrollRequest || consumed.current === scrollRequest) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-ord="${scrollRequest.ord}"]`);
    if (!row) return;
    scrollRailRow(row, scrollRequest.align);
    consumed.current = scrollRequest;
  }, [scrollRequest, paragraphs]);

  const labelStyle = (cued: boolean, planned: boolean): CSSProperties =>
    railLabelStyle(T, T.message, cued || planned);
  const textStyle = (cued: boolean, planned: boolean): CSSProperties =>
    railTextStyle(T, { cued, planned, fontPx: TYPE_PX.small });

  return (
    <div style={panelStyle}>
      <div style={{ padding: '14px 15px 10px', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div title={HINT} style={{ fontSize: TYPE.meta, letterSpacing: '0.1em', color: T.faint, fontWeight: 600 }}>{title}</div>
          <div style={{ fontFamily: MONO, fontSize: TYPE.caps, color: T.message }}>{plannedCount ? `${plannedCount} planned` : 'none planned'}</div>
        </div>
        <RailHint theme={T} text={HINT} rows={paragraphs.length} style={{ marginTop: '6px' }} />
      </div>
      <div ref={listRef} style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 12px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {paragraphs.map((p, i) => {
          const planned = plannedSet.has(p.ord);
          const cued = p.ord === cuedOrd;
          const live = isLive(p.ord);
          const selected = !!selectedRange && p.ord >= selectedRange.from && p.ord <= selectedRange.to;
          return (
            <button
              key={p.ord}
              data-ord={p.ord}
              data-selected={selected}
              data-planned={planned}
              style={railRowStyle(T, T.message, dark, { live, cued, planned, selected })}
              onClick={(e) => onSelect(p.ord, e.shiftKey)}
              onDoubleClick={(e) => onActivate(p.ord, e.shiftKey)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                <div style={labelStyle(cued, planned || selected)}>
                  &para; {p.label}
                  {(screenCounts[i] ?? 1) > 1 && (
                    <span data-screen-count style={{ marginLeft: '8px', fontWeight: 500, color: T.faint }}>
                      {screenCounts[i]} screens
                    </span>
                  )}
                </div>
                {live ? <LiveBadge theme={T} /> : cued && <CuedBadge theme={T} />}
              </div>
              <div style={textStyle(cued, planned || selected)}>{p.text}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
