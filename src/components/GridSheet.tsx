import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ImagePlus, LayoutGrid, Lock, Square } from 'lucide-react';
import {
  computeSnapPosition,
  computeZinePageCount,
  getPagePt,
  getVisiblePhotoSelectionRect,
  getZinePageItems,
  getZineSubGrid,
  type SnapGuide,
  type SnapRect,
} from '../engine';
import {
  A4_LANDSCAPE_PT,
  type ActiveTool,
  type FreeformItem,
  type GridPage,
  type GridSlotItem,
  type ItemVisualStyle,
  type Orientation,
  type PhotoAsset,
  type PhotoCrop,
  type SelectionTarget,
  type ZinePage,
  type ZinePhotosPerPage,
} from '../types/project';
import { CropOverlay } from './CropOverlay';
import type { CanvasZoom } from './ExportBar';

function getItemStyleVars(style: ItemVisualStyle | undefined, pageWidthPt: number): CSSProperties {
  const bw = style?.borderWidthPt ?? 0;
  const shape = style?.clipShape ?? 'rect';
  const radius =
    shape === 'circle'
      ? '50%'
      : shape === 'pill'
        ? '9999px'
        : shape === 'rounded'
          ? `calc(${style?.cornerRadiusPt ?? 12} / ${pageWidthPt} * 100cqw)`
          : '0px';
  return {
    ['--item-border-w' as string]: `calc(${bw} / ${pageWidthPt} * 100cqw)`,
    ['--item-border-color' as string]: style?.borderColor ?? '#FFFFFF',
    ['--item-radius' as string]: radius,
  };
}

function getSlotImgStyle(item: GridSlotItem | FreeformItem): CSSProperties {
  const isQuarterTurn = item.rotation === 90 || item.rotation === 270;
  const scale = item.crop?.scale ?? 1;
  const sx = scale * (item.flipX ? -1 : 1);
  const sy = scale * (item.flipY ? -1 : 1);
  const opacity =
    item.opacity !== undefined ? Math.max(0.05, Math.min(1, item.opacity)) : 1;

  return {
    left: `calc(50% + ${(item.crop?.offsetX ?? 0) * 100}%)`,
    top: `calc(50% + ${(item.crop?.offsetY ?? 0) * 100}%)`,
    width: isQuarterTurn ? '100cqh' : '100%',
    height: isQuarterTurn ? '100cqw' : '100%',
    transform: `translate(-50%, -50%) scale(${sx}, ${sy}) rotate(${item.rotation}deg)`,
    objectFit: item.fitMode,
    opacity,
  };
}

function RotatedSlotImage({
  item,
  src,
  alt,
}: {
  item: GridSlotItem;
  src: string;
  alt: string;
}) {
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className="sheet-slot-img"
      style={getSlotImgStyle(item)}
    />
  );
}

export type GridCropTarget =
  | { kind: 'grid-slot'; slotIndex: number }
  | { kind: 'plain-item'; itemId: string }
  | null;

