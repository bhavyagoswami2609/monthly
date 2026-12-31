import { useCallback, useEffect, useRef, useState } from 'react';
import type { PastBuildSummary } from '../components/HomeHero';
import {
  addMonthlyPage,
  addPhotosToPlainPage,
  addZineSignature,
  createEmptyPlainPage,
  createEmptyZinePage,
  createFrameItem,
  createFramedGridPlainPage,
  deleteMonthlyPage,
  duplicateFrameCopies,
  getDefaultZineItemForPhoto,
  getZinePageItems,
  importPhotosIntoMonthlyProject,
  importPhotosIntoZineProject,
  moveMonthlyItemToPage,
  packPhotosIntoFramePages,
  placePhotoInGridSlot,
  repackZinePages,
  rotateFreeformItem,
  setProjectOrientation,
  swapGridSlots,
  swapZinePages,
  type GridSlotAddress,
} from '../engine';
import { exportProject } from '../export/pdfExporter';
import {
  deletePhotoBlob,
  deleteProject,
  listProjectSummaries,
  loadPhotoBlob,
  loadProject,
  savePhotoBlob,
  saveProject,
} from '../storage/db';
import { decodeImageFile } from '../storage/media';
import type {
  AppMode,
  AspectClass,
  DrawStroke,
  ExportFormat,
  GridTemplateKind,
  MonthlyPage,
  Orientation,
  PhotoAsset,
  PhotoCrop,
  Project,
  RotationDeg,
  SelectionTarget,
  TextLabel,
  ToolSettings,
  ZinePage,
  ZinePhotosPerPage,
} from '../types/project';

let projectIdCounter = 0;

function createProjectId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `proj-${globalThis.crypto.randomUUID()}`;
  }
  projectIdCounter += 1;
  return `proj-${Date.now().toString(36)}-${projectIdCounter}`;
}

function formatDefaultTitle(mode: AppMode, timestamp: number): string {
  let monthYear = 'Dec 2026';
  try {
    monthYear = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      year: 'numeric',
    }).format(new Date(timestamp));
  } catch {
    // Keep fallback title in restricted Intl environments.
  }
  return mode === 'zine' ? `Mini-Zine — ${monthYear}` : `Highlights — ${monthYear}`;
}

export function createEmptyProject({
  mode,
  orientation,
  title,
  zinePhotosPerPage = 4,
}: {
  mode: AppMode;
  orientation: Orientation;
  title?: string;
  zinePhotosPerPage?: ZinePhotosPerPage;
}): Project {
  const now = Date.now();
  const cleanTitle = title?.trim();
  return {
    id: createProjectId(),
    title: cleanTitle && cleanTitle.length > 0 ? cleanTitle : formatDefaultTitle(mode, now),
    mode,
    orientation,
    showCutGuides: false,
    showGridOverlay: true,
    keepRatioPagesSeparate: false,
    zinePhotosPerPage,
    photos: {},
    monthlyPages: [createEmptyPlainPage()],
    zinePages: [1, 2, 3, 4].map((pageNumber) => createEmptyZinePage(pageNumber)),
    createdAt: now,
    updatedAt: now,
  };
}

export type ProjectAction =
  | { type: 'SET_TITLE'; title: string }
  | { type: 'SET_MODE'; mode: AppMode }
  | { type: 'SET_ORIENTATION'; orientation: Orientation }
  | { type: 'TOGGLE_CUT_GUIDES'; show?: boolean }
  | { type: 'TOGGLE_GRID_OVERLAY'; show?: boolean }
  | { type: 'SET_KEEP_RATIO_SEPARATE'; separate: boolean }
  | { type: 'SET_ZINE_PHOTOS_PER_PAGE'; photosPerPage: ZinePhotosPerPage }
  | { type: 'IMPORT_PHOTOS'; photos: PhotoAsset[] }
  | { type: 'PLACE_PHOTO_IN_SLOT'; pageId: string; slotIndex: number; photo: PhotoAsset }
  | { type: 'PLACE_PHOTO_IN_ZINE_PANEL'; pageId: string; subSlotIndex?: number; photo: PhotoAsset }
  | {
      type: 'ADD_PHOTOS_TO_PLAIN_PAGE';
      pageId: string;
      photos: PhotoAsset[];
      dropPoint?: { x: number; y: number };
    }
  | { type: 'ADD_FRAME_TO_PLAIN_PAGE'; pageId: string; aspectClass: AspectClass }
  | {
      type: 'DUPLICATE_FRAME_COPIES';
      pageId: string;
      itemId: string;
      colsDelta: number;
      rowsDelta: number;
    }
  | { type: 'FILL_FRAME_WITH_PHOTO'; pageId: string; itemId: string; photo: PhotoAsset }
  | {
      type: 'DETACH_PHOTO_FROM_FRAME';
      pageId: string;
      itemId: string;
      dropOffset?: { dx: number; dy: number };
    }
  | {
      type: 'DETACH_PHOTO_FROM_SLOT';
      pageId: string;
      slotIndex: number;
      dropOffset?: { dx: number; dy: number };
    }
  | { type: 'SWAP_GRID_SLOTS'; source: GridSlotAddress; target: GridSlotAddress }
  | {
      type: 'MOVE_ITEM_TO_PAGE';
      source: Exclude<SelectionTarget, null | { kind: 'zine-page' }>;
      targetPageId: string;
    }
  | { type: 'SWAP_ZINE_PAGES'; sourcePageId: string; targetPageId: string }
  | { type: 'ADD_MONTHLY_PAGE'; kind: 'grid' | 'plain'; template?: GridTemplateKind; afterPageId?: string }
  | { type: 'DELETE_MONTHLY_PAGE'; pageId: string }
  | { type: 'ADD_ZINE_SIGNATURE' }
  | {
      type: 'MOVE_PLAIN_ITEM';
      pageId: string;
      itemId: string;
      x: number;
      y: number;
    }
  | {
      type: 'RESIZE_PLAIN_ITEM';
      pageId: string;
      itemId: string;
      bounds: { x: number; y: number; width: number; height: number };
      fitMode?: 'cover' | 'contain';
      crop?: PhotoCrop;
    }
  | {
      type: 'UPDATE_PLAIN_ITEMS_BATCH';
      pageId: string;
      updates: Array<{
        itemId: string;
        x: number;
        y: number;
        width?: number;
        height?: number;
      }>;
    }
  | {
      type: 'SNAP_EXTRA_ITEM_TO_SLOT';
      pageId: string;
      itemId: string;
      slotIndex: number;
    }
  | {
      type: 'SET_ITEM_CROP';
      target: Exclude<SelectionTarget, null | { kind: 'label' }>;
      crop: PhotoCrop | undefined;
    }
  | {
      type: 'ROTATE_ITEM';
      target: Exclude<SelectionTarget, null>;
      deltaDeg?: 90 | -90 | 180;
    }
  | { type: 'TOGGLE_FIT_ITEM'; target: Exclude<SelectionTarget, null> }
  | { type: 'DELETE_ITEM'; target: Exclude<SelectionTarget, null> }
  | { type: 'ADD_STROKE'; pageId: string; stroke: DrawStroke }
  | { type: 'UNDO_STROKE'; pageId: string }
  | { type: 'CLEAR_STROKES'; pageId: string }
  | { type: 'ADD_LABEL'; pageId: string; label: TextLabel }
  | { type: 'UPDATE_LABEL'; pageId: string; labelId: string; patch: Partial<TextLabel> };

function registerPhotos(
  existing: Record<string, PhotoAsset>,
  incoming: PhotoAsset[],
): Record<string, PhotoAsset> {
  if (incoming.length === 0) return existing;
  const next = { ...existing };
  for (const photo of incoming) {
    next[photo.id] = photo;
  }
  return next;
}

function collectReferencedPhotoIds(
  monthlyPages: MonthlyPage[],
  zinePages: ZinePage[],
): Set<string> {
  const used = new Set<string>();
  for (const page of monthlyPages) {
    if (page.kind === 'grid') {
      for (const slot of page.slots) {
        if (slot && slot.photoId) used.add(slot.photoId);
      }
      if (page.extraItems) {
        for (const item of page.extraItems) {
          if (item.photoId) used.add(item.photoId);
        }
      }
    } else {
      for (const item of page.items) {
        if (item.photoId) used.add(item.photoId);
      }
    }
  }
  for (const zPage of zinePages) {
    if (zPage.item && zPage.item.photoId) {
      used.add(zPage.item.photoId);
    }
    if (zPage.items) {
      for (const slot of zPage.items) {
        if (slot && slot.photoId) used.add(slot.photoId);
      }
    }
  }
  return used;
}

