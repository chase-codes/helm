import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const FILES = [
  join(__dirname, 'index.html'),
  join(__dirname, '../output/index.html')
];

describe('renderer CSP allows the helm-media scheme', () => {
  for (const file of FILES) {
    it(`${file} allowlists helm-media in img-src, media-src, connect-src`, () => {
      const html = readFileSync(file, 'utf8');
      const content = /content="(default-src[^"]*)"/i.exec(html)?.[1] ?? '';
      expect(content).toMatch(/img-src[^;]*helm-media:/);
      expect(content).toMatch(/media-src[^;]*helm-media:/);
      expect(content).toMatch(/connect-src[^;]*helm-media:/);
      // Guard the untouched directives are still locked down.
      expect(content).toMatch(/default-src 'self'/);
      expect(content).toMatch(/script-src 'self'/);
    });
  }
});

// Both windows draw with bundled typefaces only. A stylesheet or font linked from the
// network holds the first paint until it answers: on a network that connects but never
// answers, the operator window and every projector window stayed blank for 30 seconds.
describe('renderer pages load nothing from the network', () => {
  for (const file of FILES) {
    it(`${file} links no remote stylesheet, font or script`, () => {
      const html = readFileSync(file, 'utf8');
      const tags = html.replace(/<!--[\s\S]*?-->/g, '');
      expect(tags).not.toMatch(/https?:\/\//);
    });
  }
});
