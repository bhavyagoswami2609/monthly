import type {
  AspectClass,
  FreeformItem,
  GridPage,
  GridTemplateKind,
  MonthlyPage,
  Orientation,
  PhotoAsset,
  PlainPage,
  RotationDeg,
  SelectionTarget,
} from '../types/project';
import {
  getAspectNumericRatio,
  getAutoRotationForGrid,
  getGridDimensions,
  getGridTemplateForAspect,
  getPagePt,
  TARGET_JOURNAL_PHOTO_AREA_PT,
} from './aspect';

const MARGIN_X = 0.025;
const MARGIN_Y = 0.02;
const GAP_X = 0.012;
const GAP_Y = 0.01;
// Maximum printed edge (~74mm portrait cell height ≈ 25% of A4 height) so irregular photos match journal size.
const MAX_JOURNAL_W_FRAC = 0.46;
const MAX_JOURNAL_H_FRAC = 0.27;
const FRAME_GAP_X = 0;
const FRAME_GAP_Y = 0;

let fallbackCounter = 0;

function createId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  fallbackCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackCounter}`;
}

function cloneMonthlyPage(page: MonthlyPage): MonthlyPage {
  if (page.kind === 'grid') {
    return {
      ...page,
      slots: page.slots.map((slot) =>
        slot ? { ...slot, crop: slot.crop ? { ...slot.crop } : undefined } : null,
      ),
      extraItems: page.extraItems?.map((item) => ({
        ...item,
        crop: item.crop ? { ...item.crop } : undefined,
      })),
      strokes: page.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })),
      labels: page.labels.map((l) => ({ ...l })),
    };
  }
  return {
    ...page,
    items: page.items.map((item) => ({
      ...item,
      crop: item.crop ? { ...item.crop } : undefined,
    })),
    strokes: page.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })),
    labels: page.labels.map((l) => ({ ...l })),
  };
}

export function sortPhotosChronologically(photos: PhotoAsset[]): PhotoAsset[] {
  return [...photos].sort((a, b) => {
    const timeA = a.capturedAt ?? a.createdAt;
    const timeB = b.capturedAt ?? b.createdAt;
    if (timeA !== timeB) return timeA - timeB;
    return a.name.localeCompare(b.name);
  });
}

export function createEmptyGridPage(
  orientation: Orientation,
  id?: string,
  template: GridTemplateKind = '9:16',
): GridPage {
  const { cols, rows, capacity } = getGridDimensions(orientation, template);
  return {
    id: id ?? createId('grid'),
    kind: 'grid',
    cols,
    rows,
    aspectTemplate: template,
    slots: Array.from({ length: capacity }, () => null),
    strokes: [],
    labels: [],
  };
}

export function createEmptyPlainPage(id?: string): PlainPage {
  return {
    id: id ?? createId('plain'),
    kind: 'plain',
    items: [],
    strokes: [],
    labels: [],
  };
}

function computePlainItemSize(
  aspectRatio: number,
  orientation: Orientation,
): { width: number; height: number } {
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const pagePt = getPagePt(orientation);
  // Size every photo to roughly match the physical print area of a reference 9:16 5x4 A4 slot.
  let physW = Math.sqrt(TARGET_JOURNAL_PHOTO_AREA_PT * safeAspect);
  let physH = physW / safeAspect;

  const maxW = pagePt.width * (safeAspect >= 2.1 ? 1 - 2 * MARGIN_X : MAX_JOURNAL_W_FRAC);
  const maxH = pagePt.height * MAX_JOURNAL_H_FRAC;
  const scale = Math.min(1, maxW / physW, maxH / physH);
  physW *= scale;
  physH *= scale;

  return {
    width: physW / pagePt.width,
    height: physH / pagePt.height,
  };
}

function getEffectiveAspectForPacking(photo: PhotoAsset, orientation: Orientation): {
  aspectRatio: number;
  rotation: RotationDeg;
} {
  const isHorizontal = photo.aspectRatio > 1.05;
  if (orientation === 'portrait' && isHorizontal && photo.aspectRatio < 2.2) {
    // Rotate normal horizontal shots 90deg in portrait so they pack tightly like 16:9 strips.
    return { aspectRatio: 1 / photo.aspectRatio, rotation: 90 };
  }
  return { aspectRatio: photo.aspectRatio, rotation: 0 };
}

function packPhotosIntoRegion(
  photos: PhotoAsset[],
  region: { startX: number; startY: number; maxX: number; maxY: number },
  orientation: Orientation,
  startZIndex: number,
): { placed: FreeformItem[]; remaining: PhotoAsset[] } {
  const placed: FreeformItem[] = [];
  const remaining: PhotoAsset[] = [];

  let cursorX = region.startX;
  let cursorY = region.startY;
  let shelfHeight = 0;
  let nextZ = startZIndex;
  let overflowed = false;

  for (const photo of photos) {
    if (overflowed) {
      remaining.push(photo);
      continue;
    }

    const { aspectRatio, rotation } = getEffectiveAspectForPacking(photo, orientation);
    const { width, height } = computePlainItemSize(aspectRatio, orientation);

    if (cursorX > region.startX && cursorX + width > region.maxX + 1e-6) {
      cursorY += shelfHeight + GAP_Y;
      cursorX = region.startX;
      shelfHeight = 0;
    }

    if (cursorY + height > region.maxY + 1e-6) {
      overflowed = true;
      remaining.push(photo);
      continue;
    }

    placed.push({
      id: createId('item'),
      photoId: photo.id,
      x: cursorX,
      y: cursorY,
      width,
      height,
      rotation,
      fitMode: 'contain',
      zIndex: nextZ,
    });

    cursorX += width + GAP_X;
    shelfHeight = Math.max(shelfHeight, height);
    nextZ += 1;
  }

  return { placed, remaining };
}

function packPhotosOntoPlainPages(
  targetPlainPages: PlainPage[],
  photos: PhotoAsset[],
  orientation: Orientation,
): { createdPages: PlainPage[]; placedTargets: SelectionTarget[] } {
  const placedTargets: SelectionTarget[] = [];
  const createdPages: PlainPage[] = [];

  const getActivePage = (): PlainPage => {
    const existing = targetPlainPages.at(-1);
    if (existing) {
      return existing;
    }
    const created = createEmptyPlainPage();
    targetPlainPages.push(created);
    createdPages.push(created);
    return created;
  };

  let activePage = getActivePage();
  let cursorX = MARGIN_X;
  let cursorY =
    activePage.items.length > 0
      ? Math.max(...activePage.items.map((item) => item.y + item.height)) + GAP_Y
      : MARGIN_Y;
  let shelfHeight = 0;
  let nextZIndex =
    activePage.items.length > 0
      ? Math.max(...activePage.items.map((item) => item.zIndex)) + 1
      : 1;

  for (const photo of photos) {
    const { width, height } = computePlainItemSize(photo.aspectRatio, orientation);

    if (cursorX > MARGIN_X && cursorX + width > 1 - MARGIN_X + 1e-6) {
      cursorY += shelfHeight + GAP_Y;
      cursorX = MARGIN_X;
      shelfHeight = 0;
    }

    if (cursorY + height > 1 - MARGIN_Y + 1e-6 && activePage.items.length > 0) {
      activePage = createEmptyPlainPage();
      targetPlainPages.push(activePage);
      createdPages.push(activePage);
      cursorX = MARGIN_X;
      cursorY = MARGIN_Y;
      shelfHeight = 0;
      nextZIndex = 1;
    }

    const item: FreeformItem = {
      id: createId('item'),
      photoId: photo.id,
      x: cursorX,
      y: cursorY,
      width,
      height,
      rotation: 0,
      fitMode: 'contain',
      zIndex: nextZIndex,
    };

    activePage.items.push(item);
    placedTargets.push({ kind: 'plain-item', pageId: activePage.id, itemId: item.id });

    cursorX += width + GAP_X;
    shelfHeight = Math.max(shelfHeight, height);
    nextZIndex += 1;
  }

  return { createdPages, placedTargets };
}

export function importPhotosIntoMonthlyProject(
  pages: MonthlyPage[],
  incomingPhotos: PhotoAsset[],
  orientation: Orientation,
  options?: { keepRatioPagesSeparate?: boolean },
): { pages: MonthlyPage[]; placedTargets: SelectionTarget[] } {
  const working = pages.map(cloneMonthlyPage);
  const placedTargets: SelectionTarget[] = [];

  if (incomingPhotos.length === 0) {
    return { pages: working, placedTargets };
  }

  // Chronological sort groups photos by date from start to end of the month.
  const ordered = sortPhotosChronologically(incomingPhotos);
  const keepSeparate = Boolean(options?.keepRatioPagesSeparate);

  // Group into homogeneous ratio families (keeping 9:16 untouched as primary).
  const byTemplate = new Map<GridTemplateKind, PhotoAsset[]>([
    ['9:16', []],
    ['3:4', []],
    ['1:1', []],
  ]);
  const plainPhotos: PhotoAsset[] = [];

  for (const photo of ordered) {
    const template = getGridTemplateForAspect(photo.aspectClass);
    if (template) {
      byTemplate.get(template)!.push(photo);
    } else {
      plainPhotos.push(photo);
    }
  }

  const fillTemplate = (template: GridTemplateKind, bucket: PhotoAsset[]) => {
    if (bucket.length === 0) return;
    let cursor = 0;

    // 1. Fill empty slots on existing pages matching this template.
    for (const page of working) {
      if (page.kind !== 'grid') continue;
      const pageTemplate: GridTemplateKind = page.aspectTemplate ?? '9:16';
      if (pageTemplate !== template) continue;

      for (let slotIndex = 0; slotIndex < page.slots.length; slotIndex += 1) {
        if (cursor >= bucket.length) break;
        if (page.slots[slotIndex] !== null) continue;
        const photo = bucket[cursor]!;
        page.slots[slotIndex] = {
          photoId: photo.id,
          rotation: getAutoRotationForGrid(photo.aspectClass, orientation),
          fitMode: template === '9:16' ? 'cover' : 'contain',
        };
        placedTargets.push({ kind: 'grid-slot', pageId: page.id, slotIndex });
        cursor += 1;
      }
      if (cursor >= bucket.length) break;
    }

    // 2. Create new homogeneous pages for any overflow before trailing plain pages.
    if (cursor < bucket.length) {
      const newGridPages: GridPage[] = [];
      while (cursor < bucket.length) {
        const page = createEmptyGridPage(orientation, undefined, template);
        for (let slotIndex = 0; slotIndex < page.slots.length && cursor < bucket.length; slotIndex += 1) {
          const photo = bucket[cursor]!;
          page.slots[slotIndex] = {
            photoId: photo.id,
            rotation: getAutoRotationForGrid(photo.aspectClass, orientation),
            fitMode: template === '9:16' ? 'cover' : 'contain',
          };
          placedTargets.push({ kind: 'grid-slot', pageId: page.id, slotIndex });
          cursor += 1;
        }
        newGridPages.push(page);
      }

      let lastGridIndex = -1;
      for (let i = 0; i < working.length; i += 1) {
        if (working[i]?.kind === 'grid') {
          lastGridIndex = i;
        }
      }
      working.splice(lastGridIndex + 1, 0, ...newGridPages);
    }
  };

  // Fill 9:16 first (primary format)
  fillTemplate('9:16', byTemplate.get('9:16')!);

  // Gather secondary ratios for either homogeneous pages or leftover-space packing.
  const secondaryBuckets: Array<{ template: GridTemplateKind; photos: PhotoAsset[] }> = [
    { template: '3:4', photos: byTemplate.get('3:4')! },
    { template: '1:1', photos: byTemplate.get('1:1')! },
  ];

  // Fill full homogeneous pages for secondary ratios first.
  const leftoverSecondary: PhotoAsset[] = [];
  for (const { template, photos } of secondaryBuckets) {
    if (photos.length === 0) continue;
    const { capacity } = getGridDimensions(orientation, template);
    if (keepSeparate) {
      fillTemplate(template, photos);
    } else {
      const fullCount = Math.floor(photos.length / capacity) * capacity;
      if (fullCount > 0) {
        fillTemplate(template, photos.slice(0, fullCount));
      }
      leftoverSecondary.push(...photos.slice(fullCount));
    }
  }

  let unplacedMixed = sortPhotosChronologically([...leftoverSecondary, ...plainPhotos]);

  // Default behavior: auto-pack remaining photos into unused full rows on any partially filled GridPage.
  if (!keepSeparate && unplacedMixed.length > 0) {
    for (const page of working) {
      if (page.kind !== 'grid' || unplacedMixed.length === 0) continue;
      let lastFilledSlot = -1;
      for (let i = 0; i < page.slots.length; i += 1) {
        if (page.slots[i] !== null) lastFilledSlot = i;
      }
      if (lastFilledSlot === -1) continue;

      const usedRows = Math.floor(lastFilledSlot / page.cols) + 1;
      if (usedRows >= page.rows) continue;

      const existingExtras = page.extraItems ?? [];
      const startY = usedRows / page.rows + GAP_Y;
      const startZ =
        existingExtras.length > 0
          ? Math.max(...existingExtras.map((it) => it.zIndex)) + 1
          : 1;
      const extraStartY =
        existingExtras.length > 0
          ? Math.max(startY, Math.max(...existingExtras.map((it) => it.y + it.height)) + GAP_Y)
          : startY;

      if (extraStartY >= 1 - MARGIN_Y) continue;

      const { placed, remaining } = packPhotosIntoRegion(
        unplacedMixed,
        {
          startX: MARGIN_X,
          startY: extraStartY,
          maxX: 1 - MARGIN_X,
          maxY: 1 - MARGIN_Y,
        },
        orientation,
        startZ,
      );

      if (placed.length > 0) {
        page.extraItems = [...existingExtras, ...placed];
        for (const item of placed) {
          placedTargets.push({ kind: 'plain-item', pageId: page.id, itemId: item.id });
        }
        unplacedMixed = remaining;
      }
    }
  }

  // Place any remaining photos onto trailing PlainPage(s) at journal print size.
  if (unplacedMixed.length > 0) {
    const tail = working.at(-1);
    const tailList: PlainPage[] = tail?.kind === 'plain' ? [tail] : [];
    const { createdPages, placedTargets: plainTargets } = packPhotosOntoPlainPages(
      tailList,
      unplacedMixed,
      orientation,
    );
    working.push(...createdPages);
    placedTargets.push(...plainTargets);
  }

  // Drop an untouched empty default page when the imported batch creates other ratio pages.
  if (working.length > 1) {
    const filtered = working.filter((p) => {
      if (p.kind !== 'grid') return true;
      const isEmpty =
        p.slots.every((s) => s === null) &&
        (!p.extraItems || p.extraItems.length === 0) &&
        p.strokes.length === 0 &&
        p.labels.length === 0;
      return !isEmpty;
    });
    if (filtered.length > 0) {
      return { pages: filtered, placedTargets };
    }
  }

  return { pages: working, placedTargets };
}

export function placePhotoInGridSlot(
  pages: MonthlyPage[],
  pageId: string,
  slotIndex: number,
  photo: PhotoAsset,
  orientation: Orientation,
): MonthlyPage[] {
  if (!Number.isInteger(slotIndex) || slotIndex < 0) {
    return pages;
  }
  const targetIndex = pages.findIndex((p) => p.id === pageId && p.kind === 'grid');
  if (targetIndex === -1) {
    return pages;
  }
  const targetPage = pages[targetIndex] as GridPage;
  if (slotIndex >= targetPage.slots.length) {
    return pages;
  }

  return pages.map((page, idx) => {
    if (idx !== targetIndex || page.kind !== 'grid') return page;
    const nextSlots = [...page.slots];
    const pageTemplate = page.aspectTemplate ?? '9:16';
    const matchesTemplate =
      pageTemplate === '9:16'
        ? photo.aspectClass === '9:16' || photo.aspectClass === '16:9'
        : false;
    nextSlots[slotIndex] = {
      photoId: photo.id,
      rotation: getAutoRotationForGrid(photo.aspectClass, orientation),
      fitMode: matchesTemplate ? 'cover' : 'contain',
    };
    return {
      ...page,
      slots: nextSlots,
    };
  });
}

export function addPhotosToPlainPage(
  pages: MonthlyPage[],
  pageId: string,
  photos: PhotoAsset[],
  orientation: Orientation,
  dropPoint?: { x: number; y: number },
): { pages: MonthlyPage[]; placedTargets: SelectionTarget[] } {
  const working = pages.map(cloneMonthlyPage);
  const targetIdx = working.findIndex((p) => p.id === pageId && p.kind === 'plain');
  if (targetIdx === -1 || photos.length === 0) {
    return { pages: working, placedTargets: [] };
  }

  const targetPage = working[targetIdx] as PlainPage;

  if (photos.length === 1 && dropPoint) {
    const photo = photos[0]!;
    const { width, height } = computePlainItemSize(photo.aspectRatio, orientation);
    const x = Math.max(MARGIN_X, Math.min(1 - MARGIN_X - width, dropPoint.x - width / 2));
    const y = Math.max(MARGIN_Y, Math.min(1 - MARGIN_Y - height, dropPoint.y - height / 2));
    const nextZ =
      targetPage.items.length > 0
        ? Math.max(...targetPage.items.map((item) => item.zIndex)) + 1
        : 1;
    const item: FreeformItem = {
      id: createId('item'),
      photoId: photo.id,
      x,
      y,
      width,
      height,
      rotation: 0,
      fitMode: 'contain',
      zIndex: nextZ,
    };
    targetPage.items.push(item);
    return {
      pages: working,
      placedTargets: [{ kind: 'plain-item', pageId: targetPage.id, itemId: item.id }],
    };
  }

  const { createdPages, placedTargets } = packPhotosOntoPlainPages(
    [targetPage],
    photos,
    orientation,
  );
  if (createdPages.length > 0) {
    working.splice(targetIdx + 1, 0, ...createdPages);
  }
  return { pages: working, placedTargets };
}

export function rotateFreeformItem(
  item: FreeformItem,
  deltaDeg: 90 | -90 | 180,
  orientation: Orientation,
): FreeformItem {
  const nextRotation = ((((item.rotation + deltaDeg) % 360) + 360) % 360) as RotationDeg;
  if (deltaDeg === 180) {
    return { ...item, rotation: nextRotation };
  }

  const pagePt = getPagePt(orientation);
  let newW = (item.height * pagePt.height) / pagePt.width;
  let newH = (item.width * pagePt.width) / pagePt.height;

  // Keep rotated item within normalized sheet bounds while preserving its aspect ratio.
  if (newW > 1 || newH > 1) {
    const clampScale = Math.min(1 / newW, 1 / newH);
    newW *= clampScale;
    newH *= clampScale;
  }

  const cx = item.x + item.width / 2;
  const cy = item.y + item.height / 2;
  const x = Math.max(0, Math.min(1 - newW, cx - newW / 2));
  const y = Math.max(0, Math.min(1 - newH, cy - newH / 2));

  return {
    ...item,
    x,
    y,
    width: newW,
    height: newH,
    rotation: nextRotation,
  };
}

export function createFrameItem(
  aspectClass: AspectClass,
  orientation: Orientation,
  existingItems: FreeformItem[],
): FreeformItem {
  const ratio = getAspectNumericRatio(aspectClass);
  const { width, height } = computePlainItemSize(ratio, orientation);
  const nextZ =
    existingItems.length > 0 ? Math.max(...existingItems.map((it) => it.zIndex)) + 1 : 1;
  const offset = (existingItems.length % 6) * 0.025;
  const x = Math.max(MARGIN_X, Math.min(1 - MARGIN_X - width, MARGIN_X + offset));
  const y = Math.max(MARGIN_Y, Math.min(1 - MARGIN_Y - height, MARGIN_Y + offset));
  return {
    id: createId('frame'),
    photoId: '',
    x,
    y,
    width,
    height,
    rotation: 0,
    fitMode: aspectClass === '9:16' || aspectClass === '16:9' ? 'cover' : 'contain',
    zIndex: nextZ,
    isFrame: true,
    frameRatio: aspectClass,
  };
}

export function duplicateFrameCopies(
  source: FreeformItem,
  colsDelta: number,
  rowsDelta: number,
  startZIndex: number,
): FreeformItem[] {
  const copies: FreeformItem[] = [];
  const stepX = source.width + FRAME_GAP_X;
  const stepY = source.height + FRAME_GAP_Y;
  const cMin = Math.min(0, colsDelta);
  const cMax = Math.max(0, colsDelta);
  const rMin = Math.min(0, rowsDelta);
  const rMax = Math.max(0, rowsDelta);
  let nextZ = startZIndex;

  for (let r = rMin; r <= rMax; r += 1) {
    for (let c = cMin; c <= cMax; c += 1) {
      if (r === 0 && c === 0) continue;
      const x = source.x + c * stepX;
      const y = source.y + r * stepY;
      if (x < -1e-4 || y < -1e-4 || x + source.width > 1 + 1e-4 || y + source.height > 1 + 1e-4) {
        continue;
      }
      copies.push({
        id: createId(source.isFrame ? 'frame' : 'item'),
        photoId: '',
        x: Math.max(0, Math.min(1 - source.width, x)),
        y: Math.max(0, Math.min(1 - source.height, y)),
        width: source.width,
        height: source.height,
        rotation: source.rotation,
        fitMode: source.fitMode,
        zIndex: nextZ,
        isFrame: true,
        frameRatio: source.frameRatio,
      });
      nextZ += 1;
    }
  }

  return copies;
}

export function addMonthlyPage(
  pages: MonthlyPage[],
  kind: 'grid' | 'plain',
  orientation: Orientation,
  afterPageId?: string,
  template: GridTemplateKind = '9:16',
): { pages: MonthlyPage[]; newPage: MonthlyPage } {
  const newPage =
    kind === 'grid'
      ? createEmptyGridPage(orientation, undefined, template)
      : createEmptyPlainPage();
  const nextPages = [...pages];

  if (afterPageId) {
    const idx = nextPages.findIndex((p) => p.id === afterPageId);
    if (idx !== -1) {
      nextPages.splice(idx + 1, 0, newPage);
      return { pages: nextPages, newPage };
    }
  }

  nextPages.push(newPage);
  return { pages: nextPages, newPage };
}

/**
 * Compute exact edge-to-edge frame dimensions for a photo on an A4 sheet.
 * Every ratio family uses clean fractions of A4 so rows/columns share straight + cuts.
 */
function computeFrameSizeForPhoto(
  photo: PhotoAsset,
  orientation: Orientation,
): { width: number; height: number; rotation: RotationDeg; fitMode: 'cover' | 'contain' } {
  const template = getGridTemplateForAspect(photo.aspectClass);
  if (template) {
    const { cols, rows } = getGridDimensions(orientation, template);
    return {
      width: 1 / cols,
      height: 1 / rows,
      rotation: getAutoRotationForGrid(photo.aspectClass, orientation),
      fitMode: template === '9:16' ? 'cover' : 'contain',
    };
  }
  const { aspectRatio, rotation } = getEffectiveAspectForPacking(photo, orientation);
  const { width, height } = computePlainItemSize(aspectRatio, orientation);
  return { width, height, rotation, fitMode: 'contain' };
}

/**
 * Create a PlainPage pre-filled with real, editable, movable, deletable frames
 * (no immutable CSS grid slots).
 */
export function createFramedGridPlainPage(
  orientation: Orientation,
  template: GridTemplateKind = '9:16',
  id?: string,
): PlainPage {
  const { cols, rows } = getGridDimensions(orientation, template);
  const w = 1 / cols;
  const h = 1 / rows;
  const items: FreeformItem[] = [];
  let z = 1;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      items.push({
        id: createId('frame'),
        photoId: '',
        x: c * w,
        y: r * h,
        width: w,
        height: h,
        rotation: 0,
        fitMode: template === '9:16' ? 'cover' : 'contain',
        zIndex: z,
        isFrame: true,
        frameRatio: template,
      });
      z += 1;
    }
  }
  return {
    id: id ?? createId('plain'),
    kind: 'plain',
    items,
    strokes: [],
    labels: [],
  };
}

/**
 * Pack photos into PlainPages using ONLY the exact number of frames needed (zero phantom empty slots).
 * Uses 0mm gaps so adjacent frames share clean straight edges for easy + cuts.
 */
export function packPhotosIntoFramePages(
  existingPages: MonthlyPage[],
  incomingPhotos: PhotoAsset[],
  orientation: Orientation,
  options?: { keepRatioPagesSeparate?: boolean },
): { pages: PlainPage[]; placedTargets: SelectionTarget[] } {
  const working: PlainPage[] = existingPages
    .filter((p): p is PlainPage => p.kind === 'plain')
    .map((p) => cloneMonthlyPage(p) as PlainPage);
  const placedTargets: SelectionTarget[] = [];

  if (incomingPhotos.length === 0) {
    return {
      pages: working.length > 0 ? working : [createEmptyPlainPage()],
      placedTargets,
    };
  }

  const ordered = sortPhotosChronologically(incomingPhotos);
  const keepSeparate = Boolean(options?.keepRatioPagesSeparate);

  const buckets: Array<{ key: string; photos: PhotoAsset[] }> = [
    {
      key: '9:16',
      photos: ordered.filter((p) => p.aspectClass === '9:16' || p.aspectClass === '16:9'),
    },
    {
      key: '3:4',
      photos: ordered.filter((p) => getGridTemplateForAspect(p.aspectClass) === '3:4'),
    },
    {
      key: '1:1',
      photos: ordered.filter((p) => p.aspectClass === '1:1'),
    },
    {
      key: 'other',
      photos: ordered.filter((p) => p.aspectClass === 'other'),
    },
  ];

  // Fill any existing empty manual frames first if the user dropped onto a framed page.
  const queue: PhotoAsset[] = [];
  for (const bucket of buckets) {
    for (const photo of bucket.photos) {
      queue.push(photo);
    }
  }

  let activePage: PlainPage;
  const lastExisting = working.at(-1);
  if (lastExisting) {
    activePage = lastExisting;
  } else {
    activePage = createEmptyPlainPage();
    working.push(activePage);
  }

  let cursorX = 0;
  let cursorY =
    activePage.items.length > 0
      ? Math.max(...activePage.items.map((it) => it.y + it.height))
      : 0;
  let shelfHeight = 0;
  let nextZ =
    activePage.items.length > 0
      ? Math.max(...activePage.items.map((it) => it.zIndex)) + 1
      : 1;

  const stretchFullPageToBottom = (page: PlainPage) => {
    if (page.items.length === 0) return;
    const maxBottom = Math.max(...page.items.map((it) => it.y + it.height));
    // Only stretch full mixed-height pages that fell slightly short of the bottom edge.
    if (maxBottom < 0.7 || maxBottom >= 1 - 1e-4) return;
    const scaleY = 1 / maxBottom;
    page.items = page.items.map((it) => ({
      ...it,
      y: it.y * scaleY,
      height: it.height * scaleY,
    }));
  };

  for (let bIdx = 0; bIdx < buckets.length; bIdx += 1) {
    const bucket = buckets[bIdx]!;
    if (bucket.photos.length === 0) continue;

    // When starting a new ratio bucket on the same page, begin on a fresh horizontal row
    // so horizontal cut lines stay straight across the sheet.
    if (cursorX > 1e-5) {
      cursorY += shelfHeight;
      cursorX = 0;
      shelfHeight = 0;
    }

    if (keepSeparate && activePage.items.length > 0) {
      activePage = createEmptyPlainPage();
      working.push(activePage);
      cursorX = 0;
      cursorY = 0;
      shelfHeight = 0;
      nextZ = 1;
    }

    for (const photo of bucket.photos) {
      const { width, height, rotation, fitMode } = computeFrameSizeForPhoto(photo, orientation);

      if (cursorX > 1e-5 && cursorX + width > 1 + 1e-5) {
        cursorY += shelfHeight;
        cursorX = 0;
        shelfHeight = 0;
      }

      if (cursorY + height > 1 + 1e-5 && activePage.items.length > 0) {
        stretchFullPageToBottom(activePage);
        activePage = createEmptyPlainPage();
        working.push(activePage);
        cursorX = 0;
        cursorY = 0;
        shelfHeight = 0;
        nextZ = 1;
      }

      const item: FreeformItem = {
        id: createId('frame'),
        photoId: photo.id,
        x: cursorX,
        y: cursorY,
        width,
        height,
        rotation,
        fitMode,
        zIndex: nextZ,
        isFrame: true,
        frameRatio: photo.aspectClass,
      };
      activePage.items.push(item);
      placedTargets.push({ kind: 'plain-item', pageId: activePage.id, itemId: item.id });

      cursorX += width;
      shelfHeight = Math.max(shelfHeight, height);
      nextZ += 1;
    }
  }

  return { pages: working, placedTargets };
}

export function duplicateFreeformItems(
  items: FreeformItem[],
  selectedIds: Set<string>,
  offset: { dx: number; dy: number } = { dx: 0.025, dy: 0.025 },
): { items: FreeformItem[]; createdIds: string[] } {
  const selected = items
    .filter((item) => selectedIds.has(item.id))
    .sort((a, b) => a.zIndex - b.zIndex);
  if (selected.length === 0) {
    return { items, createdIds: [] };
  }

  let nextZ = items.length > 0 ? Math.max(...items.map((it) => it.zIndex)) + 1 : 1;
  const createdIds: string[] = [];
  const clones: FreeformItem[] = [];

  for (const source of selected) {
    const id = createId(source.isFrame ? 'frame' : 'item');
    createdIds.push(id);
    clones.push({
      ...source,
      id,
      x: Math.max(0, Math.min(1 - source.width, source.x + offset.dx)),
      y: Math.max(0, Math.min(1 - source.height, source.y + offset.dy)),
      zIndex: nextZ,
      crop: source.crop ? { ...source.crop } : undefined,
      // Always unlock duplicates so the user can reposition them immediately.
      locked: false,
    });
    nextZ += 1;
  }

  return {
    items: [...items, ...clones],
    createdIds,
  };
}

export function duplicateMonthlyPage(
  pages: MonthlyPage[],
  pageId: string,
): { pages: MonthlyPage[]; duplicatedPage: MonthlyPage | null } {
  const idx = pages.findIndex((p) => p.id === pageId);
  if (idx === -1) {
    return { pages, duplicatedPage: null };
  }

  const cloned = cloneMonthlyPage(pages[idx]!);
  const strokes = cloned.strokes.map((s) => ({ ...s, id: createId('stroke') }));
  const labels = cloned.labels.map((l) => ({ ...l, id: createId('label') }));

  const duplicatedPage: MonthlyPage =
    cloned.kind === 'grid'
      ? {
          ...cloned,
          id: createId('grid'),
          extraItems: cloned.extraItems?.map((item) => ({
            ...item,
            id: createId(item.isFrame ? 'frame' : 'item'),
          })),
          strokes,
          labels,
        }
      : {
          ...cloned,
          id: createId('plain'),
          items: cloned.items.map((item) => ({
            ...item,
            id: createId(item.isFrame ? 'frame' : 'item'),
          })),
          strokes,
          labels,
        };

  const nextPages = [...pages];
  nextPages.splice(idx + 1, 0, duplicatedPage);
  return { pages: nextPages, duplicatedPage };
}

export function reorderMonthlyPage(
  pages: MonthlyPage[],
  fromIndex: number,
  toIndex: number,
): MonthlyPage[] {
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= pages.length ||
    toIndex >= pages.length ||
    fromIndex === toIndex
  ) {
    return pages;
  }

  const next = [...pages];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return pages;
  next.splice(toIndex, 0, moved);
  return next;
}

export function deleteMonthlyPage(pages: MonthlyPage[], pageId: string): MonthlyPage[] {
  if (pages.length <= 1) {
    return pages;
  }
  return pages.filter((p) => p.id !== pageId);
}

export interface MoveMonthlyItemResult {
  pages: MonthlyPage[];
  movedTarget: SelectionTarget;
  error: string | null;
}

/**
 * Move a monthly photo (grid slot or plain-page item) or text label to another page.
 * Returns the original pages reference if the move is invalid or the target grid page is full.
 */
export function moveMonthlyItemToPage(
  pages: MonthlyPage[],
  source: Exclude<SelectionTarget, null | { kind: 'zine-page' }>,
  targetPageId: string,
  photos: Record<string, PhotoAsset>,
  orientation: Orientation,
  options?: { preferFreeformOnGrid?: boolean },
): MoveMonthlyItemResult {
  if (source.pageId === targetPageId) {
    return { pages, movedTarget: source, error: null };
  }

  const sourceIdx = pages.findIndex((p) => p.id === source.pageId);
  const targetIdx = pages.findIndex((p) => p.id === targetPageId);
  if (sourceIdx === -1 || targetIdx === -1) {
    return { pages, movedTarget: null, error: 'Target page not found.' };
  }

  const working = pages.map(cloneMonthlyPage);
  const sourcePage = working[sourceIdx]!;
  const targetPage = working[targetIdx]!;

  if (source.kind === 'label') {
    const labelIdx = sourcePage.labels.findIndex((l) => l.id === source.labelId);
    if (labelIdx === -1) {
      return { pages, movedTarget: null, error: 'Label not found.' };
    }
    const [label] = sourcePage.labels.splice(labelIdx, 1);
    targetPage.labels.push(label!);
    return {
      pages: working,
      movedTarget: { kind: 'label', pageId: targetPage.id, labelId: label!.id },
      error: null,
    };
  }

  if (source.kind === 'grid-slot') {
    if (sourcePage.kind !== 'grid') {
      return { pages, movedTarget: null, error: 'Source page is not a grid page.' };
    }
    const slotItem = sourcePage.slots[source.slotIndex];
    if (!slotItem) {
      return { pages, movedTarget: null, error: 'Selected slot is empty.' };
    }

    if (targetPage.kind === 'grid') {
      const emptyIdx = targetPage.slots.findIndex((s) => s === null);
      if (emptyIdx === -1) {
        return { pages, movedTarget: null, error: 'Target grid page is full.' };
      }
      sourcePage.slots[source.slotIndex] = null;
      targetPage.slots[emptyIdx] = { ...slotItem };
      return {
        pages: working,
        movedTarget: { kind: 'grid-slot', pageId: targetPage.id, slotIndex: emptyIdx },
        error: null,
      };
    }

    // Grid -> Plain: convert slot photo to freeform item keeping its original aspect ratio.
    const asset = photos[slotItem.photoId];
    const baseAspect = asset?.aspectRatio ?? 9 / 16;
    const isQuarter = slotItem.rotation === 90 || slotItem.rotation === 270;
    const effectiveAspect = isQuarter ? 1 / baseAspect : baseAspect;
    const { width, height } = computePlainItemSize(effectiveAspect, orientation);
    const nextZ =
      targetPage.items.length > 0
        ? Math.max(...targetPage.items.map((item) => item.zIndex)) + 1
        : 1;
    const offset = (targetPage.items.length % 5) * 0.03;
    const x = Math.max(MARGIN_X, Math.min(1 - MARGIN_X - width, MARGIN_X + offset));
    const y = Math.max(MARGIN_Y, Math.min(1 - MARGIN_Y - height, MARGIN_Y + offset));
    const newItem: FreeformItem = {
      id: createId('item'),
      photoId: slotItem.photoId,
      x,
      y,
      width,
      height,
      rotation: slotItem.rotation,
      fitMode: slotItem.fitMode,
      zIndex: nextZ,
      crop: slotItem.crop ? { ...slotItem.crop } : undefined,
      flipX: slotItem.flipX,
      flipY: slotItem.flipY,
      clipShape: slotItem.clipShape,
      cornerRadiusPt: slotItem.cornerRadiusPt,
      borderWidthPt: slotItem.borderWidthPt,
      borderColor: slotItem.borderColor,
      opacity: slotItem.opacity,
    };
    sourcePage.slots[source.slotIndex] = null;
    targetPage.items.push(newItem);
    return {
      pages: working,
      movedTarget: { kind: 'plain-item', pageId: targetPage.id, itemId: newItem.id },
      error: null,
    };
  }

  // source.kind === 'plain-item' (supports both PlainPage.items and GridPage.extraItems)
  const sourceList =
    sourcePage.kind === 'plain' ? sourcePage.items : (sourcePage.extraItems ?? []);
  const itemIdx = sourceList.findIndex((i) => i.id === source.itemId);
  if (itemIdx === -1) {
    return { pages, movedTarget: null, error: 'Photo not found on source page.' };
  }
  const targetItem = sourceList[itemIdx]!;
  if (targetItem.locked) {
    return { pages, movedTarget: source, error: 'Unlock item before moving it.' };
  }
  const [item] = sourceList.splice(itemIdx, 1);
  if (sourcePage.kind === 'grid') {
    sourcePage.extraItems = sourceList;
  }

  if (targetPage.kind === 'plain') {
    const nextZ =
      targetPage.items.length > 0
        ? Math.max(...targetPage.items.map((it) => it.zIndex)) + 1
        : 1;
    const movedItem: FreeformItem = {
      ...item!,
      x: Math.max(0, Math.min(1 - item!.width, item!.x)),
      y: Math.max(0, Math.min(1 - item!.height, item!.y)),
      zIndex: nextZ,
    };
    targetPage.items.push(movedItem);
    return {
      pages: working,
      movedTarget: { kind: 'plain-item', pageId: targetPage.id, itemId: movedItem.id },
      error: null,
    };
  }

  // When Grid toggle is off, keep moved non-grid photos as freeform extraItems so users can place & snap them manually.
  if (options?.preferFreeformOnGrid) {
    const existing = targetPage.extraItems ?? [];
    const nextZ = existing.length > 0 ? Math.max(...existing.map((it) => it.zIndex)) + 1 : 1;
    const movedItem: FreeformItem = {
      ...item!,
      x: Math.max(0, Math.min(1 - item!.width, item!.x)),
      y: Math.max(0, Math.min(1 - item!.height, item!.y)),
      zIndex: nextZ,
    };
    targetPage.extraItems = [...existing, movedItem];
    return {
      pages: working,
      movedTarget: { kind: 'plain-item', pageId: targetPage.id, itemId: movedItem.id },
      error: null,
    };
  }

  // Plain -> Grid: place into first empty slot on the target grid page.
  const emptyIdx = targetPage.slots.findIndex((s) => s === null);
  if (emptyIdx === -1) {
    return { pages, movedTarget: null, error: 'Target grid page is full.' };
  }
  targetPage.slots[emptyIdx] = {
    photoId: item!.photoId,
    rotation: item!.rotation,
    fitMode: item!.fitMode,
    crop: item!.crop ? { ...item!.crop } : undefined,
    flipX: item!.flipX,
    flipY: item!.flipY,
    clipShape: item!.clipShape,
    cornerRadiusPt: item!.cornerRadiusPt,
    borderWidthPt: item!.borderWidthPt,
    borderColor: item!.borderColor,
    opacity: item!.opacity,
  };
  return {
    pages: working,
    movedTarget: { kind: 'grid-slot', pageId: targetPage.id, slotIndex: emptyIdx },
    error: null,
  };
}

function inferGridOrientation(pages: MonthlyPage[]): Orientation | null {
  const firstGrid = pages.find((page): page is GridPage => page.kind === 'grid');
  if (!firstGrid) return null;
  return firstGrid.cols === 4 ? 'landscape' : 'portrait';
}

export function setProjectOrientation(
  pages: MonthlyPage[],
  photos: Record<string, PhotoAsset>,
  newOrientation: Orientation,
  prevOrientation?: Orientation,
): MonthlyPage[] {
  const oldOrientation =
    prevOrientation ??
    inferGridOrientation(pages) ??
    (newOrientation === 'portrait' ? 'landscape' : 'portrait');
  const oldPt = getPagePt(oldOrientation);
  const newPt = getPagePt(newOrientation);
  const shouldRescalePlain = oldOrientation !== newOrientation;

  return pages.map((page) => {
    if (page.kind !== 'grid') {
      if (!shouldRescalePlain || page.items.length === 0) return page;
      return {
        ...page,
        items: page.items.map((item) => {
          // Convert normalized dimensions through physical points so portrait <-> landscape preserves aspect ratio.
          const physW = item.width * oldPt.width;
          const physH = item.height * oldPt.height;
          let width = physW / newPt.width;
          let height = physH / newPt.height;
          const fitScale = Math.min(1, 1 / width, 1 / height);
          if (fitScale < 1) {
            width *= fitScale;
            height *= fitScale;
          }
          const x = Math.max(0, Math.min(1 - width, item.x));
          const y = Math.max(0, Math.min(1 - height, item.y));
          return { ...item, x, y, width, height };
        }),
      };
    }
    const template: GridTemplateKind = page.aspectTemplate ?? '9:16';
    const { cols, rows } = getGridDimensions(newOrientation, template);
    return {
      ...page,
      cols,
      rows,
      slots: page.slots.map((slot) => {
        if (!slot) return null;
        const asset = photos[slot.photoId];
        if (!asset) return { ...slot };
        return {
          ...slot,
          rotation: getAutoRotationForGrid(asset.aspectClass, newOrientation),
        };
      }),
    };
  });
}
