import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Frame,
  GripVertical,
  Layers,
  Lock,
  Trash2,
  Type,
  Unlock,
  X,
} from 'lucide-react';
import type {
  FreeformItem,
  MonthlyPage,
  PhotoAsset,
  SelectionTarget,
  TextLabel,
  ZinePage,
} from '../types/project';

export interface LayersPopoverProps {
  open: boolean;
  activePage: MonthlyPage | ZinePage | null;
  photos: Record<string, PhotoAsset>;
  photoUrls: Record<string, string>;
  selection: SelectionTarget;
  multiSelection: SelectionTarget[];
  onClose: () => void;
  onSelectItem: (pageId: string, itemId: string, additive?: boolean) => void;
  onSelectLabel: (pageId: string, labelId: string) => void;
  onReorderLayers: (pageId: string, orderedIdsTopToBottom: string[]) => void;
  onToggleLockItem: (pageId: string, itemId: string) => void;
  onDeleteItem: (target: Exclude<SelectionTarget, null>) => void;
}

interface RowDragState {
  itemId: string;
  startY: number;
  currentY: number;
  dropIndex: number;
  moved: boolean;
}

function getOrderedLayerItems(page: MonthlyPage | ZinePage | null): FreeformItem[] {
  if (!page || page.kind === 'zine') return [];
  const list = page.kind === 'plain' ? page.items : (page.extraItems ?? []);
  return list
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => b.item.zIndex - a.item.zIndex || b.idx - a.idx)
    .map((entry) => entry.item);
}

