import {
  appendBezierCurve,
  clip,
  closePath,
  degrees,
  endPath,
  LineCapStyle,
  lineTo,
  moveTo,
  PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFOperator,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type RGB,
  scale,
  setLineWidth,
  setStrokingColor,
  StandardFonts,
  stroke,
  translate,
} from 'pdf-lib';
import { getGridDimensions, getPagePt, getSlotRectPt } from '../engine';
import type {
  ClipShape,
  DrawStroke,
  FitMode,
  GridPage,
  ItemVisualStyle,
  PhotoCrop,
  PlainPage,
  Project,
  RotationDeg,
  TextLabel,
} from '../types/project';

export interface LoadedImageBytes {
  format: 'jpg' | 'png';
  bytes: Uint8Array;
}

export type ImageBytesLoader = (photoId: string) => Promise<LoadedImageBytes | null>;

export interface PdfRectPt {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfRenderContext {
  doc: PDFDocument;
  getEmbeddedImage: (photoId: string) => Promise<PDFImage | null>;
  getFont: (family: TextLabel['fontFamily']) => Promise<PDFFont>;
}

const CUT_GUIDE_COLOR = '#6B5B4D';
const UNICODE_REPLACEMENTS: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': ',',
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2212': '-',
  '\u2026': '...',
  '\u2022': '*',
  '\u00A0': ' ',
  '\u2190': '<-',
  '\u2192': '->',
  '\u2194': '<->',
};

