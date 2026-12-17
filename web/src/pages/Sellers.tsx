import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { EChartsOption } from "echarts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { Search, X } from "lucide-react";
import { client, unwrap } from "@/api/client";
import type { Schema } from "@/api/types";
import { Chart } from "@/components/Chart";
import { DataTable, Pager } from "@/components/DataTable";
import { Async, Badge, Drawer, ExportButton, Facts, PageHead, Panel, Seg } from "@/components/ui";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { STATE_NAME } from "@/lib/brazil";
import { count, date, label, money, month, pct, plural, score, shortId, titleCase } from "@/lib/format";

type Standing = "all" | "good standing" | "needs attention" | "at risk" | "not rated";
type Sort = "revenue" | "orders" | "late_shipment" | "late_delivery" | "review" | "negative";
const SORT_BY_COLUMN: Record<string, Sort> = { revenue: "revenue", orders: "orders", late_shipment_rate: "late_shipment", late_delivery_rate: "late_delivery", avg_review_score: "review", negative_review_rate: "negative" };
const COLUMN_BY_SORT = Object.fromEntries(Object.entries(SORT_BY_COLUMN).map(([k, v]) => [v, k])) as Record<Sort, string>;
const TONE: Record<string, "good" | "warn" | "bad" | "neutral"> = { "good standing": "good", "needs attention": "warn", "at risk": "bad", "not rated": "neutral" };
const LIMIT = 25;
const col = createColumnHelper<Schema<"ScoreRow">>();

/** The four standards, each with the column that measures it. */
const STANDARDS = [
  { key: "late_shipment_rate", label: "Ships after the deadline", std: "late_shipment_rate" },
  { key: "late_delivery_rate", label: "Delivered after the promise", std: "late_delivery_rate" },
  { key: "negative_review_rate", label: "1–2 star reviews", std: "negative_review_rate" },
  { key: "cancellation_rate", label: "Cancelled orders", std: "cancellation_rate" },
] as const;

function RateCell({ v, limit }: { v: number | null | undefined; limit: number }) {
  if (v == null) return <span className="muted">–</span>;
  return <span style={{ color: v > limit ? "var(--bad)" : undefined, fontWeight: v > limit ? 600 : undefined }}>{pct(v)}</span>;
}

/** A bullet bar: the seller's rate against the marketplace limit. */
function StandardBar({ value, limit, name }: { value: number | null | undefined; limit: number; name: string }) {
  const max = Math.max(limit * 3, value ?? 0);
  const fails = value != null && value > limit;
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }} className="small">
        <span>{name}</span>
        <span className="tabular"><strong style={{ color: fails ? "var(--bad)" : "var(--good)" }}>{value == null ? "–" : pct(value)}</strong> <span className="muted">limit {pct(limit, 0)}</span></span>
      </div>
      <div className="meter" style={{ position: "relative" }} role="img" aria-label={`${name}: ${value == null ? "no data" : pct(value)} against a limit of ${pct(limit, 0)}`}>
        <i style={{ width: `${((value ?? 0) / max) * 100}%`, background: fails ? "var(--bad)" : "var(--good)" }} />
        <span style={{ position: "absolute", top: -3, bottom: -3, left: `${(limit / max) * 100}%`, width: 2, background: "var(--fg)" }} aria-hidden />
      </div>
    </div>
  );
}

function SellerDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["seller", id], queryFn: () => unwrap(client.GET("/api/sellers/{seller_id}", { params: { path: { seller_id: id } } })) });
  const chart = useCallback((t: ChartTokens): EChartsOption => {
    const m = (q.data?.monthly ?? []) as { period: string; revenue: number; orders: number; late_shipment_rate: number | null }[];
    return {
      tooltip: { trigger: "axis" }, legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      xAxis: { type: "category", data: m.map((x) => month(x.period)), ...axis(t), splitLine: { show: false } },
      yAxis: [{ type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => money(v) } }, { type: "value", ...axis(t), splitLine: { show: false }, axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => `${Math.round(v * 100)}%` } }],
      series: [
        { name: "Revenue", type: "bar", data: m.map((x) => x.revenue), itemStyle: { color: t.series[0] }, barMaxWidth: 18, tooltip: { valueFormatter: (v) => money(v as number) } },
        { name: "Late shipments", type: "line", yAxisIndex: 1, data: m.map((x) => x.late_shipment_rate), itemStyle: { color: t.signal }, symbolSize: 5, tooltip: { valueFormatter: (v) => pct(v as number) } },
      ],
    };
  }, [q.data]);
  return (
    <Drawer title={`Seller ${shortId(id)}`} sub={id} onClose={onClose}>
      <Async q={q} height={500}>{(d) => {
        const s = d.seller as Record<string, number | string | null>;
        const std = d.standards as Record<string, number>;
        const history = d.history as { version: number; seller_city: string; seller_state: string; valid_from: string; valid_to: string | null; is_current: boolean }[];
        return (
          <>
            <div className="filters"><Badge tone={TONE[String(s.standing)] ?? "neutral"}>{label(String(s.standing))}</Badge><span className="muted small">{titleCase(String(s.seller_city))}, {String(s.seller_state)}</span></div>
            <Facts items={[["Revenue", money(Number(s.revenue))], ["Orders", count(Number(s.orders))], ["Average review", score(s.avg_review_score as number | null)], ["Days to deliver", s.avg_days_to_deliver == null ? "–" : `${Number(s.avg_days_to_deliver).toFixed(1)} d`], ["Selling since", date(String(s.first_order_at))]]} />
            <section style={{ display: "grid", gap: 12 }}>
              <h3>Against marketplace standards</h3>
              {Number(s.orders) < std.min_orders_for_status! && <p className="note">Fewer than {std.min_orders_for_status} orders, so the seller is not rated yet; rates are shown for information.</p>}
              {STANDARDS.map((x) => <StandardBar key={x.key} name={x.label} value={s[x.key] as number | null} limit={std[x.std]!} />)}
            </section>
            <section><h3 style={{ marginBottom: 8 }}>Month by month</h3><Chart option={chart} height={220} label="Seller revenue and late shipment rate by month" /></section>
            <section>
              <h3 style={{ marginBottom: 8 }}>Profile history (SCD type 2)</h3>
              <p className="muted small" style={{ marginBottom: 8 }}>Each change to the seller's location starts a new version. Sales are joined to the version valid at the time of the order, so moving a seller does not rewrite past regional figures.</p>
              <table className="data"><thead><tr><th>Version</th><th>Location</th><th>Valid from</th><th>Valid to</th></tr></thead>
                <tbody>{history.map((h) => <tr key={h.version}><td>v{h.version}{h.is_current && <> <Badge tone="info">current</Badge></>}</td><td>{titleCase(h.seller_city)}, {h.seller_state}</td><td>{h.valid_from.startsWith("1900") ? "first seen" : date(h.valid_from)}</td><td>{h.valid_to ? date(h.valid_to) : "–"}</td></tr>)}</tbody></table>
            </section>
            <section>
              <h3 style={{ marginBottom: 8 }}>Top categories and customer states</h3>
              <div className="grid g-2">
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{(d.categories as { category_name: string; revenue: number }[]).map((c) => <li key={c.category_name}>{label(c.category_name)} <span className="muted">{money(c.revenue)}</span></li>)}</ul>
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{(d.states as { state: string; orders: number }[]).slice(0, 8).map((c) => <li key={c.state}>{STATE_NAME[c.state] ?? c.state} <span className="muted">{count(c.orders)} orders</span></li>)}</ul>
              </div>
            </section>
          </>
        );
      }}</Async>
    </Drawer>
  );
}

function ComparePanel({ ids, onRemove }: { ids: string[]; onRemove: (id: string) => void }) {
  const q = useQuery({ queryKey: ["compare-sellers", ids], queryFn: () => unwrap(client.GET("/api/sellers/compare", { params: { query: { ids: ids.join(",") } } })) });
  const chart = useCallback((t: ChartTokens): EChartsOption => {
    const data = (q.data ?? []) as { seller: { seller_id: string }; monthly: { period: string; revenue: number }[] }[];
    const periods = [...new Set(data.flatMap((d) => d.monthly.map((m) => m.period)))].sort();
    return {
      tooltip: { trigger: "axis", valueFormatter: (v) => money(v as number) }, legend: { top: 0, textStyle: { color: t.fg2 } },
      xAxis: { type: "category", data: periods.map(month), ...axis(t), splitLine: { show: false } },
      yAxis: { type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => money(v) } },
      series: data.map((d, i) => ({ name: shortId(d.seller.seller_id), type: "line", smooth: 0.2, symbolSize: 4, itemStyle: { color: t.series[i] }, data: periods.map((p) => d.monthly.find((m) => m.period === p)?.revenue ?? 0) })),
    };
  }, [q.data]);
  return (
    <Panel title={`Comparing ${ids.length} sellers`} sub="Tick up to four sellers in the table.">
      <Async q={q} height={300}>{(data) => {
        const rows = data as { seller: Record<string, number | string | null> }[];
        return (
          <div className="grid g-2">
            <Chart option={chart} height={260} label="Monthly revenue of the compared sellers" />
            <div className="table-wrap" tabIndex={0}><table className="data">
              <thead><tr><th>Measure</th>{rows.map((r) => <th key={String(r.seller.seller_id)} className="num">
                <button type="button" onClick={() => onRemove(String(r.seller.seller_id))} aria-label={`Remove ${r.seller.seller_id} from comparison`}>{shortId(String(r.seller.seller_id))} <X size={12} aria-hidden /></button></th>)}</tr></thead>
              <tbody>
                {([["Standing", (s) => label(String(s.standing))], ["Revenue", (s) => money(Number(s.revenue))], ["Orders", (s) => count(Number(s.orders))],
                  ["Late shipments", (s) => pct(s.late_shipment_rate as number | null)], ["Late deliveries", (s) => pct(s.late_delivery_rate as number | null)],
                  ["1–2 star reviews", (s) => pct(s.negative_review_rate as number | null)], ["Average review", (s) => score(s.avg_review_score as number | null)], ["State", (s) => String(s.seller_state)]] as [string, (s: Record<string, number | string | null>) => string][])
                  .map(([name, f]) => <tr key={name}><td>{name}</td>{rows.map((r) => <td key={String(r.seller.seller_id)} className="num">{f(r.seller)}</td>)}</tr>)}
              </tbody>
            </table></div>
          </div>
        );
      }}</Async>
    </Panel>
  );
}

