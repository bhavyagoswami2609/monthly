import type {
  AlignKind,
  DistributeKind,
  FitMode,
  FreeformItem,
  MatchSizeKind,
  Orientation,
  PhotoCrop,
  RotationDeg,
  ZOrderAction,
} from '../types/project';

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, value));
}

export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComputeAnchoredCropParams {
  oldBounds: NormalizedRect;
  newBounds: NormalizedRect;
  oldCrop?: PhotoCrop;
  photoAspect: number;
  rotation: RotationDeg;
  fitMode: FitMode;
  pagePt: { width: number; height: number };
}

export function alignPlainItems(
  items: FreeformItem[],
  selectedIds: Set<string>,
  align: AlignKind,
): FreeformItem[] {
  const targets = items.filter((item) => selectedIds.has(item.id) && !item.locked);
  if (targets.length === 0) return items;

  const ref: NormalizedRect =
    targets.length === 1
      ? { x: 0, y: 0, width: 1, height: 1 }
      : (() => {
          const minX = Math.min(...targets.map((t) => t.x));
          const minY = Math.min(...targets.map((t) => t.y));
          const maxX = Math.max(...targets.map((t) => t.x + t.width));
          const maxY = Math.max(...targets.map((t) => t.y + t.height));
          return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
        })();

  let changed = false;
  const next = items.map((item) => {
    if (!selectedIds.has(item.id) || item.locked) return item;

    let x = item.x;
    let y = item.y;
    switch (align) {
      case 'left':
        x = clamp(ref.x, 0, 1 - item.width);
        break;
      case 'center':
        x = clamp(ref.x + (ref.width - item.width) / 2, 0, 1 - item.width);
        break;
      case 'right':
        x = clamp(ref.x + ref.width - item.width, 0, 1 - item.width);
        break;
      case 'top':
        y = clamp(ref.y, 0, 1 - item.height);
        break;
      case 'middle':
        y = clamp(ref.y + (ref.height - item.height) / 2, 0, 1 - item.height);
        break;
      case 'bottom':
        y = clamp(ref.y + ref.height - item.height, 0, 1 - item.height);
        break;
    }

    if (Math.abs(x - item.x) <= 1e-9 && Math.abs(y - item.y) <= 1e-9) {
      return item;
    }
    changed = true;
    return { ...item, x, y };
  });

  return changed ? next : items;
}

export function distributePlainItems(
  items: FreeformItem[],
  selectedIds: Set<string>,
  axis: DistributeKind,
): FreeformItem[] {
  const targets = items.filter((item) => selectedIds.has(item.id) && !item.locked);
  if (targets.length < 3) return items;

  const sorted = [...targets].sort((a, b) => {
    if (axis === 'horizontal') {
      return a.x + a.width / 2 - (b.x + b.width / 2) || a.x - b.x;
    }
    return a.y + a.height / 2 - (b.y + b.height / 2) || a.y - b.y;
  });

  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const posById = new Map<string, number>();

  if (axis === 'horizontal') {
    const firstStart = first.x;
    const lastEnd = last.x + last.width;
    const sumSizes = sorted.reduce((acc, it) => acc + it.width, 0);
    const gap = (lastEnd - firstStart - sumSizes) / (sorted.length - 1);
    let cursor = first.x + first.width + gap;
    for (let i = 1; i < sorted.length - 1; i += 1) {
      const it = sorted[i]!;
      posById.set(it.id, clamp(cursor, 0, 1 - it.width));
      cursor += it.width + gap;
    }
  } else {
    const firstStart = first.y;
    const lastEnd = last.y + last.height;
    const sumSizes = sorted.reduce((acc, it) => acc + it.height, 0);
    const gap = (lastEnd - firstStart - sumSizes) / (sorted.length - 1);
    let cursor = first.y + first.height + gap;
    for (let i = 1; i < sorted.length - 1; i += 1) {
      const it = sorted[i]!;
      posById.set(it.id, clamp(cursor, 0, 1 - it.height));
      cursor += it.height + gap;
    }
  }

  let changed = false;
  const next = items.map((item) => {
    const updatedPos = posById.get(item.id);
    if (updatedPos === undefined) return item;
    if (axis === 'horizontal') {
      if (Math.abs(updatedPos - item.x) <= 1e-9) return item;
      changed = true;
      return { ...item, x: updatedPos };
    }
    if (Math.abs(updatedPos - item.y) <= 1e-9) return item;
    changed = true;
    return { ...item, y: updatedPos };
  });

  return changed ? next : items;
}

