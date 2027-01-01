import type { FreeformItem, GridSlotItem, MonthlyPage, ZinePage, ZinePhotosPerPage } from '../types/project';

export interface GridSlotAddress {
  pageId: string;
  slotIndex: number;
}

export type MonthlySwapEndpoint =
  | { kind: 'grid-slot'; pageId: string; slotIndex: number }
  | { kind: 'plain-item'; pageId: string; itemId: string };

function getFreeformItem(
  pages: MonthlyPage[],
  pageId: string,
  itemId: string,
): FreeformItem | undefined {
  const page = pages.find((p) => p.id === pageId);
  if (!page) return undefined;
  return page.kind === 'plain'
    ? page.items.find((i) => i.id === itemId)
    : page.extraItems?.find((i) => i.id === itemId);
}

function replaceFreeformItem(
  page: MonthlyPage,
  itemId: string,
  updater: (item: FreeformItem) => FreeformItem,
): MonthlyPage {
  if (page.kind === 'plain') {
    const idx = page.items.findIndex((i) => i.id === itemId);
    if (idx === -1) return page;
    const nextItems = [...page.items];
    nextItems[idx] = updater(page.items[idx]!);
    return { ...page, items: nextItems };
  }
  const extras = page.extraItems ?? [];
  const idx = extras.findIndex((i) => i.id === itemId);
  if (idx === -1) return page;
  const nextExtras = [...extras];
  nextExtras[idx] = updater(extras[idx]!);
  return { ...page, extraItems: nextExtras };
}

function extractPhotoContent(item: FreeformItem): GridSlotItem | null {
  if (!item.photoId) return null;
  return {
    photoId: item.photoId,
    rotation: item.rotation,
    fitMode: item.fitMode,
    ...(item.crop ? { crop: { ...item.crop } } : {}),
    ...(item.flipX ? { flipX: item.flipX } : {}),
    ...(item.flipY ? { flipY: item.flipY } : {}),
    ...(item.clipShape ? { clipShape: item.clipShape } : {}),
    ...(item.cornerRadiusPt !== undefined ? { cornerRadiusPt: item.cornerRadiusPt } : {}),
    ...(item.borderWidthPt !== undefined ? { borderWidthPt: item.borderWidthPt } : {}),
    ...(item.borderColor ? { borderColor: item.borderColor } : {}),
    ...(item.opacity !== undefined ? { opacity: item.opacity } : {}),
  };
}

function applyPhotoContent(item: FreeformItem, content: GridSlotItem | null): FreeformItem {
  if (!content) {
    return {
      ...item,
      photoId: '',
      rotation: 0,
      fitMode: 'cover',
      crop: undefined,
      flipX: undefined,
      flipY: undefined,
      opacity: undefined,
      isFrame: true,
    };
  }
  return {
    ...item,
    photoId: content.photoId,
    rotation: content.rotation,
    fitMode: content.fitMode,
    crop: content.crop ? { ...content.crop } : undefined,
    flipX: content.flipX,
    flipY: content.flipY,
    opacity: content.opacity,
  };
}

/**
 * Swaps photo contents between any two monthly items (grid slots or freeform/extra items),
 * keeping each item's frame position, size, z-order, shape, and border intact.
 */
export function swapAnyItems(
  pages: MonthlyPage[],
  source: MonthlySwapEndpoint,
  target: MonthlySwapEndpoint,
): MonthlyPage[] {
  if (source.kind === 'grid-slot' && target.kind === 'grid-slot') {
    return swapGridSlots(
      pages,
      { pageId: source.pageId, slotIndex: source.slotIndex },
      { pageId: target.pageId, slotIndex: target.slotIndex },
    );
  }

  if (
    source.kind === 'plain-item' &&
    target.kind === 'plain-item' &&
    source.pageId === target.pageId &&
    source.itemId === target.itemId
  ) {
    return pages;
  }

  if (source.kind === 'plain-item' && target.kind === 'plain-item') {
    const srcItem = getFreeformItem(pages, source.pageId, source.itemId);
    const dstItem = getFreeformItem(pages, target.pageId, target.itemId);
    if (!srcItem || !dstItem || srcItem.locked || dstItem.locked) return pages;

    const srcContent = extractPhotoContent(srcItem);
    const dstContent = extractPhotoContent(dstItem);

    return pages.map((page) => {
      let next = page;
      if (page.id === source.pageId) {
        next = replaceFreeformItem(next, source.itemId, (it) => applyPhotoContent(it, dstContent));
      }
      if (page.id === target.pageId) {
        next = replaceFreeformItem(next, target.itemId, (it) => applyPhotoContent(it, srcContent));
      }
      return next;
    });
  }

  // One grid-slot and one freeform item.
  const slotAddr = source.kind === 'grid-slot' ? source : (target as Extract<MonthlySwapEndpoint, { kind: 'grid-slot' }>);
  const itemAddr = source.kind === 'plain-item' ? source : (target as Extract<MonthlySwapEndpoint, { kind: 'plain-item' }>);

  const slotPage = pages.find((p) => p.id === slotAddr.pageId && p.kind === 'grid');
  const freeItem = getFreeformItem(pages, itemAddr.pageId, itemAddr.itemId);
  if (!slotPage || slotPage.kind !== 'grid' || !freeItem || freeItem.locked) return pages;
  if (slotAddr.slotIndex < 0 || slotAddr.slotIndex >= slotPage.slots.length) return pages;

  const slotContent = slotPage.slots[slotAddr.slotIndex]
    ? { ...slotPage.slots[slotAddr.slotIndex]! }
    : null;
  const freeContent = extractPhotoContent(freeItem);

  return pages.map((page) => {
    let next = page;
    if (next.kind === 'grid' && next.id === slotAddr.pageId) {
      const nextSlots = [...next.slots];
      nextSlots[slotAddr.slotIndex] = freeContent ? { ...freeContent } : null;
      next = { ...next, slots: nextSlots };
    }
    if (next.id === itemAddr.pageId) {
      next = replaceFreeformItem(next, itemAddr.itemId, (it) => applyPhotoContent(it, slotContent));
    }
    return next;
  });
}

