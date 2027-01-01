import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ImagePlus, Lock } from 'lucide-react';
import {
  computeAnchoredCropUpdate,
  computeResizeSnap,
  computeSnapPosition,
  getPagePt,
  getVisiblePhotoSelectionRect,
  type SnapGuide,
} from '../engine';
import type {
  ActiveTool,
  FitMode,
  FreeformItem,
  ItemVisualStyle,
  Orientation,
  PhotoAsset,
  PhotoCrop,
  PlainPage,
  RotationDeg,
  SelectionTarget,
} from '../types/project';
import { CropOverlay } from './CropOverlay';
import type { CanvasZoom } from './ExportBar';

function getItemStyleVars(style: ItemVisualStyle, pageWidthPt: number): CSSProperties {
  const bw = style.borderWidthPt ?? 0;
  const shape = style.clipShape ?? 'rect';
  const radius =
    shape === 'circle'
      ? '50%'
      : shape === 'pill'
        ? '9999px'
        : shape === 'rounded'
          ? `calc(${style.cornerRadiusPt ?? 12} / ${pageWidthPt} * 100cqw)`
          : '0px';
  return {
    ['--item-border-w' as string]: `calc(${bw} / ${pageWidthPt} * 100cqw)`,
    ['--item-border-color' as string]: style.borderColor ?? '#FFFFFF',
    ['--item-radius' as string]: radius,
  };
}

