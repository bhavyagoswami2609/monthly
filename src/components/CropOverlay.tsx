import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { computeAnchoredCropUpdate, computeResizeSnap, type NormalizedRect, type ResizeCorner, type SnapGuide, type SnapRect } from '../engine';
import type { FitMode, PhotoCrop, RotationDeg } from '../types/project';

export interface CropOverlayProps {
  src: string;
  alt: string;
  frameRect: { x: number; y: number; width: number; height: number }; // normalized 0..1 on sheet
  rotation: RotationDeg;
  fitMode: FitMode;
  initialCrop?: PhotoCrop;
  canDetach?: boolean;
  locked?: boolean;
  flipX?: boolean;
  flipY?: boolean;
  photoAspect?: number; // naturalWidth / naturalHeight
  pagePt?: { width: number; height: number };
  snapTargets?: SnapRect[];
  onDetach?: (dropOffset: { dx: number; dy: number }) => void;
  onCommit: (crop: PhotoCrop | undefined) => void;
  onCommitWithBounds?: (
    bounds: { x: number; y: number; width: number; height: number },
    crop: PhotoCrop | undefined,
  ) => void;
  onCancel: () => void;
}

type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type CropAspectPreset = 'free' | '1:1' | '3:4' | '4:3' | '9:16' | '16:9';