export function spacePlainItemsEvenly(
  items: FreeformItem[],
  selectedIds: Set<string>,
  axis: DistributeKind,
  gapNormalized: number,
): FreeformItem[] {
  const targets = items.filter((item) => selectedIds.has(item.id) && !item.locked);
  if (targets.length < 2) return items;

  const sorted = [...targets].sort((a, b) =>
    axis === 'horizontal' ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x,
  );
  const posById = new Map<string, number>();

  if (axis === 'horizontal') {
    let cursor = sorted[0]!.x;
    for (const it of sorted) {
      const pos = clamp(cursor, 0, 1 - it.width);
      posById.set(it.id, pos);
      cursor = pos + it.width + gapNormalized;
    }
  } else {
    let cursor = sorted[0]!.y;
    for (const it of sorted) {
      const pos = clamp(cursor, 0, 1 - it.height);
      posById.set(it.id, pos);
      cursor = pos + it.height + gapNormalized;
    }
  }

  let changed = false;
  const next = items.map((item) => {
    const updatedPos = posById.get(item.id);
    if (updatedPos === undefined) return item;
    if (axis === 'horizontal') {
      if (Math.abs(updatedPos - item.x) <= 1e-9) return item;
      changed = true;
      return { ...item, x: updatedPos };
    }
    if (Math.abs(updatedPos - item.y) <= 1e-9) return item;
    changed = true;
    return { ...item, y: updatedPos };
  });

  return changed ? next : items;
}

export function matchPlainItemsSize(
  items: FreeformItem[],
  selectedIds: Set<string>,
  primaryId: string | null,
  kind: MatchSizeKind,
  orientation: Orientation,
): FreeformItem[] {
  void orientation;
  const targets = items.filter((item) => selectedIds.has(item.id) && !item.locked);
  if (targets.length === 0) return items;

  const reference =
    (primaryId ? items.find((item) => item.id === primaryId && selectedIds.has(item.id)) : undefined) ??
    targets[0]!;
  if (targets.length === 1 && targets[0]!.id === reference.id) {
    return items;
  }

  const MIN_SIZE = 0.02;
  let changed = false;
  const next = items.map((item) => {
    if (!selectedIds.has(item.id) || item.locked || item.id === reference.id) return item;

    let width = item.width;
    let height = item.height;

    if (item.aspectLocked !== false) {
      if (kind === 'width') {
        const aspectHOverW = item.width > 0 ? item.height / item.width : 1;
        width = clamp(reference.width, MIN_SIZE, 1);
        height = width * aspectHOverW;
        if (height > 1) {
          height = 1;
          width = clamp(height / Math.max(1e-6, aspectHOverW), MIN_SIZE, 1);
        }
      } else {
        const aspectWOverH = item.height > 0 ? item.width / item.height : 1;
        height = clamp(reference.height, MIN_SIZE, 1);
        width = height * aspectWOverH;
        if (width > 1) {
          width = 1;
          height = clamp(width / Math.max(1e-6, aspectWOverH), MIN_SIZE, 1);
        }
      }
    } else if (kind === 'width') {
      width = clamp(reference.width, MIN_SIZE, 1);
    } else {
      height = clamp(reference.height, MIN_SIZE, 1);
    }

    const x = clamp(item.x, 0, 1 - width);
    const y = clamp(item.y, 0, 1 - height);

    if (
      Math.abs(width - item.width) <= 1e-9 &&
      Math.abs(height - item.height) <= 1e-9 &&
      Math.abs(x - item.x) <= 1e-9 &&
      Math.abs(y - item.y) <= 1e-9
    ) {
      return item;
    }
    changed = true;
    return { ...item, x, y, width, height };
  });

  return changed ? next : items;
}