export function parseHexColor(hex: string, fallback = '#2B2118'): RGB {
  const clean = (hex || fallback).trim().replace(/^#/, '');
  const normalized =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;

  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    return parseHexColor(fallback, '#2B2118');
  }

  const r = Number.parseInt(normalized.slice(0, 2), 16) / 255;
  const g = Number.parseInt(normalized.slice(2, 4), 16) / 255;
  const b = Number.parseInt(normalized.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

export function sanitizeWinAnsiText(text: string, font: PDFFont): string {
  let out = '';

  for (const ch of text) {
    if (ch === '\n' || ch === '\r' || ch === '\t') {
      out += ch === '\t' ? '  ' : ch;
      continue;
    }

    // Strip invisible zero-width joiners and variation selectors cleanly.
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0x200d || (code >= 0xfe00 && code <= 0xfe0f)) {
      continue;
    }

    const mapped = UNICODE_REPLACEMENTS[ch] ?? ch;
    try {
      font.encodeText(mapped);
      out += mapped;
      continue;
    } catch {
      // Try decomposing diacritics (e.g. accented characters outside WinAnsi) before falling back.
    }

    const decomposed = mapped.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    let asciiPiece = '';
    for (const sub of decomposed) {
      try {
        font.encodeText(sub);
        asciiPiece += sub;
      } catch {
        asciiPiece += '?';
      }
    }
    out += asciiPiece || '?';
  }

  return out;
}

export function createPdfRenderContext(
  doc: PDFDocument,
  getImageBytes: ImageBytesLoader,
): PdfRenderContext {
  // Cache in-flight/resolved embedded images per photoId so duplicate photos embed once.
  const imageCache = new Map<string, Promise<PDFImage | null>>();
  const fontCache = new Map<TextLabel['fontFamily'], Promise<PDFFont>>();

  const getEmbeddedImage = (photoId: string): Promise<PDFImage | null> => {
    const cached = imageCache.get(photoId);
    if (cached) return cached;

    const promise = (async () => {
      const loaded = await getImageBytes(photoId);
      if (!loaded || loaded.bytes.length === 0) {
        return null;
      }
      return loaded.format === 'png'
        ? doc.embedPng(loaded.bytes)
        : doc.embedJpg(loaded.bytes);
    })();

    imageCache.set(photoId, promise);
    return promise;
  };

  const getFont = (family: TextLabel['fontFamily']): Promise<PDFFont> => {
    const cached = fontCache.get(family);
    if (cached) return cached;

    const standardFont =
      family === 'serif'
        ? StandardFonts.TimesRoman
        : family === 'mono'
          ? StandardFonts.Courier
          : StandardFonts.Helvetica;

    const promise = doc.embedFont(standardFont);
    fontCache.set(family, promise);
    return promise;
  };

  return { doc, getEmbeddedImage, getFont };
}

// Cubic Bezier circle/quadrant constant: (4 / 3) * (sqrt(2) - 1)
const KAPPA = 0.5522847498;

export function buildShapePathOperators(
  rect: PdfRectPt,
  shape: ClipShape,
  cornerRadiusPt = 12,
): PDFOperator[] {
  const { x, y, width, height } = rect;
  if (shape === 'circle') {
    const cx = x + width / 2;
    const cy = y + height / 2;
    const rx = width / 2;
    const ry = height / 2;
    const kx = rx * KAPPA;
    const ky = ry * KAPPA;
    return [
      moveTo(cx + rx, cy),
      appendBezierCurve(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
      appendBezierCurve(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
      appendBezierCurve(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
      appendBezierCurve(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
      closePath(),
    ];
  }

  if (shape === 'rounded' || shape === 'pill') {
    const rawRadius = shape === 'pill' ? Math.min(width, height) / 2 : cornerRadiusPt;
    const r = Math.min(Math.max(0, rawRadius), width / 2, height / 2);
    if (r > 0) {
      const k = KAPPA * r;
      const x1 = x + width;
      const y1 = y + height;
      return [
        moveTo(x + r, y),
        lineTo(x1 - r, y),
        appendBezierCurve(x1 - r + k, y, x1, y + r - k, x1, y + r),
        lineTo(x1, y1 - r),
        appendBezierCurve(x1, y1 - r + k, x1 - r + k, y1, x1 - r, y1),
        lineTo(x + r, y1),
        appendBezierCurve(x + r - k, y1, x, y1 - r + k, x, y1 - r),
        lineTo(x, y + r),
        appendBezierCurve(x, y + r - k, x + r - k, y, x + r, y),
        closePath(),
      ];
    }
  }

  return [rectangle(x, y, width, height)];
}

export function applyShapeClipPath(
  page: PDFPage,
  rect: PdfRectPt,
  style?: ItemVisualStyle,
): void {
  const shape = style?.clipShape ?? 'rect';
  const cornerRadius = style?.cornerRadiusPt ?? 12;
  page.pushOperators(
    ...buildShapePathOperators(rect, shape, cornerRadius),
    clip(),
    endPath(),
  );
}

export async function drawClippedPhoto(
  page: PDFPage,
  ctx: PdfRenderContext,
  photoId: string,
  rect: PdfRectPt,
  rotation: RotationDeg,
  fitMode: FitMode,
  crop?: PhotoCrop,
  style?: ItemVisualStyle,
): Promise<void> {
  const image = await ctx.getEmbeddedImage(photoId);
  if (!image) return;

  const imgW = image.width;
  const imgH = image.height;
  if (imgW <= 0 || imgH <= 0 || rect.width <= 0 || rect.height <= 0) return;

  const swapped = rotation === 90 || rotation === 270;
  const targetW = swapped ? rect.height : rect.width;
  const targetH = swapped ? rect.width : rect.height;

  const baseScale =
    fitMode === 'cover'
      ? Math.max(targetW / imgW, targetH / imgH)
      : Math.min(targetW / imgW, targetH / imgH);
  const zoom = crop && Number.isFinite(crop.scale) ? Math.max(0.5, crop.scale) : 1;
  const imgScale = baseScale * zoom;

  const drawW = imgW * imgScale;
  const drawH = imgH * imgScale;
  const offsetX = crop && Number.isFinite(crop.offsetX) ? crop.offsetX : 0;
  const offsetY = crop && Number.isFinite(crop.offsetY) ? crop.offsetY : 0;
  const panX = offsetX * rect.width;
  const panY = offsetY * rect.height;
  // PDF Y axis grows upward, so subtract DOM-downward panY.
  const cx = rect.x + rect.width / 2 + panX;
  const cy = rect.y + rect.height / 2 - panY;

  let x = cx - drawW / 2;
  let y = cy - drawH / 2;
  if (rotation === 90) {
    x = cx - drawH / 2;
    y = cy + drawW / 2;
  } else if (rotation === 180) {
    x = cx + drawW / 2;
    y = cy + drawH / 2;
  } else if (rotation === 270) {
    x = cx + drawH / 2;
    y = cy - drawW / 2;
  }

  const shape: ClipShape = style?.clipShape ?? 'rect';
  const imgOpacity =
    style?.opacity !== undefined && Number.isFinite(style.opacity)
      ? Math.max(0.05, Math.min(1, style.opacity))
      : 1;

  page.pushOperators(pushGraphicsState());
  applyShapeClipPath(page, rect, style);

  if (style?.flipX || style?.flipY) {
    page.pushOperators(
      translate(cx, cy),
      scale(style.flipX ? -1 : 1, style.flipY ? -1 : 1),
      translate(-cx, -cy),
    );
  }

  page.drawImage(image, {
    x,
    y,
    width: drawW,
    height: drawH,
    rotate: degrees(-rotation),
    ...(imgOpacity < 1 ? { opacity: imgOpacity } : {}),
  });
  page.pushOperators(popGraphicsState());

  const bw =
    style?.borderWidthPt !== undefined && Number.isFinite(style.borderWidthPt)
      ? style.borderWidthPt
      : 0;
  if (bw > 0) {
    const inset = Math.min(bw / 2, rect.width / 4, rect.height / 4);
    const borderRect: PdfRectPt = {
      x: rect.x + inset,
      y: rect.y + inset,
      width: rect.width - inset * 2,
      height: rect.height - inset * 2,
    };
    const cornerRadius =
      shape === 'rounded'
        ? Math.max(0, Math.min(style?.cornerRadiusPt ?? 12, rect.width / 2, rect.height / 2) - inset)
        : (style?.cornerRadiusPt ?? 12);

    page.pushOperators(
      pushGraphicsState(),
      setStrokingColor(parseHexColor(style?.borderColor ?? '#FFFFFF', '#FFFFFF')),
      setLineWidth(bw),
      ...buildShapePathOperators(borderRect, shape, cornerRadius),
      stroke(),
      popGraphicsState(),
    );
  }
}

function mapNormalizedPoint(
  normX: number,
  normY: number,
  containerRect: PdfRectPt,
  containerRotation: 0 | 180,
): { x: number; y: number } {
  if (containerRotation === 180) {
    return {
      x: containerRect.x + (1 - normX) * containerRect.width,
      y: containerRect.y + normY * containerRect.height,
    };
  }
  return {
    x: containerRect.x + normX * containerRect.width,
    y: containerRect.y + (1 - normY) * containerRect.height,
  };
}

export function drawNormalizedStrokes(
  page: PDFPage,
  strokes: DrawStroke[],
  containerRect: PdfRectPt,
  containerRotation: 0 | 180 = 0,
): void {
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    const color = parseHexColor(stroke.color);
    const thickness = Math.max(0.5, stroke.widthPt);

    if (stroke.points.length === 1) {
      const pt = mapNormalizedPoint(
        stroke.points[0]!.x,
        stroke.points[0]!.y,
        containerRect,
        containerRotation,
      );
      page.drawCircle({
        x: pt.x,
        y: pt.y,
        size: thickness / 2,
        color,
      });
      continue;
    }

    for (let i = 1; i < stroke.points.length; i += 1) {
      const prev = mapNormalizedPoint(
        stroke.points[i - 1]!.x,
        stroke.points[i - 1]!.y,
        containerRect,
        containerRotation,
      );
      const curr = mapNormalizedPoint(
        stroke.points[i]!.x,
        stroke.points[i]!.y,
        containerRect,
        containerRotation,
      );
      page.drawLine({
        start: prev,
        end: curr,
        thickness,
        color,
        lineCap: LineCapStyle.Round,
      });
    }
  }
}

export async function drawNormalizedLabels(
  page: PDFPage,
  ctx: PdfRenderContext,
  labels: TextLabel[],
  containerRect: PdfRectPt,
  containerRotation: 0 | 180 = 0,
): Promise<void> {
  for (const label of labels) {
    if (!label.text) continue;
    const font = await ctx.getFont(label.fontFamily);
    const safeText = sanitizeWinAnsiText(label.text, font);
    if (!safeText) continue;

    const anchor = mapNormalizedPoint(
      label.x,
      label.y,
      containerRect,
      containerRotation,
    );

    const totalRot = ((label.rotation + containerRotation) % 360) as RotationDeg;
    const rad = (totalRot * Math.PI) / 180;
    const ascent = 0.85 * label.fontSizePt;

    // Shift top-left DOM anchor down along the rotated label's downward vector to pdf-lib baseline.
    const x = anchor.x - Math.sin(rad) * ascent;
    const y = anchor.y - Math.cos(rad) * ascent;

    page.drawText(safeText, {
      x,
      y,
      size: label.fontSizePt,
      font,
      color: parseHexColor(label.color),
      rotate: degrees(-totalRot),
      lineHeight: label.fontSizePt * 1.2,
    });
  }
}

function drawMonthlyCutGuides(
  page: PDFPage,
  cols: number,
  rows: number,
  pageWidth: number,
  pageHeight: number,
): void {
  const color = parseHexColor(CUT_GUIDE_COLOR);
  const cellW = pageWidth / cols;
  const cellH = pageHeight / rows;

  for (let c = 1; c < cols; c += 1) {
    const x = c * cellW;
    page.drawLine({
      start: { x, y: 0 },
      end: { x, y: pageHeight },
      thickness: 0.5,
      color,
      opacity: 0.55,
      dashArray: [4, 4],
    });
  }

  for (let r = 1; r < rows; r += 1) {
    const y = r * cellH;
    page.drawLine({
      start: { x: 0, y },
      end: { x: pageWidth, y },
      thickness: 0.5,
      color,
      opacity: 0.55,
      dashArray: [4, 4],
    });
  }
}

async function renderGridPage(
  page: PDFPage,
  ctx: PdfRenderContext,
  gridPage: GridPage,
  project: Project,
): Promise<void> {
  const { pagePt } = getGridDimensions(project.orientation, gridPage.aspectTemplate ?? '9:16');
  const cols = gridPage.cols;
  const rows = gridPage.rows;

  for (let slotIndex = 0; slotIndex < gridPage.slots.length; slotIndex += 1) {
    const slot = gridPage.slots[slotIndex];
    if (!slot || !slot.photoId) continue;
    const slotRect = getSlotRectPt(slotIndex, project.orientation, cols, rows);
    await drawClippedPhoto(
      page,
      ctx,
      slot.photoId,
      {
        x: slotRect.x,
        y: slotRect.yBottom,
        width: slotRect.width,
        height: slotRect.height,
      },
      slot.rotation,
      slot.fitMode,
      slot.crop,
      slot,
    );
  }

  // Render any heterogeneous photos auto-packed into empty trailing rows.
  if (gridPage.extraItems && gridPage.extraItems.length > 0) {
    const sortedExtras = [...gridPage.extraItems].sort((a, b) => a.zIndex - b.zIndex);
    for (const item of sortedExtras) {
      if (!item.photoId) continue;
      const rect: PdfRectPt = {
        x: item.x * pagePt.width,
        y: pagePt.height - (item.y + item.height) * pagePt.height,
        width: item.width * pagePt.width,
        height: item.height * pagePt.height,
      };
      await drawClippedPhoto(page, ctx, item.photoId, rect, item.rotation, item.fitMode, item.crop, item);
    }
  }

  if (project.showCutGuides) {
    drawMonthlyCutGuides(page, cols, rows, pagePt.width, pagePt.height);
  }

  const fullPageRect: PdfRectPt = {
    x: 0,
    y: 0,
    width: pagePt.width,
    height: pagePt.height,
  };
  drawNormalizedStrokes(page, gridPage.strokes, fullPageRect, 0);
  await drawNormalizedLabels(page, ctx, gridPage.labels, fullPageRect, 0);
}

async function renderPlainPage(
  page: PDFPage,
  ctx: PdfRenderContext,
  plainPage: PlainPage,
  project: Project,
): Promise<void> {
  const pagePt = getPagePt(project.orientation);
  const sortedItems = [...plainPage.items].sort((a, b) => a.zIndex - b.zIndex);

  for (const item of sortedItems) {
    if (!item.photoId) continue;
    const rect: PdfRectPt = {
      x: item.x * pagePt.width,
      y: pagePt.height - (item.y + item.height) * pagePt.height,
      width: item.width * pagePt.width,
      height: item.height * pagePt.height,
    };
    await drawClippedPhoto(page, ctx, item.photoId, rect, item.rotation, item.fitMode, item.crop, item);
  }

  const fullPageRect: PdfRectPt = {
    x: 0,
    y: 0,
    width: pagePt.width,
    height: pagePt.height,
  };
  drawNormalizedStrokes(page, plainPage.strokes, fullPageRect, 0);
  await drawNormalizedLabels(page, ctx, plainPage.labels, fullPageRect, 0);
}

export async function buildMonthlyPdfBytes(
  project: Project,
  getImageBytes: ImageBytesLoader,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (project.title) {
    doc.setTitle(project.title);
  }
  const ctx = createPdfRenderContext(doc, getImageBytes);
  const pagePt = getPagePt(project.orientation);

  if (project.monthlyPages.length === 0) {
    doc.addPage([pagePt.width, pagePt.height]);
    return doc.save();
  }

  for (const monthlyPage of project.monthlyPages) {
    const pdfPage = doc.addPage([pagePt.width, pagePt.height]);
    if (monthlyPage.kind === 'grid') {
      await renderGridPage(pdfPage, ctx, monthlyPage, project);
    } else {
      await renderPlainPage(pdfPage, ctx, monthlyPage, project);
    }
  }

  return doc.save();
}
