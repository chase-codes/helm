import { RADIUS } from './scale';
import type { CSSProperties, JSX, ReactNode } from 'react';
import type { Slide } from '../../shared/types';
import { SlideCanvas } from '../shared/SlideCanvas';

/** The preview's width: the largest 16:9 rectangle that fits its stage in BOTH dimensions
 * (#56): full width in a wide pane, clamped by the stage's height (100cqh resolves against
 * `stageStyle`'s containerType) in a short one. Named and exported because jsdom can't hold
 * it (cssstyle drops declarations with container-query units), so the tests pin the
 * formula here instead of through the DOM. */
export const SLIDE_HERO_WIDTH = 'min(100%, calc(100cqh * 16 / 9))';

// The stage is the size container the box's cqh width resolves against. A preview never
// scrolls: it shrinks to fit instead (#56). Margin, not padding, so 100cqh is the room the
// slide really has.
const stageStyle: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, margin: '14px', display: 'flex', overflow: 'hidden', containerType: 'size' };
const boxStyle: CSSProperties = {
  margin: 'auto',
  width: SLIDE_HERO_WIDTH,
  aspectRatio: '16/9',
  borderRadius: RADIUS.lg,
  overflow: 'hidden',
  position: 'relative',
  boxShadow: '0 10px 30px rgba(0,0,0,.28)'
};

export interface SlideHeroProps {
  /** The slide Go live would put up, drawn as the audience will see it (Screen look
   * included). Nothing cued draws an empty stage. */
  slide?: Slide | null;
  /** Replaces the canvas: a synced video, for a video item. */
  media?: ReactNode;
  testId?: string;
}

/** The preview on every page: the real slide, as large as the hero card allows, in one
 * frame. It sits inside a card styled by `heroCardStyle`. */
export function SlideHero({ slide, media, testId }: SlideHeroProps): JSX.Element {
  return (
    <div style={stageStyle} data-slide-stage data-testid={testId}>
      {(media || slide) && (
        <div style={boxStyle} data-slide-box>
          {media ?? (slide && <SlideCanvas slide={slide} variant="audience" fill />)}
        </div>
      )}
    </div>
  );
}

/** A small copy of the slide for a hero that is a working surface (Message's sentence
 * picker): fixed width, so it never moves the words beside it. */
export function SlideThumb({ slide, width = 144 }: { slide: Slide; width?: number }): JSX.Element {
  return (
    <div
      data-slide-thumb
      style={{ width: `${width}px`, flexShrink: 0, aspectRatio: '16/9', borderRadius: RADIUS.sm, overflow: 'hidden', position: 'relative', boxShadow: '0 4px 14px rgba(0,0,0,.28)' }}
    >
      <SlideCanvas slide={slide} variant="audience" fill />
    </div>
  );
}
