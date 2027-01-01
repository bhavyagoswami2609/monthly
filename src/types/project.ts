export type AppMode = 'monthly' | 'zine';
export type Orientation = 'portrait' | 'landscape';
export type RotationDeg = 0 | 90 | 180 | 270;
export type FitMode = 'cover' | 'contain';
export type AspectClass =
  | '9:16'
  | '16:9'
  | '3:4'
  | '4:3'
  | '2:3'
  | '3:2'
  | '4:5'
  | '5:4'
  | '1:1'
  | 'other';
export type ZinePageCount = 4 | 8 | 12 | 16;
export type ZinePhotosPerPage = 1 | 2 | 4 | 6;
export type GridTemplateKind = '9:16' | '3:4' | '1:1';

export const A4_PORTRAIT_PT = { width: 595.28, height: 841.89 } as const;
export const A4_LANDSCAPE_PT = { width: 841.89, height: 595.28 } as const;

export interface PhotoAsset {
  id: string;
  name: string;
  mimeType: string;          // original file MIME
  naturalWidth: number;      // post-EXIF upright pixel width
  naturalHeight: number;     // post-EXIF upright pixel height
  aspectRatio: number;       // naturalWidth / naturalHeight
  aspectClass: AspectClass;
  capturedAt?: number;       // EXIF capture timestamp (ms) or file.lastModified fallback
  createdAt: number;
}

export type ClipShape = 'rect' | 'rounded' | 'pill' | 'circle';

export interface ItemVisualStyle {
  flipX?: boolean;          // default false
  flipY?: boolean;          // default false
  clipShape?: ClipShape;    // default 'rect'
  cornerRadiusPt?: number;  // used when clipShape === 'rounded' (PDF points, default 12)
  borderWidthPt?: number;   // 0..12 PDF points inside frame bounds (default 0)
  borderColor?: string;     // hex color (default '#FFFFFF')
  opacity?: number;         // 0.1..1 (default 1)
}

export type AlignKind = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeKind = 'horizontal' | 'vertical';
export type ZOrderAction = 'front' | 'forward' | 'backward' | 'back';
export type MatchSizeKind = 'width' | 'height';

export interface PhotoCrop {
  scale: number;             // >= 1 zoom multiplier on top of base cover/contain scale
  offsetX: number;           // pan offset as fraction of frame width (positive = shift photo right)
  offsetY: number;           // pan offset as fraction of frame height (positive = shift photo down)
}

export interface GridSlotItem extends ItemVisualStyle {
  photoId: string;
  rotation: RotationDeg;
  fitMode: FitMode;
  crop?: PhotoCrop;
}

export interface FreeformItem extends ItemVisualStyle {
  id: string;
  photoId: string;           // empty string '' represents an unfilled Frame placeholder
  // Normalized 0..1 coordinates relative to A4 page dimensions (top-left origin)
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: RotationDeg;
  fitMode: FitMode;
  zIndex: number;
  isFrame?: boolean;         // true when created as a reusable photo frame placeholder
  frameRatio?: AspectClass;  // ratio label shown on empty frames (e.g. '9:16', '3:4')
  crop?: PhotoCrop;
  locked?: boolean;          // default false; blocks drag, resize, align, nudge
  aspectLocked?: boolean;    // default true; false allows free non-proportional corner resize
}

export interface DrawStroke {
  id: string;
  color: string;             // hex e.g. '#2B2118', '#C2492D', '#FFFFFF'
  widthPt: number;           // stroke thickness in PDF points (e.g. 2, 4, 7)
  // Normalized 0..1 coordinates relative to page (top-left origin)
  points: Array<{ x: number; y: number }>;
}

export interface TextLabel {
  id: string;
  text: string;
  // Normalized 0..1 top-left anchor relative to page
  x: number;
  y: number;
  fontSizePt: number;
  color: string;             // hex
  fontFamily: 'serif' | 'sans' | 'mono';
  rotation: RotationDeg;
}

export interface GridPage {
  id: string;
  kind: 'grid';
  cols: number;              // e.g. 5 for 9:16 portrait, 4 for 3:4/1:1 portrait
  rows: number;              // e.g. 4 for 9:16/3:4 portrait, 5 for 1:1 portrait
  aspectTemplate?: GridTemplateKind; // optional ratio preset for this grid page
  slots: Array<GridSlotItem | null>; // length = cols * rows
  extraItems?: FreeformItem[];       // heterogeneous photos packed into empty trailing rows
  strokes: DrawStroke[];
  labels: TextLabel[];
}

export interface PlainPage {
  id: string;
  kind: 'plain';
  items: FreeformItem[];
  strokes: DrawStroke[];
  labels: TextLabel[];
}

export interface ZinePage {
  id: string;
  kind: 'zine';
  pageNumber: number;        // 1-based sequential reader order (1..N)
  item: GridSlotItem | null; // primary photo (kept for 1-up & legacy projects)
  items?: Array<GridSlotItem | null>; // multi-photo sub-slots when zinePhotosPerPage > 1
  strokes: DrawStroke[];
  labels: TextLabel[];
}

export type MonthlyPage = GridPage | PlainPage;

export interface Project {
  id: string;
  title: string;
  mode: AppMode;
  orientation: Orientation;  // 'portrait' default for Monthly; Zine pages are A6/A5/A7 portrait panels
  showCutGuides: boolean;
  showGridOverlay?: boolean;        // when false, hides empty grid chrome & allows freeform placement on grid pages
  keepRatioPagesSeparate?: boolean; // when false (default), auto-pack odd photos into leftover grid space
  zinePhotosPerPage?: ZinePhotosPerPage; // 1, 2, 4, or 6 photos per zine panel
  photos: Record<string, PhotoAsset>;
  monthlyPages: MonthlyPage[];
  zinePages: ZinePage[];
  createdAt: number;
  updatedAt: number;
}

export interface ProjectSummary {
  id: string;
  title: string;
  mode: AppMode;
  orientation: Orientation;
  photoCount: number;
  pageCount: number;
  coverPhotoId: string | null;
  updatedAt: number;
}

export type SelectionTarget =
  | { kind: 'grid-slot'; pageId: string; slotIndex: number }
  | { kind: 'plain-item'; pageId: string; itemId: string }
  | { kind: 'zine-page'; pageId: string; subSlotIndex?: number }
  | { kind: 'label'; pageId: string; labelId: string }
  | null;

export type ExportFormat = 'pdf' | 'print';
export type ActiveTool = 'select' | 'draw' | 'type' | 'delete';

export interface ToolSettings {
  activeTool: ActiveTool;
  inkColor: string;          // e.g. '#2B2118' | '#C2492D' | '#FFFFFF'
  inkWidthPt: number;        // e.g. 2 | 4 | 7
  fontFamily: 'serif' | 'sans' | 'mono';
  fontSizePt: number;        // e.g. 14..32
}