function pruneUnreferencedPhotos(
  photos: Record<string, PhotoAsset>,
  monthlyPages: MonthlyPage[],
  zinePages: ZinePage[],
): Record<string, PhotoAsset> {
  const used = collectReferencedPhotoIds(monthlyPages, zinePages);
  let changed = false;
  const next: Record<string, PhotoAsset> = {};
  for (const [id, asset] of Object.entries(photos)) {
    if (used.has(id)) {
      next[id] = asset;
    } else {
      changed = true;
    }
  }
  return changed ? next : photos;
}

function rotateDeg(current: RotationDeg, delta: 90 | -90 | 180): RotationDeg {
  return ((((current + delta) % 360) + 360) % 360) as RotationDeg;
}

function updatePageAnnotations(
  state: Project,
  pageId: string,
  updater: <T extends MonthlyPage | ZinePage>(page: T) => T,
): { monthlyPages: MonthlyPage[]; zinePages: ZinePage[]; changed: boolean } {
  let changed = false;
  const monthlyPages = state.monthlyPages.map((page) => {
    if (page.id !== pageId) return page;
    changed = true;
    return updater(page);
  });
  const zinePages = state.zinePages.map((page) => {
    if (page.id !== pageId) return page;
    changed = true;
    return updater(page);
  });
  return { monthlyPages, zinePages, changed };
}

