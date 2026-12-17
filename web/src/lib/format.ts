const brlCompact = new Intl.NumberFormat("en-US", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 2 });
const brl = new Intl.NumberFormat("en-US", { style: "currency", currency: "BRL", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const brl0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const int = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export const money = (v: number | null | undefined) => (v == null ? "–" : Math.abs(v) >= 100_000 ? brlCompact.format(v) : brl.format(v));
export const moneyExact = (v: number | null | undefined) => (v == null ? "–" : brl.format(v));
export const moneyWhole = (v: number | null | undefined) => (v == null ? "–" : brl0.format(v));
export const count = (v: number | null | undefined) => (v == null ? "–" : int.format(v));
export const countCompact = (v: number | null | undefined) => (v == null ? "–" : v >= 10_000 ? compact.format(v) : int.format(v));
export const pct = (v: number | null | undefined, digits = 1) => (v == null ? "–" : `${(v * 100).toFixed(digits)}%`);
export const score = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(2));
export const days = (v: number | null | undefined) => (v == null ? "–" : `${v.toFixed(1)} d`);

/** "+12.4%" for relative changes, "+1.3 pts" for differences between rates, "+0.12" for scores. */
export function change(v: number | null | undefined, kind: "relative" | "points" | "score"): string {
  if (v == null || Number.isNaN(v)) return "–";
  const sign = v > 0 ? "+" : v < 0 ? "−" : "±";
  const a = Math.abs(v);
  if (kind === "points") return `${sign}${(a * 100).toFixed(1)} pts`;
  if (kind === "score") return `${sign}${a.toFixed(2)}`;
  return `${sign}${(a * 100).toFixed(1)}%`;
}

export const month = (iso: string) => new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
export const date = (iso: string | null | undefined) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–");
export const shortId = (id: string) => `${id.slice(0, 8)}…${id.slice(-4)}`;
export const label = (snake: string | null | undefined) => (snake ? snake.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase()) : "Unknown");
export const titleCase = (s: string | null | undefined) => (s ? s.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : "–");
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
