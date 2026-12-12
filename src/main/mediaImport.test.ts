import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, basename, dirname } from 'path';
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import { dialog } from 'electron';
import { findSoffice, bundledSofficeCandidates, parsePngOutput, createMediaImport, assertConverted, removeDirQuietly } from './mediaImport';
import type { MediaRepo, MediaItem } from './mediaRepo';
import type { CreatedSlide, MediaImportProgress } from '../shared/types';

vi.mock('electron', () => ({
  dialog: { showOpenDialog: vi.fn() }
}));

function makeFakeRepo(): MediaRepo {
  const items: MediaItem[] = [];
  return {
    list: () => [...items],
    add: (item) => {
      const added: MediaItem = { id: `id-${items.length}`, createdAt: items.length, ...item };
      items.unshift(added);
      return added;
    },
    remove: (id) => {
      const idx = items.findIndex((i) => i.id === id);
      if (idx >= 0) items.splice(idx, 1);
      return [...items];
    },
    get: (id) => items.find((i) => i.id === id) ?? null,
    setCreated: (id, slides) => {
      const it = items.find((i) => i.id === id);
      if (!it) return null;
      it.created = slides;
      return it;
    }
  };
}

describe('parsePngOutput', () => {
  it('sorts page PNG filenames numerically by trailing number', () => {
    expect(parsePngOutput(['slide10.png', 'slide2.png', 'slide1.png'])).toEqual([
      'slide1.png',
      'slide2.png',
      'slide10.png'
    ]);
  });

  it('falls back to lexical order when there is no trailing number', () => {
    expect(parsePngOutput(['b.png', 'a.png', 'c.png'])).toEqual(['a.png', 'b.png', 'c.png']);
  });

  it('handles a mix of numbered and non-numbered names by putting numbered first, in numeric order', () => {
    expect(parsePngOutput(['deck.png', 'deck2.png', 'deck1.png'])).toEqual([
      'deck1.png',
      'deck2.png',
      'deck.png'
    ]);
  });

  it('does not mutate the input array', () => {
    const input = ['slide2.png', 'slide1.png'];
    const copy = [...input];
    parsePngOutput(input);
    expect(input).toEqual(copy);
  });

  it('returns an empty array unchanged', () => {
    expect(parsePngOutput([])).toEqual([]);
  });
});

describe('findSoffice', () => {
  it('returns the first known path that exists', () => {
    const exists = (p: string): boolean => p === '/Applications/LibreOffice.app/Contents/MacOS/soffice';
    expect(findSoffice(exists)).toBe('/Applications/LibreOffice.app/Contents/MacOS/soffice');
  });

  it('returns the Windows path when only that one exists', () => {
    const exists = (p: string): boolean => p === 'C:\\Program Files\\LibreOffice\\program\\soffice.exe';
    expect(findSoffice(exists)).toBe('C:\\Program Files\\LibreOffice\\program\\soffice.exe');
  });

  it('returns null when no candidate exists', () => {
    expect(findSoffice(() => false)).toBeNull();
  });

  it('prefers the bundled soffice under resourcesPath over a known install', () => {
    const bundled = bundledSofficeCandidates('/app/resources')[0];
    const exists = (p: string): boolean =>
      p === bundled || p === '/Applications/LibreOffice.app/Contents/MacOS/soffice';
    expect(findSoffice(exists, '/app/resources')).toBe(bundled);
  });

  it('falls back to a known install when no bundled copy exists', () => {
    const exists = (p: string): boolean => p === '/Applications/LibreOffice.app/Contents/MacOS/soffice';
    expect(findSoffice(exists, '/app/resources')).toBe('/Applications/LibreOffice.app/Contents/MacOS/soffice');
  });

  it('bundledSofficeCandidates returns platform-appropriate paths under resourcesPath', () => {
    const cands = bundledSofficeCandidates('/app/resources');
    expect(cands.length).toBeGreaterThan(0);
    expect(cands.every((c) => c.startsWith(join('/app/resources')))).toBe(true);
  });
});

