import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';

export interface ContextMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  icon?: ReactNode;
  disabled?: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
  onSelect?: () => void;
  children?: ContextMenuItem[];
}

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

const VIEWPORT_MARGIN = 8;

export function ContextMenu({ open, x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: x, top: y });
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null);
  const [submenuFlipLeft, setSubmenuFlipLeft] = useState(false);

  useEffect(() => {
    if (!open) {
      setOpenSubmenuId(null);
      setSubmenuFlipLeft(false);
    }
  }, [open, x, y]);

  useLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    if (!menu) return;

    const rect = menu.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);

    setCoords({
      left: Math.max(VIEWPORT_MARGIN, Math.min(x, maxLeft)),
      top: Math.max(VIEWPORT_MARGIN, Math.min(y, maxTop)),
    });
  }, [open, x, y, items]);

  useLayoutEffect(() => {
    if (!open || !openSubmenuId) return;
    const menu = menuRef.current;
    const submenu = submenuRef.current;
    if (!menu || !submenu) return;

    const menuRect = menu.getBoundingClientRect();
    const subRect = submenu.getBoundingClientRect();
    const overflowsRight = menuRect.right + subRect.width + VIEWPORT_MARGIN > window.innerWidth;
    setSubmenuFlipLeft(overflowsRight);
  }, [open, openSubmenuId]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const inSubmenu = Boolean(
          submenuRef.current && submenuRef.current.contains(document.activeElement),
        );
        const container = inSubmenu ? submenuRef.current : menuRef.current;
        if (!container) return;
        const buttons = Array.from(
          container.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)'),
        ).filter((btn) => inSubmenu || !btn.closest('.studio-context-submenu'));
        if (buttons.length === 0) return;
        e.preventDefault();
        const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIndex =
          currentIndex === -1
            ? delta > 0
              ? 0
              : buttons.length - 1
            : (currentIndex + delta + buttons.length) % buttons.length;
        buttons[nextIndex]?.focus();
      } else if (e.key === 'ArrowLeft' && openSubmenuId) {
        e.preventDefault();
        setOpenSubmenuId(null);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, openSubmenuId, onClose]);

  if (!open || items.length === 0) return null;

  const handleItemClick = (item: ContextMenuItem) => {
    if (item.disabled) return;
    if (item.children && item.children.length > 0) {
      setOpenSubmenuId((prev) => (prev === item.id ? null : item.id));
      return;
    }
    item.onSelect?.();
    onClose();
  };

  const menuContent = (
    <div
      ref={menuRef}
      role="menu"
      className="studio-context-menu"
      style={{
        position: 'fixed',
        left: `${coords.left}px`,
        top: `${coords.top}px`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) => {
        const hasChildren = Boolean(item.children && item.children.length > 0);
        const isSubmenuOpen = hasChildren && openSubmenuId === item.id && !item.disabled;

        return (
          <div key={item.id} className="studio-context-entry">
            {item.separatorBefore && <div className="studio-context-sep" role="separator" />}
            <div
              className="studio-context-item-wrap"
              onMouseEnter={() => setOpenSubmenuId(hasChildren && !item.disabled ? item.id : null)}
            >
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                aria-haspopup={hasChildren ? 'menu' : undefined}
                aria-expanded={hasChildren ? isSubmenuOpen : undefined}
                className={`studio-context-item${item.danger ? ' is-danger' : ''}${
                  hasChildren ? ' has-submenu' : ''
                }`}
                onClick={() => handleItemClick(item)}
                onKeyDown={(e) => {
                  if (hasChildren && !item.disabled && e.key === 'ArrowRight') {
                    e.preventDefault();
                    setOpenSubmenuId(item.id);
                    requestAnimationFrame(() => {
                      const firstChild = submenuRef.current?.querySelector<HTMLButtonElement>(
                        'button[role="menuitem"]:not(:disabled)',
                      );
                      firstChild?.focus();
                    });
                  }
                }}
              >
                <span className="studio-context-item-left">
                  {item.icon && (
                    <span className="studio-context-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                  )}
                  <span className="studio-context-label">{item.label}</span>
                </span>
                {item.shortcut && <span className="studio-context-shortcut">{item.shortcut}</span>}
                {hasChildren && (
                  <ChevronRight size={14} className="studio-context-chevron" aria-hidden="true" />
                )}
              </button>

              {isSubmenuOpen && item.children && (
                <div
                  ref={submenuRef}
                  role="menu"
                  className={`studio-context-submenu${submenuFlipLeft ? ' is-left' : ''}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                >
                  {item.children.map((child) => (
                    <div key={child.id} className="studio-context-entry">
                      {child.separatorBefore && (
                        <div className="studio-context-sep" role="separator" />
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        disabled={child.disabled}
                        className={`studio-context-item${child.danger ? ' is-danger' : ''}`}
                        onClick={() => handleItemClick(child)}
                      >
                        <span className="studio-context-item-left">
                          {child.icon && (
                            <span className="studio-context-icon" aria-hidden="true">
                              {child.icon}
                            </span>
                          )}
                          <span className="studio-context-label">{child.label}</span>
                        </span>
                        {child.shortcut && (
                          <span className="studio-context-shortcut">{child.shortcut}</span>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(menuContent, document.body);
  }
  return menuContent;
}