export function reorderItemZIndex(
  items: FreeformItem[],
  selectedIds: Set<string>,
  action: ZOrderAction,
): FreeformItem[] {
  if (items.length <= 1 || selectedIds.size === 0) return items;

  const ordered = items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.zIndex - b.item.zIndex || a.index - b.index)
    .map((entry) => entry.item);

  let nextOrder: FreeformItem[];
  if (action === 'front') {
    const unselected = ordered.filter((it) => !selectedIds.has(it.id));
    const selected = ordered.filter((it) => selectedIds.has(it.id));
    nextOrder = [...unselected, ...selected];
  } else if (action === 'back') {
    const unselected = ordered.filter((it) => !selectedIds.has(it.id));
    const selected = ordered.filter((it) => selectedIds.has(it.id));
    nextOrder = [...selected, ...unselected];
  } else if (action === 'forward') {
    nextOrder = [...ordered];
    // Iterate top-down so contiguous selected blocks step up together without collapsing.
    for (let i = nextOrder.length - 2; i >= 0; i -= 1) {
      if (selectedIds.has(nextOrder[i]!.id) && !selectedIds.has(nextOrder[i + 1]!.id)) {
        const tmp = nextOrder[i]!;
        nextOrder[i] = nextOrder[i + 1]!;
        nextOrder[i + 1] = tmp;
      }
    }
  } else {
    nextOrder = [...ordered];
    // Iterate bottom-up so contiguous selected blocks step down together without collapsing.
    for (let i = 1; i < nextOrder.length; i += 1) {
      if (selectedIds.has(nextOrder[i]!.id) && !selectedIds.has(nextOrder[i - 1]!.id)) {
        const tmp = nextOrder[i]!;
        nextOrder[i] = nextOrder[i - 1]!;
        nextOrder[i - 1] = tmp;
      }
    }
  }

  const zIndexById = new Map<string, number>();
  nextOrder.forEach((item, idx) => {
    zIndexById.set(item.id, idx + 1);
  });

  let changed = false;
  const next = items.map((item) => {
    const nextZ = zIndexById.get(item.id) ?? item.zIndex;
    if (nextZ === item.zIndex) return item;
    changed = true;
    return { ...item, zIndex: nextZ };
  });

  return changed ? next : items;
}

/**
 * Reassigns sequential zIndex values from a top-to-bottom (frontmost-first) layer list.
 */
export function setLayerOrder(
  items: FreeformItem[],
  orderedIdsTopToBottom: string[],
): FreeformItem[] {
  if (items.length <= 1 || orderedIdsTopToBottom.length === 0) return items;

  const currentById = new Map(items.map((it) => [it.id, it]));
  const seen = new Set<string>();
  const finalTopToBottom: FreeformItem[] = [];

  for (const id of orderedIdsTopToBottom) {
    const found = currentById.get(id);
    if (found && !seen.has(id)) {
      seen.add(id);
      finalTopToBottom.push(found);
    }
  }

  // Keep any omitted items at the back in their existing visual order.
  const remaining = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !seen.has(item.id))
    .sort((a, b) => b.item.zIndex - a.item.zIndex || b.index - a.index)
    .map(({ item }) => item);

  const combined = [...finalTopToBottom, ...remaining];
  const total = combined.length;
  const zIndexById = new Map<string, number>();
  combined.forEach((item, idx) => {
    zIndexById.set(item.id, total - idx);
  });

  let changed = false;
  const next = items.map((item) => {
    const nextZ = zIndexById.get(item.id) ?? item.zIndex;
    if (nextZ === item.zIndex) return item;
    changed = true;
    return { ...item, zIndex: nextZ };
  });

  return changed ? next : items;
}

export function nudgePlainItems(
  items: FreeformItem[],
  selectedIds: Set<string>,
  dx: number,
  dy: number,
): FreeformItem[] {
  if ((dx === 0 && dy === 0) || selectedIds.size === 0) return items;

  let changed = false;
  const next = items.map((item) => {
    if (!selectedIds.has(item.id) || item.locked) return item;
    const x = clamp(item.x + dx, 0, 1 - item.width);
    const y = clamp(item.y + dy, 0, 1 - item.height);
    if (Math.abs(x - item.x) <= 1e-9 && Math.abs(y - item.y) <= 1e-9) {
      return item;
    }
    changed = true;
    return { ...item, x, y };
  });

  return changed ? next : items;
}

/**
 * Compensates crop scale and pan offsets when resizing a frame so the underlying
 * photo remains physically stationary on the paper across both cover and contain modes.
 */
