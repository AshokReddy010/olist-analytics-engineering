import { useCallback } from "react";
import type { EChartsOption } from "echarts";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertOctagon, AlertTriangle, Info } from "lucide-react";
import { client, unwrap } from "@/api/client";
import type { Schema } from "@/api/types";
import { Chart } from "@/components/Chart";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { Async, Kpis, PageHead, Panel, type KpiItem } from "@/components/ui";
import { query, useFilters, withFilters } from "@/lib/filters";
import { change, count, date, days, label, money, month, pct, score } from "@/lib/format";

function toKpi(k: Schema<"Kpi">, comparable: boolean): KpiItem {
  const v = k.value;
  const value = k.unit === "BRL" ? money(v) : k.unit === "rate" ? pct(v) : k.unit === "score" ? score(v) : k.unit === "days" ? days(v) : count(v);
  let delta: string | undefined;
  let raw: number | null = null;
  if (k.unit === "rate" && k.change != null) { raw = k.change; delta = change(k.change / 100, "points"); }
  else if (k.unit === "score" && v != null && k.previous != null) { raw = v - k.previous; delta = change(raw, "score"); }
  else if (k.change != null) { raw = k.change; delta = change(k.change, "relative"); }
  const roundsToZero = delta !== undefined && /^[+−±]0(\.0+)?( pts|%)?$/.test(delta);
  if (roundsToZero) delta = delta!.replace(/^[+−]/, "±");
  const tone = raw == null || roundsToZero ? "flat" : (raw > 0) === (k.better === "up") ? "good" : "bad";
  if (!comparable) return { key: k.key, label: k.label, value };
  return { key: k.key, label: k.label, value, ...(delta ? { delta, tone } : {}), foot: <span>vs previous period</span> };
}

const SEVERITY = { high: { cls: "bad", Icon: AlertOctagon }, medium: { cls: "warn", Icon: AlertTriangle }, low: { cls: "info", Icon: Info } } as const;

