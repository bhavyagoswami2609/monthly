import type { MonthlyPage, ZinePage } from '../types/project';

export interface GridSlotAddress {
  pageId: string;
  slotIndex: number;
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
