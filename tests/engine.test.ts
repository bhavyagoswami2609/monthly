import { describe, expect, it } from 'vitest';
import {
  A4_LANDSCAPE_PT,
  A4_PORTRAIT_PT,
  type FreeformItem,
  type GridPage,
  type PhotoAsset,
  type PlainPage,
} from '../src/types/project';
import {
  addMonthlyPage,
  addPhotosToPlainPage,
  addZineSignature,
  buildZineImposition,
  classifyAspect,
  computeSnapPosition,
  computeZinePageCount,
  createEmptyGridPage,
  createEmptyPlainPage,
  createEmptyZinePage,
  createFrameItem,
  createFramedGridPlainPage,
  deleteMonthlyPage,
  duplicateFrameCopies,
  getAutoRotationForGrid,
  getGridDimensions,
  getSlotRectNormalized,
  getSlotRectPt,
  getZineFoldingGuide,
  importPhotosIntoMonthlyProject,
  importPhotosIntoZineProject,
  moveMonthlyItemToPage,
  packPhotosIntoFramePages,
  placePhotoInGridSlot,
  rotateFreeformItem,
  setProjectOrientation,
  sortPhotosChronologically,
  swapGridSlots,
  swapZinePages,
} from '../src/engine';

function makePhoto(id: string, width: number, height: number): PhotoAsset {
  return {
    id,
    name: `${id}.jpg`,
    mimeType: 'image/jpeg',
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

describe('aspect classification & grid geometry', () => {
  it('classifies exact 9:16, 16:9, tolerance boundaries, and other ratios', () => {
    // 9:16 / 16:9 exact and within tolerance
    expect(classifyAspect(1080, 1920)).toBe('9:16');
    expect(classifyAspect(1920, 1080)).toBe('16:9');
    expect(classifyAspect(9 * 1.05, 16)).toBe('9:16');
    expect(classifyAspect(16 * 1.05, 9)).toBe('16:9');

    // Common phone/camera capture ratios
    expect(classifyAspect(3000, 4000)).toBe('3:4');
    expect(classifyAspect(4000, 3000)).toBe('4:3');
    expect(classifyAspect(2000, 3000)).toBe('2:3');
    expect(classifyAspect(3000, 2000)).toBe('3:2');
    expect(classifyAspect(1080, 1350)).toBe('4:5');
    expect(classifyAspect(1350, 1080)).toBe('5:4');
    expect(classifyAspect(1000, 1000)).toBe('1:1');

    // Irregular / extreme ratios & invalid dimensions stay 'other'
    expect(classifyAspect(1080, 3200)).toBe('other'); // tall screenshot
    expect(classifyAspect(0, 100)).toBe('other');
  });

  it('computes auto-rotation for portrait and landscape grids', () => {
    expect(getAutoRotationForGrid('9:16', 'portrait')).toBe(0);
    expect(getAutoRotationForGrid('16:9', 'portrait')).toBe(90);
    expect(getAutoRotationForGrid('other', 'portrait')).toBe(0);

    expect(getAutoRotationForGrid('9:16', 'landscape')).toBe(90);
    expect(getAutoRotationForGrid('16:9', 'landscape')).toBe(0);
    expect(getAutoRotationForGrid('other', 'landscape')).toBe(0);
  });

  it('computes slot rects in PDF points and normalized coordinates', () => {
    expect(getGridDimensions('portrait')).toEqual({
      cols: 5,
      rows: 4,
      capacity: 20,
      pagePt: A4_PORTRAIT_PT,
    });
    expect(getGridDimensions('landscape')).toEqual({
      cols: 4,
      rows: 5,
      capacity: 20,
      pagePt: A4_LANDSCAPE_PT,
    });

    const topLeft = getSlotRectPt(0, 'portrait');
    expect(topLeft.col).toBe(0);
    expect(topLeft.row).toBe(0);
    expect(topLeft.x).toBeCloseTo(0, 5);
    expect(topLeft.yTop).toBeCloseTo(0, 5);
    expect(topLeft.yBottom).toBeCloseTo(A4_PORTRAIT_PT.height - A4_PORTRAIT_PT.height / 4, 4);

    const bottomRight = getSlotRectNormalized(19, 'portrait');
    expect(bottomRight.col).toBe(4);
    expect(bottomRight.row).toBe(3);
    expect(bottomRight.x).toBeCloseTo(0.8, 5);
    expect(bottomRight.y).toBeCloseTo(0.75, 5);
    expect(bottomRight.width).toBeCloseTo(0.2, 5);
    expect(bottomRight.height).toBeCloseTo(0.25, 5);
  });
});

describe('monthly layout engine', () => {
  it('packs 5x4 grids across pages and routes non-9:16/16:9 photos onto trailing plain pages', () => {
    const initial = [createEmptyGridPage('portrait', 'g1')];
    const photos: PhotoAsset[] = [
      ...Array.from({ length: 22 }, (_, i) => makePhoto(`v-${i}`, 1080, 1920)),
      makePhoto('h-0', 1920, 1080),
      makePhoto('odd-sq', 1200, 1200),
      makePhoto('odd-43', 1600, 1200),
    ];

    const result = importPhotosIntoMonthlyProject(initial, photos, 'portrait');

    // Auto-pack (default) tucks 1:1 and 4:3 into the unused bottom rows of g2 — zero wasted page!
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]?.kind).toBe('grid');
    expect(result.pages[1]?.kind).toBe('grid');

    const g1 = result.pages[0] as GridPage;
    const g2 = result.pages[1] as GridPage;

    expect(g1.slots.every((s) => s !== null)).toBe(true);
    expect(g2.slots.slice(0, 3).every((s) => s !== null)).toBe(true);
    expect(g2.slots.slice(3).every((s) => s === null)).toBe(true);
    const h0Slot = [...g1.slots, ...g2.slots].find((s) => s?.photoId === 'h-0');
    expect(h0Slot?.rotation).toBe(90);

    // The 2 non-9:16 photos sit neatly inside g2's open bottom rows without overlapping each other.
    expect(g2.extraItems).toHaveLength(2);
    for (const item of g2.extraItems!) {
      expect(item.x).toBeGreaterThanOrEqual(0);
      expect(item.y).toBeGreaterThanOrEqual(0.25); // below filled row 0
      expect(item.x + item.width).toBeLessThanOrEqual(1);
      expect(item.y + item.height).toBeLessThanOrEqual(1);
    }
    expect(rectsOverlap(g2.extraItems![0]!, g2.extraItems![1]!)).toBe(false);

    // With keepRatioPagesSeparate: true, homogeneous ratio pages stay separate.
    const separate = importPhotosIntoMonthlyProject(initial, photos, 'portrait', {
      keepRatioPagesSeparate: true,
    });
    expect(separate.pages.length).toBeGreaterThanOrEqual(3);

    // Subsequent import inserts new GridPage before trailing PlainPage when grid overflows
    const secondBatch = [
      ...Array.from({ length: 20 }, (_, i) => makePhoto(`v2-${i}`, 1080, 1920)),
      makePhoto('odd-extra', 1000, 1500),
    ];
    const result2 = importPhotosIntoMonthlyProject(separate.pages, secondBatch, 'portrait', {
      keepRatioPagesSeparate: true,
    });
    expect(result2.pages[0]?.kind).toBe('grid');
    expect(result2.pages[result2.pages.length - 1]?.kind).toBe('grid');

    // Input immutability check
    expect(initial[0]?.slots.every((s) => s === null)).toBe(true);
  });

  it('packs 24 square 1:1 photos into compact 4x5 journal-sized grids without overlap', () => {
    const sqBatch = Array.from({ length: 24 }, (_, i) => makePhoto(`sq-${i}`, 1000, 1000));
    const { pages } = importPhotosIntoMonthlyProject(
      [createEmptyGridPage('portrait', 'g1')],
      sqBatch,
      'portrait',
    );
    const totalPlaced = pages.reduce(
      (sum, p) =>
        p.kind === 'grid'
          ? sum + p.slots.filter(Boolean).length + (p.extraItems?.length ?? 0)
          : sum + p.items.length,
      0,
    );
    expect(totalPlaced).toBe(24);
    expect(pages.length).toBeLessThanOrEqual(2);
  });

  it('supports direct grid slot placement, plain page drop, freeform rotation, page ops, and orientation switch', () => {
    const g1 = createEmptyGridPage('portrait', 'g1');
    const p1 = createEmptyPlainPage('p1');
    const odd = makePhoto('odd', 1600, 1200);
    const wide = makePhoto('wide', 1920, 1080);

    const withPlaced = placePhotoInGridSlot([g1, p1], 'g1', 4, odd, 'portrait');
    expect((withPlaced[0] as GridPage).slots[4]).toEqual({
      photoId: 'odd',
      rotation: 90, // 4:3 auto-rotates 90deg to fit portrait cell without cropping
      fitMode: 'contain',
    });

    const withGridWide = placePhotoInGridSlot(withPlaced, 'g1', 5, wide, 'portrait');
    expect((withGridWide[0] as GridPage).slots[5]?.rotation).toBe(90);

    // Orientation switch updates cols/rows and recalculates grid auto-rotation
    const switched = setProjectOrientation(
      withGridWide,
      { odd, wide },
      'landscape',
    );
    const switchedGrid = switched[0] as GridPage;
    expect(switchedGrid.cols).toBe(4);
    expect(switchedGrid.rows).toBe(5);
    expect(switchedGrid.slots[5]?.rotation).toBe(0);

    // Direct drop onto PlainPage
    const dropped = addPhotosToPlainPage([p1], 'p1', [odd], 'portrait', { x: 0.5, y: 0.5 });
    const item = (dropped.pages[0] as PlainPage).items[0] as FreeformItem;
    expect(item.photoId).toBe('odd');
    const rotated = rotateFreeformItem(item, 90, 'portrait');
    expect(rotated.rotation).toBe(90);
    // Physical width & height swap on 90deg rotation
    const oldPhysW = item.width * A4_PORTRAIT_PT.width;
    const oldPhysH = item.height * A4_PORTRAIT_PT.height;
    const newPhysW = rotated.width * A4_PORTRAIT_PT.width;
    const newPhysH = rotated.height * A4_PORTRAIT_PT.height;
    expect(newPhysW).toBeCloseTo(oldPhysH, 2);
    expect(newPhysH).toBeCloseTo(oldPhysW, 2);

    // Add & delete pages (never deletes last remaining page)
    const added = addMonthlyPage([g1], 'plain', 'portrait', 'g1');
    expect(added.pages).toHaveLength(2);
    const afterDelete = deleteMonthlyPage(added.pages, added.newPage.id);
    expect(afterDelete).toHaveLength(1);
    const cannotDeleteLast = deleteMonthlyPage(afterDelete, 'g1');
    expect(cannotDeleteLast).toHaveLength(1);
  });
});

