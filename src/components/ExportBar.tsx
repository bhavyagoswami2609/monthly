import { ArrowLeft, BookOpen, Download, Printer } from 'lucide-react';
import type { AppMode, ExportFormat } from '../types/project';
import { ThemeToggle } from './ThemeToggle';

export interface ExportBarProps {
  title: string;
  mode: AppMode;
  format: ExportFormat;
  isExporting?: boolean;
  canExport?: boolean;
  onBackHome: () => void;
  onTitleChange: (title: string) => void;
  onFormatChange: (format: ExportFormat) => void;
  onExport: () => void;
  onOpenZineGuide?: () => void;
}

export function ExportBar({
  title,
  mode,
  format,
  isExporting = false,
  canExport = true,
  onBackHome,
  onTitleChange,
  onFormatChange,
  onExport,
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
