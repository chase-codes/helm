import { useContext, useRef, type CSSProperties, type JSX } from 'react';
import type { Slide, OutputVariant } from '../../shared/types';
import { bandCandidates } from '../../shared/slides/fitText';
import { CANVAS_GOLD } from '../../shared/slideAccents';
import { LOGO_TITLE } from '../../shared/presentation/core';
import { fitSizeScaled, fitSizeValue, useFitText } from './useFitText';
import { MONO, SANS } from './fonts';
import { ScreenLookCtx } from './ScreenLookCtx';
import { mediaSrc } from '../../shared/media/slides';
import {
  LOOK_ACCENTS,
  LOOK_BACKGROUNDS,
  LOOK_PICTURE,
  LOOK_TEXT_COLORS,
  isHelmLook,
  lookFontStack,
  type ScreenLook
} from '../../shared/screenLook';

// Auto-fit bands, in cqmin. Scripture sits slightly under lyrics: it is serif body text
// and usually longer. Both lost the px ceilings that made scripture render at 55% of
// lyrics on a 1080p projector (BUG-007).
//
// Hoisted to module scope so their array identity is stable across renders. `fitBand`
// (one of these, or null) sits in useFitText's deps array, compared with Object.is — a
// fresh array from calling bandCandidates() inside the component body would make every
// render look "changed" and re-run the effect (tear down/recreate the ResizeObserver,
// force a synchronous re-measure) even when nothing fit-relevant changed, e.g. once a
// second from the stage variant's ticking clock prop.
// Exported: the leader hero fits the same nowrap lyric lines and must not drift onto a
// stale copy of this band (see LeaderView).
export const LYRICS_BAND = bandCandidates(10.5, 3.5);
// Scripture's floor sits at 1.5, not 3: versions stack vertically, so two long verses
// need roughly double the height the old side-by-side layout did, and fitFontSize
// degrades to the smallest candidate when nothing fits — with a 3cqmin floor the walk
// gave up and the slide clipped (no scrolling exists on the output) in any
// narrower-than-16:9 window. The walk is descending and stops at the first fit, so the
// extra candidates cost nothing unless the content actually needs them. Exported for
// the test that pins the floor.
export const SCRIPTURE_BAND = bandCandidates(10, 1.5);
// Title/list slides fit as one block — title, subtitle, and points — because a three-item
// list and a nine-item list genuinely want different sizes (#49; same defect class as
// BUG-007: the old static clamp's 28px bullet ceiling made announcements *relatively
// smaller the better the projector*). The ceiling is the 9.2cqmin design size: fitting
// shrinks a crowded slide, it never balloons a short one past the design. The 2.2cqmin
// floor (a whole number of 0.25 steps below 9.2) is the degrade case for a very long
// list — the output has no scrolling, so the walk must be able to keep shrinking until
// the slide fits.
export const TITLE_BAND = bandCandidates(9.2, 2.2);
// List slides (title + points) speak the scripture slide's grammar: the title is fixed
// chrome — a small accent eyebrow, like the scripture ref — and the POINTS are the fitted
// base. The old arrangement inverted the hierarchy: the label ("Announcements") was the
// biggest thing on the slide while the items people actually read sat at 0.37× that size,
// ~37px on 1080p even after #49 removed the px ceiling. 6.4cqmin is the design size for a
// three-item list; the 2.15cqmin floor (a whole number of 0.25 steps below 6.4) is the
// degrade case for a very long one (no scrolling exists on the output, so the walk must
// be able to keep shrinking).
export const LIST_BAND = bandCandidates(6.4, 2.15);
// Quotes fit too: a sermon paragraph runs from one line to a few hundred words, and the
// old static clamp (5.4cqmin, capped at 52px) clipped a long one, since the output has no
// scrolling, while its px ceiling kept a short one small on a large projector (BUG-007's
// class). The 7.4cqmin ceiling is for a part of a quote, a sentence or two that should
// fill the screen as a scripture verse does; a whole paragraph settles lower, and the
// 1.4cqmin floor (a whole number of 0.25 steps below the ceiling) is the degrade case for
// a very long one.
export const QUOTE_BAND = bandCandidates(7.4, 1.4);

