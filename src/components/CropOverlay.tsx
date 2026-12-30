import { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import type { FitMode, PhotoCrop, RotationDeg } from '../types/project';

export interface CropOverlayProps {
  src: string;
  alt: string;
  frameRect: { x: number; y: number; width: number; height: number }; // normalized 0..1 on sheet
  rotation: RotationDeg;
  fitMode: FitMode;
  initialCrop?: PhotoCrop;
  canDetach?: boolean;
  onDetach?: (dropOffset: { dx: number; dy: number }) => void;
  onCommit: (crop: PhotoCrop | undefined) => void;
  onCancel: () => void;
}

const DEFAULT_CROP: PhotoCrop = { scale: 1, offsetX: 0, offsetY: 0 };
const DETACH_THRESHOLD = 0.72;

function clampScale(value: number): number {
  return Math.max(0.6, Math.min(3.5, value));
}

export function CropOverlay({
  src,
  alt,
  frameRect,
  rotation,
  fitMode,
  initialCrop,
  canDetach = false,
  onDetach,
  onCommit,
  onCancel,
}: CropOverlayProps) {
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
  const cropRef = useRef<PhotoCrop>(crop);
  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);

  const updateCrop = (next: PhotoCrop) => {
    cropRef.current = next;
    setCrop(next);
  };

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onCommit(cropRef.current);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onCancel, onCommit]);

  const isQuarterTurn = rotation === 90 || rotation === 270;
  const imgTransform = `translate(calc(-50% + ${crop.offsetX * 100}%), calc(-50% + ${crop.offsetY * 100}%)) scale(${crop.scale}) rotate(${rotation}deg)`;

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
        dx: cropRef.current.offsetX * frameRect.width,
        dy: cropRef.current.offsetY * frameRect.height,
      });
    }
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

  const showToolbarAbove = frameRect.y + frameRect.height > 0.84;

  const imgStyle = {
    width: isQuarterTurn ? '100cqh' : '100%',
    height: isQuarterTurn ? '100cqw' : '100%',
    transform: imgTransform,
    objectFit: fitMode,
  } as const;

  return (
    <div
      className="crop-overlay-backdrop"
      role="dialog"
      aria-label="Crop and reposition photo"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          e.stopPropagation();
          onCommit(cropRef.current);
        }
      }}
      onWheel={handleWheel}
    >
      {/* Translucent full-image ghost extends outside the frame so you see what is cropped. */}
      <div
        className="crop-frame-anchor"
        style={{
          left: `${frameRect.x * 100}%`,
          top: `${frameRect.y * 100}%`,
          width: `${frameRect.width * 100}%`,
          height: `${frameRect.height * 100}%`,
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
          onWheel={handleWheel}
        >
          <img src={src} alt={alt} draggable={false} className="sheet-slot-img" style={imgStyle} />
        </div>

        <div
          className={showToolbarAbove ? 'crop-toolbar is-above' : 'crop-toolbar'}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {willDetach ? (
            <span className="inspector-sublabel" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
              Release to pop out of frame
            </span>
          ) : (
            <>
              <input
                type="range"
                min="0.6"
                max="3.5"
                step="0.02"
                value={crop.scale}
                aria-label="Zoom photo"
                className="crop-zoom-slider"
                onChange={(e) => updateCrop({ ...cropRef.current, scale: Number(e.target.value) })}
              />
              <button
                type="button"
                className="btn crop-toolbar-btn"
                onClick={() => updateCrop({ ...DEFAULT_CROP })}
                title="Reset crop"
                aria-label="Reset crop"
              >
                <RotateCcw size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-primary crop-toolbar-btn"
                onClick={() => onCommit(cropRef.current)}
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
