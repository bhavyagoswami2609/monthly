import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  alignPlainItems,
  classifyAspect,
  computeAnchoredCropUpdate,
  computeResizeSnap,
  computeSnapPosition,
  createEmptyGridPage,
  createEmptyPlainPage,
  createEmptyZinePage,
  distributePlainItems,
  duplicateFreeformItems,
  duplicateMonthlyPage,
  getVisiblePhotoSelectionRect,
  matchPlainItemsSize,
  moveMonthlyItemToPage,
  nudgePlainItems,
  reorderItemZIndex,
  reorderMonthlyPage,
  SAFE_MARGIN_X,
  SAFE_MARGIN_Y,
  setLayerOrder,
  spacePlainItemsEvenly,
  swapAnyItems,
  swapZineSubSlots,
} from '../src/engine';
import { buildMonthlyPdfBytes } from '../src/export/pdfMonthly';
import { buildZinePdfBytes } from '../src/export/pdfZine';
import { createEmptyProject, projectReducer } from '../src/state/useProjectStore';
import {
  A4_LANDSCAPE_PT,
  A4_PORTRAIT_PT,
  type FreeformItem,
  type GridPage,
  type PhotoAsset,
  type PlainPage,
  type Project,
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

function makeItem(
  id: string,
  overrides: Partial<FreeformItem> = {},
): FreeformItem {
  return {
    id,
    photoId: `photo-${id}`,
    x: 0.1,
    y: 0.1,
    width: 0.2,
    height: 0.2,
    rotation: 0,
    fitMode: 'cover',
    zIndex: 1,
    ...overrides,
  };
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

describe('Arrange engine (src/engine/arrange.ts)', () => {
  it('aligns a single unlocked item to page bounds across all 6 alignments', () => {
    const item = makeItem('a', { x: 0.3, y: 0.4, width: 0.2, height: 0.15 });
    const sel = new Set(['a']);

    expect(alignPlainItems([item], sel, 'left')[0]!.x).toBeCloseTo(0, 6);
    expect(alignPlainItems([item], sel, 'center')[0]!.x).toBeCloseTo(0.4, 6);
    expect(alignPlainItems([item], sel, 'right')[0]!.x).toBeCloseTo(0.8, 6);
    expect(alignPlainItems([item], sel, 'top')[0]!.y).toBeCloseTo(0, 6);
    expect(alignPlainItems([item], sel, 'middle')[0]!.y).toBeCloseTo(0.425, 6);
    expect(alignPlainItems([item], sel, 'bottom')[0]!.y).toBeCloseTo(0.85, 6);
  });

  it('aligns multiple items to their union bounding box while leaving locked & unselected items untouched', () => {
    const items = [
      makeItem('a', { x: 0.1, y: 0.2, width: 0.2, height: 0.1 }),
      makeItem('b', { x: 0.5, y: 0.4, width: 0.3, height: 0.2 }),
      makeItem('locked', { x: 0.9, y: 0.9, width: 0.05, height: 0.05, locked: true }),
      makeItem('other', { x: 0.05, y: 0.8, width: 0.1, height: 0.1 }),
    ];
    // Selection includes 'a', 'b', and 'locked'; ref box uses unlocked targets ('a' + 'b') -> x:[0.1..0.8], y:[0.2..0.6]
    const sel = new Set(['a', 'b', 'locked']);

    const rightAligned = alignPlainItems(items, sel, 'right');
    expect(rightAligned[0]!.x).toBeCloseTo(0.6, 6); // 0.8 - 0.2
    expect(rightAligned[1]!.x).toBeCloseTo(0.5, 6); // 0.8 - 0.3
    expect(rightAligned[2]!.x).toBeCloseTo(0.9, 6); // locked untouched
    expect(rightAligned[3]!.x).toBeCloseTo(0.05, 6); // unselected untouched

    const middleAligned = alignPlainItems(items, sel, 'middle');
    // union y is 0.2..0.6 (height 0.4), middle = 0.4
    expect(middleAligned[0]!.y).toBeCloseTo(0.35, 6); // 0.4 - 0.05
    expect(middleAligned[1]!.y).toBeCloseTo(0.3, 6); // 0.4 - 0.1
    expect(middleAligned[2]!.y).toBeCloseTo(0.9, 6);
  });

  it('distributes 3+ items evenly horizontally & vertically and ignores <3 unlocked items', () => {
    const items = [
      makeItem('a', { x: 0.1, y: 0.1, width: 0.1, height: 0.1 }),
      makeItem('b', { x: 0.25, y: 0.2, width: 0.2, height: 0.1 }),
      makeItem('c', { x: 0.7, y: 0.7, width: 0.1, height: 0.2 }),
    ];
    const sel = new Set(['a', 'b', 'c']);

    // Horizontal: span 0.1..0.8 (0.7), sum widths = 0.4 -> gap = 0.15 -> b.x = 0.1 + 0.1 + 0.15 = 0.35
    const distH = distributePlainItems(items, sel, 'horizontal');
    expect(distH[0]!.x).toBeCloseTo(0.1, 6);
    expect(distH[1]!.x).toBeCloseTo(0.35, 6);
    expect(distH[2]!.x).toBeCloseTo(0.7, 6);

    // Vertical: span 0.1..0.9 (0.8), sum heights = 0.4 -> gap = 0.2 -> b.y = 0.1 + 0.1 + 0.2 = 0.4
    const distV = distributePlainItems(items, sel, 'vertical');
    expect(distV[0]!.y).toBeCloseTo(0.1, 6);
    expect(distV[1]!.y).toBeCloseTo(0.4, 6);
    expect(distV[2]!.y).toBeCloseTo(0.7, 6);

    // Fewer than 3 unlocked items -> no-op
    const withLocked = [items[0]!, { ...items[1]!, locked: true }, items[2]!];
    expect(distributePlainItems(withLocked, sel, 'horizontal')).toBe(withLocked);
  });

  it('packs items with spacePlainItemsEvenly at 0mm and 2mm gaps', () => {
    const items = [
      makeItem('a', { x: 0.05, y: 0.1, width: 0.2, height: 0.15 }),
      makeItem('b', { x: 0.4, y: 0.12, width: 0.15, height: 0.2 }),
      makeItem('c', { x: 0.75, y: 0.08, width: 0.2, height: 0.1 }),
    ];
    const sel = new Set(['a', 'b', 'c']);

    const flush = spacePlainItemsEvenly(items, sel, 'horizontal', 0);
    expect(flush[0]!.x).toBeCloseTo(0.05, 6);
    expect(flush[1]!.x).toBeCloseTo(0.25, 6);
    expect(flush[2]!.x).toBeCloseTo(0.4, 6);

    const gap2mmH = 2 / 210;
    const spacedH = spacePlainItemsEvenly(items, sel, 'horizontal', gap2mmH);
    expect(spacedH[0]!.x).toBeCloseTo(0.05, 6);
    expect(spacedH[1]!.x).toBeCloseTo(0.25 + gap2mmH, 6);
    expect(spacedH[2]!.x).toBeCloseTo(0.4 + 2 * gap2mmH, 6);

    const gap2mmV = 2 / 297;
    const spacedV = spacePlainItemsEvenly(items, sel, 'vertical', gap2mmV);
    // Sorted by y: c (0.08, h=0.1), a (0.1, h=0.15), b (0.12, h=0.2)
    expect(spacedV[2]!.y).toBeCloseTo(0.08, 6);
    expect(spacedV[0]!.y).toBeCloseTo(0.18 + gap2mmV, 6);
    expect(spacedV[1]!.y).toBeCloseTo(0.33 + 2 * gap2mmV, 6);
  });

  it('matches item sizes respecting aspectLocked vs free aspectLocked: false', () => {
    const primary = makeItem('p', { width: 0.4, height: 0.3 });
    const lockedAspect = makeItem('locked-aspect', { width: 0.2, height: 0.1 }); // aspectLocked default true
    const freeAspect = makeItem('free-aspect', {
      width: 0.2,
      height: 0.1,
      aspectLocked: false,
    });
    const sel = new Set(['p', 'locked-aspect', 'free-aspect']);

    const matchedW = matchPlainItemsSize(
      [primary, lockedAspect, freeAspect],
      sel,
      'p',
      'width',
      'portrait',
    );
    expect(matchedW[0]!.width).toBeCloseTo(0.4, 6);
    expect(matchedW[1]!.width).toBeCloseTo(0.4, 6);
    expect(matchedW[1]!.height).toBeCloseTo(0.2, 6); // scaled 2x proportionally
    expect(matchedW[2]!.width).toBeCloseTo(0.4, 6);
    expect(matchedW[2]!.height).toBeCloseTo(0.1, 6); // height unchanged when aspectLocked: false

    const matchedH = matchPlainItemsSize(
      [primary, lockedAspect, freeAspect],
      sel,
      'p',
      'height',
      'portrait',
    );
    expect(matchedH[1]!.height).toBeCloseTo(0.3, 6);
    expect(matchedH[1]!.width).toBeCloseTo(0.6, 6); // scaled 3x proportionally
    expect(matchedH[2]!.height).toBeCloseTo(0.3, 6);
    expect(matchedH[2]!.width).toBeCloseTo(0.2, 6);
  });

  it('reorders zIndex for front, forward, backward, and back across single and multi-selection', () => {
    const base = [
      makeItem('a', { zIndex: 1 }),
      makeItem('b', { zIndex: 2 }),
      makeItem('c', { zIndex: 3 }),
      makeItem('d', { zIndex: 4 }),
    ];
    const order = (res: FreeformItem[]) =>
      [...res].sort((x, y) => x.zIndex - y.zIndex).map((it) => it.id);

    // Single item
    expect(order(reorderItemZIndex(base, new Set(['b']), 'front'))).toEqual(['a', 'c', 'd', 'b']);
    expect(order(reorderItemZIndex(base, new Set(['b']), 'forward'))).toEqual(['a', 'c', 'b', 'd']);
    expect(order(reorderItemZIndex(base, new Set(['c']), 'backward'))).toEqual(['a', 'c', 'b', 'd']);
    expect(order(reorderItemZIndex(base, new Set(['c']), 'back'))).toEqual(['c', 'a', 'b', 'd']);

    // Multi-selection contiguous block preserves relative order and doesn't collapse
    const multi = new Set(['b', 'c']);
    expect(order(reorderItemZIndex(base, multi, 'forward'))).toEqual(['a', 'd', 'b', 'c']);
    expect(order(reorderItemZIndex(base, multi, 'backward'))).toEqual(['b', 'c', 'a', 'd']);
    expect(order(reorderItemZIndex(base, new Set(['a', 'c']), 'front'))).toEqual(['b', 'd', 'a', 'c']);
    expect(order(reorderItemZIndex(base, new Set(['b', 'd']), 'back'))).toEqual(['b', 'd', 'a', 'c']);
  });

  it('nudges unlocked items with [0, 1 - size] clamping and guards locked items', () => {
    const items = [
      makeItem('a', { x: 0.02, y: 0.78, width: 0.2, height: 0.2 }),
      makeItem('b', { x: 0.5, y: 0.5, width: 0.2, height: 0.2, locked: true }),
    ];
    const sel = new Set(['a', 'b']);

    const nudged = nudgePlainItems(items, sel, -0.05, 0.05);
    expect(nudged[0]!.x).toBe(0);
    expect(nudged[0]!.y).toBeCloseTo(0.8, 6); // 1 - 0.2
    expect(nudged[1]!.x).toBeCloseTo(0.5, 6);
    expect(nudged[1]!.y).toBeCloseTo(0.5, 6);
  });

  it.each([
    { fitMode: 'cover' as const, rotation: 0 as const },
    { fitMode: 'contain' as const, rotation: 0 as const },
    { fitMode: 'cover' as const, rotation: 90 as const },
    { fitMode: 'contain' as const, rotation: 270 as const },
  ])(
    'computes image-anchored crop updates for $fitMode at $rotation° keeping image center stationary',
    ({ fitMode, rotation }) => {
      const oldBounds = { x: 0.2, y: 0.2, width: 0.4, height: 0.3 };
      const newBounds = { x: 0.25, y: 0.22, width: 0.3, height: 0.25 };
      const oldCrop = { scale: 1.4, offsetX: 0.1, offsetY: -0.05 };
      const photoAspect = 4 / 3;
      const pagePt = A4_PORTRAIT_PT;

      const result = computeAnchoredCropUpdate({
        oldBounds,
        newBounds,
        oldCrop,
        photoAspect,
        rotation,
        fitMode,
        pagePt,
      });

      // Verify image center on paper is identical before and after crop-bounds change
      const oldImgCx = oldBounds.x + oldBounds.width / 2 + oldCrop.offsetX * oldBounds.width;
      const oldImgCy = oldBounds.y + oldBounds.height / 2 + oldCrop.offsetY * oldBounds.height;
      const newImgCx =
        result.bounds.x + result.bounds.width / 2 + result.crop.offsetX * result.bounds.width;
      const newImgCy =
        result.bounds.y + result.bounds.height / 2 + result.crop.offsetY * result.bounds.height;

      expect(newImgCx).toBeCloseTo(oldImgCx, 6);
      expect(newImgCy).toBeCloseTo(oldImgCy, 6);

      // Verify physical rendered photo size stays invariant (base0 * oldScale === base1 * newScale)
      const swapped = rotation === 90 || rotation === 270;
      const pw0 = oldBounds.width * pagePt.width;
      const ph0 = oldBounds.height * pagePt.height;
      const pw1 = newBounds.width * pagePt.width;
      const ph1 = newBounds.height * pagePt.height;
      const tW0 = swapped ? ph0 : pw0;
      const tH0 = swapped ? pw0 : ph0;
      const tW1 = swapped ? ph1 : pw1;
      const tH1 = swapped ? pw1 : ph1;
      const base0 =
        fitMode === 'cover' ? Math.max(tW0 / photoAspect, tH0) : Math.min(tW0 / photoAspect, tH0);
      const base1 =
        fitMode === 'cover' ? Math.max(tW1 / photoAspect, tH1) : Math.min(tW1 / photoAspect, tH1);
      expect(base1 * result.crop.scale).toBeCloseTo(base0 * oldCrop.scale, 5);
    },
  );
});

describe('Snapping engine (src/engine/snapping.ts)', () => {
  it('snaps moving items to safe margins (0.025, 0.975, 0.02, 0.98)', () => {
    expect(SAFE_MARGIN_X).toBe(0.025);
    expect(SAFE_MARGIN_Y).toBe(0.02);

    const topLeftMargin = computeSnapPosition(0.029, 0.024, 0.2, 0.2, []);
    expect(topLeftMargin.x).toBeCloseTo(0.025, 6);
    expect(topLeftMargin.y).toBeCloseTo(0.02, 6);
    expect(topLeftMargin.guides).toEqual([
      { axis: 'x', pos: 0.025 },
      { axis: 'y', pos: 0.02 },
    ]);

    const rightMargin = computeSnapPosition(0.77, 0.775, 0.2, 0.2, []);
    expect(rightMargin.x).toBeCloseTo(0.775, 6); // right edge 0.975
    expect(rightMargin.y).toBeCloseTo(0.78, 6); // bottom edge 0.98
    expect(rightMargin.guides).toEqual([
      { axis: 'x', pos: 0.975 },
      { axis: 'y', pos: 0.98 },
    ]);
  });

  it('snaps resize corners preserving aspect ratio when aspectLocked and snapping independently when free', () => {
    const sibling = { x: 0.7, y: 0.1, width: 0.2, height: 0.5 };

    // Aspect-locked SE resize near sibling left edge x = 0.7 (aspectRatio = 1)
    const lockedRes = computeResizeSnap({
      corner: 'se',
      rawBounds: { x: 0.2, y: 0.2, width: 0.495, height: 0.495 },
      targets: [sibling],
      aspectLocked: true,
      aspectRatio: 1,
    });
    expect(lockedRes.bounds.width).toBeCloseTo(0.5, 6); // snapped x+w = 0.7
    expect(lockedRes.bounds.height).toBeCloseTo(0.5, 6); // aspect preserved 1:1
    expect(lockedRes.guides).toEqual([{ axis: 'x', pos: 0.7 }]);

    // Free resize (aspectLocked: false) snaps both X to 0.975 and Y to 0.6 independently
    const freeRes = computeResizeSnap({
      corner: 'se',
      rawBounds: { x: 0.2, y: 0.2, width: 0.77, height: 0.396 },
      targets: [sibling],
      aspectLocked: false,
    });
    expect(freeRes.bounds.width).toBeCloseTo(0.775, 6); // 0.975 - 0.2
    expect(freeRes.bounds.height).toBeCloseTo(0.4, 6); // 0.6 - 0.2
    expect(freeRes.guides).toEqual([
      { axis: 'x', pos: 0.975 },
      { axis: 'y', pos: 0.6 },
    ]);

    // NW resize snaps top-left corner to safe margin
    const nwRes = computeResizeSnap({
      corner: 'nw',
      rawBounds: { x: 0.029, y: 0.024, width: 0.471, height: 0.476 },
      targets: [],
      aspectLocked: false,
    });
    expect(nwRes.bounds.x).toBeCloseTo(0.025, 6);
    expect(nwRes.bounds.y).toBeCloseTo(0.02, 6);
    expect(nwRes.bounds.width).toBeCloseTo(0.475, 6);
    expect(nwRes.bounds.height).toBeCloseTo(0.48, 6);
  });
});

describe('Store reducer & layout actions (src/state/useProjectStore.ts & monthlyLayout.ts)', () => {
  function makeReducerFixture(): {
    project: Project;
    plainPageId: string;
    gridPageId: string;
    item1Id: string;
    item2Id: string;
    extraId: string;
    labelId: string;
    zinePageId: string;
  } {
    const p1 = createEmptyPlainPage('plain-1');
    const item1 = makeItem('it-1', {
      photoId: 'ph-1',
      x: 0.1,
      y: 0.1,
      width: 0.3,
      height: 0.2,
      zIndex: 1,
      crop: { scale: 1.5, offsetX: 0.1, offsetY: -0.05 },
    });
    const item2 = makeItem('it-2', {
      photoId: 'ph-2',
      x: 0.5,
      y: 0.3,
      width: 0.25,
      height: 0.2,
      zIndex: 2,
    });
    p1.items = [item1, item2];
    p1.labels = [
      {
        id: 'lbl-1',
        text: 'Summer Note',
        x: 0.15,
        y: 0.75,
        fontSizePt: 18,
        color: '#2B2118',
        fontFamily: 'serif',
        rotation: 0,
      },
    ];

    const g1 = createEmptyGridPage('portrait', 'grid-1');
    g1.slots[0] = { photoId: 'ph-3', rotation: 0, fitMode: 'cover' };
    const extra = makeItem('extra-1', {
      photoId: 'ph-4',
      x: 0.1,
      y: 0.55,
      width: 0.25,
      height: 0.2,
      zIndex: 1,
    });
    g1.extraItems = [extra];

    const zPages = Array.from({ length: 8 }, (_, idx) => createEmptyZinePage(idx + 1, `z-${idx + 1}`));
    zPages[0]!.item = { photoId: 'ph-5', rotation: 0, fitMode: 'cover' };
    zPages[0]!.items = [
      { photoId: 'ph-5', rotation: 0, fitMode: 'cover' },
      { photoId: 'ph-6', rotation: 90, fitMode: 'contain' },
      null,
      null,
    ];

    const project: Project = {
      ...createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Everyday Test' }),
      zinePhotosPerPage: 4,
      photos: {
        'ph-1': makePhoto('ph-1', 1080, 1920),
        'ph-2': makePhoto('ph-2', 1600, 1200),
        'ph-3': makePhoto('ph-3', 1080, 1920),
        'ph-4': makePhoto('ph-4', 1200, 1200),
        'ph-5': makePhoto('ph-5', 1080, 1920),
        'ph-6': makePhoto('ph-6', 1920, 1080),
      },
      monthlyPages: [p1, g1],
      zinePages: zPages,
    };

    return {
      project,
      plainPageId: p1.id,
      gridPageId: g1.id,
      item1Id: item1.id,
      item2Id: item2.id,
      extraId: extra.id,
      labelId: 'lbl-1',
      zinePageId: zPages[0]!.id,
    };
  }

  it('duplicates items & labels, unlocks cloned items, and preserves crop & visual style', () => {
    const { project, plainPageId, item1Id, labelId } = makeReducerFixture();
    let state = projectReducer(project, {
      type: 'UPDATE_ITEMS_STYLE',
      targets: [{ kind: 'plain-item', pageId: plainPageId, itemId: item1Id }],
      patch: {
        clipShape: 'rounded',
        cornerRadiusPt: 16,
        borderWidthPt: 4,
        borderColor: '#C2492D',
        opacity: 0.75,
        locked: true,
        aspectLocked: false,
      },
    });

    state = projectReducer(state, {
      type: 'DUPLICATE_ITEMS',
      pageId: plainPageId,
      itemIds: [item1Id],
    });
    const plain = state.monthlyPages[0] as PlainPage;
    expect(plain.items).toHaveLength(3);
    const copy = plain.items[2]!;
    expect(copy.id).not.toBe(item1Id);
    expect(copy.photoId).toBe('ph-1');
    expect(copy.x).toBeCloseTo(0.125, 6);
    expect(copy.y).toBeCloseTo(0.125, 6);
    expect(copy.clipShape).toBe('rounded');
    expect(copy.cornerRadiusPt).toBe(16);
    expect(copy.borderWidthPt).toBe(4);
    expect(copy.borderColor).toBe('#C2492D');
    expect(copy.opacity).toBe(0.75);
    expect(copy.aspectLocked).toBe(false);
    expect(copy.locked).toBe(false); // unlocked on clone
    expect(copy.crop).toEqual({ scale: 1.5, offsetX: 0.1, offsetY: -0.05 });

    state = projectReducer(state, {
      type: 'DUPLICATE_LABEL',
      pageId: plainPageId,
      labelId,
    });
    const plainAfterLbl = state.monthlyPages[0] as PlainPage;
    expect(plainAfterLbl.labels).toHaveLength(2);
    expect(plainAfterLbl.labels[1]!.id).not.toBe(labelId);
    expect(plainAfterLbl.labels[1]!.text).toBe('Summer Note');
    expect(plainAfterLbl.labels[1]!.x).toBeCloseTo(0.175, 6);
    expect(plainAfterLbl.labels[1]!.y).toBeCloseTo(0.775, 6);

    // Pure engine helper check as well
    const engDup = duplicateFreeformItems(plain.items, new Set([item1Id]));
    expect(engDup.createdIds).toHaveLength(1);
    expect(engDup.items).toHaveLength(4);
  });

  it('handles FLIP_ITEMS, UPDATE_ITEMS_STYLE clamping, REPLACE_PHOTO_ON_TARGET pruning, and COMMIT_CROP_WITH_BOUNDS', () => {
    const { project, plainPageId, gridPageId, item1Id, extraId, zinePageId } = makeReducerFixture();

    // Flip X and Y across plain-item, grid-slot, grid extraItem, and zine sub-slot
    let state = projectReducer(project, {
      type: 'FLIP_ITEMS',
      axis: 'x',
      targets: [
        { kind: 'plain-item', pageId: plainPageId, itemId: item1Id },
        { kind: 'grid-slot', pageId: gridPageId, slotIndex: 0 },
        { kind: 'plain-item', pageId: gridPageId, itemId: extraId },
        { kind: 'zine-page', pageId: zinePageId, subSlotIndex: 1 },
      ],
    });
    state = projectReducer(state, {
      type: 'FLIP_ITEMS',
      axis: 'y',
      targets: [{ kind: 'plain-item', pageId: plainPageId, itemId: item1Id }],
    });

    const p1 = state.monthlyPages[0] as PlainPage;
    const g1 = state.monthlyPages[1] as GridPage;
    expect(p1.items[0]!.flipX).toBe(true);
    expect(p1.items[0]!.flipY).toBe(true);
    expect(g1.slots[0]!.flipX).toBe(true);
    expect(g1.extraItems![0]!.flipX).toBe(true);
    expect(state.zinePages[0]!.items![1]!.flipX).toBe(true);

    // UPDATE_ITEMS_STYLE clamps opacity [0.1, 1] and borderWidthPt [0, 12]
    state = projectReducer(state, {
      type: 'UPDATE_ITEMS_STYLE',
      targets: [
        { kind: 'plain-item', pageId: plainPageId, itemId: item1Id },
        { kind: 'grid-slot', pageId: gridPageId, slotIndex: 0 },
      ],
      patch: {
        clipShape: 'pill',
        borderWidthPt: 99,
        borderColor: '#C2492D',
        opacity: 0.01,
      },
    });
    const styledPlain = (state.monthlyPages[0] as PlainPage).items[0]!;
    const styledSlot = (state.monthlyPages[1] as GridPage).slots[0]!;
    expect(styledPlain.clipShape).toBe('pill');
    expect(styledPlain.borderWidthPt).toBe(12);
    expect(styledPlain.borderColor).toBe('#C2492D');
    expect(styledPlain.opacity).toBe(0.1);
    expect(styledSlot.clipShape).toBe('pill');
    expect(styledSlot.borderWidthPt).toBe(12);
    expect(styledSlot.opacity).toBe(0.1);

    // REPLACE_PHOTO_ON_TARGET prunes old unreferenced photo, resets crop, keeps style & bounds
    const replacement = makePhoto('ph-new', 2000, 2000, 'image/png');
    state = projectReducer(state, {
      type: 'REPLACE_PHOTO_ON_TARGET',
      target: { kind: 'plain-item', pageId: plainPageId, itemId: item1Id },
      photo: replacement,
    });
    const replaced = (state.monthlyPages[0] as PlainPage).items[0]!;
    expect(replaced.photoId).toBe('ph-new');
    expect(replaced.crop).toBeUndefined();
    expect(replaced.clipShape).toBe('pill');
    expect(replaced.borderWidthPt).toBe(12);
    expect(replaced.x).toBeCloseTo(0.1, 6);
    expect(replaced.width).toBeCloseTo(0.3, 6);
    expect(state.photos['ph-1']).toBeUndefined();
    expect(state.photos['ph-new']).toBeDefined();

    // COMMIT_CROP_WITH_BOUNDS updates bounds, crop, and fitMode on PlainPage & GridPage.extraItems
    state = projectReducer(state, {
      type: 'COMMIT_CROP_WITH_BOUNDS',
      target: { kind: 'plain-item', pageId: gridPageId, itemId: extraId },
      bounds: { x: 0.2, y: 0.6, width: 0.3, height: 0.25 },
      crop: { scale: 1.8, offsetX: -0.1, offsetY: 0.05 },
      fitMode: 'cover',
    });
    const croppedExtra = (state.monthlyPages[1] as GridPage).extraItems![0]!;
    expect(croppedExtra.x).toBeCloseTo(0.2, 6);
    expect(croppedExtra.width).toBeCloseTo(0.3, 6);
    expect(croppedExtra.crop).toEqual({ scale: 1.8, offsetX: -0.1, offsetY: 0.05 });
    expect(croppedExtra.fitMode).toBe('cover');
  });

  it('enforces complete locked guards across all mutating actions and allows unlocking via UPDATE_ITEMS_STYLE', () => {
    const { project, plainPageId, gridPageId, item1Id } = makeReducerFixture();
    const lockedState = projectReducer(project, {
      type: 'UPDATE_ITEMS_STYLE',
      targets: [{ kind: 'plain-item', pageId: plainPageId, itemId: item1Id }],
      patch: { locked: true },
    });

    const originalItem = (lockedState.monthlyPages[0] as PlainPage).items[0]!;
    expect(originalItem.locked).toBe(true);

    expect(
      projectReducer(lockedState, {
        type: 'DELETE_ITEM',
        target: { kind: 'plain-item', pageId: plainPageId, itemId: item1Id },
      }),
    ).toBe(lockedState);

    expect(
      projectReducer(lockedState, {
        type: 'MOVE_PLAIN_ITEM',
        pageId: plainPageId,
        itemId: item1Id,
        x: 0.5,
        y: 0.5,
      }),
    ).toBe(lockedState);

    expect(
      projectReducer(lockedState, {
        type: 'RESIZE_PLAIN_ITEM',
        pageId: plainPageId,
        itemId: item1Id,
        bounds: { x: 0.2, y: 0.2, width: 0.5, height: 0.5 },
      }),
    ).toBe(lockedState);

    expect(
      projectReducer(lockedState, {
        type: 'UPDATE_PLAIN_ITEMS_BATCH',
        pageId: plainPageId,
        updates: [{ itemId: item1Id, x: 0.4, y: 0.4, width: 0.4, height: 0.4 }],
      }),
    ).toBe(lockedState);

    expect(
      projectReducer(lockedState, {
        type: 'DETACH_PHOTO_FROM_FRAME',
        pageId: plainPageId,
        itemId: item1Id,
      }),
    ).toBe(lockedState);

    expect(
      projectReducer(lockedState, {
        type: 'REPLACE_PHOTO_ON_TARGET',
        target: { kind: 'plain-item', pageId: plainPageId, itemId: item1Id },
        photo: makePhoto('ph-blocked', 1000, 1000),
      }),
    ).toBe(lockedState);

    expect(
      projectReducer(lockedState, {
        type: 'ROTATE_ITEM',
        target: { kind: 'plain-item', pageId: plainPageId, itemId: item1Id },
        deltaDeg: 90,
      }),
    ).toBe(lockedState);

    expect(
      projectReducer(lockedState, {
        type: 'FLIP_ITEMS',
        targets: [{ kind: 'plain-item', pageId: plainPageId, itemId: item1Id }],
        axis: 'x',
      }),
    ).toBe(lockedState);

    expect(
      projectReducer(lockedState, {
        type: 'COMMIT_CROP_WITH_BOUNDS',
        target: { kind: 'plain-item', pageId: plainPageId, itemId: item1Id },
        bounds: { x: 0.2, y: 0.2, width: 0.4, height: 0.4 },
        crop: { scale: 2, offsetX: 0, offsetY: 0 },
      }),
    ).toBe(lockedState);

    const moveRes = moveMonthlyItemToPage(
      lockedState.monthlyPages,
      { kind: 'plain-item', pageId: plainPageId, itemId: item1Id },
      gridPageId,
      lockedState.photos,
      'portrait',
    );
    expect(moveRes.error).toBe('Unlock item before moving it.');
    expect(moveRes.pages).toBe(lockedState.monthlyPages);

    // Unlocking via UPDATE_ITEMS_STYLE works and re-enables mutation
    const unlocked = projectReducer(lockedState, {
      type: 'UPDATE_ITEMS_STYLE',
      targets: [{ kind: 'plain-item', pageId: plainPageId, itemId: item1Id }],
      patch: { locked: false },
    });
    const movedAfterUnlock = projectReducer(unlocked, {
      type: 'MOVE_PLAIN_ITEM',
      pageId: plainPageId,
      itemId: item1Id,
      x: 0.4,
      y: 0.4,
    });
    expect((movedAfterUnlock.monthlyPages[0] as PlainPage).items[0]!.x).toBeCloseTo(0.4, 6);
  });

  it('supports arrange, rotate, and fit actions on GridPage.extraItems and ZinePage multi-slots (subSlotIndex)', () => {
    const { project, gridPageId, extraId, zinePageId } = makeReducerFixture();
    // Add a second extraItem on grid-1 so z-order & align work on extraItems
    let state: Project = {
      ...project,
      monthlyPages: project.monthlyPages.map((p) =>
        p.id === gridPageId && p.kind === 'grid'
          ? {
              ...p,
              extraItems: [
                ...(p.extraItems ?? []),
                makeItem('extra-2', {
                  photoId: 'ph-2',
                  x: 0.5,
                  y: 0.6,
                  width: 0.2,
                  height: 0.2,
                  zIndex: 2,
                }),
              ],
            }
          : p,
      ),
    };

    state = projectReducer(state, {
      type: 'ROTATE_ITEM',
      target: { kind: 'plain-item', pageId: gridPageId, itemId: extraId },
      deltaDeg: 90,
    });
    state = projectReducer(state, {
      type: 'TOGGLE_FIT_ITEM',
      target: { kind: 'plain-item', pageId: gridPageId, itemId: extraId },
    });
    state = projectReducer(state, {
      type: 'ALIGN_ITEMS',
      pageId: gridPageId,
      itemIds: [extraId],
      align: 'left',
    });
    state = projectReducer(state, {
      type: 'NUDGE_ITEMS',
      pageId: gridPageId,
      itemIds: [extraId],
      dx: 0.05,
      dy: 0.02,
    });
    state = projectReducer(state, {
      type: 'REORDER_Z_INDEX',
      pageId: gridPageId,
      itemIds: [extraId],
      action: 'front',
    });

    const g1 = state.monthlyPages[1] as GridPage;
    const extra1 = g1.extraItems!.find((it) => it.id === extraId)!;
    const extra2 = g1.extraItems!.find((it) => it.id === 'extra-2')!;
    expect(extra1.rotation).toBe(90);
    expect(extra1.fitMode).toBe('contain');
    expect(extra1.x).toBeCloseTo(0.05, 6);
    expect(extra1.zIndex).toBeGreaterThan(extra2.zIndex);

    // ZinePage multi-slot subSlotIndex 1 operations
    state = projectReducer(state, {
      type: 'ROTATE_ITEM',
      target: { kind: 'zine-page', pageId: zinePageId, subSlotIndex: 1 },
      deltaDeg: 90,
    });
    state = projectReducer(state, {
      type: 'TOGGLE_FIT_ITEM',
      target: { kind: 'zine-page', pageId: zinePageId, subSlotIndex: 1 },
    });
    state = projectReducer(state, {
      type: 'SET_ITEM_CROP',
      target: { kind: 'zine-page', pageId: zinePageId, subSlotIndex: 1 },
      crop: { scale: 1.6, offsetX: 0.12, offsetY: -0.08 },
    });
    state = projectReducer(state, {
      type: 'UPDATE_ITEMS_STYLE',
      targets: [{ kind: 'zine-page', pageId: zinePageId, subSlotIndex: 1 }],
      patch: { clipShape: 'circle', borderWidthPt: 3, borderColor: '#FFFFFF', opacity: 0.8 },
    });

    const zSlot0 = state.zinePages[0]!.items![0]!;
    const zSlot1 = state.zinePages[0]!.items![1]!;
    expect(zSlot0.rotation).toBe(0); // untouched
    expect(zSlot1.rotation).toBe(180);
    expect(zSlot1.fitMode).toBe('cover');
    expect(zSlot1.crop).toEqual({ scale: 1.6, offsetX: 0.12, offsetY: -0.08 });
    expect(zSlot1.clipShape).toBe('circle');
    expect(zSlot1.borderWidthPt).toBe(3);
    expect(zSlot1.opacity).toBe(0.8);
  });

  it('duplicates and reorders monthly pages cleanly with deep-copied items & bounds safety', () => {
    const { project, plainPageId, gridPageId } = makeReducerFixture();

    const duped = projectReducer(project, {
      type: 'DUPLICATE_MONTHLY_PAGE',
      pageId: plainPageId,
    });
    expect(duped.monthlyPages).toHaveLength(3);
    expect(duped.monthlyPages[0]!.id).toBe(plainPageId);
    expect(duped.monthlyPages[1]!.id).not.toBe(plainPageId);
    expect(duped.monthlyPages[2]!.id).toBe(gridPageId);

    const srcPlain = duped.monthlyPages[0] as PlainPage;
    const clonedPlain = duped.monthlyPages[1] as PlainPage;
    expect(clonedPlain.items).toHaveLength(srcPlain.items.length);
    expect(clonedPlain.items[0]!.id).not.toBe(srcPlain.items[0]!.id);
    expect(clonedPlain.items[0]!.crop).toEqual(srcPlain.items[0]!.crop);
    expect(clonedPlain.items[0]!.crop).not.toBe(srcPlain.items[0]!.crop);
    expect(clonedPlain.labels[0]!.id).not.toBe(srcPlain.labels[0]!.id);

    // Reorder valid indices
    const reordered = projectReducer(duped, {
      type: 'REORDER_MONTHLY_PAGE',
      fromIndex: 2,
      toIndex: 0,
    });
    expect(reordered.monthlyPages.map((p) => p.id)).toEqual([
      gridPageId,
      plainPageId,
      clonedPlain.id,
    ]);

    // Invalid bounds & no-ops preserve reference
    expect(
      projectReducer(reordered, { type: 'REORDER_MONTHLY_PAGE', fromIndex: -1, toIndex: 1 }),
    ).toBe(reordered);
    expect(
      projectReducer(reordered, { type: 'REORDER_MONTHLY_PAGE', fromIndex: 0, toIndex: 99 }),
    ).toBe(reordered);
    expect(
      projectReducer(reordered, { type: 'REORDER_MONTHLY_PAGE', fromIndex: 1, toIndex: 1 }),
    ).toBe(reordered);

    // Pure engine helpers check
    const engDup = duplicateMonthlyPage(project.monthlyPages, gridPageId);
    expect(engDup.duplicatedPage).not.toBeNull();
    expect((engDup.duplicatedPage as GridPage).extraItems![0]!.id).not.toBe(
      (project.monthlyPages[1] as GridPage).extraItems![0]!.id,
    );
    expect(reorderMonthlyPage(project.monthlyPages, 0, 5)).toBe(project.monthlyPages);
  });
});

describe('PDF vector export parity (src/export/pdfMonthly.ts & pdfZine.ts)', () => {
  it('emits Bezier clip paths, flip CTM transforms, opacity, and border strokes while leaving default items stream-clean', async () => {
    const plain = createEmptyPlainPage('p-vec');
    plain.items = [
      makeItem('default-rect', {
        photoId: 'ph-png',
        x: 0.05,
        y: 0.05,
        width: 0.2,
        height: 0.2,
        zIndex: 1,
      }),
      makeItem('styled-rounded', {
        photoId: 'ph-jpg',
        x: 0.3,
        y: 0.05,
        width: 0.25,
        height: 0.2,
        zIndex: 2,
        clipShape: 'rounded',
        cornerRadiusPt: 14,
        flipX: true,
        opacity: 0.5,
        borderWidthPt: 4,
        borderColor: '#C2492D',
      }),
      makeItem('styled-pill', {
        photoId: 'ph-png',
        x: 0.6,
        y: 0.05,
        width: 0.3,
        height: 0.15,
        zIndex: 3,
        clipShape: 'pill',
        flipY: true,
      }),
      makeItem('styled-circle', {
        photoId: 'ph-jpg',
        x: 0.1,
        y: 0.4,
        width: 0.25,
        height: 0.25,
        zIndex: 4,
        clipShape: 'circle',
        flipX: true,
        flipY: true,
        borderWidthPt: 4,
        borderColor: '#2B2118',
      }),
    ];

    const loader = async (id: string) =>
      id === 'ph-png'
        ? { format: 'png' as const, bytes: TINY_PNG_BYTES }
        : { format: 'jpg' as const, bytes: TINY_JPEG_BYTES };

    // 1. Default-only page emits zero Bezier curves, zero mirror CTM (-1), zero border strokes
    const defaultOnly = createEmptyPlainPage('p-default');
    defaultOnly.items = [plain.items[0]!];
    const defaultProj: Project = {
      ...createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Default' }),
      photos: { 'ph-png': makePhoto('ph-png', 100, 100, 'image/png') },
      monthlyPages: [defaultOnly],
    };
    const defaultDoc = await PDFDocument.load(await buildMonthlyPdfBytes(defaultProj, loader));
    const defaultStream = getPageStreamText(defaultDoc, 0);
    expect(defaultStream).not.toMatch(/\s+c\b/);
    expect(defaultStream).not.toMatch(/-1\s+0\s+0\s+[-\d.]+\s+0\s+0\s+cm/);
    expect(defaultStream).not.toMatch(/\bS\b/);

    // 2. Styled items emit Bezier clip curves (c), mirror CTM (-1 cm), border stroke (S & 4 w), and opacity
    const styledProj: Project = {
      ...createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Styled' }),
      photos: {
        'ph-png': makePhoto('ph-png', 100, 100, 'image/png'),
        'ph-jpg': makePhoto('ph-jpg', 100, 100, 'image/jpeg'),
      },
      monthlyPages: [plain],
    };
    const styledDoc = await PDFDocument.load(await buildMonthlyPdfBytes(styledProj, loader));
    expect(styledDoc.getPageCount()).toBe(1);
    const styledStream = getPageStreamText(styledDoc, 0);

    const bezierCount = [...styledStream.matchAll(/\s+c\b/g)].length;
    // rounded (4 curves clip + 4 curves border) + pill (4) + circle (4 clip + 4 border) = 20 Bezier curves
    expect(bezierCount).toBe(20);
    expect(styledStream).toMatch(/-1\s+0\s+0\s+1\s+0\s+0\s+cm/); // flipX
    expect(styledStream).toMatch(/1\s+0\s+0\s+-1\s+0\s+0\s+cm/); // flipY
    expect(styledStream).toMatch(/-1\s+0\s+0\s+-1\s+0\s+0\s+cm/); // flipX + flipY
    expect(styledStream).toContain('4 w');
    expect(styledStream).toMatch(/\bS\b/);
    expect(styledStream).toMatch(/\/GS-\d+\s+gs/);
  });

  it('preserves crop (inverting pan on 180deg top-row panels) and visual styles in 8-page Zine PDF export', async () => {
    const zPages = Array.from({ length: 8 }, (_, idx) => createEmptyZinePage(idx + 1, `zp-${idx + 1}`));
    // Page 1 (bottom row, rotation 0)
    zPages[0]!.item = {
      photoId: 'ph-a',
      rotation: 0,
      fitMode: 'cover',
      crop: { scale: 1.5, offsetX: 0.2, offsetY: 0.1 },
      clipShape: 'rounded',
      cornerRadiusPt: 10,
      flipX: true,
      borderWidthPt: 4,
      borderColor: '#C2492D',
      opacity: 0.5,
    };
    // Page 2 (top row, rotation 180)
    zPages[1]!.item = {
      photoId: 'ph-b',
      rotation: 0,
      fitMode: 'cover',
      crop: { scale: 1.5, offsetX: 0.2, offsetY: 0.1 },
      clipShape: 'circle',
      flipY: true,
      borderWidthPt: 3,
      borderColor: '#2B2118',
    };

    const project: Project = {
      ...createEmptyProject({ mode: 'zine', orientation: 'portrait', title: 'Zine Vector' }),
      zinePhotosPerPage: 1,
      photos: {
        'ph-a': makePhoto('ph-a', 100, 100, 'image/png'),
        'ph-b': makePhoto('ph-b', 100, 100, 'image/jpeg'),
      },
      zinePages: zPages,
    };

    const zineBytes = await buildZinePdfBytes(project, async (id) =>
      id === 'ph-a'
        ? { format: 'png', bytes: TINY_PNG_BYTES }
        : { format: 'jpg', bytes: TINY_JPEG_BYTES },
    );
    const zineDoc = await PDFDocument.load(zineBytes);
    expect(zineDoc.getPageCount()).toBe(1);
    const stream = getPageStreamText(zineDoc, 0);

    // Bezier clips + borders + flips + opacity present in zine stream
    expect([...stream.matchAll(/\s+c\b/g)].length).toBeGreaterThanOrEqual(16);
    expect(stream).toMatch(/-1\s+0\s+0\s+1\s+0\s+0\s+cm/);
    expect(stream).toMatch(/1\s+0\s+0\s+-1\s+0\s+0\s+cm/);
    expect(stream).toContain('4 w');
    expect(stream).toContain('3 w');
    expect(stream).toMatch(/\bS\b/);
    expect(stream).toMatch(/\/GS-\d+\s+gs/);

    // Verify pan inversion math on 180deg panel 2 (x: 0.75..1, yTop: 0..0.5 -> PDF rect x=631.4175, y=297.64, w=210.4725, h=297.64)
    // Panel 2 center = (631.4175 + 105.23625, 297.64 + 148.82) = (736.65375, 446.46)
    // Inverted pan: offsetX = -0.2 => panX = -0.2 * 210.4725 = -42.0945; offsetY = -0.1 => -panY = +0.1 * 297.64 = +29.764
    // Expected flipY translate center: cx = 694.55925, cy = 476.224
    const panelW = A4_LANDSCAPE_PT.width * 0.25;
    const panelH = A4_LANDSCAPE_PT.height * 0.5;
    const expectedCx2 = 0.75 * A4_LANDSCAPE_PT.width + panelW / 2 - 0.2 * panelW;
    const expectedCy2 = panelH + panelH / 2 + 0.1 * panelH;
    const translateMatches = [...stream.matchAll(/1\s+0\s+0\s+1\s+([-0-9.]+)\s+([-0-9.]+)\s+cm/g)].map(
      (m) => ({ x: Number(m[1]), y: Number(m[2]) }),
    );
    expect(
      translateMatches.some(
        (t) => Math.abs(t.x - expectedCx2) < 0.05 && Math.abs(t.y - expectedCy2) < 0.05,
      ),
    ).toBe(true);
  });

  it('hydrates legacy saved projects missing optional everyday style/layout fields cleanly', async () => {
    const legacyMonthly: Project = JSON.parse(
      JSON.stringify({
        id: 'legacy-proj',
        title: 'Legacy Dec',
        mode: 'monthly',
        orientation: 'portrait',
        showCutGuides: false,
        photos: {
          p1: makePhoto('p1', 1080, 1920, 'image/png'),
          p2: makePhoto('p2', 1600, 1200, 'image/png'),
        },
        monthlyPages: [
          {
            id: 'g-legacy',
            kind: 'grid',
            cols: 5,
            rows: 4,
            slots: [
              { photoId: 'p1', rotation: 0, fitMode: 'cover' },
              ...Array.from({ length: 19 }, () => null),
            ],
            strokes: [],
            labels: [],
          },
          {
            id: 'pl-legacy',
            kind: 'plain',
            items: [
              {
                id: 'i-legacy',
                photoId: 'p2',
                x: 0.1,
                y: 0.1,
                width: 0.3,
                height: 0.2,
                rotation: 90,
                fitMode: 'contain',
                zIndex: 1,
              },
            ],
            strokes: [],
            labels: [],
          },
        ],
        zinePages: [1, 2, 3, 4].map((n) => createEmptyZinePage(n, `lz-${n}`)),
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
      }),
    );

    const toggled = projectReducer(legacyMonthly, { type: 'TOGGLE_GRID_OVERLAY' });
    expect(toggled.showGridOverlay).toBe(false);

    const aligned = projectReducer(legacyMonthly, {
      type: 'ALIGN_ITEMS',
      pageId: 'pl-legacy',
      itemIds: ['i-legacy'],
      align: 'center',
    });
    expect((aligned.monthlyPages[1] as PlainPage).items[0]!.x).toBeCloseTo(0.35, 6);

    const pdfBytes = await buildMonthlyPdfBytes(aligned, async () => ({
      format: 'png',
      bytes: TINY_PNG_BYTES,
    }));
    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBe(2);
  });

  it('reorders layers from a top-to-bottom list with setLayerOrder', () => {
    const a = makeItem('a', { zIndex: 1 });
    const b = makeItem('b', { zIndex: 2 });
    const c = makeItem('c', { zIndex: 3 });

    const next = setLayerOrder([a, b, c], ['a', 'c', 'b']);
    const zById = new Map(next.map((it) => [it.id, it.zIndex]));
    expect(zById.get('a')).toBe(3);
    expect(zById.get('c')).toBe(2);
    expect(zById.get('b')).toBe(1);

    // Omitted items stay at the back in existing relative order.
    const partial = setLayerOrder([a, b, c], ['b']);
    const pz = new Map(partial.map((it) => [it.id, it.zIndex]));
    expect(pz.get('b')).toBe(3);
    expect(pz.get('c')).toBe(2);
    expect(pz.get('a')).toBe(1);
  });

  it('swaps photo contents between freeform items and grid slots while honoring locks', () => {
    const plain = createEmptyPlainPage('p-swap');
    plain.items = [
      makeItem('f1', { photoId: 'ph-a', x: 0.1, y: 0.1, width: 0.3, height: 0.4, zIndex: 1, rotation: 90 }),
      makeItem('f2', { photoId: 'ph-b', x: 0.5, y: 0.2, width: 0.25, height: 0.25, zIndex: 2, flipX: true }),
      makeItem('f3', { photoId: 'ph-locked', x: 0.1, y: 0.6, width: 0.2, height: 0.2, zIndex: 3, locked: true }),
    ];

    const grid = createEmptyGridPage('portrait', 'g-swap');
    grid.slots[0] = { photoId: 'ph-slot', rotation: 0, fitMode: 'contain' };

    const swappedFree = swapAnyItems(
      [plain, grid],
      { kind: 'plain-item', pageId: 'p-swap', itemId: 'f1' },
      { kind: 'plain-item', pageId: 'p-swap', itemId: 'f2' },
    );
    const sp = swappedFree[0] as PlainPage;
    expect(sp.items[0]!.photoId).toBe('ph-b');
    expect(sp.items[0]!.flipX).toBe(true);
    expect(sp.items[0]!.width).toBe(0.3); // frame geometry stays put
    expect(sp.items[0]!.zIndex).toBe(1);
    expect(sp.items[1]!.photoId).toBe('ph-a');
    expect(sp.items[1]!.rotation).toBe(90);
    expect(sp.items[1]!.width).toBe(0.25);

    // Locked items cannot be swapped.
    const blocked = swapAnyItems(
      [plain, grid],
      { kind: 'plain-item', pageId: 'p-swap', itemId: 'f1' },
      { kind: 'plain-item', pageId: 'p-swap', itemId: 'f3' },
    );
    expect(blocked).toBe(blocked);
    expect((blocked[0] as PlainPage).items[0]!.photoId).toBe('ph-a');

    // Cross-kind swap: grid-slot <-> freeform item
    const swappedMixed = swapAnyItems(
      [plain, grid],
      { kind: 'grid-slot', pageId: 'g-swap', slotIndex: 0 },
      { kind: 'plain-item', pageId: 'p-swap', itemId: 'f1' },
    );
    expect((swappedMixed[1] as GridPage).slots[0]!.photoId).toBe('ph-a');
    expect((swappedMixed[0] as PlainPage).items[0]!.photoId).toBe('ph-slot');
  });

  it('swaps sub-slots inside a multi-photo zine page', () => {
    const z1 = createEmptyZinePage(1, 'zp-1');
    z1.item = { photoId: 'za', rotation: 0, fitMode: 'cover' };
    z1.items = [
      { photoId: 'za', rotation: 0, fitMode: 'cover' },
      { photoId: 'zb', rotation: 180, fitMode: 'contain' },
      null,
      null,
    ];
    const swapped = swapZineSubSlots([z1], 'zp-1', 0, 1, 4);
    expect(swapped[0]!.items?.[0]?.photoId).toBe('zb');
    expect(swapped[0]!.items?.[1]?.photoId).toBe('za');
    expect(swapped[0]!.item?.photoId).toBe('zb');
  });

  it('emits resize center alignment cues when an un-snapped axis centers on page or sibling', () => {
    const res = computeResizeSnap({
      corner: 'se',
      rawBounds: { x: 0.2, y: 0.1, width: 0.6, height: 0.35 },
      targets: [],
      aspectLocked: true,
      aspectRatio: 0.6 / 0.35,
    });
    // Center X = 0.2 + 0.3 = 0.5 -> page center guide emitted.
    expect(res.guides).toContainEqual({ axis: 'x', pos: 0.5 });
  });

  it('trims top/bottom and left/right letterbox gaps in getVisiblePhotoSelectionRect for contain photos', () => {
    // 1:1 photo in a 4x5 portrait A4 slot (w=0.25, h=0.20 -> 52.5 x 59.4 mm, taller than square)
    const sqRect = getVisiblePhotoSelectionRect(
      { x: 0, y: 0.8, width: 0.25, height: 0.2 },
      { hasPhoto: true, photoAspect: 1, rotation: 0, fitMode: 'contain' },
      A4_PORTRAIT_PT,
    );
    expect(sqRect.x).toBeCloseTo(0, 6);
    expect(sqRect.width).toBeCloseTo(0.25, 6);
    expect(sqRect.height).toBeLessThan(0.2);
    expect(sqRect.y).toBeGreaterThan(0.8);
    expect(sqRect.y + sqRect.height).toBeLessThan(1.0);
    // Physical rendered width == physical rendered height (true 1:1)
    expect(sqRect.width * A4_PORTRAIT_PT.width).toBeCloseTo(
      sqRect.height * A4_PORTRAIT_PT.height,
      3,
    );

    // Rotated 4:3 photo (effective 3:4 = 0.75) in a 4x4 portrait cell (52.5 x 74.25 mm)
    const rotRect = getVisiblePhotoSelectionRect(
      { x: 0.25, y: 0.75, width: 0.25, height: 0.25 },
      { hasPhoto: true, photoAspect: 4 / 3, rotation: 90, fitMode: 'contain' },
      A4_PORTRAIT_PT,
    );
    expect(rotRect.height).toBeLessThan(0.25);
    expect(
      (rotRect.width * A4_PORTRAIT_PT.width) / (rotRect.height * A4_PORTRAIT_PT.height),
    ).toBeCloseTo(3 / 4, 4);

    // Cover mode or bordered frame returns full frame bounds untouched
    const coverRect = getVisiblePhotoSelectionRect(
      { x: 0, y: 0.75, width: 0.2, height: 0.25 },
      { hasPhoto: true, photoAspect: 9 / 16, rotation: 0, fitMode: 'cover' },
      A4_PORTRAIT_PT,
    );
    expect(coverRect).toEqual({ x: 0, y: 0.75, width: 0.2, height: 0.25 });

    const borderedRect = getVisiblePhotoSelectionRect(
      { x: 0, y: 0.8, width: 0.25, height: 0.2 },
      { hasPhoto: true, photoAspect: 1, rotation: 0, fitMode: 'contain', borderWidthPt: 4 },
      A4_PORTRAIT_PT,
    );
    expect(borderedRect).toEqual({ x: 0, y: 0.8, width: 0.25, height: 0.2 });
  });
});
