import { loadPhotoBlob } from '../storage/db';
import { prepareImageForPdf } from '../storage/media';
import type { ExportFormat, Project } from '../types/project';
import { buildMonthlyPdfBytes, type ImageBytesLoader } from './pdfMonthly';
import { buildZinePdfBytes } from './pdfZine';

export type { ImageBytesLoader } from './pdfMonthly';

export function sanitizeFilename(title: string): string {
  const withoutExt = title.trim().replace(/\.pdf$/i, '');
  const slug = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = slug || 'monthly-print';
  return `${base}.pdf`;
}

function createDefaultImageLoader(project: Project): ImageBytesLoader {
  return async (photoId: string) => {
    const record = await loadPhotoBlob(photoId);
    if (!record) return null;
    const asset = project.photos[photoId];
    const mimeType = asset?.mimeType || record.fullBlob.type || 'image/jpeg';
    return prepareImageForPdf(record.fullBlob, mimeType);
  };
}

export async function buildProjectPdfBytes(
  project: Project,
  getImageBytes?: ImageBytesLoader,
): Promise<Uint8Array> {
  const loader = getImageBytes ?? createDefaultImageLoader(project);
  if (project.mode === 'zine') {
    return buildZinePdfBytes(project, loader);
  }
  return buildMonthlyPdfBytes(project, loader);
}

function triggerPdfDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined') {
    throw new Error('Browser download is unavailable in this environment');
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

function triggerPdfPrint(blob: Blob): Promise<void> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('Browser print is unavailable in this environment');
  }

  const url = URL.createObjectURL(blob);

  return new Promise<void>((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      iframe.remove();
      URL.revokeObjectURL(url);
      resolve();
    };

    const fallbackTimer = setTimeout(cleanup, 60_000);

    const scheduleCleanupAfterPrint = () => {
      clearTimeout(fallbackTimer);
      setTimeout(cleanup, 1500);
    };

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) {
          throw new Error('Print iframe window unavailable');
        }
        win.addEventListener('afterprint', scheduleCleanupAfterPrint, { once: true });
        win.focus();
        win.print();
        // Safari/Chromium sometimes do not fire afterprint on PDF iframes; keep a safe fallback.
        setTimeout(() => {
          if (!cleaned) {
            resolve();
          }
        }, 300);
      } catch {
        clearTimeout(fallbackTimer);
        window.open(url, '_blank', 'noopener,noreferrer');
        setTimeout(cleanup, 10_000);
      }
    };

    iframe.onerror = () => {
      clearTimeout(fallbackTimer);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(cleanup, 10_000);
    };

    iframe.src = url;
    document.body.appendChild(iframe);
  });
}

export async function exportProject(
  project: Project,
  options: { filename: string; format: ExportFormat },
  getImageBytes?: ImageBytesLoader,
): Promise<void> {
  const bytes = await buildProjectPdfBytes(project, getImageBytes);
  const pdfBlob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });

  if (options.format === 'print') {
    await triggerPdfPrint(pdfBlob);
    return;
  }

  const safeName = sanitizeFilename(options.filename || project.title);
  triggerPdfDownload(pdfBlob, safeName);
}