describe('tap-to-swap reordering', () => {
  it('swaps grid slots within a page, across pages, into empty slots, and handles self-swap', () => {
    const g1 = createEmptyGridPage('portrait', 'g1');
    const g2 = createEmptyGridPage('portrait', 'g2');
    g1.slots[0] = { photoId: 'a', rotation: 0, fitMode: 'cover' };
    g1.slots[1] = { photoId: 'b', rotation: 90, fitMode: 'cover' };
    g2.slots[3] = { photoId: 'c', rotation: 0, fitMode: 'contain' };

    // Same-page swap
    const samePage = swapGridSlots(
      [g1, g2],
      { pageId: 'g1', slotIndex: 0 },
      { pageId: 'g1', slotIndex: 1 },
    );
    expect((samePage[0] as GridPage).slots[0]?.photoId).toBe('b');
    expect((samePage[0] as GridPage).slots[1]?.photoId).toBe('a');
    // Original unchanged
    expect(g1.slots[0]?.photoId).toBe('a');

    // Cross-page swap into filled slot
    const crossPage = swapGridSlots(
      samePage,
      { pageId: 'g1', slotIndex: 0 },
      { pageId: 'g2', slotIndex: 3 },
    );
    expect((crossPage[0] as GridPage).slots[0]?.photoId).toBe('c');
    expect((crossPage[1] as GridPage).slots[3]?.photoId).toBe('b');

    // Swap into empty slot
    const intoEmpty = swapGridSlots(
      crossPage,
      { pageId: 'g1', slotIndex: 0 },
      { pageId: 'g2', slotIndex: 10 },
    );
    expect((intoEmpty[0] as GridPage).slots[0]).toBeNull();
    expect((intoEmpty[1] as GridPage).slots[10]?.photoId).toBe('c');

    // Self-swap is a no-op returning identical reference
    const selfSwap = swapGridSlots(
      intoEmpty,
      { pageId: 'g2', slotIndex: 10 },
      { pageId: 'g2', slotIndex: 10 },
    );
    expect(selfSwap).toBe(intoEmpty);
  });

  it('swaps zine panels cleanly while keeping pageNumbers intact', () => {
    const zPages = [1, 2, 3, 4].map((n) => createEmptyZinePage(n, `z-${n}`));
    zPages[0]!.item = { photoId: 'cover', rotation: 0, fitMode: 'cover' };
    zPages[3]!.item = { photoId: 'back', rotation: 90, fitMode: 'cover' };

    const swapped = swapZinePages(zPages, 'z-1', 'z-4');
    expect(swapped[0]?.pageNumber).toBe(1);
    expect(swapped[0]?.item?.photoId).toBe('back');
    expect(swapped[3]?.pageNumber).toBe(4);
    expect(swapped[3]?.item?.photoId).toBe('cover');

    const intoEmpty = swapZinePages(swapped, 'z-1', 'z-2');
    expect(intoEmpty[0]?.item).toBeNull();
    expect(intoEmpty[1]?.item?.photoId).toBe('back');

    const selfSwap = swapZinePages(intoEmpty, 'z-2', 'z-2');
    expect(selfSwap).toBe(intoEmpty);
  });
});

