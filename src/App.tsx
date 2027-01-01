import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignLeft,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  CheckSquare,
  Clipboard,
  Copy,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Frame,
  ImagePlus,
  Lock,
  Maximize2,
  Pencil,
  RefreshCw,
  RotateCw,
  Scissors,
  Trash2,
  Unlock,
} from 'lucide-react';
import { AnnotationLayer } from './components/AnnotationLayer';
import { ContextMenu, type ContextMenuItem } from './components/ContextMenu';
import { ExportBar, type CanvasZoom } from './components/ExportBar';
import { FloatingSelectionBar, type FloatingSelectionBarMode } from './components/FloatingSelectionBar';
import { GridSheet, ZineSheet } from './components/GridSheet';
import { HomeHero } from './components/HomeHero';
import { InspectorPanel } from './components/InspectorPanel';
import { LayersPopover } from './components/LayersPopover';
import { PageRail } from './components/PageRail';
import { PlainSheet } from './components/PlainSheet';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { ZineGuideDialog } from './components/ZineGuideDialog';
import { computeZinePageCount, getZinePageItems, getZineSubGrid } from './engine';
import { useProjectStore } from './state/useProjectStore';
import {
  A4_LANDSCAPE_PT,
  type AlignKind,
  type AppMode,
  type AspectClass,
  type DistributeKind,
  type FreeformItem,
  type Orientation,
  type SelectionTarget,
  type ZinePhotosPerPage,
} from './types/project';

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
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

const FRAME_RATIOS: readonly AspectClass[] = ['9:16', '3:4', '2:3', '4:5', '1:1'];

