import type { MediaItem, Slide } from '../types';
import { logoSlide } from '../presentation/core';
import { createdToSlide } from './created';

export function keyForMedia(itemId: string, slideIdx: number): string {
  return `pres:${itemId}:${slideIdx}`;
}

export function mediaSrc(relPath: string): string {
  return `helm-media://${relPath}`;
}

export function buildImageSlide(src: string, label?: string): Slide {
  return label === undefined ? { kind: 'image', src } : { kind: 'image', src, label };
}

export function buildVideoSlide(src: string): Slide {
  return { kind: 'video', src };
}

export function slidesOf(item: MediaItem): Slide[] {
  if (item.type === 'created') {
    const made = item.created ?? [];
    if (made.length === 0) return [logoSlide()];
    return made.map((c) => createdToSlide(c, mediaSrc));
  }
  if (item.type === 'deck') {
    if (item.slides.length === 0) return [logoSlide()];
    return item.slides.map((relPath) => buildImageSlide(mediaSrc(relPath)));
  }
  if (item.type === 'image') {
    return [buildImageSlide(item.filePath ? mediaSrc(item.filePath) : '')];
  }
  return [buildVideoSlide(item.filePath ? mediaSrc(item.filePath) : '')];
}
