import { useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowRightLeft,
  BookOpen,
  Copy,
  Crop,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Frame,
  Lock,
  Maximize2,
  Minimize2,
  MousePointer2,
  PenTool,
  Plus,
  RefreshCw,
  RotateCw,
  Scissors,
  Trash2,
  Type,
  Undo2,
  Unlink,
  Unlock,
} from 'lucide-react';
import { getZinePageItems } from '../engine';
import type {
  AlignKind,
  AppMode,
  AspectClass,
  ClipShape,
  DistributeKind,
  FreeformItem,
  GridSlotItem,
  ItemVisualStyle,
  MatchSizeKind,
  MonthlyPage,
  Orientation,
  SelectionTarget,
  TextLabel,
  ToolSettings,
  ZinePage,
  ZinePhotosPerPage,
  ZOrderAction,
} from '../types/project';

const FRAME_PRESETS: ReadonlyArray<{ ratio: AspectClass; label: string }> = [
  { ratio: '9:16', label: '9:16' },
  { ratio: '3:4', label: '3:4' },
  { ratio: '2:3', label: '2:3' },
  { ratio: '4:5', label: '4:5' },
  { ratio: '1:1', label: '1:1' },
];

const INK_COLORS = [
  { hex: '#2B2118', label: 'Sepia Ink' },
  { hex: '#C2492D', label: 'Terracotta' },
  { hex: '#6B5B4D', label: 'Warm Umber' },
  { hex: '#FFFFFF', label: 'Paper White' },
] as const;

const BORDER_COLORS = [
  { hex: '#FFFFFF', label: 'Paper White' },
  { hex: '#2B2118', label: 'Sepia Ink' },
  { hex: '#C2492D', label: 'Terracotta' },
  { hex: '#DDD3C5', label: 'Warm Sand' },
] as const;

const CLIP_SHAPES: ReadonlyArray<{ id: ClipShape; label: string }> = [
  { id: 'rect', label: 'Rect' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'pill', label: 'Pill' },
  { id: 'circle', label: 'Circle' },
];

const CORNER_RADII = [6, 12, 20, 32] as const;
const BORDER_WIDTHS = [0, 2, 4, 8] as const;
const INK_WIDTHS = [2, 4, 7] as const;
const FONT_SIZES = [14, 18, 24, 32] as const;
const TIDY_GAPS_MM = [0, 2, 4] as const;

export interface InspectorPanelProps {
  mode: AppMode;
  orientation: Orientation;
  showCutGuides?: boolean;
  showGridOverlay?: boolean;
  zinePhotosPerPage?: ZinePhotosPerPage;
  activePage: MonthlyPage | ZinePage | null;
  monthlyPages?: MonthlyPage[];
  selection: SelectionTarget;
  multiSelection?: SelectionTarget[];
  toolSettings: ToolSettings;
  onAddPhotos: (files: File[]) => void;
  onAddFrame?: (aspectClass: AspectClass) => void;
  onZinePhotosPerPageChange?: (count: ZinePhotosPerPage) => void;
  onToolSettingsChange: (patch: Partial<ToolSettings>) => void;
  onRotateSelected: () => void;
  onToggleFitSelected: () => void;
  onDeleteSelected: () => void;
  onDetachSelectedFrame?: () => void;
  onMoveSelectedToPage?: (targetPageId: string) => void;
  onMoveMultiToPage?: (targetPageId: string) => void;
  onClearSelection: () => void;
  onCropSelected?: () => void;
  onReplacePhotoSelected?: (files: File[]) => void;
  onFlipSelected?: (axis: 'x' | 'y') => void;
  onDuplicateSelected?: () => void;
  onToggleLockSelected?: () => void;
  onToggleAspectLockSelected?: () => void;
  onReorderZIndex?: (action: ZOrderAction) => void;
  onUpdateStyleSelected?: (patch: Partial<ItemVisualStyle>) => void;
  onUpdateItemBounds?: (
    pageId: string,
    itemId: string,
    bounds: { x: number; y: number; width: number; height: number },
  ) => void;
  onAlignSelected?: (align: AlignKind) => void;
  onDistributeSelected?: (axis: DistributeKind) => void;
  onSpaceEvenlySelected?: (axis: DistributeKind, gapMm: number) => void;
  onMatchSizeSelected?: (kind: MatchSizeKind) => void;
  onUpdateLabel?: (pageId: string, labelId: string, patch: Partial<TextLabel>) => void;
  onUndoStroke: (pageId: string) => void;
  onClearStrokes: (pageId: string) => void;
  onToggleCutGuides?: (show: boolean) => void;
  onToggleGridOverlay?: (show: boolean) => void;
  onOrientationChange: (orientation: Orientation) => void;
  onOpenZineGuide: () => void;
}

function findPlainItemOnPage(
  page: MonthlyPage | ZinePage | null,
  pageId: string,
  itemId: string,
): FreeformItem | undefined {
  if (!page || page.id !== pageId || page.kind === 'zine') return undefined;
  if (page.kind === 'plain') {
    return page.items.find((i) => i.id === itemId);
  }
  return page.extraItems?.find((i) => i.id === itemId);
}

