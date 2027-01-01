import { useEffect, useId, useRef } from 'react';
import { Keyboard, X } from 'lucide-react';

export interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

interface ShortcutRow {
  action: string;
  keys: string;
}

const KEYBOARD_SHORTCUTS: readonly ShortcutRow[] = [
  { action: 'Select All on Page', keys: '⌘A' },
  { action: 'Duplicate Selection', keys: '⌘D' },
  { action: 'Copy / Cut / Paste', keys: '⌘C / ⌘X / ⌘V' },
  { action: 'Undo / Redo', keys: '⌘Z / ⌘⇧Z' },
  { action: 'Nudge Selection', keys: '↑ ↓ ← →' },
  { action: 'Fast Nudge', keys: '⇧↑ ⇧↓ ⇧← ⇧→' },
  { action: 'Delete Selection', keys: '⌫ / Del' },
  { action: 'Cancel or Deselect', keys: 'Esc' },
];

const CANVAS_SHORTCUTS: readonly ShortcutRow[] = [
  { action: 'Crop & Pan Photo', keys: 'Double-click' },
  { action: 'Inline Crop Corner', keys: 'Shift + Drag corner' },
  { action: 'Multi-select', keys: 'Shift + Click' },
  { action: 'Marquee Select', keys: 'Drag blank paper' },
  { action: 'Disable Snap Guides', keys: 'Alt + Drag' },
  { action: 'Swap Two Objects', keys: 'Select, then Alt/Option + Click' },
  { action: 'Duplicate Frame Strip', keys: 'Drag frame edge' },
  { action: 'Context Menu', keys: 'Right-click' },
  { action: 'Zoom Photo in Crop', keys: 'Scroll wheel' },
];

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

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
      className="studio-dialog shortcuts-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <div>
          <h1 id={titleId} className="dialog-title">
            <Keyboard size={18} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: '8px' }} />
            Keyboard &amp; Canvas Shortcuts
          </h1>
          <p className="dialog-subtitle">
            Everyday layout, selection, and cropping shortcuts. On Windows or Linux, use Ctrl instead of ⌘.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close shortcuts dialog"
          autoFocus
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="dialog-body">
        <div className="shortcuts-columns">
          <section className="shortcuts-group" aria-label="Keyboard shortcuts">
            <h2 className="shortcuts-group-title">Keyboard</h2>
            <table className="shortcuts-table">
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Shortcut</th>
                </tr>
              </thead>
              <tbody>
                {KEYBOARD_SHORTCUTS.map((row) => (
                  <tr key={row.action}>
                    <td>{row.action}</td>
                    <td>
                      <kbd className="shortcuts-kbd">{row.keys}</kbd>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="shortcuts-group" aria-label="Canvas interactions">
            <h2 className="shortcuts-group-title">Canvas &amp; Mouse</h2>
            <table className="shortcuts-table">
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Gesture</th>
                </tr>
              </thead>
              <tbody>
                {CANVAS_SHORTCUTS.map((row) => (
                  <tr key={row.action}>
                    <td>{row.action}</td>
                    <td>
                      <kbd className="shortcuts-kbd">{row.keys}</kbd>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </div>
    </dialog>
  );
}
