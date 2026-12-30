import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const STORAGE_KEY = 'monthly-color-scheme';
type ExplicitScheme = 'light' | 'dark';

function readStoredScheme(): ExplicitScheme | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function syncMetaColorScheme(stored: ExplicitScheme | null): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = stored ?? 'light dark';
  }
}

export interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className }: ThemeToggleProps) {
  const [storedScheme, setStoredScheme] = useState<ExplicitScheme | null>(() =>
    typeof window !== 'undefined' ? readStoredScheme() : null,
  );
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemDark());

  useEffect(() => {
    syncMetaColorScheme(storedScheme);
  }, [storedScheme]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = (event: MediaQueryListEvent) => {
      setSystemDark(event.matches);
    };
    mql.addEventListener('change', handleMediaChange);

    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        const next = readStoredScheme();
        setStoredScheme(next);
        syncMetaColorScheme(next);
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      mql.removeEventListener('change', handleMediaChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const renderedScheme: ExplicitScheme = storedScheme ?? (systemDark ? 'dark' : 'light');
  const nextScheme: ExplicitScheme = renderedScheme === 'dark' ? 'light' : 'dark';

  const handleToggle = () => {
    const systemScheme: ExplicitScheme = systemDark ? 'dark' : 'light';
    // Revert to system-following ('light dark') when toggling back to match OS,
    // so OS auto-scheduling still works once the user clears a temporary override.
    const nextStored: ExplicitScheme | null = nextScheme === systemScheme ? null : nextScheme;

    try {
      if (nextStored === null) {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, nextStored);
      }
    } catch {
      // Apply in-memory even if storage is restricted.
    }

    setStoredScheme(nextStored);
    syncMetaColorScheme(nextStored);
  };

  const label = renderedScheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <button
      type="button"
      className={className ? `btn btn-ghost btn-icon ${className}` : 'btn btn-ghost btn-icon'}
      onClick={handleToggle}
      aria-label={label}
      title={label}
    >
      {renderedScheme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
    </button>
  );
}
