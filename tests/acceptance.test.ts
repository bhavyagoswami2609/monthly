import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  buildZineImposition,
  classifyAspect,
  computeZinePageCount,
  createEmptyGridPage,
  getGridDimensions,
  getSlotRectNormalized,
  getSlotRectPt,
  getZineFoldingGuide,
  importPhotosIntoMonthlyProject,
  importPhotosIntoZineProject,
  swapGridSlots,
  swapZinePages,
} from '../src/engine';
import { buildProjectPdfBytes } from '../src/export/pdfExporter';
import { createEmptyProject, projectReducer } from '../src/state/useProjectStore';
import {
  A4_LANDSCAPE_PT,
  A4_PORTRAIT_PT,
  type GridPage,
  type Orientation,
  type PhotoAsset,
  type PlainPage,
} from '../src/types/project';

const TINY_PNG_BYTES = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

function makePhoto(id: string, width: number, height: number): PhotoAsset {
  return {
    id,
    name: `${id}.png`,
    mimeType: 'image/png',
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

describe('Gate 1 black-box acceptance criteria', () => {
  it.each<{
    orientation: Orientation;
    expectedCols: number;
    expectedRows: number;
    pagePt: { width: number; height: number };
  }>([
    { orientation: 'portrait', expectedCols: 5, expectedRows: 4, pagePt: A4_PORTRAIT_PT },
    { orientation: 'landscape', expectedCols: 4, expectedRows: 5, pagePt: A4_LANDSCAPE_PT },
  ])(
    'enforces 0mm edge-to-edge 20-slot grid geometry in $orientation mode',
    ({ orientation, expectedCols, expectedRows, pagePt }) => {
      const dims = getGridDimensions(orientation);
      expect(dims.cols).toBe(expectedCols);
      expect(dims.rows).toBe(expectedRows);
      expect(dims.capacity).toBe(20);
      expect(dims.pagePt).toEqual(pagePt);

      const ptRects = Array.from({ length: 20 }, (_, i) => getSlotRectPt(i, orientation));
      const normRects = Array.from({ length: 20 }, (_, i) =>
        getSlotRectNormalized(i, orientation),
      );

      // Verify exact edge-to-edge tiling with zero gaps (0mm) in both pt and normalized coords
      for (let r = 0; r < expectedRows; r += 1) {
        for (let c = 0; c < expectedCols; c += 1) {
          const idx = r * expectedCols + c;
          const pt = ptRects[idx]!;
          const norm = normRects[idx]!;

          expect(pt.width).toBeCloseTo(pagePt.width / expectedCols, 5);
          expect(pt.height).toBeCloseTo(pagePt.height / expectedRows, 5);

          if (c < expectedCols - 1) {
            const rightPt = ptRects[idx + 1]!;
            const rightNorm = normRects[idx + 1]!;
            expect(pt.x + pt.width).toBeCloseTo(rightPt.x, 5);
            expect(norm.x + norm.width).toBeCloseTo(rightNorm.x, 6);
          } else {
            expect(pt.x + pt.width).toBeCloseTo(pagePt.width, 4);
            expect(norm.x + norm.width).toBeCloseTo(1, 6);
          }

          if (r < expectedRows - 1) {
            const belowPt = ptRects[idx + expectedCols]!;
            const belowNorm = normRects[idx + expectedCols]!;
            expect(pt.yTop + pt.height).toBeCloseTo(belowPt.yTop, 5);
            expect(pt.yBottom).toBeCloseTo(belowPt.yBottom + belowPt.height, 5);
            expect(norm.y + norm.height).toBeCloseTo(belowNorm.y, 6);
          } else {
            expect(pt.yTop + pt.height).toBeCloseTo(pagePt.height, 4);
            expect(pt.yBottom).toBeCloseTo(0, 5);
            expect(norm.y + norm.height).toBeCloseTo(1, 6);
          }
        }
      }

      // Total area covered equals 100% of A4 sheet
      const totalPtArea = ptRects.reduce((sum, r) => sum + r.width * r.height, 0);
      expect(totalPtArea).toBeCloseTo(pagePt.width * pagePt.height, 2);
    },
  );

  it.each<{
    orientation: Orientation;
    pagePt: { width: number; height: number };
    expected916Rotation: 0 | 90;
    expected169Rotation: 0 | 90;
  }>([
    {
      orientation: 'portrait',
      pagePt: A4_PORTRAIT_PT,
      expected916Rotation: 0,
      expected169Rotation: 90,
    },
    {
      orientation: 'landscape',
      pagePt: A4_LANDSCAPE_PT,
      expected916Rotation: 90,
      expected169Rotation: 0,
    },
  ])(
    'routes 9:16, 16:9, and non-9:16 photos accurately in $orientation mode',
    async ({ orientation, pagePt, expected916Rotation, expected169Rotation }) => {
      const photos: PhotoAsset[] = [
        makePhoto('p-916', 1080, 1920),
        makePhoto('p-169', 1920, 1080),
        makePhoto('odd-43', 1600, 1200),
        makePhoto('odd-11', 1000, 1000),
        makePhoto('odd-pano', 3000, 1000),
      ];

      const { pages } = importPhotosIntoMonthlyProject(
        [createEmptyGridPage(orientation, 'g-init')],
        photos,
        orientation,
        { keepRatioPagesSeparate: true },
      );

      expect(pages[0]?.kind).toBe('grid');
      expect(pages.at(-1)?.kind).toBe('plain');
      const grid = pages[0] as GridPage;
      const plain = pages.at(-1) as PlainPage;

      const slot916 = grid.slots.find((s) => s?.photoId === 'p-916');
      const slot169 = grid.slots.find((s) => s?.photoId === 'p-169');
      expect(slot916?.rotation).toBe(expected916Rotation);
      expect(slot169?.rotation).toBe(expected169Rotation);
      expect(grid.slots.slice(2).every((s) => s === null)).toBe(true);

      // Truly irregular photos (3000x1000 panorama) route to trailing plain page at exact aspect ratio
      expect(plain.items.map((item) => item.photoId)).toEqual(['odd-pano']);
      for (const item of plain.items) {
        const asset = photos.find((p) => p.id === item.photoId)!;
        const physicalRatio = (item.width * pagePt.width) / (item.height * pagePt.height);
        expect(physicalRatio).toBeCloseTo(asset.aspectRatio, 4);
        expect(item.x).toBeGreaterThanOrEqual(0);
        expect(item.y).toBeGreaterThanOrEqual(0);
        expect(item.x + item.width).toBeLessThanOrEqual(1 + 1e-6);
        expect(item.y + item.height).toBeLessThanOrEqual(1 + 1e-6);
      }

      for (let i = 0; i < plain.items.length; i += 1) {
        for (let j = i + 1; j < plain.items.length; j += 1) {
          expect(rectsOverlap(plain.items[i]!, plain.items[j]!)).toBe(false);
        }
      }

      // Export PDF to confirm vector output matches sheet dimensions
      let proj = createEmptyProject({ mode: 'monthly', orientation });
      proj = projectReducer(proj, { type: 'IMPORT_PHOTOS', photos });
      const pdfBytes = await buildProjectPdfBytes(proj, async () => ({
        format: 'png',
        bytes: TINY_PNG_BYTES,
      }));
      const doc = await PDFDocument.load(pdfBytes);
      // With auto-pack (default), all 5 photos fit onto 1 compact A4 sheet instead of wasting a 2nd page!
      expect(doc.getPageCount()).toBe(1);
      expect(doc.getPage(0).getWidth()).toBeCloseTo(pagePt.width, 2);
      expect(doc.getPage(0).getHeight()).toBeCloseTo(pagePt.height, 2);
    },
  );

  it('supports cross-page tap-to-swap back-and-forth without losing slot metadata', () => {
    const g1 = createEmptyGridPage('portrait', 'g1');
    const g2 = createEmptyGridPage('portrait', 'g2');
    g1.slots[2] = { photoId: 'strip-a', rotation: 0, fitMode: 'cover' };
    g2.slots[14] = { photoId: 'strip-b', rotation: 90, fitMode: 'contain' };

    // Swap g1[2] <-> g2[14]
    const forward = swapGridSlots(
      [g1, g2],
      { pageId: 'g1', slotIndex: 2 },
      { pageId: 'g2', slotIndex: 14 },
    );
    expect((forward[0] as GridPage).slots[2]).toEqual({
      photoId: 'strip-b',
      rotation: 90,
      fitMode: 'contain',
    });
    expect((forward[1] as GridPage).slots[14]).toEqual({
      photoId: 'strip-a',
      rotation: 0,
      fitMode: 'cover',
    });

    // Swap back g2[14] <-> g1[2] restores original state
    const restored = swapGridSlots(
      forward,
      { pageId: 'g2', slotIndex: 14 },
      { pageId: 'g1', slotIndex: 2 },
    );
    expect((restored[0] as GridPage).slots[2]).toEqual(g1.slots[2]);
    expect((restored[1] as GridPage).slots[14]).toEqual(g2.slots[14]);

    // Swap filled -> empty across pages, then back empty <- filled
    const movedToEmpty = swapGridSlots(
      restored,
      { pageId: 'g1', slotIndex: 2 },
      { pageId: 'g2', slotIndex: 19 },
    );
    expect((movedToEmpty[0] as GridPage).slots[2]).toBeNull();
    expect((movedToEmpty[1] as GridPage).slots[19]).toEqual(g1.slots[2]);

    const movedBack = swapGridSlots(
      movedToEmpty,
      { pageId: 'g2', slotIndex: 19 },
      { pageId: 'g1', slotIndex: 2 },
    );
    expect((movedBack[0] as GridPage).slots[2]).toEqual(g1.slots[2]);
    expect((movedBack[1] as GridPage).slots[19]).toBeNull();

    // Zine panel swap back-and-forth
    const zine8 = importPhotosIntoZineProject(
      [],
      Array.from({ length: 6 }, (_, i) => makePhoto(`zp-${i + 1}`, 1080, 1920)),
    );
    const zForward = swapZinePages(zine8, zine8[0]!.id, zine8[7]!.id);
    expect(zForward[0]?.item).toBeNull();
    expect(zForward[7]?.item?.photoId).toBe('zp-1');

    const zBack = swapZinePages(zForward, zine8[7]!.id, zine8[0]!.id);
    expect(zBack[0]?.item?.photoId).toBe('zp-1');
    expect(zBack[7]?.item).toBeNull();
  });

  it.each<{
    pageCount: 4 | 8 | 12 | 16;
    expectedKind: '4-page-folio' | '8-page-pocket' | 'saddle-stitch';
    expectedSteps: number;
    expectedDoubleSided: boolean;
    expectedPdfPages: number;
    expectedDiagrams: string[];
  }>([
    {
      pageCount: 4,
      expectedKind: '4-page-folio',
      expectedSteps: 2,
      expectedDoubleSided: true,
      expectedPdfPages: 2,
      expectedDiagrams: ['folio-print', 'folio-fold'],
    },
    {
      pageCount: 8,
      expectedKind: '8-page-pocket',
      expectedSteps: 5,
      expectedDoubleSided: false,
      expectedPdfPages: 1,
      expectedDiagrams: [
        'pocket-print',
        'pocket-cut',
        'pocket-long-fold',
        'pocket-cross',
        'pocket-collapse',
      ],
    },
    {
      pageCount: 12,
      expectedKind: 'saddle-stitch',
      expectedSteps: 4,
      expectedDoubleSided: true,
      expectedPdfPages: 6,
      expectedDiagrams: ['saddle-print', 'saddle-stack', 'saddle-fold', 'saddle-staple'],
    },
    {
      pageCount: 16,
      expectedKind: 'saddle-stitch',
      expectedSteps: 4,
      expectedDoubleSided: true,
      expectedPdfPages: 8,
      expectedDiagrams: ['saddle-print', 'saddle-stack', 'saddle-fold', 'saddle-staple'],
    },
  ])(
    'validates $pageCount-page mini-zine imposition tiling and folding guide structure',
    ({
      pageCount,
      expectedKind,
      expectedSteps,
      expectedDoubleSided,
      expectedPdfPages,
      expectedDiagrams,
    }) => {
      expect(computeZinePageCount(pageCount - 1)).toBe(pageCount);
      expect(computeZinePageCount(pageCount)).toBe(pageCount);

      const plan = buildZineImposition(pageCount);
      expect(plan.layoutKind).toBe(expectedKind);
      expect(plan.doubleSided).toBe(expectedDoubleSided);
      expect(plan.pdfPageCount).toBe(expectedPdfPages);
      expect(plan.sheetPt).toEqual(A4_LANDSCAPE_PT);

      // Every PDF sheet's panels must tile the 1x1 normalized sheet without overlap
      for (const sheet of plan.sheets) {
        const areaSum = sheet.panels.reduce((sum, p) => sum + p.width * p.height, 0);
        expect(areaSum).toBeCloseTo(1, 6);
        for (let i = 0; i < sheet.panels.length; i += 1) {
          for (let j = i + 1; j < sheet.panels.length; j += 1) {
            expect(rectsOverlap(sheet.panels[i]!, sheet.panels[j]!)).toBe(false);
          }
        }
      }

      // Saddle-stitch sheets: front/back pairs sum to N + 1
      if (expectedKind === 'saddle-stitch' || expectedKind === '4-page-folio') {
        for (const sheet of plan.sheets) {
          expect(sheet.panels).toHaveLength(2);
          const left = sheet.panels[0]!.pageNumber;
          const right = sheet.panels[1]!.pageNumber;
          expect(left + right).toBe(pageCount + 1);
        }
      }

      const guide = getZineFoldingGuide(pageCount);
      expect(guide.pageCount).toBe(pageCount);
      expect(guide.layoutKind).toBe(expectedKind);
      expect(guide.summary.length).toBeGreaterThan(10);
      expect(guide.printNote.length).toBeGreaterThan(10);
      expect(guide.steps).toHaveLength(expectedSteps);
      expect(guide.steps.map((s) => s.stepNumber)).toEqual(
        Array.from({ length: expectedSteps }, (_, i) => i + 1),
      );
      expect(guide.steps.map((s) => s.diagramId)).toEqual(expectedDiagrams);
      for (const step of guide.steps) {
        expect(step.title.trim().length).toBeGreaterThan(0);
        expect(step.instruction.trim().length).toBeGreaterThan(0);
      }
    },
  );

  it('rejects invalid zine page counts in buildZineImposition', () => {
    for (const invalid of [0, 3, 5, 6, 10, -4]) {
      expect(() => buildZineImposition(invalid)).toThrow(RangeError);
    }
  });

  it('inserts new grid pages before trailing plain pages across multiple imports in landscape mode', () => {
    const firstBatch: PhotoAsset[] = [
      ...Array.from({ length: 18 }, (_, i) => makePhoto(`l1-${i}`, 1920, 1080)),
      makePhoto('odd-1', 1200, 1200),
    ];
    const first = importPhotosIntoMonthlyProject(
      [createEmptyGridPage('landscape', 'lg1')],
      firstBatch,
      'landscape',
      { keepRatioPagesSeparate: true },
    );
    expect(first.pages.map((p) => p.kind)).toEqual(['grid', 'grid']);

    const secondBatch: PhotoAsset[] = [
      ...Array.from({ length: 5 }, (_, i) => makePhoto(`l2-${i}`, 1080, 1920)),
      makePhoto('odd-2', 1600, 1200),
    ];
    const second = importPhotosIntoMonthlyProject(first.pages, secondBatch, 'landscape', {
      keepRatioPagesSeparate: true,
    });
    expect(second.pages[0]?.kind).toBe('grid');
    expect(second.pages.some((p) => p.kind === 'grid' && p.slots.some((s) => s?.photoId === 'l2-4'))).toBe(true);
    const g1 = second.pages[0] as GridPage;
    expect(g1.cols).toBe(4);
    expect(g1.rows).toBe(5);
    expect(g1.slots[18]?.rotation).toBe(90); // 9:16 photo rotated 90° in landscape
    expect(g1.slots[19]?.rotation).toBe(90);
  });
});