describe('assertConverted', () => {
  it('does not throw when the PDF exists and is non-empty', () => {
    expect(() => assertConverted('/out/deck.pdf', 'soffice --convert-to pdf', () => 1234)).not.toThrow();
  });

  it('throws a descriptive error naming the soffice invocation when the PDF is missing', () => {
    expect(() => assertConverted('/out/deck.pdf', 'soffice --convert-to pdf /d/Deck.pptx', () => null)).toThrow(
      /soffice --convert-to pdf \/d\/Deck\.pptx/
    );
  });

  it('throws when the PDF exists but is zero bytes', () => {
    expect(() => assertConverted('/out/deck.pdf', 'soffice --convert-to pdf /d/Deck.pptx', () => 0)).toThrow(
      /empty PDF/
    );
  });

  it('mentions the missing path in the error message', () => {
    expect(() => assertConverted('/out/deck.pdf', 'invocation', () => null)).toThrow(/\/out\/deck\.pdf/);
  });
});

describe('createMediaImport / importDeck', () => {
  // Several tests spy console.error (the sanitizer logs a skip for picked paths
  // that don't exist on disk); restore so spies never leak across tests.
  afterEach(() => vi.restoreAllMocks());

  it('returns no-libreoffice when a NON-pdf is picked and findSoffice is null', async () => {
    const repo = makeFakeRepo();
    const convertToPdf = vi.fn();
    const rasterize = vi.fn();
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: ['/d/Deck.pptx'] } as never);
    const mediaImport = createMediaImport(repo, '/lib', { findSoffice: () => null, convertToPdf, rasterize });
    const result = await mediaImport.importDeck();
    expect(result).toEqual({ items: [], error: 'no-libreoffice' });
    expect(convertToPdf).not.toHaveBeenCalled();
    expect(rasterize).not.toHaveBeenCalled();
    expect(dialog.showOpenDialog).toHaveBeenCalled(); // picker DID open (so a PDF could have been chosen)
  });

  it('imports a .pdf even when findSoffice is null (PDF needs no LibreOffice)', async () => {
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: ['/d/Report.pdf'] } as never);
    const convertToPdf = vi.fn();
    const rasterize = vi.fn().mockResolvedValue(['slide-0001.png', 'slide-0002.png']);
    const mediaImport = createMediaImport(repo, libRoot, { findSoffice: () => null, convertToPdf, rasterize });
    const result = await mediaImport.importDeck();
    expect(result.error).toBeUndefined();
    expect(convertToPdf).not.toHaveBeenCalled();
    const [pdfArg] = rasterize.mock.calls[0] as [string];
    expect(pdfArg).toBe('/d/Report.pdf');
    expect(result.items).toHaveLength(1);
    expect(result.items[0].type).toBe('deck');
    expect(result.items[0].slides).toHaveLength(2);
  });

  it('a cancelled picker resolves { items, canceled: true } and adds nothing', async () => {
    const repo = makeFakeRepo();
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: true, filePaths: [] } as never);
    const mediaImport = createMediaImport(repo, '/lib', {
      findSoffice: () => '/usr/bin/soffice',
      convertToPdf: vi.fn(),
      rasterize: vi.fn()
    });
    const result = await mediaImport.importDeck();
    expect(result).toEqual({ items: [], canceled: true });
  });

  it('converts a .pptx via convertToPdf then rasterize, storing slides in page order', async () => {
    // The picked path doesn't exist on disk, so the sanitizer logs a skip; silence it.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: ['/decks/MyDeck.pptx'] } as never);
    const convertToPdf = vi.fn().mockResolvedValue('/tmp/MyDeck.pdf');
    const rasterize = vi.fn().mockResolvedValue(['slide-0001.png', 'slide-0002.png', 'slide-0003.png']);
    const mediaImport = createMediaImport(repo, libRoot, { findSoffice: () => '/usr/bin/soffice', convertToPdf, rasterize });

    const result = await mediaImport.importDeck();

    expect(result.error).toBeUndefined();
    expect(convertToPdf).toHaveBeenCalledWith('/usr/bin/soffice', '/decks/MyDeck.pptx', expect.any(String));
    const [pdfArg, outDirArg] = rasterize.mock.calls[0] as [string, string];
    expect(pdfArg).toBe('/tmp/MyDeck.pdf');
    expect(outDirArg.startsWith(join(libRoot, 'decks'))).toBe(true);
    expect(result.items).toHaveLength(1);
    const item = result.items[0];
    expect(item.type).toBe('deck');
    expect(item.filePath).toBeNull();
    expect(item.slides.map((s) => s.split('/').pop())).toEqual(['slide-0001.png', 'slide-0002.png', 'slide-0003.png']);
    expect(item.slides.every((s) => s.startsWith('decks/'))).toBe(true);
  });

  it('imports a .pdf directly (no convertToPdf) and rasterizes it', async () => {
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: ['/decks/Report.pdf'] } as never);
    const convertToPdf = vi.fn();
    const rasterize = vi.fn().mockResolvedValue(['slide-0001.png']);
    const mediaImport = createMediaImport(repo, libRoot, { findSoffice: () => '/usr/bin/soffice', convertToPdf, rasterize });

    const result = await mediaImport.importDeck();

    expect(convertToPdf).not.toHaveBeenCalled();
    const [pdfArg] = rasterize.mock.calls[0] as [string];
    expect(pdfArg).toBe('/decks/Report.pdf');
    expect(result.items[0].type).toBe('deck');
    expect(result.items[0].slides).toHaveLength(1);
  });

  it('hands soffice a sanitized copy when the pptx carries a text-outline alpha, and cleans it up', async () => {
    // Regression for the LibreOffice bug where an <a:alpha> on a text outline dims
    // the whole glyph: importDeck must sanitize the deck before conversion.
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    const srcDir = mkdtempSync(join(tmpdir(), 'helm-media-src-'));
    const master = `<p:txStyles><p:bodyStyle><a:lvl1pPr><a:defRPr><a:ln><a:solidFill><a:schemeClr val="bg1"><a:alpha val="10000"/></a:schemeClr></a:solidFill></a:ln></a:defRPr></a:lvl1pPr></p:bodyStyle></p:txStyles>`;
    const srcPath = join(srcDir, 'Deck.pptx');
    writeFileSync(srcPath, zipSync({ 'ppt/slideMasters/slideMaster1.xml': strToU8(master) }));
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [srcPath] } as never);

    let convertedSrc = '';
    let convertedMasterXml = '';
    const convertToPdf = vi.fn(async (_soffice: string, src: string) => {
      convertedSrc = src;
      convertedMasterXml = strFromU8(unzipSync(readFileSync(src))['ppt/slideMasters/slideMaster1.xml']);
      return '/tmp/Deck.pdf';
    });
    const rasterize = vi.fn().mockResolvedValue(['slide-0001.png']);
    const mediaImport = createMediaImport(repo, libRoot, { findSoffice: () => '/usr/bin/soffice', convertToPdf, rasterize });

    const result = await mediaImport.importDeck();

    expect(convertedSrc).not.toBe(srcPath);
    expect(convertedMasterXml).not.toContain('<a:alpha');
    // Copy keeps the deck's basename but lives in its own temp dir (never in the
    // library), and the whole dir is gone after a successful conversion.
    expect(basename(convertedSrc)).toBe('Deck.pptx');
    expect(existsSync(dirname(convertedSrc))).toBe(false);
    expect(result.items[0].title).toBe('Deck.pptx'); // title stays the original name
  });

  it('keeps the sanitized copy and names both paths when conversion fails', async () => {
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    const srcDir = mkdtempSync(join(tmpdir(), 'helm-media-src-'));
    const master = `<p:txStyles><p:bodyStyle><a:lvl1pPr><a:defRPr><a:ln><a:solidFill><a:schemeClr val="bg1"><a:alpha val="10000"/></a:schemeClr></a:solidFill></a:ln></a:defRPr></a:lvl1pPr></p:bodyStyle></p:txStyles>`;
    const srcPath = join(srcDir, 'Deck.pptx');
    writeFileSync(srcPath, zipSync({ 'ppt/slideMasters/slideMaster1.xml': strToU8(master) }));
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [srcPath] } as never);

    let convertedSrc = '';
    const convertToPdf = vi.fn(async (_soffice: string, src: string) => {
      convertedSrc = src;
      throw new Error('soffice exited with code 1: boom');
    });
    const mediaImport = createMediaImport(repo, libRoot, { findSoffice: () => '/usr/bin/soffice', convertToPdf, rasterize: vi.fn() });

    const err: Error = await mediaImport.importDeck().then(
      () => { throw new Error('expected importDeck to reject'); },
      (e: Error) => e
    );

    expect(err.message).toContain('soffice exited with code 1: boom');
    // Diagnosability: the error names the real deck, and the exact bytes soffice
    // choked on are retained rather than deleted on unwind.
    expect(err.message).toContain(srcPath);
    expect(err.message).toContain(convertedSrc);
    expect(existsSync(convertedSrc)).toBe(true);
  });

  it('hands soffice the original pptx when there is nothing to sanitize', async () => {
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    const srcDir = mkdtempSync(join(tmpdir(), 'helm-media-src-'));
    const srcPath = join(srcDir, 'Clean.pptx');
    writeFileSync(srcPath, zipSync({ 'ppt/slides/slide1.xml': strToU8('<p:sld/>') }));
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [srcPath] } as never);
    const convertToPdf = vi.fn().mockResolvedValue('/tmp/Clean.pdf');
    const rasterize = vi.fn().mockResolvedValue(['slide-0001.png']);
    const mediaImport = createMediaImport(repo, libRoot, { findSoffice: () => '/usr/bin/soffice', convertToPdf, rasterize });
    await mediaImport.importDeck();
    expect(convertToPdf).toHaveBeenCalledWith('/usr/bin/soffice', srcPath, expect.any(String));
  });

  it('offers pptx, ppt, odp and pdf to the picker', async () => {
    const repo = makeFakeRepo();
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: true, filePaths: [] } as never);
    const mediaImport = createMediaImport(repo, '/lib', {
      findSoffice: () => '/usr/bin/soffice', convertToPdf: vi.fn(), rasterize: vi.fn()
    });
    await mediaImport.importDeck();
    const opts = vi.mocked(dialog.showOpenDialog).mock.calls[0][0] as Electron.OpenDialogOptions;
    expect(opts.filters?.[0].extensions).toEqual(['pptx', 'ppt', 'odp', 'pdf']);
  });

  it('importImages resolves { items } and { canceled: true } on cancel', async () => {
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    const mediaImport = createMediaImport(repo, libRoot, {});
    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: true, filePaths: [] } as never);
    expect(await mediaImport.importImages()).toEqual({ items: [], canceled: true });
  });

  it('importImages copies each picked file into images/ and adds items in picked order', async () => {
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    const srcDir = mkdtempSync(join(tmpdir(), 'helm-media-src-'));
    const a = join(srcDir, 'a.png');
    const b = join(srcDir, 'b.jpg');
    writeFileSync(a, 'aaa');
    writeFileSync(b, 'bbb');
    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [a, b] } as never);
    const mediaImport = createMediaImport(repo, libRoot, {});
    const result = await mediaImport.importImages();
    expect(result.canceled).toBeUndefined();
    expect(result.items).toHaveLength(2);
    // Fake repo unshifts, so picked order is reversed in the list — assert per-title.
    const byTitle = new Map(result.items.map((i) => [i.title, i]));
    for (const [title, ext] of [['a.png', '.png'], ['b.jpg', '.jpg']] as const) {
      const item = byTitle.get(title)!;
      expect(item.type).toBe('image');
      expect(item.filePath!.startsWith('images/')).toBe(true);
      expect(item.filePath!.endsWith(ext)).toBe(true);
      expect(existsSync(join(libRoot, item.filePath!))).toBe(true);
    }
  });

  it('emits converting then per-page rasterizing progress for a pptx import', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); // nonexistent pptx path: silence sanitizer skip log
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: ['/d/Deck.pptx'] } as never);
    const progress: MediaImportProgress[] = [];
    const rasterize = vi.fn(async (_pdf: string, _out: string, onPage?: (p: number, n: number) => void) => {
      onPage?.(1, 2); onPage?.(2, 2);
      return ['slide-0001.png', 'slide-0002.png'];
    });
    const mediaImport = createMediaImport(repo, libRoot, {
      findSoffice: () => '/usr/bin/soffice',
      convertToPdf: vi.fn().mockResolvedValue('/tmp/Deck.pdf'),
      rasterize,
      onProgress: (p) => progress.push(p)
    });
    await mediaImport.importDeck();
    expect(progress[0]).toEqual({ phase: 'converting' });
    expect(progress).toContainEqual({ phase: 'rasterizing', page: 1, pageCount: 2 });
    expect(progress).toContainEqual({ phase: 'rasterizing', page: 2, pageCount: 2 });
  });

  it('does not emit a converting phase for a direct pdf import', async () => {
    const repo = makeFakeRepo();
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-test-'));
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: ['/d/Report.pdf'] } as never);
    const progress: MediaImportProgress[] = [];
    const mediaImport = createMediaImport(repo, libRoot, {
      findSoffice: () => '/usr/bin/soffice',
      convertToPdf: vi.fn(),
      rasterize: vi.fn(async (_p, _o, onPage) => { onPage?.(1, 1); return ['slide-0001.png']; }),
      onProgress: (p) => progress.push(p)
    });
    await mediaImport.importDeck();
    expect(progress.some((p) => p.phase === 'converting')).toBe(false);
  });
});

