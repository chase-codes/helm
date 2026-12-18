import { TYPE } from './scale';
import type { CSSProperties, JSX, ReactNode } from 'react';
import type { Theme } from '../../shared/theme';
import type { ScreenStatus } from '../../shared/presentation/screenOwner';
import { MONO } from '../shared/fonts';
import { screenToneColor, statusChipStyle, statusDotStyle } from './transport';

export interface PageHeaderRowProps {
  theme: Theme;
  /** What is cued: the song, the reference, the tape, the presentation, the card. */
  title: string;
  /** The quiet line about it: author and key, translation, tape number, slide count. */
  meta?: ReactNode;
  /** A state badge beside the title (Pre-service's CUED). */
  badge?: ReactNode;
  /** From `screenStatus()`: the chip's words and tone. */
  status: ScreenStatus;
}

const clip: CSSProperties = { minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
const rowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '14px', flexShrink: 0 };
const titleStyle: CSSProperties = { ...clip, fontWeight: 800, fontSize: TYPE.display, letterSpacing: '-0.015em', lineHeight: 1.2 };

/** The first row of every page's centre pane (docs/ux-grammar.md, rule 1): what is cued on
 *  the left, the status chip on the right. Both lines keep their height when there is
 *  nothing to name, and their text clips, so the chip and everything under the row hold
 *  still (rules 2 and 5). */
export function PageHeaderRow({ theme: T, title, meta, badge, status }: PageHeaderRowProps): JSX.Element {
  const color = screenToneColor(T, status.tone);
  const metaStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    height: '22px',
    marginTop: '2px',
    fontSize: TYPE.body,
    color: T.dim,
    minWidth: 0,
    whiteSpace: 'nowrap'
  };
  return (
    <div style={rowStyle} data-page-header>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          {/* A no-break space holds the line's height while nothing is cued. */}
          <span style={titleStyle} data-page-title title={title || undefined}>
            {title || '\u00A0'}
          </span>
          {badge}
        </div>
        <div style={metaStyle} data-hero-meta>
          {typeof meta === 'string' ? <span style={clip}>{meta}</span> : meta}
        </div>
      </div>
      <div style={{ ...statusChipStyle(color), flexShrink: 0 }} data-status-chip>
        <span style={statusDotStyle(color, status.tone === 'live')} />
        <span style={{ fontFamily: MONO, fontSize: TYPE.small, letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>{status.text}</span>
      </div>
    </div>
  );
}
