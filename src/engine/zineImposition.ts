import {
  A4_LANDSCAPE_PT,
  type GridSlotItem,
  type PhotoAsset,
  type ZinePage,
  type ZinePhotosPerPage,
} from '../types/project';
import { isLandscapeAspect } from './aspect';
import { sortPhotosChronologically } from './monthlyLayout';

export interface ImposedPanel {
  pageNumber: number;
  rotation: 0 | 180;
  // Normalized 0..1 coordinates on A4 Landscape sheet (top-left origin)
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImposedMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'cut' | 'fold';
}

export interface ImposedSheet {
  sheetNumber: number;
  side: 'front' | 'back';
  pdfPageNumber: number;
  panels: ImposedPanel[];
  marks: ImposedMark[];
}

export type ZineLayoutKind = '4-page-folio' | '8-page-pocket' | 'saddle-stitch';

export interface ZineImpositionPlan {
  pageCount: number;
  layoutKind: ZineLayoutKind;
  doubleSided: boolean;
  sheetCount: number;
  pdfPageCount: number;
  sheetPt: typeof A4_LANDSCAPE_PT;
  sheets: ImposedSheet[];
}

export interface ZineGuideStep {
  stepNumber: number;
  title: string;
  instruction: string;
  diagramId: string;
}

export interface ZineFoldingGuide {
  pageCount: number;
  layoutKind: ZineLayoutKind;
  summary: string;
  printNote: string;
  steps: ZineGuideStep[];
}

let fallbackCounter = 0;

function createZineId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `zine-${globalThis.crypto.randomUUID()}`;
  }
  fallbackCounter += 1;
  return `zine-${Date.now().toString(36)}-${fallbackCounter}`;
}

export function getZineSubGrid(photosPerPage: ZinePhotosPerPage): {
  cols: number;
  rows: number;
} {
  if (photosPerPage === 2) return { cols: 1, rows: 2 };
  if (photosPerPage === 4) return { cols: 2, rows: 2 };
  if (photosPerPage === 6) return { cols: 2, rows: 3 };
  return { cols: 1, rows: 1 };
}

export function getZinePageItems(
  page: ZinePage,
  photosPerPage: ZinePhotosPerPage = 1,
): Array<GridSlotItem | null> {
  if (page.items && page.items.length === photosPerPage) {
    return page.items;
  }
  const base: Array<GridSlotItem | null> =
    page.items && page.items.length > 0 ? [...page.items] : [page.item ? { ...page.item } : null];
  while (base.length < photosPerPage) {
    base.push(null);
  }
  return base.slice(0, photosPerPage);
}

export function computeZinePageCount(
  photoCount: number,
  photosPerPage: ZinePhotosPerPage = 1,
): number {
  if (!Number.isFinite(photoCount) || photoCount <= 0) {
    return 4;
  }
  const requiredPanels = Math.ceil(photoCount / Math.max(1, photosPerPage));
  return Math.max(4, Math.ceil(requiredPanels / 4) * 4);
}

export function createEmptyZinePage(pageNumber: number, id?: string): ZinePage {
  return {
    id: id ?? createZineId(),
    kind: 'zine',
    pageNumber,
    item: null,
    strokes: [],
    labels: [],
  };
}

export function getDefaultZineItemForPhoto(photo: PhotoAsset): GridSlotItem {
  if (isLandscapeAspect(photo.aspectClass)) {
    return {
      photoId: photo.id,
      rotation: 90,
      fitMode: photo.aspectClass === '16:9' ? 'cover' : 'contain',
    };
  }
  if (photo.aspectClass === '9:16') {
    return { photoId: photo.id, rotation: 0, fitMode: 'cover' };
  }
  return { photoId: photo.id, rotation: 0, fitMode: 'contain' };
}

