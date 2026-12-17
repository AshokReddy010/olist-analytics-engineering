import { useEffect, useRef, type ReactNode } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Download, Inbox, Info, Minus, X } from "lucide-react";
import { ApiError, isSnapshot, SNAPSHOT_GAP } from "@/api/client";
import { downloadCsv } from "@/lib/csv";

export function PageHead({ title, lede, crumbs, actions }: { title: string; lede?: ReactNode; crumbs?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        {crumbs && <div className="crumbs">{crumbs}</div>}
        <h1>{title}</h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {actions && <div className="filters">{actions}</div>}
    </header>
  );
}

export function Panel({ title, sub, actions, children, flush, foot, className, id }: {
  title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; foot?: ReactNode; className?: string; id?: string;
}) {
  return (
    <section className={`panel ${className ?? ""}`} aria-labelledby={id} >
      {(title || actions) && (
        <div className="panel-head">
          <div>{title && <h2 id={id}>{title}</h2>}{sub && <p className="sub">{sub}</p>}</div>
          {actions && <div className="filters">{actions}</div>}
        </div>
      )}
      <div className={`panel-body ${flush ? "flush" : ""}`}>{children}</div>
      {foot && <div className="panel-foot">{foot}</div>}
    </section>
  );
}

export interface KpiItem { key: string; label: string; value: string; delta?: string; tone?: "good" | "bad" | "flat"; foot?: ReactNode; spark?: ReactNode; }

export function Kpis({ items, loading }: { items?: KpiItem[]; loading?: boolean }) {
  if (loading || !items) {
    return <div className="kpis" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <div className="kpi" key={i}><div className="skeleton" style={{ height: 14, width: "50%" }} /><div className="skeleton" style={{ height: 34, width: "70%", marginTop: 6 }} /></div>)}</div>;
  }
  return (
    <div className="kpis">
      {items.map((k) => (
        <div className="kpi" key={k.key} data-testid={`kpi-${k.key}`}>
          <div className="kpi-label">{k.label}</div>
          <div className="kpi-value">{k.value}</div>
          <div className="kpi-foot">
            {k.delta && <Delta text={k.delta} tone={k.tone ?? "flat"} />}
            {k.foot}
          </div>
          {k.spark}
        </div>
      ))}
    </div>
  );
}

export function Delta({ text, tone }: { text: string; tone: "good" | "bad" | "flat" }) {
  const Icon = text.startsWith("+") ? ArrowUpRight : text.startsWith("−") ? ArrowDownRight : Minus;
  return <span className={`delta ${tone}`}><Icon size={13} aria-hidden />{text}</span>;
}

export function Badge({ tone = "neutral", children }: { tone?: "good" | "warn" | "bad" | "neutral" | "info"; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function Skeleton({ height = 240 }: { height?: number }) {
  return <div className="skeleton" style={{ height }} aria-busy="true" aria-label="Loading" />;
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof ApiError ? error.message : "The data could not be loaded. Check that the API is running.";
  if (isSnapshot && msg === SNAPSHOT_GAP) {
    return <div className="empty" role="status"><Info aria-hidden /><p style={{ maxWidth: "48ch" }}>{msg}</p></div>;
  }
  return (
    <div className="error-box" role="alert">
      <AlertTriangle aria-hidden />
      <p>{msg}</p>
      {onRetry && <button type="button" className="btn" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><Inbox aria-hidden /><p>{children}</p></div>;
}

/** Renders loading, error and empty states so pages only describe the happy path. */
export function Async<T>({ q, height, children, empty }: {
  q: { data?: T; isPending: boolean; error: unknown; refetch: () => unknown };
  height?: number; children: (data: T) => ReactNode; empty?: (data: T) => boolean;
}) {
  if (q.isPending) return <Skeleton height={height} />;
  if (q.error || q.data === undefined) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  if (empty?.(q.data)) return <Empty>Nothing matches these filters. Widen the date range or clear a filter.</Empty>;
  return <>{children(q.data)}</>;
}

export function ExportButton({ name, rows, columns }: { name: string; rows: Record<string, unknown>[] | undefined; columns?: string[] }) {
  return (
    <button type="button" className="btn ghost" disabled={!rows?.length} onClick={() => rows && downloadCsv(name, rows, columns)}>
      <Download aria-hidden />Export CSV
    </button>
  );
}

export function Drawer({ title, sub, onClose, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); prev?.focus(); };
  }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Details"} tabIndex={-1} ref={ref}>
        <div className="drawer-head">
          <div><h2>{title}</h2>{sub && <p className="muted small">{sub}</p>}</div>
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close"><X aria-hidden /></button>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return <dl className="facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
