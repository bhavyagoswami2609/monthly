import {
  A4_LANDSCAPE_PT,
  A4_PORTRAIT_PT,
  type AspectClass,
  type GridTemplateKind,
  type Orientation,
  type RotationDeg,
} from '../types/project';

// Tight enough that 9:16 (0.5625), 2:3 (0.6667), 3:4 (0.75), 4:5 (0.8), and 1:1 (1.0) stay distinct.
export const ASPECT_TOLERANCE = 0.08;
const ASPECT_EPSILON = 1e-9;

export const ASPECT_9_16 = 9 / 16;
export const ASPECT_16_9 = 16 / 9;
export const ASPECT_3_4 = 3 / 4;
export const ASPECT_4_3 = 4 / 3;
export const ASPECT_2_3 = 2 / 3;
export const ASPECT_3_2 = 3 / 2;
export const ASPECT_4_5 = 4 / 5;
export const ASPECT_5_4 = 5 / 4;
export const ASPECT_1_1 = 1;

// Target printed photo area matches the reference 9:16 5x4 A4 slot (~42 x 74.25 mm = 3118.5 mm^2).
export const TARGET_JOURNAL_PHOTO_AREA_PT = (A4_PORTRAIT_PT.width / 5) * (A4_PORTRAIT_PT.height / 4);

const KNOWN_ASPECTS: ReadonlyArray<{ cls: AspectClass; ratio: number; tolerance: number }> = [
  { cls: '9:16', ratio: ASPECT_9_16, tolerance: 0.12 },
  { cls: '16:9', ratio: ASPECT_16_9, tolerance: 0.12 },
  { cls: '2:3', ratio: ASPECT_2_3, tolerance: ASPECT_TOLERANCE },
  { cls: '3:2', ratio: ASPECT_3_2, tolerance: ASPECT_TOLERANCE },
  { cls: '3:4', ratio: ASPECT_3_4, tolerance: ASPECT_TOLERANCE },
  { cls: '4:3', ratio: ASPECT_4_3, tolerance: ASPECT_TOLERANCE },
  { cls: '4:5', ratio: ASPECT_4_5, tolerance: 0.06 },
  { cls: '5:4', ratio: ASPECT_5_4, tolerance: 0.06 },
  { cls: '1:1', ratio: ASPECT_1_1, tolerance: 0.08 },
];

export interface PageDimensionsPt {
  readonly width: number;
  readonly height: number;
}

export interface GridDimensions {
  cols: number;
  rows: number;
  capacity: number;
  pagePt: PageDimensionsPt;
}

export interface SlotRectPt {
  col: number;
  row: number;
  x: number;
  yTop: number;
  yBottom: number;
  width: number;
  height: number;
}

export interface SlotRectNormalized {
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getPagePt(orientation: Orientation): PageDimensionsPt {
  return orientation === 'portrait' ? A4_PORTRAIT_PT : A4_LANDSCAPE_PT;
}

export function isLandscapeAspect(aspectClass: AspectClass): boolean {
  return (
    aspectClass === '16:9' ||
    aspectClass === '4:3' ||
    aspectClass === '3:2' ||
    aspectClass === '5:4'
  );
}

export function isPortraitAspect(aspectClass: AspectClass): boolean {
  return (
    aspectClass === '9:16' ||
    aspectClass === '3:4' ||
    aspectClass === '2:3' ||
    aspectClass === '4:5'
  );
}

export function getAspectNumericRatio(aspectClass: AspectClass): number {
  switch (aspectClass) {
    case '9:16':
      return ASPECT_9_16;
    case '16:9':
      return ASPECT_16_9;
    case '3:4':
      return ASPECT_3_4;
    case '4:3':
      return ASPECT_4_3;
    case '2:3':
      return ASPECT_2_3;
    case '3:2':
      return ASPECT_3_2;
    case '4:5':
      return ASPECT_4_5;
    case '5:4':
      return ASPECT_5_4;
    case '1:1':
      return ASPECT_1_1;
    default:
      return 1;
  }
}

export function classifyAspect(width: number, height: number): AspectClass {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 'other';
  }
  const ratio = width / height;
  // Pick the closest matching standard camera ratio inside its tolerance window.
  let bestClass: AspectClass = 'other';
  let bestDelta = Number.POSITIVE_INFINITY;