export interface GridSheetProps {
  page: GridPage;
  orientation: Orientation;
  zoom?: CanvasZoom;
  showCutGuides: boolean;
  showGridOverlay?: boolean;
  photoUrls: Record<string, string>;
  photos?: Record<string, PhotoAsset>;
  selection: SelectionTarget;
  multiSelection?: SelectionTarget[];
  activeTool: ActiveTool;
  cropTarget?: GridCropTarget;
  onCropTargetChange?: (target: GridCropTarget) => void;
  onInteractionBusyChange?: (busy: boolean) => void;
  onSelectOrSwapSlot: (pageId: string, slotIndex: number, additive?: boolean) => void;
  onSelectExtraItem?: (pageId: string, itemId: string, additive?: boolean) => void;
  onAltSwapTarget?: (
    target:
      | { kind: 'grid-slot'; pageId: string; slotIndex: number }
      | { kind: 'plain-item'; pageId: string; itemId: string },
  ) => void;
  onSelectManyTargets?: (targets: SelectionTarget[]) => void;
  onClearSelection?: () => void;
  onDeleteTarget?: (target: Exclude<SelectionTarget, null>) => void;
  onMoveExtraItem?: (pageId: string, itemId: string, x: number, y: number) => void;
  onSnapExtraToSlot?: (pageId: string, itemId: string, slotIndex: number) => void;
  onDetachFromSlot?: (
    pageId: string,
    slotIndex: number,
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
  onUploadToSlot: (pageId: string, slotIndex: number, files: File[]) => void;
  onContextMenuSlot?: (event: React.MouseEvent, slotIndex: number) => void;
  onContextMenuExtra?: (event: React.MouseEvent, item: FreeformItem) => void;
  onContextMenuBlank?: (event: React.MouseEvent) => void;
  children?: ReactNode;
}

export function GridSheet({
  page,
  orientation,
  zoom = 'fit',
  showCutGuides,
  showGridOverlay = true,
  photoUrls,
  photos,
  selection,
  multiSelection = [],
  activeTool,
  cropTarget: controlledCropTarget,
  onCropTargetChange,
  onInteractionBusyChange,
  onSelectOrSwapSlot,
  onSelectExtraItem,
  onAltSwapTarget,
  onSelectManyTargets,
  onClearSelection,
  onDeleteTarget,
  onMoveExtraItem,
  onSnapExtraToSlot,
  onDetachFromSlot,
  onCommitCrop,
  onCommitCropWithBounds,
  onUploadToSlot,
  onContextMenuSlot,
  onContextMenuExtra,
  onContextMenuBlank,
  children,
}: GridSheetProps) {
  const paperRef = useRef<HTMLDivElement>(null);
  const slotInputRef = useRef<HTMLInputElement>(null);
  const pendingSlotRef = useRef<number | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);
  const [snapHoverSlot, setSnapHoverSlot] = useState<number | null>(null);
  const [alignGuides, setAlignGuides] = useState<SnapGuide[]>([]);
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
    moved: boolean;
    startedOnBlank: boolean;
  } | null>(null);
  const [internalCropTarget, setInternalCropTarget] = useState<GridCropTarget>(null);

  const cropTarget =
    controlledCropTarget !== undefined ? controlledCropTarget : internalCropTarget;
  const setCropTarget = (next: GridCropTarget) => {
    if (onCropTargetChange) {
      onCropTargetChange(next);
    } else {
      setInternalCropTarget(next);
    }
  };

  const extraDragRef = useRef<{
    itemId: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    width: number;
    height: number;
    currentX: number;
    currentY: number;
  } | null>(null);
  const [extraDragState, setExtraDragState] = useState<{
    itemId: string;
    x: number;
    y: number;
  } | null>(null);

  const pagePt = getPagePt(orientation);
  const isSwapArmed = selection?.kind === 'grid-slot';
  const aspectRatio = orientation === 'portrait' ? '210 / 297' : '297 / 210';

  const findEmptySlotUnderPointer = (clientX: number, clientY: number): number | null => {
    // When Show Grid is off, disable grid hit-testing and snap behavior completely.
    if (!showGridOverlay) return null;
    const rect = paperRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const relX = (clientX - rect.left) / rect.width;
    const relY = (clientY - rect.top) / rect.height;
    if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;
    const col = Math.min(page.cols - 1, Math.floor(relX * page.cols));
    const row = Math.min(page.rows - 1, Math.floor(relY * page.rows));
    const idx = row * page.cols + col;
    return page.slots[idx] === null ? idx : null;
  };

  const startExtraDrag = (e: React.PointerEvent<HTMLDivElement>, item: FreeformItem) => {
    if (activeTool !== 'select' || !onMoveExtraItem) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    // Handle Shift+click toggle directly without starting a drag.
    if (e.shiftKey) {
      onSelectExtraItem?.(page.id, item.id, true);
      return;
    }
    const isAlreadyPrimarySelected =
      selection?.kind === 'plain-item' &&
      selection.pageId === page.id &&
      selection.itemId === item.id;
    if (e.altKey && selection && !isAlreadyPrimarySelected && onAltSwapTarget) {
      onAltSwapTarget({ kind: 'plain-item', pageId: page.id, itemId: item.id });
      return;
    }
    onSelectExtraItem?.(page.id, item.id, false);
    if (item.locked) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    extraDragRef.current = {
      itemId: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: item.x,
      startY: item.y,
      width: item.width,
      height: item.height,
      currentX: item.x,
      currentY: item.y,
    };
    setExtraDragState({ itemId: item.id, x: item.x, y: item.y });
    onInteractionBusyChange?.(true);
  };

  const moveExtraDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const active = extraDragRef.current;
    const rect = paperRef.current?.getBoundingClientRect();
    if (!active || !rect || rect.width <= 0 || rect.height <= 0) return;
    const dx = (e.clientX - active.startClientX) / rect.width;
    const dy = (e.clientY - active.startClientY) / rect.height;
    const movedPx = Math.hypot(e.clientX - active.startClientX, e.clientY - active.startClientY);
    const rawX = Math.max(0, Math.min(1 - active.width, active.startX + dx));
    const rawY = Math.max(0, Math.min(1 - active.height, active.startY + dy));
    let x = rawX;
    let y = rawY;
    // Only snap and show guide lines after an actual drag (>4px), never on a simple click/select.
    if (e.altKey || movedPx <= 4) {
      setAlignGuides([]);
    } else {
      const targets: SnapRect[] = [];
      for (const other of page.extraItems ?? []) {
        if (other.id !== active.itemId) targets.push(other);
      }
      // Also align against occupied grid cells on the same sheet.
      for (let i = 0; i < page.slots.length; i += 1) {
        if (page.slots[i] !== null) {
          targets.push({
            x: (i % page.cols) / page.cols,
            y: Math.floor(i / page.cols) / page.rows,
            width: 1 / page.cols,
            height: 1 / page.rows,
          });
        }
      }
      const snapped = computeSnapPosition(rawX, rawY, active.width, active.height, targets);
      x = snapped.x;
      y = snapped.y;
      setAlignGuides(snapped.guides);
    }
    active.currentX = x;
    active.currentY = y;
    setExtraDragState({ itemId: active.itemId, x, y });
    setSnapHoverSlot(onSnapExtraToSlot ? findEmptySlotUnderPointer(e.clientX, e.clientY) : null);
  };

  const endExtraDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const active = extraDragRef.current;
    if (!active) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const snapSlot = onSnapExtraToSlot ? findEmptySlotUnderPointer(e.clientX, e.clientY) : null;
    extraDragRef.current = null;
    setExtraDragState(null);
    setSnapHoverSlot(null);
    setAlignGuides([]);
    onInteractionBusyChange?.(false);

    if (snapSlot !== null && onSnapExtraToSlot) {
      onSnapExtraToSlot(page.id, active.itemId, snapSlot);
      return;
    }
    if (active.currentX !== active.startX || active.currentY !== active.startY) {
      onMoveExtraItem?.(page.id, active.itemId, active.currentX, active.currentY);
    }
  };

  const handleSlotClick = (
    slotIndex: number,
    slot: GridSlotItem | null,
    additive = false,
  ) => {
    if (activeTool === 'delete') {
      if (slot && onDeleteTarget) {
        onDeleteTarget({ kind: 'grid-slot', pageId: page.id, slotIndex });
      }
      return;
    }
    if (activeTool !== 'select') return;

    // Filled photos stay clickable even when the grid overlay is hidden;
    // only empty-slot actions depend on a visible grid.
    if (slot === null) {
      if (!showGridOverlay) {
        onClearSelection?.();
        return;
      }
      if (!isSwapArmed && !additive) {
        pendingSlotRef.current = slotIndex;
        slotInputRef.current?.click();
        return;
      }
    }

    onSelectOrSwapSlot(page.id, slotIndex, additive);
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
          orientation === 'landscape' ? 'is-landscape' : '',
          zoom !== 'fit' ? 'is-zoomed' : '',
          !showGridOverlay ? 'is-grid-hidden' : '',
          activeTool === 'delete' ? 'is-delete-mode' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={paperZoomStyle}
        onPointerDown={(e) => {
          if (activeTool !== 'select' || (!onSelectManyTargets && !onClearSelection)) return;
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          const targetEl = e.target as HTMLElement | null;
          if (
            targetEl?.closest('.grid-extra-item') ||
            targetEl?.closest('.crop-overlay-backdrop') ||
            targetEl?.closest('.floating-selection-bar')
          ) {
            return;
          }
          const rect = paperRef.current?.getBoundingClientRect();
          if (!rect || rect.width <= 0 || rect.height <= 0) return;
          const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
          // Only treat clicks on paper/unused area as blank so normal slot clicks aren't cleared before onClick fires.
          const startedOnBlank =
            targetEl === e.currentTarget ||
            targetEl?.classList.contains('grid-sheet-slots') ||
            Boolean(targetEl?.closest('.grid-slot.is-empty.is-unused-row')) ||
            Boolean(!showGridOverlay && targetEl?.closest('.grid-slot.is-empty'));
          marqueeRef.current = {
            startX: nx,
            startY: ny,
            currX: nx,
            currY: ny,
            moved: false,
            startedOnBlank,
          };
        }}
        onPointerMove={(e) => {
          const active = marqueeRef.current;
          const rect = paperRef.current?.getBoundingClientRect();
          if (!active || !rect || rect.width <= 0 || rect.height <= 0) return;
          const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
          const moved =
            active.moved ||
            Math.abs(nx - active.startX) > 0.015 ||
            Math.abs(ny - active.startY) > 0.015;
          const next = { ...active, currX: nx, currY: ny, moved };
          marqueeRef.current = next;
          if (moved) {
            if (!active.moved) onInteractionBusyChange?.(true);
            setMarquee({ startX: next.startX, startY: next.startY, currX: nx, currY: ny });
          }
        }}
        onPointerUp={(e) => {
          const active = marqueeRef.current;
          marqueeRef.current = null;
          setMarquee(null);
          if (active?.moved) {
            onInteractionBusyChange?.(false);
          }
          if (!active) return;
          if (!active.moved) {
            if (active.startedOnBlank && !e.shiftKey) {
              onClearSelection?.();
            }
            return;
          }
          if (!onSelectManyTargets) return;
          const minX = Math.min(active.startX, active.currX);
          const maxX = Math.max(active.startX, active.currX);
          const minY = Math.min(active.startY, active.currY);
          const maxY = Math.max(active.startY, active.currY);

          const hits: SelectionTarget[] = [];
          for (let i = 0; i < page.slots.length; i += 1) {
            if (!page.slots[i]) continue;
            const sx = (i % page.cols) / page.cols;
            const sy = Math.floor(i / page.cols) / page.rows;
            const sw = 1 / page.cols;
            const sh = 1 / page.rows;
            if (!(sx + sw < minX || sx > maxX || sy + sh < minY || sy > maxY)) {
              hits.push({ kind: 'grid-slot', pageId: page.id, slotIndex: i });
            }
          }
          for (const extra of page.extraItems ?? []) {
            if (
              !(
                extra.x + extra.width < minX ||
                extra.x > maxX ||
                extra.y + extra.height < minY ||
                extra.y > maxY
              )
            ) {
              hits.push({ kind: 'plain-item', pageId: page.id, itemId: extra.id });
            }
          }
          if (hits.length > 0) {
            onSelectManyTargets(hits);
          } else {
            onClearSelection?.();
          }
        }}
        onPointerCancel={() => {
          if (marqueeRef.current?.moved) {
            onInteractionBusyChange?.(false);
          }
          marqueeRef.current = null;
          setMarquee(null);
        }}
        onContextMenu={(e) => {
          if (!onContextMenuBlank) return;
          e.preventDefault();
          onContextMenuBlank(e);
        }}
      >
        <input
          ref={slotInputRef}
          type="file"
          accept="image/*"
          multiple
          className="visually-hidden"
          onChange={(e) => {
            const targetSlot = pendingSlotRef.current;
            if (targetSlot !== null && e.target.files && e.target.files.length > 0) {
              onUploadToSlot(page.id, targetSlot, Array.from(e.target.files));
            }
            pendingSlotRef.current = null;
            e.target.value = '';
          }}
        />

        <div
          className="grid-sheet-slots"
          style={{
            gridTemplateColumns: `repeat(${page.cols}, 1fr)`,
            gridTemplateRows: `repeat(${page.rows}, 1fr)`,
          }}
        >
          {(() => {
            let lastFilledIndex = -1;
            for (let i = 0; i < page.slots.length; i += 1) {
              if (page.slots[i] !== null) lastFilledIndex = i;
            }
            const hasExtras = Boolean(page.extraItems && page.extraItems.length > 0);
            // If the page is a completely empty grid page, all frames exist and should be visible.
            // If the page has photos, only show grid frames for rows that actually contain grid photos.
            const isEmptyGridPage = lastFilledIndex === -1 && !hasExtras;
            const usedRows = lastFilledIndex === -1 ? 0 : Math.floor(lastFilledIndex / page.cols) + 1;
            return page.slots.map((slot, slotIndex) => {
              const row = Math.floor(slotIndex / page.cols);
              const isUnusedRow = slot === null && !isEmptyGridPage && row >= usedRows;
              const photoUrl = slot ? photoUrls[slot.photoId] : undefined;
              const photoMeta = slot && photos ? photos[slot.photoId] : undefined;
              const isSelected =
                (selection?.kind === 'grid-slot' &&
                  selection.pageId === page.id &&
                  selection.slotIndex === slotIndex) ||
                multiSelection.some(
                  (sel) =>
                    sel?.kind === 'grid-slot' &&
                    sel.pageId === page.id &&
                    sel.slotIndex === slotIndex,
                );
              const isDragTarget = dragOverSlot === slotIndex;

              const classNames = [
                'grid-slot',
                slot ? 'is-filled' : isUnusedRow ? 'is-empty is-unused-row' : 'is-empty',
                isSelected ? 'is-selected' : '',
                isDragTarget ? 'is-drag-over' : '',
                snapHoverSlot === slotIndex ? 'is-snap-hover' : '',
                isSwapArmed && !isSelected ? 'is-swap-target' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <button
                  key={slotIndex}
                  type="button"
                  className={classNames}
                  style={slot ? getItemStyleVars(slot, pagePt.width) : undefined}
                  disabled={
                    (activeTool !== 'select' && activeTool !== 'delete') ||
                    (!showGridOverlay && !slot && activeTool === 'select')
                  }
                  aria-pressed={isSelected}
                  aria-label={
                    slot
                      ? `Slot ${slotIndex + 1}${photoMeta ? `, ${photoMeta.name}` : ''}${isSelected ? ', selected' : ''}`
                      : isSwapArmed
                        ? `Swap into empty slot ${slotIndex + 1}`
                        : `Upload photo to slot ${slotIndex + 1}`
                  }
                  onClick={(e) => {
                    if (e.altKey && selection && activeTool === 'select' && onAltSwapTarget) {
                      const isSameSlot =
                        selection.kind === 'grid-slot' &&
                        selection.pageId === page.id &&
                        selection.slotIndex === slotIndex;
                      if (!isSameSlot) {
                        onAltSwapTarget({ kind: 'grid-slot', pageId: page.id, slotIndex });
                        return;
                      }
                    }
                    handleSlotClick(slotIndex, slot, e.shiftKey);
                  }}
                  onDoubleClick={() => {
                    if (slot && activeTool === 'select' && onCommitCrop) {
                      setCropTarget({ kind: 'grid-slot', slotIndex });
                    }
                  }}
                  onContextMenu={(e) => {
                    if (!slot || !onContextMenuSlot) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onContextMenuSlot(e, slotIndex);
                  }}
                  onDragOver={(e) => {
                    if (!showGridOverlay) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    if (dragOverSlot !== slotIndex) setDragOverSlot(slotIndex);
                  }}
                  onDragLeave={() => {
                    if (dragOverSlot === slotIndex) setDragOverSlot(null);
                  }}
                  onDrop={(e) => {
                    if (!showGridOverlay) return;
                    e.preventDefault();
                    setDragOverSlot(null);
                    const files = Array.from(e.dataTransfer.files).filter(
                      (f) => f.type.startsWith('image/') || !f.type,
                    );
                    if (files.length > 0) {
                      onUploadToSlot(page.id, slotIndex, files);
                    }
                  }}
                >
                  <span className="grid-slot-media">
                    {slot && photoUrl ? (
                      <RotatedSlotImage
                        item={slot}
                        src={photoUrl}
                        alt={photoMeta?.name ?? `Photo in slot ${slotIndex + 1}`}
                      />
                    ) : (
                      <span className="grid-slot-placeholder" aria-hidden="true">
                        {isSwapArmed ? (
                          <span className="grid-slot-swap-label">Move here</span>
                        ) : (
                          <ImagePlus size={16} />
                        )}
                      </span>
                    )}
                  </span>
                </button>
              );
            });
          })()}
        </div>

        {page.extraItems && page.extraItems.length > 0 && (
          <div className="grid-extra-items">
            {page.extraItems.map((item) => {
              const url = item.photoId ? photoUrls[item.photoId] : undefined;
              const isDraggingThis = extraDragState?.itemId === item.id;
              const isSelectedExtra =
                (selection?.kind === 'plain-item' &&
                  selection.pageId === page.id &&
                  selection.itemId === item.id) ||
                multiSelection.some(
                  (sel) =>
                    sel?.kind === 'plain-item' &&
                    sel.pageId === page.id &&
                    sel.itemId === item.id,
                );
              const x = isDraggingThis ? extraDragState.x : item.x;
              const y = isDraggingThis ? extraDragState.y : item.y;
              return (
                <div
                  key={item.id}
                  className={[
                    'grid-extra-item',
                    item.locked ? 'is-locked' : '',
                    isSelectedExtra ? 'is-selected' : '',
                    isDraggingThis ? 'is-dragging' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    left: `${x * 100}%`,
                    top: `${y * 100}%`,
                    width: `${item.width * 100}%`,
                    height: `${item.height * 100}%`,
                    zIndex: isDraggingThis ? 999 : item.zIndex,
                    ...getItemStyleVars(item, pagePt.width),
                  }}
                  onPointerDown={(e) => {
                    if (activeTool === 'delete') {
                      e.stopPropagation();
                      if (!item.locked && onDeleteTarget) {
                        onDeleteTarget({ kind: 'plain-item', pageId: page.id, itemId: item.id });
                      }
                      return;
                    }
                    startExtraDrag(e, item);
                  }}
                  onPointerMove={moveExtraDrag}
                  onPointerUp={endExtraDrag}
                  onPointerCancel={endExtraDrag}
                  onContextMenu={(e) => {
                    if (!onContextMenuExtra) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onContextMenuExtra(e, item);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (activeTool === 'select' && onCommitCrop && item.photoId) {
                      setCropTarget({ kind: 'plain-item', itemId: item.id });
                    }
                  }}
                >
                  <div className="grid-extra-media">
                    {url && (
                      <img
                        src={url}
                        alt={photos?.[item.photoId]?.name ?? 'Packed photo'}
                        draggable={false}
                        className="sheet-slot-img"
                        style={getSlotImgStyle(item)}
                      />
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
        )}

        {cropTarget &&
          (onCommitCrop || onCommitCropWithBounds) &&
          (() => {
            if (cropTarget.kind === 'grid-slot') {
              const slot = page.slots[cropTarget.slotIndex];
              const url = slot ? photoUrls[slot.photoId] : undefined;
              if (!slot || !url) return null;
              const col = cropTarget.slotIndex % page.cols;
              const row = Math.floor(cropTarget.slotIndex / page.cols);
              const photoMeta = photos?.[slot.photoId];
              return (
                <CropOverlay
                  src={url}
                  alt={photoMeta?.name ?? 'Photo crop'}
                  frameRect={{
                    x: col / page.cols,
                    y: row / page.rows,
                    width: 1 / page.cols,
                    height: 1 / page.rows,
                  }}
                  rotation={slot.rotation}
                  fitMode={slot.fitMode}
                  initialCrop={slot.crop}
                  canDetach={Boolean(onDetachFromSlot)}
                  flipX={Boolean(slot.flipX)}
                  flipY={Boolean(slot.flipY)}
                  photoAspect={photoMeta?.aspectRatio ?? 1}
                  pagePt={pagePt}
                  onDetach={(dropOffset) => {
                    onDetachFromSlot?.(page.id, cropTarget.slotIndex, dropOffset);
                    setCropTarget(null);
                  }}
                  onCommit={(crop) => {
                    onCommitCrop?.(
                      { kind: 'grid-slot', pageId: page.id, slotIndex: cropTarget.slotIndex },
                      crop,
                    );
                    setCropTarget(null);
                  }}
                  onCancel={() => setCropTarget(null)}
                />
              );
            }
            const extra = page.extraItems?.find((it) => it.id === cropTarget.itemId);
            const url = extra ? photoUrls[extra.photoId] : undefined;
            if (!extra || !url) return null;
            const photoMeta = photos?.[extra.photoId];
            return (
              <CropOverlay
                src={url}
                alt={photoMeta?.name ?? 'Photo crop'}
                frameRect={{ x: extra.x, y: extra.y, width: extra.width, height: extra.height }}
                rotation={extra.rotation}
                fitMode={extra.fitMode}
                initialCrop={extra.crop}
                locked={Boolean(extra.locked)}
                flipX={Boolean(extra.flipX)}
                flipY={Boolean(extra.flipY)}
                photoAspect={photoMeta?.aspectRatio ?? 1}
                pagePt={pagePt}
                snapTargets={[
                  ...(page.extraItems ?? []).filter((it) => it.id !== extra.id),
                  ...page.slots
                    .map((s, idx) =>
                      s
                        ? {
                            x: (idx % page.cols) / page.cols,
                            y: Math.floor(idx / page.cols) / page.rows,
                            width: 1 / page.cols,
                            height: 1 / page.rows,
                          }
                        : null,
                    )
                    .filter((rect): rect is SnapRect => rect !== null),
                ]}
                onCommit={(crop) => {
                  onCommitCrop?.({ kind: 'plain-item', pageId: page.id, itemId: extra.id }, crop);
                  setCropTarget(null);
                }}
                onCommitWithBounds={
                  onCommitCropWithBounds
                    ? (bounds, crop) => {
                        onCommitCropWithBounds(page.id, extra.id, bounds, crop);
                        setCropTarget(null);
                      }
                    : undefined
                }
                onCancel={() => setCropTarget(null)}
              />
            );
          })()}

        {showCutGuides && (
          <div className="grid-cut-guides" aria-hidden="true">
            {Array.from({ length: page.cols - 1 }, (_, i) => (
              <span
                key={`v-${i}`}
                className="cut-guide-line is-vertical"
                style={{ left: `${((i + 1) / page.cols) * 100}%` }}
              />
            ))}
            {Array.from({ length: page.rows - 1 }, (_, i) => (
              <span
                key={`h-${i}`}
                className="cut-guide-line is-horizontal"
                style={{ top: `${((i + 1) / page.rows) * 100}%` }}
              />
            ))}
          </div>
        )}

        {/* Top-layer selection outlines so overlapping extra items never clip a selected frame. */}
        {activeTool === 'select' && (
          <div className="selection-overlay-layer" aria-hidden="true">
            {page.slots.map((slot, slotIndex) => {
              if (!slot) return null;
              const isSelected =
                (selection?.kind === 'grid-slot' &&
                  selection.pageId === page.id &&
                  selection.slotIndex === slotIndex) ||
                multiSelection.some(
                  (sel) =>
                    sel?.kind === 'grid-slot' &&
                    sel.pageId === page.id &&
                    sel.slotIndex === slotIndex,
                );
              if (!isSelected) return null;
              const col = slotIndex % page.cols;
              const row = Math.floor(slotIndex / page.cols);
              const photoMeta = photos?.[slot.photoId];
              const selRect = getVisiblePhotoSelectionRect(
                {
                  x: col / page.cols,
                  y: row / page.rows,
                  width: 1 / page.cols,
                  height: 1 / page.rows,
                },
                {
                  hasPhoto: true,
                  photoAspect: photoMeta?.aspectRatio,
                  rotation: slot.rotation,
                  fitMode: slot.fitMode,
                  crop: slot.crop,
                  borderWidthPt: slot.borderWidthPt,
                },
                pagePt,
              );
              return (
                <div
                  key={`sel-slot-${slotIndex}`}
                  className="selection-outline-box is-inset"
                  style={{
                    left: `${selRect.x * 100}%`,
                    top: `${selRect.y * 100}%`,
                    width: `${selRect.width * 100}%`,
                    height: `${selRect.height * 100}%`,
                  }}
                />
              );
            })}
            {(page.extraItems ?? []).map((item) => {
              const isSelectedExtra =
                (selection?.kind === 'plain-item' &&
                  selection.pageId === page.id &&
                  selection.itemId === item.id) ||
                multiSelection.some(
                  (sel) =>
                    sel?.kind === 'plain-item' &&
                    sel.pageId === page.id &&
                    sel.itemId === item.id,
                );
              if (!isSelectedExtra) return null;
              const isDraggingThis = extraDragState?.itemId === item.id;
              const x = isDraggingThis ? extraDragState.x : item.x;
              const y = isDraggingThis ? extraDragState.y : item.y;
              const photoMeta = item.photoId ? photos?.[item.photoId] : undefined;
              const selRect = getVisiblePhotoSelectionRect(
                { x, y, width: item.width, height: item.height },
                {
                  hasPhoto: Boolean(item.photoId),
                  photoAspect: photoMeta?.aspectRatio,
                  rotation: item.rotation,
                  fitMode: item.fitMode,
                  crop: item.crop,
                  borderWidthPt: item.borderWidthPt,
                },
                pagePt,
              );
              return (
                <div
                  key={`sel-extra-${item.id}`}
                  className="selection-outline-box"
                  style={{
                    left: `${selRect.x * 100}%`,
                    top: `${selRect.y * 100}%`,
                    width: `${selRect.width * 100}%`,
                    height: `${selRect.height * 100}%`,
                  }}
                />
              );
            })}
          </div>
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

        {alignGuides.map((guide, idx) => (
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

        {children}
      </div>
    </div>
  );
}

export interface ZineSheetProps {
  pages: ZinePage[];
  activePageId: string;
  photosPerPage?: ZinePhotosPerPage;
  zoom?: CanvasZoom;
  showCutGuides: boolean;
  photoUrls: Record<string, string>;
  photos?: Record<string, PhotoAsset>;
  selection: SelectionTarget;
  activeTool: ActiveTool;
  cropTarget?: { pageId: string; subSlotIndex?: number } | null;
  onCropTargetChange?: (target: { pageId: string; subSlotIndex?: number } | null) => void;
  onSelectPage: (pageId: string) => void;
  onSelectOrSwapPanel: (pageId: string, subSlotIndex?: number, altKey?: boolean) => void;
  onUploadToPanel: (pageId: string, files: File[], subSlotIndex?: number) => void;
  onCommitCrop?: (
    target: { kind: 'zine-page'; pageId: string; subSlotIndex?: number },
    crop: PhotoCrop | undefined,
  ) => void;
  onContextMenuPanel?: (event: React.MouseEvent, pageId: string, subSlotIndex?: number) => void;
  children?: ReactNode;
}

export function ZineSheet({
  pages,
  activePageId,
  photosPerPage = 1,
  zoom = 'fit',
  showCutGuides,
  photoUrls,
  photos,
  selection,
  activeTool,
  cropTarget: controlledCropTarget,
  onCropTargetChange,
  onSelectPage,
  onSelectOrSwapPanel,
  onUploadToPanel,
  onCommitCrop,
  onContextMenuPanel,
  children,
}: ZineSheetProps) {
  const [viewMode, setViewMode] = useState<'single' | 'all'>('single');
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null);
  const [internalCropTarget, setInternalCropTarget] = useState<{
    pageId: string;
    subSlotIndex?: number;
  } | null>(null);
  const panelInputRef = useRef<HTMLInputElement>(null);
  const pendingPageIdRef = useRef<string | null>(null);
  const pendingSubSlotRef = useRef<number | undefined>(undefined);

  const cropTarget =
    controlledCropTarget !== undefined ? controlledCropTarget : internalCropTarget;
  const setCropTarget = (next: { pageId: string; subSlotIndex?: number } | null) => {
    if (onCropTargetChange) {
      onCropTargetChange(next);
    } else {
      setInternalCropTarget(next);
    }
  };

  const activePage = pages.find((p) => p.id === activePageId) ?? pages[0];
  const armedPageId = selection?.kind === 'zine-page' ? selection.pageId : null;
  const subGrid = getZineSubGrid(photosPerPage);
  const imposedCount = computeZinePageCount(pages.length);
  const panelPt =
    imposedCount === 8
      ? { width: A4_LANDSCAPE_PT.width / 4, height: A4_LANDSCAPE_PT.height / 2 }
      : { width: A4_LANDSCAPE_PT.width / 2, height: A4_LANDSCAPE_PT.height };

  const triggerUpload = (pageId: string, subSlotIndex?: number) => {
    pendingPageIdRef.current = pageId;
    pendingSubSlotRef.current = subSlotIndex;
    panelInputRef.current?.click();
  };

  const handlePanelClick = (page: ZinePage, subSlotIndex?: number, altKey = false) => {
    if (activeTool !== 'select') return;
    if (photosPerPage > 1) {
      const items = getZinePageItems(page, photosPerPage);
      const targetSlot = subSlotIndex ?? 0;
      if (!items[targetSlot] && !armedPageId) {
        triggerUpload(page.id, targetSlot);
        return;
      }
      onSelectOrSwapPanel(page.id, targetSlot, altKey);
      return;
    }
    if (page.item === null && !armedPageId) {
      triggerUpload(page.id);
      return;
    }
    onSelectOrSwapPanel(page.id, undefined, altKey);
  };

  const zineZoomStyle: CSSProperties =
    zoom === 'fit'
      ? { aspectRatio: '210 / 297' }
      : {
          aspectRatio: '210 / 297',
          inlineSize: `calc(210mm * ${zoom})`,
          maxInlineSize: 'none',
        };

  return (
    <div className="zine-stage">
      <input
        ref={panelInputRef}
        type="file"
        accept="image/*"
        multiple
        className="visually-hidden"
        onChange={(e) => {
          const targetId = pendingPageIdRef.current;
          const targetSub = pendingSubSlotRef.current;
          if (targetId && e.target.files && e.target.files.length > 0) {
            onUploadToPanel(targetId, Array.from(e.target.files), targetSub);
          }
          pendingPageIdRef.current = null;
          pendingSubSlotRef.current = undefined;
          e.target.value = '';
        }}
      />

      <div className="zine-view-bar">
        <div className="segmented-control" role="group" aria-label="Zine studio view">
          <button
            type="button"
            className={viewMode === 'single' ? 'segmented-btn is-active' : 'segmented-btn'}
            aria-pressed={viewMode === 'single'}
            onClick={() => setViewMode('single')}
          >
            <Square size={14} aria-hidden="true" />
            <span>Panel {activePage ? `P${activePage.pageNumber}` : ''}</span>
          </button>
          <button
            type="button"
            className={viewMode === 'all' ? 'segmented-btn is-active' : 'segmented-btn'}
            aria-pressed={viewMode === 'all'}
            onClick={() => setViewMode('all')}
          >
            <LayoutGrid size={14} aria-hidden="true" />
            <span>All Panels ({pages.length})</span>
          </button>
        </div>

        <span className="zine-view-hint">
          {armedPageId
            ? 'Tap any panel below or in the left rail to swap.'
            : activePage?.pageNumber === 1
              ? 'Front Cover'
              : activePage?.pageNumber === pages.length
                ? 'Back Cover'
                : `Inside Page ${activePage?.pageNumber ?? ''}`}
        </span>
      </div>

      {viewMode === 'single' && activePage ? (
        <div className="sheet-stage">
          <div
            className={`sheet-paper zine-single-paper${zoom !== 'fit' ? ' is-zoomed' : ''}`}
            style={zineZoomStyle}
          >
            {photosPerPage > 1 ? (
              <div
                className="zine-subgrid"
                style={{
                  gridTemplateColumns: `repeat(${subGrid.cols}, 1fr)`,
                  gridTemplateRows: `repeat(${subGrid.rows}, 1fr)`,
                }}
              >
                {getZinePageItems(activePage, photosPerPage).map((slot, subIdx) => {
                  const url = slot ? photoUrls[slot.photoId] : undefined;
                  const isSubSelected =
                    selection?.kind === 'zine-page' &&
                    selection.pageId === activePage.id &&
                    (selection.subSlotIndex ?? 0) === subIdx;
                  const isSwapTarget = Boolean(armedPageId && armedPageId !== activePage.id);
                  return (
                    <button
                      key={subIdx}
                      type="button"
                      className={[
                        'grid-slot',
                        slot ? 'is-filled' : 'is-empty',
                        isSubSelected ? 'is-selected' : '',
                        isSwapTarget ? 'is-swap-target' : '',
                        dragOverPageId === `${activePage.id}:${subIdx}` ? 'is-drag-over' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      style={slot ? getItemStyleVars(slot, panelPt.width) : undefined}
                      disabled={activeTool !== 'select'}
                      aria-pressed={isSubSelected}
                      aria-label={
                        slot
                          ? `Zine page ${activePage.pageNumber}, slot ${subIdx + 1}`
                          : `Upload photo to page ${activePage.pageNumber}, slot ${subIdx + 1}`
                      }
                      onClick={(e) => handlePanelClick(activePage, subIdx, e.altKey)}
                      onDoubleClick={() => {
                        if (slot && activeTool === 'select' && onCommitCrop) {
                          setCropTarget({ pageId: activePage.id, subSlotIndex: subIdx });
                        }
                      }}
                      onContextMenu={(e) => {
                        if (!slot || !onContextMenuPanel) return;
                        e.preventDefault();
                        e.stopPropagation();
                        onContextMenuPanel(e, activePage.id, subIdx);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'copy';
                        const key = `${activePage.id}:${subIdx}`;
                        if (dragOverPageId !== key) setDragOverPageId(key);
                      }}
                      onDragLeave={() => {
                        if (dragOverPageId === `${activePage.id}:${subIdx}`) setDragOverPageId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverPageId(null);
                        const files = Array.from(e.dataTransfer.files).filter(
                          (f) => f.type.startsWith('image/') || !f.type,
                        );
                        if (files.length > 0) {
                          onUploadToPanel(activePage.id, files, subIdx);
                        }
                      }}
                    >
                      <span className="grid-slot-media">
                        {slot && url ? (
                          <RotatedSlotImage
                            item={slot}
                            src={url}
                            alt={
                              photos?.[slot.photoId]?.name ??
                              `Zine page ${activePage.pageNumber} slot ${subIdx + 1}`
                            }
                          />
                        ) : (
                          <span className="grid-slot-placeholder" aria-hidden="true">
                            <ImagePlus size={18} />
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <button
                type="button"
                className={[
                  'zine-panel-slot',
                  activePage.item ? 'is-filled' : 'is-empty',
                  armedPageId === activePage.id ? 'is-selected' : '',
                  dragOverPageId === activePage.id ? 'is-drag-over' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={activePage.item ? getItemStyleVars(activePage.item, panelPt.width) : undefined}
                disabled={activeTool !== 'select'}
                aria-pressed={armedPageId === activePage.id}
                aria-label={
                  activePage.item
                    ? `Zine panel ${activePage.pageNumber}`
                    : `Upload photo to zine panel ${activePage.pageNumber}`
                }
                onClick={(e) => handlePanelClick(activePage, undefined, e.altKey)}
                onDoubleClick={() => {
                  if (activePage.item && activeTool === 'select' && onCommitCrop) {
                    setCropTarget({ pageId: activePage.id });
                  }
                }}
                onContextMenu={(e) => {
                  if (!activePage.item || !onContextMenuPanel) return;
                  e.preventDefault();
                  e.stopPropagation();
                  onContextMenuPanel(e, activePage.id);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  if (dragOverPageId !== activePage.id) setDragOverPageId(activePage.id);
                }}
                onDragLeave={() => {
                  if (dragOverPageId === activePage.id) setDragOverPageId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverPageId(null);
                  const files = Array.from(e.dataTransfer.files).filter(
                    (f) => f.type.startsWith('image/') || !f.type,
                  );
                  if (files.length > 0) {
                    onUploadToPanel(activePage.id, files);
                  }
                }}
              >
                <span className="grid-slot-media">
                  {activePage.item && photoUrls[activePage.item.photoId] ? (
                    <RotatedSlotImage
                      item={activePage.item}
                      src={photoUrls[activePage.item.photoId]!}
                      alt={
                        photos?.[activePage.item.photoId]?.name ??
                        `Zine page ${activePage.pageNumber}`
                      }
                    />
                  ) : (
                    <span className="zine-panel-empty" aria-hidden="true">
                      <ImagePlus size={22} />
                      <span>Click or drop photo for Page {activePage.pageNumber}</span>
                    </span>
                  )}
                </span>
              </button>
            )}

            {cropTarget &&
              cropTarget.pageId === activePage.id &&
              onCommitCrop &&
              (() => {
                const items = getZinePageItems(activePage, photosPerPage);
                const subIdx = cropTarget.subSlotIndex ?? 0;
                const slot = photosPerPage > 1 ? items[subIdx] : activePage.item;
                const url = slot ? photoUrls[slot.photoId] : undefined;
                if (!slot || !url) return null;
                const col = subIdx % subGrid.cols;
                const row = Math.floor(subIdx / subGrid.cols);
                const frameRect =
                  photosPerPage > 1
                    ? {
                        x: col / subGrid.cols,
                        y: row / subGrid.rows,
                        width: 1 / subGrid.cols,
                        height: 1 / subGrid.rows,
                      }
                    : { x: 0, y: 0, width: 1, height: 1 };
                const photoMeta = photos?.[slot.photoId];
                return (
                  <CropOverlay
                    src={url}
                    alt={photoMeta?.name ?? 'Zine photo crop'}
                    frameRect={frameRect}
                    rotation={slot.rotation}
                    fitMode={slot.fitMode}
                    initialCrop={slot.crop}
                    flipX={Boolean(slot.flipX)}
                    flipY={Boolean(slot.flipY)}
                    photoAspect={photoMeta?.aspectRatio ?? 1}
                    pagePt={panelPt}
                    onCommit={(crop) => {
                      onCommitCrop(
                        {
                          kind: 'zine-page',
                          pageId: activePage.id,
                          ...(photosPerPage > 1 ? { subSlotIndex: subIdx } : {}),
                        },
                        crop,
                      );
                      setCropTarget(null);
                    }}
                    onCancel={() => setCropTarget(null)}
                  />
                );
              })()}

            {showCutGuides && <div className="zine-panel-trim-guide" aria-hidden="true" />}
            {activeTool === 'select' &&
              selection?.kind === 'zine-page' &&
              selection.pageId === activePage.id &&
              (() => {
                if (photosPerPage > 1) {
                  const subIdx = selection.subSlotIndex ?? 0;
                  const slot = getZinePageItems(activePage, photosPerPage)[subIdx];
                  if (!slot) return null;
                  const col = subIdx % subGrid.cols;
                  const row = Math.floor(subIdx / subGrid.cols);
                  const photoMeta = photos?.[slot.photoId];
                  const selRect = getVisiblePhotoSelectionRect(
                    {
                      x: col / subGrid.cols,
                      y: row / subGrid.rows,
                      width: 1 / subGrid.cols,
                      height: 1 / subGrid.rows,
                    },
                    {
                      hasPhoto: true,
                      photoAspect: photoMeta?.aspectRatio,
                      rotation: slot.rotation,
                      fitMode: slot.fitMode,
                      crop: slot.crop,
                      borderWidthPt: slot.borderWidthPt,
                    },
                    panelPt,
                  );
                  return (
                    <div className="selection-overlay-layer" aria-hidden="true">
                      <div
                        className="selection-outline-box is-inset"
                        style={{
                          left: `${selRect.x * 100}%`,
                          top: `${selRect.y * 100}%`,
                          width: `${selRect.width * 100}%`,
                          height: `${selRect.height * 100}%`,
                        }}
                      />
                    </div>
                  );
                }
                if (!activePage.item) return null;
                const photoMeta = photos?.[activePage.item.photoId];
                const selRect = getVisiblePhotoSelectionRect(
                  { x: 0, y: 0, width: 1, height: 1 },
                  {
                    hasPhoto: true,
                    photoAspect: photoMeta?.aspectRatio,
                    rotation: activePage.item.rotation,
                    fitMode: activePage.item.fitMode,
                    crop: activePage.item.crop,
                    borderWidthPt: activePage.item.borderWidthPt,
                  },
                  panelPt,
                );
                return (
                  <div className="selection-overlay-layer" aria-hidden="true">
                    <div
                      className="selection-outline-box is-inset"
                      style={{
                        left: `${selRect.x * 100}%`,
                        top: `${selRect.y * 100}%`,
                        width: `${selRect.width * 100}%`,
                        height: `${selRect.height * 100}%`,
                      }}
                    />
                  </div>
                );
              })()}
            {children}
          </div>
        </div>
      ) : (
        <div className="zine-all-grid">
          {pages.map((page) => {
            const primaryItem = page.item ?? getZinePageItems(page, photosPerPage)[0] ?? null;
            const url = primaryItem ? photoUrls[primaryItem.photoId] : undefined;
            const isArmed = armedPageId === page.id;
            const isActive = page.id === activePageId;
            const roleLabel =
              page.pageNumber === 1
                ? 'Front Cover'
                : page.pageNumber === pages.length
                  ? 'Back Cover'
                  : `Page ${page.pageNumber}`;

            return (
              <div key={page.id} className="zine-all-card">
                <button
                  type="button"
                  className={[
                    'zine-all-panel',
                    primaryItem ? 'is-filled' : 'is-empty',
                    isArmed ? 'is-selected' : '',
                    armedPageId && !isArmed ? 'is-swap-target' : '',
                    dragOverPageId === page.id ? 'is-drag-over' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    aspectRatio: '210 / 297',
                    ...(primaryItem ? getItemStyleVars(primaryItem, panelPt.width) : {}),
                  }}
                  disabled={activeTool !== 'select'}
                  onClick={() => {
                    onSelectPage(page.id);
                    handlePanelClick(page);
                  }}
                  onContextMenu={(e) => {
                    if (!primaryItem || !onContextMenuPanel) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectPage(page.id);
                    onContextMenuPanel(e, page.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    if (dragOverPageId !== page.id) setDragOverPageId(page.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverPageId === page.id) setDragOverPageId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverPageId(null);
                    const files = Array.from(e.dataTransfer.files).filter(
                      (f) => f.type.startsWith('image/') || !f.type,
                    );
                    if (files.length > 0) {
                      onUploadToPanel(page.id, files);
                    }
                  }}
                  aria-label={`${roleLabel}${isArmed ? ', selected for swap' : ''}`}
                >
                  <span className="grid-slot-media">
                    {primaryItem && url ? (
                      <RotatedSlotImage
                        item={primaryItem}
                        src={url}
                        alt={photos?.[primaryItem.photoId]?.name ?? roleLabel}
                      />
                    ) : (
                      <span className="grid-slot-placeholder" aria-hidden="true">
                        {armedPageId ? (
                          <span className="grid-slot-swap-label">Swap here</span>
                        ) : (
                          <ImagePlus size={18} />
                        )}
                      </span>
                    )}
                  </span>
                </button>
                <div className="zine-all-caption">
                  <span className={isActive ? 'is-active' : undefined}>
                    P{page.pageNumber} · {roleLabel}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
