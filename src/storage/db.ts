import type { Project, ProjectSummary } from '../types/project';

const DB_NAME = 'monthly-print-db';
const DB_VERSION = 1;
const PROJECTS_STORE = 'projects';
const BLOBS_STORE = 'blobs';

export interface StoredPhotoBlob {
  id: string;
  projectId: string;
  fullBlob: Blob;
  thumbBlob: Blob;
}

const memoryProjects = new Map<string, Project>();
const memoryBlobs = new Map<string, StoredPhotoBlob>();

let dbPromise: Promise<IDBDatabase | null> | null = null;
let useMemoryFallback = false;

function resetToMemoryFallback(): void {
  useMemoryFallback = true;
  dbPromise = null;
}

function handleTransactionError(err: unknown): void {
  if (err instanceof DOMException && err.name === 'SecurityError') {
    resetToMemoryFallback();
    return;
  }
  if (err instanceof DOMException && err.name === 'InvalidStateError') {
    // Closed/stale DB connection: clear cached handle so the next operation reopens it.
    dbPromise = null;
  }
  throw err;
}

function getIndexedDB(): IDBFactory | null {
  if (useMemoryFallback) return null;
  try {
    return typeof globalThis.indexedDB !== 'undefined' ? globalThis.indexedDB : null;
  } catch {
    return null;
  }
}

function openDatabase(): Promise<IDBDatabase | null> {
  const idb = getIndexedDB();
  if (!idb) {
    useMemoryFallback = true;
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = idb.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
          const projectsStore = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
          projectsStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(BLOBS_STORE)) {
          const blobsStore = db.createObjectStore(BLOBS_STORE, { keyPath: 'id' });
          blobsStore.createIndex('projectId', 'projectId', { unique: false });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        resetToMemoryFallback();
        resolve(null);
      };

      request.onblocked = () => {
        resetToMemoryFallback();
        resolve(null);
      };
    } catch {
      resetToMemoryFallback();
      resolve(null);
    }
  });

  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function findCoverPhotoId(project: Project): string | null {
  if (project.mode === 'zine') {
    for (const page of project.zinePages) {
      if (page.item) {
        return page.item.photoId;
      }
    }
  } else {
    for (const page of project.monthlyPages) {
      if (page.kind === 'grid') {
        for (const slot of page.slots) {
          if (slot) return slot.photoId;
        }
      } else {
        const first = page.items[0];
        if (first) return first.photoId;
      }
    }
  }

  const firstKey = Object.keys(project.photos)[0];
  return firstKey ?? null;
}

function toProjectSummary(project: Project): ProjectSummary {
  return {
    id: project.id,
    title: project.title,
    mode: project.mode,
    orientation: project.orientation,
    photoCount: Object.keys(project.photos).length,
    pageCount:
      project.mode === 'zine' ? project.zinePages.length : project.monthlyPages.length,
    coverPhotoId: findCoverPhotoId(project),
    updatedAt: project.updatedAt,
  };
}

export async function saveProject(project: Project): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    memoryProjects.set(project.id, structuredClone(project));
    return;
  }

  try {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    tx.objectStore(PROJECTS_STORE).put(project);
    await transactionDone(tx);
  } catch (err) {
    handleTransactionError(err);
    memoryProjects.set(project.id, structuredClone(project));
  }
}

export async function loadProject(id: string): Promise<Project | null> {
  const db = await openDatabase();
  if (!db) {
    const found = memoryProjects.get(id);
    return found ? structuredClone(found) : null;
  }

  try {
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const result = await requestToPromise<Project | undefined>(
      tx.objectStore(PROJECTS_STORE).get(id),
    );
    await transactionDone(tx);
    return result ?? null;
  } catch (err) {
    handleTransactionError(err);
    const found = memoryProjects.get(id);
    return found ? structuredClone(found) : null;
  }
}

export async function listProjectSummaries(): Promise<ProjectSummary[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memoryProjects.values())
      .map(toProjectSummary)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  try {
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const projects = await requestToPromise<Project[]>(
      tx.objectStore(PROJECTS_STORE).getAll(),
    );
    await transactionDone(tx);
    return projects.map(toProjectSummary).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    handleTransactionError(err);
    return Array.from(memoryProjects.values())
      .map(toProjectSummary)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    memoryProjects.delete(id);
    for (const [blobId, record] of memoryBlobs.entries()) {
      if (record.projectId === id) {
        memoryBlobs.delete(blobId);
      }
    }
    return;
  }

  try {
    const tx = db.transaction([PROJECTS_STORE, BLOBS_STORE], 'readwrite');
    tx.objectStore(PROJECTS_STORE).delete(id);

    const blobsStore = tx.objectStore(BLOBS_STORE);
    const projectIndex = blobsStore.index('projectId');
    const keys = await requestToPromise<IDBValidKey[]>(projectIndex.getAllKeys(id));
    for (const key of keys) {
      blobsStore.delete(key);
    }

    await transactionDone(tx);
  } catch (err) {
    handleTransactionError(err);
    memoryProjects.delete(id);
    for (const [blobId, record] of memoryBlobs.entries()) {
      if (record.projectId === id) {
        memoryBlobs.delete(blobId);
      }
    }
  }
}

export async function savePhotoBlob(record: StoredPhotoBlob): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    memoryBlobs.set(record.id, { ...record });
    return;
  }

  try {
    const tx = db.transaction(BLOBS_STORE, 'readwrite');
    tx.objectStore(BLOBS_STORE).put(record);
    await transactionDone(tx);
  } catch (err) {
    handleTransactionError(err);
    memoryBlobs.set(record.id, { ...record });
  }
}

export async function loadPhotoBlob(photoId: string): Promise<StoredPhotoBlob | null> {
  const db = await openDatabase();
  if (!db) {
    const found = memoryBlobs.get(photoId);
    return found ? { ...found } : null;
  }

  try {
    const tx = db.transaction(BLOBS_STORE, 'readonly');
    const result = await requestToPromise<StoredPhotoBlob | undefined>(
      tx.objectStore(BLOBS_STORE).get(photoId),
    );
    await transactionDone(tx);
    return result ?? null;
  } catch (err) {
    handleTransactionError(err);
    const found = memoryBlobs.get(photoId);
    return found ? { ...found } : null;
  }
}

export async function deletePhotoBlob(photoId: string): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    memoryBlobs.delete(photoId);
    return;
  }

  try {
    const tx = db.transaction(BLOBS_STORE, 'readwrite');
    tx.objectStore(BLOBS_STORE).delete(photoId);
    await transactionDone(tx);
  } catch (err) {
    handleTransactionError(err);
    memoryBlobs.delete(photoId);
  }
}