export function InspectorPanel({
  mode,
  orientation,
  showCutGuides = false,
  showGridOverlay = true,
  zinePhotosPerPage = 1,
  activePage,
  monthlyPages = [],
  selection,
  multiSelection = [],
  toolSettings,
  onAddPhotos,
  onAddFrame,
  onZinePhotosPerPageChange,
  onToolSettingsChange,
  onRotateSelected,
  onToggleFitSelected,
  onDeleteSelected,
  onDetachSelectedFrame,
  onMoveSelectedToPage,
  onMoveMultiToPage,
  onClearSelection,
  onCropSelected,
  onReplacePhotoSelected,
  onFlipSelected,
  onDuplicateSelected,
  onToggleLockSelected,
  onToggleAspectLockSelected,
  onReorderZIndex,
  onUpdateStyleSelected,
  onUpdateItemBounds,
  onAlignSelected,
  onDistributeSelected,
  onSpaceEvenlySelected,
  onMatchSizeSelected,
  onUpdateLabel,
  onUndoStroke,
  onClearStrokes,
  onToggleCutGuides,
  onToggleGridOverlay,
  onOrientationChange,
  onOpenZineGuide,
}: InspectorPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [targetPageId, setTargetPageId] = useState('');
  const [tidyAxis, setTidyAxis] = useState<DistributeKind>('horizontal');

  const activeTargets =
    multiSelection.length > 0
      ? multiSelection.filter((t): t is Exclude<SelectionTarget, null> => Boolean(t))
      : selection
        ? [selection]
        : [];
  const isMultiSelect = activeTargets.length >= 2;
  const isSwapArmed =
    !isMultiSelect && (selection?.kind === 'grid-slot' || selection?.kind === 'zine-page');

  const canMoveMonthly =
    mode === 'monthly' &&
    Boolean(isMultiSelect ? onMoveMultiToPage : onMoveSelectedToPage) &&
    monthlyPages.length > 1 &&
    activeTargets.length > 0 &&
    activeTargets.every((t) => t.kind !== 'zine-page');

  const sourcePageIdForMove = activeTargets[0]?.pageId ?? null;
  const moveCandidates = canMoveMonthly
    ? monthlyPages
        .map((page, index) => ({
          id: page.id,
          label: `Page ${index + 1} · ${page.kind === 'grid' ? 'Grid' : 'Plain'}`,
          isFull:
            activeTargets.some((t) => t.kind !== 'label') &&
            page.kind === 'grid' &&
            page.slots.every((s) => s !== null),
        }))
        .filter((opt) => opt.id !== sourcePageIdForMove)
    : [];

  useEffect(() => {
    const firstAvailable = moveCandidates.find((c) => !c.isFull) ?? moveCandidates[0];
    setTargetPageId(firstAvailable?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection?.kind, sourcePageIdForMove, monthlyPages.length, activeTargets.length]);

  // Resolve single selected target details
  let selectedKindLabel = 'Nothing selected';
  let singlePlainItem: FreeformItem | undefined;
  let singleGridSlot: GridSlotItem | undefined;
  let singleZineSlot: GridSlotItem | undefined;
  let singleLabel: TextLabel | undefined;

  if (!isMultiSelect && selection && activePage) {
    if (
      selection.kind === 'grid-slot' &&
      activePage.kind === 'grid' &&
      activePage.id === selection.pageId
    ) {
      const slot = activePage.slots[selection.slotIndex];
      if (slot) {
        singleGridSlot = slot;
        selectedKindLabel = `Slot ${selection.slotIndex + 1} (${slot.rotation}°)`;
      }
    } else if (selection.kind === 'plain-item') {
      const item = findPlainItemOnPage(activePage, selection.pageId, selection.itemId);
      if (item) {
        singlePlainItem = item;
        selectedKindLabel = `${item.photoId ? 'Photo' : 'Frame'} (${item.rotation}°)${item.locked ? ' · Locked' : ''}`;
      }
    } else if (
      selection.kind === 'zine-page' &&
      activePage.kind === 'zine' &&
      activePage.id === selection.pageId
    ) {
      const items = getZinePageItems(activePage, zinePhotosPerPage);
      const subIdx = selection.subSlotIndex ?? 0;
      const slot = zinePhotosPerPage > 1 ? items[subIdx] : (activePage.item ?? items[0]);
      if (slot) {
        singleZineSlot = slot;
        selectedKindLabel =
          zinePhotosPerPage > 1
            ? `Panel P${activePage.pageNumber} · Slot ${subIdx + 1} (${slot.rotation}°)`
            : `Panel P${activePage.pageNumber} (${slot.rotation}°)`;
      }
    } else if (selection.kind === 'label' && activePage.id === selection.pageId) {
      const label = activePage.labels.find((l) => l.id === selection.labelId);
      if (label) {
        singleLabel = label;
        selectedKindLabel = `Text label (${label.rotation}°)`;
      }
    }
  } else if (isMultiSelect) {
    selectedKindLabel = `${activeTargets.length} items selected`;
  }

  const singlePhotoOrSlot: ItemVisualStyle | undefined =
    singlePlainItem ?? singleGridSlot ?? singleZineSlot;
  const isLockedSingle = Boolean(singlePlainItem?.locked);
  const hasPhotoSingle = Boolean(
    singlePlainItem ? singlePlainItem.photoId : singleGridSlot || singleZineSlot,
  );
  const canRotate = isMultiSelect || Boolean(singlePhotoOrSlot || singleLabel);
  const canToggleFit = Boolean(singlePhotoOrSlot);
  const canDelete = isMultiSelect || Boolean(singlePhotoOrSlot || singleLabel);
  const canDetach = Boolean(singlePlainItem?.isFrame && singlePlainItem.photoId && onDetachSelectedFrame);
  const currentFitMode =
    singlePlainItem?.fitMode ?? singleGridSlot?.fitMode ?? singleZineSlot?.fitMode ?? 'cover';

  const multiPlainCount = activePage
    ? activeTargets.filter((t) => t.kind === 'plain-item' && t.pageId === activePage.id).length
    : 0;
  const multiAllLocked =
    activePage && multiPlainCount > 0
      ? activeTargets
          .filter((t): t is Extract<SelectionTarget, { kind: 'plain-item' }> =>
            Boolean(t.kind === 'plain-item' && t.pageId === activePage.id),
          )
          .every((t) => Boolean(findPlainItemOnPage(activePage, t.pageId, t.itemId)?.locked))
      : false;

  const pageMm =
    orientation === 'portrait' ? { width: 210, height: 297 } : { width: 297, height: 210 };

  const [mmDraft, setMmDraft] = useState<{ x: string; y: string; w: string; h: string }>({
    x: '',
    y: '',
    w: '',
    h: '',
  });

  useEffect(() => {
    if (!singlePlainItem) return;
    setMmDraft({
      x: (singlePlainItem.x * pageMm.width).toFixed(1),
      y: (singlePlainItem.y * pageMm.height).toFixed(1),
      w: (singlePlainItem.width * pageMm.width).toFixed(1),
      h: (singlePlainItem.height * pageMm.height).toFixed(1),
    });
  }, [
    singlePlainItem?.id,
    singlePlainItem?.x,
    singlePlainItem?.y,
    singlePlainItem?.width,
    singlePlainItem?.height,
    pageMm.width,
    pageMm.height,
  ]);

  const commitMmField = (field: 'x' | 'y' | 'w' | 'h') => {
    if (!singlePlainItem || !activePage || !onUpdateItemBounds || singlePlainItem.locked) return;
    const raw = Number.parseFloat(mmDraft[field]);
    if (!Number.isFinite(raw)) {
      setMmDraft({
        x: (singlePlainItem.x * pageMm.width).toFixed(1),
        y: (singlePlainItem.y * pageMm.height).toFixed(1),
        w: (singlePlainItem.width * pageMm.width).toFixed(1),
        h: (singlePlainItem.height * pageMm.height).toFixed(1),
      });
      return;
    }

    let x = singlePlainItem.x;
    let y = singlePlainItem.y;
    let width = singlePlainItem.width;
    let height = singlePlainItem.height;

    if (field === 'x') {
      x = Math.max(0, Math.min(1 - width, raw / pageMm.width));
    } else if (field === 'y') {
      y = Math.max(0, Math.min(1 - height, raw / pageMm.height));
    } else if (field === 'w') {
      const nextW = Math.max(0.02, Math.min(1 - x, raw / pageMm.width));
      if (singlePlainItem.aspectLocked !== false && singlePlainItem.width > 0) {
        const ratio = singlePlainItem.height / singlePlainItem.width;
        width = nextW;
        height = Math.min(1 - y, Math.max(0.02, nextW * ratio));
      } else {
        width = nextW;
      }
    } else if (field === 'h') {
      const nextH = Math.max(0.02, Math.min(1 - y, raw / pageMm.height));
      if (singlePlainItem.aspectLocked !== false && singlePlainItem.height > 0) {
        const ratio = singlePlainItem.width / singlePlainItem.height;
        height = nextH;
        width = Math.min(1 - x, Math.max(0.02, nextH * ratio));
      } else {
        height = nextH;
      }
    }

    onUpdateItemBounds(activePage.id, singlePlainItem.id, { x, y, width, height });
  };

  const strokeCount = activePage?.strokes.length ?? 0;

  return (
    <aside className="studio-inspector" aria-label="Inspector">
      <div className="inspector-section">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="visually-hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddPhotos(Array.from(e.target.files));
              e.target.value = '';
            }
          }}
        />
        <input
          ref={replaceInputRef}
          type="file"
          accept="image/*"
          className="visually-hidden"
          onChange={(e) => {
            if (onReplacePhotoSelected && e.target.files && e.target.files.length > 0) {
              onReplacePhotoSelected(Array.from(e.target.files));
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          className="btn btn-primary inspector-add-photos-btn"
          onClick={() => fileInputRef.current?.click()}
        >
          <Plus size={16} aria-hidden="true" />
          <span>Add Photos</span>
        </button>
      </div>

      <div className="inspector-section">
        <h2 className="inspector-heading">Tool</h2>
        <div className="tool-switcher" role="group" aria-label="Canvas tool">
          <button
            type="button"
            className={toolSettings.activeTool === 'select' ? 'tool-btn is-active' : 'tool-btn'}
            aria-pressed={toolSettings.activeTool === 'select'}
            onClick={() => onToolSettingsChange({ activeTool: 'select' })}
          >
            <MousePointer2 size={15} aria-hidden="true" />
            <span>Select</span>
          </button>
          <button
            type="button"
            className={toolSettings.activeTool === 'draw' ? 'tool-btn is-active' : 'tool-btn'}
            aria-pressed={toolSettings.activeTool === 'draw'}
            onClick={() => onToolSettingsChange({ activeTool: 'draw' })}
          >
            <PenTool size={15} aria-hidden="true" />
            <span>Draw</span>
          </button>
          <button
            type="button"
            className={toolSettings.activeTool === 'type' ? 'tool-btn is-active' : 'tool-btn'}
            aria-pressed={toolSettings.activeTool === 'type'}
            onClick={() => onToolSettingsChange({ activeTool: 'type' })}
          >
            <Type size={15} aria-hidden="true" />
            <span>Type</span>
          </button>
          <button
            type="button"
            className={
              toolSettings.activeTool === 'delete' ? 'tool-btn is-active is-delete' : 'tool-btn'
            }
            aria-pressed={toolSettings.activeTool === 'delete'}
            onClick={() => onToolSettingsChange({ activeTool: 'delete' })}
          >
            <Trash2 size={15} aria-hidden="true" />
            <span>Delete</span>
          </button>
        </div>

        {toolSettings.activeTool === 'delete' && (
          <p className="inspector-hint">
            Click any photo, slot, or frame on the sheet to remove it. Press Esc to exit.
          </p>
        )}

        {toolSettings.activeTool === 'draw' && (
          <div className="inspector-subpanel">
            <div className="inspector-row">
              <span className="inspector-sublabel">Ink</span>
              <div className="swatch-row">
                {INK_COLORS.map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    className={
                      toolSettings.inkColor === swatch.hex ? 'swatch-btn is-active' : 'swatch-btn'
                    }
                    style={{ backgroundColor: swatch.hex }}
                    aria-label={swatch.label}
                    title={swatch.label}
                    aria-pressed={toolSettings.inkColor === swatch.hex}
                    onClick={() => onToolSettingsChange({ inkColor: swatch.hex })}
                  />
                ))}
              </div>
            </div>

            <div className="inspector-row">
              <span className="inspector-sublabel">Weight</span>
              <div className="chip-row">
                {INK_WIDTHS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={toolSettings.inkWidthPt === w ? 'chip-btn is-active' : 'chip-btn'}
                    aria-pressed={toolSettings.inkWidthPt === w}
                    onClick={() => onToolSettingsChange({ inkWidthPt: w })}
                  >
                    {w}pt
                  </button>
                ))}
              </div>
            </div>

            {activePage && (
              <div className="inspector-action-pair">
                <button
                  type="button"
                  className="btn"
                  disabled={strokeCount === 0}
                  onClick={() => onUndoStroke(activePage.id)}
                >
                  <Undo2 size={14} aria-hidden="true" />
                  <span>Undo Stroke</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={strokeCount === 0}
                  onClick={() => onClearStrokes(activePage.id)}
                >
                  <Eraser size={14} aria-hidden="true" />
                  <span>Clear Ink</span>
                </button>
              </div>
            )}
          </div>
        )}

        {toolSettings.activeTool === 'type' && (
          <div className="inspector-subpanel">
            <div className="inspector-row">
              <span className="inspector-sublabel">Font</span>
              <div className="chip-row">
                {(['serif', 'sans', 'mono'] as const).map((family) => (
                  <button
                    key={family}
                    type="button"
                    className={
                      toolSettings.fontFamily === family ? 'chip-btn is-active' : 'chip-btn'
                    }
                    aria-pressed={toolSettings.fontFamily === family}
                    onClick={() => onToolSettingsChange({ fontFamily: family })}
                  >
                    {family === 'serif' ? 'Serif' : family === 'sans' ? 'Sans' : 'Mono'}
                  </button>
                ))}
              </div>
            </div>

            <div className="inspector-row">
              <span className="inspector-sublabel">Size</span>
              <div className="chip-row">
                {FONT_SIZES.map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    className={toolSettings.fontSizePt === pt ? 'chip-btn is-active' : 'chip-btn'}
                    aria-pressed={toolSettings.fontSizePt === pt}
                    onClick={() => onToolSettingsChange({ fontSizePt: pt })}
                  >
                    {pt}
                  </button>
                ))}
              </div>
            </div>

            <div className="inspector-row">
              <span className="inspector-sublabel">Color</span>
              <div className="swatch-row">
                {INK_COLORS.map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    className={
                      toolSettings.inkColor === swatch.hex ? 'swatch-btn is-active' : 'swatch-btn'
                    }
                    style={{ backgroundColor: swatch.hex }}
                    aria-label={swatch.label}
                    title={swatch.label}
                    aria-pressed={toolSettings.inkColor === swatch.hex}
                    onClick={() => onToolSettingsChange({ inkColor: swatch.hex })}
                  />
                ))}
              </div>
            </div>

            <p className="inspector-hint">Click anywhere on the sheet to place text.</p>
          </div>
        )}
      </div>

      <div className="inspector-section">
        <div className="inspector-section-header">
          <h2 className="inspector-heading">Selection</h2>
          <span className="inspector-status">{selectedKindLabel}</span>
        </div>

        {isSwapArmed && (
          <div className="inspector-swap-hint" role="status">
            <span>Tap another slot to swap, or Esc to cancel</span>
            <button type="button" className="inspector-cancel-link" onClick={onClearSelection}>
              Cancel
            </button>
          </div>
        )}

        {/* Multi-selection panel */}
        {isMultiSelect && (
          <>
            <div className="inspector-actions-two">
              <button type="button" className="btn" onClick={onRotateSelected}>
                <RotateCw size={14} aria-hidden="true" />
                <span>Rotate 90°</span>
              </button>
              {onFlipSelected && (
                <button type="button" className="btn" onClick={() => onFlipSelected('x')}>
                  <FlipHorizontal2 size={14} aria-hidden="true" />
                  <span>Flip H</span>
                </button>
              )}
              <button type="button" className="btn" onClick={onToggleFitSelected}>
                <Maximize2 size={14} aria-hidden="true" />
                <span>Fit / Fill</span>
              </button>
              {onToggleLockSelected && multiPlainCount > 0 && (
                <button type="button" className="btn" onClick={onToggleLockSelected}>
                  {multiAllLocked ? <Unlock size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />}
                  <span>{multiAllLocked ? 'Unlock' : 'Lock'}</span>
                </button>
              )}
              {onDuplicateSelected && (
                <button type="button" className="btn" onClick={onDuplicateSelected}>
                  <Copy size={14} aria-hidden="true" />
                  <span>Duplicate</span>
                </button>
              )}
              <button
                type="button"
                className="btn inspector-delete-btn"
                onClick={onDeleteSelected}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>

            {multiPlainCount >= 2 && (onAlignSelected || onDistributeSelected || onMatchSizeSelected || onSpaceEvenlySelected) && (
              <>
                <div className="inspector-divider" />
                <span className="inspector-sublabel">Align &amp; Distribute</span>

                {onAlignSelected && (
                  <div className="inspector-align-grid" role="group" aria-label="Align selection">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onAlignSelected('left')}
                      title="Align left"
                      aria-label="Align left"
                    >
                      <AlignStartVertical size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onAlignSelected('center')}
                      title="Align center"
                      aria-label="Align center"
                    >
                      <AlignCenterVertical size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onAlignSelected('right')}
                      title="Align right"
                      aria-label="Align right"
                    >
                      <AlignEndVertical size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onAlignSelected('top')}
                      title="Align top"
                      aria-label="Align top"
                    >
                      <AlignStartHorizontal size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onAlignSelected('middle')}
                      title="Align middle"
                      aria-label="Align middle"
                    >
                      <AlignCenterHorizontal size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onAlignSelected('bottom')}
                      title="Align bottom"
                      aria-label="Align bottom"
                    >
                      <AlignEndHorizontal size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}

                {onDistributeSelected && (
                  <div className="inspector-actions-two">
                    <button
                      type="button"
                      className="btn"
                      disabled={multiPlainCount < 3}
                      onClick={() => onDistributeSelected('horizontal')}
                    >
                      <AlignHorizontalSpaceAround size={14} aria-hidden="true" />
                      <span>Distribute H</span>
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={multiPlainCount < 3}
                      onClick={() => onDistributeSelected('vertical')}
                    >
                      <AlignVerticalSpaceAround size={14} aria-hidden="true" />
                      <span>Distribute V</span>
                    </button>
                  </div>
                )}

                {onMatchSizeSelected && (
                  <div className="inspector-actions-two">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onMatchSizeSelected('width')}
                    >
                      <span>Match Width</span>
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onMatchSizeSelected('height')}
                    >
                      <span>Match Height</span>
                    </button>
                  </div>
                )}

                {onSpaceEvenlySelected && (
                  <div className="inspector-row">
                    <div className="chip-row" role="group" aria-label="Tidy axis">
                      <button
                        type="button"
                        className={tidyAxis === 'horizontal' ? 'chip-btn is-active' : 'chip-btn'}
                        onClick={() => setTidyAxis('horizontal')}
                      >
                        Gap H
                      </button>
                      <button
                        type="button"
                        className={tidyAxis === 'vertical' ? 'chip-btn is-active' : 'chip-btn'}
                        onClick={() => setTidyAxis('vertical')}
                      >
                        Gap V
                      </button>
                    </div>
                    <div className="chip-row">
                      {TIDY_GAPS_MM.map((gap) => (
                        <button
                          key={gap}
                          type="button"
                          className="chip-btn"
                          onClick={() => onSpaceEvenlySelected(tidyAxis, gap)}
                        >
                          {gap}mm
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* Single label editor */}
        {!isMultiSelect && singleLabel && activePage && (
          <div className="inspector-subpanel">
            <label htmlFor="inspector-label-text" className="inspector-sublabel">
              Text
            </label>
            <input
              id="inspector-label-text"
              type="text"
              className="input"
              value={singleLabel.text}
              onChange={(e) =>
                onUpdateLabel?.(activePage.id, singleLabel!.id, { text: e.target.value })
              }
            />

            <div className="inspector-row">
              <span className="inspector-sublabel">Font</span>
              <div className="chip-row">
                {(['serif', 'sans', 'mono'] as const).map((family) => (
                  <button
                    key={family}
                    type="button"
                    className={
                      singleLabel!.fontFamily === family ? 'chip-btn is-active' : 'chip-btn'
                    }
                    aria-pressed={singleLabel!.fontFamily === family}
                    onClick={() =>
                      onUpdateLabel?.(activePage.id, singleLabel!.id, { fontFamily: family })
                    }
                  >
                    {family === 'serif' ? 'Serif' : family === 'sans' ? 'Sans' : 'Mono'}
                  </button>
                ))}
              </div>
            </div>

            <div className="inspector-row">
              <span className="inspector-sublabel">Size</span>
              <div className="chip-row">
                {FONT_SIZES.map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    className={singleLabel!.fontSizePt === pt ? 'chip-btn is-active' : 'chip-btn'}
                    aria-pressed={singleLabel!.fontSizePt === pt}
                    onClick={() =>
                      onUpdateLabel?.(activePage.id, singleLabel!.id, { fontSizePt: pt })
                    }
                  >
                    {pt}
                  </button>
                ))}
              </div>
            </div>

            <div className="inspector-row">
              <span className="inspector-sublabel">Color</span>
              <div className="swatch-row">
                {INK_COLORS.map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    className={
                      singleLabel!.color === swatch.hex ? 'swatch-btn is-active' : 'swatch-btn'
                    }
                    style={{ backgroundColor: swatch.hex }}
                    aria-label={swatch.label}
                    title={swatch.label}
                    aria-pressed={singleLabel!.color === swatch.hex}
                    onClick={() =>
                      onUpdateLabel?.(activePage.id, singleLabel!.id, { color: swatch.hex })
                    }
                  />
                ))}
              </div>
            </div>

            <div className="inspector-actions-two">
              <button type="button" className="btn" onClick={onRotateSelected}>
                <RotateCw size={14} aria-hidden="true" />
                <span>Rotate 90°</span>
              </button>
              {onDuplicateSelected && (
                <button type="button" className="btn" onClick={onDuplicateSelected}>
                  <Copy size={14} aria-hidden="true" />
                  <span>Duplicate</span>
                </button>
              )}
              <button
                type="button"
                className="btn inspector-delete-btn"
                onClick={onDeleteSelected}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        )}

        {/* Single photo / frame / slot / zine slot OR empty selection state */}
        {!isMultiSelect && !singleLabel && (
          <>
            <div className="inspector-actions-two">
              {onCropSelected && (
                <button
                  type="button"
                  className="btn"
                  disabled={!hasPhotoSingle}
                  onClick={onCropSelected}
                >
                  <Crop size={14} aria-hidden="true" />
                  <span>Crop</span>
                </button>
              )}

              {onReplacePhotoSelected && (
                <button
                  type="button"
                  className="btn"
                  disabled={!singlePhotoOrSlot || isLockedSingle}
                  onClick={() => replaceInputRef.current?.click()}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{hasPhotoSingle ? 'Replace' : 'Add Photo'}</span>
                </button>
              )}

              <button
                type="button"
                className="btn"
                disabled={!canRotate || isLockedSingle}
                onClick={onRotateSelected}
              >
                <RotateCw size={14} aria-hidden="true" />
                <span>Rotate 90°</span>
              </button>

              <button
                type="button"
                className="btn"
                disabled={!canToggleFit}
                onClick={onToggleFitSelected}
              >
                {currentFitMode === 'cover' ? (
                  <Minimize2 size={14} aria-hidden="true" />
                ) : (
                  <Maximize2 size={14} aria-hidden="true" />
                )}
                <span>{currentFitMode === 'cover' ? 'Fit' : 'Fill'}</span>
              </button>

              {onFlipSelected && (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={!singlePhotoOrSlot || isLockedSingle}
                    onClick={() => onFlipSelected('x')}
                  >
                    <FlipHorizontal2 size={14} aria-hidden="true" />
                    <span>Flip H</span>
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={!singlePhotoOrSlot || isLockedSingle}
                    onClick={() => onFlipSelected('y')}
                  >
                    <FlipVertical2 size={14} aria-hidden="true" />
                    <span>Flip V</span>
                  </button>
                </>
              )}

              {onDuplicateSelected && (
                <button
                  type="button"
                  className="btn"
                  disabled={!singlePlainItem && !singleGridSlot}
                  onClick={onDuplicateSelected}
                >
                  <Copy size={14} aria-hidden="true" />
                  <span>Duplicate</span>
                </button>
              )}

              <button
                type="button"
                className="btn inspector-delete-btn"
                disabled={!canDelete || isLockedSingle}
                onClick={onDeleteSelected}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>

            {canDetach && (
              <button type="button" className="btn" onClick={onDetachSelectedFrame}>
                <Unlink size={14} aria-hidden="true" />
                <span>Detach Photo</span>
              </button>
            )}

            {singlePlainItem && (
              <>
                <div className="inspector-divider" />
                <div className="inspector-actions-two">
                  {onToggleLockSelected && (
                    <button
                      type="button"
                      className={`btn${singlePlainItem.locked ? ' is-active' : ''}`}
                      aria-pressed={Boolean(singlePlainItem.locked)}
                      onClick={onToggleLockSelected}
                    >
                      {singlePlainItem.locked ? (
                        <Lock size={14} aria-hidden="true" />
                      ) : (
                        <Unlock size={14} aria-hidden="true" />
                      )}
                      <span>{singlePlainItem.locked ? 'Locked' : 'Lock'}</span>
                    </button>
                  )}
                  {onToggleAspectLockSelected && (
                    <button
                      type="button"
                      className="btn"
                      aria-pressed={singlePlainItem.aspectLocked !== false}
                      onClick={onToggleAspectLockSelected}
                    >
                      <span>
                        {singlePlainItem.aspectLocked !== false ? 'Aspect Locked' : 'Free Resize'}
                      </span>
                    </button>
                  )}
                </div>

                {onReorderZIndex && (
                  <div className="inspector-orientation-block">
                    <span className="inspector-sublabel">Layer</span>
                    <div className="inspector-layer-row">
                      <button
                        type="button"
                        className="btn"
                        onClick={() => onReorderZIndex('back')}
                        title="Send to back"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => onReorderZIndex('backward')}
                        title="Send backward"
                      >
                        Bwd
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => onReorderZIndex('forward')}
                        title="Bring forward"
                      >
                        Fwd
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => onReorderZIndex('front')}
                        title="Bring to front"
                      >
                        Front
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {singlePhotoOrSlot && onUpdateStyleSelected && (
              <>
                <div className="inspector-divider" />
                <span className="inspector-sublabel">Frame &amp; Clipping</span>

                <div className="chip-row" style={{ flexWrap: 'wrap' }}>
                  {CLIP_SHAPES.map((shape) => {
                    const active = (singlePhotoOrSlot.clipShape ?? 'rect') === shape.id;
                    return (
                      <button
                        key={shape.id}
                        type="button"
                        className={active ? 'chip-btn is-active' : 'chip-btn'}
                        aria-pressed={active}
                        onClick={() => onUpdateStyleSelected({ clipShape: shape.id })}
                      >
                        {shape.label}
                      </button>
                    );
                  })}
                </div>

                {(singlePhotoOrSlot.clipShape ?? 'rect') === 'rounded' && (
                  <div className="inspector-orientation-block">
                    <div className="inspector-row">
                      <span className="inspector-sublabel">Corner Radius</span>
                      <div className="chip-row">
                        {CORNER_RADII.map((pt) => (
                          <button
                            key={pt}
                            type="button"
                            className={
                              (singlePhotoOrSlot.cornerRadiusPt ?? 12) === pt
                                ? 'chip-btn is-active'
                                : 'chip-btn'
                            }
                            onClick={() => onUpdateStyleSelected({ cornerRadiusPt: pt })}
                          >
                            {pt}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="inspector-slider-row">
                      <input
                        type="range"
                        min={0}
                        max={48}
                        step={1}
                        aria-label="Corner radius in points"
                        className="inspector-slider"
                        value={singlePhotoOrSlot.cornerRadiusPt ?? 12}
                        onChange={(e) =>
                          onUpdateStyleSelected({ cornerRadiusPt: Number(e.target.value) })
                        }
                      />
                      <span className="inspector-slider-value">
                        {singlePhotoOrSlot.cornerRadiusPt ?? 12}pt
                      </span>
                    </div>
                  </div>
                )}

                <div className="inspector-row">
                  <span className="inspector-sublabel">Border</span>
                  <div className="chip-row">
                    {BORDER_WIDTHS.map((pt) => (
                      <button
                        key={pt}
                        type="button"
                        className={
                          (singlePhotoOrSlot.borderWidthPt ?? 0) === pt
                            ? 'chip-btn is-active'
                            : 'chip-btn'
                        }
                        onClick={() => onUpdateStyleSelected({ borderWidthPt: pt })}
                      >
                        {pt}pt
                      </button>
                    ))}
                  </div>
                </div>

                {(singlePhotoOrSlot.borderWidthPt ?? 0) > 0 && (
                  <div className="inspector-row">
                    <span className="inspector-sublabel">Border Color</span>
                    <div className="swatch-row">
                      {BORDER_COLORS.map((swatch) => (
                        <button
                          key={swatch.hex}
                          type="button"
                          className={
                            (singlePhotoOrSlot.borderColor ?? '#FFFFFF').toUpperCase() === swatch.hex
                              ? 'swatch-btn is-active'
                              : 'swatch-btn'
                          }
                          style={{ backgroundColor: swatch.hex }}
                          aria-label={swatch.label}
                          title={swatch.label}
                          onClick={() => onUpdateStyleSelected({ borderColor: swatch.hex })}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="inspector-orientation-block">
                  <span className="inspector-sublabel">Opacity</span>
                  <div className="inspector-slider-row">
                    <input
                      type="range"
                      min={20}
                      max={100}
                      step={5}
                      aria-label="Photo opacity"
                      className="inspector-slider"
                      value={Math.round((singlePhotoOrSlot.opacity ?? 1) * 100)}
                      onChange={(e) =>
                        onUpdateStyleSelected({ opacity: Number(e.target.value) / 100 })
                      }
                    />
                    <span className="inspector-slider-value">
                      {Math.round((singlePhotoOrSlot.opacity ?? 1) * 100)}%
                    </span>
                  </div>
                </div>
              </>
            )}

            {singlePlainItem && onUpdateItemBounds && (
              <>
                <div className="inspector-divider" />
                <span className="inspector-sublabel">Size &amp; Position (mm)</span>
                <div className="inspector-mm-grid">
                  {(['x', 'y', 'w', 'h'] as const).map((field) => (
                    <label key={field} className="inspector-mm-field">
                      <span>{field.toUpperCase()}</span>
                      <input
                        type="number"
                        step="0.5"
                        className="input"
                        disabled={Boolean(singlePlainItem?.locked)}
                        value={mmDraft[field]}
                        onChange={(e) =>
                          setMmDraft((prev) => ({ ...prev, [field]: e.target.value }))
                        }
                        onBlur={() => commitMmField(field)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.currentTarget.blur();
                          }
                        }}
                      />
                    </label>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {canMoveMonthly && moveCandidates.length > 0 && (
          <div className="inspector-move-block">
            <label htmlFor="inspector-move-select" className="inspector-sublabel">
              Move to page
            </label>
            <div className="inspector-move-row">
              <select
                id="inspector-move-select"
                className="select inspector-move-select"
                value={targetPageId}
                onChange={(e) => setTargetPageId(e.target.value)}
              >
                {moveCandidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id} disabled={candidate.isFull}>
                    {candidate.label}
                    {candidate.isFull ? ' (Full)' : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn"
                disabled={
                  !targetPageId ||
                  moveCandidates.some((c) => c.id === targetPageId && c.isFull)
                }
                onClick={() => {
                  if (isMultiSelect) onMoveMultiToPage?.(targetPageId);
                  else onMoveSelectedToPage?.(targetPageId);
                }}
              >
                <ArrowRightLeft size={14} aria-hidden="true" />
                <span>Move</span>
              </button>
            </div>
            {selection?.kind === 'plain-item' && !isMultiSelect && (
              <p className="inspector-hint">
                Or drag the photo directly onto a page in the left rail.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="inspector-section">
        <h2 className="inspector-heading">Sheet</h2>

        {onToggleCutGuides && (
          <label className="inspector-toggle-row">
            <span className="inspector-toggle-label">
              <Scissors size={14} aria-hidden="true" />
              <span>Cut guides</span>
            </span>
            <input
              type="checkbox"
              checked={showCutGuides}
              onChange={(e) => onToggleCutGuides(e.target.checked)}
            />
          </label>
        )}

        {mode === 'monthly' && onToggleGridOverlay && (
          <label className="inspector-toggle-row">
            <span className="inspector-toggle-label">
              <span>Show Grid</span>
            </span>
            <input
              type="checkbox"
              checked={showGridOverlay}
              onChange={(e) => onToggleGridOverlay(e.target.checked)}
            />
          </label>
        )}

        {mode === 'monthly' && onAddFrame && (
          <div className="inspector-orientation-block">
            <span className="inspector-sublabel">
              <Frame size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 4 }} />
              Add Frame
            </span>
            <div className="chip-row" style={{ flexWrap: 'wrap' }}>
              {FRAME_PRESETS.map((preset) => (
                <button
                  key={preset.ratio}
                  type="button"
                  className="chip-btn"
                  onClick={() => onAddFrame(preset.ratio)}
                >
                  + {preset.label}
                </button>
              ))}
            </div>
            <p className="inspector-hint">
              Drag edges to duplicate a strip. Hold Shift + corner for a grid.
            </p>
          </div>
        )}

        {mode === 'monthly' ? (
          <div className="inspector-orientation-block">
            <span className="inspector-sublabel">Orientation</span>
            <div className="segmented-control">
              <button
                type="button"
                className={orientation === 'portrait' ? 'segmented-btn is-active' : 'segmented-btn'}
                aria-pressed={orientation === 'portrait'}
                onClick={() => onOrientationChange('portrait')}
              >
                5×4 Portrait
              </button>
              <button
                type="button"
                className={orientation === 'landscape' ? 'segmented-btn is-active' : 'segmented-btn'}
                aria-pressed={orientation === 'landscape'}
                onClick={() => onOrientationChange('landscape')}
              >
                4×5 Landscape
              </button>
            </div>
          </div>
        ) : (
          <>
            {onZinePhotosPerPageChange && (
              <div className="inspector-orientation-block">
                <span className="inspector-sublabel">Photos per page</span>
                <div className="segmented-control">
                  {([1, 2, 4, 6] as const).map((count) => (
                    <button
                      key={count}
                      type="button"
                      className={
                        zinePhotosPerPage === count ? 'segmented-btn is-active' : 'segmented-btn'
                      }
                      aria-pressed={zinePhotosPerPage === count}
                      onClick={() => onZinePhotosPerPageChange(count)}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button type="button" className="btn inspector-guide-btn" onClick={onOpenZineGuide}>
              <BookOpen size={15} aria-hidden="true" />
              <span>Folding &amp; Cutting Guide</span>
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
