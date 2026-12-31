import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { classifyAspect } from '../src/engine';
import { buildProjectPdfBytes } from '../src/export/pdfExporter';
import { createEmptyProject, projectReducer } from '../src/state/useProjectStore';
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

const memoryByteLoader = async (photoId: string) => {
  if (photoId.includes('png')) {
    return { format: 'png' as const, bytes: TINY_PNG_BYTES };
  }
  return { format: 'jpg' as const, bytes: TINY_JPEG_BYTES };
};

describe('Monthly Print & Mini-Zine integration flow', () => {
  it('initializes empty projects with expected defaults', () => {
    const monthly = createEmptyProject({ mode: 'monthly', orientation: 'portrait' });
    expect(monthly.mode).toBe('monthly');
    expect(monthly.orientation).toBe('portrait');
    expect(monthly.showCutGuides).toBe(false);
    expect(monthly.monthlyPages).toHaveLength(1);
    expect(monthly.monthlyPages[0]?.kind).toBe('plain');
    expect(monthly.zinePages).toHaveLength(4);
    expect(monthly.title.length).toBeGreaterThan(0);

    const zine = createEmptyProject({
      mode: 'zine',
      orientation: 'portrait',
      title: 'Dec Pocket Zine',
    });
    expect(zine.title).toBe('Dec Pocket Zine');
    expect(zine.mode).toBe('zine');
    expect(zine.zinePages.map((p) => p.pageNumber)).toEqual([1, 2, 3, 4]);
  });

  it('handles smart import (9:16, 16:9 auto-rotate, 4:3 trailing plain), cross-page swap, page add/delete, orientation toggle, annotations, and PDF export', async () => {
    let project = createEmptyProject({
      mode: 'monthly',
      orientation: 'portrait',
      title: 'Dec 2026 Highlights',
    });

    // Import 21 portrait/landscape 9:16/16:9 photos + 2 4:3 photos -> exact 20 frames on page 1, 3 frames on page 2 (0 phantom slots!).
    const batch: PhotoAsset[] = [
      ...Array.from({ length: 20 }, (_, i) => makePhoto(`vert-${i}`, 1080, 1920)),
      makePhoto('wide-16x9-png', 1920, 1080, 'image/png'),
      makePhoto('odd-4x3-a', 1600, 1200),
      makePhoto('odd-4x3-b', 1200, 900, 'image/png'),
    ];

    project = projectReducer(project, { type: 'IMPORT_PHOTOS', photos: batch });

    expect(project.monthlyPages.map((p) => p.kind)).toEqual(['plain', 'plain']);
    expect(Object.keys(project.photos)).toHaveLength(23);
    expect((project.monthlyPages[0] as PlainPage).items).toHaveLength(20);
    expect((project.monthlyPages[1] as PlainPage).items).toHaveLength(3);

    // Explicitly switch to legacy GridPage fixture for the remaining grid-slot checks in this test.
    const gridBatchProject = {
      ...createEmptyProject({ mode: 'monthly', orientation: 'portrait', title: 'Dec 2026 Highlights' }),
      monthlyPages: [
        {
          id: 'legacy-g1',
          kind: 'grid' as const,
          cols: 5,
          rows: 4,
          slots: Array.from({ length: 20 }, (_, i) =>
            i === 0 ? { photoId: 'vert-0', rotation: 0 as const, fitMode: 'cover' as const } : null,
          ),
          strokes: [],
          labels: [],
        },
      ],
    };
    project = projectReducer(gridBatchProject, { type: 'IMPORT_PHOTOS', photos: batch.slice(1) });

    const grid1 = project.monthlyPages[0] as GridPage;
    const grid2 = project.monthlyPages[1] as GridPage;

    expect(grid1.slots.some((s) => s?.photoId === 'vert-0')).toBe(true);
    expect(grid2.slots.find((s) => s?.photoId === 'wide-16x9-png')?.rotation).toBe(90);
    // In default auto-pack mode, the two 4:3 photos tuck into grid2's empty bottom rows (zero extra page!).
    expect(grid2.extraItems?.map((item) => item.photoId)).toEqual(['odd-4x3-a', 'odd-4x3-b']);

    // Add a PlainPage explicitly to test freeform item editing + direct drop
    project = projectReducer(project, {
      type: 'ADD_MONTHLY_PAGE',
      kind: 'plain',
      afterPageId: grid2.id,
    });
    const plainTail = project.monthlyPages[2] as PlainPage;
    project = projectReducer(project, {
      type: 'ADD_PHOTOS_TO_PLAIN_PAGE',
      pageId: plainTail.id,
      photos: [makePhoto('odd-4x3-a', 1600, 1200), makePhoto('odd-4x3-b', 1600, 1200)],
    });
    const populatedPlain = project.monthlyPages[2] as PlainPage;

    // Tap-to-swap across Grid pages (grid1[0] <-> grid2[0])
    const g1First = grid1.slots[0]?.photoId;
    const g2First = grid2.slots[0]?.photoId;
    project = projectReducer(project, {
      type: 'SWAP_GRID_SLOTS',
      source: { pageId: grid1.id, slotIndex: 0 },
      target: { pageId: grid2.id, slotIndex: 0 },
    });
    expect((project.monthlyPages[0] as GridPage).slots[0]?.photoId).toBe(g2First);
    expect((project.monthlyPages[1] as GridPage).slots[0]?.photoId).toBe(g1First);

    // Direct slot placement + fit toggle + rotate
    const extraSlotPhoto = makePhoto('direct-1x1', 1000, 1000);
    project = projectReducer(project, {
      type: 'PLACE_PHOTO_IN_SLOT',
      pageId: grid2.id,
      slotIndex: 5,
      photo: extraSlotPhoto,
    });
    expect((project.monthlyPages[1] as GridPage).slots[5]).toEqual({
      photoId: 'direct-1x1',
      rotation: 0,
      fitMode: 'contain',
    });

    project = projectReducer(project, {
      type: 'TOGGLE_FIT_ITEM',
      target: { kind: 'grid-slot', pageId: grid2.id, slotIndex: 5 },
    });
    project = projectReducer(project, {
      type: 'ROTATE_ITEM',
      target: { kind: 'grid-slot', pageId: grid2.id, slotIndex: 5 },
    });
    expect((project.monthlyPages[1] as GridPage).slots[5]).toEqual({
      photoId: 'direct-1x1',
      rotation: 90,
      fitMode: 'cover',
    });

    // Freeform plain item move, resize, rotate, and direct add
    const firstPlainItem = populatedPlain.items[0]!;
    project = projectReducer(project, {
      type: 'MOVE_PLAIN_ITEM',
      pageId: plainTail.id,
      itemId: firstPlainItem.id,
      x: 0.12,
      y: 0.15,
    });
    project = projectReducer(project, {
      type: 'RESIZE_PLAIN_ITEM',
      pageId: plainTail.id,
      itemId: firstPlainItem.id,
      bounds: { x: 0.12, y: 0.15, width: 0.36, height: 0.24 },
    });
    project = projectReducer(project, {
      type: 'ROTATE_ITEM',
      target: { kind: 'plain-item', pageId: plainTail.id, itemId: firstPlainItem.id },
    });
    const updatedPlainItem = (project.monthlyPages[2] as PlainPage).items.find(
      (i) => i.id === firstPlainItem.id,
    )!;
    expect(updatedPlainItem.rotation).toBe(90);

    const dropPhoto = makePhoto('plain-drop', 800, 1000);
    project = projectReducer(project, {
      type: 'ADD_PHOTOS_TO_PLAIN_PAGE',
      pageId: plainTail.id,
      photos: [dropPhoto],
      dropPoint: { x: 0.7, y: 0.7 },
    });
    expect((project.monthlyPages[2] as PlainPage).items).toHaveLength(3);

    // Draw strokes: add 2, undo 1, clear all, then add 1 final stroke for PDF export
    project = projectReducer(project, {
      type: 'ADD_STROKE',
      pageId: grid1.id,
      stroke: {
        id: 'st-1',
        color: '#2B2118',
        widthPt: 3,
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.2, y: 0.2 },
        ],
      },
    });
    project = projectReducer(project, {
      type: 'ADD_STROKE',
      pageId: grid1.id,
      stroke: {
        id: 'st-2',
        color: '#C2492D',
        widthPt: 4,
        points: [
          { x: 0.3, y: 0.3 },
          { x: 0.4, y: 0.35 },
        ],
      },
    });
    expect(project.monthlyPages[0]?.strokes).toHaveLength(2);

    project = projectReducer(project, { type: 'UNDO_STROKE', pageId: grid1.id });
    expect(project.monthlyPages[0]?.strokes.map((s) => s.id)).toEqual(['st-1']);

    project = projectReducer(project, { type: 'CLEAR_STROKES', pageId: grid1.id });
    expect(project.monthlyPages[0]?.strokes).toHaveLength(0);

    project = projectReducer(project, {
      type: 'ADD_STROKE',
      pageId: grid1.id,
      stroke: {
        id: 'st-final',
        color: '#C2492D',
        widthPt: 2,
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.25, y: 0.15 },
        ],
      },
    });

    // Type labels: add, update, rotate, delete
    project = projectReducer(project, {
      type: 'ADD_LABEL',
      pageId: plainTail.id,
      label: {
        id: 'lbl-1',
        text: 'Dec Memories',
        x: 0.1,
        y: 0.88,
        fontSizePt: 18,
        color: '#2B2118',
        fontFamily: 'serif',
        rotation: 0,
      },
    });
    project = projectReducer(project, {
      type: 'ADD_LABEL',
      pageId: plainTail.id,
      label: {
        id: 'lbl-temp',
        text: 'Remove me',
        x: 0.5,
        y: 0.88,
        fontSizePt: 14,
        color: '#6B5B4D',
        fontFamily: 'sans',
        rotation: 0,
      },
    });
    project = projectReducer(project, {
      type: 'UPDATE_LABEL',
      pageId: plainTail.id,
      labelId: 'lbl-1',
      patch: { text: 'December 2026' },
    });
    project = projectReducer(project, {
      type: 'ROTATE_ITEM',
      target: { kind: 'label', pageId: plainTail.id, labelId: 'lbl-1' },
    });
    project = projectReducer(project, {
      type: 'DELETE_ITEM',
      target: { kind: 'label', pageId: plainTail.id, labelId: 'lbl-temp' },
    });
    expect(project.monthlyPages[2]?.labels).toHaveLength(1);
    expect(project.monthlyPages[2]?.labels[0]?.text).toBe('December 2026');
    expect(project.monthlyPages[2]?.labels[0]?.rotation).toBe(90);

    // Add & delete Grid and Plain pages
    project = projectReducer(project, {
      type: 'ADD_MONTHLY_PAGE',
      kind: 'grid',
      afterPageId: grid2.id,
    });
    expect(project.monthlyPages).toHaveLength(4);
    const addedGridId = project.monthlyPages[2]!.id;
    // Framed grid pages are now editable PlainPages with 20 real deletable frames!
    expect(project.monthlyPages[2]?.kind).toBe('plain');
    expect((project.monthlyPages[2] as PlainPage).items).toHaveLength(20);

    project = projectReducer(project, {
      type: 'ADD_MONTHLY_PAGE',
      kind: 'plain',
    });
    expect(project.monthlyPages).toHaveLength(5);
    const addedPlainId = project.monthlyPages[4]!.id;

    project = projectReducer(project, { type: 'DELETE_MONTHLY_PAGE', pageId: addedGridId });
    project = projectReducer(project, { type: 'DELETE_MONTHLY_PAGE', pageId: addedPlainId });
    expect(project.monthlyPages).toHaveLength(3);

    // Toggle cut guides and verify Portrait PDF output
    project = projectReducer(project, { type: 'TOGGLE_CUT_GUIDES', show: true });
    expect(project.showCutGuides).toBe(true);

    const portraitPdfBytes = await buildProjectPdfBytes(project, memoryByteLoader);
    const portraitDoc = await PDFDocument.load(portraitPdfBytes);
    expect(portraitDoc.getPageCount()).toBe(3);
    expect(portraitDoc.getPage(0).getWidth()).toBeCloseTo(A4_PORTRAIT_PT.width, 2);
    expect(portraitDoc.getPage(0).getHeight()).toBeCloseTo(A4_PORTRAIT_PT.height, 2);

    // Toggle orientation to Landscape (4x5) and verify auto-rotation & PDF dimensions
    project = projectReducer(project, { type: 'SET_ORIENTATION', orientation: 'landscape' });
    expect(project.orientation).toBe('landscape');
    const lGrid1 = project.monthlyPages[0] as GridPage;
    const lGrid2 = project.monthlyPages[1] as GridPage;
    expect(lGrid1.cols).toBe(4);
    expect(lGrid1.rows).toBe(5);
    // wide-16x9-png is now 0 deg in landscape; vert-0 is now 90 deg in landscape
    expect(lGrid1.slots[0]?.rotation).toBe(0);
    expect(lGrid2.slots[0]?.rotation).toBe(0);

    const landscapePdfBytes = await buildProjectPdfBytes(project, memoryByteLoader);
    const landscapeDoc = await PDFDocument.load(landscapePdfBytes);
    expect(landscapeDoc.getPageCount()).toBe(3);
    expect(landscapeDoc.getPage(0).getWidth()).toBeCloseTo(A4_LANDSCAPE_PT.width, 2);
    expect(landscapeDoc.getPage(0).getHeight()).toBeCloseTo(A4_LANDSCAPE_PT.height, 2);

    // Deleting a unique slot item prunes its unreferenced PhotoAsset
    project = projectReducer(project, {
      type: 'DELETE_ITEM',
      target: { kind: 'grid-slot', pageId: lGrid2.id, slotIndex: 5 },
    });
    expect(project.photos['direct-1x1']).toBeUndefined();
  });

  it('supports Mini-Zine dynamic sizing (4 -> 8 -> 12), swapZinePages, panel edits, annotations, and PDF imposition export', async () => {
    let zine = createEmptyProject({
      mode: 'zine',
      orientation: 'portrait',
      title: 'Winter Zine',
      zinePhotosPerPage: 1,
    });
    expect(zine.zinePages).toHaveLength(4);

    // Importing 6 photos auto-expands 4 -> 8 pages
    const sixPhotos = Array.from({ length: 6 }, (_, i) =>
      makePhoto(
        `z-${i + 1}${i % 2 === 0 ? '-png' : ''}`,
        i === 1 ? 1920 : 1080,
        i === 1 ? 1080 : 1920,
        i % 2 === 0 ? 'image/png' : 'image/jpeg',
      ),
    );
    zine = projectReducer(zine, { type: 'IMPORT_PHOTOS', photos: sixPhotos });
    expect(zine.zinePages).toHaveLength(8);
    expect(zine.zinePages[0]?.item?.photoId).toBe('z-1-png');
    expect(zine.zinePages[1]?.item?.rotation).toBe(90);
    expect(zine.zinePages[6]?.item).toBeNull();

    // Direct upload to panel 7, rotate + toggle fit
    const panel7Photo = makePhoto('z-panel7', 1200, 1200);
    zine = projectReducer(zine, {
      type: 'PLACE_PHOTO_IN_ZINE_PANEL',
      pageId: zine.zinePages[6]!.id,
      photo: panel7Photo,
    });
    expect(zine.zinePages[6]?.item?.photoId).toBe('z-panel7');

    zine = projectReducer(zine, {
      type: 'ROTATE_ITEM',
      target: { kind: 'zine-page', pageId: zine.zinePages[6]!.id },
    });
    zine = projectReducer(zine, {
      type: 'TOGGLE_FIT_ITEM',
      target: { kind: 'zine-page', pageId: zine.zinePages[6]!.id },
    });
    expect(zine.zinePages[6]?.item?.rotation).toBe(90);
    expect(zine.zinePages[6]?.item?.fitMode).toBe('cover');

    // Swap panels (Page 1 <-> Page 7)
    const p1Id = zine.zinePages[0]!.id;
    const p7Id = zine.zinePages[6]!.id;
    zine = projectReducer(zine, {
      type: 'SWAP_ZINE_PAGES',
      sourcePageId: p1Id,
      targetPageId: p7Id,
    });
    expect(zine.zinePages[0]?.item?.photoId).toBe('z-panel7');
    expect(zine.zinePages[6]?.item?.photoId).toBe('z-1-png');

    // Add label onto Page 1 & verify 8-page single-sheet A4 Landscape PDF
    zine = projectReducer(zine, {
      type: 'ADD_LABEL',
      pageId: p1Id,
      label: {
        id: 'zl-cover',
        text: 'Issue 01',
        x: 0.1,
        y: 0.1,
        fontSizePt: 16,
        color: '#C2492D',
        fontFamily: 'serif',
        rotation: 0,
      },
    });
    const pdf8Bytes = await buildProjectPdfBytes(zine, memoryByteLoader);
    const pdf8Doc = await PDFDocument.load(pdf8Bytes);
    expect(pdf8Doc.getPageCount()).toBe(1);
    expect(pdf8Doc.getPage(0).getWidth()).toBeCloseTo(A4_LANDSCAPE_PT.width, 2);
    expect(pdf8Doc.getPage(0).getHeight()).toBeCloseTo(A4_LANDSCAPE_PT.height, 2);

    // Add a 4-page signature (8 -> 12 pages) and verify 6-page duplex A4 Landscape PDF
    zine = projectReducer(zine, { type: 'ADD_ZINE_SIGNATURE' });
    expect(zine.zinePages).toHaveLength(12);
    expect(zine.zinePages[11]?.pageNumber).toBe(12);

    const pdf12Bytes = await buildProjectPdfBytes(zine, memoryByteLoader);
    const pdf12Doc = await PDFDocument.load(pdf12Bytes);
    expect(pdf12Doc.getPageCount()).toBe(6);
    expect(pdf12Doc.getPage(0).getWidth()).toBeCloseTo(A4_LANDSCAPE_PT.width, 2);
    expect(pdf12Doc.getPage(0).getHeight()).toBeCloseTo(A4_LANDSCAPE_PT.height, 2);

    // Delete panel item
    zine = projectReducer(zine, {
      type: 'DELETE_ITEM',
      target: { kind: 'zine-page', pageId: p1Id },
    });
    expect(zine.zinePages[0]?.item).toBeNull();
    expect(zine.photos['z-panel7']).toBeUndefined();
  });
});
