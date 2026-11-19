import { useCallback } from "react";
import { useSearchParams } from "react-router";

/**
 * A piece of view state kept in the URL (?key=value), so a filter, tab or preset survives a reload and can be
 * shared as a link. Unknown values fall back to the default; the default itself is left out of the URL.
 */
export function useUrlState<T extends string>(key: string, fallback: T, allowed: readonly T[]) {
  const [params, setParams] = useSearchParams();
  const raw = params.get(key) as T | null;
  const value = raw && allowed.includes(raw) ? raw : fallback;
  const set = useCallback(
    (v: T) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (v === fallback) next.delete(key);
          else next.set(key, v);
          return next;
        },
        { replace: true, preventScrollReset: true },
      ),
    [key, fallback, setParams],
  );
  return [value, set] as const;
}