export function importPhotosIntoZineProject(
  existingPages: ZinePage[],
  incomingPhotos: PhotoAsset[],
  photosPerPage: ZinePhotosPerPage = 1,
): ZinePage[] {
  const ordered = sortPhotosChronologically(incomingPhotos);
  const working: ZinePage[] = existingPages.map((page, index) => ({
    ...page,
    pageNumber: index + 1,
    item: page.item ? { ...page.item } : null,
    items: getZinePageItems(page, photosPerPage).map((slot) => (slot ? { ...slot } : null)),
    strokes: page.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })),
    labels: page.labels.map((l) => ({ ...l })),
  }));

  // Ensure initial zine has at least one 4-page signature.
  const baseCount = computeZinePageCount(working.length, 1);
  while (working.length < baseCount) {
    const newPage = createEmptyZinePage(working.length + 1);
    newPage.items = Array.from({ length: photosPerPage }, () => null);
    working.push(newPage);
  }

  let cursor = 0;
  const fillAvailable = () => {
    for (let i = 0; i < working.length && cursor < ordered.length; i += 1) {
      const page = working[i]!;
      const slots = page.items ?? Array.from({ length: photosPerPage }, () => null);
      for (let s = 0; s < photosPerPage && cursor < ordered.length; s += 1) {
        if (slots[s] !== null) continue;
        const item = getDefaultZineItemForPhoto(ordered[cursor]!);
        slots[s] = item;
        if (s === 0) page.item = item;
        cursor += 1;
      }
      page.items = slots;
    }
  };

  fillAvailable();

  if (cursor < ordered.length) {
    const remaining = ordered.length - cursor;
    const neededExtraPanels = Math.ceil(remaining / photosPerPage);
    const targetTotal = Math.max(4, Math.ceil((working.length + neededExtraPanels) / 4) * 4);
    while (working.length < targetTotal) {
      const newPage = createEmptyZinePage(working.length + 1);
      newPage.items = Array.from({ length: photosPerPage }, () => null);
      working.push(newPage);
    }
    fillAvailable();
  }

  return working;
}

export function repackZinePages(
  existingPages: ZinePage[],
  newPhotosPerPage: ZinePhotosPerPage,
): ZinePage[] {
  const collected: GridSlotItem[] = [];
  for (const page of existingPages) {
    const slots = page.items && page.items.length > 0 ? page.items : [page.item];
    for (const slot of slots) {
      if (slot) collected.push({ ...slot });
    }
  }
  const targetCount = computeZinePageCount(collected.length, newPhotosPerPage);
  const nextPages: ZinePage[] = Array.from({ length: targetCount }, (_, i) => {
    const base = existingPages[i];
    const p = createEmptyZinePage(i + 1, base?.id);
    p.strokes = base?.strokes.map((s) => ({ ...s, points: s.points.map((pt) => ({ ...pt })) })) ?? [];
    p.labels = base?.labels.map((l) => ({ ...l })) ?? [];
    p.items = Array.from({ length: newPhotosPerPage }, () => null);
    return p;
  });

  let cursor = 0;
  for (let i = 0; i < nextPages.length && cursor < collected.length; i += 1) {
    const page = nextPages[i]!;
    for (let s = 0; s < newPhotosPerPage && cursor < collected.length; s += 1) {
      const item = collected[cursor]!;
      page.items![s] = item;
      if (s === 0) page.item = item;
      cursor += 1;
    }
  }
  return nextPages;
}

export function addZineSignature(existingPages: ZinePage[]): ZinePage[] {
  const working: ZinePage[] = existingPages.map((page, index) => ({
    ...page,
    pageNumber: index + 1,
    item: page.item ? { ...page.item } : null,
    strokes: page.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })),
    labels: page.labels.map((l) => ({ ...l })),
  }));

  for (let i = 0; i < 4; i += 1) {
    working.push(createEmptyZinePage(working.length + 1));
  }
  return working;
}

