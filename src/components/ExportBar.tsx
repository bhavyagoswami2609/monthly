import { ArrowLeft, BookOpen, Download, HelpCircle, Layers, Printer, Redo2, Undo2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AppMode, ExportFormat } from '../types/project';
import { ThemeToggle } from './ThemeToggle';

export type CanvasZoom = 'fit' | 0.75 | 1 | 1.25 | 1.5;

export interface ExportBarProps {
  title: string;
  mode: AppMode;
  format: ExportFormat;
  isExporting?: boolean;
  canExport?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  zoom?: CanvasZoom;
  layersOpen?: boolean;
  layersCount?: number;
  layersPopover?: ReactNode;
  onBackHome: () => void;
  onTitleChange: (title: string) => void;
  onFormatChange: (format: ExportFormat) => void;
  onExport: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onZoomChange?: (zoom: CanvasZoom) => void;
  onToggleLayers?: () => void;
  onOpenShortcuts?: () => void;
  onOpenZineGuide?: () => void;
}

export function ExportBar({
  title,
  mode,
  format,
  isExporting = false,
  canExport = true,
  canUndo = false,
  canRedo = false,
  zoom = 'fit',
  layersOpen = false,
  layersCount,
  layersPopover,
  onBackHome,
  onTitleChange,
  onFormatChange,
  onExport,
  onUndo,
  onRedo,
  onZoomChange,
  onToggleLayers,
  onOpenShortcuts,
  onOpenZineGuide,
}: ExportBarProps) {
  return (
    <header className="studio-topbar">
      <div className="studio-topbar-left">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onBackHome}
          aria-label="Back to home and past builds"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span className="topbar-back-label">Builds</span>
        </button>

        <div className="topbar-divider" aria-hidden="true" />

        <input
          type="text"
          className="input topbar-title-input"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="Untitled print"
          aria-label="Project title and export filename"
        />

        <span className="topbar-mode-tag">
          {mode === 'monthly' ? 'Monthly Print' : 'Mini-Zine'}
        </span>
      </div>

      <div className="studio-topbar-right">
        {(onUndo || onRedo) && (
          <div className="topbar-undo-group" role="group" aria-label="History">
            <button
              type="button"
              className="btn btn-ghost topbar-history-btn"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (⌘Z)"
              aria-label="Undo"
            >
              <Undo2 size={15} aria-hidden="true" />
              <span className="topbar-history-label">Undo</span>
            </button>
            <span className="topbar-history-divider" aria-hidden="true" />
            <button
              type="button"
              className="btn btn-ghost topbar-history-btn"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (⌘⇧Z)"
              aria-label="Redo"
            >
              <Redo2 size={15} aria-hidden="true" />
              <span className="topbar-history-label">Redo</span>
            </button>
          </div>
        )}

        {onToggleLayers && (
          <div className="topbar-layers-wrap">
            <button
              type="button"
              className={`btn${layersOpen ? ' is-active-toggle' : ''}`}
              onClick={onToggleLayers}
              aria-expanded={layersOpen}
              aria-label="Toggle layers menu"
              title="Layers"
            >
              <Layers size={15} aria-hidden="true" />
              <span className="topbar-layers-label">
                Layers{layersCount !== undefined && layersCount > 0 ? ` (${layersCount})` : ''}
              </span>
            </button>
            {layersPopover}
          </div>
        )}

        {onZoomChange && (
          <>
            <label className="visually-hidden" htmlFor="canvas-zoom-select">
              Canvas zoom
            </label>
            <select
              id="canvas-zoom-select"
              className="input topbar-zoom-select"
              value={String(zoom)}
              onChange={(e) => {
                const raw = e.target.value;
                onZoomChange(raw === 'fit' ? 'fit' : (Number(raw) as CanvasZoom));
              }}
              aria-label="Canvas zoom"
            >
              <option value="fit">Fit</option>
              <option value="0.75">75%</option>
              <option value="1">100%</option>
              <option value="1.25">125%</option>
              <option value="1.5">150%</option>
            </select>
          </>
        )}

        {mode === 'zine' && onOpenZineGuide && (
          <button
            type="button"
            className="btn"
            onClick={onOpenZineGuide}
          >
            <BookOpen size={16} aria-hidden="true" />
            <span className="topbar-guide-label">Folding Guide</span>
          </button>
        )}

        <label className="visually-hidden" htmlFor="export-format-select">
          Export format
        </label>
        <select
          id="export-format-select"
          className="input topbar-format-select"
          value={format}
          onChange={(e) => onFormatChange(e.target.value as ExportFormat)}
        >
          <option value="pdf">PDF</option>
          <option value="print">Print Sheet</option>
        </select>

        {onOpenShortcuts && (
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onOpenShortcuts}
            title="Keyboard & canvas shortcuts (?)"
            aria-label="Keyboard and canvas shortcuts"
          >
            <HelpCircle size={16} aria-hidden="true" />
          </button>
        )}

        <ThemeToggle />

        <button
          type="button"
          className="btn btn-primary"
          onClick={onExport}
          disabled={!canExport || isExporting}
        >
          {format === 'print' ? (
            <Printer size={16} aria-hidden="true" />
          ) : (
            <Download size={16} aria-hidden="true" />
          )}
          <span>{isExporting ? 'Preparing…' : format === 'print' ? 'Print' : 'Export'}</span>
        </button>
      </div>
    </header>
  );
}
