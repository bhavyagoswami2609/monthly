import { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, Grid2X2, Plus, Square, Trash2, X } from 'lucide-react';
import type {
  AppMode,
  GridTemplateKind,
  MonthlyPage,
  Orientation,
  SelectionTarget,
  ZinePage,
} from '../types/project';

export interface PageRailProps {
  mode: AppMode;
  orientation: Orientation;
  monthlyPages: MonthlyPage[];
  zinePages: ZinePage[];
  activePageId: string;
  photoUrls: Record<string, string>;
  selection?: SelectionTarget;
  dropTargetPageId?: string | null;
  onSelectPage: (pageId: string) => void;
  onAddMonthlyPage: (kind: 'grid' | 'plain', template?: GridTemplateKind) => void;
  onDeleteMonthlyPage: (pageId: string) => void;
  onAddZineSignature: () => void;
  onOpenZineGuide: () => void;
  onSwapZinePages?: (sourcePageId: string, targetPageId: string) => void;
}

export function PageRail({
  mode,
  orientation,
  monthlyPages,
  zinePages,
  activePageId,
  photoUrls,
  selection,
  dropTargetPageId,
  onSelectPage,
  onAddMonthlyPage,
  onDeleteMonthlyPage,
  onAddZineSignature,
  onOpenZineGuide,
  onSwapZinePages,
}: PageRailProps) {
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const addTitleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (addDialogOpen && !dialog.open) {
      dialog.showModal();
    } else if (!addDialogOpen && dialog.open) {
      dialog.close();
    }
  }, [addDialogOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => setAddDialogOpen(false);
    dialog.addEventListener('close', handleClose);

    let cleanupFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (event: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          event.clientX < r.left ||
          event.clientX > r.right ||
          event.clientY < r.top ||
          event.clientY > r.bottom
        );
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, []);

  const canDeleteMonthly = monthlyPages.length > 1;
  const armedZinePageId = selection?.kind === 'zine-page' ? selection.pageId : null;

  return (
    <aside className="studio-rail" aria-label="Pages">
      <div className="rail-header">
        <span className="rail-title">Pages</span>
        {mode === 'monthly' ? (
          <button
            type="button"
            className="btn rail-add-btn"
            onClick={() => setAddDialogOpen(true)}
            aria-label="Add page"
          >
            <Plus size={15} aria-hidden="true" />
            <span>Add</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn rail-add-btn"
            onClick={onAddZineSignature}
            aria-label="Add 4-page signature"
          >
            <Plus size={15} aria-hidden="true" />
            <span>4 Pages</span>
          </button>
        )}
      </div>

      <div className="rail-scroll">
        <ul className="rail-list">
          {mode === 'monthly'
            ? monthlyPages.map((page, index) => {
                const isActive = page.id === activePageId;
                const isDropTarget = dropTargetPageId === page.id;
                const pageAspect = orientation === 'portrait' ? '210 / 297' : '297 / 210';

                return (
                  <li key={page.id} className="rail-item" data-drop-page-id={page.id}>
                    <div
                      className={[
                        'rail-thumb-wrap',
                        isActive ? 'is-active' : '',
                        isDropTarget ? 'is-drop-target' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <button
                        type="button"
                        className="rail-thumb-btn"
                        onClick={() => onSelectPage(page.id)}
                        aria-current={isActive ? 'page' : undefined}
                        aria-label={`Page ${index + 1}, ${page.kind === 'grid' ? 'Grid' : 'Plain'}`}
                      >
                        <div className="rail-thumb-paper" style={{ aspectRatio: pageAspect }}>
                          {page.kind === 'grid' ? (
                            <div
                              className="rail-mini-grid"
                              style={{
                                gridTemplateColumns: `repeat(${page.cols}, 1fr)`,
                                gridTemplateRows: `repeat(${page.rows}, 1fr)`,
                              }}
                            >
                              {page.slots.map((slot, slotIdx) => {
                                const url = slot ? photoUrls[slot.photoId] : undefined;
                                return (
                                  <div
                                    key={slotIdx}
                                    className={slot ? 'rail-mini-cell is-filled' : 'rail-mini-cell'}
                                  >
                                    {url && (
                                      <img
                                        src={url}
                                        alt=""
                                        className="rail-mini-img"
                                        style={{
                                          width:
                                            slot?.rotation === 90 || slot?.rotation === 270
                                              ? '100cqh'
                                              : '100%',
                                          height:
                                            slot?.rotation === 90 || slot?.rotation === 270
                                              ? '100cqw'
                                              : '100%',
                                          transform: `translate(-50%, -50%) rotate(${slot?.rotation ?? 0}deg)`,
                                          objectFit: slot?.fitMode ?? 'cover',
                                        }}
                                      />
                                    )}
                                  </div>
                                );
                              })}
                              {page.extraItems &&
                                page.extraItems.map((item) => {
                                  const url = item.photoId ? photoUrls[item.photoId] : undefined;
                                  return (
                                    <div
                                      key={item.id}
                                      className={
                                        url
                                          ? 'rail-mini-plain-item'
                                          : 'rail-mini-plain-item is-empty-frame'
                                      }
                                      style={{
                                        left: `${item.x * 100}%`,
                                        top: `${item.y * 100}%`,
                                        width: `${item.width * 100}%`,
                                        height: `${item.height * 100}%`,
                                        zIndex: item.zIndex + 2,
                                      }}
                                    >
                                      {url && (
                                        <img
                                          src={url}
                                          alt=""
                                          className="rail-mini-img"
                                          style={{
                                            width:
                                              item.rotation === 90 || item.rotation === 270
                                                ? '100cqh'
                                                : '100%',
                                            height:
                                              item.rotation === 90 || item.rotation === 270
                                                ? '100cqw'
                                                : '100%',
                                            transform: `translate(-50%, -50%) rotate(${item.rotation}deg)`,
                                            objectFit: item.fitMode,
                                          }}
                                        />
                                      )}
                                    </div>
                                  );
                                })}
                            </div>
                          ) : (
                            <div className="rail-mini-plain">
                              {page.items.map((item) => {
                                const url = photoUrls[item.photoId];
                                return (
                                  <div
                                    key={item.id}
                                    className={
                                      url
                                        ? 'rail-mini-plain-item'
                                        : 'rail-mini-plain-item is-empty-frame'
                                    }
                                    style={{
                                      left: `${item.x * 100}%`,
                                      top: `${item.y * 100}%`,
                                      width: `${item.width * 100}%`,
                                      height: `${item.height * 100}%`,
                                      zIndex: item.zIndex,
                                    }}
                                  >
                                    {url && (
                                      <img
                                        src={url}
                                        alt=""
                                        className="rail-mini-img"
                                        style={{
                                          width:
                                            item.rotation === 90 || item.rotation === 270
                                              ? '100cqh'
                                              : '100%',
                                          height:
                                            item.rotation === 90 || item.rotation === 270
                                              ? '100cqw'
                                              : '100%',
                                          transform: `translate(-50%, -50%) rotate(${item.rotation}deg)`,
                                          objectFit: item.fitMode,
                                        }}
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </button>

                      <div className="rail-item-footer">
                        <span className="rail-item-label">
                          {index + 1} · {page.kind === 'grid' ? 'Grid' : 'Plain'}
                        </span>
                        {isDropTarget ? (
                          <span className="rail-swap-badge">Drop</span>
                        ) : (
                          canDeleteMonthly && (
                            <button
                              type="button"
                              className="rail-delete-btn"
                              onClick={() => onDeleteMonthlyPage(page.id)}
                              aria-label={`Delete page ${index + 1}`}
                              title={`Delete page ${index + 1}`}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </li>
                );
              })
            : zinePages.map((page) => {
                const isActive = page.id === activePageId;
                const isArmed = armedZinePageId === page.id;
                const canSwapHere = Boolean(
                  armedZinePageId && armedZinePageId !== page.id && onSwapZinePages,
                );
                const url = page.item ? photoUrls[page.item.photoId] : undefined;
                const roleTag =
                  page.pageNumber === 1
                    ? 'Front'
                    : page.pageNumber === zinePages.length
                      ? 'Back'
                      : null;

                return (
                  <li key={page.id} className="rail-item">
                    <div
                      className={
                        isArmed
                          ? 'rail-thumb-wrap is-active is-armed'
                          : isActive
                            ? 'rail-thumb-wrap is-active'
                            : 'rail-thumb-wrap'
                      }
                    >
                      <button
                        type="button"
                        className="rail-thumb-btn"
                        onClick={() => {
                          if (canSwapHere && armedZinePageId) {
                            onSwapZinePages?.(armedZinePageId, page.id);
                          } else {
                            onSelectPage(page.id);
                          }
                        }}
                        aria-current={isActive ? 'page' : undefined}
                        aria-label={
                          canSwapHere
                            ? `Swap armed panel with Zine page ${page.pageNumber}`
                            : `Zine page ${page.pageNumber}`
                        }
                      >
                        <div className="rail-thumb-paper" style={{ aspectRatio: '210 / 297' }}>
                          <div className="rail-mini-zine">
                            {url ? (
                              <img
                                src={url}
                                alt=""
                                className="rail-mini-img"
                                style={{
                                  width:
                                    page.item?.rotation === 90 || page.item?.rotation === 270
                                      ? '100cqh'
                                      : '100%',
                                  height:
                                    page.item?.rotation === 90 || page.item?.rotation === 270
                                      ? '100cqw'
                                      : '100%',
                                  transform: `translate(-50%, -50%) rotate(${page.item?.rotation ?? 0}deg)`,
                                  objectFit: page.item?.fitMode ?? 'cover',
                                }}
                              />
                            ) : (
                              <span className="rail-mini-zine-empty">P{page.pageNumber}</span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="rail-item-footer">
                        <span className="rail-item-label">
                          P{page.pageNumber}
                          {roleTag ? ` · ${roleTag}` : ''}
                        </span>
                        {canSwapHere && <span className="rail-swap-badge">Swap</span>}
                      </div>
                    </div>
                  </li>
                );
              })}
        </ul>
      </div>

      {mode === 'zine' && (
        <div className="rail-footer">
          <button type="button" className="btn rail-guide-btn" onClick={onOpenZineGuide}>
            <BookOpen size={15} aria-hidden="true" />
            <span>Folding Guide</span>
          </button>
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="studio-dialog add-page-dialog"
        aria-labelledby={addTitleId}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="dialog-header">
          <div>
            <h1 id={addTitleId} className="dialog-title">
              Add Page
            </h1>
            <p className="dialog-subtitle">Choose a layout for the new A4 sheet.</p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => setAddDialogOpen(false)}
            aria-label="Close add page dialog"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="dialog-body add-page-options">
          <button
            type="button"
            className="add-page-option"
            autoFocus
            onClick={() => {
              onAddMonthlyPage('grid', '9:16');
              setAddDialogOpen(false);
            }}
          >
            <span className="add-page-option-icon" aria-hidden="true">
              <Grid2X2 size={22} />
            </span>
            <span className="add-page-option-copy">
              <span className="add-page-option-title">
                9:16 Grid ({orientation === 'portrait' ? '5×4' : '4×5'})
              </span>
              <span className="add-page-option-desc">
                20 slots sized for phone 9:16 / 16:9 photos (edge-to-edge).
              </span>
            </span>
          </button>

          <button
            type="button"
            className="add-page-option"
            onClick={() => {
              onAddMonthlyPage('grid', '3:4');
              setAddDialogOpen(false);
            }}
          >
            <span className="add-page-option-icon" aria-hidden="true">
              <Grid2X2 size={22} />
            </span>
            <span className="add-page-option-copy">
              <span className="add-page-option-title">3:4 / 4:3 Grid (4×4)</span>
              <span className="add-page-option-desc">
                16 slots for standard camera 3:4, 2:3, and 4:5 photos with zero cropping.
              </span>
            </span>
          </button>

          <button
            type="button"
            className="add-page-option"
            onClick={() => {
              onAddMonthlyPage('grid', '1:1');
              setAddDialogOpen(false);
            }}
          >
            <span className="add-page-option-icon" aria-hidden="true">
              <Grid2X2 size={22} />
            </span>
            <span className="add-page-option-copy">
              <span className="add-page-option-title">
                1:1 Square Grid ({orientation === 'portrait' ? '4×5' : '5×4'})
              </span>
              <span className="add-page-option-desc">
                20 square slots sized to match your journal print scale.
              </span>
            </span>
          </button>

          <button
            type="button"
            className="add-page-option"
            onClick={() => {
              onAddMonthlyPage('plain');
              setAddDialogOpen(false);
            }}
          >
            <span className="add-page-option-icon" aria-hidden="true">
              <Square size={22} />
            </span>
            <span className="add-page-option-copy">
              <span className="add-page-option-title">Plain Page (Frames &amp; Freeform)</span>
              <span className="add-page-option-desc">
                Blank A4 sheet for custom photos, draggable frames, ink, and labels.
              </span>
            </span>
          </button>
        </div>
      </dialog>
    </aside>
  );
}
