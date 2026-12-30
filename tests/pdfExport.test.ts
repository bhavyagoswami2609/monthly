import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import {
  classifyAspect,
  createEmptyGridPage,
  createEmptyPlainPage,
  createEmptyZinePage,
  importPhotosIntoZineProject,
} from '../src/engine';
import { buildMonthlyPdfBytes } from '../src/export/pdfMonthly';
import { buildProjectPdfBytes, sanitizeFilename } from '../src/export/pdfExporter';
import { buildZinePdfBytes } from '../src/export/pdfZine';
import {
  deletePhotoBlob,
  deleteProject,
  listProjectSummaries,
  loadPhotoBlob,
  loadProject,
  savePhotoBlob,
  saveProject,
} from '../src/storage/db';
import { prepareImageForPdf, readJpegExifOrientation } from '../src/storage/media';
import {
  A4_LANDSCAPE_PT,
  A4_PORTRAIT_PT,
  type GridPage,
  type PhotoAsset,
  type PlainPage,
  type Project,
} from '../src/types/project';

function decodeBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Minimal valid 1x1 PNG
const TINY_PNG_BYTES = decodeBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
);

// Minimal valid 1x1 baseline JPEG (no EXIF)
const TINY_JPEG_BYTES = decodeBase64(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
);

function makeAsset(id: string, width: number, height: number, mime = 'image/jpeg'): PhotoAsset {
  return {
    id,
    name: `${id}.${mime === 'image/png' ? 'png' : 'jpg'}`,
    mimeType: mime,
    naturalWidth: width,
    naturalHeight: height,
    aspectRatio: width / height,
    aspectClass: classifyAspect(width, height),
    createdAt: 1_700_000_000_000,
  };
}

function makeBaseProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj-test-1',
    title: 'April 2k26',
    mode: 'monthly',
    orientation: 'portrait',
    showCutGuides: false,
    photos: {},
    monthlyPages: [createEmptyGridPage('portrait', 'grid-1')],
    zinePages: [1, 2, 3, 4].map((n) => createEmptyZinePage(n, `z-${n}`)),
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function injectExifOrientation(
  jpegBytes: Uint8Array,
  orientation: number,
  littleEndian: boolean,
): Uint8Array<ArrayBuffer> {
  // Build APP1 EXIF segment: FF E1 <len> "Exif\0\0" + TIFF header + 1 IFD0 entry (0x0112)
  const app1 = new Uint8Array(32);
  const view = new DataView(app1.buffer);
  app1[0] = 0xff;
  app1[1] = 0xe1;
  view.setUint16(2, 30, false); // segment length excluding marker
  app1[4] = 0x45; // E
  app1[5] = 0x78; // x
  app1[6] = 0x69; // i
  app1[7] = 0x66; // f
  app1[8] = 0x00;
  app1[9] = 0x00;

  const tiffStart = 10;
  app1[tiffStart] = littleEndian ? 0x49 : 0x4d;
  app1[tiffStart + 1] = littleEndian ? 0x49 : 0x4d;
  view.setUint16(tiffStart + 2, 0x002a, littleEndian);
  view.setUint32(tiffStart + 4, 8, littleEndian); // IFD0 starts immediately after 8-byte TIFF header

  const ifd0 = tiffStart + 8;
  view.setUint16(ifd0, 1, littleEndian); // 1 directory entry
  view.setUint16(ifd0 + 2, 0x0112, littleEndian); // Orientation tag
  view.setUint16(ifd0 + 4, 3, littleEndian); // SHORT
  view.setUint32(ifd0 + 6, 1, littleEndian); // count
  view.setUint16(ifd0 + 10, orientation, littleEndian);

  const out = new Uint8Array(new ArrayBuffer(2 + app1.length + (jpegBytes.length - 2)));
  out.set(jpegBytes.subarray(0, 2), 0); // SOI
  out.set(app1, 2);
  out.set(jpegBytes.subarray(2), 2 + app1.length);
  return out;
}