export function projectReducer(state: Project, action: ProjectAction): Project {
  const touch = (): number => Math.max(Date.now(), state.updatedAt + 1);

  switch (action.type) {
    case 'SET_TITLE': {
      if (action.title === state.title) return state;
      return { ...state, title: action.title, updatedAt: touch() };
    }

    case 'SET_MODE': {
      if (action.mode === state.mode) return state;
      return { ...state, mode: action.mode, updatedAt: touch() };
    }

    case 'SET_ORIENTATION': {
      if (action.orientation === state.orientation) return state;
      const monthlyPages = setProjectOrientation(
        state.monthlyPages,
        state.photos,
        action.orientation,
        state.orientation,
      );
      return {
        ...state,
        orientation: action.orientation,
        monthlyPages,
        updatedAt: touch(),
      };
    }

    case 'TOGGLE_CUT_GUIDES': {
      const nextShow =
        typeof action.show === 'boolean' ? action.show : !state.showCutGuides;
      if (nextShow === state.showCutGuides) return state;
      return { ...state, showCutGuides: nextShow, updatedAt: touch() };
    }

    case 'TOGGLE_GRID_OVERLAY': {
      const current = state.showGridOverlay ?? true;
      const nextShow = typeof action.show === 'boolean' ? action.show : !current;
      if (nextShow === current) return state;
      return { ...state, showGridOverlay: nextShow, updatedAt: touch() };
    }

    case 'SET_KEEP_RATIO_SEPARATE': {
      if (Boolean(state.keepRatioPagesSeparate) === action.separate) return state;
      return { ...state, keepRatioPagesSeparate: action.separate, updatedAt: touch() };
    }

    case 'SET_ZINE_PHOTOS_PER_PAGE': {
      const currentPer = state.zinePhotosPerPage ?? 1;
      if (currentPer === action.photosPerPage) return state;
      const zinePages = repackZinePages(state.zinePages, action.photosPerPage);
      return {
        ...state,
        zinePhotosPerPage: action.photosPerPage,
        zinePages,
        updatedAt: touch(),
      };
    }

    case 'IMPORT_PHOTOS': {
      if (action.photos.length === 0) return state;
      const photos = registerPhotos(state.photos, action.photos);
      if (state.mode === 'monthly') {
        const hasFilledLegacyGrid = state.monthlyPages.some(
          (p) => p.kind === 'grid' && p.slots.some((s) => s !== null),
        );
        if (!hasFilledLegacyGrid) {
          const { pages } = packPhotosIntoFramePages(
            state.monthlyPages,
            action.photos,
            state.orientation,
            { keepRatioPagesSeparate: state.keepRatioPagesSeparate },
          );
          return {
            ...state,
            photos,
            monthlyPages: pages,
            updatedAt: touch(),
          };
        }
        const { pages } = importPhotosIntoMonthlyProject(
          state.monthlyPages,
          action.photos,
          state.orientation,
          { keepRatioPagesSeparate: state.keepRatioPagesSeparate },
        );
        return {
          ...state,
          photos,
          monthlyPages: pages,
          updatedAt: touch(),
        };
      }
      const zinePages = importPhotosIntoZineProject(
        state.zinePages,
        action.photos,
        state.zinePhotosPerPage ?? 1,
      );
      return {
        ...state,
        photos,
        zinePages,
        updatedAt: touch(),
      };
    }

    case 'PLACE_PHOTO_IN_SLOT': {
      const photos = registerPhotos(state.photos, [action.photo]);
      const monthlyPages = placePhotoInGridSlot(
        state.monthlyPages,
        action.pageId,
        action.slotIndex,
        action.photo,
        state.orientation,
      );
      const pruned = pruneUnreferencedPhotos(photos, monthlyPages, state.zinePages);
      return {
        ...state,
        photos: pruned,
        monthlyPages,
        updatedAt: touch(),
      };
    }

    case 'PLACE_PHOTO_IN_ZINE_PANEL': {
      const idx = state.zinePages.findIndex((p) => p.id === action.pageId);
      if (idx === -1) return state;
      const photos = registerPhotos(state.photos, [action.photo]);
      const item = getDefaultZineItemForPhoto(action.photo);
      const perPage = state.zinePhotosPerPage ?? 1;
      const subIdx = Math.max(0, Math.min(perPage - 1, action.subSlotIndex ?? 0));
      const zinePages = state.zinePages.map((page) => {
        if (page.id !== action.pageId) return page;
        const nextItems = getZinePageItems(page, perPage);
        nextItems[subIdx] = item;
        return {
          ...page,
          item: subIdx === 0 ? item : (page.item ?? item),
          items: nextItems,
        };
      });
      const pruned = pruneUnreferencedPhotos(photos, state.monthlyPages, zinePages);
      return {
        ...state,
        photos: pruned,
        zinePages,
        updatedAt: touch(),
      };
    }

    case 'ADD_FRAME_TO_PLAIN_PAGE': {
      let changed = false;
      const monthlyPages = state.monthlyPages.map((page) => {
        if (page.id !== action.pageId || page.kind !== 'plain') return page;
        changed = true;
        const frame = createFrameItem(action.aspectClass, state.orientation, page.items);
        return { ...page, items: [...page.items, frame] };
      });
      return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
    }

    case 'DUPLICATE_FRAME_COPIES': {
      let changed = false;
      const monthlyPages = state.monthlyPages.map((page) => {
        if (page.id !== action.pageId || page.kind !== 'plain') return page;
        const source = page.items.find((it) => it.id === action.itemId);
        if (!source) return page;
        const nextZ =
          page.items.length > 0 ? Math.max(...page.items.map((it) => it.zIndex)) + 1 : 1;
        const copies = duplicateFrameCopies(source, action.colsDelta, action.rowsDelta, nextZ);
        if (copies.length === 0) return page;
        changed = true;
        return { ...page, items: [...page.items, ...copies] };
      });
      return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
    }

    case 'FILL_FRAME_WITH_PHOTO': {
      const photos = registerPhotos(state.photos, [action.photo]);
      let changed = false;
      const monthlyPages = state.monthlyPages.map((page) => {
        if (page.id !== action.pageId || page.kind !== 'plain') return page;
        const items = page.items.map((item) => {
          if (item.id !== action.itemId) return item;
          changed = true;
          return {
            ...item,
            photoId: action.photo.id,
            fitMode: item.isFrame ? ('contain' as const) : item.fitMode,
          };
        });
        return changed ? { ...page, items } : page;
      });
      if (!changed) return state;
      const pruned = pruneUnreferencedPhotos(photos, monthlyPages, state.zinePages);
      return { ...state, photos: pruned, monthlyPages, updatedAt: touch() };
    }

    case 'DETACH_PHOTO_FROM_FRAME': {
      let changed = false;
      const monthlyPages = state.monthlyPages.map((page) => {
        if (page.id !== action.pageId || page.kind !== 'plain') return page;
        const source = page.items.find((it) => it.id === action.itemId);
        if (!source || !source.photoId) return page;
        changed = true;
        const nextZ =
          page.items.length > 0 ? Math.max(...page.items.map((it) => it.zIndex)) + 1 : 1;
        const asset = state.photos[source.photoId];
        const aspect = asset?.aspectRatio && asset.aspectRatio > 0 ? asset.aspectRatio : 1;
        const pagePt = state.orientation === 'portrait' ? { width: 595.28, height: 841.89 } : { width: 841.89, height: 595.28 };
        // Compute loose photo size from the original natural aspect ratio (never distorted).
        const targetArea = (595.28 / 5) * (841.89 / 4);
        let physW = Math.sqrt(targetArea * aspect);
        let physH = physW / aspect;
        const scale = Math.min(1, (pagePt.width * 0.46) / physW, (pagePt.height * 0.27) / physH);
        physW *= scale;
        physH *= scale;
        const width = physW / pagePt.width;
        const height = physH / pagePt.height;
        const dx = action.dropOffset?.dx ?? 0.05;
        const dy = action.dropOffset?.dy ?? 0.05;
        const detachedX = Math.max(0, Math.min(1 - width, source.x + source.width / 2 - width / 2 + dx));
        const detachedY = Math.max(0, Math.min(1 - height, source.y + source.height / 2 - height / 2 + dy));
        const detachedPhoto = {
          id: `item-detached-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          photoId: source.photoId,
          x: detachedX,
          y: detachedY,
          width,
          height,
          rotation: 0 as RotationDeg,
          fitMode: 'contain' as const,
          zIndex: nextZ,
          crop: undefined,
        };
        const nextItems = page.items.map((it) =>
          it.id === action.itemId ? { ...it, photoId: '', crop: undefined, isFrame: true } : it,
        );
        return { ...page, items: [...nextItems, detachedPhoto] };
      });
      return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
    }

    case 'DETACH_PHOTO_FROM_SLOT': {
      let changed = false;
      const monthlyPages = state.monthlyPages.map((page) => {
        if (page.id !== action.pageId || page.kind !== 'grid') return page;
        const slot = page.slots[action.slotIndex];
        if (!slot || !slot.photoId) return page;
        changed = true;
        const asset = state.photos[slot.photoId];
        const aspect = asset?.aspectRatio && asset.aspectRatio > 0 ? asset.aspectRatio : 1;
        const pagePt = state.orientation === 'portrait' ? { width: 595.28, height: 841.89 } : { width: 841.89, height: 595.28 };
        // Compute loose photo size from the original natural aspect ratio.
        const targetArea = (595.28 / 5) * (841.89 / 4);
        let physW = Math.sqrt(targetArea * aspect);
        let physH = physW / aspect;
        const scale = Math.min(1, (pagePt.width * 0.46) / physW, (pagePt.height * 0.27) / physH);
        physW *= scale;
        physH *= scale;
        const width = physW / pagePt.width;
        const height = physH / pagePt.height;
        const slotX = (action.slotIndex % page.cols) / page.cols;
        const slotY = Math.floor(action.slotIndex / page.cols) / page.rows;
        const slotW = 1 / page.cols;
        const slotH = 1 / page.rows;
        const dx = action.dropOffset?.dx ?? 0.04;
        const dy = action.dropOffset?.dy ?? 0.04;
        const extras = page.extraItems ?? [];
        const nextZ = extras.length > 0 ? Math.max(...extras.map((it) => it.zIndex)) + 1 : 1;
        const detachedPhoto = {
          id: `item-detached-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          photoId: slot.photoId,
          x: Math.max(0, Math.min(1 - width, slotX + slotW / 2 - width / 2 + dx)),
          y: Math.max(0, Math.min(1 - height, slotY + slotH / 2 - height / 2 + dy)),
          width,
          height,
          rotation: 0 as RotationDeg,
          fitMode: 'contain' as const,
          zIndex: nextZ,
          crop: undefined,
        };
        const nextSlots = [...page.slots];
        nextSlots[action.slotIndex] = null;
        return { ...page, slots: nextSlots, extraItems: [...extras, detachedPhoto] };
      });
      return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
    }

    case 'ADD_PHOTOS_TO_PLAIN_PAGE': {
      if (action.photos.length === 0) return state;
      const photos = registerPhotos(state.photos, action.photos);
      const { pages } = addPhotosToPlainPage(
        state.monthlyPages,
        action.pageId,
        action.photos,
        state.orientation,
        action.dropPoint,
      );
      return {
        ...state,
        photos,
        monthlyPages: pages,
        updatedAt: touch(),
      };
    }

    case 'SWAP_GRID_SLOTS': {
      const monthlyPages = swapGridSlots(
        state.monthlyPages,
        action.source,
        action.target,
      );
      if (monthlyPages === state.monthlyPages) return state;
      return { ...state, monthlyPages, updatedAt: touch() };
    }

    case 'MOVE_ITEM_TO_PAGE': {
      const result = moveMonthlyItemToPage(
        state.monthlyPages,
        action.source,
        action.targetPageId,
        state.photos,
        state.orientation,
        { preferFreeformOnGrid: state.showGridOverlay === false },
      );
      if (result.pages === state.monthlyPages) return state;
      return { ...state, monthlyPages: result.pages, updatedAt: touch() };
    }

    case 'SWAP_ZINE_PAGES': {
      const zinePages = swapZinePages(
        state.zinePages,
        action.sourcePageId,
        action.targetPageId,
      );
      if (zinePages === state.zinePages) return state;
      return { ...state, zinePages, updatedAt: touch() };
    }

    case 'ADD_MONTHLY_PAGE': {
      if (action.kind === 'grid') {
        const framedPage = createFramedGridPlainPage(
          state.orientation,
          action.template ?? '9:16',
        );
        const nextPages = [...state.monthlyPages];
        const afterIdx = action.afterPageId
          ? nextPages.findIndex((p) => p.id === action.afterPageId)
          : -1;
        if (afterIdx !== -1) nextPages.splice(afterIdx + 1, 0, framedPage);
        else nextPages.push(framedPage);
        return { ...state, monthlyPages: nextPages, updatedAt: touch() };
      }
      const { pages } = addMonthlyPage(
        state.monthlyPages,
        action.kind,
        state.orientation,
        action.afterPageId,
        action.template,
      );
      return { ...state, monthlyPages: pages, updatedAt: touch() };
    }

    case 'DELETE_MONTHLY_PAGE': {
      const monthlyPages = deleteMonthlyPage(state.monthlyPages, action.pageId);
      if (monthlyPages === state.monthlyPages) return state;
      const photos = pruneUnreferencedPhotos(
        state.photos,
        monthlyPages,
        state.zinePages,
      );
      return { ...state, photos, monthlyPages, updatedAt: touch() };
    }

    case 'ADD_ZINE_SIGNATURE': {
      const zinePages = addZineSignature(state.zinePages);
      return { ...state, zinePages, updatedAt: touch() };
    }

    case 'MOVE_PLAIN_ITEM': {
      let changed = false;
      const monthlyPages = state.monthlyPages.map((page) => {
        if (page.id !== action.pageId) return page;
        if (page.kind === 'plain') {
          const items = page.items.map((item) => {
            if (item.id !== action.itemId) return item;
            const x = Math.max(0, Math.min(1 - item.width, action.x));
            const y = Math.max(0, Math.min(1 - item.height, action.y));
            if (x === item.x && y === item.y) return item;
            changed = true;
            return { ...item, x, y };
          });
          return changed ? { ...page, items } : page;
        }
        if (page.extraItems && page.extraItems.length > 0) {
          const extraItems = page.extraItems.map((item) => {
            if (item.id !== action.itemId) return item;
            const x = Math.max(0, Math.min(1 - item.width, action.x));
            const y = Math.max(0, Math.min(1 - item.height, action.y));
            if (x === item.x && y === item.y) return item;
            changed = true;
            return { ...item, x, y };
          });
          return changed ? { ...page, extraItems } : page;
        }
        return page;
      });
      return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
    }

    case 'RESIZE_PLAIN_ITEM': {
      let changed = false;
      const monthlyPages = state.monthlyPages.map((page) => {
        if (page.id !== action.pageId) return page;
        const applyResize = (items: typeof page extends { items: infer T } ? T : never) =>
          (items as Array<{ id: string; x: number; y: number; width: number; height: number }>).map(
            (item) => {
              if (item.id !== action.itemId) return item;
              const width = Math.max(0.02, Math.min(1, action.bounds.width));
              const height = Math.max(0.02, Math.min(1, action.bounds.height));
              const x = Math.max(0, Math.min(1 - width, action.bounds.x));
              const y = Math.max(0, Math.min(1 - height, action.bounds.y));
              changed = true;
              return {
                ...item,
                x,
                y,
                width,
                height,
                ...(action.fitMode ? { fitMode: action.fitMode } : {}),
                ...(action.crop !== undefined ? { crop: action.crop } : {}),
              };
            },
          );
        if (page.kind === 'plain') {
          const items = applyResize(page.items as never) as typeof page.items;
          return changed ? { ...page, items } : page;
        }
        if (page.extraItems && page.extraItems.length > 0) {
          const extraItems = applyResize(page.extraItems as never) as NonNullable<
            typeof page.extraItems
          >;
          return changed ? { ...page, extraItems } : page;
        }
        return page;
      });
      return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
    }

    case 'UPDATE_PLAIN_ITEMS_BATCH': {
      if (action.updates.length === 0) return state;
      const updateMap = new Map(action.updates.map((u) => [u.itemId, u]));
      let changed = false;
      const monthlyPages = state.monthlyPages.map((page) => {
        if (page.id !== action.pageId || page.kind !== 'plain') return page;
        const items = page.items.map((item) => {
          const patch = updateMap.get(item.id);
          if (!patch) return item;
          const width = Math.max(0.02, Math.min(1, patch.width ?? item.width));
          const height = Math.max(0.02, Math.min(1, patch.height ?? item.height));
          const x = Math.max(0, Math.min(1 - width, patch.x));
          const y = Math.max(0, Math.min(1 - height, patch.y));
          changed = true;
          return { ...item, x, y, width, height };
        });
        return changed ? { ...page, items } : page;
      });
      return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
    }

    case 'SNAP_EXTRA_ITEM_TO_SLOT': {
      let changed = false;
      const monthlyPages = state.monthlyPages.map((page) => {
        if (page.id !== action.pageId || page.kind !== 'grid') return page;
        if (action.slotIndex < 0 || action.slotIndex >= page.slots.length) return page;
        if (page.slots[action.slotIndex] !== null) return page; // Never overwrite an occupied slot.
        const extras = page.extraItems ?? [];
        const idx = extras.findIndex((it) => it.id === action.itemId);
        if (idx === -1) return page;
        const moving = extras[idx]!;
        if (!moving.photoId) return page;
        changed = true;
        const nextSlots = [...page.slots];
        nextSlots[action.slotIndex] = {
          photoId: moving.photoId,
          rotation: moving.rotation,
          fitMode: moving.fitMode,
          crop: moving.crop,
        };
        const nextExtras = extras.filter((it) => it.id !== action.itemId);
        return { ...page, slots: nextSlots, extraItems: nextExtras };
      });
      return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
    }

    case 'SET_ITEM_CROP': {
      const target = action.target;
      const normalizedCrop =
        action.crop &&
        (Math.abs(action.crop.scale - 1) > 0.001 ||
          Math.abs(action.crop.offsetX) > 0.001 ||
          Math.abs(action.crop.offsetY) > 0.001)
          ? action.crop
          : undefined;

      if (target.kind === 'grid-slot') {
        let changed = false;
        const monthlyPages = state.monthlyPages.map((page) => {
          if (page.id !== target.pageId || page.kind !== 'grid') return page;
          const existing = page.slots[target.slotIndex];
          if (!existing) return page;
          changed = true;
          const nextSlots = [...page.slots];
          nextSlots[target.slotIndex] = { ...existing, crop: normalizedCrop };
          return { ...page, slots: nextSlots };
        });
        return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
      }

      if (target.kind === 'plain-item') {
        let changed = false;
        const monthlyPages = state.monthlyPages.map((page) => {
          if (page.id !== target.pageId) return page;
          if (page.kind === 'plain') {
            const items = page.items.map((item) => {
              if (item.id !== target.itemId) return item;
              changed = true;
              return { ...item, crop: normalizedCrop };
            });
            return changed ? { ...page, items } : page;
          }
          if (page.extraItems && page.extraItems.length > 0) {
            const extraItems = page.extraItems.map((item) => {
              if (item.id !== target.itemId) return item;
              changed = true;
              return { ...item, crop: normalizedCrop };
            });
            return changed ? { ...page, extraItems } : page;
          }
          return page;
        });
        return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
      }

      return state;
    }

    case 'ROTATE_ITEM': {
      const delta = action.deltaDeg ?? 90;
      const target = action.target;

      if (target.kind === 'grid-slot') {
        let changed = false;
        const monthlyPages = state.monthlyPages.map((page) => {
          if (page.id !== target.pageId || page.kind !== 'grid') return page;
          const existing = page.slots[target.slotIndex];
          if (!existing) return page;
          changed = true;
          const nextSlots = [...page.slots];
          nextSlots[target.slotIndex] = {
            ...existing,
            rotation: rotateDeg(existing.rotation, delta),
          };
          return { ...page, slots: nextSlots };
        });
        return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
      }

      if (target.kind === 'plain-item') {
        let changed = false;
        const monthlyPages = state.monthlyPages.map((page) => {
          if (page.id !== target.pageId || page.kind !== 'plain') return page;
          const items = page.items.map((item) => {
            if (item.id !== target.itemId) return item;
            changed = true;
            return rotateFreeformItem(item, delta, state.orientation);
          });
          return changed ? { ...page, items } : page;
        });
        return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
      }

      if (target.kind === 'zine-page') {
        let changed = false;
        const zinePages = state.zinePages.map((page) => {
          if (page.id !== target.pageId || !page.item) return page;
          changed = true;
          return {
            ...page,
            item: {
              ...page.item,
              rotation: rotateDeg(page.item.rotation, delta),
            },
          };
        });
        return changed ? { ...state, zinePages, updatedAt: touch() } : state;
      }

      if (target.kind === 'label') {
        const res = updatePageAnnotations(state, target.pageId, (page) => ({
          ...page,
          labels: page.labels.map((label) =>
            label.id === target.labelId
              ? { ...label, rotation: rotateDeg(label.rotation, delta) }
              : label,
          ),
        }));
        if (!res.changed) return state;
        return {
          ...state,
          monthlyPages: res.monthlyPages,
          zinePages: res.zinePages,
          updatedAt: touch(),
        };
      }

      return state;
    }

    case 'TOGGLE_FIT_ITEM': {
      const target = action.target;

      if (target.kind === 'grid-slot') {
        let changed = false;
        const monthlyPages = state.monthlyPages.map((page) => {
          if (page.id !== target.pageId || page.kind !== 'grid') return page;
          const existing = page.slots[target.slotIndex];
          if (!existing) return page;
          changed = true;
          const nextSlots = [...page.slots];
          nextSlots[target.slotIndex] = {
            ...existing,
            fitMode: existing.fitMode === 'cover' ? 'contain' : 'cover',
          };
          return { ...page, slots: nextSlots };
        });
        return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
      }

      if (target.kind === 'plain-item') {
        let changed = false;
        const monthlyPages = state.monthlyPages.map((page) => {
          if (page.id !== target.pageId || page.kind !== 'plain') return page;
          const items = page.items.map((item) => {
            if (item.id !== target.itemId) return item;
            changed = true;
            return {
              ...item,
              fitMode: item.fitMode === 'cover' ? ('contain' as const) : ('cover' as const),
            };
          });
          return changed ? { ...page, items } : page;
        });
        return changed ? { ...state, monthlyPages, updatedAt: touch() } : state;
      }

      if (target.kind === 'zine-page') {
        let changed = false;
        const zinePages = state.zinePages.map((page) => {
          if (page.id !== target.pageId || !page.item) return page;
          changed = true;
          return {
            ...page,
            item: {
              ...page.item,
              fitMode: page.item.fitMode === 'cover' ? ('contain' as const) : ('cover' as const),
            },
          };
        });
        return changed ? { ...state, zinePages, updatedAt: touch() } : state;
      }

      return state;
    }

    case 'DELETE_ITEM': {
      const target = action.target;

      if (target.kind === 'grid-slot') {
        let changed = false;
        const monthlyPages = state.monthlyPages.map((page) => {
          if (page.id !== target.pageId || page.kind !== 'grid') return page;
          if (!page.slots[target.slotIndex]) return page;
          changed = true;
          const nextSlots = [...page.slots];
          nextSlots[target.slotIndex] = null;
          return { ...page, slots: nextSlots };
        });
        if (!changed) return state;
        const photos = pruneUnreferencedPhotos(
          state.photos,
          monthlyPages,
          state.zinePages,
        );
        return { ...state, photos, monthlyPages, updatedAt: touch() };
      }

      if (target.kind === 'plain-item') {
        let changed = false;
        const monthlyPages = state.monthlyPages.map((page) => {
          if (page.id !== target.pageId) return page;
          if (page.kind === 'plain') {
            const nextItems = page.items.filter((item) => item.id !== target.itemId);
            if (nextItems.length === page.items.length) return page;
            changed = true;
            return { ...page, items: nextItems };
          }
          if (page.extraItems && page.extraItems.length > 0) {
            const nextExtras = page.extraItems.filter((item) => item.id !== target.itemId);
            if (nextExtras.length === page.extraItems.length) return page;
            changed = true;
            return { ...page, extraItems: nextExtras };
          }
          return page;
        });
        if (!changed) return state;
        const photos = pruneUnreferencedPhotos(
          state.photos,
          monthlyPages,
          state.zinePages,
        );
        return { ...state, photos, monthlyPages, updatedAt: touch() };
      }

      if (target.kind === 'zine-page') {
        let changed = false;
        const perPage = state.zinePhotosPerPage ?? 1;
        const zinePages = state.zinePages.map((page) => {
          if (page.id !== target.pageId) return page;
          const subIdx = target.subSlotIndex;
          if (typeof subIdx === 'number' && page.items && page.items.length > subIdx) {
            if (!page.items[subIdx]) return page;
            changed = true;
            const nextItems = [...page.items];
            nextItems[subIdx] = null;
            return {
              ...page,
              item: subIdx === 0 ? null : page.item,
              items: nextItems,
            };
          }
          if (!page.item && (!page.items || page.items.every((it) => it === null))) {
            return page;
          }
          changed = true;
          return {
            ...page,
            item: null,
            items: Array.from({ length: perPage }, () => null),
          };
        });
        if (!changed) return state;
        const photos = pruneUnreferencedPhotos(
          state.photos,
          state.monthlyPages,
          zinePages,
        );
        return { ...state, photos, zinePages, updatedAt: touch() };
      }

      if (target.kind === 'label') {
        let removed = false;
        const res = updatePageAnnotations(state, target.pageId, (page) => {
          const nextLabels = page.labels.filter((l) => l.id !== target.labelId);
          if (nextLabels.length !== page.labels.length) {
            removed = true;
          }
          return { ...page, labels: nextLabels };
        });
        if (!removed) return state;
        return {
          ...state,
          monthlyPages: res.monthlyPages,
          zinePages: res.zinePages,
          updatedAt: touch(),
        };
      }

      return state;
    }

    case 'ADD_STROKE': {
      const res = updatePageAnnotations(state, action.pageId, (page) => ({
        ...page,
        strokes: [...page.strokes, action.stroke],
      }));
      if (!res.changed) return state;
      return {
        ...state,
        monthlyPages: res.monthlyPages,
        zinePages: res.zinePages,
        updatedAt: touch(),
      };
    }

    case 'UNDO_STROKE': {
      let popped = false;
      const res = updatePageAnnotations(state, action.pageId, (page) => {
        if (page.strokes.length === 0) return page;
        popped = true;
        return { ...page, strokes: page.strokes.slice(0, -1) };
      });
      if (!popped) return state;
      return {
        ...state,
        monthlyPages: res.monthlyPages,
        zinePages: res.zinePages,
        updatedAt: touch(),
      };
    }

    case 'CLEAR_STROKES': {
      let cleared = false;
      const res = updatePageAnnotations(state, action.pageId, (page) => {
        if (page.strokes.length === 0) return page;
        cleared = true;
        return { ...page, strokes: [] };
      });
      if (!cleared) return state;
      return {
        ...state,
        monthlyPages: res.monthlyPages,
        zinePages: res.zinePages,
        updatedAt: touch(),
      };
    }

    case 'ADD_LABEL': {
      const res = updatePageAnnotations(state, action.pageId, (page) => ({
        ...page,
        labels: [...page.labels, action.label],
      }));
      if (!res.changed) return state;
      return {
        ...state,
        monthlyPages: res.monthlyPages,
        zinePages: res.zinePages,
        updatedAt: touch(),
      };
    }

    case 'UPDATE_LABEL': {
      let updated = false;
      const res = updatePageAnnotations(state, action.pageId, (page) => {
        const nextLabels = page.labels.map((label) => {
          if (label.id !== action.labelId) return label;
          updated = true;
          return { ...label, ...action.patch, id: label.id };
        });
        return { ...page, labels: nextLabels };
      });
      if (!updated) return state;
      return {
        ...state,
        monthlyPages: res.monthlyPages,
        zinePages: res.zinePages,
        updatedAt: touch(),
      };
    }

    default:
      return state;
  }
}

