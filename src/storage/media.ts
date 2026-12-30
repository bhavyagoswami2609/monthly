import { classifyAspect } from '../engine';
import type { PhotoAsset } from '../types/project';

const THUMB_MAX_EDGE = 640;
const THUMB_JPEG_QUALITY = 0.82;
const PDF_JPEG_QUALITY = 0.92;

let idCounter = 0;

function createPhotoId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `photo-${globalThis.crypto.randomUUID()}`;
  }
  idCounter += 1;
  return `photo-${Date.now().toString(36)}-${idCounter}`;
}

function inferMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
  return 'image/jpeg';
}

interface DecodedImageSource {
  width: number;
  height: number;
  drawTo: (
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    targetWidth: number,
    targetHeight: number,
  ) => void;
  cleanup: () => void;
}

async function decodeUprightSource(blob: Blob): Promise<DecodedImageSource> {
  if (typeof globalThis.createImageBitmap === 'function') {
    try {
      const bitmap = await globalThis.createImageBitmap(blob, {
        imageOrientation: 'from-image',
      });
      return {
        width: bitmap.width,
        height: bitmap.height,
        drawTo: (ctx, w, h) => {
          ctx.drawImage(bitmap, 0, 0, w, h);
        },
        cleanup: () => {
          bitmap.close();
        },
      };
    } catch {
      // Fall through to HTMLImageElement if createImageBitmap fails on this codec/browser.
    }
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('Image decoding is unavailable in this environment');
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Failed to decode image'));
      element.src = url;
    });

    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      drawTo: (ctx, w, h) => {
        ctx.drawImage(img, 0, 0, w, h);
      },
      cleanup: () => {
        URL.revokeObjectURL(url);
      },
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

async function renderSourceToJpegBlob(
  source: DecodedImageSource,
  targetWidth: number,
  targetHeight: number,
  quality: number,
): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(targetWidth, targetHeight);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // Fill paper white underneath so transparent PNG/WebP/SVG images convert cleanly to JPEG.
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      source.drawTo(ctx, targetWidth, targetHeight);
      return canvas.convertToBlob({ type: 'image/jpeg', quality });
    }
  }

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      source.drawTo(ctx, targetWidth, targetHeight);
      return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => {
            if (result) resolve(result);
            else reject(new Error('Canvas JPEG export failed'));
          },
          'image/jpeg',
          quality,
        );
      });
    }
  }

  throw new Error('Canvas rendering is unavailable in this environment');
}

export function readJpegExifOrientation(bytes: Uint8Array): number | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      break;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset]!;
    offset += 1;

    // SOS (0xDA) or EOI (0xD9) means image scan data has started.
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length field.
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    if (offset + 2 > bytes.length) break;
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;

    const payloadStart = offset + 2;
    if (marker === 0xe1 && segmentLength >= 16) {
      // Check "Exif\0\0" header.
      if (
        bytes[payloadStart] === 0x45 &&
        bytes[payloadStart + 1] === 0x78 &&
        bytes[payloadStart + 2] === 0x69 &&
        bytes[payloadStart + 3] === 0x66 &&
        bytes[payloadStart + 4] === 0x00 &&
        bytes[payloadStart + 5] === 0x00
      ) {
        const tiffStart = payloadStart + 6;
        const segmentEnd = offset + segmentLength;
        if (tiffStart + 8 <= segmentEnd) {
          const byteOrder = view.getUint16(tiffStart, false);
          if (byteOrder === 0x4949 || byteOrder === 0x4d4d) {
            const littleEndian = byteOrder === 0x4949;
            const magic = view.getUint16(tiffStart + 2, littleEndian);
            if (magic === 0x002a) {
              const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
              const ifd0 = tiffStart + ifd0Offset;
              if (ifd0 + 2 <= segmentEnd) {
                const entryCount = view.getUint16(ifd0, littleEndian);
                for (let i = 0; i < entryCount; i += 1) {
                  const entryOffset = ifd0 + 2 + i * 12;
                  if (entryOffset + 12 > segmentEnd) break;
                  const tag = view.getUint16(entryOffset, littleEndian);
                  if (tag === 0x0112) {
                    return view.getUint16(entryOffset + 8, littleEndian);
                  }
                }
              }
            }
          }
        }
      }
    }

    offset += segmentLength;
  }

  return null;
}

function parseExifDateString(raw: string): number | null {
  // Standard EXIF timestamp format: "YYYY:MM:DD HH:MM:SS"
  const match = raw.trim().match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match) return null;
  const [, y, m, d, hh, mm, ss] = match;
  const date = new Date(
    Number(y),
    Number(m) - 1,
    Number(d),
    Number(hh),
    Number(mm),
    Number(ss),
  );
  const ms = date.getTime();
  return Number.isFinite(ms) ? ms : null;
}

function readAsciiString(bytes: Uint8Array, start: number, count: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + count);
  for (let i = start; i < end; i += 1) {
    const code = bytes[i]!;
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function findDateTagInIfd(
  view: DataView,
  bytes: Uint8Array,
  tiffStart: number,
  ifdOffset: number,
  segmentEnd: number,
  littleEndian: boolean,
  targetTags: number[],
): { dateMs: number | null; exifSubIfdOffset: number | null } {
  const ifd = tiffStart + ifdOffset;
  if (ifd + 2 > segmentEnd) return { dateMs: null, exifSubIfdOffset: null };

  const entryCount = view.getUint16(ifd, littleEndian);
  let exifSubIfdOffset: number | null = null;
  const found = new Map<number, number>();

  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = ifd + 2 + i * 12;
    if (entryOffset + 12 > segmentEnd) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag === 0x8769) {
      exifSubIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
      continue;
    }
    if (!targetTags.includes(tag)) continue;

    const count = view.getUint32(entryOffset + 4, littleEndian);
    const valueOffset = view.getUint32(entryOffset + 8, littleEndian);
    const strStart = tiffStart + valueOffset;
    if (count >= 19 && strStart + count <= segmentEnd) {
      const parsed = parseExifDateString(readAsciiString(bytes, strStart, count));
      if (parsed !== null) {
        found.set(tag, parsed);
      }
    }
  }

  for (const tag of targetTags) {
    const val = found.get(tag);
    if (val !== undefined) {
      return { dateMs: val, exifSubIfdOffset };
    }
  }
  return { dateMs: null, exifSubIfdOffset };
}

