import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { getZineFoldingGuide } from '../engine/index';

export interface ZineGuideDialogProps {
  open: boolean;
  pageCount: number;
  onClose: () => void;
}

function StepDiagram({ diagramId, pageCount }: { diagramId: string; pageCount: number }) {
  const sheetColor = '#FFFFFF';
  const ink = '#2B2118';
  const muted = '#6B5B4D';
  const accent = '#C2492D';
  const foldStroke = '#8C7C6D';

  switch (diagramId) {
    case 'folio-print':
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          <rect x="16" y="14" width="148" height="92" rx="2" fill={sheetColor} stroke={ink} strokeWidth="1.5" />
          <line x1="90" y1="14" x2="90" y2="106" stroke={foldStroke} strokeWidth="1.2" strokeDasharray="4 3" />
          <text x="53" y="64" textAnchor="middle" fontSize="14" fontWeight="600" fill={ink}>P4</text>
          <text x="127" y="64" textAnchor="middle" fontSize="14" fontWeight="600" fill={ink}>P1</text>
          <text x="53" y="80" textAnchor="middle" fontSize="8" fill={muted}>Back</text>
          <text x="127" y="80" textAnchor="middle" fontSize="8" fill={muted}>Cover</text>
        </svg>
      );

    case 'folio-fold':
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          <polygon points="34,20 90,14 90,104 34,98" fill="#F3EDE3" stroke={ink} strokeWidth="1.5" />
          <polygon points="90,14 146,20 146,98 90,104" fill={sheetColor} stroke={ink} strokeWidth="1.5" />
          <path d="M 52 12 C 74 2, 106 2, 128 12" fill="none" stroke={accent} strokeWidth="1.6" />
          <polygon points="128,12 122,8 124,15" fill={accent} />
          <text x="118" y="64" textAnchor="middle" fontSize="13" fontWeight="600" fill={ink}>P1</text>
        </svg>
      );

    case 'pocket-print': {
      const topRow = [5, 4, 3, 2];
      const botRow = [6, 7, 8, 1];
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          <rect x="14" y="14" width="152" height="92" rx="2" fill={sheetColor} stroke={ink} strokeWidth="1.5" />
          {/* Fold lines */}
          <line x1="52" y1="14" x2="52" y2="106" stroke={foldStroke} strokeWidth="1" strokeDasharray="3 3" />
          <line x1="90" y1="14" x2="90" y2="106" stroke={foldStroke} strokeWidth="1" strokeDasharray="3 3" />
          <line x1="128" y1="14" x2="128" y2="106" stroke={foldStroke} strokeWidth="1" strokeDasharray="3 3" />
          <line x1="14" y1="60" x2="52" y2="60" stroke={foldStroke} strokeWidth="1" strokeDasharray="3 3" />
          <line x1="128" y1="60" x2="166" y2="60" stroke={foldStroke} strokeWidth="1" strokeDasharray="3 3" />
          {/* Center cut slit */}
          <line x1="52" y1="60" x2="128" y2="60" stroke={accent} strokeWidth="2" strokeDasharray="5 3" />
          {topRow.map((num, idx) => {
            const cx = 33 + idx * 38;
            return (
              <g key={num} transform={`rotate(180 ${cx} 37)`}>
                <text x={cx} y="41" textAnchor="middle" fontSize="11" fontWeight="600" fill={muted}>
                  {num}
                </text>
              </g>
            );
          })}
          {botRow.map((num, idx) => {
            const cx = 33 + idx * 38;
            return (
              <text
                key={num}
                x={cx}
                y="87"
                textAnchor="middle"
                fontSize="11"
                fontWeight="600"
                fill={num === 1 ? accent : ink}
              >
                {num}
              </text>
            );
          })}
        </svg>
      );
    }

    case 'pocket-cut':
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          <rect x="48" y="16" width="84" height="88" rx="2" fill={sheetColor} stroke={ink} strokeWidth="1.5" />
          <line x1="90" y1="16" x2="90" y2="104" stroke={foldStroke} strokeWidth="1" strokeDasharray="3 3" />
          <line x1="48" y1="60" x2="90" y2="60" stroke={accent} strokeWidth="2.4" strokeDasharray="4 3" />
          <circle cx="34" cy="56" r="4" fill="none" stroke={accent} strokeWidth="1.4" />
          <circle cx="34" cy="66" r="4" fill="none" stroke={accent} strokeWidth="1.4" />
          <line x1="37" y1="58" x2="50" y2="61" stroke={accent} strokeWidth="1.4" />
          <line x1="37" y1="64" x2="50" y2="59" stroke={accent} strokeWidth="1.4" />
          <text x="110" y="96" fontSize="8" fill={muted}>Spine</text>
        </svg>
      );

    case 'pocket-long-fold':
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          <rect x="16" y="40" width="148" height="44" rx="2" fill={sheetColor} stroke={ink} strokeWidth="1.5" />
          <line x1="53" y1="40" x2="53" y2="84" stroke={foldStroke} strokeWidth="1" strokeDasharray="3 3" />
          <line x1="90" y1="40" x2="90" y2="84" stroke={foldStroke} strokeWidth="1" strokeDasharray="3 3" />
          <line x1="127" y1="40" x2="127" y2="84" stroke={foldStroke} strokeWidth="1" strokeDasharray="3 3" />
          <line x1="53" y1="40" x2="127" y2="40" stroke={accent} strokeWidth="2.4" />
          <text x="34" y="66" textAnchor="middle" fontSize="10" fill={ink}>6</text>
          <text x="71" y="66" textAnchor="middle" fontSize="10" fill={ink}>7</text>
          <text x="108" y="66" textAnchor="middle" fontSize="10" fill={ink}>8</text>
          <text x="145" y="66" textAnchor="middle" fontSize="10" fontWeight="600" fill={accent}>1</text>
        </svg>
      );

    case 'pocket-cross':
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          {/* Top-down X / cross shape */}
          <line x1="90" y1="18" x2="90" y2="102" stroke={ink} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="42" y1="60" x2="138" y2="60" stroke={ink} strokeWidth="2.5" strokeLinecap="round" />
          <polygon points="90,48 102,60 90,72 78,60" fill="#FAF7F2" stroke={accent} strokeWidth="1.5" />
          <path d="M 22 60 L 36 60" stroke={accent} strokeWidth="1.8" />
          <polygon points="36,60 30,56 30,64" fill={accent} />
          <path d="M 158 60 L 144 60" stroke={accent} strokeWidth="1.8" />
          <polygon points="144,60 150,56 150,64" fill={accent} />
        </svg>
      );

    case 'pocket-collapse':
    case 'saddle-fold':
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          <rect x="58" y="20" width="60" height="82" rx="2" fill="#F3EDE3" stroke={ink} strokeWidth="1.4" />
          <rect x="64" y="16" width="60" height="82" rx="2" fill={sheetColor} stroke={ink} strokeWidth="1.6" />
          <line x1="64" y1="16" x2="64" y2="98" stroke={accent} strokeWidth="2.2" />
          <text x="94" y="58" textAnchor="middle" fontSize="14" fontWeight="600" fill={ink}>P1</text>
          <text x="94" y="74" textAnchor="middle" fontSize="8" fill={muted}>Cover</text>
        </svg>
      );

    case 'saddle-print':
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          <rect x="18" y="18" width="136" height="82" rx="2" fill="#F3EDE3" stroke={muted} strokeWidth="1.2" />
          <rect x="26" y="24" width="136" height="82" rx="2" fill={sheetColor} stroke={ink} strokeWidth="1.5" />
          <line x1="94" y1="24" x2="94" y2="106" stroke={foldStroke} strokeWidth="1.2" strokeDasharray="4 3" />
          <text x="60" y="68" textAnchor="middle" fontSize="12" fontWeight="600" fill={ink}>P{pageCount}</text>
          <text x="128" y="68" textAnchor="middle" fontSize="12" fontWeight="600" fill={accent}>P1</text>
        </svg>
      );

    case 'saddle-stack':
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          <polygon points="24,84 156,84 142,96 10,96" fill="#EAE2D5" stroke={ink} strokeWidth="1.2" />
          <polygon points="24,68 156,68 142,80 10,80" fill="#F3EDE3" stroke={ink} strokeWidth="1.2" />
          <polygon points="24,52 156,52 142,64 10,64" fill={sheetColor} stroke={ink} strokeWidth="1.5" />
          <text x="90" y="34" textAnchor="middle" fontSize="9" fill={muted}>Sheet 1 on bottom</text>
        </svg>
      );

    case 'saddle-staple':
    default:
      return (
        <svg viewBox="0 0 180 120" className="zine-diagram-svg" aria-hidden="true">
          <rect x="60" y="16" width="60" height="88" rx="2" fill={sheetColor} stroke={ink} strokeWidth="1.6" />
          <line x1="60" y1="16" x2="60" y2="104" stroke={ink} strokeWidth="2" />
          <line x1="57" y1="38" x2="63" y2="38" stroke={accent} strokeWidth="3" strokeLinecap="round" />
          <line x1="57" y1="82" x2="63" y2="82" stroke={accent} strokeWidth="3" strokeLinecap="round" />
          <text x="92" y="64" textAnchor="middle" fontSize="13" fontWeight="600" fill={ink}>P1</text>
        </svg>
      );
  }
}

