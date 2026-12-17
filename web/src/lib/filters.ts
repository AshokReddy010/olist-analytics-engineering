import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

export interface Filters {
  start: string;
  end: string;
  state?: string;
  category?: string;
  payment_type?: string;
}

export const DATA_START = "2017-01-01";
export const DATA_END = "2018-08-31";
export const DEFAULTS: Filters = { start: DATA_START, end: DATA_END };
const KEYS = ["start", "end", "state", "category", "payment_type"] as const;

export const PRESETS: { label: string; start: string; end: string }[] = [
  { label: "All data (Jan 2017 – Aug 2018)", start: DATA_START, end: DATA_END },
  { label: "2018 to date", start: "2018-01-01", end: DATA_END },
  { label: "2017", start: "2017-01-01", end: "2017-12-31" },
  { label: "Last 6 months", start: "2018-03-01", end: DATA_END },
  { label: "Black Friday 2017 (Nov)", start: "2017-11-01", end: "2017-11-30" },
];

/** Global filters live in the URL, so every view can be bookmarked and shared exactly as seen. */
export function useFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo<Filters>(() => {
    const f: Filters = { ...DEFAULTS };
    for (const k of KEYS) {
      const v = params.get(k);
      if (v) f[k] = v;
    }
    // Links can carry a lower-case state or reversed dates; read them the way the visitor meant them.
    if (f.state) f.state = f.state.toUpperCase();
    if (f.start > f.end) [f.start, f.end] = [f.end, f.start];
    return f;
  }, [params]);

  const set = useCallback((patch: Partial<Filters>) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === "" || v === DEFAULTS[k as keyof Filters]) next.delete(k);
        else next.set(k, v);
      }
      return next;
    }, { replace: true });
  }, [setParams]);

  const reset = useCallback(() => set({ start: DATA_START, end: DATA_END, state: "", category: "", payment_type: "" }), [set]);
  const active = KEYS.filter((k) => params.get(k)).length;
  return { filters, set, reset, active };
}

/** Only the parameters the API needs, without empty values, in a stable order for cache keys. */
export function query(f: Filters): Filters {
  const q: Filters = { start: f.start, end: f.end };
  if (f.state) q.state = f.state;
  if (f.category) q.category = f.category;
  if (f.payment_type) q.payment_type = f.payment_type;
  return q;
}

/** Keeps the global filters when linking to another page. */
export function withFilters(path: string, params: URLSearchParams, extra?: Record<string, string>): string {
  const next = new URLSearchParams();
  for (const k of KEYS) {
    const v = params.get(k);
    if (v) next.set(k, v);
  }
  for (const [k, v] of Object.entries(extra ?? {})) next.set(k, v);
  const s = next.toString();
  return s ? `${path}?${s}` : path;
}