export function swapZineSubSlots(
  pages: ZinePage[],
  pageId: string,
  subSlotA: number,
  subSlotB: number,
  photosPerPage: ZinePhotosPerPage,
): ZinePage[] {
  if (subSlotA === subSlotB || photosPerPage <= 1) return pages;
  if (subSlotA < 0 || subSlotB < 0 || subSlotA >= photosPerPage || subSlotB >= photosPerPage) {
    return pages;
  }

  return pages.map((page) => {
    if (page.id !== pageId) return page;
    const base: Array<GridSlotItem | null> = Array.from({ length: photosPerPage }, (_, idx) => {
      const raw = page.items ? page.items[idx] : idx === 0 ? page.item : null;
      return raw ? { ...raw } : null;
    });
    const tmp = base[subSlotA] ?? null;
    base[subSlotA] = base[subSlotB] ?? null;
    base[subSlotB] = tmp;
    return {
      ...page,
      item: base[0] ?? null,
      items: base,
    };
  });
}

export function swapGridSlots(
  pages: MonthlyPage[],
  source: GridSlotAddress,
  target: GridSlotAddress,
): MonthlyPage[] {
  if (source.pageId === target.pageId && source.slotIndex === target.slotIndex) {
    return pages;
  }
  if (
    !Number.isInteger(source.slotIndex) ||
    source.slotIndex < 0 ||
    !Number.isInteger(target.slotIndex) ||
    target.slotIndex < 0
  ) {
    return pages;
  }

  const sourcePage = pages.find((p) => p.id === source.pageId && p.kind === 'grid');
  const targetPage = pages.find((p) => p.id === target.pageId && p.kind === 'grid');
  if (!sourcePage || !targetPage || sourcePage.kind !== 'grid' || targetPage.kind !== 'grid') {
    return pages;
  }
  if (
    source.slotIndex >= sourcePage.slots.length ||
    target.slotIndex >= targetPage.slots.length
  ) {
    return pages;
  }

  const sourceItem = sourcePage.slots[source.slotIndex] ?? null;
  const targetItem = targetPage.slots[target.slotIndex] ?? null;

  return pages.map((page) => {
    if (page.kind !== 'grid') return page;
    if (page.id !== source.pageId && page.id !== target.pageId) return page;

    const nextSlots = [...page.slots];
    if (page.id === source.pageId) {
      nextSlots[source.slotIndex] = targetItem ? { ...targetItem } : null;
    }
    if (page.id === target.pageId) {
      nextSlots[target.slotIndex] = sourceItem ? { ...sourceItem } : null;
    }
    return {
      ...page,
      slots: nextSlots,
    };
  });
}

export function swapZinePages(
  pages: ZinePage[],
  sourcePageId: string,
  targetPageId: string,
): ZinePage[] {
  if (sourcePageId === targetPageId) {
    return pages;
  }

  const sourcePage = pages.find((p) => p.id === sourcePageId);
  const targetPage = pages.find((p) => p.id === targetPageId);
  if (!sourcePage || !targetPage) {
    return pages;
  }

  const sourceItem = sourcePage.item ? { ...sourcePage.item } : null;
  const targetItem = targetPage.item ? { ...targetPage.item } : null;
  const sourceItems = sourcePage.items?.map((s) => (s ? { ...s } : null));
  const targetItems = targetPage.items?.map((s) => (s ? { ...s } : null));

  return pages.map((page) => {
    if (page.id === sourcePageId) {
      return { ...page, item: targetItem, items: targetItems };
    }
    if (page.id === targetPageId) {
      return { ...page, item: sourceItem, items: sourceItems };
    }
    return page;
  });
}