export function App() {
  const [homeMode, setHomeMode] = useState<AppMode>('monthly');
  const [homeOrientation, setHomeOrientation] = useState<Orientation>('portrait');
  const [homeZinePhotosPerPage, setHomeZinePhotosPerPage] = useState<ZinePhotosPerPage>(4);
  const [zineGuideOpen, setZineGuideOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [zoom, setZoom] = useState<CanvasZoom>('fit');
  const [dropTargetPageId, setDropTargetPageId] = useState<string | null>(null);
  const [cropTarget, setCropTarget] = useState<Exclude<
    SelectionTarget,
    null | { kind: 'label' }
  > | null>(null);
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [isCanvasBusy, setIsCanvasBusy] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    items: ContextMenuItem[];
  }>({ open: false, x: 0, y: 0, items: [] });

  const replaceInputRef = useRef<HTMLInputElement>(null);
  const addPhotosInputRef = useRef<HTMLInputElement>(null);
  const pendingReplaceTargetRef = useRef<Exclude<
    SelectionTarget,
    null | { kind: 'label' }
  > | null>(null);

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
    canUndo,
    canRedo,
    setActivePageId,
    setSelection,
    setMultiSelection,
    undo,
    redo,
    copySelection,
    cutSelection,
    pasteClipboard,
    duplicateSelection,
    selectAllOnPage,
    replacePhotoForTarget,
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

  const closeContextMenu = useCallback(() => {
    setContextMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
  }, []);

  // Clear stale transient UI state on page/project switches.
  useEffect(() => {
    setCropTarget(null);
    setEditingLabelId(null);
    setIsCanvasBusy(false);
    closeContextMenu();
  }, [activePageId, project?.id, closeContextMenu]);

  useEffect(() => {
    if (!project) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open], .crop-overlay-backdrop')) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (event.key === 'Escape') {
        if (contextMenu.open) {
          event.preventDefault();
          closeContextMenu();
          return;
        }
        if (toolSettings.activeTool === 'delete') {
          updateToolSettings({ activeTool: 'select' });
        }
        setSelection(null);
        setMultiSelection([]);
        return;
      }

      if (event.key === '?' && !mod && !event.altKey) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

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
      if (mod && key === 'd') {
        event.preventDefault();
        duplicateSelection(activePageId || project.monthlyPages[0]?.id);
        return;
      }
      if (mod && key === 'a' && project.mode === 'monthly') {
        const pageId = activePageId || project.monthlyPages[0]?.id;
        if (pageId) {
          event.preventDefault();
          selectAllOnPage(pageId);
        }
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
        !mod &&
        (event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight' ||
          event.key === 'ArrowUp' ||
          event.key === 'ArrowDown')
      ) {
        const step = event.shiftKey ? 0.02 : 0.005;
        const dx =
          event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy =
          event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
        const targets =
          multiSelection.length > 0
            ? multiSelection.filter(Boolean)
            : selection
              ? [selection]
              : [];
        const currentPageId =
          activePageId ||
          (project.mode === 'zine' ? project.zinePages[0]?.id : project.monthlyPages[0]?.id);
        if (!currentPageId || targets.length === 0) return;

        const plainItemIds = targets
          .filter((t): t is Extract<SelectionTarget, { kind: 'plain-item' }> =>
            Boolean(t && t.kind === 'plain-item' && t.pageId === currentPageId),
          )
          .map((t) => t.itemId);
        const labelIds = targets
          .filter((t): t is Extract<SelectionTarget, { kind: 'label' }> =>
            Boolean(t && t.kind === 'label' && t.pageId === currentPageId),
          )
          .map((t) => t.labelId);

        if (plainItemIds.length > 0 || labelIds.length > 0) {
          event.preventDefault();
          if (plainItemIds.length > 0) {
            dispatch({ type: 'NUDGE_ITEMS', pageId: currentPageId, itemIds: plainItemIds, dx, dy });
          }
          for (const labelId of labelIds) {
            dispatch({ type: 'NUDGE_LABEL', pageId: currentPageId, labelId, dx, dy });
          }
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
        const deletable = targets.filter((t) => {
          if (!t) return false;
          if (t.kind === 'plain-item') {
            const page =
              project.mode === 'monthly'
                ? project.monthlyPages.find((p) => p.id === t.pageId)
                : undefined;
            const item =
              page?.kind === 'plain'
                ? page.items.find((it) => it.id === t.itemId)
                : page?.kind === 'grid'
                  ? page.extraItems?.find((it) => it.id === t.itemId)
                  : undefined;
            return !item?.locked;
          }
          return true;
        });
        if (deletable.length > 0) {
          event.preventDefault();
          for (const t of deletable) {
            if (t) dispatch({ type: 'DELETE_ITEM', target: t });
          }
          const remaining = targets.filter((t) => !deletable.includes(t));
          setSelection(remaining[0] ?? null);
          setMultiSelection(remaining.length > 1 ? remaining : []);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activePageId,
    closeContextMenu,
    contextMenu.open,
    copySelection,
    cutSelection,
    dispatch,
    duplicateSelection,
    multiSelection,
    pasteClipboard,
    project,
    redo,
    selectAllOnPage,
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
    a: SelectionTarget,
    b: SelectionTarget,
  ): boolean => {
    if (!a || !b || a.kind !== b.kind || a.pageId !== b.pageId) return false;
    if (a.kind === 'grid-slot' && b.kind === 'grid-slot') return a.slotIndex === b.slotIndex;
    if (a.kind === 'plain-item' && b.kind === 'plain-item') return a.itemId === b.itemId;
    if (a.kind === 'label' && b.kind === 'label') return a.labelId === b.labelId;
    if (a.kind === 'zine-page' && b.kind === 'zine-page') {
      return (a.subSlotIndex ?? 0) === (b.subSlotIndex ?? 0);
    }
    return true;
  };

  const toggleMultiSelection = (target: NonNullable<SelectionTarget>) => {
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

  const getActiveTargets = (): Array<Exclude<SelectionTarget, null>> => {
    if (multiSelection.length > 0) {
      return multiSelection.filter((t): t is Exclude<SelectionTarget, null> => Boolean(t));
    }
    return selection ? [selection] : [];
  };

  const getPlainItemFromActive = (itemId: string): FreeformItem | undefined => {
    if (!activePage || activePage.kind === 'zine') return undefined;
    if (activePage.kind === 'plain') return activePage.items.find((it) => it.id === itemId);
    return activePage.extraItems?.find((it) => it.id === itemId);
  };

  const handleSelectPage = (pageId: string) => {
    setActivePageId(pageId);
    if (multiSelection.length > 0) {
      setMultiSelection([]);
    }
    if (
      selection &&
      (selection.kind === 'plain-item' || selection.kind === 'label') &&
      selection.pageId !== pageId
    ) {
      setSelection(null);
    }
  };

  const handleSelectOrSwapSlot = (pageId: string, slotIndex: number, additive = false) => {
    if (additive) {
      // Allow Shift+click selecting both filled photos and empty/auto-generated grid slots.
      toggleMultiSelection({ kind: 'grid-slot', pageId, slotIndex });
      return;
    }

    const hadMultipleSelected = multiSelection.length > 1;
    setMultiSelection([]);
    if (!hadMultipleSelected && selection?.kind === 'grid-slot') {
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

  const handleSelectOrSwapPanel = (pageId: string, subSlotIndex?: number, altKey = false) => {
    const perPage = project.zinePhotosPerPage ?? 1;
    if (selection?.kind === 'zine-page') {
      if (selection.pageId === pageId) {
        if (
          subSlotIndex !== undefined &&
          subSlotIndex !== (selection.subSlotIndex ?? 0)
        ) {
          if (altKey) {
            dispatch({
              type: 'SWAP_ZINE_SUB_SLOTS',
              pageId,
              subSlotA: selection.subSlotIndex ?? 0,
              subSlotB: subSlotIndex,
            });
            setSelection({ kind: 'zine-page', pageId, subSlotIndex });
            return;
          }
          const page = project.zinePages.find((p) => p.id === pageId);
          const items = page ? getZinePageItems(page, perPage) : [];
          if (items[subSlotIndex]) {
            setSelection({ kind: 'zine-page', pageId, subSlotIndex });
            return;
          }
        }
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
    if (!page) {
      setSelection(null);
      return;
    }
    const items = getZinePageItems(page, perPage);
    const idx = subSlotIndex ?? 0;
    if (perPage > 1 ? items[idx] : (page.item ?? items[0])) {
      setSelection({
        kind: 'zine-page',
        pageId,
        ...(perPage > 1 ? { subSlotIndex: idx } : {}),
      });
    } else {
      setSelection(null);
    }
  };

  const handleAddFrame = (aspectClass: AspectClass) => {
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
  };

  const triggerReplaceForTarget = (
    target: Exclude<SelectionTarget, null | { kind: 'label' }>,
  ) => {
    if (target.kind === 'plain-item') {
      const item = getPlainItemFromActive(target.itemId);
      if (item?.locked) return;
    }
    pendingReplaceTargetRef.current = target;
    replaceInputRef.current?.click();
  };

  const openCropForTarget = (
    target: Exclude<SelectionTarget, null | { kind: 'label' }>,
  ) => {
    setCropTarget(target);
  };

  const handleRotateTargets = (targets: Array<Exclude<SelectionTarget, null>>) => {
    if (targets.length === 1) {
      dispatch({ type: 'ROTATE_ITEM', target: targets[0]!, deltaDeg: 90 });
    } else if (targets.length > 1) {
      dispatch({ type: 'ROTATE_ITEMS_BATCH', targets, deltaDeg: 90 });
    }
  };

  const handleToggleFitTargets = (
    targets: Array<Exclude<SelectionTarget, null | { kind: 'label' }>>,
  ) => {
    if (targets.length === 1) {
      dispatch({ type: 'TOGGLE_FIT_ITEM', target: targets[0]! });
    } else if (targets.length > 1) {
      dispatch({ type: 'TOGGLE_FIT_ITEMS_BATCH', targets });
    }
  };

  const handleFlipTargets = (
    targets: Array<Exclude<SelectionTarget, null | { kind: 'label' }>>,
    axis: 'x' | 'y',
  ) => {
    if (targets.length > 0) {
      dispatch({ type: 'FLIP_ITEMS', targets, axis });
    }
  };

  const handleDeleteTargets = (targets: Array<Exclude<SelectionTarget, null>>) => {
    const deletable = targets.filter(
      (t) => !(t.kind === 'plain-item' && getPlainItemFromActive(t.itemId)?.locked),
    );
    if (deletable.length === 0) return;
    for (const t of deletable) {
      dispatch({ type: 'DELETE_ITEM', target: t });
    }
    const remaining = targets.filter((t) => !deletable.includes(t));
    setSelection(remaining[0] ?? null);
    setMultiSelection(remaining.length > 1 ? remaining : []);
  };

  const handleToggleLockTargets = (targets: Array<Exclude<SelectionTarget, null>>) => {
    if (!activePage || activePage.kind === 'zine') return;
    const plainTargets = targets.filter(
      (t): t is Extract<SelectionTarget, { kind: 'plain-item' }> =>
        t.kind === 'plain-item' && t.pageId === activePage.id,
    );
    if (plainTargets.length === 0) return;
    const allLocked = plainTargets.every((t) => Boolean(getPlainItemFromActive(t.itemId)?.locked));
    dispatch({
      type: 'UPDATE_ITEMS_STYLE',
      targets: plainTargets,
      patch: { locked: !allLocked },
    });
  };

  const handleAlignOnActivePage = (align: AlignKind) => {
    if (!activePage || activePage.kind === 'zine') return;
    const itemIds = getActiveTargets()
      .filter((t): t is Extract<SelectionTarget, { kind: 'plain-item' }> =>
        t.kind === 'plain-item' && t.pageId === activePage.id,
      )
      .map((t) => t.itemId);
    if (itemIds.length > 0) {
      dispatch({ type: 'ALIGN_ITEMS', pageId: activePage.id, itemIds, align });
    }
  };

  const handleDistributeOnActivePage = (axis: DistributeKind) => {
    if (!activePage || activePage.kind === 'zine') return;
    const itemIds = getActiveTargets()
      .filter((t): t is Extract<SelectionTarget, { kind: 'plain-item' }> =>
        t.kind === 'plain-item' && t.pageId === activePage.id,
      )
      .map((t) => t.itemId);
    if (itemIds.length >= 3) {
      dispatch({ type: 'DISTRIBUTE_ITEMS', pageId: activePage.id, itemIds, axis });
    }
  };

  const buildSelectionMenuItems = (
    targets: Array<Exclude<SelectionTarget, null>>,
  ): ContextMenuItem[] => {
    if (targets.length === 0) return [];
    const isMulti = targets.length >= 2;

    if (!isMulti) {
      const target = targets[0]!;
      if (target.kind === 'label') {
        return [
          {
            id: 'edit-label',
            label: 'Edit Text',
            icon: <Pencil size={14} />,
            onSelect: () => setEditingLabelId(target.labelId),
          },
          {
            id: 'rotate',
            label: 'Rotate 90°',
            icon: <RotateCw size={14} />,
            onSelect: () => handleRotateTargets([target]),
          },
          {
            id: 'duplicate',
            label: 'Duplicate',
            shortcut: '⌘D',
            icon: <Copy size={14} />,
            onSelect: () => duplicateSelection(target.pageId),
          },
          {
            id: 'cut',
            label: 'Cut',
            shortcut: '⌘X',
            separatorBefore: true,
            icon: <Scissors size={14} />,
            disabled: project.mode !== 'monthly',
            onSelect: () => cutSelection(),
          },
          {
            id: 'copy',
            label: 'Copy',
            shortcut: '⌘C',
            icon: <Copy size={14} />,
            disabled: project.mode !== 'monthly',
            onSelect: () => copySelection(),
          },
          {
            id: 'delete',
            label: 'Delete',
            shortcut: '⌫',
            danger: true,
            separatorBefore: true,
            icon: <Trash2 size={14} />,
            onSelect: () => handleDeleteTargets([target]),
          },
        ];
      }

      const plainItem =
        target.kind === 'plain-item' ? getPlainItemFromActive(target.itemId) : undefined;
      const targetZinePage =
        target.kind === 'zine-page'
          ? project.zinePages.find((p) => p.id === target.pageId)
          : undefined;
      const isLocked = Boolean(plainItem?.locked);
      const hasPhoto =
        target.kind === 'plain-item'
          ? Boolean(plainItem?.photoId)
          : target.kind === 'grid-slot'
            ? Boolean(
                activePage?.kind === 'grid' && activePage.slots[target.slotIndex]?.photoId,
              )
            : target.kind === 'zine-page' && targetZinePage
              ? Boolean(
                  getZinePageItems(targetZinePage, project.zinePhotosPerPage ?? 1)[
                    target.subSlotIndex ?? 0
                  ]?.photoId,
                )
              : true;
      const fitMode =
        target.kind === 'plain-item'
          ? plainItem?.fitMode
          : target.kind === 'grid-slot' && activePage?.kind === 'grid'
            ? activePage.slots[target.slotIndex]?.fitMode
            : target.kind === 'zine-page' && targetZinePage
              ? getZinePageItems(targetZinePage, project.zinePhotosPerPage ?? 1)[
                  target.subSlotIndex ?? 0
                ]?.fitMode
              : 'cover';

      const items: ContextMenuItem[] = [];
      if (hasPhoto) {
        items.push({
          id: 'crop',
          label: 'Crop…',
          icon: <Crop size={14} />,
          onSelect: () => openCropForTarget(target),
        });
      }
      items.push({
        id: 'replace',
        label: hasPhoto ? 'Replace Photo…' : 'Add Photo…',
        icon: <RefreshCw size={14} />,
        disabled: isLocked,
        onSelect: () => triggerReplaceForTarget(target),
      });
      items.push({
        id: 'fit',
        label: fitMode === 'cover' ? 'Fit (Contain)' : 'Fill (Cover)',
        icon: <Maximize2 size={14} />,
        separatorBefore: true,
        onSelect: () => handleToggleFitTargets([target]),
      });
      items.push({
        id: 'rotate',
        label: 'Rotate 90°',
        icon: <RotateCw size={14} />,
        disabled: isLocked,
        onSelect: () => handleRotateTargets([target]),
      });
      items.push({
        id: 'flip-x',
        label: 'Flip Horizontal',
        icon: <FlipHorizontal2 size={14} />,
        disabled: isLocked,
        onSelect: () => handleFlipTargets([target], 'x'),
      });
      items.push({
        id: 'flip-y',
        label: 'Flip Vertical',
        icon: <FlipVertical2 size={14} />,
        disabled: isLocked,
        onSelect: () => handleFlipTargets([target], 'y'),
      });

      if (target.kind === 'plain-item') {
        items.push({
          id: 'lock',
          label: isLocked ? 'Unlock' : 'Lock',
          icon: isLocked ? <Unlock size={14} /> : <Lock size={14} />,
          separatorBefore: true,
          onSelect: () => handleToggleLockTargets([target]),
        });
        items.push({
          id: 'front',
          label: 'Bring to Front',
          icon: <ArrowUpToLine size={14} />,
          onSelect: () =>
            dispatch({
              type: 'REORDER_Z_INDEX',
              pageId: target.pageId,
              itemIds: [target.itemId],
              action: 'front',
            }),
        });
        items.push({
          id: 'forward',
          label: 'Bring Forward',
          icon: <ArrowUp size={14} />,
          onSelect: () =>
            dispatch({
              type: 'REORDER_Z_INDEX',
              pageId: target.pageId,
              itemIds: [target.itemId],
              action: 'forward',
            }),
        });
        items.push({
          id: 'backward',
          label: 'Send Backward',
          icon: <ArrowDown size={14} />,
          onSelect: () =>
            dispatch({
              type: 'REORDER_Z_INDEX',
              pageId: target.pageId,
              itemIds: [target.itemId],
              action: 'backward',
            }),
        });
        items.push({
          id: 'back',
          label: 'Send to Back',
          icon: <ArrowDownToLine size={14} />,
          onSelect: () =>
            dispatch({
              type: 'REORDER_Z_INDEX',
              pageId: target.pageId,
              itemIds: [target.itemId],
              action: 'back',
            }),
        });
      }

      if (project.mode === 'monthly') {
        items.push({
          id: 'cut',
          label: 'Cut',
          shortcut: '⌘X',
          icon: <Scissors size={14} />,
          separatorBefore: true,
          disabled: isLocked,
          onSelect: () => cutSelection(),
        });
        items.push({
          id: 'copy',
          label: 'Copy',
          shortcut: '⌘C',
          icon: <Copy size={14} />,
          onSelect: () => copySelection(),
        });
        items.push({
          id: 'duplicate',
          label: 'Duplicate',
          shortcut: '⌘D',
          icon: <Copy size={14} />,
          onSelect: () => duplicateSelection(target.pageId),
        });
      }

      items.push({
        id: 'delete',
        label: 'Delete',
        shortcut: '⌫',
        danger: true,
        separatorBefore: true,
        icon: <Trash2 size={14} />,
        disabled: isLocked,
        onSelect: () => handleDeleteTargets([target]),
      });

      return items;
    }

    // Multi-selection menu
    const plainIds = targets
      .filter((t): t is Extract<SelectionTarget, { kind: 'plain-item' }> =>
        t.kind === 'plain-item',
      )
      .map((t) => t.itemId);
    const nonLabelTargets = targets.filter(
      (t): t is Exclude<SelectionTarget, null | { kind: 'label' }> => t.kind !== 'label',
    );
    const multiItems: ContextMenuItem[] = [];

    if (plainIds.length >= 2 && activePage && activePage.kind !== 'zine') {
      const alignChildren: ContextMenuItem[] = [
        {
          id: 'align-left',
          label: 'Align Left',
          icon: <AlignStartVertical size={14} />,
          onSelect: () => handleAlignOnActivePage('left'),
        },
        {
          id: 'align-center',
          label: 'Align Center',
          icon: <AlignCenterVertical size={14} />,
          onSelect: () => handleAlignOnActivePage('center'),
        },
        {
          id: 'align-right',
          label: 'Align Right',
          icon: <AlignEndVertical size={14} />,
          onSelect: () => handleAlignOnActivePage('right'),
        },
        {
          id: 'align-top',
          label: 'Align Top',
          separatorBefore: true,
          icon: <AlignStartHorizontal size={14} />,
          onSelect: () => handleAlignOnActivePage('top'),
        },
        {
          id: 'align-middle',
          label: 'Align Middle',
          icon: <AlignCenterHorizontal size={14} />,
          onSelect: () => handleAlignOnActivePage('middle'),
        },
        {
          id: 'align-bottom',
          label: 'Align Bottom',
          icon: <AlignEndHorizontal size={14} />,
          onSelect: () => handleAlignOnActivePage('bottom'),
        },
      ];
      if (plainIds.length >= 3) {
        alignChildren.push(
          {
            id: 'dist-h',
            label: 'Distribute Horizontally',
            separatorBefore: true,
            icon: <AlignHorizontalSpaceAround size={14} />,
            onSelect: () => handleDistributeOnActivePage('horizontal'),
          },
          {
            id: 'dist-v',
            label: 'Distribute Vertically',
            icon: <AlignVerticalSpaceAround size={14} />,
            onSelect: () => handleDistributeOnActivePage('vertical'),
          },
        );
      }
      multiItems.push({
        id: 'align-menu',
        label: 'Align & Distribute',
        icon: <AlignLeft size={14} />,
        children: alignChildren,
      });
    }

    multiItems.push({
      id: 'rotate',
      label: 'Rotate 90°',
      icon: <RotateCw size={14} />,
      onSelect: () => handleRotateTargets(targets),
    });
    if (nonLabelTargets.length > 0) {
      multiItems.push({
        id: 'flip-x',
        label: 'Flip Horizontal',
        icon: <FlipHorizontal2 size={14} />,
        onSelect: () => handleFlipTargets(nonLabelTargets, 'x'),
      });
    }
    if (plainIds.length > 0) {
      const allLocked = plainIds.every((id) => Boolean(getPlainItemFromActive(id)?.locked));
      multiItems.push({
        id: 'lock',
        label: allLocked ? 'Unlock Selection' : 'Lock Selection',
        icon: allLocked ? <Unlock size={14} /> : <Lock size={14} />,
        onSelect: () => handleToggleLockTargets(targets),
      });
    }
    multiItems.push(
      {
        id: 'cut',
        label: 'Cut',
        shortcut: '⌘X',
        separatorBefore: true,
        icon: <Scissors size={14} />,
        onSelect: () => cutSelection(),
      },
      {
        id: 'copy',
        label: 'Copy',
        shortcut: '⌘C',
        icon: <Copy size={14} />,
        onSelect: () => copySelection(),
      },
      {
        id: 'duplicate',
        label: 'Duplicate',
        shortcut: '⌘D',
        icon: <Copy size={14} />,
        onSelect: () => duplicateSelection(activePage?.id),
      },
      {
        id: 'delete',
        label: 'Delete Selection',
        shortcut: '⌫',
        danger: true,
        separatorBefore: true,
        icon: <Trash2 size={14} />,
        onSelect: () => handleDeleteTargets(targets),
      },
    );

    return multiItems;
  };

  const buildBlankMenuItems = (pageId: string): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [];
    if (project.mode === 'monthly') {
      items.push(
        {
          id: 'paste',
          label: 'Paste',
          shortcut: '⌘V',
          icon: <Clipboard size={14} />,
          onSelect: () => pasteClipboard(pageId),
        },
        {
          id: 'select-all',
          label: 'Select All',
          shortcut: '⌘A',
          icon: <CheckSquare size={14} />,
          onSelect: () => selectAllOnPage(pageId),
        },
      );
    }
    items.push({
      id: 'add-photos',
      label: 'Add Photos…',
      separatorBefore: items.length > 0,
      icon: <ImagePlus size={14} />,
      onSelect: () => addPhotosInputRef.current?.click(),
    });
    if (project.mode === 'monthly') {
      items.push({
        id: 'add-frame',
        label: 'Add Frame',
        icon: <Frame size={14} />,
        children: FRAME_RATIOS.map((ratio) => ({
          id: `frame-${ratio}`,
          label: `${ratio} Frame`,
          onSelect: () => handleAddFrame(ratio),
        })),
      });
    }
    return items;
  };

  const openContextMenuAt = (x: number, y: number, items: ContextMenuItem[]) => {
    if (items.length === 0) return;
    setContextMenu({ open: true, x, y, items });
  };

  const zinePanelPt =
    project.mode === 'zine'
      ? computeZinePageCount(project.zinePages.length) === 8
        ? { width: A4_LANDSCAPE_PT.width / 4, height: A4_LANDSCAPE_PT.height / 2 }
        : { width: A4_LANDSCAPE_PT.width / 2, height: A4_LANDSCAPE_PT.height }
      : undefined;

  // Compute FloatingSelectionBar props for the currently active sheet
  const activeTargets = getActiveTargets();
  const pageTargets = activePage
    ? activeTargets.filter((t) => t.pageId === activePage.id)
    : [];

  let floatingAnchorRect: { x: number; y: number; width: number; height: number } | null = null;
  let floatingMode: FloatingSelectionBarMode = 'single-item';
  let floatingItemState:
    | {
        hasPhoto: boolean;
        locked?: boolean;
        fitMode?: 'cover' | 'contain';
        canArrange?: boolean;
        canDuplicate?: boolean;
      }
    | undefined;

  if (
    activePage &&
    !cropTarget &&
    !isCanvasBusy &&
    toolSettings.activeTool === 'select' &&
    pageTargets.length > 0
  ) {
    if (pageTargets.length >= 2) {
      const rects: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (const t of pageTargets) {
        if (t.kind === 'plain-item') {
          const item = getPlainItemFromActive(t.itemId);
          if (item) rects.push({ x: item.x, y: item.y, width: item.width, height: item.height });
        } else if (t.kind === 'grid-slot' && activePage.kind === 'grid') {
          const col = t.slotIndex % activePage.cols;
          const row = Math.floor(t.slotIndex / activePage.cols);
          rects.push({
            x: col / activePage.cols,
            y: row / activePage.rows,
            width: 1 / activePage.cols,
            height: 1 / activePage.rows,
          });
        } else if (t.kind === 'label') {
          const lbl = activePage.labels.find((l) => l.id === t.labelId);
          if (lbl) rects.push({ x: lbl.x, y: lbl.y, width: 0.14, height: 0.04 });
        }
      }
      if (rects.length > 0) {
        const minX = Math.min(...rects.map((r) => r.x));
        const minY = Math.min(...rects.map((r) => r.y));
        const maxX = Math.max(...rects.map((r) => r.x + r.width));
        const maxY = Math.max(...rects.map((r) => r.y + r.height));
        floatingAnchorRect = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
        floatingMode = 'multi';
      }
    } else {
      const single = pageTargets[0]!;
      if (single.kind === 'plain-item') {
        const item = getPlainItemFromActive(single.itemId);
        if (item) {
          floatingAnchorRect = { x: item.x, y: item.y, width: item.width, height: item.height };
          floatingMode = 'single-item';
          floatingItemState = {
            hasPhoto: Boolean(item.photoId),
            locked: Boolean(item.locked),
            fitMode: item.fitMode,
            canArrange: true,
            canDuplicate: true,
          };
        }
      } else if (single.kind === 'grid-slot' && activePage.kind === 'grid') {
        const slot = activePage.slots[single.slotIndex];
        if (slot) {
          const col = single.slotIndex % activePage.cols;
          const row = Math.floor(single.slotIndex / activePage.cols);
          floatingAnchorRect = {
            x: col / activePage.cols,
            y: row / activePage.rows,
            width: 1 / activePage.cols,
            height: 1 / activePage.rows,
          };
          floatingMode = 'single-slot';
          floatingItemState = {
            hasPhoto: Boolean(slot.photoId),
            fitMode: slot.fitMode,
            canArrange: false,
            canDuplicate: true,
          };
        }
      } else if (single.kind === 'zine-page' && activePage.kind === 'zine') {
        const perPage = project.zinePhotosPerPage ?? 1;
        const items = getZinePageItems(activePage, perPage);
        const subIdx = single.subSlotIndex ?? 0;
        const slot = perPage > 1 ? items[subIdx] : (activePage.item ?? items[0]);
        if (slot) {
          if (perPage > 1) {
            const subGrid = getZineSubGrid(perPage);
            const col = subIdx % subGrid.cols;
            const row = Math.floor(subIdx / subGrid.cols);
            floatingAnchorRect = {
              x: col / subGrid.cols,
              y: row / subGrid.rows,
              width: 1 / subGrid.cols,
              height: 1 / subGrid.rows,
            };
          } else {
            floatingAnchorRect = { x: 0.1, y: 0.12, width: 0.8, height: 0.76 };
          }
          floatingMode = 'single-slot';
          floatingItemState = {
            hasPhoto: Boolean(slot.photoId),
            fitMode: slot.fitMode,
            canArrange: false,
            canDuplicate: false,
          };
        }
      } else if (single.kind === 'label') {
        const label = activePage.labels.find((l) => l.id === single.labelId);
        if (label) {
          floatingAnchorRect = { x: label.x, y: label.y, width: 0.16, height: 0.045 };
          floatingMode = 'label';
        }
      }
    }
  }

  const singleTarget = pageTargets.length === 1 ? pageTargets[0]! : null;
  const nonLabelPageTargets = pageTargets.filter(
    (t): t is Exclude<SelectionTarget, null | { kind: 'label' }> => t.kind !== 'label',
  );
  const selectedPlainItemIds = pageTargets
    .filter((t): t is Extract<SelectionTarget, { kind: 'plain-item' }> => t.kind === 'plain-item')
    .map((t) => t.itemId);

  const floatingBar =
    activePage && floatingAnchorRect ? (
      <FloatingSelectionBar
        anchorRect={floatingAnchorRect}
        mode={floatingMode}
        itemState={floatingItemState}
        selectionCount={pageTargets.length}
        onCrop={
          singleTarget && singleTarget.kind !== 'label' && floatingItemState?.hasPhoto
            ? () => openCropForTarget(singleTarget)
            : undefined
        }
        onReplacePhoto={
          singleTarget && singleTarget.kind !== 'label'
            ? () => triggerReplaceForTarget(singleTarget)
            : undefined
        }
        onRotate={() => handleRotateTargets(pageTargets)}
        onFlipX={
          nonLabelPageTargets.length > 0
            ? () => handleFlipTargets(nonLabelPageTargets, 'x')
            : undefined
        }
        onDuplicate={() => duplicateSelection(activePage.id)}
        onBringForward={
          singleTarget?.kind === 'plain-item'
            ? () =>
                dispatch({
                  type: 'REORDER_Z_INDEX',
                  pageId: activePage.id,
                  itemIds: [singleTarget.itemId],
                  action: 'forward',
                })
            : undefined
        }
        onSendBackward={
          singleTarget?.kind === 'plain-item'
            ? () =>
                dispatch({
                  type: 'REORDER_Z_INDEX',
                  pageId: activePage.id,
                  itemIds: [singleTarget.itemId],
                  action: 'backward',
                })
            : undefined
        }
        onToggleLock={
          singleTarget?.kind === 'plain-item'
            ? () => handleToggleLockTargets([singleTarget])
            : undefined
        }
        onAlign={
          floatingMode === 'multi' && selectedPlainItemIds.length >= 2
            ? handleAlignOnActivePage
            : undefined
        }
        onDistribute={
          floatingMode === 'multi' && selectedPlainItemIds.length >= 3
            ? handleDistributeOnActivePage
            : undefined
        }
        onEditLabel={
          singleTarget?.kind === 'label'
            ? () => setEditingLabelId(singleTarget.labelId)
            : undefined
        }
        onDelete={() => handleDeleteTargets(pageTargets)}
        onOpenMore={(anchorEl) => {
          const rect = anchorEl.getBoundingClientRect();
          openContextMenuAt(rect.right - 204, rect.bottom + 4, buildSelectionMenuItems(pageTargets));
        }}
      />
    ) : null;

  const sheetOverlays = activePage ? (
    <>
      <AnnotationLayer
        pageId={activePage.id}
        orientation={project.mode === 'zine' ? 'portrait' : project.orientation}
        pageDimensionsPt={zinePanelPt}
        strokes={activePage.strokes}
        labels={activePage.labels}
        activeTool={toolSettings.activeTool}
        toolSettings={toolSettings}
        selection={selection}
        editingLabelId={editingLabelId}
        onEditingLabelDone={() => setEditingLabelId(null)}
        onAddStroke={(pageId, stroke) => dispatch({ type: 'ADD_STROKE', pageId, stroke })}
        onAddLabel={(pageId, label) => dispatch({ type: 'ADD_LABEL', pageId, label })}
        onUpdateLabel={(pageId, labelId, patch) =>
          dispatch({ type: 'UPDATE_LABEL', pageId, labelId, patch })
        }
        onSelectLabel={(pageId, labelId) => {
          setMultiSelection([]);
          setSelection({ kind: 'label', pageId, labelId });
        }}
        onContextMenuLabel={(e, pageId, labelId) => {
          const target: Exclude<SelectionTarget, null> = { kind: 'label', pageId, labelId };
          setMultiSelection([]);
          setSelection(target);
          openContextMenuAt(e.clientX, e.clientY, buildSelectionMenuItems([target]));
        }}
      />
      {floatingBar}
    </>
  ) : null;

  return (
    <div className="studio-shell">
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        className="visually-hidden"
        onChange={(e) => {
          const target = pendingReplaceTargetRef.current;
          if (target && e.target.files && e.target.files.length > 0) {
            void replacePhotoForTarget(target, Array.from(e.target.files));
          }
          pendingReplaceTargetRef.current = null;
          e.target.value = '';
        }}
      />
      <input
        ref={addPhotosInputRef}
        type="file"
        accept="image/*"
        multiple
        className="visually-hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void importFilesToProject(Array.from(e.target.files));
            e.target.value = '';
          }
        }}
      />

      <ExportBar
        title={project.title}
        mode={project.mode}
        format={exportFormat}
        isExporting={isExporting}
        canExport={!isImporting}
        canUndo={canUndo}
        canRedo={canRedo}
        zoom={zoom}
        layersOpen={layersOpen}
        layersCount={
          activePage
            ? (activePage.kind === 'plain'
                ? activePage.items.length
                : activePage.kind === 'grid'
                  ? (activePage.extraItems?.length ?? 0)
                  : 0) + activePage.labels.length
            : 0
        }
        layersPopover={
          <LayersPopover
            open={layersOpen}
            activePage={activePage}
            photos={project.photos}
            photoUrls={photoUrls}
            selection={selection}
            multiSelection={multiSelection}
            onClose={() => setLayersOpen(false)}
            onSelectItem={(pageId, itemId, additive) => {
              if (additive) {
                toggleMultiSelection({ kind: 'plain-item', pageId, itemId });
              } else {
                setMultiSelection([]);
                setSelection({ kind: 'plain-item', pageId, itemId });
              }
            }}
            onSelectLabel={(pageId, labelId) => {
              setMultiSelection([]);
              setSelection({ kind: 'label', pageId, labelId });
            }}
            onReorderLayers={(pageId, orderedIdsTopToBottom) => {
              dispatch({ type: 'SET_LAYER_ORDER', pageId, orderedItemIds: orderedIdsTopToBottom });
            }}
            onToggleLockItem={(pageId, itemId) => {
              const target: Exclude<SelectionTarget, null> = { kind: 'plain-item', pageId, itemId };
              handleToggleLockTargets([target]);
            }}
            onDeleteItem={(target) => {
              dispatch({ type: 'DELETE_ITEM', target });
              setSelection(null);
              setMultiSelection([]);
            }}
          />
        }
        onBackHome={() => {
          setZineGuideOpen(false);
          setShortcutsOpen(false);
          setLayersOpen(false);
          void closeProjectToHome();
        }}
        onTitleChange={(title) => dispatch({ type: 'SET_TITLE', title })}
        onFormatChange={setExportFormat}
        onExport={() => void triggerExport()}
        onUndo={undo}
        onRedo={redo}
        onZoomChange={setZoom}
        onToggleLayers={() => setLayersOpen((open) => !open)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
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
          onDuplicateMonthlyPage={(pageId) =>
            dispatch({ type: 'DUPLICATE_MONTHLY_PAGE', pageId })
          }
          onReorderMonthlyPage={(fromIndex, toIndex) =>
            dispatch({ type: 'REORDER_MONTHLY_PAGE', fromIndex, toIndex })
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

        <main
          className="studio-canvas"
          aria-label="Print sheet workspace"
          onPointerDown={(e) => {
            if (toolSettings.activeTool !== 'select') return;
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            const target = e.target as HTMLElement | null;
            if (
              target === e.currentTarget ||
              target?.classList.contains('sheet-stage') ||
              target?.classList.contains('zine-stage') ||
              target?.classList.contains('zine-all-grid') ||
              target?.classList.contains('zine-all-card') ||
              target?.classList.contains('zine-all-caption') ||
              target?.classList.contains('zine-view-bar')
            ) {
              setSelection(null);
              setMultiSelection([]);
            }
          }}
        >
          {project.mode === 'monthly' && activePage?.kind === 'grid' && (
            <GridSheet
              page={activePage}
              orientation={project.orientation}
              zoom={zoom}
              showCutGuides={project.showCutGuides}
              showGridOverlay={project.showGridOverlay ?? true}
              photoUrls={photoUrls}
              photos={project.photos}
              selection={selection}
              multiSelection={multiSelection}
              activeTool={toolSettings.activeTool}
              cropTarget={
                cropTarget && cropTarget.pageId === activePage.id
                  ? cropTarget.kind === 'grid-slot'
                    ? { kind: 'grid-slot', slotIndex: cropTarget.slotIndex }
                    : cropTarget.kind === 'plain-item'
                      ? { kind: 'plain-item', itemId: cropTarget.itemId }
                      : null
                  : null
              }
              onCropTargetChange={(next) => {
                if (!next) setCropTarget(null);
                else if (next.kind === 'grid-slot') {
                  setCropTarget({
                    kind: 'grid-slot',
                    pageId: activePage.id,
                    slotIndex: next.slotIndex,
                  });
                } else {
                  setCropTarget({
                    kind: 'plain-item',
                    pageId: activePage.id,
                    itemId: next.itemId,
                  });
                }
              }}
              onInteractionBusyChange={setIsCanvasBusy}
              onSelectOrSwapSlot={handleSelectOrSwapSlot}
              onSelectExtraItem={(pageId, itemId, additive) => {
                if (additive) {
                  toggleMultiSelection({ kind: 'plain-item', pageId, itemId });
                } else {
                  setMultiSelection([]);
                  setSelection({ kind: 'plain-item', pageId, itemId });
                }
              }}
              onAltSwapTarget={(target) => {
                if (selection && (selection.kind === 'grid-slot' || selection.kind === 'plain-item')) {
                  dispatch({ type: 'SWAP_ITEMS', source: selection, target });
                  setMultiSelection([]);
                  setSelection(target);
                }
              }}
              onSelectManyTargets={(targets) => {
                setMultiSelection(targets);
                setSelection(targets[targets.length - 1] ?? null);
              }}
              onClearSelection={() => {
                setSelection(null);
                setMultiSelection([]);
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
              onCommitCropWithBounds={(pageId, itemId, bounds, crop) =>
                dispatch({
                  type: 'COMMIT_CROP_WITH_BOUNDS',
                  target: { kind: 'plain-item', pageId, itemId },
                  bounds,
                  crop,
                })
              }
              onUploadToSlot={(pageId, slotIndex, files) =>
                void uploadFilesToSlot(pageId, slotIndex, files)
              }
              onContextMenuSlot={(e, slotIndex) => {
                const slotTarget: Exclude<SelectionTarget, null> = {
                  kind: 'grid-slot',
                  pageId: activePage.id,
                  slotIndex,
                };
                const current = getActiveTargets();
                const inCurrent = current.some((t) => matchesTarget(t, slotTarget));
                const nextTargets = inCurrent ? current : [slotTarget];
                if (!inCurrent) {
                  setMultiSelection([]);
                  setSelection(slotTarget);
                }
                openContextMenuAt(e.clientX, e.clientY, buildSelectionMenuItems(nextTargets));
              }}
              onContextMenuExtra={(e, item) => {
                const extraTarget: Exclude<SelectionTarget, null> = {
                  kind: 'plain-item',
                  pageId: activePage.id,
                  itemId: item.id,
                };
                const current = getActiveTargets();
                const inCurrent = current.some((t) => matchesTarget(t, extraTarget));
                const nextTargets = inCurrent ? current : [extraTarget];
                if (!inCurrent) {
                  setMultiSelection([]);
                  setSelection(extraTarget);
                }
                openContextMenuAt(e.clientX, e.clientY, buildSelectionMenuItems(nextTargets));
              }}
              onContextMenuBlank={(e) =>
                openContextMenuAt(e.clientX, e.clientY, buildBlankMenuItems(activePage.id))
              }
            >
              {sheetOverlays}
            </GridSheet>
          )}

          {project.mode === 'monthly' && activePage?.kind === 'plain' && (
            <PlainSheet
              page={activePage}
              orientation={project.orientation}
              zoom={zoom}
              showGridOverlay={project.showGridOverlay ?? true}
              photoUrls={photoUrls}
              photos={project.photos}
              selection={selection}
              multiSelection={multiSelection}
              activeTool={toolSettings.activeTool}
              cropItemId={
                cropTarget?.kind === 'plain-item' && cropTarget.pageId === activePage.id
                  ? cropTarget.itemId
                  : null
              }
              onCropItemIdChange={(itemId) =>
                setCropTarget(
                  itemId ? { kind: 'plain-item', pageId: activePage.id, itemId } : null,
                )
              }
              onInteractionBusyChange={setIsCanvasBusy}
              onSelectItem={(pageId, itemId, additive) => {
                if (additive) {
                  toggleMultiSelection({ kind: 'plain-item', pageId, itemId });
                } else {
                  setMultiSelection([]);
                  setSelection({ kind: 'plain-item', pageId, itemId });
                }
              }}
              onAltSwapItem={(pageId, itemId) => {
                if (selection && (selection.kind === 'plain-item' || selection.kind === 'grid-slot')) {
                  const target = { kind: 'plain-item' as const, pageId, itemId };
                  dispatch({ type: 'SWAP_ITEMS', source: selection, target });
                  setMultiSelection([]);
                  setSelection(target);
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
              onCommitCropWithBounds={(pageId, itemId, bounds, crop) =>
                dispatch({
                  type: 'COMMIT_CROP_WITH_BOUNDS',
                  target: { kind: 'plain-item', pageId, itemId },
                  bounds,
                  crop,
                })
              }
              onResizeItem={(pageId, itemId, bounds, cropOptions) =>
                dispatch({
                  type: 'RESIZE_PLAIN_ITEM',
                  pageId,
                  itemId,
                  bounds,
                  ...(cropOptions
                    ? {
                        ...(cropOptions.fitMode ? { fitMode: cropOptions.fitMode } : {}),
                        crop: cropOptions.crop,
                      }
                    : {}),
                })
              }
              onUpdateItemsBatch={(pageId, updates) =>
                dispatch({ type: 'UPDATE_PLAIN_ITEMS_BATCH', pageId, updates })
              }
              onDropFilesToPlainPage={(pageId, files, dropPoint) =>
                void dropFilesToPlainPage(pageId, files, dropPoint)
              }
              onContextMenuItem={(e, item) => {
                const itemTarget: Exclude<SelectionTarget, null> = {
                  kind: 'plain-item',
                  pageId: activePage.id,
                  itemId: item.id,
                };
                const current = getActiveTargets();
                const inCurrent = current.some((t) => matchesTarget(t, itemTarget));
                const nextTargets = inCurrent ? current : [itemTarget];
                if (!inCurrent) {
                  setMultiSelection([]);
                  setSelection(itemTarget);
                }
                openContextMenuAt(e.clientX, e.clientY, buildSelectionMenuItems(nextTargets));
              }}
              onContextMenuGroup={(e) => {
                const current = getActiveTargets();
                if (current.length > 0) {
                  openContextMenuAt(e.clientX, e.clientY, buildSelectionMenuItems(current));
                }
              }}
              onContextMenuBlank={(e) =>
                openContextMenuAt(e.clientX, e.clientY, buildBlankMenuItems(activePage.id))
              }
            >
              {sheetOverlays}
            </PlainSheet>
          )}

          {project.mode === 'zine' && (
            <ZineSheet
              pages={project.zinePages}
              activePageId={activePage?.id ?? ''}
              photosPerPage={project.zinePhotosPerPage ?? 1}
              zoom={zoom}
              showCutGuides={project.showCutGuides}
              photoUrls={photoUrls}
              photos={project.photos}
              selection={selection}
              activeTool={toolSettings.activeTool}
              cropTarget={
                cropTarget?.kind === 'zine-page'
                  ? { pageId: cropTarget.pageId, subSlotIndex: cropTarget.subSlotIndex }
                  : null
              }
              onCropTargetChange={(next) =>
                setCropTarget(
                  next
                    ? {
                        kind: 'zine-page',
                        pageId: next.pageId,
                        ...(next.subSlotIndex !== undefined
                          ? { subSlotIndex: next.subSlotIndex }
                          : {}),
                      }
                    : null,
                )
              }
              onSelectPage={handleSelectPage}
              onSelectOrSwapPanel={handleSelectOrSwapPanel}
              onUploadToPanel={(pageId, files, subSlotIndex) =>
                void uploadFilesToZinePanel(pageId, files, subSlotIndex)
              }
              onCommitCrop={(target, crop) =>
                dispatch({ type: 'SET_ITEM_CROP', target, crop })
              }
              onContextMenuPanel={(e, pageId, subSlotIndex) => {
                const zineTarget: Exclude<SelectionTarget, null> = {
                  kind: 'zine-page',
                  pageId,
                  ...(subSlotIndex !== undefined ? { subSlotIndex } : {}),
                };
                setMultiSelection([]);
                setSelection(zineTarget);
                openContextMenuAt(e.clientX, e.clientY, buildSelectionMenuItems([zineTarget]));
              }}
            >
              {sheetOverlays}
            </ZineSheet>
          )}
        </main>

        <InspectorPanel
          mode={project.mode}
          orientation={project.orientation}
          showCutGuides={project.showCutGuides}
          showGridOverlay={project.showGridOverlay ?? true}
          zinePhotosPerPage={project.zinePhotosPerPage ?? 1}
          activePage={activePage}
          monthlyPages={project.monthlyPages}
          selection={selection}
          multiSelection={multiSelection}
          toolSettings={toolSettings}
          onAddPhotos={(files) => void importFilesToProject(files)}
          onAddFrame={handleAddFrame}
          onZinePhotosPerPageChange={(photosPerPage) =>
            dispatch({ type: 'SET_ZINE_PHOTOS_PER_PAGE', photosPerPage })
          }
          onToolSettingsChange={updateToolSettings}
          onRotateSelected={() => handleRotateTargets(activeTargets)}
          onToggleFitSelected={() => handleToggleFitTargets(nonLabelPageTargets)}
          onDeleteSelected={() => handleDeleteTargets(activeTargets)}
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
          onMoveMultiToPage={(targetPageId) => {
            if (project.mode !== 'monthly') return;
            for (const t of activeTargets) {
              if (t.kind !== 'zine-page') {
                moveItemToPage(t, targetPageId);
              }
            }
            setMultiSelection([]);
          }}
          onClearSelection={() => {
            setSelection(null);
            setMultiSelection([]);
          }}
          onCropSelected={() => {
            if (singleTarget && singleTarget.kind !== 'label') {
              openCropForTarget(singleTarget);
            }
          }}
          onReplacePhotoSelected={(files) => {
            if (singleTarget && singleTarget.kind !== 'label') {
              void replacePhotoForTarget(singleTarget, files);
            }
          }}
          onFlipSelected={(axis) => handleFlipTargets(nonLabelPageTargets, axis)}
          onDuplicateSelected={() => duplicateSelection(activePage?.id)}
          onToggleLockSelected={() => handleToggleLockTargets(activeTargets)}
          onToggleAspectLockSelected={() => {
            if (singleTarget?.kind === 'plain-item') {
              const item = getPlainItemFromActive(singleTarget.itemId);
              if (item) {
                dispatch({
                  type: 'UPDATE_ITEMS_STYLE',
                  targets: [singleTarget],
                  patch: { aspectLocked: item.aspectLocked === false },
                });
              }
            }
          }}
          onReorderZIndex={(action) => {
            if (!activePage || activePage.kind === 'zine') return;
            const itemIds = activeTargets
              .filter((t): t is Extract<SelectionTarget, { kind: 'plain-item' }> =>
                t.kind === 'plain-item' && t.pageId === activePage.id,
              )
              .map((t) => t.itemId);
            if (itemIds.length > 0) {
              dispatch({ type: 'REORDER_Z_INDEX', pageId: activePage.id, itemIds, action });
            }
          }}
          onUpdateStyleSelected={(patch) => {
            if (nonLabelPageTargets.length > 0) {
              dispatch({ type: 'UPDATE_ITEMS_STYLE', targets: nonLabelPageTargets, patch });
            }
          }}
          onUpdateItemBounds={(pageId, itemId, bounds) =>
            dispatch({ type: 'RESIZE_PLAIN_ITEM', pageId, itemId, bounds })
          }
          onAlignSelected={handleAlignOnActivePage}
          onDistributeSelected={handleDistributeOnActivePage}
          onSpaceEvenlySelected={(axis, gapMm) => {
            if (!activePage || activePage.kind === 'zine') return;
            const itemIds = activeTargets
              .filter((t): t is Extract<SelectionTarget, { kind: 'plain-item' }> =>
                t.kind === 'plain-item' && t.pageId === activePage.id,
              )
              .map((t) => t.itemId);
            if (itemIds.length < 2) return;
            const axisMm =
              axis === 'horizontal'
                ? project.orientation === 'portrait'
                  ? 210
                  : 297
                : project.orientation === 'portrait'
                  ? 297
                  : 210;
            dispatch({
              type: 'SPACE_ITEMS_EVENLY',
              pageId: activePage.id,
              itemIds,
              axis,
              gapNormalized: gapMm / axisMm,
            });
          }}
          onMatchSizeSelected={(kind) => {
            if (!activePage || activePage.kind === 'zine') return;
            const itemIds = activeTargets
              .filter((t): t is Extract<SelectionTarget, { kind: 'plain-item' }> =>
                t.kind === 'plain-item' && t.pageId === activePage.id,
              )
              .map((t) => t.itemId);
            if (itemIds.length < 2) return;
            const primaryId = selection?.kind === 'plain-item' ? selection.itemId : itemIds[0] ?? null;
            dispatch({
              type: 'MATCH_ITEMS_SIZE',
              pageId: activePage.id,
              itemIds,
              primaryId,
              kind,
            });
          }}
          onUpdateLabel={(pageId, labelId, patch) =>
            dispatch({ type: 'UPDATE_LABEL', pageId, labelId, patch })
          }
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

      <ContextMenu
        open={contextMenu.open}
        x={contextMenu.x}
        y={contextMenu.y}
        items={contextMenu.items}
        onClose={closeContextMenu}
      />

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <ZineGuideDialog
        open={zineGuideOpen}
        pageCount={project.zinePages.length}
        onClose={closeZineGuide}
      />
    </div>
  );
}

export default App;