describe('dynamic mini-zine sizing & imposition', () => {
  it('computes dynamic page counts in multiples of 4 and imports photos properly', () => {
    expect(computeZinePageCount(0)).toBe(4);
    expect(computeZinePageCount(4)).toBe(4);
    expect(computeZinePageCount(5)).toBe(8);
    expect(computeZinePageCount(8)).toBe(8);
    expect(computeZinePageCount(9)).toBe(12);
    expect(computeZinePageCount(13)).toBe(16);
    expect(computeZinePageCount(17)).toBe(20);

    const z6 = importPhotosIntoZineProject([], [
      makePhoto('p1', 1080, 1920),
      makePhoto('p2', 1920, 1080),
      makePhoto('p3', 1000, 1000),
      makePhoto('p4', 1080, 1920),
      makePhoto('p5', 1080, 1920),
      makePhoto('p6', 1080, 1920),
    ]);
    expect(z6).toHaveLength(8);
    expect(z6[0]?.item?.rotation).toBe(0);
    expect(z6[1]?.item?.rotation).toBe(90);
    expect(z6[2]?.item?.fitMode).toBe('contain');
    expect(z6[6]?.item).toBeNull();
    expect(z6[7]?.item).toBeNull();

    const expanded = addZineSignature(z6);
    expect(expanded).toHaveLength(12);
    expect(expanded[11]?.pageNumber).toBe(12);
  });

  it('builds exact 8-page single-sheet pocket zine imposition with 180deg top row and cut slit', () => {
    const plan = buildZineImposition(8);
    expect(plan.layoutKind).toBe('8-page-pocket');
    expect(plan.doubleSided).toBe(false);
    expect(plan.sheetCount).toBe(1);
    expect(plan.pdfPageCount).toBe(1);
    expect(plan.sheets).toHaveLength(1);

    const sheet = plan.sheets[0]!;
    const topRow = sheet.panels.filter((p) => p.y === 0).sort((a, b) => a.x - b.x);
    const bottomRow = sheet.panels.filter((p) => p.y === 0.5).sort((a, b) => a.x - b.x);

    expect(topRow.map((p) => p.pageNumber)).toEqual([5, 4, 3, 2]);
    expect(topRow.every((p) => p.rotation === 180)).toBe(true);

    expect(bottomRow.map((p) => p.pageNumber)).toEqual([6, 7, 8, 1]);
    expect(bottomRow.every((p) => p.rotation === 0)).toBe(true);

    const cutMark = sheet.marks.find((m) => m.kind === 'cut');
    expect(cutMark).toEqual({ x1: 0.25, y1: 0.5, x2: 0.75, y2: 0.5, kind: 'cut' });

    const guide = getZineFoldingGuide(8);
    expect(guide.steps).toHaveLength(5);
  });

  it('covers 1..N with zero duplicates or omissions for 4, 12, and 16-page duplex impositions', () => {
    for (const pageCount of [4, 12, 16]) {
      const plan = buildZineImposition(pageCount);
      expect(plan.doubleSided).toBe(true);
      expect(plan.sheetCount).toBe(pageCount / 4);
      expect(plan.pdfPageCount).toBe(pageCount / 2);

      const seen = plan.sheets.flatMap((s) => s.panels.map((p) => p.pageNumber));
      expect(seen).toHaveLength(pageCount);
      expect(new Set(seen).size).toBe(pageCount);
      for (let n = 1; n <= pageCount; n += 1) {
        expect(seen).toContain(n);
      }

      // First sheet front always pairs [pageCount, 1]
      expect(plan.sheets[0]?.panels.map((p) => p.pageNumber)).toEqual([pageCount, 1]);
    }

    expect(getZineFoldingGuide(4).steps).toHaveLength(2);
    expect(getZineFoldingGuide(12).steps).toHaveLength(4);
    expect(getZineFoldingGuide(16).steps).toHaveLength(4);
  });
});