export default function Overview() {
  const { filters } = useFilters();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const q = query(filters);
  const kpis = useQuery({ queryKey: ["kpis", q], queryFn: () => unwrap(client.GET("/api/overview/kpis", { params: { query: q } })) });
  const trend = useQuery({ queryKey: ["trend", q], queryFn: () => unwrap(client.GET("/api/overview/trend", { params: { query: q } })) });
  const alerts = useQuery({ queryKey: ["alerts", q], queryFn: () => unwrap(client.GET("/api/overview/alerts", { params: { query: q } })) });
  const cats = useQuery({ queryKey: ["cats-overview", q], queryFn: () => unwrap(client.GET("/api/categories", { params: { query: { ...q, sort: "revenue", order: "desc", min_orders: 1 } } })) });
  const pay = useQuery({ queryKey: ["breakdown", "payment_type", q], queryFn: () => unwrap(client.GET("/api/sales/breakdown", { params: { query: { ...q, by: "payment_type" } } })) });

  const revenueChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = trend.data ?? [];
    return {
      legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      tooltip: { trigger: "axis", valueFormatter: undefined },
      xAxis: { type: "category", data: d.map((p) => month(p.period)), ...axis(t), splitLine: { show: false } },
      yAxis: [
        { type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => money(v) } },
        { type: "value", ...axis(t), splitLine: { show: false } },
      ],
      series: [
        { name: "Revenue", type: "bar", data: d.map((p) => p.revenue), barMaxWidth: 26, itemStyle: { color: t.series[0], borderRadius: [3, 3, 0, 0] },
          tooltip: { valueFormatter: (v: unknown) => money(v as number) } },
        { name: "Orders", type: "line", yAxisIndex: 1, data: d.map((p) => p.orders), smooth: 0.3, symbol: "none", lineStyle: { width: 2, color: t.series[1] }, itemStyle: { color: t.series[1] },
          tooltip: { valueFormatter: (v: unknown) => count(v as number) } },
      ],
    };
  }, [trend.data]);

  const storyChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = (trend.data ?? []).filter((p) => p.orders >= 200);
    const worst = d.reduce<(typeof d)[number] | undefined>((w, p) => (p.late_rate ?? 0) > (w?.late_rate ?? -1) ? p : w, undefined);
    return {
      legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", data: d.map((p) => month(p.period)), ...axis(t), splitLine: { show: false } },
      yAxis: [
        { type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => `${Math.round(v * 100)}%` } },
        { type: "value", min: 3.4, max: 4.5, ...axis(t), splitLine: { show: false } },
      ],
      series: [
        { name: "Late deliveries", type: "bar", data: d.map((p) => p.late_rate), barMaxWidth: 22, itemStyle: { color: t.signal, borderRadius: [3, 3, 0, 0] },
          tooltip: { valueFormatter: (v: unknown) => pct(v as number) },
          markArea: worst ? { silent: true, itemStyle: { color: "rgba(217,150,43,0.10)" }, data: [[{ xAxis: month(worst.period) }, { xAxis: month(worst.period) }]] } : undefined },
        { name: "Average review", type: "line", yAxisIndex: 1, data: d.map((p) => p.avg_review), smooth: 0.3, symbolSize: 5, lineStyle: { width: 2.5, color: t.series[5] }, itemStyle: { color: t.series[5] },
          tooltip: { valueFormatter: (v: unknown) => score(v as number) } },
      ],
    };
  }, [trend.data]);

  const catChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = (cats.data ?? []).slice(0, 10).reverse();
    return {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: unknown) => money(v as number) },
      grid: { left: 8, right: 56, top: 4, bottom: 4, containLabel: true },
      xAxis: { type: "value", show: false },
      yAxis: { type: "category", data: d.map((c) => label(c.category)), ...axis(t), splitLine: { show: false } },
      series: [{ type: "bar", data: d.map((c) => c.revenue), barMaxWidth: 16, itemStyle: { color: t.series[0], borderRadius: [0, 3, 3, 0] },
        label: { show: true, position: "right", color: t.fg2, fontSize: 11, formatter: (p: { value: unknown }) => money(p.value as number) } }],
    };
  }, [cats.data]);

  const worstMonth = (trend.data ?? []).filter((p) => p.orders >= 200).reduce<Schema<"TrendPoint"> | undefined>((w, p) => (p.late_rate ?? 0) > (w?.late_rate ?? -1) ? p : w, undefined);
  const calm = (trend.data ?? []).filter((p) => p.orders >= 200 && (p.late_rate ?? 1) < 0.06);
  const calmReview = calm.length ? calm.reduce((s, p) => s + (p.avg_review ?? 0), 0) / calm.length : null;

  return (
    <>
      <PageHead title="Overview"
        lede={<>Marketplace performance from {date(filters.start)} to {date(filters.end)}{filters.state ? `, customers in ${filters.state}` : ""}{filters.category ? `, ${label(filters.category).toLowerCase()}` : ""}{filters.payment_type ? `, paid by ${label(filters.payment_type).toLowerCase()}` : ""}. Changes compare with the period of the same length just before it.</>} />
      <Kpis items={kpis.data?.kpis.map((k) => toKpi(k, kpis.data.comparable))} loading={kpis.isPending} />
      {kpis.data && (kpis.data.kpis.find((k) => k.key === "orders")?.value ?? 0) === 0 ? (
        <p className="note">No orders match these filters. Clear a filter or widen the period.</p>
      ) : kpis.data && !kpis.data.comparable && (
        <p className="note">No change figures: the {date(kpis.data.previous_start)} – {date(kpis.data.previous_end)} period before this one has too few orders for a fair comparison. Pick a shorter period to see changes.</p>
      )}

      <div className="grid g-main-side">
        <Panel title="Revenue and orders by month" sub="Revenue excludes cancelled orders. Bars: revenue; line: orders.">
          <Async q={trend} height={380} empty={(d) => d.length === 0}>{() => <Chart option={revenueChart} height={380} label="Monthly revenue and order count" />}</Async>
        </Panel>
        <Panel title="Needs attention" sub="Computed from the orders in this view">
          <Async q={alerts} height={300} empty={(d) => d.length === 0}>{(list) => (
            <div className="alerts">
              {list.map((a) => {
                const s = SEVERITY[a.severity as keyof typeof SEVERITY] ?? SEVERITY.low;
                const [path, search = ""] = a.link.split("?");
                return (
                  <Link key={a.title} to={withFilters(path!, params, Object.fromEntries(new URLSearchParams(search)))} className={`alert ${s.cls}`}>
                    <s.Icon aria-hidden /><div><strong>{a.title}</strong><span>{a.detail}</span></div>
                  </Link>
                );
              })}
            </div>
          )}</Async>
        </Panel>
      </div>

      <Panel title="Late deliveries pull reviews down"
        sub="Share of delivered orders that arrived after the promised date, against the average review score. Months with fewer than 200 orders are left out."
        foot={worstMonth && calmReview != null ? <>The worst month was <strong>{month(worstMonth.period)}</strong>: {pct(worstMonth.late_rate)} late and an average review of {score(worstMonth.avg_review)}, against {score(calmReview)} in months with under 6% late. See <Link to={withFilters("/reviews", params)}>Reviews</Link> for the full link between delay and score.</> : undefined}>
        <Async q={trend} height={280} empty={(d) => d.length === 0}>{() => <Chart option={storyChart} height={280} label="Monthly late delivery rate against average review score" />}</Async>
      </Panel>

      <div className="grid g-2">
        <Panel title="Top categories by revenue" sub="Click a bar to open the category">
          <Async q={cats} height={300} empty={(d) => d.length === 0}>{() => (
            <Chart option={catChart} height={300} label="Ten categories with the most revenue"
              onClick={(p) => { const c = (cats.data ?? []).slice(0, 10).reverse()[p.dataIndex]; if (c) navigate(withFilters("/products", params, { category: c.category })); }} />
          )}</Async>
        </Panel>
        <Panel title="How customers pay" sub="Main payment type of each order">
          <Async q={pay} height={300} empty={(d) => d.length === 0}>{(rows) => (
            <div style={{ display: "grid", gap: 14 }}>
              {rows.filter((r) => r.orders > 0).map((r) => (
                <div key={r.group} style={{ display: "grid", gap: 4 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong style={{ fontWeight: 500 }}>{label(r.group)}</strong>
                    <span className="tabular muted">{pct(r.share)} · {count(r.orders)} orders · avg {money(r.aov)}</span>
                  </div>
                  <div className="meter" aria-hidden><i style={{ width: `${r.share * 100}%`, background: "var(--c1)" }} /></div>
                </div>
              ))}
            </div>
          )}</Async>
        </Panel>
      </div>
    </>
  );
}