const CROP_HANDLES: readonly CropHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const CROP_ASPECT_PRESETS: ReadonlyArray<{ id: CropAspectPreset; label: string; ratio?: number }> = [
  { id: 'free', label: 'Free' },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

const DEFAULT_CROP: PhotoCrop = { scale: 1, offsetX: 0, offsetY: 0 };
const DEFAULT_PAGE_PT = { width: 595.28, height: 841.89 };
const DETACH_THRESHOLD = 0.72;
const MIN_FRAME_SIZE = 0.04;

function clampScale(value: number): number {
  return Math.max(0.6, Math.min(4, value));
}

function boundsChanged(a: NormalizedRect, b: NormalizedRect): boolean {
  return (
    Math.abs(a.x - b.x) > 1e-5 ||
    Math.abs(a.y - b.y) > 1e-5 ||
    Math.abs(a.width - b.width) > 1e-5 ||
    Math.abs(a.height - b.height) > 1e-5
  );
}

export function CropOverlay({
  src,
  alt,
  frameRect,
  rotation,
  fitMode,
  initialCrop,
  canDetach = false,
  locked = false,
  flipX = false,
  flipY = false,
  photoAspect = 1,
  pagePt = DEFAULT_PAGE_PT,
  snapTargets = [],
  onDetach,
  onCommit,
  onCommitWithBounds,
  onCancel,
}: CropOverlayProps) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  const [crop, setCrop] = useState<PhotoCrop>(() =>
    initialCrop
      ? {
          scale: clampScale(initialCrop.scale),
          offsetX: initialCrop.offsetX,
          offsetY: initialCrop.offsetY,
        }
      : { ...DEFAULT_CROP },
  );
  const [activeBounds, setActiveBounds] = useState<NormalizedRect>(() => ({ ...frameRect }));
  const [aspectPreset, setAspectPreset] = useState<CropAspectPreset>('free');
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);

  const cropRef = useRef<PhotoCrop>(crop);
  const boundsRef = useRef<NormalizedRect>(activeBounds);

  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);

  const handleDragRef = useRef<{
    handle: CropHandle;
    startClientX: number;
    startClientY: number;
    startBounds: NormalizedRect;
    startCrop: PhotoCrop;
    lockedRatio: number | null;
  } | null>(null);

  const canResizeFrame = Boolean(onCommitWithBounds) && !locked;

  const updateCrop = (next: PhotoCrop) => {
    cropRef.current = next;
    setCrop(next);
  };

  const updateBounds = (next: NormalizedRect) => {
    boundsRef.current = next;
    setActiveBounds(next);
  };

  const commitCrop = useCallback(() => {
    if (onCommitWithBounds && boundsChanged(boundsRef.current, frameRect)) {
      onCommitWithBounds(boundsRef.current, cropRef.current);
    } else {
      onCommit(cropRef.current);
    }
  }, [frameRect, onCommit, onCommitWithBounds]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitCrop();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [commitCrop, onCancel]);

  const isQuarterTurn = rotation === 90 || rotation === 270;
  const scaleX = crop.scale * (flipX ? -1 : 1);
  const scaleY = crop.scale * (flipY ? -1 : 1);
  const imgTransform = `translate(-50%, -50%) scale(${scaleX}, ${scaleY}) rotate(${rotation}deg)`;

  const imgStyle = {
    left: `calc(50% + ${crop.offsetX * 100}%)`,
    top: `calc(50% + ${crop.offsetY * 100}%)`,
    width: isQuarterTurn ? '100cqh' : '100%',
    height: isQuarterTurn ? '100cqw' : '100%',
    transform: imgTransform,
    objectFit: fitMode,
  } as const;

  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startOffsetX: cropRef.current.offsetX,
      startOffsetY: cropRef.current.offsetY,
    };
  };

  const movePan = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = panStartRef.current;
    const rect = frameRef.current?.getBoundingClientRect();
    if (!start || !rect || rect.width <= 0 || rect.height <= 0) return;
    const dx = (e.clientX - start.clientX) / rect.width;
    const dy = (e.clientY - start.clientY) / rect.height;
    updateCrop({
      ...cropRef.current,
      offsetX: Math.max(-1.5, Math.min(1.5, start.startOffsetX + dx)),
      offsetY: Math.max(-1.5, Math.min(1.5, start.startOffsetY + dy)),
    });
  };

  const endPan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panStartRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    panStartRef.current = null;

    if (
      canDetach &&
      onDetach &&
      (Math.abs(cropRef.current.offsetX) > DETACH_THRESHOLD ||
        Math.abs(cropRef.current.offsetY) > DETACH_THRESHOLD)
    ) {
      onDetach({
        dx: cropRef.current.offsetX * boundsRef.current.width,
        dy: cropRef.current.offsetY * boundsRef.current.height,
      });
    }
  };

  const startHandleResize = (e: React.PointerEvent<HTMLButtonElement>, handle: CropHandle) => {
    if (!canResizeFrame) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    const isCorner = handle.length === 2;
    const presetConfig = CROP_ASPECT_PRESETS.find((p) => p.id === aspectPreset);
    const lockedRatio = isCorner && presetConfig?.ratio ? presetConfig.ratio : null;

    if (!isCorner && aspectPreset !== 'free') {
      setAspectPreset('free');
    }

    handleDragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBounds: { ...boundsRef.current },
      startCrop: { ...cropRef.current },
      lockedRatio,
    };
  };

  const moveHandleResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = handleDragRef.current;
    const sheetRect = backdropRef.current?.getBoundingClientRect();
    if (!drag || !sheetRect || sheetRect.width <= 0 || sheetRect.height <= 0) return;

    const dx = (e.clientX - drag.startClientX) / sheetRect.width;
    const dy = (e.clientY - drag.startClientY) / sheetRect.height;
    const { handle, startBounds, lockedRatio } = drag;

    const left = startBounds.x;
    const top = startBounds.y;
    const right = startBounds.x + startBounds.width;
    const bottom = startBounds.y + startBounds.height;

    let newBounds: NormalizedRect;

    if (lockedRatio !== null && handle.length === 2) {
      const normRatio = lockedRatio * (pagePt.height / pagePt.width);
      const anchorX = handle.includes('w') ? right : left;
      const anchorY = handle.includes('n') ? bottom : top;
      const maxW = handle.includes('w') ? anchorX : 1 - anchorX;
      const maxH = handle.includes('n') ? anchorY : 1 - anchorY;

      const rawW = Math.max(
        MIN_FRAME_SIZE,
        handle.includes('w') ? anchorX - (left + dx) : right + dx - anchorX,
      );
      const rawH = Math.max(
        MIN_FRAME_SIZE,
        handle.includes('n') ? anchorY - (top + dy) : bottom + dy - anchorY,
      );

      let w = rawW;
      let h = w / normRatio;
      if (Math.abs(dy) > Math.abs(dx)) {
        h = rawH;
        w = h * normRatio;
      }

      if (w > maxW) {
        w = maxW;
        h = w / normRatio;
      }
      if (h > maxH) {
        h = maxH;
        w = h * normRatio;
      }
      if (w < MIN_FRAME_SIZE) {
        w = Math.min(maxW, MIN_FRAME_SIZE);
        h = Math.min(maxH, w / normRatio);
      }
      if (h < MIN_FRAME_SIZE) {
        h = Math.min(maxH, MIN_FRAME_SIZE);
        w = Math.min(maxW, h * normRatio);
      }

      const x = handle.includes('w') ? anchorX - w : anchorX;
      const y = handle.includes('n') ? anchorY - h : anchorY;
      newBounds = { x, y, width: w, height: h };
    } else {
      let newLeft = left;
      let newRight = right;
      let newTop = top;
      let newBottom = bottom;

      if (handle.includes('w')) {
        newLeft = Math.max(0, Math.min(right - MIN_FRAME_SIZE, left + dx));
      }
      if (handle.includes('e')) {
        newRight = Math.min(1, Math.max(left + MIN_FRAME_SIZE, right + dx));
      }
      if (handle.includes('n')) {
        newTop = Math.max(0, Math.min(bottom - MIN_FRAME_SIZE, top + dy));
      }
      if (handle.includes('s')) {
        newBottom = Math.min(1, Math.max(top + MIN_FRAME_SIZE, bottom + dy));
      }

      newBounds = {
        x: newLeft,
        y: newTop,
        width: newRight - newLeft,
        height: newBottom - newTop,
      };
    }

    if (!e.altKey) {
      const snapCorner: ResizeCorner = handle.includes('n')
        ? handle.includes('w')
          ? 'nw'
          : 'ne'
        : handle.includes('w')
          ? 'sw'
          : 'se';
      const snapped = computeResizeSnap({
        corner: snapCorner,
        rawBounds: newBounds,
        targets: snapTargets,
        aspectLocked: Boolean(drag.lockedRatio),
        aspectRatio: drag.lockedRatio
          ? drag.lockedRatio * (pagePt.height / Math.max(1e-6, pagePt.width))
          : undefined,
        minWidth: MIN_FRAME_SIZE,
        minHeight: MIN_FRAME_SIZE,
      });
      const isHorizontalOnly = handle === 'e' || handle === 'w';
      const isVerticalOnly = handle === 'n' || handle === 's';
      const nextBounds = {
        x: isVerticalOnly ? newBounds.x : snapped.bounds.x,
        width: isVerticalOnly ? newBounds.width : snapped.bounds.width,
        y: isHorizontalOnly ? newBounds.y : snapped.bounds.y,
        height: isHorizontalOnly ? newBounds.height : snapped.bounds.height,
      };
      const nextGuides = snapped.guides.filter((g) =>
        isHorizontalOnly ? g.axis === 'x' : isVerticalOnly ? g.axis === 'y' : true,
      );
      newBounds = nextBounds;
      setSnapGuides(nextGuides);
    } else {
      setSnapGuides([]);
    }

    const updated = computeAnchoredCropUpdate({
      oldBounds: startBounds,
      newBounds,
      oldCrop: drag.startCrop,
      photoAspect,
      rotation,
      fitMode,
      pagePt,
    });
    updateBounds(updated.bounds);
    updateCrop(updated.crop);
  };

  const endHandleResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!handleDragRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    handleDragRef.current = null;
    setSnapGuides([]);
  };

  const handleSelectAspectPreset = (preset: CropAspectPreset) => {
    setAspectPreset(preset);
    if (!canResizeFrame || preset === 'free') return;

    const config = CROP_ASPECT_PRESETS.find((p) => p.id === preset);
    if (!config?.ratio) return;

    const cur = boundsRef.current;
    const cx = cur.x + cur.width / 2;
    const cy = cur.y + cur.height / 2;
    const physW = cur.width * pagePt.width;
    const physH = cur.height * pagePt.height;
    const physArea = Math.max(1e-4, physW * physH);

    let newW = Math.sqrt(physArea * config.ratio) / pagePt.width;
    let newH = Math.sqrt(physArea / config.ratio) / pagePt.height;

    if (newW > 1 || newH > 1) {
      const shrink = Math.min(1 / newW, 1 / newH);
      newW *= shrink;
      newH *= shrink;
    }
    if (newW < MIN_FRAME_SIZE || newH < MIN_FRAME_SIZE) {
      const grow = Math.max(MIN_FRAME_SIZE / newW, MIN_FRAME_SIZE / newH);
      const maxGrow = Math.min(1 / newW, 1 / newH);
      const factor = Math.min(grow, maxGrow);
      newW *= factor;
      newH *= factor;
    }

    const newX = Math.max(0, Math.min(1 - newW, cx - newW / 2));
    const newY = Math.max(0, Math.min(1 - newH, cy - newH / 2));

    const updated = computeAnchoredCropUpdate({
      oldBounds: cur,
      newBounds: { x: newX, y: newY, width: newW, height: newH },
      oldCrop: cropRef.current,
      photoAspect,
      rotation,
      fitMode,
      pagePt,
    });
    updateBounds(updated.bounds);
    updateCrop(updated.crop);
  };

  const handleReset = () => {
    updateBounds({ ...frameRect });
    updateCrop({ ...DEFAULT_CROP });
    setAspectPreset('free');
  };

  const willDetach =
    canDetach &&
    (Math.abs(crop.offsetX) > DETACH_THRESHOLD || Math.abs(crop.offsetY) > DETACH_THRESHOLD);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    updateCrop({
      ...cropRef.current,
      scale: clampScale(cropRef.current.scale * factor),
    });
  };

  const showToolbarAbove = activeBounds.y + activeBounds.height > 0.84;

  return (
    <div
      ref={backdropRef}
      className="crop-overlay-backdrop"
      role="dialog"
      aria-label="Crop and reposition photo"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          commitCrop();
        }
      }}
      onClick={(e) => e.stopPropagation()}
      onWheel={handleWheel}
    >
      {/* Translucent full-image ghost extends outside the frame so you see what is cropped. */}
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
      <div
        className="crop-frame-anchor"
        style={{
          left: `${activeBounds.x * 100}%`,
          top: `${activeBounds.y * 100}%`,
          width: `${activeBounds.width * 100}%`,
          height: `${activeBounds.height * 100}%`,
        }}
      >
        <img src={src} alt="" aria-hidden="true" draggable={false} className="crop-ghost-img" style={imgStyle} />

        <div
          ref={frameRef}
          className="crop-active-frame"
          onPointerDown={startPan}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          onClick={(e) => e.stopPropagation()}
          onWheel={handleWheel}
        >
          <img src={src} alt={alt} draggable={false} className="sheet-slot-img" style={imgStyle} />
        </div>

        {canResizeFrame &&
          CROP_HANDLES.map((handle) => (
            <button
              key={handle}
              type="button"
              className={`crop-handle is-${handle}`}
              aria-label={`Resize crop ${handle}`}
              onPointerDown={(e) => startHandleResize(e, handle)}
              onPointerMove={moveHandleResize}
              onPointerUp={endHandleResize}
              onPointerCancel={endHandleResize}
              onClick={(e) => e.stopPropagation()}
            />
          ))}

        <div
          className={showToolbarAbove ? 'crop-toolbar is-above' : 'crop-toolbar'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {willDetach ? (
            <span className="inspector-sublabel" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
              Release to pop out of frame
            </span>
          ) : (
            <>
              {canResizeFrame && (
                <div className="crop-aspect-chips" role="group" aria-label="Crop aspect presets">
                  {CROP_ASPECT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`chip-btn crop-aspect-chip${aspectPreset === preset.id ? ' is-active' : ''}`}
                      onClick={() => handleSelectAspectPreset(preset.id)}
                      aria-pressed={aspectPreset === preset.id}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}

              <input
                type="range"
                min="0.6"
                max="4"
                step="0.02"
                value={crop.scale}
                aria-label="Zoom photo"
                className="crop-zoom-slider"
                onChange={(e) => updateCrop({ ...cropRef.current, scale: Number(e.target.value) })}
              />
              <button
                type="button"
                className="btn crop-toolbar-btn"
                onClick={handleReset}
                title="Reset crop"
                aria-label="Reset crop"
              >
                <RotateCcw size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-primary crop-toolbar-btn"
                onClick={commitCrop}
              >
                <Check size={13} aria-hidden="true" />
                <span>Done</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