describe('createMediaImport / removeMedia', () => {
  it('deletes an image file and its row', async () => {
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-rm-'));
    mkdirSync(join(libRoot, 'images'), { recursive: true });
    const rel = 'images/pic.png';
    writeFileSync(join(libRoot, rel), 'x');
    const repo = makeFakeRepo();
    const item = repo.add({ type: 'image', title: 'pic.png', filePath: rel, slides: [] });
    const mediaImport = createMediaImport(repo, libRoot, {});
    const remaining = mediaImport.removeMedia(item.id);
    expect(existsSync(join(libRoot, rel))).toBe(false);
    expect(remaining.find((i) => i.id === item.id)).toBeUndefined();
  });

  it('deletes an entire deck directory and its row', () => {
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-rm-'));
    const deckDir = join(libRoot, 'decks', 'abc');
    mkdirSync(deckDir, { recursive: true });
    writeFileSync(join(deckDir, 'slide-0001.png'), 'x');
    writeFileSync(join(deckDir, 'slide-0002.png'), 'x');
    const repo = makeFakeRepo();
    const item = repo.add({ type: 'deck', title: 'D', filePath: null, slides: ['decks/abc/slide-0001.png', 'decks/abc/slide-0002.png'] });
    const mediaImport = createMediaImport(repo, libRoot, {});
    mediaImport.removeMedia(item.id);
    expect(existsSync(deckDir)).toBe(false);
  });

  it('deleteFiles seam is invoked with the resolved paths (no disk touch when injected)', () => {
    const repo = makeFakeRepo();
    const item = repo.add({ type: 'image', title: 'p', filePath: 'images/p.png', slides: [] });
    const deleted: string[][] = [];
    const mediaImport = createMediaImport(repo, '/lib', { deleteFiles: (paths) => deleted.push(paths) });
    mediaImport.removeMedia(item.id);
    expect(deleted[0]).toEqual([join('/lib', 'images/p.png')]);
  });

  it('removing an unknown id is a no-op that still returns the list', () => {
    const repo = makeFakeRepo();
    const mediaImport = createMediaImport(repo, '/lib', { deleteFiles: () => { throw new Error('should not delete'); } });
    expect(() => mediaImport.removeMedia('nope')).not.toThrow();
  });
});