export function buildZineImposition(pageCount: number): ZineImpositionPlan {
  if (!Number.isInteger(pageCount) || pageCount < 4 || pageCount % 4 !== 0) {
    throw new RangeError(`Zine pageCount must be a positive multiple of 4, got ${pageCount}`);
  }

  if (pageCount === 4) {
    const centerFold: ImposedMark = { x1: 0.5, y1: 0, x2: 0.5, y2: 1, kind: 'fold' };
    return {
      pageCount: 4,
      layoutKind: '4-page-folio',
      doubleSided: true,
      sheetCount: 1,
      pdfPageCount: 2,
      sheetPt: A4_LANDSCAPE_PT,
      sheets: [
        {
          sheetNumber: 1,
          side: 'front',
          pdfPageNumber: 1,
          panels: [
            { pageNumber: 4, rotation: 0, x: 0, y: 0, width: 0.5, height: 1 },
            { pageNumber: 1, rotation: 0, x: 0.5, y: 0, width: 0.5, height: 1 },
          ],
          marks: [centerFold],
        },
        {
          sheetNumber: 1,
          side: 'back',
          pdfPageNumber: 2,
          panels: [
            { pageNumber: 2, rotation: 0, x: 0, y: 0, width: 0.5, height: 1 },
            { pageNumber: 3, rotation: 0, x: 0.5, y: 0, width: 0.5, height: 1 },
          ],
          marks: [centerFold],
        },
      ],
    };
  }

  if (pageCount === 8) {
    // Classic 1-sheet 8-page pocket zine: top row is inverted 180° so panels read upright once folded.
    return {
      pageCount: 8,
      layoutKind: '8-page-pocket',
      doubleSided: false,
      sheetCount: 1,
      pdfPageCount: 1,
      sheetPt: A4_LANDSCAPE_PT,
      sheets: [
        {
          sheetNumber: 1,
          side: 'front',
          pdfPageNumber: 1,
          panels: [
            { pageNumber: 5, rotation: 180, x: 0, y: 0, width: 0.25, height: 0.5 },
            { pageNumber: 4, rotation: 180, x: 0.25, y: 0, width: 0.25, height: 0.5 },
            { pageNumber: 3, rotation: 180, x: 0.5, y: 0, width: 0.25, height: 0.5 },
            { pageNumber: 2, rotation: 180, x: 0.75, y: 0, width: 0.25, height: 0.5 },
            { pageNumber: 6, rotation: 0, x: 0, y: 0.5, width: 0.25, height: 0.5 },
            { pageNumber: 7, rotation: 0, x: 0.25, y: 0.5, width: 0.25, height: 0.5 },
            { pageNumber: 8, rotation: 0, x: 0.5, y: 0.5, width: 0.25, height: 0.5 },
            { pageNumber: 1, rotation: 0, x: 0.75, y: 0.5, width: 0.25, height: 0.5 },
          ],
          marks: [
            { x1: 0.25, y1: 0.5, x2: 0.75, y2: 0.5, kind: 'cut' },
            { x1: 0.25, y1: 0, x2: 0.25, y2: 1, kind: 'fold' },
            { x1: 0.5, y1: 0, x2: 0.5, y2: 1, kind: 'fold' },
            { x1: 0.75, y1: 0, x2: 0.75, y2: 1, kind: 'fold' },
            { x1: 0, y1: 0.5, x2: 0.25, y2: 0.5, kind: 'fold' },
            { x1: 0.75, y1: 0.5, x2: 1, y2: 0.5, kind: 'fold' },
          ],
        },
      ],
    };
  }

  const sheetCount = pageCount / 4;
  const centerFold: ImposedMark = { x1: 0.5, y1: 0, x2: 0.5, y2: 1, kind: 'fold' };
  const sheets: ImposedSheet[] = [];

  for (let s = 0; s < sheetCount; s += 1) {
    sheets.push({
      sheetNumber: s + 1,
      side: 'front',
      pdfPageNumber: 2 * s + 1,
      panels: [
        { pageNumber: pageCount - 2 * s, rotation: 0, x: 0, y: 0, width: 0.5, height: 1 },
        { pageNumber: 2 * s + 1, rotation: 0, x: 0.5, y: 0, width: 0.5, height: 1 },
      ],
      marks: [centerFold],
    });
    sheets.push({
      sheetNumber: s + 1,
      side: 'back',
      pdfPageNumber: 2 * s + 2,
      panels: [
        { pageNumber: 2 * s + 2, rotation: 0, x: 0, y: 0, width: 0.5, height: 1 },
        { pageNumber: pageCount - 2 * s - 1, rotation: 0, x: 0.5, y: 0, width: 0.5, height: 1 },
      ],
      marks: [centerFold],
    });
  }

  return {
    pageCount,
    layoutKind: 'saddle-stitch',
    doubleSided: true,
    sheetCount,
    pdfPageCount: sheetCount * 2,
    sheetPt: A4_LANDSCAPE_PT,
    sheets,
  };
}

