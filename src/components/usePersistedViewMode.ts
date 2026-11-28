import { useCallback, useState } from 'react';

export type ViewMode = 'grid' | 'list';

function readViewMode(storageKey: string): ViewMode {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved === 'list' || saved === 'grid' ? saved : 'grid';
  } catch {
    return 'grid';
  }
}

/** Grid/list view mode of an asset list, remembered in localStorage under `storageKey` (default grid). */
export function usePersistedViewMode(storageKey: string): [ViewMode, (mode: ViewMode) => void] {
  const [viewMode, setViewModeState] = useState<ViewMode>(() => readViewMode(storageKey));
  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
    try {
      localStorage.setItem(storageKey, mode);
    } catch {
      // Storage can be unavailable; the mode still applies for this session.
    }
  }, [storageKey]);
  return [viewMode, setViewMode];
}
