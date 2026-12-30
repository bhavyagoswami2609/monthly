import { useId, useRef, useState } from 'react';
import { BookOpen, Grid2X2, ImagePlus, Trash2 } from 'lucide-react';
import type { AppMode, Orientation, ProjectSummary, ZinePhotosPerPage } from '../types/project';
import { ThemeToggle } from './ThemeToggle';

export interface PastBuildSummary extends ProjectSummary {
  coverPhotoUrl?: string | null;
}

export interface HomeHeroProps {
  mode: AppMode;
  orientation: Orientation;
  zinePhotosPerPage: ZinePhotosPerPage;
  pastBuilds: PastBuildSummary[];
  coverUrls?: Record<string, string>;
  isImporting?: boolean;
  onModeChange: (mode: AppMode) => void;
  onOrientationChange: (orientation: Orientation) => void;
  onZinePhotosPerPageChange: (count: ZinePhotosPerPage) => void;
  onUploadPhotos: (files: File[]) => void;
  onStartEmpty: () => void;
  onOpenBuild: (projectId: string) => void;
  onDeleteBuild: (projectId: string) => void;
}

function formatBuildDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function HomeHero({
  mode,
  orientation,
  zinePhotosPerPage,
  pastBuilds,
  coverUrls,
  isImporting = false,
  onModeChange,
  onOrientationChange,
  onZinePhotosPerPageChange,
  onUploadPhotos,
  onStartEmpty,
  onOpenBuild,
  onDeleteBuild,
}: HomeHeroProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const modeHeadingId = useId();
  const orientationHeadingId = useId();

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/') || !f.type);
    if (files.length > 0) {
      onUploadPhotos(files);
    }
  };

  return (
    <div className="home-page">
      <header className="home-header">
        <span className="home-wordmark">Monthly</span>
        <ThemeToggle />
      </header>

      <main className="home-main">
        <section className="home-hero">
          <h1 className="home-title">Print sheets &amp; pocket zines.</h1>
          <p className="home-subtitle">
            Lay out vertical 9:16 highlights onto edge-to-edge A4 pages, route odd-ratio photos
            onto freeform sheets, or fold a dynamic mini-zine.
          </p>

          <div className="home-controls">
            <div className="control-group" role="group" aria-labelledby={modeHeadingId}>
              <span id={modeHeadingId} className="control-label">
                Format
              </span>
              <div className="segmented-control">
                <button
                  type="button"
                  className={mode === 'monthly' ? 'segmented-btn is-active' : 'segmented-btn'}
                  aria-pressed={mode === 'monthly'}
                  onClick={() => onModeChange('monthly')}
                >
                  <Grid2X2 size={15} aria-hidden="true" />
                  <span>Monthly Print</span>
                </button>
                <button
                  type="button"
                  className={mode === 'zine' ? 'segmented-btn is-active' : 'segmented-btn'}
                  aria-pressed={mode === 'zine'}
                  onClick={() => onModeChange('zine')}
                >
                  <BookOpen size={15} aria-hidden="true" />
                  <span>Mini-Zine</span>
                </button>
              </div>
            </div>

            {mode === 'monthly' ? (
              <div className="control-group" role="group" aria-labelledby={orientationHeadingId}>
                <span id={orientationHeadingId} className="control-label">
                  A4 Grid
                </span>
                <div className="segmented-control">
                  <button
                    type="button"
                    className={orientation === 'portrait' ? 'segmented-btn is-active' : 'segmented-btn'}
                    aria-pressed={orientation === 'portrait'}
                    onClick={() => onOrientationChange('portrait')}
                  >
                    <span>Portrait 5×4</span>
                  </button>
                  <button
                    type="button"
                    className={orientation === 'landscape' ? 'segmented-btn is-active' : 'segmented-btn'}
                    aria-pressed={orientation === 'landscape'}
                    onClick={() => onOrientationChange('landscape')}
                  >
                    <span>Landscape 4×5</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="control-group">
                <span className="control-label">Photos per page</span>
                <div className="segmented-control" role="group" aria-label="Photos per zine page">
                  {([1, 2, 4, 6] as const).map((count) => (
                    <button
                      key={count}
                      type="button"
                      className={
                        zinePhotosPerPage === count ? 'segmented-btn is-active' : 'segmented-btn'
                      }
                      aria-pressed={zinePhotosPerPage === count}
                      onClick={() => onZinePhotosPerPageChange(count)}
                    >
                      <span>{count}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div
            className={isDragging ? 'home-dropzone is-dragging' : 'home-dropzone'}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              if (!isDragging) setIsDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setIsDragging(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="visually-hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="home-dropzone-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                disabled={isImporting}
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlus size={18} aria-hidden="true" />
                <span>{isImporting ? 'Importing photos…' : 'Upload Photos'}</span>
              </button>

              <button
                type="button"
                className="btn btn-ghost"
                disabled={isImporting}
                onClick={onStartEmpty}
              >
                Start Empty Sheet
              </button>
            </div>

            <p className="home-dropzone-hint">
              Drop JPEG, PNG, or WebP files anywhere in this area.
              {mode === 'monthly'
                ? ' Photos sort by date. 9:16 stays 5×4, 3:4/2:3/4:5 pack 4×4, 1:1 packs 4×5, and leftover rows auto-fill.'
                : ' Pages expand dynamically in multiples of 4 with folding instructions.'}
            </p>
          </div>
        </section>

        <section className="home-builds" aria-labelledby="past-builds-heading">
          <div className="home-builds-header">
            <h2 id="past-builds-heading" className="home-builds-title">
              Past Builds
            </h2>
            <span className="home-builds-count">
              {pastBuilds.length === 0
                ? 'None yet'
                : `${pastBuilds.length} ${pastBuilds.length === 1 ? 'project' : 'projects'}`}
            </span>
          </div>

          {pastBuilds.length === 0 ? (
            <p className="home-builds-empty">
              Saved print sheets and mini-zines appear here so you can reopen or export them later.
            </p>
          ) : (
            <ul className="builds-list">
              {pastBuilds.map((build) => {
                const thumbUrl =
                  build.coverPhotoUrl ??
                  (build.coverPhotoId ? coverUrls?.[build.coverPhotoId] : undefined);
                const modeLabel = build.mode === 'monthly' ? 'Monthly Print' : 'Mini-Zine';
                const orientationLabel =
                  build.mode === 'monthly'
                    ? build.orientation === 'portrait'
                      ? 'Portrait'
                      : 'Landscape'
                    : 'Pocket/Booklet';

                return (
                  <li key={build.id} className="builds-row">
                    <button
                      type="button"
                      className="builds-row-open"
                      onClick={() => onOpenBuild(build.id)}
                    >
                      <span className="builds-thumb" aria-hidden="true">
                        {thumbUrl ? (
                          <img src={thumbUrl} alt="" className="builds-thumb-img" />
                        ) : (
                          <span className="builds-thumb-blank" />
                        )}
                      </span>
                      <span className="builds-meta">
                        <span className="builds-name">{build.title || 'Untitled print'}</span>
                        <span className="builds-details">
                          {modeLabel} · {orientationLabel} · {build.pageCount}{' '}
                          {build.pageCount === 1 ? 'page' : 'pages'} · {build.photoCount}{' '}
                          {build.photoCount === 1 ? 'photo' : 'photos'}
                        </span>
                      </span>
                      <span className="builds-date">{formatBuildDate(build.updatedAt)}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon builds-delete-btn"
                      onClick={() => onDeleteBuild(build.id)}
                      aria-label={`Delete ${build.title || 'Untitled print'}`}
                      title="Delete project"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