describe('createMediaImport / createSlide', () => {
  const slide = (bg: CreatedSlide['style']['background']): CreatedSlide => ({
    layout: 'title',
    title: 'Grace',
    subtitle: '',
    points: [],
    style: { background: bg, accent: '#e0a341', font: 'sans', align: 'center' }
  });

  it('makes a new presentation named after the title when no item is given', () => {
    const repo = makeFakeRepo();
    const mediaImport = createMediaImport(repo, '/lib', {});
    const res = mediaImport.createSlide({ title: '', slide: slide({ kind: 'preset', id: 'helm' }) });
    const made = res.items.find((i) => i.id === res.itemId);
    expect(made?.type).toBe('created');
    expect(made?.title).toBe('Grace');
    expect(made?.created).toHaveLength(1);
    expect(res.index).toBe(0);
  });

  it('appends to an existing made presentation', () => {
    const repo = makeFakeRepo();
    const mediaImport = createMediaImport(repo, '/lib', {});
    const first = mediaImport.createSlide({ title: 'Points', slide: slide({ kind: 'preset', id: 'helm' }) });
    const second = mediaImport.createSlide({ itemId: first.itemId, title: '', slide: slide({ kind: 'preset', id: 'dusk' }) });
    expect(second.itemId).toBe(first.itemId);
    expect(second.index).toBe(1);
    expect(repo.get(first.itemId)?.created).toHaveLength(2);
  });

  it('never appends to an imported deck; makes a new presentation instead', () => {
    const repo = makeFakeRepo();
    const deck = repo.add({ type: 'deck', title: 'D', filePath: null, slides: ['decks/a/1.png'] });
    const mediaImport = createMediaImport(repo, '/lib', { copyLibraryFile: () => {} });
    const res = mediaImport.createSlide({ itemId: deck.id, title: 'New', slide: slide({ kind: 'preset', id: 'helm' }) });
    expect(res.itemId).not.toBe(deck.id);
    expect(repo.get(deck.id)?.slides).toEqual(['decks/a/1.png']);
  });

  it('copies a borrowed picture background under the made item, so deleting the deck keeps it', () => {
    const libRoot = mkdtempSync(join(tmpdir(), 'helm-media-made-'));
    mkdirSync(join(libRoot, 'decks', 'a'), { recursive: true });
    writeFileSync(join(libRoot, 'decks/a/slide-0001.png'), 'png');
    const repo = makeFakeRepo();
    const mediaImport = createMediaImport(repo, libRoot, {});
    const res = mediaImport.createSlide({
      title: 'T',
      slide: slide({ kind: 'image', path: 'decks/a/slide-0001.png', dim: true })
    });
    const bg = repo.get(res.itemId)?.created?.[0].style.background;
    expect(bg?.kind).toBe('image');
    const path = bg && bg.kind === 'image' ? bg.path : '';
    expect(path.startsWith(`created/${res.itemId}/`)).toBe(true);
    expect(readFileSync(join(libRoot, path), 'utf8')).toBe('png');
    mediaImport.removeMedia(res.itemId);
    expect(existsSync(join(libRoot, 'created', res.itemId))).toBe(false);
    expect(existsSync(join(libRoot, 'decks/a/slide-0001.png'))).toBe(true);
  });

  it('falls back to the standard background for a path outside the library', () => {
    const repo = makeFakeRepo();
    const copies: string[] = [];
    const mediaImport = createMediaImport(repo, '/lib', { copyLibraryFile: (f) => copies.push(f) });
    const res = mediaImport.createSlide({ title: 'T', slide: slide({ kind: 'image', path: '../etc/x.png', dim: true }) });
    expect(repo.get(res.itemId)?.created?.[0].style.background).toEqual({ kind: 'preset', id: 'helm' });
    expect(copies).toEqual([]);
  });
});

describe('removeDirQuietly', () => {
  it('swallows rm failures (EBUSY/EPERM from lingering handles) and logs instead of throwing', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rm = vi.fn(() => { throw new Error('EBUSY: resource busy'); });
    expect(() => removeDirQuietly('/some/dir', rm as never)).not.toThrow();
    expect(errSpy).toHaveBeenCalledOnce();
    expect(String(errSpy.mock.calls[0][0])).toContain('/some/dir');
    vi.restoreAllMocks();
  });

  it('removes the directory with the real rm by default', () => {
    const dir = mkdtempSync(join(tmpdir(), 'helm-rm-quiet-'));
    writeFileSync(join(dir, 'f'), 'x');
    removeDirQuietly(dir);
    expect(existsSync(dir)).toBe(false);
  });
});
