import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignLeft,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  Crop,
  FlipHorizontal2,
  Lock,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  RotateCw,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { AlignKind, DistributeKind, FitMode } from '../types/project';

export type FloatingSelectionBarMode = 'single-item' | 'single-slot' | 'multi' | 'label';

export interface FloatingSelectionBarItemState {
  hasPhoto: boolean;
  locked?: boolean;
  fitMode?: FitMode;
  canArrange?: boolean;
  canDuplicate?: boolean;
  canDetach?: boolean;
}

export interface FloatingSelectionBarProps {
  anchorRect: { x: number; y: number; width: number; height: number } | null;
  mode: FloatingSelectionBarMode;
  itemState?: FloatingSelectionBarItemState;
  selectionCount: number;
  onCrop?: () => void;
  onReplacePhoto?: () => void;
  onRotate?: () => void;
  onFlipX?: () => void;
  onDuplicate?: () => void;
  onBringForward?: () => void;
  onSendBackward?: () => void;
  onToggleLock?: () => void;
  onAlign?: (align: AlignKind) => void;
  onDistribute?: (axis: DistributeKind) => void;
  onEditLabel?: () => void;
  onDelete?: () => void;
  onOpenMore?: (anchorEl: HTMLElement) => void;
}

const ALIGN_OPTIONS: ReadonlyArray<{ kind: AlignKind; label: string }> = [
  { kind: 'left', label: 'Align left' },
  { kind: 'center', label: 'Align center' },
  { kind: 'right', label: 'Align right' },
  { kind: 'top', label: 'Align top' },
  { kind: 'middle', label: 'Align middle' },
  { kind: 'bottom', label: 'Align bottom' },
];

function renderAlignIcon(kind: AlignKind) {
  switch (kind) {
    case 'left':
      return <AlignStartVertical size={14} aria-hidden="true" />;
    case 'center':
      return <AlignCenterVertical size={14} aria-hidden="true" />;
    case 'right':
      return <AlignEndVertical size={14} aria-hidden="true" />;
    case 'top':
      return <AlignStartHorizontal size={14} aria-hidden="true" />;
    case 'middle':
      return <AlignCenterHorizontal size={14} aria-hidden="true" />;
    case 'bottom':
      return <AlignEndHorizontal size={14} aria-hidden="true" />;
  }
}