// Static style layer, hoisted to module scope: SlideCanvas re-renders once per second on
// the stage variant (the ticking clock prop) and is instanced across every preview pane,
// so every object here would otherwise be reallocated and re-diffed per render. Only
// styles that read props or derived locals (accent, listMode, bg, fill) stay in the body.

const contentStyle: CSSProperties = {
  position: 'relative',
  zIndex: 2,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '1.5cqmin',
  width: '100%',
  padding: '7cqmin',
  boxSizing: 'border-box',
  textAlign: 'center'
};
// A made slide's left-aligned block (Slides → + Add a slide): same box, text to the left.
const contentLeftStyle: CSSProperties = { ...contentStyle, alignItems: 'flex-start', textAlign: 'left' };
// A made slide's picture background: fills the frame under the text; the scrim keeps
// white text readable over a busy deck page.
const bgImageStyle: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 0 };
const bgDimStyle: CSSProperties = { position: 'absolute', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 1 };
const lineStyle: CSSProperties = {
  fontWeight: 700,
  fontSize: `max(11px, ${fitSizeValue('7.4cqmin')})`,
  lineHeight: 1.16,
  letterSpacing: '-0.015em',
  color: '#fff',
  textShadow: '0 2px 22px rgba(0,0,0,.55)',
  // No maxWidth here: with nowrap, a capped line box overflows to the right only, pushing
  // long lines off-center where the fitter can't see it. contentStyle's padding is the margin.
  whiteSpace: 'nowrap'
};
const scriptureWrap: CSSProperties = {
  position: 'relative',
  zIndex: 2,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '4cqmin',
  width: '100%',
  // Tighter side padding than the 6cqmin this launched with: stacked versions live or
  // die by line length — every cqmin of margin costs wrapped lines, which costs font
  // size. 3.5cqmin keeps a visible safe area (projectors overscan) without starving
  // the text run; columnStyle's 94% cap provides the rest of the breathing room.
  padding: '5cqmin 3.5cqmin',
  boxSizing: 'border-box'
};
// Versions stack vertically (never side by side): two columns sharing the width were
// too cramped to read from the congregation — each version gets the full slide width.
const colsStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '4cqmin',
  width: '100%',
  justifyContent: 'center',
  alignItems: 'center'
};
const columnStyle: CSSProperties = {
  width: '100%',
  maxWidth: '94%',
  display: 'flex',
  flexDirection: 'column',
  gap: '1.8cqmin',
  textAlign: 'center'
};
const versionStyle: CSSProperties = {
  fontFamily: "'JetBrains Mono', monospace",
  // Unlike the ref, this scales with the fitted verse size (0.47x, its original
  // proportion against the 4.7cqmin verse): it is part of each verse block, not
  // slide chrome, so it shrinks with the text it labels. No ceiling (BUG-007).
  fontSize: fitSizeScaled(7, '4.7cqmin', 0.47),
  letterSpacing: '0.16em',
  color: 'rgba(255,255,255,.4)'
};
const verseTextStyle: CSSProperties = {
  fontFamily: "'Newsreader', Georgia, serif",
  fontSize: `max(10px, ${fitSizeValue('4.7cqmin')})`,
  lineHeight: 1.36,
  color: '#f3efe6',
  fontWeight: 400
};
const quoteTextStyle: CSSProperties = {
  fontFamily: "'Newsreader', Georgia, serif",
  fontStyle: 'normal',
  fontWeight: 400,
  // 6px floor: low enough that the operator's small previews still shrink with the fit
  // instead of pinning every candidate to the same size and clipping.
  fontSize: `max(6px, ${fitSizeValue('5.4cqmin')})`,
  lineHeight: 1.34,
  color: '#f2eee5',
  maxWidth: '88%',
  textWrap: 'balance'
};
// Keep the reference quiet even when a whole paragraph makes the fitter shrink the text.
const quoteSourceStyle: CSSProperties = {
  fontFamily: SANS,
  fontSize: `min(2.1cqmin, calc(${fitSizeValue('5.4cqmin')} * 0.5))`,
  lineHeight: 1.3,
  opacity: 0.8,
  marginTop: '2cqmin',
  overflowWrap: 'anywhere'
};
const pointsWrap: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  // The wrap carries the fitted size so the em-based gap and dot metrics below scale
  // with the text they space — one knob for the fitter to turn.
  fontSize: `max(9px, ${fitSizeValue('6.4cqmin')})`,
  gap: '0.4em',
  marginTop: '3.2cqmin',
  alignItems: 'flex-start'
};
const pointStyle: CSSProperties = {
  display: 'flex',
  // flex-start, not center: a wrapped item must hang under its own first line with the
  // dot pinned beside that line — centered, the dot floated between the lines.
  alignItems: 'flex-start',
  gap: '0.55em',
  fontWeight: 600,
  // The points are the fitted base — the congregation reads these, not the label (#49
  // removed the px ceiling; this removes the 0.37× title ratio that kept them small).
  fontSize: `max(9px, ${fitSizeValue('6.4cqmin')})`,
  lineHeight: 1.22,
  letterSpacing: '-0.01em',
  color: '#f2efe8',
  textAlign: 'left',
  textShadow: '0 2px 22px rgba(0,0,0,.55)'
};
// A list card's shape (sections, sub-items, gaps). Everything is in em of the fitted item
// size, so a shaped list shrinks and grows as one block, the same as a plain one.
const listSectionStyle: CSSProperties = {
  fontFamily: MONO,
  fontWeight: 600,
  fontSize: '0.5em',
  lineHeight: 1.3,
  letterSpacing: '0.18em',
  textTransform: 'uppercase',
  textAlign: 'left',
  textShadow: '0 2px 22px rgba(0,0,0,.55)'
};
const listSubStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: '0.6em',
  // Hangs under the item's words, past its dot.
  marginLeft: '1.05em',
  marginTop: '-0.12em',
  fontWeight: 500,
  fontSize: '0.74em',
  lineHeight: 1.25,
  color: 'rgba(242,239,232,.74)',
  textAlign: 'left',
  textShadow: '0 2px 22px rgba(0,0,0,.55)'
};
const listSubDashStyle: CSSProperties = {
  width: '0.5em',
  height: '0.07em',
  minHeight: '1px',
  // The sub-item's own colour, a shade lighter: it follows the screen look's text colour.
  background: 'currentColor',
  opacity: 0.6,
  display: 'inline-block',
  flexShrink: 0,
  marginTop: '0.6em'
};
const listGapStyle: CSSProperties = { height: '0.35em', flexShrink: 0 };
const clockStyle: CSSProperties = {
  position: 'absolute',
  top: '4cqmin',
  right: '5cqmin',
  zIndex: 5,
  fontFamily: MONO,
  fontSize: 'clamp(8px,3.4cqmin,24px)',
  color: 'rgba(255,255,255,.5)',
  fontVariantNumeric: 'tabular-nums'
};
const nextStyle: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 5,
  padding: '2.6cqmin 5cqmin',
  background: 'linear-gradient(0deg, rgba(0,0,0,.62), transparent)',
  display: 'flex',
  alignItems: 'center',
  gap: '2.4cqmin'
};
const nextTextStyle: CSSProperties = {
  fontSize: 'clamp(8px,3cqmin,20px)',
  color: 'rgba(255,255,255,.72)',
  fontWeight: 500,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis'
};
const labelStyle: CSSProperties = {
  position: 'absolute',
  top: '4cqmin',
  left: '5cqmin',
  zIndex: 5,
  fontFamily: MONO,
  fontSize: 'clamp(7px,2.7cqmin,15px)',
  letterSpacing: '0.16em',
  textTransform: 'uppercase',
  color: 'rgba(255,255,255,.38)'
};
const audienceLabelStyle: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: '3.2cqmin',
  zIndex: 5,
  textAlign: 'center',
  fontFamily: MONO,
  fontSize: 'clamp(7px,2.2cqmin,14px)',
  letterSpacing: '0.16em',
  textTransform: 'uppercase',
  color: 'rgba(255,255,255,.34)'
};
// The song key, for the band reading the audience screen: its own mark in the bottom-right
// corner, out of the congregation's reading path (lyrics are centered, the section label is
// bottom-center). Quiet — no chip, no border, no fill, translucent — but sized off the
// canvas so it carries to the stage instead of capping at the section label's 14px. Sits
// inside the lyrics' 7cqmin padding band so it never overlaps a line, and is absolutely
// placed so a key appearing or changing moves nothing (ux-grammar rule 5).
const audienceKeyStyle: CSSProperties = {
  position: 'absolute',
  right: '4.5cqmin',
  bottom: '2.6cqmin',
  zIndex: 5,
  display: 'flex',
  alignItems: 'baseline',
  gap: '0.9cqmin',
  maxWidth: '24%',
  overflow: 'hidden',
  whiteSpace: 'nowrap',
  fontFamily: MONO,
  textShadow: '0 1px 10px rgba(0,0,0,.6)'
};
const audienceKeyWordStyle: CSSProperties = {
  fontSize: 'max(7px, 1.9cqmin)',
  letterSpacing: '0.16em',
  textTransform: 'uppercase',
  color: 'rgba(255,255,255,.34)'
};
const audienceKeyValueStyle: CSSProperties = {
  fontSize: 'max(10px, 3.3cqmin)',
  fontWeight: 600,
  color: 'rgba(255,255,255,.56)',
  overflow: 'hidden',
  textOverflow: 'ellipsis'
};
const ltBarStyle: CSSProperties = {
  position: 'absolute',
  left: '5%',
  right: '5%',
  bottom: '9%',
  zIndex: 6,
  display: 'flex',
  alignItems: 'stretch',
  gap: '12px',
  background: 'rgba(9,11,15,.74)',
  backdropFilter: 'blur(10px)',
  borderRadius: '6px',
  padding: '10px 14px',
  boxShadow: '0 8px 30px rgba(0,0,0,.4)'
};
const ltPrimaryStyle: CSSProperties = {
  fontWeight: 700,
  fontSize: 'clamp(11px,4.4cqmin,18px)',
  color: '#fff',
  lineHeight: 1.2
};
const blankLogoStyle: CSSProperties = {
  fontWeight: 800,
  fontSize: 'clamp(14px,7cqmin,60px)',
  letterSpacing: '0.12em',
  color: 'rgba(255,255,255,.92)'
};
const blankPlaceholderStyle: CSSProperties = {
  color: 'rgba(255,255,255,.22)',
  fontFamily: MONO,
  fontSize: 'clamp(8px,2.6cqmin,15px)',
  letterSpacing: '0.22em',
  textTransform: 'uppercase'
};
const backPlateLtStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'repeating-linear-gradient(135deg,#14161b,#14161b 14px,#181b21 14px,#181b21 28px)'
};
const backPlateBaseStyle: CSSProperties = { position: 'absolute', inset: 0 };

