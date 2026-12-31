import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { AnnotationLayer } from './components/AnnotationLayer';
import { ExportBar } from './components/ExportBar';
import { GridSheet, ZineSheet } from './components/GridSheet';
import { HomeHero } from './components/HomeHero';
import { InspectorPanel } from './components/InspectorPanel';
import { PageRail } from './components/PageRail';
import { PlainSheet } from './components/PlainSheet';
import { ZineGuideDialog } from './components/ZineGuideDialog';
import { computeZinePageCount } from './engine';
import { useProjectStore } from './state/useProjectStore';
import { A4_LANDSCAPE_PT, type AppMode, type Orientation, type ZinePhotosPerPage } from './types/project';

function StatusErrorNotice({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        padding: '0.5rem 1rem',
        backgroundColor: 'var(--color-accent-tint)',
        borderBottom: '1px solid var(--color-accent)',
        color: 'var(--color-ink)',
        fontSize: 'var(--text-sm)',
        flexShrink: 0,
      }}
    >
      <span>{message}</span>
      <button
        type="button"
        className="btn btn-ghost btn-icon"
        onClick={onDismiss}
        aria-label="Dismiss error"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function App() {
  const [homeMode, setHomeMode] = useState<AppMode>('monthly');
  const [homeOrientation, setHomeOrientation] = useState<Orientation>('portrait');
  const [homeZinePhotosPerPage, setHomeZinePhotosPerPage] = useState<ZinePhotosPerPage>(4);
  const [zineGuideOpen, setZineGuideOpen] = useState(false);
  const [dropTargetPageId, setDropTargetPageId] = useState<string | null>(null);

  const {
    pastBuilds,
    project,
    activePageId,
    selection,
    multiSelection,
    toolSettings,
    exportFormat,
    isImporting,
    isExporting,
    statusError,
    photoUrls,
    setActivePageId,
    setSelection,
    setMultiSelection,
    undo,
    redo,
    copySelection,
    cutSelection,
    pasteClipboard,
    updateToolSettings,
    setExportFormat,
    clearStatusError,
    moveItemToPage,
    dispatch,
    createAndImport,
    createEmpty,
    openBuild,
    deleteBuild,
    closeProjectToHome,
    importFilesToProject,
    uploadFilesToSlot,
    uploadFilesToZinePanel,
    fillFrameWithFiles,
    dropFilesToPlainPage,
    triggerExport,
  } = useProjectStore();

  const closeZineGuide = useCallback(() => {
    setZineGuideOpen(false);
  }, []);

  useEffect(() => {
    if (!project) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (mod && key === 'c' && project.mode === 'monthly') {
        if (copySelection() > 0) event.preventDefault();
        return;
      }
      if (mod && key === 'x' && project.mode === 'monthly') {
        if (cutSelection() > 0) event.preventDefault();
        return;
      }
      if (mod && key === 'v' && project.mode === 'monthly') {
        const destPageId = activePageId || project.monthlyPages[0]?.id;
        if (destPageId && pasteClipboard(destPageId) > 0) {
          event.preventDefault();
        }
        return;
      }
      if (
        key === 'delete' ||
        key === 'backspace' ||
        event.code === 'Delete' ||
        event.code === 'Backspace'
      ) {
        const targets =
          multiSelection.length > 0
            ? multiSelection.filter(Boolean)
            : selection
              ? [selection]
              : [];
        if (targets.length > 0) {
          event.preventDefault();
          for (const t of targets) {
            if (t) dispatch({ type: 'DELETE_ITEM', target: t });
          }
          setSelection(null);
          setMultiSelection([]);
        }
        return;
      }
      if (key === 'escape') {
        if (toolSettings.activeTool === 'delete') {
          updateToolSettings({ activeTool: 'select' });
        }
        setSelection(null);
        setMultiSelection([]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activePageId,
    copySelection,
    cutSelection,
    dispatch,
    multiSelection,
    pasteClipboard,
    project,
    redo,
    selection,
    setMultiSelection,
    setSelection,
    toolSettings.activeTool,
    undo,
    updateToolSettings,
  ]);

  if (!project) {
    return (
      <>
        {statusError && (
          <StatusErrorNotice message={statusError} onDismiss={clearStatusError} />
        )}
        <HomeHero
          mode={homeMode}
          orientation={homeOrientation}
          zinePhotosPerPage={homeZinePhotosPerPage}
          pastBuilds={pastBuilds}
          isImporting={isImporting}
          onModeChange={setHomeMode}
          onOrientationChange={setHomeOrientation}
          onZinePhotosPerPageChange={setHomeZinePhotosPerPage}
          onUploadPhotos={(files) =>
            void createAndImport(homeMode, homeOrientation, files, homeZinePhotosPerPage)
          }
          onStartEmpty={() => void createEmpty(homeMode, homeOrientation, homeZinePhotosPerPage)}
          onOpenBuild={(projectId) => void openBuild(projectId)}
          onDeleteBuild={(projectId) => void deleteBuild(projectId)}
        />
      </>
    );
  }

  const activePage =
    project.mode === 'zine'
      ? (project.zinePages.find((p) => p.id === activePageId) ?? project.zinePages[0] ?? null)
      : (project.monthlyPages.find((p) => p.id === activePageId) ??
        project.monthlyPages[0] ??
        null);

  const matchesTarget = (
    a: typeof selection,
    b: typeof selection,
  ): boolean => {
    if (!a || !b || a.kind !== b.kind || a.pageId !== b.pageId) return false;
    if (a.kind === 'grid-slot' && b.kind === 'grid-slot') return a.slotIndex === b.slotIndex;
    if (a.kind === 'plain-item' && b.kind === 'plain-item') return a.itemId === b.itemId;
    if (a.kind === 'label' && b.kind === 'label') return a.labelId === b.labelId;
    return true;
  };

  const toggleMultiSelection = (target: NonNullable<typeof selection>) => {
    const base =
      multiSelection.length > 0
        ? multiSelection.filter(Boolean)
        : selection
          ? [selection]
          : [];
    const exists = base.some((item) => matchesTarget(item, target));
    const next = exists ? base.filter((item) => !matchesTarget(item, target)) : [...base, target];
    setMultiSelection(next);
    setSelection(next[next.length - 1] ?? null);
  };

  const handleSelectPage = (pageId: string) => {
    setActivePageId(pageId);
    if (
      selection &&
      (selection.kind === 'plain-item' || selection.kind === 'label') &&
      selection.pageId !== pageId
    ) {
      setSelection(null);
      setMultiSelection([]);
    }
  };

  const handleSelectOrSwapSlot = (pageId: string, slotIndex: number, additive = false) => {
    if (additive) {
      // Allow Shift+click selecting both filled photos and empty/auto-generated grid slots.
      toggleMultiSelection({ kind: 'grid-slot', pageId, slotIndex });
      return;
    }

    setMultiSelection([]);
    if (selection?.kind === 'grid-slot') {
      if (selection.pageId === pageId && selection.slotIndex === slotIndex) {
        setSelection(null);
        return;
      }
      dispatch({
        type: 'SWAP_GRID_SLOTS',
        source: { pageId: selection.pageId, slotIndex: selection.slotIndex },
        target: { pageId, slotIndex },
      });
      setSelection(null);
      return;
    }

    const page = project.monthlyPages.find((p) => p.id === pageId && p.kind === 'grid');
    if (page && page.kind === 'grid' && page.slots[slotIndex]) {
      setSelection({ kind: 'grid-slot', pageId, slotIndex });
    } else {
      setSelection(null);
    }
  };

  const handleSelectOrSwapPanel = (pageId: string) => {
    if (selection?.kind === 'zine-page') {
      if (selection.pageId === pageId) {
        setSelection(null);
        return;
      }
      dispatch({
        type: 'SWAP_ZINE_PAGES',
        sourcePageId: selection.pageId,
        targetPageId: pageId,
      });
      setSelection(null);
      return;
    }

    const page = project.zinePages.find((p) => p.id === pageId);
    if (page?.item) {
      setSelection({ kind: 'zine-page', pageId });
    } else {
      setSelection(null);
    }
  };

  const zinePanelPt =
    project.mode === 'zine'
      ? computeZinePageCount(project.zinePages.length) === 8
        ? { width: A4_LANDSCAPE_PT.width / 4, height: A4_LANDSCAPE_PT.height / 2 }
        : { width: A4_LANDSCAPE_PT.width / 2, height: A4_LANDSCAPE_PT.height }
      : undefined;

  const annotationLayer = activePage ? (
    <AnnotationLayer
      pageId={activePage.id}
      orientation={project.mode === 'zine' ? 'portrait' : project.orientation}
      pageDimensionsPt={zinePanelPt}
      strokes={activePage.strokes}
      labels={activePage.labels}
      activeTool={toolSettings.activeTool}
      toolSettings={toolSettings}
      selection={selection}
      onAddStroke={(pageId, stroke) => dispatch({ type: 'ADD_STROKE', pageId, stroke })}
      onAddLabel={(pageId, label) => dispatch({ type: 'ADD_LABEL', pageId, label })}
      onUpdateLabel={(pageId, labelId, patch) =>
        dispatch({ type: 'UPDATE_LABEL', pageId, labelId, patch })
      }
      onSelectLabel={(pageId, labelId) => setSelection({ kind: 'label', pageId, labelId })}
    />
  ) : null;

  return (
    <div className="studio-shell">
      <ExportBar
        title={project.title}
        mode={project.mode}
        format={exportFormat}
        isExporting={isExporting}
        canExport={!isImporting}
        onBackHome={() => {
          setZineGuideOpen(false);
          void closeProjectToHome();
        }}
        onTitleChange={(title) => dispatch({ type: 'SET_TITLE', title })}
        onFormatChange={setExportFormat}
        onExport={() => void triggerExport()}
        onOpenZineGuide={() => setZineGuideOpen(true)}
      />

      {statusError && (
        <StatusErrorNotice message={statusError} onDismiss={clearStatusError} />
      )}

      <div className="studio-workspace">
        <PageRail
          mode={project.mode}
          orientation={project.orientation}
          monthlyPages={project.monthlyPages}
          zinePages={project.zinePages}
          activePageId={activePage?.id ?? ''}
          photoUrls={photoUrls}
          selection={selection}
          dropTargetPageId={dropTargetPageId}
          onSelectPage={handleSelectPage}
          onAddMonthlyPage={(kind, template) =>
            dispatch({ type: 'ADD_MONTHLY_PAGE', kind, template, afterPageId: activePage?.id })
          }
          onDeleteMonthlyPage={(pageId) =>
            dispatch({ type: 'DELETE_MONTHLY_PAGE', pageId })
          }
          onAddZineSignature={() => dispatch({ type: 'ADD_ZINE_SIGNATURE' })}
          onOpenZineGuide={() => setZineGuideOpen(true)}
          onSwapZinePages={(sourcePageId, targetPageId) => {
            dispatch({ type: 'SWAP_ZINE_PAGES', sourcePageId, targetPageId });
            setSelection(null);
            setActivePageId(targetPageId);
          }}
        />

        <main className="studio-canvas" aria-label="Print sheet workspace">
          {project.mode === 'monthly' && activePage?.kind === 'grid' && (
            <GridSheet
              page={activePage}
              orientation={project.orientation}
              showCutGuides={project.showCutGuides}
              showGridOverlay={project.showGridOverlay ?? true}
              photoUrls={photoUrls}
              photos={project.photos}
              selection={selection}
              multiSelection={multiSelection}
              activeTool={toolSettings.activeTool}
              onSelectOrSwapSlot={handleSelectOrSwapSlot}
              onSelectExtraItem={(pageId, itemId, additive) => {
                if (additive) {
                  toggleMultiSelection({ kind: 'plain-item', pageId, itemId });
                } else {
                  setMultiSelection([]);
                  setSelection({ kind: 'plain-item', pageId, itemId });
                }
              }}
              onSelectManyTargets={(targets) => {
                setMultiSelection(targets);
                setSelection(targets[targets.length - 1] ?? null);
              }}
              onDeleteTarget={(target) => {
                dispatch({ type: 'DELETE_ITEM', target });
                setSelection(null);
                setMultiSelection([]);
              }}
              onMoveExtraItem={(pageId, itemId, x, y) =>
                dispatch({ type: 'MOVE_PLAIN_ITEM', pageId, itemId, x, y })
              }
              onSnapExtraToSlot={(pageId, itemId, slotIndex) => {
                dispatch({ type: 'SNAP_EXTRA_ITEM_TO_SLOT', pageId, itemId, slotIndex });
                setSelection({ kind: 'grid-slot', pageId, slotIndex });
              }}
              onDetachFromSlot={(pageId, slotIndex, dropOffset) => {
                dispatch({ type: 'DETACH_PHOTO_FROM_SLOT', pageId, slotIndex, dropOffset });
                setSelection(null);
              }}
              onCommitCrop={(target, crop) =>
                dispatch({ type: 'SET_ITEM_CROP', target, crop })
              }
              onUploadToSlot={(pageId, slotIndex, files) =>
                void uploadFilesToSlot(pageId, slotIndex, files)
              }
            >
              {annotationLayer}
            </GridSheet>
          )}

          {project.mode === 'monthly' && activePage?.kind === 'plain' && (
            <PlainSheet
              page={activePage}
              orientation={project.orientation}
              photoUrls={photoUrls}
              photos={project.photos}
              selection={selection}
              multiSelection={multiSelection}
              activeTool={toolSettings.activeTool}
              onSelectItem={(pageId, itemId, additive) => {
                if (additive) {
                  toggleMultiSelection({ kind: 'plain-item', pageId, itemId });
                } else {
                  setMultiSelection([]);
                  setSelection({ kind: 'plain-item', pageId, itemId });
                }
              }}
              onSelectManyItems={(itemIds) => {
                const targets = itemIds.map((itemId) => ({
                  kind: 'plain-item' as const,
                  pageId: activePage.id,
                  itemId,
                }));
                setMultiSelection(targets);
                setSelection(targets[targets.length - 1] ?? null);
              }}
              onDeleteItem={(pageId, itemId) => {
                dispatch({
                  type: 'DELETE_ITEM',
                  target: { kind: 'plain-item', pageId, itemId },
                });
                setSelection(null);
                setMultiSelection([]);
              }}
              onClearSelection={() => {
                setSelection(null);
                setMultiSelection([]);
              }}
              onMoveItem={(pageId, itemId, x, y) =>
                dispatch({ type: 'MOVE_PLAIN_ITEM', pageId, itemId, x, y })
              }
              onMoveItemToPage={(sourcePageId, itemId, targetPageId) => {
                setDropTargetPageId(null);
                moveItemToPage({ kind: 'plain-item', pageId: sourcePageId, itemId }, targetPageId);
              }}
              onDragHoverPageChange={setDropTargetPageId}
              onDuplicateFrame={(pageId, itemId, colsDelta, rowsDelta) =>
                dispatch({ type: 'DUPLICATE_FRAME_COPIES', pageId, itemId, colsDelta, rowsDelta })
              }
              onFillFrame={(pageId, itemId, files) =>
                void fillFrameWithFiles(pageId, itemId, files)
              }
              onDetachFromFrame={(pageId, itemId, dropOffset) => {
                dispatch({ type: 'DETACH_PHOTO_FROM_FRAME', pageId, itemId, dropOffset });
                setSelection(null);
              }}
              onCommitCrop={(target, crop) =>
                dispatch({ type: 'SET_ITEM_CROP', target, crop })
              }
              onResizeItem={(pageId, itemId, bounds, cropOptions) =>
                dispatch({
                  type: 'RESIZE_PLAIN_ITEM',
                  pageId,
                  itemId,
                  bounds,
                  ...(cropOptions ? { fitMode: cropOptions.fitMode, crop: cropOptions.crop } : {}),
                })
              }
              onUpdateItemsBatch={(pageId, updates) =>
                dispatch({ type: 'UPDATE_PLAIN_ITEMS_BATCH', pageId, updates })
              }
              onDropFilesToPlainPage={(pageId, files, dropPoint) =>
                void dropFilesToPlainPage(pageId, files, dropPoint)
              }
            >
              {annotationLayer}
            </PlainSheet>
          )}

          {project.mode === 'zine' && (
            <ZineSheet
              pages={project.zinePages}
              activePageId={activePage?.id ?? ''}
              photosPerPage={project.zinePhotosPerPage ?? 1}
              showCutGuides={project.showCutGuides}
              photoUrls={photoUrls}
              photos={project.photos}
              selection={selection}
              activeTool={toolSettings.activeTool}
              onSelectPage={handleSelectPage}
              onSelectOrSwapPanel={handleSelectOrSwapPanel}
              onUploadToPanel={(pageId, files, subSlotIndex) =>
                void uploadFilesToZinePanel(pageId, files, subSlotIndex)
              }
            >
              {annotationLayer}
            </ZineSheet>
          )}
        </main>

        <InspectorPanel
          mode={project.mode}
          orientation={project.orientation}
          showCutGuides={project.showCutGuides}
          showGridOverlay={project.showGridOverlay ?? true}
          keepRatioPagesSeparate={project.keepRatioPagesSeparate ?? false}
          zinePhotosPerPage={project.zinePhotosPerPage ?? 1}
          activePage={activePage}
          monthlyPages={project.monthlyPages}
          selection={selection}
          toolSettings={toolSettings}
          onAddPhotos={(files) => void importFilesToProject(files)}
          onAddFrame={(aspectClass) => {
            if (!activePage || activePage.kind !== 'plain') {
              const firstPlain = project.monthlyPages.find((p) => p.kind === 'plain');
              if (firstPlain) {
                dispatch({ type: 'ADD_FRAME_TO_PLAIN_PAGE', pageId: firstPlain.id, aspectClass });
                setActivePageId(firstPlain.id);
              } else {
                const existingIds = new Set(project.monthlyPages.map((p) => p.id));
                const next = dispatch({
                  type: 'ADD_MONTHLY_PAGE',
                  kind: 'plain',
                  afterPageId: activePage?.id,
                });
                const created = next?.monthlyPages.find(
                  (p) => p.kind === 'plain' && !existingIds.has(p.id),
                );
                if (created) {
                  dispatch({ type: 'ADD_FRAME_TO_PLAIN_PAGE', pageId: created.id, aspectClass });
                  setActivePageId(created.id);
                }
              }
              return;
            }
            dispatch({ type: 'ADD_FRAME_TO_PLAIN_PAGE', pageId: activePage.id, aspectClass });
          }}
          onToggleKeepRatioSeparate={(separate) =>
            dispatch({ type: 'SET_KEEP_RATIO_SEPARATE', separate })
          }
          onZinePhotosPerPageChange={(photosPerPage) =>
            dispatch({ type: 'SET_ZINE_PHOTOS_PER_PAGE', photosPerPage })
          }
          onToolSettingsChange={updateToolSettings}
          onRotateSelected={() => {
            if (selection) {
              dispatch({ type: 'ROTATE_ITEM', target: selection, deltaDeg: 90 });
            }
          }}
          onToggleFitSelected={() => {
            if (selection) {
              dispatch({ type: 'TOGGLE_FIT_ITEM', target: selection });
            }
          }}
          onDeleteSelected={() => {
            if (selection) {
              dispatch({ type: 'DELETE_ITEM', target: selection });
              setSelection(null);
            }
          }}
          onDetachSelectedFrame={() => {
            if (selection?.kind === 'plain-item') {
              dispatch({
                type: 'DETACH_PHOTO_FROM_FRAME',
                pageId: selection.pageId,
                itemId: selection.itemId,
              });
              setSelection(null);
            }
          }}
          onMoveSelectedToPage={(targetPageId) => {
            if (selection && selection.kind !== 'zine-page') {
              moveItemToPage(selection, targetPageId);
            }
          }}
          onClearSelection={() => setSelection(null)}
          onUndoStroke={(pageId) => dispatch({ type: 'UNDO_STROKE', pageId })}
          onClearStrokes={(pageId) => dispatch({ type: 'CLEAR_STROKES', pageId })}
          onToggleCutGuides={(show) => dispatch({ type: 'TOGGLE_CUT_GUIDES', show })}
          onToggleGridOverlay={(show) => dispatch({ type: 'TOGGLE_GRID_OVERLAY', show })}
          onOrientationChange={(orientation) =>
            dispatch({ type: 'SET_ORIENTATION', orientation })
          }
          onOpenZineGuide={() => setZineGuideOpen(true)}
        />
      </div>

      <ZineGuideDialog
        open={zineGuideOpen}
        pageCount={project.zinePages.length}
        onClose={closeZineGuide}
      />
    </div>
  );
}

export default App;