describe('Monthly PDF export (pdfMonthly)', () => {
  it('exports Portrait 5x4 grids, Landscape 4x5 grids, rotations, cover/contain, plain page, cut guides, strokes, and WinAnsi-safe labels', async () => {
    const g1 = createEmptyGridPage('portrait', 'g1');
    const g2 = createEmptyGridPage('portrait', 'g2');

    // Fill g1 with duplicate photoId 'p-jpg' and 'p-png' across rotations & fit modes
    g1.slots[0] = { photoId: 'p-jpg', rotation: 0, fitMode: 'cover' };
    g1.slots[1] = { photoId: 'p-jpg', rotation: 90, fitMode: 'cover' };
    g1.slots[2] = { photoId: 'p-png', rotation: 180, fitMode: 'contain' };
    g1.slots[3] = { photoId: 'p-png', rotation: 270, fitMode: 'contain' };
    g1.slots[4] = { photoId: 'missing-photo', rotation: 0, fitMode: 'cover' }; // graceful null skip

    g1.strokes = [
      {
        id: 's1',
        color: '#C2492D',
        widthPt: 3,
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.3, y: 0.2 },
          { x: 0.4, y: 0.25 },
        ],
      },
      {
        id: 's2-dot',
        color: '#2B2118',
        widthPt: 4,
        points: [{ x: 0.5, y: 0.5 }],
      },
    ];

    g1.labels = [
      {
        id: 'l1',
        text: 'April “2k26” — Hello 🎉 東京',
        x: 0.08,
        y: 0.08,
        fontSizePt: 18,
        color: '#2B2118',
        fontFamily: 'serif',
        rotation: 0,
      },
      {
        id: 'l2',
        text: 'Rotated Label',
        x: 0.6,
        y: 0.4,
        fontSizePt: 14,
        color: '#C2492D',
        fontFamily: 'sans',
        rotation: 90,
      },
      {
        id: 'l3',
        text: 'Upside Down',
        x: 0.5,
        y: 0.85,
        fontSizePt: 12,
        color: '#6B5B4D',
        fontFamily: 'mono',
        rotation: 180,
      },
      {
        id: 'l4',
        text: '270 deg',
        x: 0.8,
        y: 0.7,
        fontSizePt: 12,
        color: '#2B2118',
        fontFamily: 'sans',
        rotation: 270,
      },
    ];

    g2.slots[0] = { photoId: 'p-jpg', rotation: 0, fitMode: 'cover' };

    const plain = createEmptyPlainPage('plain-1');
    plain.items = [
      {
        id: 'item-1',
        photoId: 'p-png',
        x: 0.05,
        y: 0.05,
        width: 0.4,
        height: 0.3,
        rotation: 0,
        fitMode: 'contain',
        zIndex: 1,
      },
      {
        id: 'item-2',
        photoId: 'p-jpg',
        x: 0.5,
        y: 0.2,
        width: 0.35,
        height: 0.4,
        rotation: 90,
        fitMode: 'cover',
        zIndex: 2,
      },
    ];
    plain.labels = [
      {
        id: 'pl-1',
        text: 'Plain sheet note… •',
        x: 0.1,
        y: 0.9,
        fontSizePt: 16,
        color: '#2B2118',
        fontFamily: 'serif',
        rotation: 0,
      },
    ];

    const portraitProject = makeBaseProject({
      orientation: 'portrait',
      showCutGuides: true,
      photos: {
        'p-jpg': makeAsset('p-jpg', 1080, 1920, 'image/jpeg'),
        'p-png': makeAsset('p-png', 1920, 1080, 'image/png'),
      },
      monthlyPages: [g1 as GridPage, g2 as GridPage, plain as PlainPage],
    });

    const loaderSpy = vi.fn(async (photoId: string) => {
      if (photoId === 'p-jpg') return { format: 'jpg' as const, bytes: TINY_JPEG_BYTES };
      if (photoId === 'p-png') return { format: 'png' as const, bytes: TINY_PNG_BYTES };
      return null;
    });

    const portraitBytes = await buildMonthlyPdfBytes(portraitProject, loaderSpy);
    const loadedPortrait = await PDFDocument.load(portraitBytes);

    expect(loadedPortrait.getPageCount()).toBe(3);
    for (const page of loadedPortrait.getPages()) {
      expect(page.getWidth()).toBeCloseTo(A4_PORTRAIT_PT.width, 2);
      expect(page.getHeight()).toBeCloseTo(A4_PORTRAIT_PT.height, 2);
    }

    // Verify per-document PDFImage caching: p-jpg appears 4 times, p-png 3 times -> loaded once each.
    const callsForJpg = loaderSpy.mock.calls.filter(([id]) => id === 'p-jpg').length;
    const callsForPng = loaderSpy.mock.calls.filter(([id]) => id === 'p-png').length;
    expect(callsForJpg).toBe(1);
    expect(callsForPng).toBe(1);

    // Verify Landscape 4x5 export dimensions
    const landscapeGrid = createEmptyGridPage('landscape', 'lg1');
    landscapeGrid.slots[0] = { photoId: 'p-png', rotation: 0, fitMode: 'cover' };
    landscapeGrid.slots[1] = { photoId: 'p-jpg', rotation: 90, fitMode: 'cover' };
    const landscapeProject = makeBaseProject({
      orientation: 'landscape',
      showCutGuides: false,
      monthlyPages: [landscapeGrid],
    });

    const landscapeBytes = await buildMonthlyPdfBytes(landscapeProject, loaderSpy);
    const loadedLandscape = await PDFDocument.load(landscapeBytes);
    expect(loadedLandscape.getPageCount()).toBe(1);
    expect(loadedLandscape.getPage(0).getWidth()).toBeCloseTo(A4_LANDSCAPE_PT.width, 2);
    expect(loadedLandscape.getPage(0).getHeight()).toBeCloseTo(A4_LANDSCAPE_PT.height, 2);
  });
});