// The screen look (Settings → Screen look) as a layer over the static styles above: the
// same hoisted objects with the chosen face and colour swapped in. Built once per look and
// cached on the look object, whose identity only changes when the operator changes a
// setting, so the once-a-second stage re-render still allocates nothing. Helm's own look
// resolves to null and every site falls through to the untouched base style.
interface LookLayer {
  /** Root background; black under a picture so the slide stays opaque for the fade. */
  bg: string | null;
  image: string | null;
  dim: boolean;
  accent: string | null;
  songFamily: string;
  scriptureFamily: string;
  ink: string | null;
  line: CSSProperties;
  verseText: CSSProperties;
  version: CSSProperties;
  quoteText: CSSProperties;
  point: CSSProperties;
}
// Scripture and quotes carry no shadow on Helm's gradients; over a picture they need the
// lyric line's, or light text is lost on a bright patch.
const PICTURE_SHADOW = '0 2px 22px rgba(0,0,0,.55)';
const lookCache = new WeakMap<ScreenLook, LookLayer | null>();
function lookLayer(look: ScreenLook): LookLayer | null {
  const hit = lookCache.get(look);
  if (hit !== undefined) return hit;
  let layer: LookLayer | null = null;
  if (!isHelmLook(look)) {
    const picture = look.background === LOOK_PICTURE && look.picture ? mediaSrc(look.picture) : null;
    const ink = LOOK_TEXT_COLORS.find((c) => c.id === look.text)?.color ?? null;
    const songFamily = lookFontStack(look.songFont);
    const scriptureFamily = lookFontStack(look.scriptureFont);
    const inked = ink ? { color: ink } : null;
    const shadowed = picture ? { textShadow: PICTURE_SHADOW } : null;
    layer = {
      bg: picture ? '#000' : (LOOK_BACKGROUNDS.find((b) => b.id === look.background)?.bg ?? null),
      image: picture,
      dim: look.pictureDim,
      accent: LOOK_ACCENTS.find((c) => c.id === look.accent)?.color ?? null,
      songFamily,
      scriptureFamily,
      ink,
      line: { ...lineStyle, ...inked },
      verseText: { ...verseTextStyle, fontFamily: scriptureFamily, ...inked, ...shadowed },
      // The version label is the verse's own colour at the base style's 40%.
      version: ink ? { ...versionStyle, color: `color-mix(in srgb, ${ink} 40%, transparent)` } : versionStyle,
      quoteText: { ...quoteTextStyle, fontFamily: scriptureFamily, ...inked, ...shadowed },
      point: { ...pointStyle, ...inked }
    };
  }
  lookCache.set(look, layer);
  return layer;
}
// The kinds the look dresses. Pictures, videos and the logo and blank screens are not
// text slides; a livestream lower third has its own plate.
const LOOK_KINDS = new Set(['lyrics', 'scripture', 'quote', 'title', 'sermon']);

