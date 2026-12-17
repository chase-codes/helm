import { useEffect, useState, type CSSProperties, type JSX } from 'react';
import type { OutputPayload } from '../../shared/types';
import { sameSlide, variantFades } from '../../shared/presentation/fade';
import { SlideCanvas } from '../shared/SlideCanvas';
import { ReadingCanvas } from '../shared/ReadingCanvas';
import { VideoCanvas } from '../shared/VideoCanvas';

function Canvas({ payload, top }: { payload: OutputPayload; top: boolean }): JSX.Element {
  return payload.slide.kind === 'reading' ? (
    <ReadingCanvas slide={payload.slide} fill />
  ) : payload.slide.kind === 'video' ? (
    // A clip being faded over is silent: the next clip's sound never plays over it.
    <VideoCanvas slide={payload.slide} forceMuted={!top} fill />
  ) : (
    <SlideCanvas slide={payload.slide} variant={payload.variant} fill />
  );
}

interface Layer {
  id: number;
  payload: OutputPayload;
  /** How long this layer takes to fade in over the one beneath it; 0 is already there. */
  fadeMs: number;
}

// A new slide that arrives mid-fade stacks on top of the fade in progress, so stepping
// fast never snaps. Past this many, the oldest goes and the one above it becomes the
// solid floor.
const MAX_LAYERS = 4;

// The fade starts on the frame after its slide commits, so the layers under it are held a
// moment past its length rather than dropped a frame short of opaque.
const SETTLE_MS = 60;

const layerStyle: CSSProperties = { position: 'absolute', inset: 0 };
// Every slide paints its own opaque background, so a slide fading in over the last one is
// a true dissolve, and Take down (a black slide) is a fade to black, with no dip between.
const FADE_CSS = '@keyframes helm-slide-fade { from { opacity: 0 } to { opacity: 1 } }';

/** The slide feed, with the fade between slides (Settings → Displays). The newest slide
 *  fades in over the one before it; when the fade ends the older ones are dropped. The same
 *  slide sent again (a reading scrolling on, a display setting changing) updates in place.
 *  With the fade off there is only ever one layer and it never remounts: the hard cut this
 *  view always had. */
export function SlidesView({ payload }: { payload: OutputPayload }): JSX.Element {
  const [layers, setLayers] = useState<Layer[]>(() => [{ id: 0, payload, fadeMs: 0 }]);

  // Derived state, set during render (not in an effect): the new slide is in the very
  // commit its payload arrives in, so a cut never shows a stale frame first.
  const top = layers[layers.length - 1];
  if (top.payload !== payload) {
    const fadeMs = variantFades(payload.variant) ? (payload.fadeMs ?? 0) : 0;
    if (sameSlide(top.payload.slide, payload.slide)) {
      setLayers([...layers.slice(0, -1), { ...top, payload }]);
    } else if (fadeMs <= 0) {
      setLayers([{ id: top.id, payload, fadeMs: 0 }]);
    } else {
      const stacked = [...layers, { id: top.id + 1, payload, fadeMs }];
      const kept = stacked.slice(-MAX_LAYERS);
      kept[0] = { ...kept[0], fadeMs: 0 };
      setLayers(kept);
    }
  }

  // Once the top layer is fully in, nothing under it can be seen: drop the rest.
  const topId = top.id;
  const topFadeMs = top.fadeMs;
  const stackDepth = layers.length;
  useEffect(() => {
    if (stackDepth < 2) return;
    const t = setTimeout(
      () => setLayers((ls) => (ls[ls.length - 1].id === topId ? [{ ...ls[ls.length - 1], fadeMs: 0 }] : ls)),
      topFadeMs + SETTLE_MS
    );
    return () => clearTimeout(t);
  }, [topId, topFadeMs, stackDepth]);

  return (
    <>
      <style>{FADE_CSS}</style>
      {layers.map((l, i) => (
        <div
          key={l.id}
          data-slide-layer={i === layers.length - 1 ? 'top' : 'under'}
          style={l.fadeMs > 0 ? { ...layerStyle, animation: `helm-slide-fade ${l.fadeMs}ms linear both` } : layerStyle}
        >
          <Canvas payload={l.payload} top={i === layers.length - 1} />
        </div>
      ))}
    </>
  );
}
