import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  addPhotosToPlainPage,
  addZineSignature,
  buildZineImposition,
  classifyAspect,
  createEmptyGridPage,
  createEmptyPlainPage,
  createEmptyZinePage,
  deleteMonthlyPage,
  getSlotRectPt,
  importPhotosIntoMonthlyProject,
  importPhotosIntoZineProject,
  rotateFreeformItem,
  swapGridSlots,
  swapZinePages,
} from '../src/engine';
import { sanitizeFilename } from '../src/export/pdfExporter';
import { buildMonthlyPdfBytes } from '../src/export/pdfMonthly';
import { buildZinePdfBytes } from '../src/export/pdfZine';
import { createEmptyProject, projectReducer } from '../src/state/useProjectStore';
import {
  deleteProject,
  listProjectSummaries,
  loadPhotoBlob,
  loadProject,
  savePhotoBlob,
  saveProject,
} from '../src/storage/db';
import { readJpegExifOrientation } from '../src/storage/media';
import {
  A4_LANDSCAPE_PT,
  A4_PORTRAIT_PT,
  type GridPage,
  type PhotoAsset,
  type PlainPage,
} from '../src/types/project';

function decodeBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const TINY_PNG_BYTES = decodeBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
);

const TINY_JPEG_BYTES = decodeBase64(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
);

function makePhoto(id: string, width: number, height: number, mime = 'image/jpeg'): PhotoAsset {
  return {
    id,
    name: `${id}.${mime === 'image/png' ? 'png' : 'jpg'}`,
    mimeType: mime,
    naturalWidth: width,
    naturalHeight: height,
    aspectRatio: width / height,
    aspectClass: classifyAspect(width, height),
    createdAt: 1_700_000_000_000,
  };
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  const eps = 1e-6;
  return !(
    a.x + a.width <= b.x + eps ||
    b.x + b.width <= a.x + eps ||
    a.y + a.height <= b.y + eps ||
    b.y + b.height <= a.y + eps
  );
}

function getPageStreamText(doc: PDFDocument, pageIndex: number): string {
  const page = doc.getPage(pageIndex);
  const contents = page.node.Contents();
  if (!contents) return '';
  const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
  let out = '';
  for (const ref of refs) {
    const obj = doc.context.lookup(ref);
    if (obj instanceof PDFRawStream) {
      out += new TextDecoder('latin1').decode(decodePDFRawStream(obj).decode());
    } else if (obj && 'getContentsString' in obj && typeof obj.getContentsString === 'function') {
      out += (obj as { getContentsString: () => string }).getContentsString();
    }
  }
  return out;
}

