"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";

interface UseLiveFiltersOptions {
  /** Debounce delay (ms) applied to debounced text fields. Default 350ms. */
  debounceMs?: number;
  /** Query params to strip on any filter change, so results don't strand the user on a stale page. Default ["page"]. */
  resetParams?: string[];
}

/**
 * Shared live-filter navigation for server-rendered list pages.
 *
 * Dropdown filters have NO local state - callers derive their displayed value
 * directly from `getParam(name)`, which always reflects the true current URL.
 * This is what makes "Clear" (or any other navigation) visually reset every
 * dropdown correctly, since there's no stale local copy to go out of sync.
 *
 * Debounced text fields (e.g. a search box) need local state so typing feels
 * instant rather than gated on a URL round-trip - `searchValues`/`setSearchField`
 * cover that, and re-sync from the URL whenever it changes from elsewhere
 * (Clear, back/forward, a sibling dropdown committing).
 */
export function useLiveFilters(
  searchFields: Record<string, string> = {},
  options: UseLiveFiltersOptions = {}
) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const debounceMs = options.debounceMs ?? 350;
  const resetParamsRef = useRef(options.resetParams ?? ["page"]);
  resetParamsRef.current = options.resetParams ?? ["page"];

  const searchFieldNames = Object.keys(searchFields);

  const [searchValues, setSearchValuesState] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const key of searchFieldNames) {
      init[key] = searchParams.get(key) ?? searchFields[key] ?? "";
    }
    return init;
  });
  const searchValuesRef = useRef(searchValues);
  searchValuesRef.current = searchValues;

  // Re-sync local text state from the URL whenever it changes externally
  // (Clear link, browser back/forward, a sibling dropdown committing).
  useEffect(() => {
    setSearchValuesState((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const key of searchFieldNames) {
        const urlVal = searchParams.get(key) ?? "";
        if (next[key] !== urlVal) {
          next[key] = urlVal;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    // searchFieldNames is derived fresh each render from a caller-provided object;
    // only searchParams changing should trigger a re-sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const commit = useCallback(
    (next: Record<string, string>) => {
      const params = new URLSearchParams(searchParams.toString());
      Object.entries(next).forEach(([key, value]) => {
        if (value) params.set(key, value);
        else params.delete(key);
      });
      resetParamsRef.current.forEach((p) => params.delete(p));
      const qs = params.toString();
      startTransition(() => {
        router.push(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
      });
    },
    [searchParams, pathname, router]
  );

  /** Debounced text field (e.g. search box). Updates local state immediately, commits after a pause. */
  const setSearchField = useCallback(
    (name: string, value: string) => {
      setSearchValuesState((prev) => ({ ...prev, [name]: value }));
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        commit({ ...searchValuesRef.current, [name]: value });
      }, debounceMs);
    },
    [commit, debounceMs]
  );

  /** Immediate field (e.g. a dropdown). No local state - commits straight away. */
  const setParam = useCallback(
    (name: string, value: string) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      commit({ ...searchValuesRef.current, [name]: value });
    },
    [commit]
  );

  /** Current value of any URL param, for controlled dropdowns. Always reflects the true URL. */
  const getParam = useCallback(
    (name: string, fallback = "") => searchParams.get(name) ?? fallback,
    [searchParams]
  );

  return { searchValues, setSearchField, setParam, getParam, isPending };
}