export function readJpegExifCapturedAt(bytes: Uint8Array): number | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) break;

    const marker = bytes[offset]!;
    offset += 1;
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) break;

    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;

    const payloadStart = offset + 2;
    if (
      marker === 0xe1 &&
      segmentLength >= 16 &&
      bytes[payloadStart] === 0x45 &&
      bytes[payloadStart + 1] === 0x78 &&
      bytes[payloadStart + 2] === 0x69 &&
      bytes[payloadStart + 3] === 0x66 &&
      bytes[payloadStart + 4] === 0x00 &&
      bytes[payloadStart + 5] === 0x00
    ) {
      const tiffStart = payloadStart + 6;
      const segmentEnd = offset + segmentLength;
      if (tiffStart + 8 <= segmentEnd) {
        const byteOrder = view.getUint16(tiffStart, false);
        if (byteOrder === 0x4949 || byteOrder === 0x4d4d) {
          const littleEndian = byteOrder === 0x4949;
          const magic = view.getUint16(tiffStart + 2, littleEndian);
          if (magic === 0x002a) {
            const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
            const ifd0 = findDateTagInIfd(
              view,
              bytes,
              tiffStart,
              ifd0Offset,
              segmentEnd,
              littleEndian,
              [0x0132],
            );
            if (ifd0.exifSubIfdOffset !== null) {
              const sub = findDateTagInIfd(
                view,
                bytes,
                tiffStart,
                ifd0.exifSubIfdOffset,
                segmentEnd,
                littleEndian,
                [0x9003, 0x9004],
              );
              if (sub.dateMs !== null) return sub.dateMs;
            }
            if (ifd0.dateMs !== null) return ifd0.dateMs;
          }
        }
      }
    }

    offset += segmentLength;
  }

  return null;
}

export async function decodeImageFile(file: File): Promise<{
  asset: PhotoAsset;
  fullBlob: Blob;
  thumbBlob: Blob;
}> {
  const mimeType = inferMimeType(file);
  const source = await decodeUprightSource(file);

  let capturedAt = Number.isFinite(file.lastModified) && file.lastModified > 0
    ? file.lastModified
    : Date.now();
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    try {
      const headerSlice = new Uint8Array(await file.slice(0, 128 * 1024).arrayBuffer());
      const exifDate = readJpegExifCapturedAt(headerSlice);
      if (exifDate !== null) {
        capturedAt = exifDate;
      }
    } catch {
      // Keep file.lastModified fallback if EXIF slice cannot be read.
    }
  }

  try {
    const naturalWidth = Math.max(1, Math.round(source.width));
    const naturalHeight = Math.max(1, Math.round(source.height));
    const aspectRatio = naturalWidth / naturalHeight;
    const aspectClass = classifyAspect(naturalWidth, naturalHeight);

    const longestEdge = Math.max(naturalWidth, naturalHeight);
    const thumbScale = Math.min(1, THUMB_MAX_EDGE / longestEdge);
    const thumbWidth = Math.max(1, Math.round(naturalWidth * thumbScale));
    const thumbHeight = Math.max(1, Math.round(naturalHeight * thumbScale));

    const thumbBlob = await renderSourceToJpegBlob(
      source,
      thumbWidth,
      thumbHeight,
      THUMB_JPEG_QUALITY,
    );

    const asset: PhotoAsset = {
      id: createPhotoId(),
      name: file.name || 'photo.jpg',
      mimeType,
      naturalWidth,
      naturalHeight,
      aspectRatio,
      aspectClass,
      capturedAt,
      createdAt: Date.now(),
    };

    return {
      asset,
      fullBlob: file,
      thumbBlob,
    };
  } finally {
    source.cleanup();
  }
}

export async function prepareImageForPdf(
  blob: Blob,
  mimeType: string,
): Promise<{ format: 'jpg' | 'png'; bytes: Uint8Array }> {
  const normalizedMime = (mimeType || blob.type || '').toLowerCase().trim();
  const rawBytes = new Uint8Array(await blob.arrayBuffer());

  if (normalizedMime === 'image/png') {
    return { format: 'png', bytes: rawBytes };
  }

  if (normalizedMime === 'image/jpeg' || normalizedMime === 'image/jpg') {
    const orientation = readJpegExifOrientation(rawBytes);
    if (orientation === null || orientation === 1) {
      return { format: 'jpg', bytes: rawBytes };
    }
  }

  // Re-encode non-JPEG/PNG formats and EXIF-rotated JPEGs upright for pdf-lib.
  const source = await decodeUprightSource(blob);
  try {
    const targetWidth = Math.max(1, Math.round(source.width));
    const targetHeight = Math.max(1, Math.round(source.height));
    const jpegBlob = await renderSourceToJpegBlob(
      source,
      targetWidth,
      targetHeight,
      PDF_JPEG_QUALITY,
    );
    const bytes = new Uint8Array(await jpegBlob.arrayBuffer());
    return { format: 'jpg', bytes };
  } finally {
    source.cleanup();
  }
}