describe('Gate 2 regression & boundary probes', () => {
  it('classifies common phone camera ratios and preserves exact tolerance boundaries', () => {
    expect(classifyAspect(495, 1000)).toBe('9:16');
    expect(classifyAspect(630, 1000)).toBe('2:3'); // closer to 2:3 (0.667) than 9:16 (0.5625)
    expect(classifyAspect(1408, 900)).toBe('3:2'); // closer to 3:2 (1.5) than 16:9 (1.778)
    expect(classifyAspect(1792, 900)).toBe('16:9');
  });

  it('handles extreme aspect ratios (1:10, 10:1, 1x1, 0x0, negative) and clamps rotated freeform items', () => {
    expect(classifyAspect(100, 1000)).toBe('other');
    expect(classifyAspect(1000, 100)).toBe('other');
    expect(classifyAspect(1, 1)).toBe('1:1');
    expect(classifyAspect(0, 0)).toBe('other');
    expect(classifyAspect(-50, 100)).toBe('other');
    expect(classifyAspect(Number.NaN, 100)).toBe('other');

    const photos = [
      makePhoto('tall', 100, 1000),
      makePhoto('pano', 1000, 100),
      makePhoto('sq', 1, 1),
      makePhoto('zero', 0, 0),
    ];

    const { pages } = importPhotosIntoMonthlyProject(
      [createEmptyGridPage('portrait', 'g1')],
      photos,
      'portrait',
    );
    const plainPages = pages.filter((p): p is PlainPage => p.kind === 'plain');
    expect(plainPages.length).toBeGreaterThanOrEqual(1);

    for (const pp of plainPages) {
      for (const item of pp.items) {
        expect(item.x).toBeGreaterThanOrEqual(0);
        expect(item.y).toBeGreaterThanOrEqual(0);
        expect(item.x + item.width).toBeLessThanOrEqual(1 + 1e-6);
        expect(item.y + item.height).toBeLessThanOrEqual(1 + 1e-6);

        const rot = rotateFreeformItem(item, 90, 'portrait');
        expect(rot.x).toBeGreaterThanOrEqual(0);
        expect(rot.y).toBeGreaterThanOrEqual(0);
        expect(rot.x + rot.width).toBeLessThanOrEqual(1 + 1e-6);
        expect(rot.y + rot.height).toBeLessThanOrEqual(1 + 1e-6);
      }

      for (let i = 0; i < pp.items.length; i += 1) {
        for (let j = i + 1; j < pp.items.length; j += 1) {
          expect(rectsOverlap(pp.items[i]!, pp.items[j]!)).toBe(false);
        }
      }
    }

    const dropped = addPhotosToPlainPage(
      [createEmptyPlainPage('p1')],
      'p1',
      [photos[1]!],
      'portrait',
    );
    const fullBleed = {
      ...(dropped.pages[0] as PlainPage).items[0]!,
      x: 0.02,
      y: 0.02,
      width: 0.95,
      height: 0.85,
    };
    const rotFull = rotateFreeformItem(fullBleed, 90, 'portrait');
    expect(rotFull.x).toBeGreaterThanOrEqual(0);
    expect(rotFull.y).toBeGreaterThanOrEqual(0);
    expect(rotFull.x + rotFull.width).toBeLessThanOrEqual(1 + 1e-6);
    expect(rotFull.y + rotFull.height).toBeLessThanOrEqual(1 + 1e-6);
  });

  it('keeps swapGridSlots, swapZinePages, deleteMonthlyPage, and trailing plain imports safe on invalid/boundary inputs', () => {
    const g1 = createEmptyGridPage('portrait', 'g1');
    const g2 = createEmptyGridPage('portrait', 'g2');
    const p1 = createEmptyPlainPage('p1');
    g1.slots[0] = { photoId: 'a', rotation: 0, fitMode: 'cover' };
    const list = [g1, g2, p1];

    expect(swapGridSlots(list, { pageId: 'g1', slotIndex: 0 }, { pageId: 'p1', slotIndex: 0 })).toBe(
      list,
    );
    expect(
      swapGridSlots(list, { pageId: 'g1', slotIndex: -1 }, { pageId: 'g2', slotIndex: 0 }),
    ).toBe(list);
    expect(
      swapGridSlots(list, { pageId: 'g1', slotIndex: 0 }, { pageId: 'g2', slotIndex: 20 }),
    ).toBe(list);
    expect(
      swapGridSlots(list, { pageId: 'g1', slotIndex: Number.NaN }, { pageId: 'g2', slotIndex: 0 }),
    ).toBe(list);

    const zPages = [1, 2, 3, 4].map((n) => createEmptyZinePage(n, `z-${n}`));
    expect(swapZinePages(zPages, 'z-1', 'missing')).toBe(zPages);

    const onePage = deleteMonthlyPage(deleteMonthlyPage(list, 'p1'), 'g2');
    expect(onePage).toHaveLength(1);
    expect(deleteMonthlyPage(onePage, 'g1')).toHaveLength(1);

    // Partially-filled grid + trailing plain page receiving mixed import
    const partialGrid = createEmptyGridPage('portrait', 'pg1');
    for (let i = 0; i < 18; i += 1) {
      partialGrid.slots[i] = { photoId: `old-${i}`, rotation: 0, fitMode: 'cover' };
    }
    const tailPlain = createEmptyPlainPage('tp1');
    tailPlain.items.push({
      id: 'old-item',
      photoId: 'old-odd',
      x: 0.04,
      y: 0.03,
      width: 0.4,
      height: 0.3,
      rotation: 0,
      fitMode: 'contain',
      zIndex: 1,
    });

    const incoming = [
      ...Array.from({ length: 5 }, (_, i) => makePhoto(`new-v-${i}`, 1080, 1920)),
      makePhoto('new-odd', 1000, 1000),
    ];
    const imported = importPhotosIntoMonthlyProject(
      [partialGrid, tailPlain],
      incoming,
      'portrait',
      { keepRatioPagesSeparate: true },
    );
    expect(imported.pages.map((p) => p.kind)).toEqual(['grid', 'grid', 'grid', 'plain']);
  });

  it('exports empty projects, 55-photo multi-page PDFs with 0mm seams, WinAnsi/CRLF/emoji labels, and 180deg zine annotations', async () => {
    const emptyProj = createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: '' });
    emptyProj.monthlyPages = [];
    const emptyPdf = await PDFDocument.load(await buildMonthlyPdfBytes(emptyProj, async () => null));
    expect(emptyPdf.getPageCount()).toBe(1);
    expect(emptyPdf.getPage(0).getWidth()).toBeCloseTo(A4_PORTRAIT_PT.width, 2);

    const photos = [
      ...Array.from({ length: 40 }, (_, i) => makePhoto(`v-${i}`, 1080, 1920)),
      ...Array.from({ length: 5 }, (_, i) => makePhoto(`h-${i}`, 1920, 1080)),
      ...Array.from({ length: 10 }, (_, i) => makePhoto(`odd-${i}`, 1200 + i * 50, 1000)),
    ];
    let proj = createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Stress 🎉 \n' });
    proj = projectReducer(proj, { type: 'IMPORT_PHOTOS', photos });
    proj.monthlyPages[0]!.labels.push({
      id: 'lbl-tricky',
      text: 'Line1\r\nLine2\rLine3\tTab\x00Null\x1bEsc 👨‍👩‍👧‍👦 café naïve 東京 €100 ™ ✓',
      x: 0.1,
      y: 0.1,
      fontSizePt: 14,
      color: 'bad-hex',
      fontFamily: 'sans',
      rotation: 0,
    });

    const bytes = await buildMonthlyPdfBytes(proj, async (id) =>
      id.startsWith('h-')
        ? { format: 'png' as const, bytes: TINY_PNG_BYTES }
        : { format: 'jpg' as const, bytes: TINY_JPEG_BYTES },
    );
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(proj.monthlyPages.length);

    const p1Stream = getPageStreamText(doc, 0);
    const reMatches = [
      ...p1Stream.matchAll(/([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+re/g),
    ];
    expect(reMatches).toHaveLength(20);
    for (let idx = 0; idx < 20; idx += 1) {
      const [, rx, ry, rw, rh] = reMatches[idx]!.map(Number);
      const expected = getSlotRectPt(idx, 'portrait');
      expect(rx).toBeCloseTo(expected.x, 2);
      expect(ry).toBeCloseTo(expected.yBottom, 2);
      expect(rw).toBeCloseTo(expected.width, 2);
      expect(rh).toBeCloseTo(expected.height, 2);
    }

    const zPhotos = Array.from({ length: 8 }, (_, i) => makePhoto(`zp-${i + 1}`, 1920, 1080));
    const zPages = importPhotosIntoZineProject([], zPhotos);
    zPages[1]!.strokes.push({
      id: 'st-rot',
      color: '#C2492D',
      widthPt: 2,
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.9, y: 0.8 },
      ],
    });
    zPages[1]!.labels.push({
      id: 'lb-rot',
      text: 'P2 Upside\nDown 🎉',
      x: 0.2,
      y: 0.25,
      fontSizePt: 14,
      color: '#2B2118',
      fontFamily: 'mono',
      rotation: 0,
    });
    const zProj = createEmptyProject({ mode: 'zine', orientation: 'portrait', title: '8p' });
    zProj.zinePages = zPages;
    zProj.showCutGuides = true;
    const zDoc = await PDFDocument.load(
      await buildZinePdfBytes(zProj, async () => ({ format: 'png', bytes: TINY_PNG_BYTES })),
    );
    expect(zDoc.getPageCount()).toBe(1);
    const zStream = getPageStreamText(zDoc, 0);
    expect(zStream).toContain('820.84275 357.168');
    expect(zStream).toContain('652.46475 535.752');
  });

  it('never crashes when parsing malformed, truncated, or fuzzed JPEG EXIF APP1 buffers', () => {
    const malformed = [
      new Uint8Array(0),
      new Uint8Array([0xff]),
      new Uint8Array([0xff, 0xd8]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x00]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]),
      new Uint8Array([
        0xff, 0xd8, 0xff, 0xe1, 0x00, 0x12, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x49, 0x49, 0x2a,
        0x00, 0xff, 0xff, 0xff, 0xff,
      ]),
      new Uint8Array([
        0xff, 0xd8, 0xff, 0xe1, 0x00, 0x14, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x49, 0x49, 0x2a,
        0x00, 0x08, 0x00, 0x00, 0x00, 0xff, 0xff,
      ]),
    ];
    for (const buf of malformed) {
      expect(() => readJpegExifOrientation(buf)).not.toThrow();
    }
    for (let i = 0; i < 250; i += 1) {
      const len = 2 + (i % 64);
      const rand = new Uint8Array(len);
      rand[0] = 0xff;
      rand[1] = 0xd8;
      for (let j = 2; j < len; j += 1) {
        rand[j] = (i * 31 + j * 17) & 0xff;
      }
      if (len > 4) {
        rand[2] = 0xff;
        rand[3] = 0xe1;
      }
      expect(() => readJpegExifOrientation(rand)).not.toThrow();
    }
  });

  it('clamps PlainPage move/resize, preserves aspect across 4x90deg rotations, and matches PDF export clip rects', async () => {
    let proj = createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Plain Parity' });
    const odd43 = makePhoto('odd-43', 1600, 1200);
    proj = projectReducer(proj, { type: 'IMPORT_PHOTOS', photos: [odd43] });

    const plainPage = proj.monthlyPages.find((p): p is PlainPage => p.kind === 'plain')!;
    const item = plainPage.items[0]!;
    const origPhysRatio =
      (item.width * A4_PORTRAIT_PT.width) / (item.height * A4_PORTRAIT_PT.height);
    expect(origPhysRatio).toBeCloseTo(4 / 3, 4);

    // 4x90deg rotation cycle returns to exact original dimensions and 0deg
    let cycled = item;
    for (let i = 0; i < 4; i += 1) {
      cycled = rotateFreeformItem(cycled, 90, 'portrait');
    }
    expect(cycled.rotation).toBe(0);
    expect(cycled.width).toBeCloseTo(item.width, 6);
    expect(cycled.height).toBeCloseTo(item.height, 6);

    // Negative and overflowing move coordinates clamp within [0, 1 - size]
    proj = projectReducer(proj, {
      type: 'MOVE_PLAIN_ITEM',
      pageId: plainPage.id,
      itemId: item.id,
      x: -0.25,
      y: 1.5,
    });
    const moved = (proj.monthlyPages.find((p) => p.id === plainPage.id) as PlainPage).items[0]!;
    expect(moved.x).toBe(0);
    expect(moved.y).toBeCloseTo(1 - moved.height, 6);

    // Resize clamps min (0.02), max (1), and keeps item within [0, 1]
    proj = projectReducer(proj, {
      type: 'RESIZE_PLAIN_ITEM',
      pageId: plainPage.id,
      itemId: item.id,
      bounds: { x: 0.9, y: 0.9, width: 0.3, height: 0.005 },
    });
    const resized = (proj.monthlyPages.find((p) => p.id === plainPage.id) as PlainPage).items[0]!;
    expect(resized.width).toBeCloseTo(0.3, 6);
    expect(resized.height).toBeCloseTo(0.02, 6);
    expect(resized.x).toBeCloseTo(0.7, 6);
    expect(resized.y).toBeCloseTo(0.9, 6);

    // Exported PDF clip rectangle matches normalized item coordinates
    const pdfBytes = await buildMonthlyPdfBytes(proj, async () => ({
      format: 'png',
      bytes: TINY_PNG_BYTES,
    }));
    const doc = await PDFDocument.load(pdfBytes);
    const plainIdx = proj.monthlyPages.findIndex((p) => p.id === plainPage.id);
    const stream = getPageStreamText(doc, plainIdx);
    const reMatches = [
      ...stream.matchAll(/([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+re/g),
    ];
    expect(reMatches).toHaveLength(1);
    const [, rx, ry, rw, rh] = reMatches[0]!.map(Number);
    expect(rx).toBeCloseTo(resized.x * A4_PORTRAIT_PT.width, 2);
    expect(ry).toBeCloseTo(
      A4_PORTRAIT_PT.height - (resized.y + resized.height) * A4_PORTRAIT_PT.height,
      2,
    );
    expect(rw).toBeCloseTo(resized.width * A4_PORTRAIT_PT.width, 2);
    expect(rh).toBeCloseTo(resized.height * A4_PORTRAIT_PT.height, 2);
  });

  it('preserves PlainPage FreeformItem physical aspect ratio and bounds when toggling orientation', async () => {
    let proj = projectReducer(
      createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Orient Flip' }),
      { type: 'SET_KEEP_RATIO_SEPARATE', separate: true },
    );
    const photos = [
      makePhoto('v1', 1080, 1920),
      makePhoto('h1', 1920, 1080),
      makePhoto('sq1', 1000, 1000),
      makePhoto('r43', 1600, 1200),
    ];
    proj = projectReducer(proj, { type: 'IMPORT_PHOTOS', photos });

    // Toggle portrait -> landscape
    proj = projectReducer(proj, { type: 'SET_ORIENTATION', orientation: 'landscape' });
    const lGrid = proj.monthlyPages[0] as GridPage;
    expect(lGrid.cols).toBe(4);
    expect(lGrid.rows).toBe(5);
    expect(lGrid.slots.find((s) => s?.photoId === 'v1')?.rotation).toBe(90); // 9:16 rotates 90° in landscape
    expect(lGrid.slots.find((s) => s?.photoId === 'h1')?.rotation).toBe(0); // 16:9 stays 0° in landscape

    const lPlain = proj.monthlyPages.find((p): p is PlainPage => p.kind === 'plain');
    if (lPlain) {
      for (const item of lPlain.items) {
      const asset = proj.photos[item.photoId]!;
      const physicalRatio =
        (item.width * A4_LANDSCAPE_PT.width) / (item.height * A4_LANDSCAPE_PT.height);
      expect(physicalRatio).toBeCloseTo(asset.aspectRatio, 3);
      expect(item.x).toBeGreaterThanOrEqual(0);
      expect(item.y).toBeGreaterThanOrEqual(0);
      expect(item.x + item.width).toBeLessThanOrEqual(1 + 1e-6);
        expect(item.y + item.height).toBeLessThanOrEqual(1 + 1e-6);
      }
    }

    // Export landscape PDF and verify 4x5 grid cell clip coordinates
    const lDoc = await PDFDocument.load(
      await buildMonthlyPdfBytes(proj, async () => ({ format: 'png', bytes: TINY_PNG_BYTES })),
    );
    expect(lDoc.getPage(0).getWidth()).toBeCloseTo(A4_LANDSCAPE_PT.width, 2);
    expect(lDoc.getPage(0).getHeight()).toBeCloseTo(A4_LANDSCAPE_PT.height, 2);
    const lStream = getPageStreamText(lDoc, 0);
    const reMatches = [
      ...lStream.matchAll(/([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+([-0-9.]+)\s+re/g),
    ];
    expect(reMatches).toHaveLength(2);
    const [, rx1, ry1, rw1, rh1] = reMatches[1]!.map(Number);
    const expectedSlot1 = getSlotRectPt(1, 'landscape');
    expect(rx1).toBeCloseTo(expectedSlot1.x, 2);
    expect(ry1).toBeCloseTo(expectedSlot1.yBottom, 2);
    expect(rw1).toBeCloseTo(expectedSlot1.width, 2);
    expect(rh1).toBeCloseTo(expectedSlot1.height, 2);
  });

  it('expands zine dynamically to 20 pages via +4 signatures and exports 10-page saddle-stitch PDF covering 1..20', async () => {
    let zinePages = importPhotosIntoZineProject(
      [],
      Array.from({ length: 16 }, (_, i) => makePhoto(`zp-${i + 1}`, 1080, 1920)),
    );
    expect(zinePages).toHaveLength(16);
    zinePages = addZineSignature(zinePages);
    expect(zinePages).toHaveLength(20);
    expect(zinePages.map((p) => p.pageNumber)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );

    const plan20 = buildZineImposition(20);
    expect(plan20.layoutKind).toBe('saddle-stitch');
    expect(plan20.sheetCount).toBe(5);
    expect(plan20.pdfPageCount).toBe(10);
    const seen = plan20.sheets.flatMap((s) => s.panels.map((p) => p.pageNumber));
    expect(new Set(seen).size).toBe(20);

    const proj = createEmptyProject({ mode: 'zine', orientation: 'portrait', title: '20p Zine' });
    proj.zinePages = zinePages;
    const doc = await PDFDocument.load(
      await buildZinePdfBytes(proj, async () => ({ format: 'png', bytes: TINY_PNG_BYTES })),
    );
    expect(doc.getPageCount()).toBe(10);
    for (const page of doc.getPages()) {
      expect(page.getWidth()).toBeCloseTo(A4_LANDSCAPE_PT.width, 2);
      expect(page.getHeight()).toBeCloseTo(A4_LANDSCAPE_PT.height, 2);
    }
  });

  it('maps AnnotationLayer stroke & rotated text label coordinates accurately on Monthly and 180deg Zine PDFs', async () => {
    const proj = createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Annot' });
    proj.monthlyPages[0]!.strokes.push({
      id: 's1',
      color: '#2B2118',
      widthPt: 4,
      points: [
        { x: 0.25, y: 0.2 },
        { x: 0.75, y: 0.8 },
      ],
    });
    proj.monthlyPages[0]!.labels.push(
      {
        id: 'l0',
        text: 'Rot0',
        x: 0.1,
        y: 0.1,
        fontSizePt: 20,
        color: '#2B2118',
        fontFamily: 'sans',
        rotation: 0,
      },
      {
        id: 'l90',
        text: 'Rot90',
        x: 0.5,
        y: 0.5,
        fontSizePt: 20,
        color: '#2B2118',
        fontFamily: 'sans',
        rotation: 90,
      },
    );

    const mDoc = await PDFDocument.load(
      await buildMonthlyPdfBytes(proj, async () => null),
    );
    const mStream = getPageStreamText(mDoc, 0);
    // Stroke endpoints: (0.25 * 595.28, 841.89 - 0.2 * 841.89) -> (0.75 * 595.28, 841.89 - 0.8 * 841.89)
    const mMove = mStream.match(/([-0-9.]+)\s+([-0-9.]+)\s+m/);
    const mLine = mStream.match(/([-0-9.]+)\s+([-0-9.]+)\s+l/);
    expect(Number(mMove?.[1])).toBeCloseTo(148.82, 3);
    expect(Number(mMove?.[2])).toBeCloseTo(673.512, 3);
    expect(Number(mLine?.[1])).toBeCloseTo(446.46, 3);
    expect(Number(mLine?.[2])).toBeCloseTo(168.378, 3);

    const mTms = [
      ...mStream.matchAll(
        /[-0-9.eE]+\s+[-0-9.eE]+\s+[-0-9.eE]+\s+[-0-9.eE]+\s+([-0-9.]+)\s+([-0-9.]+)\s+Tm/g,
      ),
    ];
    expect(mTms).toHaveLength(2);
    // Rot0 baseline: x = 0.1 * 595.28 = 59.528, y = (841.89 - 0.1 * 841.89) - 0.85 * 20 = 740.701
    expect(Number(mTms[0]?.[1])).toBeCloseTo(59.528, 3);
    expect(Number(mTms[0]?.[2])).toBeCloseTo(740.701, 3);
    // Rot90 baseline: x = 0.5 * 595.28 - 17 = 280.64, y = 0.5 * 841.89 = 420.945
    expect(Number(mTms[1]?.[1])).toBeCloseTo(280.64, 3);
    expect(Number(mTms[1]?.[2])).toBeCloseTo(420.945, 3);

    // 8-page Zine panel P2 (top row, right-most col x=0.75..1, y=0..0.5, rotation=180)
    const zProj = createEmptyProject({ mode: 'zine', orientation: 'portrait', title: 'ZAnnot' });
    zProj.zinePages = Array.from({ length: 8 }, (_, i) => createEmptyZinePage(i + 1, `zp-${i + 1}`));
    zProj.zinePages[1]!.labels.push({
      id: 'zl-180',
      text: 'FlipLabel',
      x: 0.2,
      y: 0.25,
      fontSizePt: 20,
      color: '#2B2118',
      fontFamily: 'sans',
      rotation: 0,
    });
    const zDoc = await PDFDocument.load(await buildZinePdfBytes(zProj, async () => null));
    const zStream = getPageStreamText(zDoc, 0);
    // panelX = 0.75 * 841.89 = 631.4175, panelW = 210.4725, panelY = 297.64, panelH = 297.64
    // anchorX = 631.4175 + 0.8 * 210.4725 = 799.7955
    // anchorY = 297.64 + 0.25 * 297.64 = 372.05; + 0.85 * 20 = 389.05
    const zTms = [
      ...zStream.matchAll(
        /[-0-9.eE]+\s+[-0-9.eE]+\s+[-0-9.eE]+\s+[-0-9.eE]+\s+([-0-9.]+)\s+([-0-9.]+)\s+Tm/g,
      ),
    ];
    expect(zTms).toHaveLength(1);
    expect(Number(zTms[0]?.[1])).toBeCloseTo(799.7955, 3);
    expect(Number(zTms[0]?.[2])).toBeCloseTo(389.05, 3);
  });

  it('isolates db.ts cascade deletes across projects, preserves shared photo refs on delete, and sanitizes filenames', async () => {
    const pA = {
      ...createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Proj A' }),
      keepRatioPagesSeparate: true,
    };
    const pB = createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Proj B' });
    const shared = makePhoto('shared-photo', 1080, 1920);
    const unique = makePhoto('unique-photo', 1000, 1000);

    // Place shared photo in TWO grid slots and ONE plain item
    let proj = projectReducer(pA, { type: 'IMPORT_PHOTOS', photos: [shared, unique] });
    const gridId = proj.monthlyPages[0]!.id;
    const plainId = proj.monthlyPages[1]!.id;
    proj = projectReducer(proj, {
      type: 'PLACE_PHOTO_IN_SLOT',
      pageId: gridId,
      slotIndex: 5,
      photo: shared,
    });
    expect(Object.keys(proj.photos)).toContain('shared-photo');

    // Deleting slot 0 keeps shared-photo because slot 5 still references it
    proj = projectReducer(proj, {
      type: 'DELETE_ITEM',
      target: { kind: 'grid-slot', pageId: gridId, slotIndex: 0 },
    });
    expect(proj.photos['shared-photo']).toBeDefined();

    // Deleting the plain page prunes unique-photo, keeps shared-photo
    proj = projectReducer(proj, { type: 'DELETE_MONTHLY_PAGE', pageId: plainId });
    expect(proj.photos['unique-photo']).toBeUndefined();
    expect(proj.photos['shared-photo']).toBeDefined();

    // Deleting last grid reference prunes shared-photo
    proj = projectReducer(proj, {
      type: 'DELETE_ITEM',
      target: { kind: 'grid-slot', pageId: gridId, slotIndex: 5 },
    });
    expect(proj.photos['shared-photo']).toBeUndefined();

    // db.ts in-memory cascade delete isolates proj A blobs from proj B blobs
    await saveProject(pA);
    await saveProject(pB);
    await savePhotoBlob({
      id: 'blob-a-1',
      projectId: pA.id,
      fullBlob: new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
      thumbBlob: new Blob([TINY_JPEG_BYTES], { type: 'image/jpeg' }),
    });
    await savePhotoBlob({
      id: 'blob-b-1',
      projectId: pB.id,
      fullBlob: new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
      thumbBlob: new Blob([TINY_JPEG_BYTES], { type: 'image/jpeg' }),
    });

    await deleteProject(pA.id);
    expect(await loadProject(pA.id)).toBeNull();
    expect(await loadPhotoBlob('blob-a-1')).toBeNull();
    expect(await loadProject(pB.id)).not.toBeNull();
    expect(await loadPhotoBlob('blob-b-1')).not.toBeNull();
    const summaries = await listProjectSummaries();
    expect(summaries.some((s) => s.id === pA.id)).toBe(false);
    expect(summaries.some((s) => s.id === pB.id)).toBe(true);
    await deleteProject(pB.id);

    expect(sanitizeFilename('')).toBe('monthly-print.pdf');
    expect(sanitizeFilename('🎉✨')).toBe('monthly-print.pdf');
    expect(sanitizeFilename('April 2k26.PDF')).toBe('april-2k26.pdf');
  });
});