describe('Mini-Zine PDF export (pdfZine)', () => {
  it.each([
    { zinePagesCount: 4, expectedPdfPages: 2 },
    { zinePagesCount: 8, expectedPdfPages: 1 },
    { zinePagesCount: 12, expectedPdfPages: 6 },
    { zinePagesCount: 16, expectedPdfPages: 8 },
  ])(
    'exports $zinePagesCount-page mini-zine as $expectedPdfPages A4 Landscape PDF page(s)',
    async ({ zinePagesCount, expectedPdfPages }) => {
      const photos = Array.from({ length: zinePagesCount }, (_, i) =>
        makeAsset(`zp-${i + 1}`, i % 2 === 0 ? 1080 : 1920, i % 2 === 0 ? 1920 : 1080),
      );
      const zinePages = importPhotosIntoZineProject([], photos);
      expect(zinePages).toHaveLength(zinePagesCount);

      // Add strokes and labels onto Page 1 (0° on 8-page) and Page 2 (180° on 8-page)
      zinePages[0]!.strokes = [
        {
          id: 'zs-1',
          color: '#2B2118',
          widthPt: 2,
          points: [
            { x: 0.2, y: 0.2 },
            { x: 0.8, y: 0.8 },
          ],
        },
      ];
      zinePages[0]!.labels = [
        {
          id: 'zl-1',
          text: 'Cover — April ✨',
          x: 0.1,
          y: 0.1,
          fontSizePt: 14,
          color: '#C2492D',
          fontFamily: 'serif',
          rotation: 0,
        },
      ];
      zinePages[1]!.labels = [
        {
          id: 'zl-2',
          text: 'Page 2 flipped',
          x: 0.15,
          y: 0.2,
          fontSizePt: 12,
          color: '#2B2118',
          fontFamily: 'sans',
          rotation: 0,
        },
      ];

      const project = makeBaseProject({
        mode: 'zine',
        showCutGuides: zinePagesCount === 8,
        zinePages,
      });

      const bytes = await buildZinePdfBytes(project, async (id) => {
        const idx = Number.parseInt(id.replace('zp-', ''), 10);
        return idx % 2 === 0
          ? { format: 'png', bytes: TINY_PNG_BYTES }
          : { format: 'jpg', bytes: TINY_JPEG_BYTES };
      });

      const loaded = await PDFDocument.load(bytes);
      expect(loaded.getPageCount()).toBe(expectedPdfPages);
      for (const page of loaded.getPages()) {
        expect(page.getWidth()).toBeCloseTo(A4_LANDSCAPE_PT.width, 2);
        expect(page.getHeight()).toBeCloseTo(A4_LANDSCAPE_PT.height, 2);
      }
    },
  );
});