  for (const candidate of KNOWN_ASPECTS) {
    const relDelta = Math.abs(ratio - candidate.ratio) / candidate.ratio;
    if (relDelta <= candidate.tolerance + ASPECT_EPSILON && relDelta < bestDelta) {
      bestDelta = relDelta;
      bestClass = candidate.cls;
    }
  }

  return bestClass;
}

export function getGridTemplateForAspect(aspectClass: AspectClass): GridTemplateKind | null {
  if (aspectClass === '9:16' || aspectClass === '16:9') return '9:16';
  if (
    aspectClass === '3:4' ||
    aspectClass === '4:3' ||
    aspectClass === '2:3' ||
    aspectClass === '3:2' ||
    aspectClass === '4:5' ||
    aspectClass === '5:4'
  ) {
    return '3:4';
  }
  if (aspectClass === '1:1') return '1:1';
  return null;
}

export function getAutoRotationForGrid(
  aspectClass: AspectClass,
  orientation: Orientation,
): RotationDeg {
  if (orientation === 'portrait') {
    return isLandscapeAspect(aspectClass) ? 90 : 0;
  }
  return isPortraitAspect(aspectClass) ? 90 : 0;
}

export function getGridDimensions(
  orientation: Orientation,
  template: GridTemplateKind = '9:16',
): GridDimensions {
  const pagePt = getPagePt(orientation);
  let portraitCols = 5;
  let portraitRows = 4;

  if (template === '3:4') {
    // 4x4 on A4 gives 52.5 x 74.25 mm cells (~3675 mm^2 for 3:4/2:3 photos, matching 9:16 journal height).
    portraitCols = 4;
    portraitRows = 4;
  } else if (template === '1:1') {
    // 4x5 on A4 gives 52.5 x 59.4 mm cells (52.5 mm squares = ~2756 mm^2, 20 per page).
    portraitCols = 4;
    portraitRows = 5;
  }

  if (orientation === 'portrait') {
    return {
      cols: portraitCols,
      rows: portraitRows,
      capacity: portraitCols * portraitRows,
      pagePt,
    };
  }
  return {
    cols: portraitRows,
    rows: portraitCols,
    capacity: portraitCols * portraitRows,
    pagePt,
  };
}

export function getSlotRectPt(
  slotIndex: number,
  orientation: Orientation,
  colsOverride?: number,
  rowsOverride?: number,
): SlotRectPt {
  const defaults = getGridDimensions(orientation);
  const cols = colsOverride ?? defaults.cols;
  const rows = rowsOverride ?? defaults.rows;
  const capacity = cols * rows;
  const pagePt = defaults.pagePt;
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= capacity) {
    throw new RangeError(`slotIndex must be an integer in 0..${capacity - 1}, got ${slotIndex}`);
  }
  const col = slotIndex % cols;
  const row = Math.floor(slotIndex / cols);
  const width = pagePt.width / cols;
  const height = pagePt.height / rows;
  const x = col * width;
  const yTop = row * height;
  // PDF coordinate space uses bottom-left origin, so invert row index from page height.
  const yBottom = pagePt.height - (row + 1) * height;
  return { col, row, x, yTop, yBottom, width, height };
}

export function getSlotRectNormalized(
  slotIndex: number,
  orientation: Orientation,
  colsOverride?: number,
  rowsOverride?: number,
): SlotRectNormalized {
  const defaults = getGridDimensions(orientation);
  const cols = colsOverride ?? defaults.cols;
  const rows = rowsOverride ?? defaults.rows;
  const capacity = cols * rows;
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= capacity) {
    throw new RangeError(`slotIndex must be an integer in 0..${capacity - 1}, got ${slotIndex}`);
  }
  const col = slotIndex % cols;
  const row = Math.floor(slotIndex / cols);
  const width = 1 / cols;
  const height = 1 / rows;
  return {
    col,
    row,
    x: col * width,
    y: row * height,
    width,
    height,
  };
}