export function computeAnchoredCropUpdate(params: ComputeAnchoredCropParams): {
  bounds: NormalizedRect;
  crop: PhotoCrop;
} {
  const { oldBounds, newBounds, oldCrop, photoAspect, rotation, fitMode, pagePt } = params;
  const safeAspect = Number.isFinite(photoAspect) && photoAspect > 0 ? photoAspect : 1;
  const swapped = rotation === 90 || rotation === 270;

  const pw0 = Math.max(1e-6, oldBounds.width * pagePt.width);
  const ph0 = Math.max(1e-6, oldBounds.height * pagePt.height);
  const pw1 = Math.max(1e-6, newBounds.width * pagePt.width);
  const ph1 = Math.max(1e-6, newBounds.height * pagePt.height);

  const tW0 = swapped ? ph0 : pw0;
  const tH0 = swapped ? pw0 : ph0;
  const tW1 = swapped ? ph1 : pw1;
  const tH1 = swapped ? pw1 : ph1;

  const base0 = fitMode === 'cover' ? Math.max(tW0 / safeAspect, tH0) : Math.min(tW0 / safeAspect, tH0);
  const base1 = fitMode === 'cover' ? Math.max(tW1 / safeAspect, tH1) : Math.min(tW1 / safeAspect, tH1);

  const scale = clamp((oldCrop?.scale ?? 1) * (base0 / Math.max(1e-9, base1)), 0.6, 4);

  const imgCx = oldBounds.x + oldBounds.width / 2 + (oldCrop?.offsetX ?? 0) * oldBounds.width;
  const imgCy = oldBounds.y + oldBounds.height / 2 + (oldCrop?.offsetY ?? 0) * oldBounds.height;

  const offsetX = (imgCx - (newBounds.x + newBounds.width / 2)) / Math.max(1e-6, newBounds.width);
  const offsetY = (imgCy - (newBounds.y + newBounds.height / 2)) / Math.max(1e-6, newBounds.height);

  return {
    bounds: newBounds,
    crop: { scale, offsetX, offsetY },
  };
}

export interface VisibleSelectionRectOptions {
  hasPhoto: boolean;
  photoAspect?: number;
  rotation: 0 | 90 | 180 | 270;
  fitMode: 'cover' | 'contain';
  crop?: PhotoCrop;
  borderWidthPt?: number;
}

/**
 * Returns the normalized rectangle occupied by the visible photo inside a frame.
 * For `contain` photos without a border, this trims letterbox/pillarbox empty space
 * so the selection outline hugs only the actual image.
 */
export function getVisiblePhotoSelectionRect(
  frame: NormalizedRect,
  options: VisibleSelectionRectOptions,
  pagePt: { width: number; height: number },
): NormalizedRect {
  if (
    !options.hasPhoto ||
    options.fitMode !== 'contain' ||
    (options.borderWidthPt ?? 0) > 0 ||
    !options.photoAspect ||
    !Number.isFinite(options.photoAspect) ||
    options.photoAspect <= 0
  ) {
    return frame;
  }

  const swapped = options.rotation === 90 || options.rotation === 270;
  const effAspect = swapped ? 1 / options.photoAspect : options.photoAspect;
  const framePhysW = Math.max(1e-6, frame.width * pagePt.width);
  const framePhysH = Math.max(1e-6, frame.height * pagePt.height);
  const framePhysAspect = framePhysW / framePhysH;

  let baseW = framePhysW;
  let baseH = framePhysH;
  if (effAspect > framePhysAspect) {
    baseH = framePhysW / effAspect;
  } else if (effAspect < framePhysAspect) {
    baseW = framePhysH * effAspect;
  }

  const scale = options.crop?.scale ?? 1;
  const scaledNormW = (baseW * scale) / pagePt.width;
  const scaledNormH = (baseH * scale) / pagePt.height;
  const cx = frame.x + frame.width / 2 + (options.crop?.offsetX ?? 0) * frame.width;
  const cy = frame.y + frame.height / 2 + (options.crop?.offsetY ?? 0) * frame.height;

  const left = Math.max(frame.x, cx - scaledNormW / 2);
  const right = Math.min(frame.x + frame.width, cx + scaledNormW / 2);
  const top = Math.max(frame.y, cy - scaledNormH / 2);
  const bottom = Math.min(frame.y + frame.height, cy + scaledNormH / 2);

  if (right - left <= 1e-5 || bottom - top <= 1e-5) {
    return frame;
  }

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}