describe('cross-page monthly moves', () => {
  it('moves plain items and grid slots across pages in all combinations', () => {
    const g1 = createEmptyGridPage('portrait', 'g1');
    const g2 = createEmptyGridPage('portrait', 'g2');
    const p1 = createEmptyPlainPage('p1');
    const p2 = createEmptyPlainPage('p2');

    const odd = makePhoto('odd', 1600, 1200);
    const tall = makePhoto('tall', 1080, 1920);
    const photos = { odd, tall };

    g1.slots[0] = { photoId: 'tall', rotation: 0, fitMode: 'cover' };
    p1.items.push({
      id: 'item-1',
      photoId: 'odd',
      x: 0.1,
      y: 0.1,
      width: 0.4,
      height: 0.2,
      rotation: 0,
      fitMode: 'contain',
      zIndex: 1,
    });
    p1.labels.push({
      id: 'lbl-1',
      text: 'Trip',
      x: 0.2,
      y: 0.2,
      fontSizePt: 18,
      color: '#2B2118',
      fontFamily: 'serif',
      rotation: 0,
    });

    // Plain -> Plain
    const plainToPlain = moveMonthlyItemToPage(
      [g1, g2, p1, p2],
      { kind: 'plain-item', pageId: 'p1', itemId: 'item-1' },
      'p2',
      photos,
      'portrait',
    );
    expect(plainToPlain.error).toBeNull();
    expect((plainToPlain.pages[2] as PlainPage).items).toHaveLength(0);
    expect((plainToPlain.pages[3] as PlainPage).items).toHaveLength(1);
    expect((plainToPlain.pages[3] as PlainPage).items[0]?.photoId).toBe('odd');

    // Plain -> Grid
    const plainToGrid = moveMonthlyItemToPage(
      plainToPlain.pages,
      { kind: 'plain-item', pageId: 'p2', itemId: 'item-1' },
      'g2',
      photos,
      'portrait',
    );
    expect(plainToGrid.error).toBeNull();
    expect((plainToGrid.pages[3] as PlainPage).items).toHaveLength(0);
    expect((plainToGrid.pages[1] as GridPage).slots[0]?.photoId).toBe('odd');

    // Grid -> Plain
    const gridToPlain = moveMonthlyItemToPage(
      plainToGrid.pages,
      { kind: 'grid-slot', pageId: 'g1', slotIndex: 0 },
      'p1',
      photos,
      'portrait',
    );
    expect(gridToPlain.error).toBeNull();
    expect((gridToPlain.pages[0] as GridPage).slots[0]).toBeNull();
    expect((gridToPlain.pages[2] as PlainPage).items).toHaveLength(1);
    expect((gridToPlain.pages[2] as PlainPage).items[0]?.photoId).toBe('tall');

    // Grid -> Grid
    const gridToGrid = moveMonthlyItemToPage(
      plainToGrid.pages,
      { kind: 'grid-slot', pageId: 'g1', slotIndex: 0 },
      'g2',
      photos,
      'portrait',
    );
    expect(gridToGrid.error).toBeNull();
    expect((gridToGrid.pages[0] as GridPage).slots[0]).toBeNull();
    expect((gridToGrid.pages[1] as GridPage).slots[1]?.photoId).toBe('tall');

    // Label -> Plain
    const labelMove = moveMonthlyItemToPage(
      gridToGrid.pages,
      { kind: 'label', pageId: 'p1', labelId: 'lbl-1' },
      'p2',
      photos,
      'portrait',
    );
    expect(labelMove.error).toBeNull();
    expect(labelMove.pages[2]?.labels).toHaveLength(0);
    expect(labelMove.pages[3]?.labels).toHaveLength(1);
  });

  it('refuses to move a photo into a full grid page without losing data', () => {
    const fullGrid = createEmptyGridPage('portrait', 'g-full');
    fullGrid.slots = Array.from({ length: 20 }, (_, i) => ({
      photoId: `p-${i}`,
      rotation: 0,
      fitMode: 'cover' as const,
    }));
    const p1 = createEmptyPlainPage('p1');
    p1.items.push({
      id: 'item-1',
      photoId: 'odd',
      x: 0.1,
      y: 0.1,
      width: 0.3,
      height: 0.2,
      rotation: 0,
      fitMode: 'contain',
      zIndex: 1,
    });

    const result = moveMonthlyItemToPage(
      [fullGrid, p1],
      { kind: 'plain-item', pageId: 'p1', itemId: 'item-1' },
      'g-full',
      {},
      'portrait',
    );
    expect(result.error).toBe('Target grid page is full.');
    expect(result.pages).toEqual([fullGrid, p1]);
  });
});