describe('pdfExporter helpers & dispatch', () => {
  it('sanitizes filenames cleanly', () => {
    expect(sanitizeFilename('April 2k26')).toBe('april-2k26.pdf');
    expect(sanitizeFilename('My Zine.pdf')).toBe('my-zine.pdf');
    expect(sanitizeFilename('   ---   ')).toBe('monthly-print.pdf');
    expect(sanitizeFilename('August / Highlights #2')).toBe('august-highlights-2.pdf');
  });

  it('dispatches buildProjectPdfBytes by project.mode', async () => {
    const loader = async () => ({ format: 'png' as const, bytes: TINY_PNG_BYTES });

    const monthlyBytes = await buildProjectPdfBytes(makeBaseProject({ mode: 'monthly' }), loader);
    const monthlyDoc = await PDFDocument.load(monthlyBytes);
    expect(monthlyDoc.getPageCount()).toBe(1);
    expect(monthlyDoc.getPage(0).getWidth()).toBeCloseTo(A4_PORTRAIT_PT.width, 2);

    const zineBytes = await buildProjectPdfBytes(
      makeBaseProject({
        mode: 'zine',
        zinePages: Array.from({ length: 8 }, (_, i) => createEmptyZinePage(i + 1, `zp-${i + 1}`)),
      }),
      loader,
    );
    const zineDoc = await PDFDocument.load(zineBytes);
    expect(zineDoc.getPageCount()).toBe(1);
    expect(zineDoc.getPage(0).getWidth()).toBeCloseTo(A4_LANDSCAPE_PT.width, 2);
  });
});

describe('IndexedDB memory fallback & media EXIF inspection', () => {
  it('persists projects, sorts summaries newest-first, and cascades blob deletion on deleteProject', async () => {
    const older = makeBaseProject({
      id: 'proj-old',
      title: 'Feb 2k26',
      updatedAt: 1000,
      photos: { a: makeAsset('a', 1080, 1920) },
    });
    const newer = makeBaseProject({
      id: 'proj-new',
      title: 'April 2k26',
      updatedAt: 2000,
      photos: { b: makeAsset('b', 1080, 1920), c: makeAsset('c', 1920, 1080) },
    });

    await saveProject(older);
    await saveProject(newer);
    await savePhotoBlob({
      id: 'b',
      projectId: 'proj-new',
      fullBlob: new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
      thumbBlob: new Blob([TINY_JPEG_BYTES], { type: 'image/jpeg' }),
    });
    await savePhotoBlob({
      id: 'c',
      projectId: 'proj-new',
      fullBlob: new Blob([TINY_JPEG_BYTES], { type: 'image/jpeg' }),
      thumbBlob: new Blob([TINY_JPEG_BYTES], { type: 'image/jpeg' }),
    });

    const loaded = await loadProject('proj-new');
    expect(loaded?.title).toBe('April 2k26');

    const summaries = await listProjectSummaries();
    expect(summaries[0]?.id).toBe('proj-new');
    expect(summaries[1]?.id).toBe('proj-old');

    expect(await loadPhotoBlob('b')).not.toBeNull();
    await deletePhotoBlob('c');
    expect(await loadPhotoBlob('c')).toBeNull();

    await deleteProject('proj-new');
    expect(await loadProject('proj-new')).toBeNull();
    expect(await loadPhotoBlob('b')).toBeNull();

    await deleteProject('proj-old');
  });

  it('parses JPEG EXIF orientation and fast-paths PNG & orientation-1 JPEG in prepareImageForPdf', async () => {
    expect(readJpegExifOrientation(TINY_JPEG_BYTES)).toBeNull();
    expect(readJpegExifOrientation(TINY_PNG_BYTES)).toBeNull();

    const orient1 = injectExifOrientation(TINY_JPEG_BYTES, 1, false);
    const orient6LE = injectExifOrientation(TINY_JPEG_BYTES, 6, true);
    const orient8BE = injectExifOrientation(TINY_JPEG_BYTES, 8, false);

    expect(readJpegExifOrientation(orient1)).toBe(1);
    expect(readJpegExifOrientation(orient6LE)).toBe(6);
    expect(readJpegExifOrientation(orient8BE)).toBe(8);

    const pngPrepared = await prepareImageForPdf(
      new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
      'image/png',
    );
    expect(pngPrepared.format).toBe('png');
    expect(pngPrepared.bytes).toEqual(TINY_PNG_BYTES);

    const jpgPrepared = await prepareImageForPdf(
      new Blob([orient1], { type: 'image/jpeg' }),
      'image/jpeg',
    );
    expect(jpgPrepared.format).toBe('jpg');
    expect(jpgPrepared.bytes).toEqual(orient1);
  });
});