export default function Sellers() {
  const [params, setParams] = useSearchParams();
  const openId = params.get("id");
  const [standing, setStanding] = useState<Standing>((params.get("standing") as Standing | null) ?? "all");
  const [text, setText] = useState("");
  const [prefix, setPrefix] = useState("");
  const [sort, setSort] = useState<{ by: Sort; desc: boolean }>({ by: "revenue", desc: true });
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => { const t = setTimeout(() => { setPrefix(text.trim().toLowerCase()); setOffset(0); }, 250); return () => clearTimeout(t); }, [text]);
  const valid = /^[0-9a-f]*$/.test(prefix);
  const state = params.get("state") ?? undefined;

  const args = { standing, ...(state ? { state } : {}), ...(prefix && valid ? { q: prefix } : {}), sort: sort.by, order: sort.desc ? "desc" as const : "asc" as const, limit: LIMIT, offset };
  const page = useQuery({ queryKey: ["scorecard", args], queryFn: () => unwrap(client.GET("/api/sellers/scorecard", { params: { query: args } })), placeholderData: keepPreviousData, enabled: valid });
  const changed = useQuery({ queryKey: ["changed"], queryFn: () => unwrap(client.GET("/api/sellers/changed", { params: { query: { limit: 8 } } })) });
  const setOpen = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set("id", id); else n.delete("id"); return n; });
  const std = page.data?.standards;

  const columns = useMemo(() => [
    col.display({ id: "pick", header: () => <span className="sr-only">Compare</span>, cell: (c) => {
      const id = c.row.original.seller_id; const on = picked.includes(id);
      return <input type="checkbox" checked={on} disabled={!on && picked.length >= 4} aria-label={`Compare seller ${id}`} onClick={(e) => e.stopPropagation()}
        onChange={() => setPicked((p) => (on ? p.filter((x) => x !== id) : [...p, id]))} />;
    } }),
    col.accessor("seller_id", { header: "Seller", enableSorting: false, cell: (c) => <span className="mono-id">{shortId(c.getValue())}</span> }),
    col.accessor("seller_state", { header: "State", enableSorting: false, cell: (c) => <span title={titleCase(c.row.original.seller_city)}>{c.getValue()}</span> }),
    col.accessor("standing", { header: "Standing", enableSorting: false, cell: (c) => <Badge tone={TONE[c.getValue()] ?? "neutral"}>{label(c.getValue())}</Badge> }),
    col.accessor("orders", { header: "Orders", meta: { numeric: true }, cell: (c) => count(c.getValue()) }),
    col.accessor("revenue", { header: "Revenue", meta: { numeric: true }, cell: (c) => money(c.getValue()) }),
    col.accessor("late_shipment_rate", { header: "Late ship", meta: { numeric: true }, cell: (c) => <RateCell v={c.getValue()} limit={std?.late_shipment_rate ?? 1} /> }),
    col.accessor("late_delivery_rate", { header: "Late delivery", meta: { numeric: true }, cell: (c) => <RateCell v={c.getValue()} limit={std?.late_delivery_rate ?? 1} /> }),
    col.accessor("negative_review_rate", { header: "1–2 ★", meta: { numeric: true }, cell: (c) => <RateCell v={c.getValue()} limit={std?.negative_review_rate ?? 1} /> }),
    col.accessor("avg_review_score", { header: "Review", meta: { numeric: true }, cell: (c) => score(c.getValue()) }),
  ], [picked, std]);

  const counts = page.data?.standings ?? {};
  const rated = (counts["good standing"] ?? 0) + (counts["needs attention"] ?? 0) + (counts["at risk"] ?? 0);

  return (
    <>
      <PageHead title="Sellers" lede={<>Every seller measured against four marketplace standards: shipping by the deadline, delivering by the promise, keeping 1–2 star reviews under 15% and cancellations under 2%. Sellers need {std?.min_orders_for_status ?? 10} orders to be rated. The global state filter applies to the seller's state.</>} />
      {page.data && (
        <div className="kpis" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
          {(["good standing", "needs attention", "at risk", "not rated"] as const).map((k) => (
            <button key={k} type="button" className="kpi" style={{ textAlign: "left", background: standing === k ? "var(--accent-soft)" : "transparent", border: 0, borderLeft: k === "good standing" ? 0 : "1px solid var(--line)", cursor: "pointer", font: "inherit", color: "inherit" }}
              aria-pressed={standing === k} onClick={() => { setStanding(standing === k ? "all" : k); setOffset(0); }}>
              <span className="kpi-label">{label(k)}</span>
              <span className="kpi-value">{count(counts[k] ?? 0)}</span>
              <span className="kpi-foot">{k === "not rated" ? "under the order minimum" : `${pct((counts[k] ?? 0) / Math.max(1, rated), 0)} of rated sellers`}</span>
            </button>
          ))}
        </div>
      )}
      {picked.length >= 2 && <ComparePanel ids={picked} onRemove={(id) => setPicked((p) => p.filter((x) => x !== id))} />}
      <Panel flush title={page.data ? plural(page.data.total, "seller") : "Sellers"} sub="Rates above the limit are shown in red. Click a row for the seller's detail; tick rows to compare."
        actions={<>
          <Seg label="Standing" value={standing} onChange={(v) => { setStanding(v); setOffset(0); }} options={[{ value: "all", label: "All" }, { value: "at risk", label: "At risk" }, { value: "needs attention", label: "Attention" }, { value: "good standing", label: "Good" }]} />
          <div className="field"><Search size={15} aria-hidden /><label htmlFor="s-q" className="sr-only">Seller id</label><input id="s-q" placeholder="Seller id starts with…" value={text} onChange={(e) => setText(e.target.value)} style={{ width: 170 }} /></div>
          <ExportButton name="seller-scorecard" rows={page.data?.items as Record<string, unknown>[] | undefined} />
        </>}>
        <Async q={page} height={600} empty={(d) => d.items.length === 0}>{(d) => (
          <div style={{ opacity: page.isPlaceholderData ? 0.6 : 1 }}>
            <DataTable data={d.items} columns={columns} caption="Seller scorecard" onRowClick={(r) => setOpen(r.seller_id)} rowLabel={(r) => `Open seller ${r.seller_id}`}
              sort={{ id: COLUMN_BY_SORT[sort.by], desc: sort.desc, sortable: Object.keys(SORT_BY_COLUMN), onChange: (id, desc) => { setSort({ by: SORT_BY_COLUMN[id]!, desc }); setOffset(0); } }} />
            <Pager total={d.total} limit={LIMIT} offset={offset} onChange={setOffset} />
          </div>
        )}</Async>
      </Panel>
      <Panel title="Sellers whose profile changed" sub="Location changes tracked with a dbt snapshot (slowly changing dimension, type 2). Click one to see its versions.">
        <Async q={changed} height={160} empty={(d) => d.items.length === 0}>{(d) => (
          <div className="table-wrap" tabIndex={0}><table className="data">
            <thead><tr><th>Seller</th><th className="num">Versions</th><th>First state</th><th>Current state</th></tr></thead>
            <tbody>{d.items.map((c) => <tr key={c.seller_id} className="clickable" tabIndex={0} onClick={() => setOpen(c.seller_id)} onKeyDown={(e) => e.key === "Enter" && setOpen(c.seller_id)}>
              <td className="mono-id">{shortId(c.seller_id)}</td><td className="num">{c.versions}</td><td>{c.first_state}</td><td>{c.current_state}</td></tr>)}</tbody>
          </table><p className="muted small" style={{ padding: "8px 0 0" }}>{count(d.total)} sellers changed in total. The changes are simulated with a fixed seed (Olist publishes one snapshot), as described on the About page.</p></div>
        )}</Async>
      </Panel>
      {openId && <SellerDrawer id={openId} onClose={() => setOpen(null)} />}
    </>
  );
}