const DEFAULT_TOOL_SETTINGS: ToolSettings = {
  activeTool: 'select',
  inkColor: '#2B2118',
  inkWidthPt: 4,
  fontFamily: 'serif',
  fontSizePt: 18,
};

const AUTOSAVE_DEBOUNCE_MS = 350;

function getFirstPageId(proj: Project): string {
  if (proj.mode === 'zine') {
    return proj.zinePages[0]?.id ?? '';
  }
  return proj.monthlyPages[0]?.id ?? '';
}

function getValidPageId(proj: Project, preferredId: string): string {
  if (proj.mode === 'zine') {
    if (proj.zinePages.some((p) => p.id === preferredId)) return preferredId;
    return proj.zinePages[0]?.id ?? '';
  }
  if (proj.monthlyPages.some((p) => p.id === preferredId)) return preferredId;
  return proj.monthlyPages[0]?.id ?? '';
}

export function useProjectStore() {
  const [pastBuilds, setPastBuilds] = useState<PastBuildSummary[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [activePageId, setActivePageId] = useState<string>('');
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [multiSelection, setMultiSelection] = useState<SelectionTarget[]>([]);
  const [toolSettings, setToolSettings] = useState<ToolSettings>(DEFAULT_TOOL_SETTINGS);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('pdf');
  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});

  const projectRef = useRef<Project | null>(null);
  const historyPastRef = useRef<Project[]>([]);
  const historyFutureRef = useRef<Project[]>([]);
  const clipboardRef = useRef<
    Array<{
      photoId: string;
      asset?: PhotoAsset;
      width: number;
      height: number;
      x: number;
      y: number;
      rotation: RotationDeg;
      fitMode: 'cover' | 'contain';
      isFrame?: boolean;
      frameRatio?: AspectClass;
      crop?: PhotoCrop;
      sourcePageId: string;
    }>
  >([]);
  const photoUrlCacheRef = useRef<Map<string, string>>(new Map());
  const loadingPhotoIdsRef = useRef<Set<string>>(new Set());
  const coverUrlCacheRef = useRef<Map<string, string>>(new Map());
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);

  const revokeActivePhotoUrls = useCallback(() => {
    for (const url of photoUrlCacheRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    photoUrlCacheRef.current.clear();
    loadingPhotoIdsRef.current.clear();
    setPhotoUrls({});
  }, []);

  const syncPhotoUrlsSnapshot = useCallback(() => {
    setPhotoUrls(Object.fromEntries(photoUrlCacheRef.current.entries()));
  }, []);

  const refreshPastBuilds = useCallback(async () => {
    try {
      const summaries = await listProjectSummaries();
      const neededCoverIds = new Set(
        summaries
          .map((s) => s.coverPhotoId)
          .filter((id): id is string => Boolean(id)),
      );

      // Revoke stale cover URLs whose projects/photos no longer exist.
      for (const [photoId, url] of coverUrlCacheRef.current.entries()) {
        if (!neededCoverIds.has(photoId)) {
          URL.revokeObjectURL(url);
          coverUrlCacheRef.current.delete(photoId);
        }
      }

      const buildsWithCovers: PastBuildSummary[] = await Promise.all(
        summaries.map(async (summary) => {
          if (!summary.coverPhotoId) {
            return { ...summary, coverPhotoUrl: null };
          }
          let url = coverUrlCacheRef.current.get(summary.coverPhotoId);
          if (!url) {
            const blobRecord = await loadPhotoBlob(summary.coverPhotoId);
            if (blobRecord) {
              url = URL.createObjectURL(blobRecord.thumbBlob || blobRecord.fullBlob);
              coverUrlCacheRef.current.set(summary.coverPhotoId, url);
            }
          }
          return { ...summary, coverPhotoUrl: url ?? null };
        }),
      );

      setPastBuilds(buildsWithCovers);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to load past builds.');
    }
  }, []);

  useEffect(() => {
    void refreshPastBuilds();
  }, [refreshPastBuilds]);

  // Keep Object URLs synchronized with the open project's photo registry.
  useEffect(() => {
    if (!project) return;
    const activeProjectId = project.id;
    const registeredIds = new Set(Object.keys(project.photos));
    // Keep photo blobs alive while referenced by undo history or the clipboard so Cut/Paste & Undo never lose images.
    for (const entry of clipboardRef.current) {
      if (entry.photoId) registeredIds.add(entry.photoId);
    }
    for (const snap of historyPastRef.current) {
      for (const pid of Object.keys(snap.photos)) registeredIds.add(pid);
    }
    for (const snap of historyFutureRef.current) {
      for (const pid of Object.keys(snap.photos)) registeredIds.add(pid);
    }

    let revokedAny = false;
    for (const [photoId, url] of photoUrlCacheRef.current.entries()) {
      if (!registeredIds.has(photoId)) {
        URL.revokeObjectURL(url);
        photoUrlCacheRef.current.delete(photoId);
        revokedAny = true;
        void deletePhotoBlob(photoId);
      }
    }
    if (revokedAny) {
      syncPhotoUrlsSnapshot();
    }

    for (const photoId of registeredIds) {
      if (photoUrlCacheRef.current.has(photoId) || loadingPhotoIdsRef.current.has(photoId)) {
        continue;
      }
      loadingPhotoIdsRef.current.add(photoId);
      void loadPhotoBlob(photoId)
        .then((record) => {
          if (!record) return;
          const current = projectRef.current;
          if (!current || current.id !== activeProjectId || !current.photos[photoId]) {
            return;
          }
          if (!photoUrlCacheRef.current.has(photoId)) {
            const url = URL.createObjectURL(record.thumbBlob || record.fullBlob);
            photoUrlCacheRef.current.set(photoId, url);
            syncPhotoUrlsSnapshot();
          }
        })
        .finally(() => {
          loadingPhotoIdsRef.current.delete(photoId);
        });
    }
  }, [project, syncPhotoUrlsSnapshot]);

  // Global Escape cancels active selection / armed tap-to-swap.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelection(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Revoke all Object URLs and flush pending save on unmount.
  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      if (dirtyRef.current && projectRef.current) {
        void saveProject(projectRef.current);
      }
      for (const url of photoUrlCacheRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      photoUrlCacheRef.current.clear();
      for (const url of coverUrlCacheRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      coverUrlCacheRef.current.clear();
    };
  }, []);

  const scheduleAutosave = useCallback((nextProject: Project) => {
    dirtyRef.current = true;
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      dirtyRef.current = false;
      void saveProject(nextProject).catch((err) => {
        setStatusError(err instanceof Error ? err.message : 'Autosave failed.');
      });
    }, AUTOSAVE_DEBOUNCE_MS);
  }, []);

  const dispatch = useCallback(
    (action: ProjectAction, immediateSave = false): Project | null => {
      const current = projectRef.current;
      if (!current) return null;
      const next = projectReducer(current, action);
      if (next === current) return current;

      // Record undo snapshot (cap at 30 steps).
      historyPastRef.current.push(current);
      if (historyPastRef.current.length > 30) {
        historyPastRef.current.shift();
      }
      historyFutureRef.current = [];

      projectRef.current = next;
      setProject(next);

      if (action.type === 'ADD_MONTHLY_PAGE') {
        const prevIds = new Set(current.monthlyPages.map((p) => p.id));
        const added = next.monthlyPages.find((p) => !prevIds.has(p.id));
        if (added) {
          setActivePageId(added.id);
          setSelection(null);
        }
      } else if (action.type === 'DELETE_MONTHLY_PAGE') {
        setActivePageId((prevActive) => getValidPageId(next, prevActive));
        setSelection((prevSel) =>
          prevSel && prevSel.pageId === action.pageId ? null : prevSel,
        );
      } else if (action.type === 'SET_MODE') {
        setActivePageId((prevActive) => getValidPageId(next, prevActive));
        setSelection(null);
      } else if (action.type === 'ADD_ZINE_SIGNATURE') {
        const prevIds = new Set(current.zinePages.map((p) => p.id));
        const firstAdded = next.zinePages.find((p) => !prevIds.has(p.id));
        if (firstAdded) {
          setActivePageId(firstAdded.id);
          setSelection(null);
        }
      }

      if (immediateSave) {
        if (autosaveTimerRef.current) {
          clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        dirtyRef.current = false;
        void saveProject(next).catch((err) => {
          setStatusError(err instanceof Error ? err.message : 'Failed to save project.');
        });
      } else {
        scheduleAutosave(next);
      }

      return next;
    },
    [scheduleAutosave],
  );

  const decodeAndStoreFiles = useCallback(
    async (projectId: string, files: File[]): Promise<PhotoAsset[]> => {
      const assets: PhotoAsset[] = [];
      let failedCount = 0;

      for (const file of files) {
        if (projectRef.current?.id !== projectId) return [];
        try {
          const { asset, fullBlob, thumbBlob } = await decodeImageFile(file);
          if (projectRef.current?.id !== projectId) return [];
          await savePhotoBlob({
            id: asset.id,
            projectId,
            fullBlob,
            thumbBlob,
          });
          if (projectRef.current?.id !== projectId) return [];
          // Prime Object URL cache immediately for instant preview without an extra DB read.
          const url = URL.createObjectURL(thumbBlob || fullBlob);
          photoUrlCacheRef.current.set(asset.id, url);
          assets.push(asset);
        } catch {
          failedCount += 1;
        }
      }

      if (projectRef.current?.id !== projectId) return [];

      if (failedCount > 0) {
        setStatusError(
          failedCount === files.length
            ? 'Could not decode the selected image files.'
            : `${failedCount} image${failedCount === 1 ? '' : 's'} could not be decoded and ${failedCount === 1 ? 'was' : 'were'} skipped.`,
        );
      }

      return assets;
    },
    [],
  );

  const createEmpty = useCallback(
    async (mode: AppMode, orientation: Orientation, zinePhotosPerPage: ZinePhotosPerPage = 4) => {
      setStatusError(null);
      revokeActivePhotoUrls();
      const fresh = createEmptyProject({ mode, orientation, zinePhotosPerPage });
      projectRef.current = fresh;
      setProject(fresh);
      setActivePageId(getFirstPageId(fresh));
      setSelection(null);
      setToolSettings(DEFAULT_TOOL_SETTINGS);
      dirtyRef.current = false;
      try {
        await saveProject(fresh);
        await refreshPastBuilds();
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Failed to save new project.');
      }
    },
    [refreshPastBuilds, revokeActivePhotoUrls],
  );

  const createAndImport = useCallback(
    async (
      mode: AppMode,
      orientation: Orientation,
      files: File[],
      zinePhotosPerPage: ZinePhotosPerPage = 4,
    ) => {
      if (files.length === 0) return;
      setStatusError(null);
      setIsImporting(true);
      revokeActivePhotoUrls();

      const fresh = createEmptyProject({ mode, orientation, zinePhotosPerPage });
      projectRef.current = fresh;

      try {
        const assets = await decodeAndStoreFiles(fresh.id, files);
        if (projectRef.current?.id !== fresh.id) return;
        const populated =
          assets.length > 0
            ? projectReducer(fresh, { type: 'IMPORT_PHOTOS', photos: assets })
            : fresh;

        projectRef.current = populated;
        setProject(populated);
        setActivePageId(getFirstPageId(populated));
        setSelection(null);
        setToolSettings(DEFAULT_TOOL_SETTINGS);
        syncPhotoUrlsSnapshot();
        dirtyRef.current = false;
        await saveProject(populated);
        await refreshPastBuilds();
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Photo import failed.');
      } finally {
        setIsImporting(false);
      }
    },
    [decodeAndStoreFiles, refreshPastBuilds, revokeActivePhotoUrls, syncPhotoUrlsSnapshot],
  );

  const openBuild = useCallback(
    async (projectId: string) => {
      setStatusError(null);
      try {
        const loaded = await loadProject(projectId);
        if (!loaded) {
          setStatusError('That saved build could not be found.');
          await refreshPastBuilds();
          return;
        }
        revokeActivePhotoUrls();
        projectRef.current = loaded;
        setProject(loaded);
        setActivePageId(getFirstPageId(loaded));
        setSelection(null);
        setToolSettings(DEFAULT_TOOL_SETTINGS);
        dirtyRef.current = false;
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Failed to open build.');
      }
    },
    [refreshPastBuilds, revokeActivePhotoUrls],
  );

  const deleteBuild = useCallback(
    async (projectId: string) => {
      setStatusError(null);
      try {
        const summary = pastBuilds.find((b) => b.id === projectId);
        if (summary?.coverPhotoId) {
          const coverUrl = coverUrlCacheRef.current.get(summary.coverPhotoId);
          if (coverUrl) {
            URL.revokeObjectURL(coverUrl);
            coverUrlCacheRef.current.delete(summary.coverPhotoId);
          }
        }
        if (projectRef.current?.id === projectId) {
          projectRef.current = null;
          setProject(null);
          setActivePageId('');
          setSelection(null);
          revokeActivePhotoUrls();
        }
        await deleteProject(projectId);
        await refreshPastBuilds();
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Failed to delete build.');
      }
    },
    [pastBuilds, refreshPastBuilds, revokeActivePhotoUrls],
  );

  const closeProjectToHome = useCallback(async () => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    const current = projectRef.current;
    if (current) {
      dirtyRef.current = false;
      try {
        await saveProject(current);
      } catch {
        // Keep returning home even if storage throws.
      }
    }
    projectRef.current = null;
    setProject(null);
    setActivePageId('');
    setSelection(null);
    revokeActivePhotoUrls();
    await refreshPastBuilds();
  }, [refreshPastBuilds, revokeActivePhotoUrls]);

  const importFilesToProject = useCallback(
    async (files: File[]) => {
      const current = projectRef.current;
      if (!current || files.length === 0) return;
      setStatusError(null);
      setIsImporting(true);
      try {
        const assets = await decodeAndStoreFiles(current.id, files);
        if (assets.length === 0) return;
        syncPhotoUrlsSnapshot();

        const latest = projectRef.current;
        if (!latest || latest.id !== current.id) return;

        if (latest.mode === 'monthly') {
          const next = dispatch({ type: 'IMPORT_PHOTOS', photos: assets }, true);
          const firstPhotoId = assets[0]?.id;
          if (next && firstPhotoId) {
            const firstPage = next.monthlyPages.find((page) =>
              page.kind === 'grid'
                ? page.slots.some((slot) => slot?.photoId === firstPhotoId)
                : page.items.some((item) => item.photoId === firstPhotoId),
            );
            if (firstPage) {
              setActivePageId(getValidPageId(next, firstPage.id));
            }
          }
        } else {
          const firstEmptyBefore = latest.zinePages.find((p) => p.item === null)?.id;
          const next = dispatch({ type: 'IMPORT_PHOTOS', photos: assets }, true);
          if (next) {
            const targetId = firstEmptyBefore ?? next.zinePages[0]?.id ?? '';
            setActivePageId(getValidPageId(next, targetId));
          }
        }
      } finally {
        setIsImporting(false);
      }
    },
    [decodeAndStoreFiles, dispatch, syncPhotoUrlsSnapshot],
  );

  const uploadFilesToSlot = useCallback(
    async (pageId: string, slotIndex: number, files: File[]) => {
      const current = projectRef.current;
      if (!current || files.length === 0) return;
      setStatusError(null);
      setIsImporting(true);
      try {
        const assets = await decodeAndStoreFiles(current.id, files);
        if (assets.length === 0) return;
        syncPhotoUrlsSnapshot();

        const first = assets[0]!;
        dispatch({ type: 'PLACE_PHOTO_IN_SLOT', pageId, slotIndex, photo: first }, true);
        if (assets.length > 1) {
          dispatch({ type: 'IMPORT_PHOTOS', photos: assets.slice(1) }, true);
        }
        setSelection(null);
      } finally {
        setIsImporting(false);
      }
    },
    [decodeAndStoreFiles, dispatch, syncPhotoUrlsSnapshot],
  );

  const uploadFilesToZinePanel = useCallback(
    async (pageId: string, files: File[], subSlotIndex?: number) => {
      const current = projectRef.current;
      if (!current || files.length === 0) return;
      setStatusError(null);
      setIsImporting(true);
      try {
        const assets = await decodeAndStoreFiles(current.id, files);
        if (assets.length === 0) return;
        syncPhotoUrlsSnapshot();

        const first = assets[0]!;
        dispatch(
          { type: 'PLACE_PHOTO_IN_ZINE_PANEL', pageId, subSlotIndex, photo: first },
          true,
        );
        if (assets.length > 1) {
          dispatch({ type: 'IMPORT_PHOTOS', photos: assets.slice(1) }, true);
        }
        setSelection(null);
      } finally {
        setIsImporting(false);
      }
    },
    [decodeAndStoreFiles, dispatch, syncPhotoUrlsSnapshot],
  );

  const fillFrameWithFiles = useCallback(
    async (pageId: string, itemId: string, files: File[]) => {
      const current = projectRef.current;
      if (!current || files.length === 0) return;
      setStatusError(null);
      setIsImporting(true);
      try {
        const assets = await decodeAndStoreFiles(current.id, files);
        if (assets.length === 0) return;
        syncPhotoUrlsSnapshot();

        dispatch(
          { type: 'FILL_FRAME_WITH_PHOTO', pageId, itemId, photo: assets[0]! },
          true,
        );
        if (assets.length > 1) {
          dispatch({ type: 'IMPORT_PHOTOS', photos: assets.slice(1) }, true);
        }
      } finally {
        setIsImporting(false);
      }
    },
    [decodeAndStoreFiles, dispatch, syncPhotoUrlsSnapshot],
  );

  const dropFilesToPlainPage = useCallback(
    async (pageId: string, files: File[], dropPoint?: { x: number; y: number }) => {
      const current = projectRef.current;
      if (!current || files.length === 0) return;
      setStatusError(null);
      setIsImporting(true);
      try {
        const assets = await decodeAndStoreFiles(current.id, files);
        if (assets.length === 0) return;
        syncPhotoUrlsSnapshot();

        const next = dispatch(
          { type: 'ADD_PHOTOS_TO_PLAIN_PAGE', pageId, photos: assets, dropPoint },
          true,
        );
        if (next) {
          setActivePageId(getValidPageId(next, pageId));
        }
      } finally {
        setIsImporting(false);
      }
    },
    [decodeAndStoreFiles, dispatch, syncPhotoUrlsSnapshot],
  );

  const triggerExport = useCallback(async () => {
    const current = projectRef.current;
    if (!current) return;
    setStatusError(null);
    setIsExporting(true);
    try {
      await exportProject(current, {
        filename: current.title,
        format: exportFormat,
      });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setIsExporting(false);
    }
  }, [exportFormat]);

  const updateToolSettings = useCallback((patch: Partial<ToolSettings>) => {
    setToolSettings((prev) => {
      const next = { ...prev, ...patch };
      if (patch.activeTool && patch.activeTool !== 'select' && patch.activeTool !== prev.activeTool) {
        setSelection(null);
      }
      return next;
    });
  }, []);

  const undo = useCallback(() => {
    const current = projectRef.current;
    const prev = historyPastRef.current.pop();
    if (!current || !prev) return;
    historyFutureRef.current.push(current);
    projectRef.current = prev;
    setProject(prev);
    setActivePageId((active) => getValidPageId(prev, active));
    setSelection(null);
    setMultiSelection([]);
    scheduleAutosave(prev);
  }, [scheduleAutosave]);

  const redo = useCallback(() => {
    const current = projectRef.current;
    const next = historyFutureRef.current.pop();
    if (!current || !next) return;
    historyPastRef.current.push(current);
    projectRef.current = next;
    setProject(next);
    setActivePageId((active) => getValidPageId(next, active));
    setSelection(null);
    setMultiSelection([]);
    scheduleAutosave(next);
  }, [scheduleAutosave]);

  const getActiveSelectionTargets = useCallback((): SelectionTarget[] => {
    if (multiSelection.length > 0) return multiSelection.filter(Boolean);
    return selection ? [selection] : [];
  }, [multiSelection, selection]);

  const copySelection = useCallback(() => {
    const current = projectRef.current;
    if (!current || current.mode !== 'monthly') return 0;
    const targets = getActiveSelectionTargets();
    if (targets.length === 0) return 0;

    const entries: typeof clipboardRef.current = [];
    for (const target of targets) {
      if (!target || target.kind === 'zine-page' || target.kind === 'label') continue;
      const page = current.monthlyPages.find((p) => p.id === target.pageId);
      if (!page) continue;

      if (target.kind === 'grid-slot' && page.kind === 'grid') {
        const slot = page.slots[target.slotIndex];
        if (!slot || !slot.photoId) continue;
        entries.push({
          photoId: slot.photoId,
          asset: current.photos[slot.photoId],
          x: (target.slotIndex % page.cols) / page.cols,
          y: Math.floor(target.slotIndex / page.cols) / page.rows,
          width: 1 / page.cols,
          height: 1 / page.rows,
          rotation: slot.rotation,
          fitMode: slot.fitMode,
          crop: slot.crop,
          sourcePageId: page.id,
        });
      } else if (target.kind === 'plain-item') {
        const list = page.kind === 'plain' ? page.items : (page.extraItems ?? []);
        const item = list.find((it) => it.id === target.itemId);
        if (!item) continue;
        entries.push({
          photoId: item.photoId,
          asset: item.photoId ? current.photos[item.photoId] : undefined,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          rotation: item.rotation,
          fitMode: item.fitMode,
          isFrame: item.isFrame,
          frameRatio: item.frameRatio,
          crop: item.crop,
          sourcePageId: page.id,
        });
      }
    }

    if (entries.length > 0) {
      clipboardRef.current = entries;
    }
    return entries.length;
  }, [getActiveSelectionTargets]);

  const cutSelection = useCallback(() => {
    const copiedCount = copySelection();
    if (copiedCount === 0) return 0;
    const targets = getActiveSelectionTargets();
    const current = projectRef.current;
    if (!current) return 0;

    // Push a single undo snapshot for the cut operation.
    historyPastRef.current.push(current);
    if (historyPastRef.current.length > 30) historyPastRef.current.shift();
    historyFutureRef.current = [];

    let next = current;
    for (const target of targets) {
      if (!target || target.kind === 'zine-page' || target.kind === 'label') continue;
      if (target.kind === 'grid-slot') {
        next = {
          ...next,
          monthlyPages: next.monthlyPages.map((p) => {
            if (p.id !== target.pageId || p.kind !== 'grid') return p;
            const slots = [...p.slots];
            slots[target.slotIndex] = null;
            return { ...p, slots };
          }),
        };
      } else if (target.kind === 'plain-item') {
        next = {
          ...next,
          monthlyPages: next.monthlyPages.map((p) => {
            if (p.id !== target.pageId) return p;
            if (p.kind === 'plain') {
              return { ...p, items: p.items.filter((it) => it.id !== target.itemId) };
            }
            return {
              ...p,
              extraItems: (p.extraItems ?? []).filter((it) => it.id !== target.itemId),
            };
          }),
        };
      }
    }

    next = { ...next, updatedAt: Math.max(Date.now(), current.updatedAt + 1) };
    projectRef.current = next;
    setProject(next);
    setSelection(null);
    setMultiSelection([]);
    scheduleAutosave(next);
    return copiedCount;
  }, [copySelection, getActiveSelectionTargets, scheduleAutosave]);

  const pasteClipboard = useCallback(
    (targetPageId: string) => {
      const current = projectRef.current;
      const entries = clipboardRef.current;
      if (!current || current.mode !== 'monthly' || entries.length === 0) return 0;

      const pageIdx = current.monthlyPages.findIndex((p) => p.id === targetPageId);
      if (pageIdx === -1) return 0;

      historyPastRef.current.push(current);
      if (historyPastRef.current.length > 30) historyPastRef.current.shift();
      historyFutureRef.current = [];

      const nextPhotos = { ...current.photos };
      for (const entry of entries) {
        if (entry.photoId && entry.asset) {
          nextPhotos[entry.photoId] = entry.asset;
        }
      }

      const newSelections: SelectionTarget[] = [];
      const nextPages = current.monthlyPages.map((page) => {
        if (page.id !== targetPageId) return page;

        if (page.kind === 'grid' && (current.showGridOverlay ?? true)) {
          const slots = [...page.slots];
          const extraItems = [...(page.extraItems ?? [])];
          let nextZ =
            extraItems.length > 0 ? Math.max(...extraItems.map((it) => it.zIndex)) + 1 : 1;

          for (const entry of entries) {
            const emptyIdx = slots.findIndex((s) => s === null);
            if (!entry.isFrame && entry.photoId && emptyIdx !== -1) {
              slots[emptyIdx] = {
                photoId: entry.photoId,
                rotation: entry.rotation,
                fitMode: entry.fitMode,
                crop: entry.crop,
              };
              newSelections.push({ kind: 'grid-slot', pageId: page.id, slotIndex: emptyIdx });
            } else {
              const offset = entry.sourcePageId === page.id ? 0.03 : 0;
              const itemId = `item-paste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
              extraItems.push({
                id: itemId,
                photoId: entry.photoId,
                x: Math.max(0, Math.min(1 - entry.width, entry.x + offset)),
                y: Math.max(0, Math.min(1 - entry.height, entry.y + offset)),
                width: entry.width,
                height: entry.height,
                rotation: entry.rotation,
                fitMode: entry.fitMode,
                zIndex: nextZ,
                isFrame: entry.isFrame,
                frameRatio: entry.frameRatio,
                crop: entry.crop,
              });
              nextZ += 1;
              newSelections.push({ kind: 'plain-item', pageId: page.id, itemId });
            }
          }
          return { ...page, slots, extraItems };
        }

        // Plain page OR Grid page with Show Grid toggled OFF
        const targetList = page.kind === 'plain' ? [...page.items] : [...(page.extraItems ?? [])];
        let nextZ =
          targetList.length > 0 ? Math.max(...targetList.map((it) => it.zIndex)) + 1 : 1;
        for (const entry of entries) {
          const offset = entry.sourcePageId === page.id ? 0.03 : 0;
          const itemId = `item-paste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          targetList.push({
            id: itemId,
            photoId: entry.photoId,
            x: Math.max(0, Math.min(1 - entry.width, entry.x + offset)),
            y: Math.max(0, Math.min(1 - entry.height, entry.y + offset)),
            width: entry.width,
            height: entry.height,
            rotation: entry.rotation,
            fitMode: entry.fitMode,
            zIndex: nextZ,
            isFrame: entry.isFrame,
            frameRatio: entry.frameRatio,
            crop: entry.crop,
          });
          nextZ += 1;
          newSelections.push({ kind: 'plain-item', pageId: page.id, itemId });
        }
        return page.kind === 'plain'
          ? { ...page, items: targetList }
          : { ...page, extraItems: targetList };
      });

      const next: Project = {
        ...current,
        photos: nextPhotos,
        monthlyPages: nextPages,
        updatedAt: Math.max(Date.now(), current.updatedAt + 1),
      };
      projectRef.current = next;
      setProject(next);
      setSelection(newSelections[0] ?? null);
      setMultiSelection(newSelections.length > 1 ? newSelections : []);
      scheduleAutosave(next);
      return entries.length;
    },
    [scheduleAutosave],
  );

  const clearStatusError = useCallback(() => setStatusError(null), []);

  const moveItemToPage = useCallback(
    (
      source: Exclude<SelectionTarget, null | { kind: 'zine-page' }>,
      targetPageId: string,
    ): boolean => {
      const current = projectRef.current;
      if (!current || current.mode !== 'monthly' || source.pageId === targetPageId) {
        return false;
      }
      const preview = moveMonthlyItemToPage(
        current.monthlyPages,
        source,
        targetPageId,
        current.photos,
        current.orientation,
        { preferFreeformOnGrid: current.showGridOverlay === false },
      );
      if (preview.error) {
        setStatusError(preview.error);
        return false;
      }
      if (preview.pages === current.monthlyPages) {
        return false;
      }
      setStatusError(null);
      dispatch({ type: 'MOVE_ITEM_TO_PAGE', source, targetPageId }, true);
      setActivePageId(targetPageId);
      setSelection(preview.movedTarget);
      return true;
    },
    [dispatch],
  );

  return {
    pastBuilds,
    project,
    activePageId: project ? getValidPageId(project, activePageId) : '',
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
  };
}