export function LayersPopover({
  open,
  activePage,
  photos,
  photoUrls,
  selection,
  multiSelection,
  onClose,
  onSelectItem,
  onSelectLabel,
  onReorderLayers,
  onToggleLockItem,
  onDeleteItem,
}: LayersPopoverProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<RowDragState | null>(null);
  const [dragState, setDragState] = useState<RowDragState | null>(null);

  useEffect(() => {
    if (!open) {
      dragRef.current = null;
      setDragState(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !activePage) return null;

  const items = getOrderedLayerItems(activePage);
  const labels: TextLabel[] = activePage.labels;
  const filledGridSlotsCount =
    activePage.kind === 'grid' ? activePage.slots.filter((s) => s !== null).length : 0;

  const isItemSelected = (itemId: string): boolean => {
    if (
      selection?.kind === 'plain-item' &&
      selection.pageId === activePage.id &&
      selection.itemId === itemId
    ) {
      return true;
    }
    return multiSelection.some(
      (s) => s?.kind === 'plain-item' && s.pageId === activePage.id && s.itemId === itemId,
    );
  };

  const isLabelSelected = (labelId: string): boolean =>
    selection?.kind === 'label' &&
    selection.pageId === activePage.id &&
    selection.labelId === labelId;

  const computeDropIndex = (clientY: number): number => {
    const container = listRef.current;
    if (!container) return 0;
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-layer-row]'));
    for (let i = 0; i < rows.length; i += 1) {
      const rect = rows[i]!.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        return i;
      }
    }
    return rows.length;
  };

  const startRowDrag = (
    e: React.PointerEvent<HTMLElement>,
    item: FreeformItem,
    index: number,
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement | null)?.closest('.layer-row-actions')) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const next: RowDragState = {
      itemId: item.id,
      startY: e.clientY,
      currentY: e.clientY,
      dropIndex: index,
      moved: false,
    };
    dragRef.current = next;
    setDragState(next);
  };

  const moveRowDrag = (e: React.PointerEvent<HTMLElement>) => {
    const active = dragRef.current;
    if (!active) return;
    const moved = active.moved || Math.abs(e.clientY - active.startY) > 4;
    const dropIndex = moved ? computeDropIndex(e.clientY) : active.dropIndex;
    const next: RowDragState = {
      ...active,
      currentY: e.clientY,
      dropIndex,
      moved,
    };
    dragRef.current = next;
    setDragState(next);
  };

  const endRowDrag = (e: React.PointerEvent<HTMLElement>, item: FreeformItem) => {
    const active = dragRef.current;
    if (!active) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setDragState(null);

    if (!active.moved) {
      onSelectItem(activePage.id, item.id, e.shiftKey);
      return;
    }

    const fromIndex = items.findIndex((it) => it.id === active.itemId);
    if (fromIndex === -1) return;

    let targetIndex = active.dropIndex;
    if (targetIndex > fromIndex) targetIndex -= 1;
    targetIndex = Math.max(0, Math.min(items.length - 1, targetIndex));
    if (targetIndex === fromIndex) return;

    const nextOrder = items.map((it) => it.id);
    const [movedId] = nextOrder.splice(fromIndex, 1);
    if (!movedId) return;
    nextOrder.splice(targetIndex, 0, movedId);
    onReorderLayers(activePage.id, nextOrder);
  };

  const stepLayer = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const nextOrder = items.map((it) => it.id);
    const tmp = nextOrder[index]!;
    nextOrder[index] = nextOrder[target]!;
    nextOrder[target] = tmp;
    onReorderLayers(activePage.id, nextOrder);
  };

  return (
    <div
      className="layers-popover"
      role="dialog"
      aria-label="Page layers"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="layers-popover-header">
        <span className="layers-popover-title">
          <Layers size={14} aria-hidden="true" />
          <span>Layers</span>
          <span className="layers-popover-count">{items.length + labels.length}</span>
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-icon layers-close-btn"
          onClick={onClose}
          aria-label="Close layers"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="layers-popover-body">
        {labels.length > 0 && (
          <div className="layers-group">
            <div className="layers-group-label">Text (always on top)</div>
            {labels.map((label) => (
              <div
                key={label.id}
                className={`layer-row is-label${isLabelSelected(label.id) ? ' is-selected' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => onSelectLabel(activePage.id, label.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectLabel(activePage.id, label.id);
                  }
                }}
              >
                <span className="layer-thumb is-icon" aria-hidden="true">
                  <Type size={13} />
                </span>
                <span className="layer-name">{label.text || 'Text label'}</span>
                <span className="layer-row-actions">
                  <button
                    type="button"
                    className="layer-icon-btn"
                    title="Delete label"
                    aria-label="Delete label"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteItem({ kind: 'label', pageId: activePage.id, labelId: label.id });
                    }}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}

        {items.length > 0 && (
          <div className="layers-group">
            <div className="layers-group-label">
              {labels.length > 0 ? 'Objects (drag to reorder)' : 'Front to back · drag to reorder'}
            </div>
            <div ref={listRef} className="layers-list">
              {items.map((item, idx) => {
                const url = item.photoId ? photoUrls[item.photoId] : undefined;
                const photoMeta = item.photoId ? photos[item.photoId] : undefined;
                const selected = isItemSelected(item.id);
                const isDragging = dragState?.moved && dragState.itemId === item.id;
                const showDropBefore = dragState?.moved && dragState.dropIndex === idx;
                const showDropAfter =
                  dragState?.moved &&
                  idx === items.length - 1 &&
                  dragState.dropIndex === items.length;
                const displayName = item.photoId
                  ? (photoMeta?.name ?? 'Photo')
                  : `Empty Frame${item.frameRatio ? ` (${item.frameRatio})` : ''}`;

                return (
                  <div
                    key={item.id}
                    data-layer-row={item.id}
                    className={[
                      'layer-row',
                      selected ? 'is-selected' : '',
                      isDragging ? 'is-dragging' : '',
                      showDropBefore ? 'is-drop-before' : '',
                      showDropAfter ? 'is-drop-after' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    onPointerDown={(e) => startRowDrag(e, item, idx)}
                    onPointerMove={moveRowDrag}
                    onPointerUp={(e) => endRowDrag(e, item)}
                    onPointerCancel={() => {
                      dragRef.current = null;
                      setDragState(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectItem(activePage.id, item.id, e.shiftKey);
                      }
                    }}
                  >
                    <span className="layer-grip" aria-hidden="true">
                      <GripVertical size={13} />
                    </span>
                    <span className="layer-thumb" aria-hidden="true">
                      {url ? (
                        <img src={url} alt="" draggable={false} />
                      ) : (
                        <Frame size={13} />
                      )}
                    </span>
                    <span className="layer-name" title={displayName}>
                      {displayName}
                    </span>
                    <span className="layer-row-actions">
                      <button
                        type="button"
                        className="layer-icon-btn"
                        disabled={idx === 0}
                        title="Move layer up (forward)"
                        aria-label={`Move ${displayName} forward`}
                        onClick={(e) => {
                          e.stopPropagation();
                          stepLayer(idx, -1);
                        }}
                      >
                        <ArrowUp size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="layer-icon-btn"
                        disabled={idx === items.length - 1}
                        title="Move layer down (backward)"
                        aria-label={`Move ${displayName} backward`}
                        onClick={(e) => {
                          e.stopPropagation();
                          stepLayer(idx, 1);
                        }}
                      >
                        <ArrowDown size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={`layer-icon-btn${item.locked ? ' is-active' : ''}`}
                        title={item.locked ? 'Unlock' : 'Lock'}
                        aria-label={item.locked ? `Unlock ${displayName}` : `Lock ${displayName}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleLockItem(activePage.id, item.id);
                        }}
                      >
                        {item.locked ? (
                          <Lock size={12} aria-hidden="true" />
                        ) : (
                          <Unlock size={12} aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        className="layer-icon-btn"
                        disabled={Boolean(item.locked)}
                        title="Delete"
                        aria-label={`Delete ${displayName}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteItem({
                            kind: 'plain-item',
                            pageId: activePage.id,
                            itemId: item.id,
                          });
                        }}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {filledGridSlotsCount > 0 && (
          <div className="layers-footer-note">
            {filledGridSlotsCount} grid slot{filledGridSlotsCount === 1 ? '' : 's'} sit behind loose layers.
          </div>
        )}

        {items.length === 0 && labels.length === 0 && (
          <div className="layers-empty">
            {filledGridSlotsCount > 0
              ? 'Only fixed grid slots are on this page. Detach a photo or add a label to layer it.'
              : 'No layers on this page yet.'}
          </div>
        )}
      </div>
    </div>
  );
}