export function ZineGuideDialog({ open, pageCount, onClose }: ZineGuideDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const safeCount = Math.max(4, Math.ceil(pageCount / 4) * 4);
  const guide = getZineFoldingGuide(safeCount);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleNativeClose = () => {
      onClose();
    };
    dialog.addEventListener('close', handleNativeClose);

    // Fallback for browsers without <dialog closedby="any"> (e.g. Safari):
    // Require both press and release outside the dialog box so drag-selection doesn't dismiss.
    let cleanupFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (event: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        );
      };
      const onPointerDown = (event: PointerEvent) => {
        pressedOutside = isOutside(event);
      };
      const onPointerUp = (event: PointerEvent) => {
        if (pressedOutside && isOutside(event) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleNativeClose);
      cleanupFallback?.();
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      className="studio-dialog zine-guide-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <div>
          <h1 id={titleId} className="dialog-title">
            {guide.pageCount}-Page Folding &amp; Cutting Guide
          </h1>
          <p className="dialog-subtitle">{guide.summary}</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close folding guide"
          autoFocus
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="dialog-body">
        <p className="zine-guide-print-note">{guide.printNote}</p>
        <ol className="zine-guide-steps">
          {guide.steps.map((step) => (
            <li key={step.stepNumber} className="zine-guide-step">
              <div className="zine-guide-diagram">
                <StepDiagram diagramId={step.diagramId} pageCount={guide.pageCount} />
              </div>
              <div className="zine-guide-copy">
                <div className="zine-guide-step-num">Step {step.stepNumber}</div>
                <h2 className="zine-guide-step-title">{step.title}</h2>
                <p className="zine-guide-step-text">{step.instruction}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </dialog>
  );
}