describe('date sorting, frames, and multi-photo zines', () => {
  it('sorts photos chronologically by capturedAt', () => {
    const late = { ...makePhoto('late', 1080, 1920), capturedAt: 3000 };
    const early = { ...makePhoto('early', 1080, 1920), capturedAt: 1000 };
    const mid = { ...makePhoto('mid', 1080, 1920), capturedAt: 2000 };
    expect(sortPhotosChronologically([late, early, mid]).map((p) => p.id)).toEqual([
      'early',
      'mid',
      'late',
    ]);
  });

  it('creates reusable frames and duplicates strips & grids Excel-style', () => {
    const frame = createFrameItem('9:16', 'portrait', []);
    expect(frame.photoId).toBe('');
    expect(frame.isFrame).toBe(true);

    // Drag right edge 2 steps -> 2 horizontal copies
    const rowCopies = duplicateFrameCopies(frame, 2, 0, 2);
    expect(rowCopies).toHaveLength(2);
    expect(rowCopies[0]!.x).toBeGreaterThan(frame.x);
    expect(rowCopies[0]!.y).toBeCloseTo(frame.y, 5);

    // Shift + corner drag (1 col x 1 row) -> 3 copies (completes 2x2 grid)
    const gridCopies = duplicateFrameCopies(frame, 1, 1, 2);
    expect(gridCopies).toHaveLength(3);
  });

  it('sizes dynamic mini-zines correctly for 1, 2, 4, and 6 photos per page', () => {
    expect(computeZinePageCount(6, 1)).toBe(8);
    expect(computeZinePageCount(8, 2)).toBe(4);
    expect(computeZinePageCount(10, 2)).toBe(8);
    expect(computeZinePageCount(16, 4)).toBe(4);
    expect(computeZinePageCount(17, 4)).toBe(8);
    expect(computeZinePageCount(24, 6)).toBe(4);
    expect(computeZinePageCount(25, 6)).toBe(8);
  });

  it('snaps moving items magnetically to paper centers and sibling edges', () => {
    // Near paper center X (0.5) and center Y (0.5)
    const centerSnap = computeSnapPosition(0.405, 0.394, 0.2, 0.2, []);
    expect(centerSnap.x).toBeCloseTo(0.4, 5); // center 0.5
    expect(centerSnap.y).toBeCloseTo(0.4, 5); // center 0.5
    expect(centerSnap.guides).toHaveLength(2);

    // Near sibling right edge (0.3)
    const siblingSnap = computeSnapPosition(0.308, 0.1, 0.2, 0.2, [
      { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
    ]);
    expect(siblingSnap.x).toBeCloseTo(0.3, 5);
    expect(siblingSnap.guides.some((g) => g.axis === 'x' && Math.abs(g.pos - 0.3) < 1e-5)).toBe(true);

    // Outside resistance threshold stays freeform
    const free = computeSnapPosition(0.35, 0.15, 0.2, 0.2, []);
    expect(free.x).toBeCloseTo(0.35, 5);
    expect(free.y).toBeCloseTo(0.15, 5);
    expect(free.guides).toHaveLength(0);
  });

  it('creates EXACTLY the needed frames with 0 gap and NO phantom empty slots', () => {
    const photos: PhotoAsset[] = [
      ...Array.from({ length: 45 }, (_, i) => makePhoto(`v-${i}`, 1080, 1920)),
      ...Array.from({ length: 4 }, (_, i) => makePhoto(`sq-${i}`, 1000, 1000)),
    ];
    const { pages } = packPhotosIntoFramePages([], photos, 'portrait');
    expect(pages).toHaveLength(3);
    expect(pages[0]?.items).toHaveLength(20);
    expect(pages[1]?.items).toHaveLength(20);
    // Page 3 has ONLY 5 9:16 frames + 4 1:1 frames = 9 total, zero phantom empty frames!
    expect(pages[2]?.items).toHaveLength(9);

    // Every 9:16 frame sits flush edge-to-edge (0 gap) along row 0
    const row0 = pages[2]!.items.slice(0, 5);
    expect(row0.every((it) => Math.abs(it.y - 0) < 1e-6)).toBe(true);
    expect(row0[1]!.x).toBeCloseTo(row0[0]!.x + row0[0]!.width, 5);

    // The 4 1:1 frames start on the very next clean horizontal row (y = 0.25) with 0 gap
    const row1 = pages[2]!.items.slice(5);
    expect(row1.every((it) => Math.abs(it.y - 0.25) < 1e-6)).toBe(true);
    expect(row1[1]!.x).toBeCloseTo(row1[0]!.x + row1[0]!.width, 5);

    // Framed grid template page creates 20 real editable frames
    const framed = createFramedGridPlainPage('portrait', '9:16');
    expect(framed.kind).toBe('plain');
    expect(framed.items).toHaveLength(20);
    expect(framed.items.every((it) => it.isFrame && it.photoId === '')).toBe(true);
  });
});
