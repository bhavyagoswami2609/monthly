import { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  Eraser,
  Frame,
  Maximize2,
  Minimize2,
  MousePointer2,
  PenTool,
  Plus,
  RotateCw,
  Trash2,
  Type,
  Undo2,
  Unlink,
} from 'lucide-react';
import type {
  AppMode,
  AspectClass,
  MonthlyPage,
  Orientation,
  SelectionTarget,
  ToolSettings,
  ZinePage,
  ZinePhotosPerPage,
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

const INK_WIDTHS = [2, 4, 7] as const;
const FONT_SIZES = [14, 18, 24, 32] as const;

export interface InspectorPanelProps {
  mode: AppMode;
  orientation: Orientation;
  showCutGuides?: boolean;
  showGridOverlay?: boolean;
  keepRatioPagesSeparate?: boolean;
  zinePhotosPerPage?: ZinePhotosPerPage;
  activePage: MonthlyPage | ZinePage | null;
  monthlyPages?: MonthlyPage[];
  selection: SelectionTarget;
  toolSettings: ToolSettings;
  onAddPhotos: (files: File[]) => void;
  onAddFrame?: (aspectClass: AspectClass) => void;
  onToggleKeepRatioSeparate?: (separate: boolean) => void;
  onZinePhotosPerPageChange?: (count: ZinePhotosPerPage) => void;
  onToolSettingsChange: (patch: Partial<ToolSettings>) => void;
  onRotateSelected: () => void;
  onToggleFitSelected: () => void;
  onDeleteSelected: () => void;
  onDetachSelectedFrame?: () => void;
  onMoveSelectedToPage?: (targetPageId: string) => void;
  onClearSelection: () => void;
  onUndoStroke: (pageId: string) => void;
  onClearStrokes: (pageId: string) => void;
  onToggleCutGuides?: (show: boolean) => void;
  onToggleGridOverlay?: (show: boolean) => void;
  onOrientationChange: (orientation: Orientation) => void;
  onOpenZineGuide: () => void;
}

export function InspectorPanel({
  mode,
  orientation,
  showGridOverlay = true,
  keepRatioPagesSeparate = false,
  zinePhotosPerPage = 1,
  activePage,
  monthlyPages = [],
  selection,
  toolSettings,
  onAddPhotos,
  onAddFrame,
  onToggleKeepRatioSeparate,
  onZinePhotosPerPageChange,
  onToolSettingsChange,
  onRotateSelected,
  onToggleFitSelected,
  onDeleteSelected,
  onDetachSelectedFrame,
  onMoveSelectedToPage,
  onClearSelection,
  onUndoStroke,
  onClearStrokes,
  onToggleGridOverlay,
  onOrientationChange,
  onOpenZineGuide,
}: InspectorPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [targetPageId, setTargetPageId] = useState('');

  const isSwapArmed = selection?.kind === 'grid-slot' || selection?.kind === 'zine-page';
  const canMoveMonthly =
    mode === 'monthly' &&
    Boolean(onMoveSelectedToPage) &&
    monthlyPages.length > 1 &&
    selection !== null &&
    selection.kind !== 'zine-page';

  const moveCandidates = canMoveMonthly
    ? monthlyPages
        .map((page, index) => ({
          id: page.id,
          label: `Page ${index + 1} · ${page.kind === 'grid' ? 'Grid' : 'Plain'}`,
          isFull:
            selection.kind !== 'label' &&
            page.kind === 'grid' &&
            page.slots.every((s) => s !== null),
        }))
        .filter((opt) => opt.id !== selection.pageId)
    : [];

  useEffect(() => {
    const firstAvailable = moveCandidates.find((c) => !c.isFull) ?? moveCandidates[0];
    setTargetPageId(firstAvailable?.id ?? '');
    // Reset target when selection or page list changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection?.kind, selection && 'pageId' in selection ? selection.pageId : null, monthlyPages.length]);

  // Determine whether current selection points to an editable photo/label on a page
  let selectedKindLabel = 'Nothing selected';
  let canRotate = false;
  let canToggleFit = false;
  let canDelete = false;
  let canDetach = false;
  let currentFitMode: 'cover' | 'contain' = 'cover';

  if (selection && activePage) {
    if (selection.kind === 'grid-slot' && activePage.kind === 'grid' && activePage.id === selection.pageId) {
      const slot = activePage.slots[selection.slotIndex];
      if (slot) {
        selectedKindLabel = `Slot ${selection.slotIndex + 1} (${slot.rotation}°)`;
        canRotate = true;
        canToggleFit = true;
        canDelete = true;
        currentFitMode = slot.fitMode;
      }
    } else if (selection.kind === 'grid-slot') {
      selectedKindLabel = `Slot ${selection.slotIndex + 1} armed`;
      canRotate = true;
      canToggleFit = true;
      canDelete = true;
    } else if (
      selection.kind === 'plain-item' &&
      activePage.kind === 'plain' &&
      activePage.id === selection.pageId
    ) {
      const item = activePage.items.find((i) => i.id === selection.itemId);
      if (item) {
        selectedKindLabel = `Photo (${item.rotation}°)`;
        canRotate = true;
        canToggleFit = true;
        canDelete = true;
        canDetach = Boolean(item.isFrame && item.photoId && onDetachSelectedFrame);
        currentFitMode = item.fitMode;
      }
    } else if (
      selection.kind === 'zine-page' &&
      activePage.kind === 'zine' &&
      activePage.id === selection.pageId
    ) {
      if (activePage.item) {
        selectedKindLabel = `Panel P${activePage.pageNumber} (${activePage.item.rotation}°)`;
        canRotate = true;
        canToggleFit = true;
        canDelete = true;
        currentFitMode = activePage.item.fitMode;
      }
    } else if (selection.kind === 'zine-page') {
      selectedKindLabel = 'Zine panel armed';
      canRotate = true;
      canToggleFit = true;
      canDelete = true;
    } else if (selection.kind === 'label' && activePage.id === selection.pageId) {
      const label = activePage.labels.find((l) => l.id === selection.labelId);
      if (label) {
        selectedKindLabel = `Text label (${label.rotation}°)`;
        canRotate = true;
        canDelete = true;
      }
    }
  } else if (isSwapArmed && selection) {
    selectedKindLabel =
      selection.kind === 'grid-slot'
        ? `Slot ${selection.slotIndex + 1} armed`
        : 'Zine panel armed';
    canRotate = true;
    canToggleFit = true;
    canDelete = true;
  }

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

        <div className="inspector-actions-grid">
          <button
            type="button"
            className="btn"
            disabled={!canRotate}
            onClick={onRotateSelected}
          >
            <RotateCw size={15} aria-hidden="true" />
            <span>Rotate 90°</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!canToggleFit}
            onClick={onToggleFitSelected}
          >
            {currentFitMode === 'cover' ? (
              <Minimize2 size={15} aria-hidden="true" />
            ) : (
              <Maximize2 size={15} aria-hidden="true" />
            )}
            <span>{currentFitMode === 'cover' ? 'Fit (Contain)' : 'Fill (Cover)'}</span>
          </button>

          {canDetach && (
            <button
              type="button"
              className="btn"
              onClick={onDetachSelectedFrame}
            >
              <Unlink size={15} aria-hidden="true" />
              <span>Detach Photo</span>
            </button>
          )}

          <button
            type="button"
            className="btn inspector-delete-btn"
            disabled={!canDelete}
            onClick={onDeleteSelected}
          >
            <Trash2 size={15} aria-hidden="true" />
            <span>Delete</span>
          </button>
        </div>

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
                onClick={() => onMoveSelectedToPage?.(targetPageId)}
              >
                <ArrowRightLeft size={14} aria-hidden="true" />
                <span>Move</span>
              </button>
            </div>
            {selection?.kind === 'plain-item' && (
              <p className="inspector-hint">
                Or drag the photo directly onto a page in the left rail.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="inspector-section">
        <h2 className="inspector-heading">Sheet</h2>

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

        {mode === 'monthly' && onToggleKeepRatioSeparate && (
          <label className="inspector-toggle-row">
            <span className="inspector-toggle-label">
              <span>Separate ratio pages</span>
            </span>
            <input
              type="checkbox"
              checked={keepRatioPagesSeparate}
              onChange={(e) => onToggleKeepRatioSeparate(e.target.checked)}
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