export interface SlideCanvasProps {
  slide: Slide;
  variant?: OutputVariant;
  clock?: string;
  next?: string;
  title?: string;
  fill?: boolean;
}

export function SlideCanvas({
  slide: s,
  variant = 'audience',
  clock,
  next,
  title,
  fill = false
}: SlideCanvasProps): JSX.Element {
  const kind = s.kind || 'blank';
  const isLT = variant === 'livestream';
  const isStage = variant === 'stage';
  const isMain = variant === 'main';
  // A slide that brings its own background (one made in Helm) keeps its whole own look.
  const screenLook = useContext(ScreenLookCtx);
  const L = !isLT && !s.bg && !s.bgSrc && LOOK_KINDS.has(kind) ? lookLayer(screenLook) : null;
  const accent = L?.accent || s.accent || CANVAS_GOLD;

  const rootRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);

  let bg = s.bg;
  if (!bg) {
    if (kind === 'quote') bg = 'radial-gradient(135% 135% at 50% 0%, #1c1925 0%, #08070b 72%)';
    else if (kind === 'title' || kind === 'sermon')
      bg = 'radial-gradient(140% 130% at 0% 0%, #20283a 0%, #08090d 70%)';
    else bg = 'radial-gradient(135% 125% at 50% -10%, #181d28 0%, #08090c 74%)';
  }
  if (L?.bg) bg = L.bg;
  if (isLT) bg = 'transparent';

  const rootStyle: CSSProperties = {
    position: 'relative',
    width: '100%',
    ...(fill ? { height: '100%' } : { aspectRatio: '16 / 9', height: 'auto' }),
    overflow: 'hidden',
    containerType: 'size',
    background: bg,
    color: L?.ink ?? '#fff',
    fontFamily: L ? L.songFamily : SANS,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center'
  };

  const refStyle: CSSProperties = {
    fontFamily: "'JetBrains Mono', monospace",
    // Fixed, deliberately NOT tied to the fitted verse size: the fit re-runs per verse,
    // so a scaled ref rescaled on every advance — the ref is chrome and must hold still
    // while the verse text moves (#48). Container-relative cqmin, not px, so the operator
    // preview and the projector keep the same proportions (BUG-007); no ceiling, only the
    // 8px floor. It still sits inside the measured box: a constant-size child keeps the
    // fit walk monotonic, at the cost of a fixed floor on the block's height.
    // (calc() wrapper only because jsdom's CSSOM drops a bare top-level max().)
    // 4cqmin (~43px on 1080p), up from the 2.9cqmin eyebrow the list-slide title still
    // uses: the congregation reads the chapter and verse off the screen to follow along,
    // so it has to carry from the back of the room, not just label the block.
    fontSize: 'calc(max(8px, 4cqmin))',
    letterSpacing: '0.2em',
    textTransform: 'uppercase',
    color: accent,
    fontWeight: 500
  };

  const quoteMarkStyle: CSSProperties = {
    fontFamily: "'Newsreader', Georgia, serif",
    fontSize: `calc(${fitSizeValue('5.4cqmin')} * 1.2)`,
    lineHeight: 0.6,
    color: accent,
    opacity: 0.55
  };

  // A title slide WITH points is a list slide, and the list is the message: the title
  // demotes to fixed chrome and the points take the fitted base (see LIST_BAND). Message
  // and sermon title slides (no points) really are about their title and keep the big
  // fitted-title treatment.
  const listMode = (kind === 'title' || kind === 'sermon') && (s.points || []).length > 0 && !isLT;
  const titleStyle: CSSProperties = listMode
    ? {
        // Same treatment as the scripture ref (face, tracking, accent colour) so every
        // pre-service slide speaks one grammar — small label up top, big content
        // underneath — but at the smaller eyebrow size: nobody needs to read a list's
        // title from the back row the way they do a chapter and verse. Fixed size (not the fit var): it is chrome, it holds still
        // while the fitter works, and a constant-size child keeps the fit walk monotonic.
        // (calc() wrapper only because jsdom's CSSOM drops a bare top-level max().)
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 'calc(max(8px, 2.9cqmin))',
        letterSpacing: '0.2em',
        textTransform: 'uppercase',
        color: accent,
        fontWeight: 500
      }
    : {
        fontWeight: 800,
        // The fitted base for the title block; the subtitle scales off it so the whole
        // block moves as one unit (and the fit walk stays monotonic). No px ceiling (#49).
        fontSize: `max(14px, ${fitSizeValue('9.2cqmin')})`,
        lineHeight: 1.04,
        letterSpacing: '-0.02em',
        // Made slides may ask for the serif face (Slides → + Add a slide).
        ...(s.font === 'serif' ? { fontFamily: "'Newsreader', Georgia, serif", fontWeight: 600, letterSpacing: '-0.01em' } : null)
      };
  const subtitleStyle: CSSProperties = {
    fontWeight: 500,
    // 0.39: the subtitle's original proportion against the title (3.6cqmin / 9.2cqmin).
    // In list mode the base var is the point size instead; 0.56 keeps the subtitle at the
    // same intended cqmin (3.6 / 6.4) should a list slide ever carry one.
    fontSize: listMode ? fitSizeScaled(9, '6.4cqmin', 0.56) : fitSizeScaled(9, '9.2cqmin', 0.39),
    color: L?.ink ? `color-mix(in srgb, ${L.ink} 58%, transparent)` : 'rgba(255,255,255,.58)',
    marginTop: '1.4cqmin'
  };
  const pointDotStyle: CSSProperties = {
    width: '0.24em',
    height: '0.24em',
    minWidth: '5px',
    minHeight: '5px',
    borderRadius: '50%',
    background: accent,
    display: 'inline-block',
    flexShrink: 0,
    // Optically centers the dot on the first line: half the 1.22 line box minus half the
    // dot's 0.24em height.
    marginTop: '0.49em'
  };

  const isLogo = kind === 'logo';
  const blankStyle: CSSProperties = isLogo ? blankLogoStyle : blankPlaceholderStyle;

  const showChrome = isStage;
  const nextTagStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: 'clamp(6px,2cqmin,12px)',
    letterSpacing: '0.18em',
    color: accent,
    border: '1px solid ' + accent,
    borderRadius: '3px',
    padding: '1px 6px',
    flexShrink: 0
  };

  const showLabel =
    (isStage || isMain) && !!s.label && kind !== 'blank' && kind !== 'logo' && kind !== 'black';

  const isAudience = variant === 'audience';
  const showAudienceLabel = isAudience && kind === 'lyrics' && !!s.sectionLabel;
  const showAudienceKey = isAudience && kind === 'lyrics' && !!s.songKey;

  let ltPrimary = '';
  let ltSecondary = '';
  if (kind === 'scripture') {
    ltPrimary = s.ref || '';
    ltSecondary = (s.columns && s.columns[0] && s.columns[0].version) || 'Scripture';
  } else if (kind === 'lyrics') {
    ltPrimary = title || 'Now singing';
    ltSecondary = s.label || '';
  } else if (kind === 'quote') {
    ltPrimary = s.source || '';
    ltSecondary = 'Message Archive';
  } else {
    ltPrimary = s.title || '';
    ltSecondary = s.subtitle || '';
  }
  const ltAccentStyle: CSSProperties = {
    width: '4px',
    borderRadius: '2px',
    background: accent,
    flexShrink: 0
  };
  const ltSecondaryStyle: CSSProperties = {
    fontFamily: MONO,
    fontSize: 'clamp(7px,2.6cqmin,11px)',
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    color: accent,
    marginTop: '3px'
  };

  const backPlateStyle: CSSProperties = isLT ? backPlateLtStyle : backPlateBaseStyle;

  const active = !isLT;
  const isLyrics = active && kind === 'lyrics';
  const isScripture = active && kind === 'scripture';
  const isQuote = active && kind === 'quote';
  const isTitle = active && (kind === 'title' || kind === 'sermon');
  const hasPoints = isTitle && (s.points || []).length > 0;
  const isImage = active && kind === 'image';
  const isVideo = active && kind === 'video';
  const isBlank = active && (kind === 'blank' || kind === 'black' || kind === 'logo');
  const blankText = isLogo ? s.title || LOGO_TITLE : kind === 'black' ? '' : '—';
  const hasNext = isStage && !!next;
  const isLowerThird = isLT && kind !== 'blank' && kind !== 'black' && kind !== 'logo';
  const showBackPlate = isLT;

  const lines = s.lines || [];
  const columns = s.columns || [];
  const points = s.points || [];

  // Lyrics, scripture, quote and title/list slides auto-fit; every other kind passes null and
  // keeps its own clamp. List slides fit on their own band: the points are the fitted
  // base there, not the title (see LIST_BAND).
  const fitBand = isLyrics
    ? LYRICS_BAND
    : isScripture
      ? SCRIPTURE_BAND
      : isTitle
        ? hasPoints
          ? LIST_BAND
          : TITLE_BAND
        : isQuote
          ? QUOTE_BAND
          : null;
  useFitText(rootRef, fitRef, fitBand, [
    kind,
    fitBand,
    lines.join('\n'),
    columns.map((c) => c.text).join('\n'),
    [s.title ?? '', s.subtitle ?? '', ...points].join('\n'),
    // The whole kind: 'section' and 'sub' share a first letter, and Tab turns one into the other.
    (s.list ?? []).map((l) => l.kind).join(' '),
    isQuote ? `${s.text ?? ''}\n${s.source ?? ''}` : '',
    variant,
    // A different face has different metrics: fit again when the look's fonts change.
    L ? `${L.songFamily}|${L.scriptureFamily}` : ''
  ]);

  return (
    <div ref={rootRef} style={rootStyle}>
      {showBackPlate && <div style={backPlateStyle} />}

      {!!L?.image && (
        <>
          <img src={L.image} alt="" style={bgImageStyle} data-testid="look-picture" />
          {L.dim && <div style={bgDimStyle} />}
        </>
      )}

      {isLyrics && (
        <div ref={fitRef} style={contentStyle}>
          {lines.map((ln, i) => (
            <div key={i} style={L ? L.line : lineStyle}>
              {ln}
            </div>
          ))}
        </div>
      )}

      {isScripture && (
        <div ref={fitRef} style={scriptureWrap}>
          <div style={refStyle}>{s.ref || ''}</div>
          <div style={colsStyle}>
            {columns.map((col, i) => (
              <div key={i} style={columnStyle}>
                <div style={L ? L.version : versionStyle}>{col.version}</div>
                <div style={L ? L.verseText : verseTextStyle}>{col.text}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {isQuote && (
        <div ref={fitRef} style={contentStyle}>
          <div style={quoteMarkStyle} aria-hidden="true">&ldquo;</div>
          <div style={L ? L.quoteText : quoteTextStyle}>{s.text || ''}</div>
          {s.source && <div style={quoteSourceStyle}>{s.source}</div>}
        </div>
      )}

      {isTitle && !!s.bgSrc && (
        <>
          <img src={s.bgSrc} alt="" style={bgImageStyle} />
          {s.bgDim && <div style={bgDimStyle} />}
        </>
      )}

      {isTitle && (
        <div ref={fitRef} style={s.align === 'left' ? contentLeftStyle : contentStyle}>
          <div style={titleStyle}>{s.title || ''}</div>
          {!!s.subtitle && <div style={subtitleStyle}>{s.subtitle}</div>}
          {hasPoints && (
            <div style={pointsWrap}>
              {(s.list ?? points.map((text) => ({ kind: 'item' as const, text }))).map((l, i) =>
                l.kind === 'gap' ? (
                  <div key={i} data-list-gap style={listGapStyle} />
                ) : l.kind === 'section' ? (
                  <div key={i} data-list-section style={{ ...listSectionStyle, color: accent, marginTop: i === 0 ? 0 : '0.5em' }}>
                    {l.text}
                  </div>
                ) : l.kind === 'sub' ? (
                  <div
                    key={i}
                    data-list-sub
                    style={L?.ink ? { ...listSubStyle, color: `color-mix(in srgb, ${L.ink} 74%, transparent)` } : listSubStyle}
                  >
                    <span style={listSubDashStyle} />
                    {l.text}
                  </div>
                ) : (
                  <div key={i} style={L ? L.point : pointStyle}>
                    <span style={pointDotStyle} />
                    {l.text}
                  </div>
                )
              )}
            </div>
          )}
        </div>
      )}

      {isBlank && <div style={blankStyle}>{blankText}</div>}

      {isImage && (
        <img
          src={s.src || ''}
          alt=""
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', zIndex: 1 }}
        />
      )}

      {isVideo && (
        <video
          src={s.src || ''}
          muted
          preload="metadata"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', zIndex: 1 }}
        />
      )}

      {showLabel && <div style={labelStyle}>{s.label || ''}</div>}

      {showAudienceLabel && (
        <div style={audienceLabelStyle} data-testid="audience-label">
          {s.sectionLabel}
        </div>
      )}

      {showAudienceKey && (
        <div style={audienceKeyStyle} data-testid="audience-key" aria-label={`Key ${s.songKey}`}>
          <span style={audienceKeyWordStyle}>Key</span>
          <span style={audienceKeyValueStyle}>{s.songKey}</span>
        </div>
      )}

      {showChrome && (
        <>
          <div style={clockStyle}>{clock || ''}</div>
          {hasNext && (
            <div style={nextStyle}>
              <span style={nextTagStyle}>NEXT</span>
              <span style={nextTextStyle}>{next || ''}</span>
            </div>
          )}
        </>
      )}

      {isLowerThird && (
        <div style={ltBarStyle}>
          <div style={ltAccentStyle} />
          <div>
            <div style={ltPrimaryStyle}>{ltPrimary}</div>
            <div style={ltSecondaryStyle}>{ltSecondary}</div>
          </div>
        </div>
      )}
    </div>
  );
}
