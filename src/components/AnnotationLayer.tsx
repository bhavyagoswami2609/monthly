import { useEffect, useRef, useState } from 'react';
import type {
  ActiveTool,
  DrawStroke,
  Orientation,
  SelectionTarget,
  TextLabel,
  ToolSettings,
} from '../types/project';
import { getPagePt } from '../engine/index';

let annotationFallbackCounter = 0;

function createAnnotationId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  annotationFallbackCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${annotationFallbackCounter}`;
}

function getFontFamilyCss(family: TextLabel['fontFamily']): string {
  if (family === 'serif') return 'var(--font-serif)';
  if (family === 'mono') return 'var(--font-mono)';
  return 'var(--font-sans)';
}

export interface AnnotationLayerProps {
  pageId: string;
  orientation: Orientation;
  pageDimensionsPt?: { width: number; height: number };
  strokes: DrawStroke[];
  labels: TextLabel[];
  activeTool: ActiveTool;
  toolSettings: ToolSettings;
  selection: SelectionTarget;
  editingLabelId?: string | null;
  onEditingLabelDone?: () => void;
  onAddStroke: (pageId: string, stroke: DrawStroke) => void;
  onAddLabel: (pageId: string, label: TextLabel) => void;
  onUpdateLabel: (pageId: string, labelId: string, patch: Partial<TextLabel>) => void;
  onSelectLabel: (pageId: string, labelId: string) => void;
  onContextMenuLabel?: (event: React.MouseEvent, pageId: string, labelId: string) => void;
}

interface DraftText {
  x: number;
  y: number;
  value: string;
  editingLabelId?: string;
}

interface LabelDragState {
  labelId: string;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  moved: boolean;
}

export function AnnotationLayer({
  pageId,
  orientation,
  pageDimensionsPt,
  strokes,
  labels,
  activeTool,
  toolSettings,
  selection,
  editingLabelId,
  onEditingLabelDone,
  onAddStroke,
  onAddLabel,
  onUpdateLabel,
  onSelectLabel,
  onContextMenuLabel,
}: AnnotationLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [activePoints, setActivePoints] = useState<Array<{ x: number; y: number }> | null>(null);
  const activePointsRef = useRef<Array<{ x: number; y: number }> | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [draftText, setDraftText] = useState<DraftText | null>(null);
  const [labelDrag, setLabelDrag] = useState<LabelDragState | null>(null);

  useEffect(() => {
    if (!editingLabelId) return;
    const label = labels.find((l) => l.id === editingLabelId);
    if (!label) return;
    setDraftText({
      x: label.x,
      y: label.y,
      value: label.text,
      editingLabelId: label.id,
    });
  }, [editingLabelId, labels]);

  const pagePt = pageDimensionsPt ?? getPagePt(orientation);

  const toNormalized = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { x: 0.5, y: 0.5 };
    }
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y };
  };

  const commitDraftText = (draft: DraftText | null) => {
    if (!draft) return;
    const trimmed = draft.value.trim();
    if (draft.editingLabelId) {
      if (trimmed.length > 0) {
        onUpdateLabel(pageId, draft.editingLabelId, { text: trimmed });
      }
      setDraftText(null);
      onEditingLabelDone?.();
      return;
    }

    if (trimmed.length > 0) {
      const label: TextLabel = {
        id: createAnnotationId('label'),
        text: trimmed,
        x: draft.x,
        y: draft.y,
        fontSizePt: toolSettings.fontSizePt,
        color: toolSettings.inkColor,
        fontFamily: toolSettings.fontFamily,
        rotation: 0,
      };
      onAddLabel(pageId, label);
      onSelectLabel(pageId, label.id);
    }
    setDraftText(null);
  };

  const handleLayerPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'draw') {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      activePointerIdRef.current = event.pointerId;
      const pt = toNormalized(event.clientX, event.clientY);
      const next = [pt];
      activePointsRef.current = next;
      setActivePoints(next);
      return;
    }

    if (activeTool === 'type') {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      event.stopPropagation();
      if (draftText) {
        commitDraftText(draftText);
      }
      const pt = toNormalized(event.clientX, event.clientY);
      setDraftText({
        x: Math.min(0.85, pt.x),
        y: Math.min(0.92, pt.y),
        value: '',
      });
    }
  };

  const handleLayerPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool !== 'draw' || activePointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    const pt = toNormalized(event.clientX, event.clientY);
    const prev = activePointsRef.current;
    let next: Array<{ x: number; y: number }>;
    if (!prev || prev.length === 0) {
      next = [pt];
    } else {
      const last = prev[prev.length - 1]!;
      const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
      if (dist < 0.002) return;
      next = [...prev, pt];
    }
    activePointsRef.current = next;
    setActivePoints(next);
  };

  const finishStroke = (event: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    activePointerIdRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const points = activePointsRef.current;
    activePointsRef.current = null;
    setActivePoints(null);

    if (points && points.length > 0) {
      const finalPoints =
        points.length === 1
          ? [
              points[0]!,
              {
                x: Math.min(1, points[0]!.x + 0.001),
                y: Math.min(1, points[0]!.y + 0.001),
              },
            ]
          : points;
      onAddStroke(pageId, {
        id: createAnnotationId('stroke'),
        color: toolSettings.inkColor,
        widthPt: toolSettings.inkWidthPt,
        points: finalPoints,
      });
    }
  };

  const layerClass =
    activeTool === 'draw'
      ? 'annotation-layer is-draw-mode'
      : activeTool === 'type'
        ? 'annotation-layer is-type-mode'
        : 'annotation-layer';

  return (
    <div
      ref={layerRef}
      className={layerClass}
      onPointerDown={handleLayerPointerDown}
      onPointerMove={handleLayerPointerMove}
      onPointerUp={finishStroke}
      onPointerCancel={finishStroke}
    >
      <svg
        className="annotation-svg"
        viewBox={`0 0 ${pagePt.width} ${pagePt.height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {strokes.map((stroke) => {
          if (stroke.points.length === 0) return null;
          const ptsAttr = stroke.points
            .map((p) => `${(p.x * pagePt.width).toFixed(2)},${(p.y * pagePt.height).toFixed(2)}`)
            .join(' ');
          return (
            <polyline
              key={stroke.id}
              points={ptsAttr}
              fill="none"
              stroke={stroke.color}
              strokeWidth={stroke.widthPt}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}

        {activePoints && activePoints.length > 0 && (
          <polyline
            points={activePoints
              .map((p) => `${(p.x * pagePt.width).toFixed(2)},${(p.y * pagePt.height).toFixed(2)}`)
              .join(' ')}
            fill="none"
            stroke={toolSettings.inkColor}
            strokeWidth={toolSettings.inkWidthPt}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {labels.map((label) => {
        const isEditingThis = draftText?.editingLabelId === label.id;
        if (isEditingThis) return null;

        const isDraggingThis = labelDrag?.labelId === label.id;
        const posX = isDraggingThis ? labelDrag.currentX : label.x;
        const posY = isDraggingThis ? labelDrag.currentY : label.y;
        const isSelected =
          selection?.kind === 'label' &&
          selection.pageId === pageId &&
          selection.labelId === label.id;

        return (
          <div
            key={label.id}
            role="button"
            tabIndex={activeTool === 'draw' ? -1 : 0}
            className={isSelected ? 'annotation-label is-selected' : 'annotation-label'}
            style={{
              left: `${posX * 100}%`,
              top: `${posY * 100}%`,
              color: label.color,
              fontFamily: getFontFamilyCss(label.fontFamily),
              fontSize: `calc(${label.fontSizePt} / ${pagePt.width} * 100cqw)`,
              transform: `rotate(${label.rotation}deg)`,
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (activeTool === 'type') {
                setDraftText({
                  x: label.x,
                  y: label.y,
                  value: label.text,
                  editingLabelId: label.id,
                });
              } else if (activeTool === 'select') {
                onSelectLabel(pageId, label.id);
              }
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (activeTool !== 'draw') {
                setDraftText({
                  x: label.x,
                  y: label.y,
                  value: label.text,
                  editingLabelId: label.id,
                });
              }
            }}
            onPointerDown={(e) => {
              if (activeTool !== 'select') return;
              if (e.button !== 0 && e.pointerType === 'mouse') return;
              e.stopPropagation();
              onSelectLabel(pageId, label.id);
              e.currentTarget.setPointerCapture(e.pointerId);
              setLabelDrag({
                labelId: label.id,
                startClientX: e.clientX,
                startClientY: e.clientY,
                startX: label.x,
                startY: label.y,
                currentX: label.x,
                currentY: label.y,
                moved: false,
              });
            }}
            onPointerMove={(e) => {
              if (!labelDrag || labelDrag.labelId !== label.id) return;
              const rect = layerRef.current?.getBoundingClientRect();
              if (!rect || rect.width <= 0 || rect.height <= 0) return;
              const dx = (e.clientX - labelDrag.startClientX) / rect.width;
              const dy = (e.clientY - labelDrag.startClientY) / rect.height;
              const nextX = Math.max(0, Math.min(0.95, labelDrag.startX + dx));
              const nextY = Math.max(0, Math.min(0.95, labelDrag.startY + dy));
              setLabelDrag((prev) =>
                prev
                  ? {
                      ...prev,
                      currentX: nextX,
                      currentY: nextY,
                      moved: prev.moved || Math.abs(dx) > 0.003 || Math.abs(dy) > 0.003,
                    }
                  : null,
              );
            }}
            onPointerUp={(e) => {
              if (!labelDrag || labelDrag.labelId !== label.id) return;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              if (labelDrag.moved) {
                onUpdateLabel(pageId, label.id, {
                  x: labelDrag.currentX,
                  y: labelDrag.currentY,
                });
              }
              setLabelDrag(null);
            }}
            onPointerCancel={() => setLabelDrag(null)}
            onContextMenu={(e) => {
              if (!onContextMenuLabel) return;
              e.preventDefault();
              e.stopPropagation();
              onSelectLabel(pageId, label.id);
              onContextMenuLabel(e, pageId, label.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectLabel(pageId, label.id);
              }
            }}
          >
            {label.text}
          </div>
        );
      })}

      {draftText && (
        <input
          type="text"
          autoFocus
          className="annotation-text-input"
          value={draftText.value}
          placeholder="Type label…"
          aria-label="Edit text label"
          style={{
            left: `${draftText.x * 100}%`,
            top: `${draftText.y * 100}%`,
            color: toolSettings.inkColor,
            fontFamily: getFontFamilyCss(toolSettings.fontFamily),
            fontSize: `calc(${toolSettings.fontSizePt} / ${pagePt.width} * 100cqw)`,
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraftText((prev) => (prev ? { ...prev, value: e.target.value } : null))}
          onBlur={() => commitDraftText(draftText)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraftText(draftText);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDraftText(null);
              onEditingLabelDone?.();
            }
          }}
        />
      )}
    </div>
  );
}
