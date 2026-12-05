'use client';

// Loads data for a screen and keeps what is on screen while it reloads.
//
// Usage:
//   const { data, error, loading, reload, loadedAt } = useLoad(
//     () => api.overview({ from, to }),
//     [from, to],                 // reload when these change
//   );
//   if (error && !data) return <ErrorState error={error} onRetry={reload} />;
//   if (!data) return <LoadingSkeleton variant="cards" />;
//
// - `data` stays (stale) during a reload and after a failed reload; `error`
//   then says the refresh failed.
// - `loading` is true during every request; `data === null && loading` is the
//   first load.
// - Pass `enabled: false` to wait (a tab that is not open yet).
// - A slower, older answer never overwrites a newer one.

import { useCallback, useEffect, useRef, useState } from 'react';

export interface LoadState<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
  /** when `data` arrived (ISO), for "last updated" */
  loadedAt: string | null;
  reload: () => void;
  /** replace the data in place (after a write whose answer carries the new row) */
  setData: (next: T | null) => void;
}

export function useLoad<T>(
  load: () => Promise<T>,
  deps: ReadonlyArray<unknown>,
  options: { enabled?: boolean } = {},
): LoadState<T> {
  const enabled = options.enabled !== false;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(enabled);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!enabled) return;
    const mine = ++seq.current;
    setLoading(true);
    loadRef
      .current()
      .then((value) => {
        if (mine !== seq.current) return;
        setData(value);
        setError(null);
        setLoadedAt(new Date().toISOString());
      })
      .catch((err: unknown) => {
        if (mine !== seq.current) return;
        setError(err);
      })
      .finally(() => {
        if (mine === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, tick, ...deps]);

  const reload = useCallback(() => setTick((n) => n + 1), []);

  return { data, error, loading, loadedAt, reload, setData };
}
