import {
  clip,
  endPath,
  PDFDocument,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from 'pdf-lib';
import {
  buildZineImposition,
  computeZinePageCount,
  getZinePageItems,
  getZineSubGrid,
  type ImposedMark,
} from '../engine';
import type { Project, RotationDeg, ZinePage } from '../types/project';
import {
  createPdfRenderContext,
  drawClippedPhoto,
  drawNormalizedLabels,
  drawNormalizedStrokes,
  type ImageBytesLoader,
  parseHexColor,
  type PdfRectPt,
} from './pdfMonthly';

const CUT_SLIT_COLOR = '#C2492D';
const FOLD_MARK_COLOR = '#6B5B4D';

function drawImposedMark(
  page: PDFPage,
  mark: ImposedMark,
  sheetWidth: number,
  sheetHeight: number,
  showFullFoldLines: boolean,
): void {
  const x1 = mark.x1 * sheetWidth;
  const y1 = sheetHeight - mark.y1 * sheetHeight;
  const x2 = mark.x2 * sheetWidth;
  const y2 = sheetHeight - mark.y2 * sheetHeight;

  if (mark.kind === 'cut') {
    const color = parseHexColor(CUT_SLIT_COLOR);
    page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: 0.75,
      color,
      opacity: 0.9,
      dashArray: [5, 3],
    });

    // Draw small perpendicular stop ticks at both ends of the slit so the cut bounds are clear.
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      const nx = (-dy / len) * 4;
      const ny = (dx / len) * 4;
      page.drawLine({
        start: { x: x1 - nx, y: y1 - ny },
        end: { x: x1 + nx, y: y1 + ny },
        thickness: 0.75,
        color,
        opacity: 0.9,
      });
      page.drawLine({
        start: { x: x2 - nx, y: y2 - ny },
        end: { x: x2 + nx, y: y2 + ny },
        thickness: 0.75,
        color,
        opacity: 0.9,
      });
    }
    return;
  }

  const foldColor = parseHexColor(FOLD_MARK_COLOR);
  if (showFullFoldLines) {
    page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: 0.45,
      color: foldColor,
      opacity: 0.45,
      dashArray: [3, 4],
    });
    return;
  }

  // When full fold lines are off, draw subtle edge tick marks where creases meet sheet edges.
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len <= 0) return;

  const tickLen = Math.min(10, len / 2);
  const ux = (dx / len) * tickLen;
  const uy = (dy / len) * tickLen;

  const touchesEdge = (nx: number, ny: number): boolean =>
    nx === 0 || nx === 1 || ny === 0 || ny === 1;

  if (touchesEdge(mark.x1, mark.y1)) {
    page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x1 + ux, y: y1 + uy },
      thickness: 0.45,
      color: foldColor,
      opacity: 0.4,
    });
  }
  if (touchesEdge(mark.x2, mark.y2)) {
    page.drawLine({
      start: { x: x2, y: y2 },
      end: { x: x2 - ux, y: y2 - uy },
      thickness: 0.45,
      color: foldColor,
      opacity: 0.4,
    });
  }
}

export async function buildZinePdfBytes(
  project: Project,
  getImageBytes: ImageBytesLoader,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (project.title) {
    doc.setTitle(project.title);
  }
  const ctx = createPdfRenderContext(doc, getImageBytes);

  const pageCount = computeZinePageCount(project.zinePages.length);
  const plan = buildZineImposition(pageCount);
  const { width: sheetW, height: sheetH } = plan.sheetPt;

  const pageByNumber = new Map<number, ZinePage>();
  for (let i = 0; i < project.zinePages.length; i += 1) {
    const zPage = project.zinePages[i];
    if (zPage) {
      pageByNumber.set(zPage.pageNumber || i + 1, zPage);
    }
  }

  for (const sheet of plan.sheets) {
    const pdfPage = doc.addPage([sheetW, sheetH]);

    for (const panel of sheet.panels) {
      const zinePage = pageByNumber.get(panel.pageNumber);
      if (!zinePage) continue;

      const panelRect: PdfRectPt = {
        x: panel.x * sheetW,
        y: sheetH - (panel.y + panel.height) * sheetH,
        width: panel.width * sheetW,
        height: panel.height * sheetH,
      };

      const photosPerPage = project.zinePhotosPerPage ?? 1;
      const items = getZinePageItems(zinePage, photosPerPage);
      const { cols, rows } = getZineSubGrid(photosPerPage);
      const cellW = panelRect.width / cols;
      const cellH = panelRect.height / rows;

      for (let s = 0; s < items.length; s += 1) {
        const slot = items[s];
        if (!slot || !slot.photoId) continue;
        const col = s % cols;
        const row = Math.floor(s / cols);
        // Mirror sub-grid coordinates inside rotated (180deg) pocket-zine top-row panels.
        const subX =
          panel.rotation === 180
            ? panelRect.x + (cols - 1 - col) * cellW
            : panelRect.x + col * cellW;
        const subY =
          panel.rotation === 180
            ? panelRect.y + row * cellH
            : panelRect.y + (rows - 1 - row) * cellH;
        const totalRotation = ((slot.rotation + panel.rotation) % 360) as RotationDeg;
        const slotCrop =
          slot.crop && panel.rotation === 180
            ? { ...slot.crop, offsetX: -slot.crop.offsetX, offsetY: -slot.crop.offsetY }
            : slot.crop;
        await drawClippedPhoto(
          pdfPage,
          ctx,
          slot.photoId,
          { x: subX, y: subY, width: cellW, height: cellH },
          totalRotation,
          slot.fitMode,
          slotCrop,
          slot,
        );
      }

      if (zinePage.strokes.length > 0 || zinePage.labels.length > 0) {
        pdfPage.pushOperators(
          pushGraphicsState(),
          rectangle(panelRect.x, panelRect.y, panelRect.width, panelRect.height),
          clip(),
          endPath(),
        );
        drawNormalizedStrokes(pdfPage, zinePage.strokes, panelRect, panel.rotation);
        await drawNormalizedLabels(pdfPage, ctx, zinePage.labels, panelRect, panel.rotation);
        pdfPage.pushOperators(popGraphicsState());
      }
    }

    for (const mark of sheet.marks) {
      drawImposedMark(pdfPage, mark, sheetW, sheetH, project.showCutGuides);
    }
  }

  return doc.save();
}