function getPlainImgStyle(
  rotation: RotationDeg,
  fitMode: FitMode,
  style: ItemVisualStyle,
  crop?: PhotoCrop,
): CSSProperties {
  const isQuarterTurn = rotation === 90 || rotation === 270;
  const scale = crop?.scale ?? 1;
  const sx = scale * (style.flipX ? -1 : 1);
  const sy = scale * (style.flipY ? -1 : 1);
  const opacity =
    style.opacity !== undefined ? Math.max(0.05, Math.min(1, style.opacity)) : 1;

  return {
    left: `calc(50% + ${(crop?.offsetX ?? 0) * 100}%)`,
    top: `calc(50% + ${(crop?.offsetY ?? 0) * 100}%)`,
    width: isQuarterTurn ? '100cqh' : '100%',
    height: isQuarterTurn ? '100cqw' : '100%',
    transform: `translate(-50%, -50%) scale(${sx}, ${sy}) rotate(${rotation}deg)`,
    objectFit: fitMode,
    opacity,
  };
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';
type DuplicateEdge = 'n' | 'e' | 's' | 'w';

interface MoveDragState {
  kind: 'move';
  itemId: string;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  width: number;
  height: number;
}

interface ResizeDragState {
  kind: 'resize';
  itemId: string;
  corner: ResizeCorner;
  cropMode: boolean;
  aspectLocked: boolean;
  rotation: RotationDeg;
  fitMode: FitMode;
  photoAspect: number;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  startCrop?: PhotoCrop;
  currentX: number;
  currentY: number;
  currentW: number;
  currentH: number;
  currentCrop?: PhotoCrop;
}

interface DuplicateDragState {
  kind: 'duplicate';
  itemId: string;
  edge: DuplicateEdge | 'diagonal';
  startClientX: number;
  startClientY: number;
  sourceX: number;
  sourceY: number;
  sourceW: number;
  sourceH: number;
  colsDelta: number;
  rowsDelta: number;
}

interface GroupDragState {
  kind: 'group-resize' | 'group-move';
  corner?: ResizeCorner;
  startClientX: number;
  startClientY: number;
  startBounds: { x: number; y: number; width: number; height: number };
  startItems: Array<{ id: string; x: number; y: number; width: number; height: number }>;
  currentItems: Array<{ id: string; x: number; y: number; width: number; height: number }>;
}

type DragState = MoveDragState | ResizeDragState | DuplicateDragState | GroupDragState | null;

const MIN_ITEM_WIDTH = 0.06;
const MIN_ITEM_HEIGHT = 0.04;
// Flush edge-to-edge so duplicated frames form connected strips with no gap.
const DUP_GAP_X = 0;
const DUP_GAP_Y = 0;

export interface PlainSheetProps {
  page: PlainPage;
  orientation: Orientation;
  zoom?: CanvasZoom;
  showGridOverlay?: boolean;
  photoUrls: Record<string, string>;
  photos?: Record<string, PhotoAsset>;
  selection: SelectionTarget;
  multiSelection?: SelectionTarget[];
  activeTool: ActiveTool;
  cropItemId?: string | null;
  onCropItemIdChange?: (itemId: string | null) => void;
  onInteractionBusyChange?: (busy: boolean) => void;
  onSelectItem: (pageId: string, itemId: string, additive?: boolean) => void;
  onAltSwapItem?: (pageId: string, itemId: string) => void;
  onSelectManyItems?: (itemIds: string[]) => void;
  onDeleteItem?: (pageId: string, itemId: string) => void;
  onClearSelection: () => void;
  onMoveItem: (pageId: string, itemId: string, x: number, y: number) => void;
  onMoveItemToPage?: (sourcePageId: string, itemId: string, targetPageId: string) => void;
  onDragHoverPageChange?: (pageId: string | null) => void;
  onDuplicateFrame?: (pageId: string, itemId: string, colsDelta: number, rowsDelta: number) => void;
  onFillFrame?: (pageId: string, itemId: string, files: File[]) => void;
  onDetachFromFrame?: (
    pageId: string,
    itemId: string,
    dropOffset?: { dx: number; dy: number },
  ) => void;
  onCommitCrop?: (
    target: Exclude<SelectionTarget, null | { kind: 'label' }>,
    crop: PhotoCrop | undefined,
  ) => void;
  onCommitCropWithBounds?: (
    pageId: string,
    itemId: string,
    bounds: { x: number; y: number; width: number; height: number },
    crop: PhotoCrop | undefined,
  ) => void;
  onResizeItem: (
    pageId: string,
    itemId: string,
    bounds: { x: number; y: number; width: number; height: number },
    cropOptions?: { fitMode?: FitMode; crop: PhotoCrop },
  ) => void;
  onUpdateItemsBatch?: (
    pageId: string,
    updates: Array<{ itemId: string; x: number; y: number; width?: number; height?: number }>,
  ) => void;
  onDropFilesToPlainPage: (
    pageId: string,
    files: File[],
    dropPoint?: { x: number; y: number },
  ) => void;
  onContextMenuItem?: (event: React.MouseEvent, item: FreeformItem) => void;
  onContextMenuGroup?: (event: React.MouseEvent) => void;
  onContextMenuBlank?: (event: React.MouseEvent) => void;
  children?: ReactNode;
}

export function PlainSheet({
  page,
  orientation,
  zoom = 'fit',
  showGridOverlay = true,
  photoUrls,
  photos,
  selection,
  multiSelection = [],
  activeTool,
  cropItemId: controlledCropItemId,
  onCropItemIdChange,
  onInteractionBusyChange,
  onSelectItem,
  onAltSwapItem,
  onSelectManyItems,
  onDeleteItem,
  onClearSelection,
  onMoveItem,
  onMoveItemToPage,
  onDragHoverPageChange,
  onDuplicateFrame,
  onFillFrame,
  onDetachFromFrame,
  onCommitCrop,
  onCommitCropWithBounds,
  onResizeItem,
  onUpdateItemsBatch,
  onDropFilesToPlainPage,
  onContextMenuItem,
  onContextMenuGroup,
  onContextMenuBlank,
  children,
}: PlainSheetProps) {
  const paperRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const frameInputRef = useRef<HTMLInputElement>(null);
  const pendingFrameIdRef = useRef<string | null>(null);
  // Mirror active drag in a ref so fast pointerup events read exact latest coords before React flushes state.
  const dragRef = useRef<DragState>(null);
  const hoveredPageIdRef = useRef<string | null>(null);
  const [dragState, setDragState] = useState<DragState>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [isExternalDragOver, setIsExternalDragOver] = useState(false);
  const [internalCropItemId, setInternalCropItemId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);
  const marqueeRef = useRef<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  const cropItemId =
    controlledCropItemId !== undefined ? controlledCropItemId : internalCropItemId;
  const setCropItemId = (nextId: string | null) => {
    if (onCropItemIdChange) {
      onCropItemIdChange(nextId);
    } else {
      setInternalCropItemId(nextId);
    }
  };

  const pagePt = getPagePt(orientation);
  const aspectRatio = orientation === 'portrait' ? '210 / 297' : '297 / 210';
  const sortedItems = [...page.items].sort((a, b) => a.zIndex - b.zIndex);

  const selectedPlainIds = new Set(
    multiSelection
      .filter((s): s is { kind: 'plain-item'; pageId: string; itemId: string } =>
        Boolean(s && s.kind === 'plain-item' && s.pageId === page.id),
      )
      .map((s) => s.itemId),
  );
  const groupItems =
    selectedPlainIds.size >= 2 ? sortedItems.filter((it) => selectedPlainIds.has(it.id)) : [];
  const groupHasLocked = groupItems.some((it) => Boolean(it.locked));
  const groupBounds =
    groupItems.length >= 2
      ? (() => {
          const minX = Math.min(...groupItems.map((it) => it.x));
          const minY = Math.min(...groupItems.map((it) => it.y));
          const maxX = Math.max(...groupItems.map((it) => it.x + it.width));
          const maxY = Math.max(...groupItems.map((it) => it.y + it.height));
          return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
        })()
      : null;

  const setDrag = (next: DragState) => {
    const wasBusy = dragRef.current !== null || marqueeRef.current !== null;
    dragRef.current = next;
    setDragState(next);
    const nowBusy = next !== null || marqueeRef.current !== null;
    if (wasBusy !== nowBusy) {
      onInteractionBusyChange?.(nowBusy);
    }
  };

  const setMarqueeState = (
    next: { startX: number; startY: number; currX: number; currY: number } | null,
  ) => {
    const wasBusy = dragRef.current !== null || marqueeRef.current !== null;
    marqueeRef.current = next;
    setMarquee(next);
    const nowBusy = dragRef.current !== null || next !== null;
    if (wasBusy !== nowBusy) {
      onInteractionBusyChange?.(nowBusy);
    }
  };

  const startGroupAction = (
    event: React.PointerEvent<HTMLElement>,
    kind: 'group-move' | 'group-resize',
    corner?: ResizeCorner,
  ) => {
    if (!groupBounds || activeTool !== 'select' || !onUpdateItemsBatch) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    if (groupHasLocked) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const snapshot = groupItems.map((it) => ({
      id: it.id,
      x: it.x,
      y: it.y,
      width: it.width,
      height: it.height,
    }));
    setDrag({
      kind,
      corner,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startBounds: { ...groupBounds },
      startItems: snapshot,
      currentItems: snapshot,
    });
  };

  const setHoveredPage = (pageId: string | null) => {
    if (hoveredPageIdRef.current !== pageId) {
      hoveredPageIdRef.current = pageId;
      onDragHoverPageChange?.(pageId);
    }
  };

  const findDropPageId = (clientX: number, clientY: number): string | null => {
    if (!onMoveItemToPage || typeof document.elementFromPoint !== 'function') return null;
    const hit = document.elementFromPoint(clientX, clientY);
    const target = hit?.closest<HTMLElement>('[data-drop-page-id]');
    const targetPageId = target?.getAttribute('data-drop-page-id') ?? null;
    return targetPageId && targetPageId !== page.id ? targetPageId : null;
  };

  const startMove = (event: React.PointerEvent<HTMLDivElement>, item: FreeformItem) => {
    if (activeTool !== 'select') return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.stopPropagation();
    // Handle Shift+click directly in pointerdown because setPointerCapture redirects child click events.
    if (event.shiftKey) {
      onSelectItem(page.id, item.id, true);
      return;
    }
    // Option/Alt + Click swaps the already-selected object with a different clicked object;
    // holding Option/Alt on the already-selected object still allows Alt+Drag without snapping.
    const isAlreadyPrimarySelected =
      selection?.kind === 'plain-item' &&
      selection.pageId === page.id &&
      selection.itemId === item.id;
    if (event.altKey && selection && !isAlreadyPrimarySelected && onAltSwapItem) {
      onAltSwapItem(page.id, item.id);
      return;
    }
    onSelectItem(page.id, item.id, false);
    if (item.locked) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setHoveredPage(null);
    setDrag({
      kind: 'move',
      itemId: item.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: item.x,
      startY: item.y,
      currentX: item.x,
      currentY: item.y,
      width: item.width,
      height: item.height,
    });
  };

  const startDuplicate = (
    event: React.PointerEvent<HTMLButtonElement>,
    item: FreeformItem,
    edge: DuplicateEdge | 'diagonal',
  ) => {
    if (activeTool !== 'select' || !onDuplicateFrame || item.locked) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      kind: 'duplicate',
      itemId: item.id,
      edge,
      startClientX: event.clientX,
      startClientY: event.clientY,
      sourceX: item.x,
      sourceY: item.y,
      sourceW: item.width,
      sourceH: item.height,
      colsDelta: 0,
      rowsDelta: 0,
    });
  };

  const startResize = (
    event: React.PointerEvent<HTMLButtonElement>,
    item: FreeformItem,
    corner: ResizeCorner,
  ) => {
    if (activeTool !== 'select' || item.locked) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    // Empty frames keep Shift+corner for diagonal/grid duplication; filled photos crop on Shift+corner!
    if (event.shiftKey && !item.photoId && onDuplicateFrame) {
      startDuplicate(event, item, 'diagonal');
      return;
    }
    const cropMode = Boolean(event.shiftKey && item.photoId);
    const photoMeta = item.photoId ? photos?.[item.photoId] : undefined;
    const photoAspect =
      photoMeta?.aspectRatio && photoMeta.aspectRatio > 0 ? photoMeta.aspectRatio : 1;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      kind: 'resize',
      itemId: item.id,
      corner,
      cropMode,
      aspectLocked: item.aspectLocked !== false,
      rotation: item.rotation,
      fitMode: item.fitMode,
      photoAspect,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: item.x,
      startY: item.y,
      startW: item.width,
      startH: item.height,
      startCrop: item.crop ? { ...item.crop } : undefined,
      currentX: item.x,
      currentY: item.y,
      currentW: item.width,
      currentH: item.height,
      currentCrop: item.crop ? { ...item.crop } : undefined,
    });
  };

  const computeUpdatedDrag = (
    active: Exclude<DragState, null>,
    clientX: number,
    clientY: number,
    disableSnap = false,
  ): Exclude<DragState, null> => {
    const rect = paperRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return active;

    const dx = (clientX - active.startClientX) / rect.width;
    const dy = (clientY - active.startClientY) / rect.height;

    if (active.kind === 'group-move') {
      const minDx = -active.startBounds.x;
      const maxDx = 1 - (active.startBounds.x + active.startBounds.width);
      const minDy = -active.startBounds.y;
      const maxDy = 1 - (active.startBounds.y + active.startBounds.height);
      const clampedDx = Math.max(minDx, Math.min(maxDx, dx));
      const clampedDy = Math.max(minDy, Math.min(maxDy, dy));
      return {
        ...active,
        currentItems: active.startItems.map((it) => ({
          ...it,
          x: it.x + clampedDx,
          y: it.y + clampedDy,
        })),
      };
    }

    if (active.kind === 'group-resize') {
      const corner = active.corner ?? 'se';
      const b = active.startBounds;
      const anchorX = corner === 'se' || corner === 'ne' ? b.x : b.x + b.width;
      const anchorY = corner === 'se' || corner === 'sw' ? b.y : b.y + b.height;
      const rawW = corner === 'se' || corner === 'ne' ? b.width + dx : b.width - dx;
      const maxScaleX =
        corner === 'se' || corner === 'ne'
          ? (1 - anchorX) / b.width
          : anchorX / b.width;
      const maxScaleY =
        corner === 'se' || corner === 'sw'
          ? (1 - anchorY) / b.height
          : anchorY / b.height;
      const maxScale = Math.min(maxScaleX, maxScaleY);
      const minScale = Math.max(0.08 / b.width, 0.06 / b.height);
      const scale = Math.max(Math.min(minScale, maxScale), Math.min(maxScale, rawW / b.width));
      let nextItems = active.startItems.map((it) => ({
        ...it,
        x: anchorX + (it.x - anchorX) * scale,
        y: anchorY + (it.y - anchorY) * scale,
        width: it.width * scale,
        height: it.height * scale,
      }));
      if (!disableSnap) {
        const selectedSet = new Set(active.startItems.map((it) => it.id));
        const nonSelected = page.items.filter((it) => !selectedSet.has(it.id));
        const minX = Math.min(...nextItems.map((it) => it.x));
        const minY = Math.min(...nextItems.map((it) => it.y));
        const maxX = Math.max(...nextItems.map((it) => it.x + it.width));
        const maxY = Math.max(...nextItems.map((it) => it.y + it.height));
        const snapped = computeResizeSnap({
          corner,
          rawBounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
          targets: nonSelected,
          aspectLocked: true,
          aspectRatio: b.width / Math.max(1e-6, b.height),
          minWidth: 0.08,
          minHeight: 0.06,
        });
        const snappedX = snapped.guides.some((g) => g.axis === 'x');
        const snappedY = snapped.guides.some((g) => g.axis === 'y');
        const snapScale =
          snappedX
            ? snapped.bounds.width / Math.max(1e-6, b.width)
            : snappedY
              ? snapped.bounds.height / Math.max(1e-6, b.height)
              : scale;
        nextItems = active.startItems.map((it) => ({
          ...it,
          x: anchorX + (it.x - anchorX) * snapScale,
          y: anchorY + (it.y - anchorY) * snapScale,
          width: it.width * snapScale,
          height: it.height * snapScale,
        }));
        setSnapGuides(snapped.guides);
      } else {
        setSnapGuides([]);
      }
      return {
        ...active,
        currentItems: nextItems,
      };
    }

    if (active.kind === 'duplicate') {
      const stepX = active.sourceW + DUP_GAP_X;
      const stepY = active.sourceH + DUP_GAP_Y;
      let colsDelta = 0;
      let rowsDelta = 0;
      if (active.edge === 'e') colsDelta = Math.max(0, Math.round(dx / stepX));
      else if (active.edge === 'w') colsDelta = Math.min(0, Math.round(dx / stepX));
      else if (active.edge === 's') rowsDelta = Math.max(0, Math.round(dy / stepY));
      else if (active.edge === 'n') rowsDelta = Math.min(0, Math.round(dy / stepY));
      else {
        colsDelta = Math.round(dx / stepX);
        rowsDelta = Math.round(dy / stepY);
      }
      return { ...active, colsDelta, rowsDelta };
    }

    if (active.kind === 'move') {
      const movedPx = Math.hypot(clientX - active.startClientX, clientY - active.startClientY);
      const rawX = Math.max(0, Math.min(1 - active.width, active.startX + dx));
      const rawY = Math.max(0, Math.min(1 - active.height, active.startY + dy));
      // Only snap and show guide lines after an actual drag (>4px), never on a simple click/select.
      if (disableSnap || movedPx <= 4) {
        if (movedPx <= 4) setSnapGuides([]);
        return { ...active, currentX: rawX, currentY: rawY };
      }
      const siblings = page.items.filter((it) => it.id !== active.itemId);
      const snapped = computeSnapPosition(rawX, rawY, active.width, active.height, siblings);
      setSnapGuides(snapped.guides);
      return { ...active, currentX: snapped.x, currentY: snapped.y };
    }

    if (active.kind !== 'resize') {
      return active;
    }

    const siblings = page.items.filter((it) => it.id !== active.itemId);

    // Shift + corner on a filled photo crops the frame freely while keeping the photo stationary on paper.
    if (active.cropMode) {
      const anchorRight = active.startX + active.startW;
      const anchorBottom = active.startY + active.startH;

      let nextX = active.startX;
      let nextY = active.startY;
      let nextW = active.startW;
      let nextH = active.startH;

      if (active.corner === 'se' || active.corner === 'ne') {
        nextW = Math.max(MIN_ITEM_WIDTH, Math.min(1 - active.startX, active.startW + dx));
      } else {
        const clampedX = Math.max(0, Math.min(anchorRight - MIN_ITEM_WIDTH, active.startX + dx));
        nextX = clampedX;
        nextW = anchorRight - clampedX;
      }

      if (active.corner === 'se' || active.corner === 'sw') {
        nextH = Math.max(MIN_ITEM_HEIGHT, Math.min(1 - active.startY, active.startH + dy));
      } else {
        const clampedY = Math.max(0, Math.min(anchorBottom - MIN_ITEM_HEIGHT, active.startY + dy));
        nextY = clampedY;
        nextH = anchorBottom - clampedY;
      }

      let finalBounds = { x: nextX, y: nextY, width: nextW, height: nextH };
      if (!disableSnap) {
        const snapped = computeResizeSnap({
          corner: active.corner,
          rawBounds: finalBounds,
          targets: siblings,
          aspectLocked: false,
          minWidth: MIN_ITEM_WIDTH,
          minHeight: MIN_ITEM_HEIGHT,
        });
        finalBounds = snapped.bounds;
        setSnapGuides(snapped.guides);
      } else {
        setSnapGuides([]);
      }

      const anchored = computeAnchoredCropUpdate({
        oldBounds: {
          x: active.startX,
          y: active.startY,
          width: active.startW,
          height: active.startH,
        },
        newBounds: finalBounds,
        oldCrop: active.startCrop,
        photoAspect: active.photoAspect,
        rotation: active.rotation,
        fitMode: active.fitMode,
        pagePt,
      });

      return {
        ...active,
        currentX: anchored.bounds.x,
        currentY: anchored.bounds.y,
        currentW: anchored.bounds.width,
        currentH: anchored.bounds.height,
        currentCrop: anchored.crop,
      };
    }

    // Free non-proportional resize when aspectLocked === false
    if (!active.aspectLocked) {
      const anchorRight = active.startX + active.startW;
      const anchorBottom = active.startY + active.startH;
      let nextX = active.startX;
      let nextY = active.startY;
      let nextW = active.startW;
      let nextH = active.startH;

      if (active.corner === 'se' || active.corner === 'ne') {
        nextW = Math.max(MIN_ITEM_WIDTH, Math.min(1 - active.startX, active.startW + dx));
      } else {
        const clampedX = Math.max(0, Math.min(anchorRight - MIN_ITEM_WIDTH, active.startX + dx));
        nextX = clampedX;
        nextW = anchorRight - clampedX;
      }

      if (active.corner === 'se' || active.corner === 'sw') {
        nextH = Math.max(MIN_ITEM_HEIGHT, Math.min(1 - active.startY, active.startH + dy));
      } else {
        const clampedY = Math.max(0, Math.min(anchorBottom - MIN_ITEM_HEIGHT, active.startY + dy));
        nextY = clampedY;
        nextH = anchorBottom - clampedY;
      }

      const rawBounds = { x: nextX, y: nextY, width: nextW, height: nextH };
      if (!disableSnap) {
        const snapped = computeResizeSnap({
          corner: active.corner,
          rawBounds,
          targets: siblings,
          aspectLocked: false,
          minWidth: MIN_ITEM_WIDTH,
          minHeight: MIN_ITEM_HEIGHT,
        });
        setSnapGuides(snapped.guides);
        return {
          ...active,
          currentX: snapped.bounds.x,
          currentY: snapped.bounds.y,
          currentW: snapped.bounds.width,
          currentH: snapped.bounds.height,
        };
      }
      setSnapGuides([]);
      return {
        ...active,
        currentX: rawBounds.x,
        currentY: rawBounds.y,
        currentW: rawBounds.width,
        currentH: rawBounds.height,
      };
    }

    // Aspect-locked corner resize in normalized page coordinates
    const ratio = active.startH / active.startW;
    const anchorRight = active.startX + active.startW;
    const anchorBottom = active.startY + active.startH;

    let rawW = active.startW;
    if (active.corner === 'se' || active.corner === 'ne') {
      rawW = active.startW + dx;
    } else {
      rawW = active.startW - dx;
    }

    const minW = Math.max(MIN_ITEM_WIDTH, MIN_ITEM_HEIGHT / ratio);
    const maxWFromX =
      active.corner === 'se' || active.corner === 'ne'
        ? 1 - active.startX
        : anchorRight;
    const maxHFromY =
      active.corner === 'se' || active.corner === 'sw'
        ? 1 - active.startY
        : anchorBottom;
    const maxW = Math.min(maxWFromX, maxHFromY / ratio);

    const effectiveMinW = Math.min(minW, maxW);
    const nextW = Math.max(effectiveMinW, Math.min(maxW, rawW));
    const nextH = nextW * ratio;

    const nextX =
      active.corner === 'se' || active.corner === 'ne'
        ? active.startX
        : anchorRight - nextW;
    const nextY =
      active.corner === 'se' || active.corner === 'sw'
        ? active.startY
        : anchorBottom - nextH;

    const rawBounds = { x: nextX, y: nextY, width: nextW, height: nextH };
    if (!disableSnap) {
      const snapped = computeResizeSnap({
        corner: active.corner,
        rawBounds,
        targets: siblings,
        aspectLocked: true,
        aspectRatio: active.startW / active.startH,
        minWidth: MIN_ITEM_WIDTH,
        minHeight: MIN_ITEM_HEIGHT,
      });
      setSnapGuides(snapped.guides);
      return {
        ...active,
        currentX: snapped.bounds.x,
        currentY: snapped.bounds.y,
        currentW: snapped.bounds.width,
        currentH: snapped.bounds.height,
      };
    }

    setSnapGuides([]);
    return {
      ...active,
      currentX: rawBounds.x,
      currentY: rawBounds.y,
      currentW: rawBounds.width,
      currentH: rawBounds.height,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const active = dragRef.current;
    if (!active) return;

    if (active.kind === 'move') {
      const overPage = findDropPageId(event.clientX, event.clientY);
      setHoveredPage(overPage);
      if (overPage || event.altKey) {
        setSnapGuides([]);
      }
    }

    setDrag(computeUpdatedDrag(active, event.clientX, event.clientY, event.altKey));
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLElement>) => {
    const active = dragRef.current;
    if (!active) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const dropPageId =
      active.kind === 'move' ? findDropPageId(event.clientX, event.clientY) : null;
    const finalDrag = computeUpdatedDrag(active, event.clientX, event.clientY, event.altKey);

    setHoveredPage(null);
    setSnapGuides([]);
    setDrag(null);

    if (finalDrag.kind === 'group-move' || finalDrag.kind === 'group-resize') {
      const movedPx = Math.hypot(
        event.clientX - finalDrag.startClientX,
        event.clientY - finalDrag.startClientY,
      );
      if (finalDrag.kind === 'group-move' && movedPx <= 4) {
        // Let a single click inside the group bounding box select the item underneath (or clear if blank).
        const hitItemEl =
          typeof document.elementsFromPoint === 'function'
            ? document
                .elementsFromPoint(event.clientX, event.clientY)
                .find((el) => el instanceof HTMLElement && el.hasAttribute('data-item-id'))
            : null;
        const hitItemId = hitItemEl?.getAttribute('data-item-id');
        if (hitItemId) {
          onSelectItem(page.id, hitItemId, event.shiftKey);
        } else if (!event.shiftKey) {
          onClearSelection();
        }
        return;
      }
      if (onUpdateItemsBatch) {
        onUpdateItemsBatch(
          page.id,
          finalDrag.currentItems.map((it) => ({
            itemId: it.id,
            x: it.x,
            y: it.y,
            width: it.width,
            height: it.height,
          })),
        );
      }
      return;
    }

    if (finalDrag.kind === 'duplicate') {
      if (
        onDuplicateFrame &&
        (finalDrag.colsDelta !== 0 || finalDrag.rowsDelta !== 0)
      ) {
        onDuplicateFrame(page.id, finalDrag.itemId, finalDrag.colsDelta, finalDrag.rowsDelta);
      }
      return;
    }

    if (finalDrag.kind === 'move') {
      if (dropPageId && onMoveItemToPage) {
        onMoveItemToPage(page.id, finalDrag.itemId, dropPageId);
        return;
      }
      if (finalDrag.currentX !== finalDrag.startX || finalDrag.currentY !== finalDrag.startY) {
        onMoveItem(page.id, finalDrag.itemId, finalDrag.currentX, finalDrag.currentY);
      }
    } else if (
      finalDrag.kind === 'resize' &&
      (finalDrag.currentX !== finalDrag.startX ||
        finalDrag.currentY !== finalDrag.startY ||
        finalDrag.currentW !== finalDrag.startW ||
        finalDrag.currentH !== finalDrag.startH)
    ) {
      onResizeItem(
        page.id,
        finalDrag.itemId,
        {
          x: finalDrag.currentX,
          y: finalDrag.currentY,
          width: finalDrag.currentW,
          height: finalDrag.currentH,
        },
        finalDrag.cropMode && finalDrag.currentCrop
          ? {
              fitMode: finalDrag.fitMode,
              crop: finalDrag.currentCrop,
            }
          : undefined,
      );
    }
  };

  const paperZoomStyle: CSSProperties =
    zoom === 'fit'
      ? { aspectRatio }
      : {
          aspectRatio,
          inlineSize: `calc(${orientation === 'portrait' ? '210mm' : '297mm'} * ${zoom})`,
          maxInlineSize: 'none',
        };

  return (
    <div className="sheet-stage">
      <div
        ref={paperRef}
        className={[
          'sheet-paper',
          'plain-sheet-paper',
          orientation === 'landscape' ? 'is-landscape' : '',
          zoom !== 'fit' ? 'is-zoomed' : '',
          !showGridOverlay ? 'is-grid-hidden' : '',
          isExternalDragOver ? 'is-drag-over' : '',
          activeTool === 'delete' ? 'is-delete-mode' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={paperZoomStyle}
        onPointerDown={(e) => {
          if (activeTool !== 'select' || !onSelectManyItems) return;
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          if (e.target !== e.currentTarget) return;
          const rect = paperRef.current?.getBoundingClientRect();
          if (!rect || rect.width <= 0 || rect.height <= 0) return;
          const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
          e.currentTarget.setPointerCapture(e.pointerId);
          setMarqueeState({ startX: nx, startY: ny, currX: nx, currY: ny });
        }}
        onPointerMove={(e) => {
          const active = marqueeRef.current;
          const rect = paperRef.current?.getBoundingClientRect();
          if (!active || !rect || rect.width <= 0 || rect.height <= 0) return;
          const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
          setMarqueeState({ ...active, currX: nx, currY: ny });
        }}
        onPointerUp={(e) => {
          const active = marqueeRef.current;
          if (!active) return;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          setMarqueeState(null);
          const minX = Math.min(active.startX, active.currX);
          const maxX = Math.max(active.startX, active.currX);
          const minY = Math.min(active.startY, active.currY);
          const maxY = Math.max(active.startY, active.currY);
          if (maxX - minX < 0.01 && maxY - minY < 0.01) {
            onClearSelection();
            return;
          }
          const hitIds = page.items
            .filter((it) => {
              if (!showGridOverlay && !it.photoId && it.isFrame) return false;
              return !(
                it.x + it.width < minX ||
                it.x > maxX ||
                it.y + it.height < minY ||
                it.y > maxY
              );
            })
            .map((it) => it.id);
          onSelectManyItems?.(hitIds);
        }}
        onPointerCancel={() => {
          setMarqueeState(null);
        }}
        onContextMenu={(e) => {
          if (!onContextMenuBlank) return;
          e.preventDefault();
          onContextMenuBlank(e);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!isExternalDragOver) setIsExternalDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsExternalDragOver(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsExternalDragOver(false);
          const files = Array.from(e.dataTransfer.files).filter(
            (f) => f.type.startsWith('image/') || !f.type,
          );
          if (files.length === 0) return;

          const rect = paperRef.current?.getBoundingClientRect();
          const dropPoint =
            rect && rect.width > 0 && rect.height > 0
              ? {
                  x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
                  y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
                }
              : undefined;
          onDropFilesToPlainPage(page.id, files, dropPoint);
        }}
      >
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/*"
          multiple
          className="visually-hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onDropFilesToPlainPage(page.id, Array.from(e.target.files));
              e.target.value = '';
            }
          }}
        />

        <input
          ref={frameInputRef}
          type="file"
          accept="image/*"
          multiple
          className="visually-hidden"
          onChange={(e) => {
            const targetId = pendingFrameIdRef.current;
            if (targetId && onFillFrame && e.target.files && e.target.files.length > 0) {
              onFillFrame(page.id, targetId, Array.from(e.target.files));
            }
            pendingFrameIdRef.current = null;
            e.target.value = '';
          }}
        />

        {sortedItems.length === 0 && (
          <button
            type="button"
            className="plain-sheet-empty"
            onClick={() => {
              if (activeTool === 'select') {
                uploadInputRef.current?.click();
              }
            }}
          >
            <ImagePlus size={22} aria-hidden="true" />
            <span>Drop non-9:16 photos here or click to place on this freeform sheet</span>
          </button>
        )}

        <div className="plain-items-layer">
          {sortedItems.map((item) => {
            const isEmptyFrame = !item.photoId;
            const url = item.photoId ? photoUrls[item.photoId] : undefined;
            const photoMeta = item.photoId ? photos?.[item.photoId] : undefined;
            const isPrimarySelected =
              selection?.kind === 'plain-item' &&
              selection.pageId === page.id &&
              selection.itemId === item.id;
            const isMultiSelected = multiSelection.some(
              (sel) =>
                sel?.kind === 'plain-item' &&
                sel.pageId === page.id &&
                sel.itemId === item.id,
            );
            const isSelected = isPrimarySelected || isMultiSelected;

            const groupPreview =
              dragState && (dragState.kind === 'group-move' || dragState.kind === 'group-resize')
                ? dragState.currentItems.find((it) => it.id === item.id)
                : undefined;
            const isActiveDrag = dragState && 'itemId' in dragState && dragState.itemId === item.id;
            const x = groupPreview
              ? groupPreview.x
              : isActiveDrag && dragState.kind !== 'duplicate'
                ? dragState.currentX
                : item.x;
            const y = groupPreview
              ? groupPreview.y
              : isActiveDrag && dragState.kind !== 'duplicate'
                ? dragState.currentY
                : item.y;
            const w = groupPreview
              ? groupPreview.width
              : isActiveDrag && dragState.kind === 'resize'
                ? dragState.currentW
                : item.width;
            const h = groupPreview
              ? groupPreview.height
              : isActiveDrag && dragState.kind === 'resize'
                ? dragState.currentH
                : item.height;
            const activeCrop =
              isActiveDrag && dragState.kind === 'resize' && dragState.cropMode
                ? dragState.currentCrop
                : item.crop;

            return (
              <div
                key={item.id}
                data-item-id={item.id}
                className={[
                  'plain-item',
                  isEmptyFrame ? 'is-empty-frame' : '',
                  item.locked ? 'is-locked' : '',
                  isSelected ? 'is-selected' : '',
                  isActiveDrag && dragState.kind === 'move' ? 'is-dragging' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{
                  left: `${x * 100}%`,
                  top: `${y * 100}%`,
                  width: `${w * 100}%`,
                  height: `${h * 100}%`,
                  zIndex: isActiveDrag && dragState.kind === 'move' ? 999 : item.zIndex,
                  ...getItemStyleVars(item, pagePt.width),
                }}
                onPointerDown={(e) => {
                  if (activeTool === 'delete') {
                    e.stopPropagation();
                    if (!item.locked && onDeleteItem) {
                      onDeleteItem(page.id, item.id);
                    }
                    return;
                  }
                  startMove(e, item);
                }}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onContextMenu={(e) => {
                  if (!onContextMenuItem) return;
                  e.preventDefault();
                  e.stopPropagation();
                  onContextMenuItem(e, item);
                }}
                onDragOver={(e) => {
                  if (!onFillFrame || item.locked) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'copy';
                }}
                onDrop={(e) => {
                  if (!onFillFrame || item.locked) return;
                  const files = Array.from(e.dataTransfer.files).filter(
                    (f) => f.type.startsWith('image/') || !f.type,
                  );
                  if (files.length === 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setIsExternalDragOver(false);
                  onFillFrame(page.id, item.id, files);
                }}
              >
                <div
                  role="button"
                  tabIndex={activeTool === 'select' ? 0 : -1}
                  aria-pressed={isSelected}
                  aria-label={
                    isEmptyFrame
                      ? `Empty ${item.frameRatio ?? ''} frame${item.locked ? ', locked' : ''}`
                      : photoMeta
                        ? `Freeform photo ${photoMeta.name}${item.locked ? ', locked' : ''}`
                        : `Freeform photo${item.locked ? ', locked' : ''}`
                  }
                  className="plain-item-media"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeTool !== 'select' || e.shiftKey) return;
                    if (isEmptyFrame && isSelected && !item.locked && onFillFrame) {
                      pendingFrameIdRef.current = item.id;
                      frameInputRef.current?.click();
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (!isEmptyFrame && activeTool === 'select' && onCommitCrop) {
                      setCropItemId(item.id);
                    }
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && activeTool === 'select') {
                      e.preventDefault();
                      onSelectItem(page.id, item.id, e.shiftKey);
                    }
                  }}
                >
                  {url ? (
                    <img
                      src={url}
                      alt={photoMeta?.name ?? 'Freeform print photo'}
                      draggable={false}
                      className="sheet-slot-img"
                      style={getPlainImgStyle(item.rotation, item.fitMode, item, activeCrop)}
                    />
                  ) : (
                    <span className="plain-frame-placeholder" aria-hidden="true">
                      <ImagePlus size={16} />
                      <span>{item.frameRatio ?? 'Frame'}</span>
                    </span>
                  )}
                </div>

                {item.locked && (
                  <span className="item-lock-badge" title="Locked" aria-label="Locked">
                    <Lock size={11} aria-hidden="true" />
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Dedicated top-layer selection outlines & handles so overlapping layers never clip them. */}
        {activeTool === 'select' && (
          <div className="selection-overlay-layer" aria-hidden="true">
            {sortedItems.map((item) => {
              const isPrimarySelected =
                selection?.kind === 'plain-item' &&
                selection.pageId === page.id &&
                selection.itemId === item.id;
              const isMultiSelected = multiSelection.some(
                (sel) =>
                  sel?.kind === 'plain-item' &&
                  sel.pageId === page.id &&
                  sel.itemId === item.id,
              );
              if (!isPrimarySelected && !isMultiSelected) return null;
              if (!showGridOverlay && !item.photoId && item.isFrame) return null;

              const groupPreview =
                dragState && (dragState.kind === 'group-move' || dragState.kind === 'group-resize')
                  ? dragState.currentItems.find((it) => it.id === item.id)
                  : undefined;
              const isActiveDrag = dragState && 'itemId' in dragState && dragState.itemId === item.id;
              const x = groupPreview
                ? groupPreview.x
                : isActiveDrag && dragState.kind !== 'duplicate'
                  ? dragState.currentX
                  : item.x;
              const y = groupPreview
                ? groupPreview.y
                : isActiveDrag && dragState.kind !== 'duplicate'
                  ? dragState.currentY
                  : item.y;
              const w = groupPreview
                ? groupPreview.width
                : isActiveDrag && dragState.kind === 'resize'
                  ? dragState.currentW
                  : item.width;
              const h = groupPreview
                ? groupPreview.height
                : isActiveDrag && dragState.kind === 'resize'
                  ? dragState.currentH
                  : item.height;
              const isEmptyFrame = !item.photoId;
              const activeCrop =
                isActiveDrag && dragState.kind === 'resize' && dragState.cropMode
                  ? dragState.currentCrop
                  : item.crop;
              const photoMeta = item.photoId ? photos?.[item.photoId] : undefined;
              const selRect = getVisiblePhotoSelectionRect(
                { x, y, width: w, height: h },
                {
                  hasPhoto: !isEmptyFrame,
                  photoAspect: photoMeta?.aspectRatio,
                  rotation: item.rotation,
                  fitMode: item.fitMode,
                  crop: activeCrop,
                  borderWidthPt: item.borderWidthPt,
                },
                pagePt,
              );

              return (
                <div
                  key={`sel-${item.id}`}
                  className="selection-outline-box"
                  style={{
                    left: `${selRect.x * 100}%`,
                    top: `${selRect.y * 100}%`,
                    width: `${selRect.width * 100}%`,
                    height: `${selRect.height * 100}%`,
                  }}
                >
                  {isPrimarySelected && !groupBounds && !item.locked && (
                    <>
                      {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                        <button
                          key={corner}
                          type="button"
                          className={`plain-resize-handle is-${corner}`}
                          aria-label={
                            isEmptyFrame
                              ? `Resize from ${corner} corner (Shift+drag to duplicate grid)`
                              : `Resize from ${corner} corner (Shift+drag to crop)`
                          }
                          title={
                            isEmptyFrame
                              ? 'Drag to resize · Shift+drag to duplicate grid'
                              : 'Drag to resize · Shift+drag to crop'
                          }
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => startResize(e, item, corner)}
                          onPointerMove={(e) => {
                            e.stopPropagation();
                            handlePointerMove(e);
                          }}
                          onPointerUp={(e) => {
                            e.stopPropagation();
                            handlePointerEnd(e);
                          }}
                          onPointerCancel={(e) => {
                            e.stopPropagation();
                            handlePointerEnd(e);
                          }}
                        />
                      ))}
                      {onDuplicateFrame &&
                        (['n', 'e', 's', 'w'] as const).map((edge) => (
                          <button
                            key={edge}
                            type="button"
                            className={`plain-dup-handle is-${edge}`}
                            aria-label={`Drag ${edge} edge to duplicate frame`}
                            title="Drag edge to duplicate frame strip"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => startDuplicate(e, item, edge)}
                            onPointerMove={(e) => {
                              e.stopPropagation();
                              handlePointerMove(e);
                            }}
                            onPointerUp={(e) => {
                              e.stopPropagation();
                              handlePointerEnd(e);
                            }}
                            onPointerCancel={(e) => {
                              e.stopPropagation();
                              handlePointerEnd(e);
                            }}
                          />
                        ))}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {dragState?.kind === 'duplicate' &&
          (() => {
            const ghosts: Array<{ x: number; y: number; key: string }> = [];
            const stepX = dragState.sourceW + DUP_GAP_X;
            const stepY = dragState.sourceH + DUP_GAP_Y;
            const cMin = Math.min(0, dragState.colsDelta);
            const cMax = Math.max(0, dragState.colsDelta);
            const rMin = Math.min(0, dragState.rowsDelta);
            const rMax = Math.max(0, dragState.rowsDelta);
            for (let r = rMin; r <= rMax; r += 1) {
              for (let c = cMin; c <= cMax; c += 1) {
                if (r === 0 && c === 0) continue;
                const gx = dragState.sourceX + c * stepX;
                const gy = dragState.sourceY + r * stepY;
                if (
                  gx < -1e-4 ||
                  gy < -1e-4 ||
                  gx + dragState.sourceW > 1 + 1e-4 ||
                  gy + dragState.sourceH > 1 + 1e-4
                ) {
                  continue;
                }
                ghosts.push({ x: gx, y: gy, key: `${r}-${c}` });
              }
            }
            return ghosts.map((g) => (
              <div
                key={g.key}
                className="plain-dup-ghost"
                style={{
                  left: `${g.x * 100}%`,
                  top: `${g.y * 100}%`,
                  width: `${dragState.sourceW * 100}%`,
                  height: `${dragState.sourceH * 100}%`,
                }}
              />
            ));
          })()}

        {cropItemId &&
          (onCommitCrop || onCommitCropWithBounds) &&
          (() => {
            const target = page.items.find((it) => it.id === cropItemId);
            const url = target ? photoUrls[target.photoId] : undefined;
            if (!target || !url) return null;
            const photoMeta = photos?.[target.photoId];
            return (
              <CropOverlay
                src={url}
                alt={photoMeta?.name ?? 'Photo crop'}
                frameRect={{ x: target.x, y: target.y, width: target.width, height: target.height }}
                rotation={target.rotation}
                fitMode={target.fitMode}
                initialCrop={target.crop}
                canDetach={!target.locked && Boolean(onDetachFromFrame)}
                locked={Boolean(target.locked)}
                flipX={Boolean(target.flipX)}
                flipY={Boolean(target.flipY)}
                photoAspect={photoMeta?.aspectRatio ?? 1}
                pagePt={pagePt}
                snapTargets={page.items.filter((it) => it.id !== target.id)}
                onDetach={(dropOffset) => {
                  onDetachFromFrame?.(page.id, target.id, dropOffset);
                  setCropItemId(null);
                }}
                onCommit={(crop) => {
                  onCommitCrop?.({ kind: 'plain-item', pageId: page.id, itemId: target.id }, crop);
                  setCropItemId(null);
                }}
                onCommitWithBounds={
                  onCommitCropWithBounds
                    ? (bounds, crop) => {
                        onCommitCropWithBounds(page.id, target.id, bounds, crop);
                        setCropItemId(null);
                      }
                    : undefined
                }
                onCancel={() => setCropItemId(null)}
              />
            );
          })()}

        {snapGuides.map((guide, idx) => (
          <div
            key={`${guide.axis}-${idx}`}
            className={`snap-guide-line is-${guide.axis}`}
            style={
              guide.axis === 'x'
                ? { left: `${guide.pos * 100}%` }
                : { top: `${guide.pos * 100}%` }
            }
            aria-hidden="true"
          />
        ))}

        {groupBounds && activeTool === 'select' && (
          (() => {
            const liveItems =
              dragState && (dragState.kind === 'group-move' || dragState.kind === 'group-resize')
                ? dragState.currentItems
                : groupItems;
            const minX = Math.min(...liveItems.map((it) => it.x));
            const minY = Math.min(...liveItems.map((it) => it.y));
            const maxX = Math.max(...liveItems.map((it) => it.x + it.width));
            const maxY = Math.max(...liveItems.map((it) => it.y + it.height));
            return (
              <div
                className="plain-group-box"
                style={{
                  left: `${minX * 100}%`,
                  top: `${minY * 100}%`,
                  width: `${(maxX - minX) * 100}%`,
                  height: `${(maxY - minY) * 100}%`,
                }}
                onPointerDown={(e) => startGroupAction(e, 'group-move')}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onClick={(e) => {
                  if (!groupHasLocked) return;
                  e.stopPropagation();
                  const hitItemEl =
                    typeof document.elementsFromPoint === 'function'
                      ? document
                          .elementsFromPoint(e.clientX, e.clientY)
                          .find((el) => el instanceof HTMLElement && el.hasAttribute('data-item-id'))
                      : null;
                  const hitItemId = hitItemEl?.getAttribute('data-item-id');
                  if (hitItemId) {
                    onSelectItem(page.id, hitItemId, e.shiftKey);
                  } else if (!e.shiftKey) {
                    onClearSelection();
                  }
                }}
                onContextMenu={(e) => {
                  if (!onContextMenuGroup) return;
                  e.preventDefault();
                  e.stopPropagation();
                  onContextMenuGroup(e);
                }}
              >
                {!groupHasLocked &&
                  (['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                    <button
                      key={corner}
                      type="button"
                      className={`plain-resize-handle is-${corner}`}
                      aria-label={`Scale selected group from ${corner} corner`}
                      title="Drag to scale selected group together"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => startGroupAction(e, 'group-resize', corner)}
                      onPointerMove={(e) => {
                        e.stopPropagation();
                        handlePointerMove(e);
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        handlePointerEnd(e);
                      }}
                      onPointerCancel={(e) => {
                        e.stopPropagation();
                        handlePointerEnd(e);
                      }}
                    />
                  ))}
              </div>
            );
          })()
        )}

        {marquee && (
          <div
            className="marquee-selection-box"
            style={{
              left: `${Math.min(marquee.startX, marquee.currX) * 100}%`,
              top: `${Math.min(marquee.startY, marquee.currY) * 100}%`,
              width: `${Math.abs(marquee.currX - marquee.startX) * 100}%`,
              height: `${Math.abs(marquee.currY - marquee.startY) * 100}%`,
            }}
            aria-hidden="true"
          />
        )}

        {children}
      </div>
    </div>
  );
}