export function FloatingSelectionBar({
  anchorRect,
  mode,
  itemState,
  selectionCount,
  onCrop,
  onReplacePhoto,
  onRotate,
  onFlipX,
  onDuplicate,
  onBringForward,
  onSendBackward,
  onToggleLock,
  onAlign,
  onDistribute,
  onEditLabel,
  onDelete,
  onOpenMore,
}: FloatingSelectionBarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const [alignOpen, setAlignOpen] = useState(false);
  const [horizontalNudgePx, setHorizontalNudgePx] = useState(0);

  useEffect(() => {
    if (mode !== 'multi') {
      setAlignOpen(false);
    }
  }, [mode, selectionCount]);

  useEffect(() => {
    if (!alignOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAlignOpen(false);
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setAlignOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [alignOpen]);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar || !anchorRect) {
      setHorizontalNudgePx(0);
      return;
    }
    const parent = bar.offsetParent as HTMLElement | null;
    if (!parent) {
      setHorizontalNudgePx(0);
      return;
    }
    const parentW = parent.clientWidth;
    const barW = bar.offsetWidth;
    if (parentW <= 0 || barW <= 0) {
      setHorizontalNudgePx(0);
      return;
    }

    const centerX = Math.max(0.05, Math.min(0.95, anchorRect.x + anchorRect.width / 2));
    const idealLeft = parentW * centerX - barW / 2;
    const margin = 8;
    const minLeft = margin;
    const maxLeft = Math.max(margin, parentW - barW - margin);
    const clampedLeft = Math.max(minLeft, Math.min(maxLeft, idealLeft));
    setHorizontalNudgePx(Math.round(clampedLeft - idealLeft));
  }, [anchorRect, mode, selectionCount, itemState?.hasPhoto, itemState?.locked]);

  if (!anchorRect) return null;

  const isLocked = Boolean(itemState?.locked);
  const hasPhoto = Boolean(itemState?.hasPhoto);
  const canArrange = itemState?.canArrange ?? mode === 'single-item';
  const canDuplicate = itemState?.canDuplicate ?? mode !== 'single-slot';
  const placeBelow = anchorRect.y < 0.11;
  const centerX = Math.max(0.05, Math.min(0.95, anchorRect.x + anchorRect.width / 2));

  const positionStyle: React.CSSProperties = placeBelow
    ? {
        left: `${centerX * 100}%`,
        top: `calc(${Math.min(0.92, anchorRect.y + anchorRect.height) * 100}% + 8px)`,
        transform: `translateX(calc(-50% + ${horizontalNudgePx}px))`,
      }
    : {
        left: `${centerX * 100}%`,
        bottom: `calc(${(1 - anchorRect.y) * 100}% + 8px)`,
        transform: `translateX(calc(-50% + ${horizontalNudgePx}px))`,
      };

  return (
    <div
      ref={barRef}
      className={`floating-selection-bar${placeBelow ? ' is-below' : ' is-above'}`}
      style={positionStyle}
      role="toolbar"
      aria-label="Selection actions"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {(mode === 'single-item' || mode === 'single-slot') && (
        <>
          {hasPhoto && onCrop && (
            <button
              type="button"
              className="floating-bar-btn"
              onClick={onCrop}
              title="Crop photo"
              aria-label="Crop photo"
            >
              <Crop size={14} aria-hidden="true" />
              <span>Crop</span>
            </button>
          )}

          {onReplacePhoto && (
            <button
              type="button"
              className="floating-bar-btn"
              onClick={onReplacePhoto}
              disabled={isLocked}
              title={hasPhoto ? 'Replace photo' : 'Add photo'}
              aria-label={hasPhoto ? 'Replace photo' : 'Add photo'}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>{hasPhoto ? 'Replace' : 'Add'}</span>
            </button>
          )}

          {(hasPhoto || mode === 'single-slot') && (onCrop || onReplacePhoto) && (
            <span className="floating-bar-sep" aria-hidden="true" />
          )}

          {onRotate && (
            <button
              type="button"
              className="floating-bar-btn is-icon-only"
              onClick={onRotate}
              disabled={isLocked}
              title="Rotate 90°"
              aria-label="Rotate 90 degrees"
            >
              <RotateCw size={14} aria-hidden="true" />
            </button>
          )}

          {onFlipX && (
            <button
              type="button"
              className="floating-bar-btn is-icon-only"
              onClick={onFlipX}
              disabled={isLocked}
              title="Flip horizontal"
              aria-label="Flip horizontal"
            >
              <FlipHorizontal2 size={14} aria-hidden="true" />
            </button>
          )}

          {canDuplicate && onDuplicate && (
            <button
              type="button"
              className="floating-bar-btn is-icon-only"
              onClick={onDuplicate}
              title="Duplicate"
              aria-label="Duplicate"
            >
              <Copy size={14} aria-hidden="true" />
            </button>
          )}

          {canArrange && (onBringForward || onSendBackward) && (
            <>
              <span className="floating-bar-sep" aria-hidden="true" />
              {onBringForward && (
                <button
                  type="button"
                  className="floating-bar-btn is-icon-only"
                  onClick={onBringForward}
                  title="Bring forward"
                  aria-label="Bring forward"
                >
                  <ArrowUp size={14} aria-hidden="true" />
                </button>
              )}
              {onSendBackward && (
                <button
                  type="button"
                  className="floating-bar-btn is-icon-only"
                  onClick={onSendBackward}
                  title="Send backward"
                  aria-label="Send backward"
                >
                  <ArrowDown size={14} aria-hidden="true" />
                </button>
              )}
            </>
          )}

          {mode === 'single-item' && onToggleLock && (
            <button
              type="button"
              className={`floating-bar-btn is-icon-only${isLocked ? ' is-active' : ''}`}
              onClick={onToggleLock}
              aria-pressed={isLocked}
              title={isLocked ? 'Unlock item' : 'Lock item'}
              aria-label={isLocked ? 'Unlock item' : 'Lock item'}
            >
              {isLocked ? (
                <Lock size={14} aria-hidden="true" />
              ) : (
                <Unlock size={14} aria-hidden="true" />
              )}
            </button>
          )}

          {onDelete && (
            <>
              <span className="floating-bar-sep" aria-hidden="true" />
              <button
                type="button"
                className="floating-bar-btn is-icon-only is-danger"
                onClick={onDelete}
                disabled={isLocked}
                title="Delete"
                aria-label="Delete"
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </>
          )}

          {onOpenMore && (
            <button
              type="button"
              className="floating-bar-btn is-icon-only"
              onClick={(e) => onOpenMore(e.currentTarget)}
              title="More actions"
              aria-label="More actions"
              aria-haspopup="menu"
            >
              <MoreHorizontal size={14} aria-hidden="true" />
            </button>
          )}
        </>
      )}

      {mode === 'multi' && (
        <>
          <span className="floating-bar-count">{selectionCount} selected</span>

          {onAlign && (
            <div className="floating-bar-popover-wrap">
              <button
                type="button"
                className={`floating-bar-btn${alignOpen ? ' is-active' : ''}`}
                onClick={() => setAlignOpen((prev) => !prev)}
                aria-expanded={alignOpen}
                aria-haspopup="true"
                title="Align selection"
              >
                <AlignLeft size={14} aria-hidden="true" />
                <span>Align</span>
                <ChevronDown size={12} aria-hidden="true" />
              </button>

              {alignOpen && (
                <div
                  className="floating-align-popover"
                  role="group"
                  aria-label="Alignment options"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  {ALIGN_OPTIONS.map((opt) => (
                    <button
                      key={opt.kind}
                      type="button"
                      className="floating-bar-btn is-icon-only"
                      onClick={() => {
                        onAlign(opt.kind);
                        setAlignOpen(false);
                      }}
                      title={opt.label}
                      aria-label={opt.label}
                    >
                      {renderAlignIcon(opt.kind)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {selectionCount >= 3 && onDistribute && (
            <>
              <button
                type="button"
                className="floating-bar-btn is-icon-only"
                onClick={() => onDistribute('horizontal')}
                title="Distribute horizontally"
                aria-label="Distribute horizontally"
              >
                <AlignHorizontalSpaceAround size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="floating-bar-btn is-icon-only"
                onClick={() => onDistribute('vertical')}
                title="Distribute vertically"
                aria-label="Distribute vertically"
              >
                <AlignVerticalSpaceAround size={14} aria-hidden="true" />
              </button>
            </>
          )}

          {onDuplicate && (
            <>
              <span className="floating-bar-sep" aria-hidden="true" />
              <button
                type="button"
                className="floating-bar-btn is-icon-only"
                onClick={onDuplicate}
                title="Duplicate selection"
                aria-label="Duplicate selection"
              >
                <Copy size={14} aria-hidden="true" />
              </button>
            </>
          )}

          {onDelete && (
            <button
              type="button"
              className="floating-bar-btn is-icon-only is-danger"
              onClick={onDelete}
              title="Delete selection"
              aria-label="Delete selection"
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          )}

          {onOpenMore && (
            <button
              type="button"
              className="floating-bar-btn is-icon-only"
              onClick={(e) => onOpenMore(e.currentTarget)}
              title="More actions"
              aria-label="More actions"
              aria-haspopup="menu"
            >
              <MoreHorizontal size={14} aria-hidden="true" />
            </button>
          )}
        </>
      )}

      {mode === 'label' && (
        <>
          {onEditLabel && (
            <button
              type="button"
              className="floating-bar-btn"
              onClick={onEditLabel}
              title="Edit text"
              aria-label="Edit text"
            >
              <Pencil size={14} aria-hidden="true" />
              <span>Edit</span>
            </button>
          )}

          {onRotate && (
            <button
              type="button"
              className="floating-bar-btn is-icon-only"
              onClick={onRotate}
              title="Rotate 90°"
              aria-label="Rotate 90 degrees"
            >
              <RotateCw size={14} aria-hidden="true" />
            </button>
          )}

          {onDuplicate && (
            <button
              type="button"
              className="floating-bar-btn is-icon-only"
              onClick={onDuplicate}
              title="Duplicate label"
              aria-label="Duplicate label"
            >
              <Copy size={14} aria-hidden="true" />
            </button>
          )}

          {onDelete && (
            <>
              <span className="floating-bar-sep" aria-hidden="true" />
              <button
                type="button"
                className="floating-bar-btn is-icon-only is-danger"
                onClick={onDelete}
                title="Delete label"
                aria-label="Delete label"
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </>
          )}

          {onOpenMore && (
            <button
              type="button"
              className="floating-bar-btn is-icon-only"
              onClick={(e) => onOpenMore(e.currentTarget)}
              title="More actions"
              aria-label="More actions"
              aria-haspopup="menu"
            >
              <MoreHorizontal size={14} aria-hidden="true" />
            </button>
          )}
        </>
      )}
    </div>
  );
}