export function getZineFoldingGuide(pageCount: number): ZineFoldingGuide {
  const plan = buildZineImposition(pageCount);

  if (plan.layoutKind === '4-page-folio') {
    return {
      pageCount,
      layoutKind: plan.layoutKind,
      summary: '1 double-sided A4 sheet folded once into an A5 booklet.',
      printNote: 'Print double-sided (A4 Landscape, 100% scale, flip on short edge).',
      steps: [
        {
          stepNumber: 1,
          title: 'Print double-sided',
          instruction:
            'Print both PDF pages on 1 A4 sheet in Landscape at 100% scale, choosing "Flip on Short Edge".',
          diagramId: 'folio-print',
        },
        {
          stepNumber: 2,
          title: 'Fold in half',
          instruction:
            'Fold the printed sheet cleanly down the center vertical line so Page 1 faces outward as the front cover.',
          diagramId: 'folio-fold',
        },
      ],
    };
  }

  if (plan.layoutKind === '8-page-pocket') {
    return {
      pageCount,
      layoutKind: plan.layoutKind,
      summary: '1 single-sided A4 sheet folded and slit into an 8-page pocket zine (no staples needed).',
      printNote: 'Print single-sided (A4 Landscape, 100% scale / Actual Size).',
      steps: [
        {
          stepNumber: 1,
          title: 'Print single-sided',
          instruction:
            'Print the single A4 Landscape PDF page at 100% scale. Top-row pages (5–2) appear upside down by design.',
          diagramId: 'pocket-print',
        },
        {
          stepNumber: 2,
          title: 'Fold widthwise & cut center slit',
          instruction:
            'Fold the sheet in half along the short middle crease (printed side out), then cut along the dashed red center slit from the fold halfway to the edge.',
          diagramId: 'pocket-cut',
        },
        {
          stepNumber: 3,
          title: 'Unfold & fold lengthwise',
          instruction:
            'Open the sheet flat, then fold it lengthwise along the horizontal crease with the printed panels facing outward.',
          diagramId: 'pocket-long-fold',
        },
        {
          stepNumber: 4,
          title: 'Push ends inward into a cross',
          instruction:
            'Hold both ends and push them toward the center so the cut slit opens into a diamond and then a 4-wing cross.',
          diagramId: 'pocket-cross',
        },
        {
          stepNumber: 5,
          title: 'Collapse into booklet',
          instruction:
            'Fold the wings around so Page 1 sits on the front cover and Page 8 sits on the back. Crease the spine flat.',
          diagramId: 'pocket-collapse',
        },
      ],
    };
  }

  return {
    pageCount,
    layoutKind: plan.layoutKind,
    summary: `${plan.sheetCount} double-sided A4 sheets stacked, folded, and stapled into a ${pageCount}-page A5 saddle-stitch booklet.`,
    printNote: 'Print double-sided (A4 Landscape, 100% scale, flip on short edge).',
    steps: [
      {
        stepNumber: 1,
        title: 'Print double-sided sheets',
        instruction: `Print all ${plan.pdfPageCount} PDF pages onto ${plan.sheetCount} A4 sheets in Landscape at 100% scale with "Flip on Short Edge".`,
        diagramId: 'saddle-print',
      },
      {
        stepNumber: 2,
        title: 'Stack sheets in order',
        instruction:
          'Lay Sheet 1 (Pages 1 & back cover facing down) on the table, then stack Sheet 2, Sheet 3, etc. cleanly on top.',
        diagramId: 'saddle-stack',
      },
      {
        stepNumber: 3,
        title: 'Fold the stack in half',
        instruction:
          'Align the edges and fold the entire stack together along the vertical center crease with Page 1 on the outside.',
        diagramId: 'saddle-fold',
      },
      {
        stepNumber: 4,
        title: 'Staple the spine',
        instruction:
          'Place two staples along the folded center spine from the outside inward (or bind with thread).',
        diagramId: 'saddle-staple',
      },
    ],
  };
}
